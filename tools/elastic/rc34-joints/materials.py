"""Detached RC34 mixed beam-grade study. SI for geometry, MPa, kN and kN.m.
Use Python 3.11+ from the repository root. No application mechanics imported.
This is a numerical sensitivity check, never fabrication or design approval.
"""
import argparse
from collections import Counter
import functools
import hashlib
import json
import math
from pathlib import Path
import runpy

HERE = Path(__file__).resolve().parent
ROOT = next(folder for folder in (*HERE.parents, Path.cwd())
            if (folder/'tools'/'elastic'/'rc31-book.py').is_file())
COMMON = runpy.run_path(str(ROOT / 'tools' / 'elastic' / 'rc31-book.py'))
C675 = '9c647cb7bb3378f46ac79f43ce90d54b778400d3ae5c43388612cd11a1eaa4c3'
GRADES = (30, 36, 40)
SCENARIOS = ('nominal', 'weakestBeam', 'all36', 'all30')
def need(x,msg):
    if not x: raise ValueError(msg)

def read(path):
    def real(token):
        v=float(token)
        need(math.isfinite(v),'non-finite JSON number')
        return v
    return json.loads(path.read_bytes(), object_pairs_hook=COMMON['unique'],parse_constant=real,parse_float=real)

def indexed(seq, field='id'):
    out={r[field]:r for r in seq}
    need(len(out)==len(seq),'duplicate '+field)
    return out

def digest_page(path):
    literal=json.loads(path.read_bytes(),parse_float=COMMON['Literal'],object_pairs_hook=COMMON['unique'])
    m=literal['pages'][0]['model']
    for row in m['analysisCases']:
        for k in ('status','lastRun','staleReason'): row.pop(k,None)
    identity=hashlib.sha256(COMMON['canonical'](m).encode()).hexdigest()
    validate=COMMON['book_model'](path,{'sourceHash':identity},literal['fixtureVersion'])
    return identity,validate

def maximum(rows,k):
    return max(rows,key=lambda v:v[k])

class Study:
    def __init__(self,path):
        self.id,m=digest_page(path)
        self.model=m
        self.width=.675 if self.id==C675 else .66
        self.mm=indexed(m['members'])
        self.nd=indexed(m['nodes'])
        self.jj=indexed(m['designDetails']['connections'],'nodeId')
        self.dd=indexed(m['designDetails']['reinforcement'],'memberId')
        self.cases={c['id']:c for c in m['loadCombinations'] if c['type']=='strength'}
        self.src={row['id']+'@'+str(row['version']):row for row in m['materials']}
        sections={row['id']+'@'+str(row['version']):row for row in m['sections']}
        need(len(self.mm)==39 and len(self.cases)==len(self.jj)==18 and self.dd.keys()==self.mm.keys(),'frame size')
        self.geometry={}; self.fc={}; self.clear={}; self.floors={};self.incident={}; self.planes={}
        self.first={}; self.ties={}
        for key,member in self.mm.items():
            col=key[0]=='C'
            section=sections[member['secId']]
            need(section['shape']=='RECT' and section['dimensionUnit']=='mm','section geometry')
            b,h=(section['params'][k]/1000 for k in ('B','H'))
            self.geometry[key]=(b,h)
            fc=self.fc[key]=self.src[member['matId']]['strength']['concrete']['fck']
            need((col and fc==40 and b==h==self.width) or (not col and fc in GRADES),'grade or section outside pilot')
            d=self.dd[key];steel=self.src[d['barMaterialId']];tie=self.src[d['stirrupMaterialId']]
            need(steel['strength']['steel']['Fy']==400 and steel['elastic']['E']==200000
                 and tie['strength']['steel']['Fy']==500 and d['stirrups']['legs']==2
                 and d['concreteWeight']=='normal' and d['barCoating']=='uncoated'
                 and all(t['area']==t['nominalArea']>0 for t in d['bars']),'material scope')
            a,z=(self.nd[member[k]] for k in ('n1','n2'))
            delta=[z[i]-a[i] for i in 'xyz'];length=math.hypot(*delta)
            need(length==delta[2 if col else 0 if key[1]=='X' else 1]>0,'axes')
            face='jointPanelHeight' if col else 'jointWidth'
            cut=sum(self.jj[n['id']][face]/2 for n in (a,z) if n['id'] in self.jj)
            self.clear[key]=length-cut
            if col:self.ties[key]=(.070,5) # Envelope over the proposed assembly. No seismic credit.
            else:
                need(.260<=b<=(.274 if key[1]=='X' else .266),'beam width')
                need(.806<=h<=.840 if key[1]=='X' else .652<=h<=.683,'beam height')
                count=math.ceil(self.clear[key]/d['stirrups']['spacing']-1e-10)
                need(count==(60 if key[1]=='X' else 42),'clear-span stations')
                self.ties[key]=(self.clear[key]/count,2)
        for node,j in self.jj.items():
            arms=[m for m,x in self.mm.items() if node in (x['n1'],x['n2'])]
            beams=sorted(m for m in arms if m[0]=='B');cols=sorted(m for m in arms if m[0]=='C')
            need(set(arms)==set(j['memberIds']) and len(cols) in (1,2)
                 and j['jointMaterialId']==self.mm[j['columnMemberId']]['matId']
                 and all(j['jointMaterialId']==self.mm[c]['matId'] for c in cols)
                 and j['jointWidth']==j['jointDepth']==self.width
                 and j['jointPanelHeight']==max(self.geometry[k][1] for k in beams)
                 and all(self.geometry[k][0]<.75*j['jointWidth'] for k in beams),'joint identity')
            panel=self.src[j['jointMaterialId']]['strength']['concrete']['fck']
            need(panel==40 and all(self.fc[k]<=panel for k in beams),'pilot panel grade')
            self.incident[node]=(cols,beams)
            self.floors[node]={'nominal':panel,'weakestBeam':min(self.fc[k] for k in beams),'all36':36,'all30':30}
            self.planes[node]={axis:[k for k in beams if k[1]==axis] for axis in 'XY'}

    def anchorage(self):
        results={key:[] for key in SCENARIOS}; through=[]; layers=Counter()
        for node,j in self.jj.items():
            col,beams=self.incident[node]
            aligned=[k for k in beams if k[1]==j.get('jointThroughAxis')]
            if aligned:
                need(len(aligned)==2 and j['jointAnchorageMode']=='special-frame-beam-mixed','through topology')
                a,b=sorted(aligned,key=lambda k:self.mm[k]['n1']==node)
                need(self.mm[a]['n2']==node==self.mm[b]['n1'] and self.dd[a]['bars']==self.dd[b]['bars']
                     and self.dd[a]['endExtension']==self.dd[b]['startExtension']==0,'through continuity')
                through.extend(20*bar['diameter']/j['jointDepth'] for bar in self.dd[a]['bars'])
            shell=j['jointCover']+j['reinforcement']['diameter']
            core=j['jointDepth']-2*shell
            for k in sorted(set(beams)-set(aligned)):
                d=self.dd[k]; side='start' if self.mm[k]['n1']==node else 'end'
                reach=d[side+'Extension']-d['endSetback'+side.title()]
                need(d[side+'FabricationShape']=='straight' and abs(2*reach-core)<1e-9,'far face')
                for i,b in enumerate(d['bars'],1):
                    db=b['diameter']
                    need(abs(db-.0127)<1e-12 and abs(b['y'])+db/2<=j['jointPanelHeight']/2
                         and abs(b['z'])+db/2<=core/2,'D13 straight tip containment')
                    layers[self.fc[k]]+=1
                    avail=core+shell/1.6
                    for key,fc in self.floors[node].items():
                        # Conservative straight mechanism, KDS 14 20 80 4.6.4.
                        tension=3.5*max(8*db,.150,400*db/(5.4*math.sqrt(fc)))
                        # Keep the smaller of accessed concrete strengths in compression.
                        # KDS 14 20 52 4.1.3, normal weight, no reduction credit.
                        comp=max(.200,.043*400*db,.25*db*400/math.sqrt(min(fc,self.fc[k])))
                        results[key].append(dict(node=node,member=k,bar=i,beamFc=self.fc[k],panelFc=fc,
                         available=avail,core=core,requiredTension=tension,requiredCompression=comp,
                         ratio=tension/avail,compressionRatio=comp/core,
                         minPanelFcForTension=(3.5*400*db/(5.4*avail))**2))
        need(len(through)==60 and len(results['nominal'])==336,'endpoint count')
        answer={}
        for key,rows in results.items():
            bad=[q for q in rows if max(q['ratio'],q['compressionRatio'])>1+1e-10]
            answer[key]=dict(worstTension=maximum(rows,'ratio'),worstCompression=maximum(rows,'compressionRatio'),
             outOfRangeEnds=len(bad),affectedJoints=sorted({q['node'] for q in bad}))
        return dict(throughPairs=len(through),straight=len(results['nominal']),byBeamGrade=dict(layers),noShortening=336,
            throughRatio=max(through),scenarios=answer)

    @functools.lru_cache(maxsize=8000)
    def section(self,k,axis,compression):
        """Uniaxial principal-plane equilibrium; compression positive, all bar layers retained."""
        b,h=self.geometry[k]; fc=self.fc[k]
        rotate=k.startswith('C') and axis=='Y'
        if rotate:b,h=h,b
        rows=self.dd[k]['bars']
        result={}
        for sign,label in ((1,'positive'),(-1,'negative')):
            layers=[(h/2+sign*(-v['z'] if rotate else v['y']),v['area']) for v in rows]
            need(all(0<depth<h for depth,_ in layers),'bar outside section')
            def state(c,probable):
                # KDS 14 20 20 4.1.1(3),(8) Table 4.1-2 for 30, 36, 40 MPa.
                block=min(h,.8*c); stress=.85*fc
                C=b*block*stress*1000
                forces=[C]; moments=[C*(h-block)/2]; et=0.; max_cs=0.
                for d,A in layers:
                    strain=.0033*(c-d)/c
                    et=max(et,-strain)
                    sigma=200000*strain;max_cs=max(max_cs,sigma)
                    steel=max(-500 if probable else -400,min(sigma,400))
                    f=(steel-(stress if d<=block else 0))*A*1000
                    forces.append(f);moments.append(f*(h/2-d))
                phi=1 if probable else min(.85,max(.65,.65+.2*(et-.002)/.003))
                return phi*sum(forces)-compression,phi*sum(moments),et,phi,max_cs
            def solve(probable,left,right):
                need(state(left,probable)[0]<=0<=state(right,probable)[0],'no axial bracket')
                for _ in range(52):
                    c=(left+right)/2
                    if state(c,probable)[0]>0:right=c
                    else:left=c
                residue,M,et,phi,sc=state(c,probable)
                need(abs(residue)<1e-6 and M>0,'equilibrium')
                if probable:need(sc<=400.00001,'probable compression steel assumption')
                return c,M,et,phi
            # The physical corner fits slightly break symmetry. Solve N and
            # orthogonal bending together. In local coordinates x is measured
            # from the compressed face, t is lateral. The block edge is x=a+p*t.
            # Its first moments follow by integration, with no polygon clipper.
            def refine(probable,c0,mask=None):
                bars=[(d,A,w['y'] if rotate else w['z']) for (d,A),w in zip(layers,rows)]
                def values(c,theta):
                    co=math.cos(theta);si=math.sin(theta);p=-si/co
                    shift=b/2*abs(si)
                    a=(.8*c-shift)/co
                    need(0<a-abs(p)*b/2 and a+abs(p)*b/2<h,'not full-width block')
                    C=.85*fc*1000*a*b
                    N=C;Q=C*p*b*b/(12*a);M=C*(h/2-a/2-p*p*b*b/(24*a))
                    et=0.;sc=0.
                    for i,(d,A,t) in enumerate(bars):
                        epsilon=.0033*(1-(d*co+t*si+shift)/c)
                        raw=200000*epsilon
                        et=max(et,-epsilon);sc=max(sc,raw)
                        displaced=(d<=a+p*t) if mask is None else (i in mask)
                        F=(max(-500 if probable else -400,min(400,raw))-(.85*fc if displaced else 0))*1000*A
                        N+=F;Q+=F*t;M+=F*(h/2-d)
                    phi=1. if probable else min(.85,max(.65,.65+.2*(et-.002)/.003))
                    return N*phi-compression,Q*phi,M*phi,et,phi,sc
                c,theta=c0,0.
                for _ in range(10):
                    n,q,cap,et,phi,sc=values(c,theta)
                    if abs(n)<1e-8 and abs(q)<1e-9:break
                    eps=1e-7
                    n1,q1,*_=values(c+eps,theta)
                    n2,q2,*_=values(c,theta+eps)
                    A,B,C,D=(n1-n)/eps,(n2-n)/eps,(q1-q)/eps,(q2-q)/eps
                    det=A*D-B*C
                    need(abs(det)>1e-6,'singular tangent')
                    c,theta=c+(B*q-D*n)/det,theta+(C*n-A*q)/det
                    need(c>0 and abs(theta)<.015,'unexpected axis rotation')
                n,q,cap,et,phi,sc=values(c,theta)
                need(abs(n)<1e-6 and abs(q)<1e-7 and cap>0,'rotated section equilibrium')
                if mask is not None:
                    p=-math.tan(theta)
                    a=(.8*c-b/2*abs(math.sin(theta)))/math.cos(theta)
                    if mask!=tuple(i for i,(d,A,t) in enumerate(bars) if d<=a+p*t):
                        return None
                if probable:need(sc<=400.00001,'compression steel yield')
                need(all((d>c0)==(d*math.cos(theta)+t*math.sin(theta)+b/2*abs(math.sin(theta))>c)
                         for d,A,t in bars),'tension layer changed')
                return c,cap,et,phi,theta
            # Centre-point displacement jumps as 0.8*c crosses each layer.
            # Bracket each continuous interval independently and retain all
            # equilibria in this principal-plane screening calculation.
            split=set()
            def branches(probable):
                cuts=sorted({d/.8 for d,_ in layers if 0<d<.8*h})
                bounds=[1e-8,*cuts,h];roots=[]
                for l,r in zip(bounds,bounds[1:]):
                    left=l+1e-12;right=r-1e-12
                    if left>=right or state(left,probable)[0]>0 or state(right,probable)[0]<0:continue
                    init=solve(probable,left,right)
                    refined=refine(probable,init[0])
                    if not any(abs(entry[0][0]-refined[0])<1e-8 for entry in roots):
                        roots.append((refined,init))
                need(roots,'no roots between displacement jumps')
                # C675: a tilted block can cover one fitted corner bar while
                # its near-twin remains outside. Enumerate all strict orders of
                # the five near-face bars over the same small-rotation domain.
                # Each mask is held fixed only inside Newton, then verified
                # against the exact inclined block and both equilibrium residuals.
                if self.id==C675 and k.startswith('C'):
                    edge=[(i,d,u['y'] if rotate else u['z'])
                          for i,((d,A),u) in enumerate(zip(layers,rows)) if d<.12]
                    need(len(edge)==5 and max(v[1][0] for v in roots)<.18,'C675 face scope')
                    d0=max(v[1][0] for v in roots)
                    low,high=math.tan(-.015),math.tan(.015)
                    slopes={low,high}
                    for i,x,t in edge:
                        for j,y,s in edge:
                            if i<j and abs(t-s)>1e-12 and low<(y-x)/(t-s)<high:
                                slopes.add((y-x)/(t-s))
                    masks=set()
                    z=sorted(slopes)
                    for l,r in zip(z,z[1:]):
                        order=[i for i,x,t in sorted(edge,key=lambda u:u[1]+u[2]*(l+r)/2)]
                        for count in range(1,len(edge)):
                            masks.add(tuple(sorted(order[:count])))
                    for mask in sorted(masks):
                        trial=refine(probable,d0,mask)
                        if trial is None:continue
                        if not any(abs(q[0][0]-trial[0])<1e-8 and abs(q[0][4]-trial[4])<1e-8 for q in roots):
                            split.add((trial[0],trial[4]))
                            roots.append((trial,roots[0][1]))
                return sorted(roots,key=lambda x:x[0][1])
            probable=branches(True);design=branches(False)
            (c,Mpr,_,_,theta),(c0,M0,_,_)=probable[0]
            (_,Mr,et,phi,_),(_,Md,_,_)=design[0]
            need(all((d>c0)==(d>r[1][0]) for r in probable for d,A in layers),
                 'alternate root changes tension layer')
            tension=[(d,A) for d,A in layers if d>c0]
            As=sum(A for _,A in tension)
            d=sum(depth*A for depth,A in tension)/As
            result[label]=dict(probable=Mpr,design=Mr,d=d,tensionBars=len(tension),tensionArea=As,
                neutralDepth=c,designTensionStrain=et,phi=phi,rotationRad=theta,
                principalOnly=dict(depth=c0,probable=M0,design=Md),
                distinctRoots={label:[dict(depth=v[0][0],moment=v[0][1],
                    **({'splitLayer':True} if (v[0][0],v[0][4]) in split else {})) for v in roots]
                     for label,roots in [('probable',probable),('design',design)] if len(roots)>1})
        return result

    def static(self):
        groups={}; mapGrade=Counter()
        for k in self.mm:
            if k.startswith('C'): continue
            group=f"{k[1]}-{round(1000*self.geometry[k][0])}x{round(1000*self.geometry[k][1])}-fc{self.fc[k]}"
            mapGrade[group]+=1
            sec=self.section(k,k[1],0.)
            if group in groups:need(sec==groups[group]['section'],'nonuniform group')
            else:groups[group]={'section':sec,'example':k}
        for key in mapGrade:groups[key]['count']=mapGrade[key]
        grades={str(g):dict(alpha=.85,beta=.8,epscu=.0033,stressMPa=.85*g) for g in sorted(set(self.fc.values()))}
        return dict(sourceHash=self.id,units={'length':'m','force':'kN','moment':'kN.m','stress':'MPa'},
         stressBlock=grades,beamGroups=groups,gradeCountByMember=dict(Counter(self.fc.values())),
         panelGrades=self.floors,anchorage=self.anchorage(),panelMaterialCount=dict(Counter(v['nominal'] for v in self.floors.values())),
         restrictions=['No slab input. KDS 14 20 20 4.6.2(1) load transfer remains NOT_CHECKED.',
            'Nominal panel material and beam-end demand are separate. Verify actual panel and slab concrete pours.',
            'Scenarios are fixed-action sensitivities only. No inferred grade changes or alternative load cases.',
            'Five-leg candidate confinement and 1.25fy are numerical assumptions, no certification.',
            'All straight bar ends reach the far confined face exactly. No geometric shortening margin.'],
         status='NOT_CHECKED',designTransferAllowed=False)

    def case_member(self,k,axis,combo,force):
        col=k[0]=='C'
        Pu=-force['N'] if col else 0.
        need(Pu>0 if col else abs(force['N'])<1e-8,'member axial state')
        sec=self.section(k,axis,Pu)
        b,h=self.geometry[k];fc=self.fc[k];s,legs=self.ties[k]
        d=min(z['d'] for z in sec.values())
        plastic=sum(z['probable'] for z in sec.values())/self.clear[k]
        largestPlastic=sum(max(v['moment'] for v in z['distinctRoots'].get('probable',[{'moment':z['probable']}]))
                         for z in sec.values())/self.clear[k]
        elastic=abs(force['Vz'] if col and axis=='Y' else force['Vy'])
        gravity=sum(v['w']*combo['factors'].get(v['case'],0) for v in self.model['loads'] if v.get('member')==k)
        Ve=max(elastic,plastic+gravity*self.clear[k]/2)
        VeMax=max(elastic,largestPlastic+gravity*self.clear[k]/2)
        detail=self.dd[k]
        tie=detail['stirrups'];A=tie['area'];ea=500000.
        cover=detail['cover']
        T=abs(force['Tq'])
        Tlimit=.75*math.sqrt(fc)/12*(b*h)**2/(2*(b+h))*1000*math.sqrt(1+3*Pu/(1000*b*h*math.sqrt(fc)))
        a=b-2*cover-tie['diameter'];c=h-2*cover-tie['diameter']
        At=T*s/(2*.75*.85*a*c*ea)
        upper=.2*fc*(1-fc/250)*b*d*1000
        def shear(legs,s):
            v=legs*A*ea*d/s
            max_spacing=min(d/2,.60)/(2 if v>math.sqrt(fc)*b*d*1000/3 else 1)
            return max(Ve/(.75*min(upper,v)),s/max_spacing)
        net=legs*A-2*At
        need(net>0 and d>0 and a>0 and c>0,'steel or cover')
        vnet=.75*min(upper,net*ea*d/s)
        combined=math.hypot(Ve/(b*d),T*2*(a+c)/(1.7*(a*c)**2))/(.75*2*math.sqrt(fc)*1000/3)
        transverse=(Ve*s/(.75*ea*d)+2*At)/(legs*A)
        ratio=max(shear(legs,s),combined,transverse,At/A,Ve/vnet)
        # The shear ratio can only grow linearly or more slowly as Ve rises.
        ratioUpper=ratio*VeMax/Ve
        return dict(member=k,axis=axis,combo=combo['id'],Pu=Pu,Ve=Ve,VeMax=VeMax,ratioUpper=ratioUpper,
            T=T,Tlimit=Tlimit,torsion=T/Tlimit,
            ratio=ratio,perimeter=shear(2,tie['spacing']),axialRatio=Pu/(100*fc*b*h),section=sec,
            minDesign=min(z['design'] for z in sec.values()),
            maxDesign=max(v['moment'] for z in sec.values()
                   for v in z['distinctRoots'].get('design',[{'moment':z['design']}])))

    def run(self,path):
        raw=read(path)
        need(raw['sourceHash']==self.id,'book/analysis source mismatch')
        responses=indexed(raw['responses'])
        need(set(responses)=={c['id'] for c in self.model['loadCombinations']} and len(responses)==21,'all combinations')
        rows=[]; actions={}
        for key,combo in self.cases.items():
            r=responses[key]
            need(r.get('mesh',{}).get('converged') and r['profileHash']==next(iter(responses.values()))['profileHash'],'mesh')
            forces=indexed(r['forces'])
            need(forces.keys()==self.mm.keys(),'full member forces')
            for k,force in forces.items():
                need(all(math.isfinite(force[g]) for g in ('N','Vy','Vz','Tq')),'nonfinite member state')
                for axis in ('XY' if k[0]=='C' else k[1]):
                    value=self.case_member(k,axis,combo,force);rows.append(value)
                    actions.setdefault((k,axis),{})[key]=value
        need(len(rows)==1026 and len(actions)==57,'member axis count')
        panels=[];relation=[]
        for node,(cols,beams) in self.incident.items():
            j=self.jj[node]
            area=j['jointWidth']*j['jointDepth']
            for axis,members in self.planes[node].items():
                if not members: raise ValueError('missing beam plane')
                # Keep all beam bars in tension and an adverse adjacent-column shear.
                # These envelopes do not establish signed equilibrium or include a slab.
                steel=sum(q['area'] for k in members for q in self.dd[k]['bars'])*500000
                adjacent=max(a['VeMax'] for k in cols for a in actions[k,axis].values())
                force=steel+adjacent;factor=.75*area*1000
                values={}
                for s,fc in self.floors[node].items():
                    capacity=factor*math.sqrt(fc)
                    values[s]=dict(fc=fc,capacity=capacity,ratio=force/capacity,margin=capacity-force)
                panels.append(dict(node=node,axis=axis,steel=steel,adjacent=adjacent,envelope=force,
                    minFc=(force/factor)**2,scenarios=values))
                for key in self.cases:
                    c=sum(actions[k,axis][key]['minDesign'] for k in cols)
                    b=sum(actions[k,axis][key]['maxDesign'] for k in members)
                    relation.append(dict(node=node,axis=axis,combo=key,ratio=1.2*b/c,
                        axial=max(actions[k,axis][key]['axialRatio'] for k in cols)))
        need(len(panels)==36 and len(relation)==648,'joint count')
        scenario={}
        for label in SCENARIOS:
            worst=max(panels,key=lambda q:q['scenarios'][label]['ratio'])
            bad=[v for v in panels if v['scenarios'][label]['ratio']>1]
            scenario[label]=dict(critical={k:worst[k] for k in ('node','axis','minFc','envelope','adjacent','steel')},
              **worst['scenarios'][label],planesOverBound=len(bad),jointsOverBound=sorted({v['node'] for v in bad}))
        strip=lambda item:{k:v for k,v in item.items()if k!='section'}
        peak={k:strip(maximum(rows,k))for k in ('torsion','axialRatio','ratio','perimeter')}
        for group in ('BX','BY','C'):
            peak[group]=strip(maximum([z for z in rows if z['member'].startswith(group)],'ratio'))
        return dict(sourceHash=self.id,fileDigest=hashlib.sha256(path.read_bytes()).hexdigest(),
          independentReanalysis=False,method=path.stem,memberCases=len(rows),relationCases=len(relation),
          columnBeamBound=maximum(relation,'ratio'),axialThresholdCases=sum(v['axial']>1 for v in relation),
          maxVeChoiceIncrease=max(v['VeMax']-v['Ve'] for v in rows),worstRatioUpper=max(v['ratioUpper'] for v in rows),
          perimeterCasesOver=sum(z['perimeter']>1 for z in rows),trialCasesOver=sum(z['ratioUpper']>1 for z in rows),
          torsionNotNegligible=sum(z['torsion']>1 for z in rows),peak=peak,panels=scenario,
          planes=panels,representative=[maximum(list(cases.values()),'ratio') for cases in actions.values()],
          designTransferAllowed=False,status='NOT_CHECKED')


def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('candidate',choices=['P','T','W','J0','S40','C675'])
    ap.add_argument('--work',type=Path,required=True)
    ap.add_argument('--out',type=Path,required=True)
    ap.add_argument('--result',nargs='*',choices=['direct','linear'],default=[])
    args=ap.parse_args()
    name=args.candidate
    folder=args.work/('fit'+name)
    a=Study(folder/'test-book.json')
    need((name=='C675')==(a.id==C675),'C675 input identity')
    value=a.static()
    def save(suffix,v):
        dest=args.out/(name+'-material-'+suffix+'.json')
        with dest.open('x',encoding='utf8',newline='\n') as stream:
            print(json.dumps(v,indent=2,ensure_ascii=False,allow_nan=False),file=stream)
    save('static',value)
    print(name,a.id,[(key,r['outOfRangeEnds'])for key,r in value['anchorage']['scenarios'].items()])
    for file in args.result:
        calc=a.run(folder/(file+'.json'))
        save(file,calc)
        print(name,file,{s:calc['panels'][s]['ratio'] for s in SCENARIOS},calc['peak']['ratio']['ratio'],
            calc['peak']['torsion']['torsion'],calc['columnBeamBound']['ratio'])
if __name__=='__main__':main()
