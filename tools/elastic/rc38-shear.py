"""RC38 99e0c02e, mm MPa kN. Arithmetic independent of the JS shear code.
Use the 8-subdivision force states and section Mpr from the current frame.
No longitudinal, anchorage, confinement, construction or design approval.
"""
from pathlib import Path
import json
from math import sqrt,hypot,isclose
import sys
if not __debug__ or len(sys.argv) != 2:
 raise SystemExit('Run without optimization and specify the shear evidence directory')
parent=Path(sys.argv[1])
data=json.loads((parent/'raw.json').read_text('utf8'))
assert data['source']=='99e0c02e160d021ceba4b8f3b1ccd2ae992f446cc841587792665398970d1c83'
rows=data['rows']
assert len(rows)==7200
def close(x,y):
 assert isclose(x,y,abs_tol=3e-9,rel_tol=1e-10),(x,y)
S=800;fc=40;phi=.75;fy=500;Ah=387.1;db=22.2;cover=40
Aoh=(S-2*cover-db)**2;Ao=.85*Aoh;ph=4*sqrt(Aoh)
sigma=phi*2*sqrt(fc)/3
# Isolate steel and concrete stress terms. 22 (4.5-1) and (4.5-4), Vc=0.
def screen(r,s):
 d=r['d']; V=r['Ve']; T=r['T']
 tau=T*1e6*ph/(1.7*Aoh*Aoh)
 pure=V*1000/(S*d)
 cap=phi*.2*(1-fc/250)*fc*S*d/1e3
 At=s*T*1e6/(2*phi*Ao*fy)
 shear=s*V*1000/(phi*fy*d)
 smax=2*Ah*phi*fy/(V*1000/d+T*1e6/Ao)
 residual=min(cap,phi*(2*Ah-2*At)*fy*d/(s*1000))
 high=2*Ah*fy/s>sqrt(fc)*S/3
 pitch=min(d*.5,600)*(.5 if high else 1)
 return dict(combined=hypot(pure,tau)/sigma,flow=(shear+2*At)/(2*Ah),
  steel=max(s/pitch,V/cap,shear/(2*Ah)),limitPitch=pitch,limitFlow=smax,At=At,Av=shear,
  VuRatio=hypot(r['Vu']*1000/(S*d),tau)/sigma,zeroT=pure/sigma,
  threshold=T*1e6/(phi*sqrt(fc)/12*S**4/(4*S)*sqrt(1+r['Pu']*1000/(S*S*sqrt(fc)/3))),
  dRequired=V*1e3/(S*sqrt(sigma*sigma-tau*tau)),
  fRequired=(hypot(pure,tau)*3/(2*phi))**2,Vmax=S*d*sqrt(sigma*sigma-tau*tau)/1000,
  VcRequired=max(0,(hypot(pure,tau)/phi-2*sqrt(fc)/3)*S*d/1000),
  residual=residual,areaReserve=V/residual,ratio=max(hypot(pure,tau)/sigma,(shear+2*At)/(2*Ah),V/residual,s/pitch))
schedules={1:dict(n=32,length=3195,first=35,last=35,bottom=68,top=810/12),
 2:dict(n=22,length=2177.5,first=35,last=34,bottom=810/12,top=835/12),
 3:dict(n=22,length=2162.5,first=34,last=34,bottom=835/12,top=840/12)}
for i,q in schedules.items():
 a=(q['length']-q['first']-q['last'])/(q['n']-1)
 q.update(inside=a,lower=q['first']+q['bottom'],upper=q['last']+q['top'])
 q['s']=max(q[k] for k in ['inside','lower','upper'])
 assert q['s']<=104
direct={}
sway={}
for row in rows:
 f=int(row['id'][1]);schedule=schedules[f]
 assert row['Pu']>0
 close(row['L']*1000,schedule['length'])
 close(row['Ve'],max(row['Vu'],(row['Mn']+row['Mp'])/row['L']))
 o=screen(row,104)
 for name in ('threshold','combined','residual','ratio','steel'):close(o[name],row[name])
 close(row['transverse'],o['flow'])
 close(row['reserveRatio'],max(o[k] for k in ['combined','flow','areaReserve']))
 for k in ('inside','upper','lower','s'):
  a=screen(row,schedule[k]);o[k+'Flow']=a['flow'];close(o['combined'],a['combined'])
 close(o['combined'],screen(row,90)['combined'])
 assert (o['combined']>1)==(o['zeroT']>1)
 assert o['limitFlow']>=104 and o['limitPitch']>104
 assert o['threshold']<1 and o['flow']<1
 assert o['Av']+2*o['At']>max(sqrt(fc)/16,.35)*S*104/fy
 assert (o['combined']>1)==(row['ratio']>1)
 row.update(o)
 key=(row['i'],row['id'],row['axis'])
 lookup=direct if row['route']=='direct' else sway
 assert key not in lookup
 lookup[key]=row
assert direct.keys()==sway.keys() and len(direct)==3600
def group(route):
 rr=list(route.values())
 peak=lambda k:max(r[k] for r in rr)
 low=lambda k:min(r[k] for r in rr)
 count=lambda k:sum(r[k]>1 for r in rr)
 excess=[r for r in rr if r['combined']>1]
 worst=max(rr,key=lambda r:r['combined'])
 exact=max(rr,key=lambda r:r['VuRatio'])
 pairs=[]
 for key,r in route.items():
  if key[2]!='X':continue
  y=route[key[:2]+('Y',)]
  close(r['T'],y['T'])
  pairs.append(hypot(hypot(r['Vu'],y['Vu'])*1000/(S*min(r['d'],y['d'])),r['T']*1e6*ph/(1.7*Aoh*Aoh))/sigma)
 stats={k:peak(k) for k in ('VuRatio','threshold','combined','flow','insideFlow','sFlow','steel','areaReserve','zeroT','dRequired','fRequired','VcRequired')}
 stats.update(limitFlow=low('limitFlow'),limitPitch=low('limitPitch'),biaxialElastic=max(pairs))
 ng={k:count(k) for k in ('VuRatio','threshold','combined','flow','sFlow','insideFlow','steel','zeroT')}
 ng.update(basic=sum(r['Basic'] for r in excess),earthquake=sum(r['earthquake'] for r in excess),trigger=sum(r['trigger'] for r in excess))
 return dict(n=len(rr),ng=ng,worst=worst,elasticWitness={k:exact[k] for k in ('id','combo','axis','e','Vu','T','VuRatio')},stats=stats)
def results(route):
 return dict(total=group(route),floors=[group({k:r for k,r in route.items() if int(r['id'][1])==floor}) for floor in schedules])
diff=sum((direct[k]['combined']>1)!=(sway[k]['combined']>1) for k in direct)
report=dict(accepted=False,dimensions=schedules,source=data['source'],direct=results(direct),sway=results(sway),changedKeys=diff)
for method in ('direct','sway'):
 r=report[method]
 print(method,r['total']['ng'],r['total']['stats'])
 print(r['total']['elasticWitness'])
 for i,q in enumerate(r['floors'],1):
  x=q['stats']
  print(i,*(round(x[k],6) for k in ('limitFlow','limitPitch','combined','flow','insideFlow','sFlow','VuRatio','biaxialElastic')))
 assert r['total']['ng']['combined']==1940 and diff==0
 assert r['total']['ng']['flow']==r['total']['ng']['VuRatio']==0
 assert r['total']['stats']['limitFlow']>104
print("changedKeys",diff)
(parent/'review.json').write_text(json.dumps(report,indent=2,allow_nan=False)+'\n',encoding='utf8')
