"""Independent, optional 2-storey mixed frame comparison, kN and m.

Run in a Python environment with OpenSeesPy (tested with package 3.8.0.0).
    python -B tools/elastic/frame41-reference.py [--node path/to/node]

This script neither installs dependencies nor contacts a server. The Node
exporter returns solved results. Geometry, properties, loads and station
recovery here are specified independently. The test covers elastic response
of this synthetic Euler-Bernoulli frame. It does not qualify code checks.
"""
from pathlib import Path
from importlib.metadata import version
import argparse
import json
import math
import subprocess

try:
    import openseespy.opensees as ops
except ImportError:
    raise SystemExit("Optional reference unavailable. Use an environment with OpenSeesPy.") from None

cli=argparse.ArgumentParser(description=__doc__)
cli.add_argument('--node',default='node')
args=cli.parse_args()
source=Path(__file__).resolve().with_suffix('.mjs')
data=json.loads(subprocess.check_output([args.node,str(source)],cwd=source.parents[2]))
if len(data['specs'])!=10: raise ValueError('Expected ten member edits')
xs=[0,4.7,10.15]
ys=[0,4.15]
zs=[0,3.4,6.75]
axis_data={'X':([1,0,0],[0,0,1],[0,-1,0]),'Y':([0,1,0],[0,0,1],[1,0,0]),'Z':([0,0,1],[1,0,0],[0,1,0])}
def node(k,i,j):
    return 1+6*k+2*i+j
def dot(a,b):
    return sum(x*y for x,y in zip(a,b))
def concrete(b,h):
    q=sum(math.tanh(n*math.pi*h/(2*b))/n**5 for n in range(1,1000,2))
    return b*h,22.7e6,9.5e6,h*b**3/3*(1-192/math.pi**5*b/h*q),h*b**3/12,b*h**3/12
# Project catalog h300/h400 values, with units converted to kN and m.
def steel(bigger):
    return (.008412,205e6,79e6,3.7e-7,1.74e-5,2.37e-4) if bigger else (.004678,205e6,79e6,9e-8,5.08e-6,7.21e-5)
checks={}
def compare(section,a,b):
    if not math.isfinite(a) or not math.isfinite(b): raise ValueError('Non-finite response')
    diff=abs(a-b)
    row=checks.setdefault(section,dict(count=0,maxAbs=0))
    row['count']+=1
    row['maxAbs']=max(row['maxAbs'],diff)
    if diff>1e-7:
        raise ValueError((phase,combo,name,section,a,b))
cases={'G':(1.2,1.6,0),'REV':(.9,0,-.8),'S':(1,1,.5),'S2':(1,0,-.65)}
summaries={}
for phase in ('before','after'):
    packet=data[phase]
    rows={r['id']:r for r in packet['members']}
    if len(rows)!=26 or len(packet['summary']['combinations'])!=4: raise ValueError('Incomplete scope')
    worst={name:0 for name in rows}
    station_count=0
    for combo,(D,Lv,W) in cases.items():
        result=next(c for c in packet['summary']['combinations'] if c['comboId']==combo)
        ops.wipe()
        ops.model('basic','-ndm',3,'-ndf',6)
        ops.timeSeries('Linear',1)
        ops.pattern('Plain',1,1)
        for k,z in enumerate(zs):
            for i,x in enumerate(xs):
                for j,y in enumerate(ys):
                    n=node(k,i,j)
                    ops.node(n,x,y,z)
                    if k==0: ops.fix(n,1,1,1,1,1,1)
                    elif W: ops.load(n,(3.2+i)*k*W,-(1.6+j*.45)*k*W,0,0,0,0)
        frames={}
        for k in (1,2):
            for i in range(3):
                for j in range(2):
                    for axis in ['Z','X','Y']:
                        if axis=='X' and i==2 or axis=='Y' and j==1: continue
                        name=f'구조 {axis}{k}{i}{j}'
                        tag=len(frames)+1
                        n1=node(k-(axis=='Z'),i,j)
                        n2=node(k,i+(axis=='X'),j+(axis=='Y'))
                        length=math.dist(ops.nodeCoord(n1),ops.nodeCoord(n2))
                        larger=phase=='after' and ((j==0 and k==1) or (axis=='X' and i==0 and k==2))
                        metal=(axis=='X' and i==1) or (axis=='Z' and i==2)
                        if metal: props=steel(larger)
                        elif axis=='Z': props=concrete(.5,.5) if larger else concrete(.4,.4)
                        else: props=concrete(.35,.575) if larger else concrete(.3,.5)
                        A,E,G,J,Iy,Iz=props
                        ops.geomTransf('Linear',tag,*axis_data[axis][2])
                        ops.element('elasticBeamColumn',tag,n1,n2,*props,tag)
                        weight=A*9.80665*(7.85 if metal else 2.4)
                        qx=-weight*D if axis=='Z' else 0
                        qy=0 if axis=='Z' else -D*(weight+(6.4 if metal else 9.2))
                        point=0 if axis=='Z' else -Lv*(17.6+i+j)
                        ops.eleLoad('-ele',tag,'-type','-beamUniform',qy,0,qx)
                        if point: ops.eleLoad('-ele',tag,'-type','-beamPoint',point,0,.37)
                        frames[name]=(tag,axis,n1,n2,length,qx,qy,point,E,Iy,Iz)
        ops.constraints('Plain')
        ops.numberer('RCM')
        ops.system('BandGeneral')
        ops.test('NormDispIncr',1e-12,30)
        ops.algorithm('Linear')
        ops.integrator('LoadControl',1)
        ops.analysis('Static')
        if ops.analyze(1)!=0: raise ValueError('Reference solve failed')
        ops.reactions()
        reactions=[0.]*6
        for n in range(1,7):
            x,y,_=ops.nodeCoord(n)
            f=ops.nodeReaction(n)
            for a,value in enumerate(f): reactions[a]+=value
            reactions[3]+=y*f[2]
            reactions[4]-=x*f[2]
            reactions[5]+=x*f[1]-y*f[0]
        for i in range(6):
            compare('reaction force kN' if i<3 else 'reaction moment kNm',reactions[i],result['reaction'][i])
        peak=0
        for name,(tag,axis,n1,n2,length,qx,qy,P,E,Iy,Iz) in frames.items():
            f=ops.eleResponse(tag,'localForce')
            row=rows[name]
            a=.37*length
            cuts=[d for d in row['demands'] if d['comboId']==combo]
            if len(cuts)<21: raise ValueError('Missing stations')
            if P and {d['side'] for d in cuts if d['x']==a}!={'left','right'}:
                raise ValueError('Missing one-sided force')
            for d in cuts:
                x=d['x']
                p=P if x>a or x==a and d['side']!='left' else 0
                expected=[-f[0]-qx*x,-f[1]-qy*x-p,-f[2],-f[3],f[4]+f[2]*x,-f[5]+f[1]*x+qy*x*x/2+p*(x-a)]
                for h,key in enumerate(['N','Vy','Vz','T','My','Mz']):
                    compare(key+(' kN' if h<3 else ' kNm'),expected[h],d[key])
                station_count+=1
            ux,uy,uz=axis_data[axis]
            start=ops.nodeDisp(n1)
            end=ops.nodeDisp(n2)
            relative=0
            for index in range(21):
                t=index/20
                x=t*length
                u=(1-t)*dot(start,ux)+t*dot(end,ux)
                v=dot(start,uy)+dot(start[3:],uz)*x+(-f[5]*x**2/2+f[1]*x**3/6+qy*x**4/24+P*max(x-a,0)**3/6)/(E*Iz)
                w=dot(start,uz)-dot(start[3:],uy)*x+(f[4]*x**2/2+f[2]*x**3/6)/(E*Iy)
                peak=max(peak,math.hypot(u,v,w)*1000)
                if combo in ['S','S2']:
                    dv=v-((1-t)*dot(start,uy)+t*dot(end,uy))
                    dw=w-((1-t)*dot(start,uz)+t*dot(end,uz))
                    relative=max(relative,1000*(math.hypot(dv,dw) if axis=='Z' else abs(dv)))
            if combo in ['S','S2']:
                sample=next(c for c in row['serviceByCombo'] if c['comboId']==combo)
                compare('relative service displacement per combination mm',relative,sample['maxServiceDeflectionMm'])
                worst[name]=max(worst[name],relative)
        compare('maximum displacement mm',peak,result['maxDisplacementMm'])
    for name in rows:
        compare('relative service displacement mm',worst[name],rows[name]['maxServiceDeflectionMm'])
    if station_count!=packet['summary']['stationCount']: raise ValueError('Station coverage')
    summaries[phase]={'stations':station_count,'maxDisplacementMm':packet['summary']['maxDisplacementMm']}
ops.wipe()
out={'solver':'OpenSees '+ops.version(),'OpenSeesPy':version('openseespy'),
     'models':summaries,'checks':checks,'absoluteTolerance':1e-7,
     'frame':'2-storey 3D Euler-Bernoulli, fixed bases, 18 nodes, 26 members, 10 section edits, 4 combinations'}
print(json.dumps(out,indent=2))
