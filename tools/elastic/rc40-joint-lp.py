"""Independent dual LP and explicit witnesses for the C40 transfer relaxation.
Usage: python -I -B -S tools/elastic/rc40-joint-lp.py raw.json caps.json
"""
import argparse
from collections import defaultdict
from hashlib import sha256
import itertools as it
import json
from pathlib import Path
import runpy
tool = runpy.run_path(str(Path(__file__).with_name('rc40-joint-transfer.py')))
r, core, need = tool['tr'], tool['core'], tool['need']
L, A, B = r['L'], r['BOT'], r['TOP']
# Six signed face actions x, nine bilateral limits |Mx| <= g.
# Dual minimizes sum(g_i |z_i|), M^T z = V. Each basic solution uses
# at most six independent constraints. Include degenerate solutions.
I = [[float(i == j) for j in range(6)] for i in range(6)]
V = [[float(i == j//2)/L[i] for j in range(6)] for i in range(3)]
M = [q[:] for q in I]
for i in range(3):
    x = [I[2*i+1][j]+B[i]*V[i][j] for j in range(6)]
    if i < 2:
        x = [v+I[2*i+2][j]+A[i+1]*V[i+1][j] for j,v in enumerate(x)]
    M.append(x)


def weights(c):
    result = []
    for ix in it.combinations(range(9), 6):
        mat = [[M[i][j] for i in ix]+[c[j]] for j in range(6)]
        for i in range(6):
            k = max(range(i, 6), key=lambda q: abs(mat[q][i]))
            if abs(mat[k][i]) < 1e-10:
                break
            mat[k], mat[i] = mat[i], mat[k]
            mat[i] = [v/mat[i][i] for v in mat[i]]
            for j in range(6):
                if i != j:
                    mat[j] = [a-mat[j][i]*b for a,b in zip(mat[j], mat[i])]
        else:
            signed = [0.]*9
            for i,j in enumerate(ix):
                signed[j] = mat[i][-1]
            residual = max(abs(sum(s*M[j][i] for j,s in enumerate(signed))-c[i]) for i in range(6))
            need(residual < 1e-9, 'dual feasibility')
            value = [abs(u) for u in signed]
            if not any(max(abs(a-b) for a,b in zip(z, value)) < 1e-9 for z in result):
                result.append(value)
    return [[(i,x) for i,x in enumerate(w) if x > 1e-10] for w in result]


forms = [weights(c) for c in V]
need([len(u) for u in forms] == [15,12,12], 'dual coverage')


def witness(pair, J, target):
    p,q=pair[1]
    v=(p+q)/L[1]
    bottom=p+A[1]*v
    top=q+B[1]*v
    v1=sum(pair[0])/L[0]
    f1=max(0,bottom-J[0])/(pair[0][1]+B[0]*v1)
    p3=pair[2][0]
    v3=min((p3+J[2])/(L[2]+B[2]),sum(pair[2])/L[2])
    q3=v3*L[2]-p3
    f3=max(0,top-J[1])/(p3+A[2]*v3)
    x=[-pair[0][0]*f1,-pair[0][1]*f1,p,q,-p3*f3,-q3*f3]
    g=[z for row in pair for z in row]+J
    need(max(abs(sum(a*b for a,b in zip(row,x)))-h for h,row in zip(g,M))<1e-8, 'primal')
    r['near'](target,v)
    return x


def verify(raw, caps):
    data, book = [json.loads(p.read_bytes()) for p in (raw,caps)]
    need(book['source']==tool['C40'] and book['raw']==sha256(raw.read_bytes()).hexdigest(),'source')
    rows={(s['route'],s['i'],s['id'],s['axis']):s for s in core['read_rows'](raw)}
    acts={(s['route'],s['i'],s['id']):s for s in data['beamActions']}
    beams=defaultdict(list)
    for b in book['beams']:
        b['sec']={k:{'probable':m} for k,m in zip(('negative','positive'),b['caps'],strict=True)}
        for node in b['nodes']:
            beams[node].append(b)
    certificates={'scaled':0,'scaledRestart':0}
    err=0.
    count=0
    records=tool['samples'](rows)
    example=None
    for route,i,arm,axis in it.product(r['ROUTES'],range(100),r['ARMS'],'XY'):
        keys=[(route,i,'C'+str(k)+arm,axis) for k in range(1,4)]
        J=[r['joint'](rows[k],beams,acts) for k in keys]
        for name,rec in records.items():
            pairs=[(rec[k,0][0],rec[k,1][0]) for k in keys]
            g=[v for pair in pairs for v in pair]+J
            expected=tool['bounds'](pairs,J)
            for j,ff in enumerate(forms):
                optimum=min(sum(g[h]*s for h,s in f) for f in ff)
                err=max(err,abs(optimum-expected[j]))
                count+=1
            if name not in certificates:
                continue
            k=keys[1]
            row=rows[k]
            d=min(rec[k,0][1],rec[k,1][1])
            val=core['resistance'](expected[1]*L[1]/2,row['Pu'],row,d,(590000,3200,590,75))
            if val['ratio']<=1:
                continue
            x=witness(pairs,J,val['Ve'])
            certificates[name]+=1
            if name=='scaledRestart' and k==('direct',53,'C201','X'):
                example=x
    need(count==43200 and err<1e-8 and example,'coverage')
    need(list(certificates.values())==[346,350],'witnesses')
    return dict(checked=count,maxErrorKN=err,attained=certificates,exampleKNm=example,
                designTransferAllowed=False,sourceRowsReclassified=0)


if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('raw',type=Path)
    parser.add_argument('caps',type=Path)
    args=parser.parse_args()
    print(json.dumps(verify(args.raw,args.caps),allow_nan=False))
