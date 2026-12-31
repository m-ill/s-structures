"""Independent static cross-check for a garage mesh, in kN and m.

Requires NumPy and SciPy locally. Reads a neutral, unassembled solver input
plus reference displacements, physical end actions and reactions. Rebuilds
strain-displacement matrices, consistent loads and constraints. No factor
or element stiffness matrix is read from the JS run.
"""
from pathlib import Path
from math import comb
import argparse
import json
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import splu


def transform(xyz, edge):
    e = np.stack([edge.get('a', xyz[0]), edge.get('b', xyz[1])])
    x = e[1] - e[0]
    length = np.linalg.norm(x)
    x /= length
    up = np.array([1., 0., 0.] if abs(x[2]) > .99 else [0., 0., 1.])
    y = up - (up @ x)*x
    y /= np.linalg.norm(y)
    t = np.deg2rad(edge.get('roll', 0))
    y = np.cos(t)*y + np.sin(t)*np.cross(x, y)
    basis = np.stack([x, y, np.cross(x, y)])
    T = np.kron(np.eye(4), basis)
    for i, (u, v, w) in enumerate(e - xyz):
        j = i*6
        T[j:j+3, j+3:j+6] = basis @ np.array([[0,w,-v], [-w,0,u], [v,-u,0]])
    return length, T, basis


def stiffness(s, L):
    # Integrate B^T C B, rather than copying a closed-form beam matrix.
    C = np.diag([s['E']*s['A'], s['G']*s['J'], s['E']*s['Iz'], s['E']*s['Iy']])
    K = np.zeros((12, 12))
    for xi in [.5 - 1/np.sqrt(12), .5 + 1/np.sqrt(12)]:
        B = np.zeros((4, 12))
        B[0,[0,6]] = B[1,[3,9]] = [-1/L, 1/L]
        v = np.array([(12*xi-6)/L**2,(6*xi-4)/L,(6-12*xi)/L**2,(6*xi-2)/L])
        B[2,[1,5,7,11]] = v
        B[3,[2,4,8,10]] = v * [1,-1,1,-1]
        K += (B.T @ C @ B) * (L/2)
    return K


def load(P, keys, basis, L):
    # Exact polynomial moments of each point or linear patch on 0 <= xi <= 1.
    mu = np.zeros((4,len(keys)))
    for q in P:
        a, h, s = q['a'], q['b']-q['a'], q.get('skew',0)
        val = [q['q'].get(k,0) for k in keys]
        for k in range(4):
            m = sum(comb(k,j) * a**(k-j) * h**j * ((1-s)/(j+1) + 2*s/(j+2))
                    for j in range(k+1))
            mu[k] += np.multiply(m,val)
    x, y, z = basis[:,2]
    m, a, b, c = mu
    v = 3*b - 2*c
    dl, dr = L*(a-2*b+c), L*(c-b)
    o = np.zeros(len(m))
    return -np.stack([x*(m-a),y*(m-v),z*(m-v),o,-z*dl,y*dl,
                      x*a,y*v,z*v,o,-z*dr,y*dr])


def relative(a, b):
    delta = np.abs(a-b)
    pos = np.unravel_index(delta.argmax(), delta.shape)
    peak = abs(b).max()
    return dict(max=float(delta[pos]),peak=float(peak),
                relative=float(delta[pos]/max(float(peak), 1e-10)),
                at=list(map(int,pos)))


def run(data):
    nodes = data['nodes']
    pts = np.array([[n[k] for k in 'xyz'] for n in nodes])
    mask = [n.get('fixed', False) for n in nodes]
    free = ~np.array([f if isinstance(f,list) else [f]*6 for f in mask], dtype=bool).ravel()
    size = len(free)
    ii,jj,vv = [],[],[]
    for i,n in enumerate(nodes):
        ij = 6*i + np.arange(6)
        axes = np.eye(6)
        if 'bearingLine' in n:
            d = np.array(n['bearingLine'])
            axes[3:5,3:5] = np.column_stack((d, [-d[1],d[0]]))
        ii.extend(ij.repeat(6))
        jj.extend(np.tile(ij,6))
        vv.extend(axes.ravel())
    B = coo_matrix((vv,(ii,jj)),shape=(size,size)).tocsc()[:,free]
    B.eliminate_zeros()
    out = dict(nodes=len(nodes), elements=len(data['edges']), dofs=int(sum(free)), cases={})
    for stage, keys in data['stages'].items():
        rhs = np.array([[n.get('loads',{}).get(k,[0]*6) for n in nodes] for k in keys],float).reshape(len(keys),-1).T
        row, col, entries, kernels = [], [], [], []
        for e in data['edges']:
            indices = np.array([e['i'],e['j']])
            dof = (indices[:,None]*6 + np.arange(6)).ravel()
            L, T, basis = transform(pts[indices], e)
            section = e.get(stage,e['section'])
            K = stiffness(section,L)
            f = load(e.get('patches',[]),keys,basis,L)
            pins = section.get('release',[])
            if pins:
                C = np.linalg.inv(K[np.ix_(pins,pins)])
                f -= K[:,pins] @ C @ f[pins]
                K -= K[:,pins] @ C @ K[pins]
                K[:,pins] = 0
                K[pins] = 0
                f[pins] = 0
            if e.get('rigid'):
                assert indices[0] == indices[1]
                K *= 0
            row.append(dof.repeat(12))
            col.append(np.tile(dof,12))
            entries.append((T.T @ K @ T).ravel())
            np.add.at(rhs,dof,T.T @ f)
            kernels.append((dof,T,K,f))
        A = coo_matrix((np.concatenate(entries),(np.concatenate(row),np.concatenate(col))),
                       shape=(size,size)).tocsc()
        A.eliminate_zeros()
        F = (B.T @ A @ B).tocsc()
        factor = splu(F,permc_spec='COLAMD')
        b = B.T @ rhs
        local = factor.solve(b)
        for _ in range(2):
            local += factor.solve(b - F @ local)
        u = B @ local
        R = A @ u-rhs
        actions = np.stack([K @ (T @ u[idx]) - f for idx,T,K,f in kernels])
        for j,key in enumerate(keys):
            ref = data['reference'][key]
            out['cases'][key] = {
                'translation':relative(u[:,j].reshape(-1,6)[:,:3],np.array(ref['u']).reshape(-1,6)[:,:3]),
                'rotation':relative(u[:,j].reshape(-1,6)[:,3:],np.array(ref['u']).reshape(-1,6)[:,3:]),
                'reaction':relative(R[:,j],np.array(ref['reactions'])),
                'ends':relative(actions[:,:,j],np.array(ref['ends'])),
            }
    return out


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('input',type=Path)
    cli.add_argument('output',type=Path)
    args = cli.parse_args()
    out = run(json.loads(args.input.read_bytes()))
    out['verified'] = all(r['max'] < 1e-9 or r['relative'] < 1e-6
                          for c in out['cases'].values() for r in c.values())
    args.output.write_text(json.dumps(out,indent=1)+'\n',encoding='utf8')
    print(out['dofs'],out['elements'],out['verified'])
    if not out['verified']:
        raise SystemExit(1)
