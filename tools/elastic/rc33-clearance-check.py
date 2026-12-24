"""Compare both orders of decimal footing pairs with an independent oracle.

Run at repository root with Python 3.10+ and Node.js. No downloads or design
data are required. Optional output is a short JSON summary for a fresh path.
"""
import argparse
from collections import Counter
from decimal import Decimal as D, localcontext
import hashlib
import json
from math import nextafter, inf
from pathlib import Path
from random import Random
import subprocess


SEED = 17391472
MODULE = Path("src/design/foundation/footingPlanClearance.js")


def build(rng):
    def near(x):
        return rng.choice((x, x, x, nextafter(x, inf), nextafter(x, -inf)))

    def coordinate():
        return rng.randint(-500000, 500000)/1000 + rng.choice([0, 0, 0, 100000., 1e8, -1e8])

    def second(x, left, right, gap, off, peer):
        x, left, right, gap, off, peer = [D(str(n)) for n in (x, left, right, gap, off, peer)]
        return float(x - off + peer + rng.choice((-1, 1))*((left+right)/2+gap))

    xa, ya = coordinate(), coordinate()
    ox, oy, px, py = [rng.randrange(-500, 501)/1000 for _ in range(4)]
    bx, by, cx, cy = [rng.randrange(800, 5501)/1000 for _ in range(4)]
    m = rng.choice([0., 0., .05, .2, .4, .750, 1.50])
    gx, gy = rng.choice([(m, 0), (m, -.1), (-.01, m), (m*.6, m*.8), (0, m), (m*.8, m*.6)])
    x = second(xa, bx, cx, gx, ox, px)
    y = second(ya, by, cy, gy, oy, py)
    return [xa, ya, ox, oy, bx, by, near(x), near(y), px, py, cx, cy, m and near(m)]


def truth(values):
    x, y, o, p, b, h, X, Y, O, P, B, H, r = [D(str(n)) for n in values]
    i = abs((x-o)-(X-O)) - (b+B)/2
    j = abs((y-p)-(Y-P)) - (h+H)/2
    if i < 0 and j < 0:
        return "overlap"
    sq = max(i, D(0))**2 + max(j, D(0))**2 - r*r
    return "below" if sq < 0 else "equal" if sq == 0 else "above"


CHECK = """
import {evaluateFootingPlanClearance as check} from './src/design/foundation/footingPlanClearance.js';
import fs from 'node:fs';
const make=(id,x,y,ox,oy,B,L)=>({node:{x,y},footing:{id,version:1,B,L,columnOffsetX:ox,columnOffsetY:oy,
 footprintClearanceReference:'boundary test'}});
const code=JSON.parse(fs.readFileSync(0,'utf8')).map(r=>{
 const a=make('a',...r.slice(0,6)),b=make('b',...r.slice(6,12)),ans=[];
 for(const [s,t] of [[a,b],[b,a]]){
  s.footing.footprintClearance=r[12];
  const y=check({current:s,peers:new Map([[t.footing.id,t]])});
  if(y.incomplete||y.designTransferAllowed||!y.methodReviewRequired)throw Error('bad qualification');
  ans.push([y.status,y.governing.overlap,y.minimumClearance]);
 }
 if(JSON.stringify(ans[0])!==JSON.stringify(ans[1]))throw Error('pair asymmetry');
 return ans[0];
});
console.log(JSON.stringify(code));
"""


def verify(node):
    rng = Random(SEED)
    cases = [build(rng) for _ in range(24000)]
    payload = json.dumps(cases, separators=(',', ':')).encode()
    results = json.loads(subprocess.check_output([node, "--input-type=module", "-e", CHECK], input=payload))
    totals = Counter()
    for values, (status, overlap, clearance) in zip(cases, results, strict=True):
        key = truth(values)
        totals[key] += 1
        expected = 'NG' if key in ('overlap', 'below') else 'OK'
        if (overlap is not (key == 'overlap') or status != expected
                or (key == 'equal' and clearance != values[-1])):
            raise ValueError((values, key, status, overlap, clearance))
    if set(totals) != {'equal', 'below', 'above', 'overlap'}:
        raise ValueError('incomplete boundary coverage')
    return dict(moduleHash=hashlib.sha256(MODULE.read_bytes().replace(b'\r\n', b'\n')).hexdigest(),
                seed=SEED, inputHash=hashlib.sha256(payload).hexdigest(), cases=len(cases), directions=2,
                counts=totals, comparisons=2*len(cases), statusDiscrepancies=0, designTransferAllowed=False)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--node', default='node')
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    with localcontext() as context:
        context.prec = 100
        report = verify(args.node)
    if args.output:
        with args.output.open('x', encoding='utf8', newline='\n') as stream:
            json.dump(report, stream, indent=2)
            stream.write('\n')
    print(json.dumps(report))
