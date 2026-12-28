"""C38 rectangular stress block sensitivity, 16 D25, sign symmetry only.
At observed Pu, all tensile bars beyond the fifth are yielded.
The two closest compression bars displace concrete inside beta*c.
"""
import json,math
from pathlib import Path
import sys
if not __debug__ or len(sys.argv) != 2:
 raise SystemExit('Run without optimization and specify the shear evidence directory')
base=Path(sys.argv[1])
input=json.loads((base/'raw.json').read_text('utf8'))
rows=input['rows']

sqrt=math.sqrt
r=9.53*3.5
A=348.9-77.7+(77.7-(25.4+22.2)/2)/sqrt(2)
B=300-r+(r-(25.4+9.53)/2)*math.cos(math.pi/8)
b=155-r*math.tan(math.pi/8)+(r-(25.4+9.53)/2)*math.sin(math.pi/8)
C=245-(sqrt(2)-1)*r-(25.4+9.53)/2
x=[400-t for t in [A,A,B,B,C,b,b,0,0,-b,-b,-C,-B,-B,-A,-A]]
def point(c,yl=500):
 a=.8*c;concrete=.85*40*800*a
 stress=[max(-400,min(yl,660*(t/c-1))) for t in x]
 steel=[(s+(34 if t<=a else 0))*506.7 for s,t in zip(stress,x)]
 P=(concrete-sum(steel))/1e3
 M=(concrete*(400-a/2)+sum(f*(t-400) for f,t in zip(steel,x)))/1e6
 y=[t for t in x if t>c]
 return P,M,sum(y)/len(y),min(stress),len(y)

from collections import defaultdict
from math import hypot
assert input['source']=='99e0c02e160d021ceba4b8f3b1ccd2ae992f446cc841587792665398970d1c83'
pmin=min(q['Pu'] for q in rows)
pmax=max(q['Pu'] for q in rows)
# Fixed set during this Pu range only. F_s positive in tension.
# P = k*c + l - m/c with k>0 and m>0.
k=.8*.85*40*800
m=660*506.7*sum(x[:5])
l=506.7*(5*660-2*34-11*500)
def invert(p):
 n=p*1e3-l
 c=(n+sqrt(n*n+4*k*m))/(2*k)
 P,M,d,yield_min,nt=point(c)
 assert abs(P-p)<1e-8 and nt==12
 assert x[0]<.8*c<x[2]<c<x[4]
 assert yield_min>-400 and 660*(x[4]/c-1)<500<660*(x[5]/c-1)
 # dP/dc = (k+m/c²)/1000, dM/dc > 0 since all elastic x are <400.
 assert (k+m/c**2)>0 and max(x[:5])<400 and .8*c<400
 return c,M,d
sweep=[invert(pmin+i*(pmax-pmin)/4096) for i in range(4097)]
assert all(a[0]<b[0] and a[1]<b[1] and a[2]==b[2] for a,b in zip(sweep,sweep[1:]))
# A loose maximum from different combinations is reported separately per member.
# No force or demand substitution, no approval.
smax=0
dmax=0
vmax=0
cases=defaultdict(list)
for row in rows:
 c,M,d=invert(row['Pu'])
 smax=max(smax,abs(row['Mn']-M),abs(row['Mp']-M))
 dmax=max(dmax,abs(row['d']-d))
 vmax=max(vmax,abs(row['Ve']-max(row['Vu'],2*M/row['L'])))
 cases[row['route'],row['id'],row['axis']].append(row)
assert len(cases)==72 and all(len(lst)==100 for lst in cases.values())
assert smax<=.0001 and dmax<1e-6 and vmax<.0001
L0=2.1625
def stress(M,d,T,L):
 shear=2*M/L
 q=T*1e6*4/(1.7*697.8**3)
 return dict(shear=shear,combined=hypot(shear*1e3/(800*d),q)/sqrt(10),
     flow=104*(shear*1e3/d+T*1e6/(.85*697.8**2))/(.75*500*774.2))
extremes=[]
for (route,mid,axis),lst in cases.items():
 r=max(lst,key=lambda r:r['Pu'])
 t=max(lst,key=lambda r:r['T'])
 c,M,d=invert(r['Pu'])
 peak=stress(M,d,t['T'],r['L'])
 assert peak['shear']>max(q['Vu'] for q in lst)
 extremes.append(dict(route=route,member=mid,axis=axis,Pu=r['Pu'],T=t['T'],p=r['i'],t=t['i'],**peak))
report=dict(adopted=False,source=input['source'],Pu=[pmin,pmax],points=len(sweep),c_M_d=[sweep[0],sweep[-1]],
  MErrorKNm=smax,dErrorMm=dmax,VErrorKN=vmax,
  nextYieldPu=point(x[5]*660/1160)[0],forceBreak=[point(x[2]/.8+z)[0] for z in (-1e-8,1e-8)],
  impossible_global_envelope=stress(sweep[-1][1],sweep[-1][2],max(q['T'] for q in rows),min(q['L'] for q in rows)))
for method in ('direct','sway'):
 sel=[r for r in extremes if r['route']==method]
 report[method]=dict(governing=max(sel,key=lambda r:r['combined']),over=sum(r['combined']>1 for r in sel),of=len(sel),
     flow=max(r['flow'] for r in sel))
print(json.dumps(report,indent=2))
(base/'axial.json').write_text(json.dumps(report,indent=2,allow_nan=False)+'\n',encoding='utf8')
