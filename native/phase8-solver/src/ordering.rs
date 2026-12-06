//! In-house symmetric fill-reducing ordering.
//!
//! Quotient-graph minimum degree with approximate external degrees (AMD-style bound), element
//! absorption, aggressive absorption, and initial supervariable compression of indistinguishable
//! nodes (FEM nodes carry several DOFs with identical adjacency). Ties break on the smallest
//! supervariable id, so the permutation is deterministic for a given pattern.

use std::cmp::Reverse;
use std::collections::BinaryHeap;

/// Adjacency of the pattern A + Aᵀ without the diagonal, as sorted unique rows.
pub(crate) struct SymmetricGraph {
    pub(crate) pointer: Vec<usize>,
    pub(crate) index: Vec<u32>,
}

impl SymmetricGraph {
    fn row(&self, node: usize) -> &[u32] {
        &self.index[self.pointer[node]..self.pointer[node + 1]]
    }
}

pub(crate) fn symmetric_graph(
    dimension: usize,
    row_pointer: &[u32],
    column_index: &[u32],
) -> Option<SymmetricGraph> {
    let mut counts = vec![0usize; dimension + 1];
    for row in 0..dimension {
        for &column in &column_index[row_pointer[row] as usize..row_pointer[row + 1] as usize] {
            let column = column as usize;
            if column != row {
                counts[row + 1] += 1;
                counts[column + 1] += 1;
            }
        }
    }
    for node in 0..dimension {
        counts[node + 1] = counts[node + 1].checked_add(counts[node])?;
    }
    let mut cursor = counts.clone();
    let mut index = vec![0u32; counts[dimension]];
    for row in 0..dimension {
        for &column in &column_index[row_pointer[row] as usize..row_pointer[row + 1] as usize] {
            let column = column as usize;
            if column != row {
                index[cursor[row]] = column as u32;
                cursor[row] += 1;
                index[cursor[column]] = row as u32;
                cursor[column] += 1;
            }
        }
    }
    // Sort and deduplicate each row in place, compacting toward the front.
    let mut pointer = vec![0usize; dimension + 1];
    let mut write = 0;
    for node in 0..dimension {
        let start = counts[node];
        let end = counts[node + 1];
        index[start..end].sort_unstable();
        let mut previous = None;
        for read in start..end {
            let value = index[read];
            if previous != Some(value) {
                index[write] = value;
                write += 1;
                previous = Some(value);
            }
        }
        pointer[node + 1] = write;
    }
    index.truncate(write);
    Some(SymmetricGraph { pointer, index })
}

/// Returns `permutation[new] = old`.
pub(crate) fn minimum_degree(graph: &SymmetricGraph, dimension: usize) -> Vec<u32> {
    let (super_of, count) = compress(graph, dimension);
    let mut weight = vec![0usize; count];
    let mut representative = vec![usize::MAX; count];
    for node in 0..dimension {
        let s = super_of[node] as usize;
        weight[s] += 1;
        if representative[s] == usize::MAX {
            representative[s] = node;
        }
    }

    let mut adjacency: Vec<Vec<u32>> = Vec::with_capacity(count);
    for &node in &representative {
        let own = super_of[node];
        let mut row: Vec<u32> = graph
            .row(node)
            .iter()
            .map(|&neighbor| super_of[neighbor as usize])
            .filter(|&s| s != own)
            .collect();
        row.sort_unstable();
        row.dedup();
        adjacency.push(row);
    }

    let mut degree: Vec<usize> = adjacency
        .iter()
        .map(|row| row.iter().map(|&s| weight[s as usize]).sum())
        .collect();
    let mut element_variables: Vec<Vec<u32>> = vec![Vec::new(); count];
    let mut element_weight = vec![0usize; count];
    let mut element_lists: Vec<Vec<u32>> = vec![Vec::new(); count];
    let mut alive = vec![false; count];
    let mut eliminated = vec![false; count];
    let mut variable_mark = vec![0u32; count];
    let mut element_mark = vec![0u32; count];
    let mut external = vec![0isize; count];
    let mut stamp = 0u32;
    let mut remaining = dimension;
    let mut heap: BinaryHeap<Reverse<(usize, u32)>> = (0..count)
        .map(|s| Reverse((degree[s], s as u32)))
        .collect();
    let mut order: Vec<u32> = Vec::with_capacity(count);
    let mut pivot_list: Vec<u32> = Vec::new();
    let mut touched: Vec<u32> = Vec::new();

    while let Some(Reverse((current, pivot))) = heap.pop() {
        let pivot = pivot as usize;
        if eliminated[pivot] || degree[pivot] != current {
            continue;
        }
        stamp = stamp.wrapping_add(1);
        if stamp == 0 {
            variable_mark.fill(0);
            element_mark.fill(0);
            stamp = 1;
        }

        // Lp = A(p) ∪ (∪ Le for e ∈ E(p)) \ {p}; elements adjacent to p are absorbed.
        pivot_list.clear();
        variable_mark[pivot] = stamp;
        for &v in &adjacency[pivot] {
            let v = v as usize;
            if !eliminated[v] && variable_mark[v] != stamp {
                variable_mark[v] = stamp;
                pivot_list.push(v as u32);
            }
        }
        for &e in &std::mem::take(&mut element_lists[pivot]) {
            let e = e as usize;
            if !alive[e] {
                continue;
            }
            for &v in &element_variables[e] {
                let v = v as usize;
                if !eliminated[v] && variable_mark[v] != stamp {
                    variable_mark[v] = stamp;
                    pivot_list.push(v as u32);
                }
            }
            alive[e] = false;
            element_variables[e] = Vec::new();
        }
        adjacency[pivot] = Vec::new();
        eliminated[pivot] = true;
        remaining -= weight[pivot];
        order.push(pivot as u32);
        pivot_list.sort_unstable();
        let pivot_weight: usize = pivot_list.iter().map(|&v| weight[v as usize]).sum();

        // |Le \ Lp| for every live element touching Lp.
        touched.clear();
        for &i in &pivot_list {
            let i = i as usize;
            for &e in &element_lists[i] {
                let e = e as usize;
                if !alive[e] {
                    continue;
                }
                if element_mark[e] != stamp {
                    element_mark[e] = stamp;
                    external[e] = element_weight[e] as isize;
                    touched.push(e as u32);
                }
                external[e] -= weight[i] as isize;
            }
        }
        for &e in &touched {
            let e = e as usize;
            if external[e] <= 0 {
                // Aggressive absorption: Le ⊆ Lp.
                alive[e] = false;
                element_variables[e] = Vec::new();
            }
        }

        for &i in &pivot_list {
            let i = i as usize;
            element_lists[i].retain(|&e| alive[e as usize]);
            let element_degree: usize = element_lists[i]
                .iter()
                .map(|&e| external[e as usize].max(0) as usize)
                .sum();
            adjacency[i].retain(|&v| {
                let v = v as usize;
                !eliminated[v] && variable_mark[v] != stamp
            });
            let variable_degree: usize = adjacency[i].iter().map(|&v| weight[v as usize]).sum();
            element_lists[i].push(pivot as u32);
            let own = weight[i];
            let bound = (remaining - own)
                .min(degree[i].saturating_add(pivot_weight - own));
            let approximate = (variable_degree + element_degree + pivot_weight - own).min(bound);
            degree[i] = approximate;
            heap.push(Reverse((approximate, i as u32)));
        }
        element_weight[pivot] = pivot_weight;
        element_variables[pivot] = pivot_list.clone();
        alive[pivot] = true;
    }

    // Expand supervariables into their member DOFs in ascending original order.
    let mut member_pointer = vec![0usize; count + 1];
    for s in 0..count {
        member_pointer[s + 1] = member_pointer[s] + weight[s];
    }
    let mut members = vec![0u32; dimension];
    let mut cursor = member_pointer.clone();
    for node in 0..dimension {
        let s = super_of[node] as usize;
        members[cursor[s]] = node as u32;
        cursor[s] += 1;
    }
    let mut permutation = Vec::with_capacity(dimension);
    for &s in &order {
        let s = s as usize;
        permutation.extend_from_slice(&members[member_pointer[s]..member_pointer[s + 1]]);
    }
    permutation
}

/// Groups nodes with identical closed adjacency `adj(i) ∪ {i}`; ids ascend by first member.
fn compress(graph: &SymmetricGraph, dimension: usize) -> (Vec<u32>, usize) {
    let mut keys: Vec<(u64, usize, u32)> = (0..dimension)
        .map(|node| {
            let mut hash = mix(node as u64);
            for &neighbor in graph.row(node) {
                hash = hash.wrapping_add(mix(neighbor as u64));
            }
            (hash, graph.row(node).len(), node as u32)
        })
        .collect();
    keys.sort_unstable();
    let mut group = vec![u32::MAX; dimension];
    let mut start = 0;
    while start < keys.len() {
        let mut end = start + 1;
        while end < keys.len() && keys[end].0 == keys[start].0 && keys[end].1 == keys[start].1 {
            end += 1;
        }
        for first in start..end {
            let a = keys[first].2 as usize;
            if group[a] != u32::MAX {
                continue;
            }
            group[a] = a as u32;
            for &(_, _, b) in &keys[first + 1..end] {
                let b = b as usize;
                if group[b] == u32::MAX && closed_equal(graph, a, b) {
                    group[b] = a as u32;
                }
            }
        }
        start = end;
    }
    let mut label = vec![u32::MAX; dimension];
    let mut super_of = vec![0u32; dimension];
    let mut count = 0usize;
    for node in 0..dimension {
        let root = group[node] as usize;
        if label[root] == u32::MAX {
            label[root] = count as u32;
            count += 1;
        }
        super_of[node] = label[root];
    }
    (super_of, count)
}

fn closed_equal(graph: &SymmetricGraph, a: usize, b: usize) -> bool {
    let left = graph.row(a);
    let right = graph.row(b);
    if left.len() != right.len() || left.binary_search(&(b as u32)).is_err() {
        return false;
    }
    let mut left_iter = left.iter().filter(|&&v| v as usize != b);
    let mut right_iter = right.iter().filter(|&&v| v as usize != a);
    loop {
        match (left_iter.next(), right_iter.next()) {
            (None, None) => return true,
            (Some(x), Some(y)) if x == y => {}
            _ => return false,
        }
    }
}

fn mix(value: u64) -> u64 {
    let mut z = value.wrapping_add(0x9e37_79b9_7f4a_7c15);
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^ (z >> 31)
}
