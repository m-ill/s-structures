"""RC34: recover signed actions from paired end moments and a rigid-floor free body.
Reads static responses only. No frame solves, nominal-case force substitution or design credit.
Run Python 3.11+ from the checkout with materials.py in the same directory.
"""
import argparse
from copy import deepcopy
from collections import defaultdict
import hashlib
import json
import math
from pathlib import Path
from materials import COMMON, Study, indexed, need, read

REACT=('rx','ry','rz','rmx','rmy','rmz')
MODES=('direct','linear')
TOL=1e-6
def peak(values):
    out=0.
    for v in values:
        need(math.isfinite(v),'non-finite component')
        out=max(abs(v),out)
    return out
def digest(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def highest(rows,key):return max(rows,key=lambda x:x[key])

class Eccentric(Study):
    def __init__(self,path):
        super().__init__(path)
        book=json.loads(path.read_bytes(),parse_float=COMMON['Literal'],object_pairs_hook=COMMON['unique'])
        self.literal=book['pages'][0]['model']
        for c in self.literal['analysisCases']:
            for field in ('lastRun','staleReason','status'):c.pop(field,None)
        self.grid=[0,3.6,6.6,9.6]
        self.through=self.anchorage()['throughPairs']
        need({(v['x'],v['y'],v['z']) for v in self.nd.values()}==
             {(x,y,z) for x in (0,4.6) for y in (0,3.4,6.8) for z in self.grid}
             and all((v.get('support')=='fixed')==(v['z']==0) for v in self.nd.values())
             and not self.model['links'] and len(self.nd)==24,'three-storey frames only')
        self.level={z:{k for k,n in self.nd.items() if n['z']==z} for z in self.grid}
        diaphragms=[set(v['nodeIds'])for v in self.model['diaphragms'] if v['type']=='rigid']
        need(len(diaphragms)==3 and all(self.level[z] in diaphragms for z in self.grid[1:]),'rigid floors')
        self.base=self.level[0]
        self.lower={m['n2']:k for k,m in self.mm.items() if k[0]=='C'}
        self.upper={m['n1']:k for k,m in self.mm.items() if k[0]=='C'}
        self.bm=sorted((k for k in self.mm if k[0]=='B'),
                          key=lambda k:self.nd[self.mm[k]['n1']][k[1].lower()])
        self.L={}
        for k,m in self.mm.items():
            need(m['localAxis']==dict(roll=0,strongAxis='z')
                and m['releases']==dict(i='rigid',j='rigid'),'local axes and releases')
            self.L[k]=math.dist([self.nd[m['n1']][i] for i in 'xyz'],[self.nd[m['n2']][i] for i in 'xyz'])
        need(len({(m['matId'],m['secId']) for k,m in self.mm.items() if k[0]=='C'})==1
             and self.lower.keys()==self.jj.keys() and len(self.upper)==18
             and all(len({self.L[self.lower[n]] for n in self.level[z]})==1 for z in self.grid[1:]),
             'equal six-column torsional stiffness by floor')

    def load(self,record):
        """Rebuild eccentric loads. Hash JS decimal order and test floor resultants independently."""
        tag,off,combo=record['pattern'],record['offset'],self.cases[record['comboId']]
        need(off in (-.05,.05) and tag in ('EX','EX-NEG','EY','EY-NEG') and combo['factors'].get(tag)==1,
             'eccentric case')
        j='XY'.index(tag[1]);arm=(7.2,5.)[j]*off;mid=(3.4,2.3)[j]
        loads=deepcopy(self.model['loads']);raw=deepcopy(self.literal)
        pos={n:v['yx'[j]]-mid for n,v in self.nd.items()}
        errors=[]
        for z in self.grid[1:]:
            items=[(i,u) for i,u in enumerate(loads) if u['case']==tag and u['node'] in self.level[z]]
            need(len(items)==6 and {u['node']for _,u in items}==self.level[z]
                 and all(u['type']=='nodal' and u['dir']==('-' if tag.endswith('NEG')else '+')+'xy'[j]
                         for _,u in items),'load identity')
            F=J=0.
            for _,u in items:
                F+=u['P'];J+=pos[u['node']]**2
            for i,u in items:
                u['P']+=arm*F*pos[u['node']]/J
                need(u['P']>0 and raw['loads'][i]['id']==u['id'],'shifted nodal load')
                raw['loads'][i]['P']=u['P']
            errors.extend((math.fsum(u['P'] for _,u in items)-F,
                math.fsum(u['P']*pos[u['node']] for _,u in items)-arm*F))
        need(hashlib.sha256(COMMON['canonical'](raw).encode()).hexdigest()==record['sourceHash']
             and peak(errors)<1e-9,'eccentric input hash and first moment')
        fx,w=self.load_vectors(combo,loads)
        return combo,fx,w,peak(errors)

    def load_vectors(self,combo,loads):
        fx={n:[0.,0.,0.] for n in self.nd}
        w={k:0. for k in self.mm}
        for u in loads:
            factor=combo['factors'].get(u['case'],0)
            if u['type']=='nodal':
                fx[u['node']]['xyz'.index(u['dir'][1])]+=u['P']*factor*(-1 if u['dir'][0]=='-' else 1)
            else:
                need(u['type']=='udl' and u['dir']=='-z' and u['member'] in self.bm,'uniform gravity loads')
                w[u['member']]+=factor*u['w']
        return fx,w

    def recover(self,record,data,method,fx,w):
        direct=method=='direct'
        p=data['physical'];q=indexed(data['rows'],'entityId')
        need(q.keys()==self.mm.keys() and p['memberResults'].keys()==self.mm.keys() and
             p['disp'].keys()==self.nd.keys() and set(p['reactions'])==self.base
             and all(len(v['end'])==12 for v in p['memberResults'].values())
             and all(len(v)==6 for v in p['disp'].values()),'complete paired results')
        field='secondOrder' if direct else 'firstOrder'
        e={k:[0.]*12 for k in self.mm}
        # Local beam y is global z. Local column y,z are global x,y.
        for k,row in q.items():
            L=self.L[k];a=e[k]
            axes=indexed(row['moments'],'axis')
            need(set(axes)=={'My','Mz'},'moments')
            for i,axis in enumerate(('My','Mz')):
                ends=axes[axis]['diagnostic']['ends']
                need(len(ends)==2 and all(v['physicalEnd'] and abs(v['x']-x)<1e-8
                       and math.isfinite(v[field]) for v,x in zip(ends,(0,L))),'true ends only')
                a[4+i]=(1-2*i)*ends[0][field]
                a[10+i]=(2*i-1)*ends[1][field]
        return self.balance(record,p,method,fx,w,e)

    def balance(self,record,p,method,fx,w,e):
        """Rebuild forces from member end moments. Also used for service cases
        whose analysis files have end vectors but no stability diagnostics."""
        direct=method=='direct';checks={}
        need(e.keys()==self.mm.keys() and all(len(x)==12 for x in e.values()),'member end vectors')
        for k,a in e.items():
            L=self.L[k]
            a[1]=w[k]*L/2+(a[5]+a[11])/L;a[7]=w[k]*L-a[1]
            a[2]=-(a[4]+a[10])/L;a[8]=-a[2]
        checks['beamInPlane']=peak(e[k][j] for k in self.bm for j in (2,4,8,10))
        M={n:[0.,0.] for n in self.jj}
        for k,m in self.mm.items():
            for i,n in enumerate((m['n1'],m['n2'])):
                if n in self.base:continue
                if k[0]=='C':
                    for a in (0,1):M[n][a]+=e[k][6*i+4+a]
                elif k[1]=='X':M[n][1]-=e[k][6*i+5]
                else:M[n][0]+=e[k][6*i+5]
        # Each collinear beam chain is a tree. Transfer torque from the free leaf.
        for k in self.bm:
            m=self.mm[k];u,v=m['n1'],m['n2'];a='XY'.index(k[1])
            e[k][3]=-M[u][a];e[k][9]=-e[k][3]
            M[u][a]+=e[k][3];M[v][a]+=e[k][9]
        checks['jointXYMoments']=peak(v for pair in M.values() for v in pair)
        shear=[]
        for z in self.grid[:0:-1]:
            H=[]; T=[]
            for n in sorted(self.level[z]):
                k=self.lower[n];a=e[k];b=e[self.upper[n]] if n in self.upper else [0.]*12
                beams=self.incident[n][1]
                a[0]=b[0]+sum(e[m][1 if self.mm[m]['n1']==n else 7] for m in beams)-fx[n][2]
                a[6]=-a[0]
                if direct:
                    # Cross-check the recovered force against the saved 2nd-order end vector.
                    d=p['disp'];u=self.mm[k]['n1']
                    for j in (0,1):
                        a[1+j]+=a[0]*(d[n][j]-d[u][j])/self.L[k];a[7+j]=-a[1+j]
                hx,hy=(a[7+j]+b[1+j]-fx[n][j] for j in (0,1))
                H.append((hx,hy))
                T.append((self.nd[n]['x']-2.3)*hy-(self.nd[n]['y']-3.4)*hx+b[3])
            shear.extend((sum(v) for v in zip(*H)))
            torque=math.fsum(T)/6
            for n in self.level[z]:
                a=e[self.lower[n]];a[3]=torque;a[9]=-torque

        checks['floorShear']=peak(shear)
        reactions=indexed(record[method]['reactions'],'node')
        need(reactions.keys()==self.base and record[method]['mesh'] in (4,6,8,12),'reference supports')
        for j,key in enumerate(REACT):
            checks['support-'+key]=peak(e[self.upper[n]][(1,2,0,4,5,3)[j]]-
                (fx[n][j] if j<3 else 0.)-reactions[n][key] for n in self.base)
        if direct:
            checks['supportPhysical']=peak(v[r]-reactions[n][r] for n,v in p['reactions'].items() for r in REACT)
            checks['allDirectEnds']=peak(v-p['memberResults'][k]['end'][i] for k,a in e.items() for i,v in enumerate(a))
            e={k:a['end'] for k,a in p['memberResults'].items()}
        else:
            checks['compatibility'],_=self.compatibility(e,w)
            need(checks['compatibility']<1e-9,str(checks))
        need(all(math.isfinite(v) and v<TOL for v in checks.values()),str(checks))
        return e,checks

    def compatibility(self,e,w):
        """Integrate the linear curvature + shear once from the fixed bases.
        Verify the redundant paths on all beams and the common diaphragm rotation.
        """
        sec={r['id']+'@'+str(r['version']):r.get('properties') for r in self.model['sections']}
        d={n:[0.]*6 for n in self.base};errors=[]
        def at(k):
            m=self.mm[k];p=sec[m['secId']];mat=self.src[m['matId']]['elastic']
            E=1000*mat['E'];G=1000*mat['G'];return E,G,p,self.L[k],e[k]
        def flex(theta,Vi,Mi,L,EI,GA,q=0.):
            rot=theta+(-Mi*L+Vi*L**2/2-q*L**3/6)/EI
            shift=theta*L+(-Mi*L**2/2+Vi*L**3/6-q*L**4/24)/EI+(-Vi*L+q*L**2/2)/GA
            return shift,rot
        for z in self.grid[1:]:
            for n in sorted(self.level[z]):
                k=self.lower[n];E,G,p,L,a=at(k);u=d[self.mm[k]['n1']]
                x,b=flex(u[4],a[1],a[5],L,.70*E*p['Iz'],G*p['Ay'])
                y,r=flex(-u[3],a[2],-a[4],L,.70*E*p['Iy'],G*p['Az'])
                d[n]=[u[0]+x,u[1]+y,u[2]-a[0]*L/(E*p['A']),-r,b,u[5]-a[3]*L/(G*p['J'])]
            ref=min(self.level[z]);r=d[ref][5]
            for n in self.level[z]:
                errors.extend((d[n][5]-r,d[n][0]-d[ref][0]+r*(self.nd[n]['y']-self.nd[ref]['y']),
                                      d[n][1]-d[ref][1]-r*(self.nd[n]['x']-self.nd[ref]['x'])))
        for k in self.bm:
            E,G,p,L,a=at(k);u,v=(d[self.mm[k][key]] for key in ('n1','n2'))
            i=0 if k[1]=='X' else 1;sign=2*i-1
            y,r=flex(sign*u[4-i],a[1],a[5],L,.35*E*p['Iz'],G*p['Ay'],w[k])
            errors.extend((u[2]+y-v[2],sign*v[4-i]-r,u[3+i]-a[3]*L/(G*p['J'])-v[3+i]))
        return peak(errors),d

    def hoops(self):
        """Unreduced Ash. Count only nominal tie legs in this sensitivity.
        Pitch verification is separate from support, bend and anchorage qualification.
        """
        rows=[];members={};levels=ties=0
        columns=[k for k in self.mm if k[0]=='C']
        for k in self.mm:
            d=self.dd[k];col=k in columns;s=d['stirrups']['spacing']
            num=math.ceil(self.clear[k]/s-1e-10)
            if col:
                num+=num%2
                members[k]=self.clear[k]/num
                rows.append((k,'column',members[k]))
                need(len(d['crossTieBarPairs'])==6 and abs(d['cover']-.04)<1e-10,'column geometry')
            else:
                need(abs(self.ties[k][0]*num-self.clear[k])<1e-10,'beam pitch')
            levels+=num;ties+=num*len(d['crossTieBarPairs'])
        for n,j in self.jj.items():
            d=self.dd[j['columnMemberId']]
            s=j['reinforcement']['spacing'];x=j['jointPanelHeight']/s
            need(x>1 and abs(x-round(x))<1e-9 and not round(x)%2 and
                 all(j['reinforcement'][k]==d['stirrups'][k] for k in ('area','diameter','legs')),'panel cage')
            rows.append((n,'panel',s));levels+=round(x);ties+=6*round(x)
            for k in self.incident[n][0]:
                rows.append((n+'-'+k,'interface',(members[k]+s)/2))
        need(len(rows)==66 and all(s<=.07+1e-10 for k,zone,s in rows),'column and panel pitches')
        c=self.dd[columns[0]];hoop=c['stirrups']
        need(all(self.dd[k]['stirrups']['area']==hoop['area'] and
                 self.dd[k]['stirrups']['diameter']==hoop['diameter'] for k in columns),'uniform tie area')
        core=self.width-2*c['cover'];hc=core-hoop['diameter']
        coefficients=(.30*hc*40/500*((self.width/core)**2-1),.09*hc*40/500)
        coeff=max(coefficients)
        bar=hoop['area']
        compare={}
        for legs in (2,3,4,5):
            limit=legs*bar/coeff
            over=[k for k,zone,s in rows if s>limit+1e-10]
            compare[legs]=dict(providedMM2=legs*bar*1e6,limitMM=limit*1e3,
               ratioAt70=.070/limit,exceed=len(over),locations=over if legs>=4 else None)
        return dict(levels=levels,ties=ties,regions=len(rows),facesPerRegion=2,
            pitchMM={zone:max(s for _,t,s in rows if zone==t)*1e3 for zone in ('column','interface','panel')},
            requiredMM2At70=[v*70000 for v in coefficients],byNominalLegCount=compare)

    def action(self,c,e):
        member={}
        for k,a in e.items():
            f={'N':-a[0],'Tq':-a[3],'Vy':max(-a[1],a[7],key=abs),'Vz':max(-a[2],a[8],key=abs)}
            for axis in ('XY' if k[0]=='C' else k[1]):
                r=self.case_member(k,axis,c,f)
                r['elastic']=abs(f['Vz' if k[0]=='C' and axis=='Y' else 'Vy'])
                if k[0]=='C':
                    # Same compression, torsion and height, vary shear legs only.
                    d=min(v['d'] for v in r['section'].values())
                    t=self.dd[k]['stirrups']; A=t['area']
                    aoh=(self.width-2*self.dd[k]['cover']-t['diameter'])**2
                    at=r['T']*.07/(2*.75*.85*aoh*500000)
                    limit=.2*40*(1-40/250)*self.width*d*1000
                    for j in range(2,6):
                        v=.75*min(limit,(j*A-2*at)*500000*d/.07)
                        need(v>0,'positive residual shear resistance')
                        dt=2*at
                        flow=(r['VeMax']*.07/(.75*500000*d)+dt)/(j*A)
                        web=math.hypot(r['VeMax']/(self.width*d),r['T']*4*math.sqrt(aoh)/(1.7*aoh*aoh))
                        vs=j*A*500000*d/.07
                        space=min(d/2,.60)/(2 if vs>math.sqrt(40)*self.width*d*1000/3 else 1)
                        r['steel'+str(j)]=r['VeMax']/v
                        r['trial'+str(j)]=max(flow,r['VeMax']/v,at/A,.07/space,web/(500*math.sqrt(40)))
                    need(r['trial5']<=r['ratioUpper']+1e-10,'five-leg envelope')
                member[k,axis]=r
        return member

    def planes_for(self,c,e,w,member):
        for n,(cols,_) in self.incident.items():
            j=self.jj[n]
            for axis,beams in self.planes[n].items():
                idx=1 if axis=='X' else 2
                v=[-e[self.lower[n]][6+idx],e[self.upper[n]][idx] if n in self.upper else 0.]
                co=[member[k,axis] for k in cols];be=[member[k,axis] for k in beams]
                cap=.75*math.sqrt(self.floors[n]['nominal'])*j['jointWidth']*j['jointDepth']*1000
                # KDS 14 20 80 4.5.2: same axial forces, two compatible sway directions.
                def orient(k,sgn):
                    q=sgn if self.mm[k]['n1']==n else -sgn
                    if k[0]=='C' and axis=='Y':q=-q
                    return member[k,axis]['section']['positive' if q>0 else 'negative']
                direction=[]
                for sgn in (-1,1):
                    b=sum(max(v['moment'] for v in orient(k,sgn)['distinctRoots'].get('design',
                          [{'moment':orient(k,sgn)['design']}])) for k in beams)
                    z=sum(orient(k,sgn)['design'] for k in cols)
                    direction.append(1.2*b/z)
                b=sum(r['maxDesign'] for r in be)
                z=sum(r['minDesign'] for r in co)
                relation=1.2*b/z
                need(max(direction)<=relation+1e-10,'column-beam bound')
                total=active=signed=gross=0.;face={}
                for k in beams:
                    a=e[k];t=j['jointWidth']/2
                    # End action at support face moved inwards under concurrent UDL.
                    m=(a[5]-a[1]*t+w[k]*t*t/2 if self.mm[k]['n1']==n
                       else a[11]+a[7]*t-w[k]*t*t/2)
                    face[k]=m
                    sgn=1 if m>=0 else -1
                    total+=500000*sum(u['area'] for u in self.dd[k]['bars'])
                    active+=500000*max(vv['tensionArea'] for vv in member[k,axis]['section'].values())
                    signed+=sgn*500000*orient(k,sgn)['tensionArea']
                    gross+=1.5*m/self.geometry[k][1]
                # Whole horizontal cut through a zero-axial joint. At the two faces let
                # T1,T2 be total tension. Each matching compression resultant is Ti.
                # Positive and negative traction budgets are each T1+T2. Opposite
                # bar tensions at equal elevations cancel their common part above
                # every cut. The two remaining budgets use max(t1,t2) per pair,
                # not their sum. This cannot qualify local bond or strut stresses.
                through=0;unique=total;union=active;common=[]
                if len(beams)==2:
                    left,right=sorted(beams,key=lambda k:self.mm[k]['n1']==n)
                    dl,dr=self.dd[left],self.dd[right]
                    need(j.get('jointThroughAxis')==axis and dl['bars']==dr['bars']
                       and dl['barMaterialId']==dr['barMaterialId'] and not dl['lapRequired']
                       and not dr['lapRequired'] and dl['endSetbackEnd']==dr['endSetbackStart']==0
                       and self.mm[left]['n2']==n==self.mm[right]['n1'],'unpaired through bars')
                    bars=dl['bars'];through=len(bars);unique=500000*sum(t['area'] for t in bars)
                    def ids(k,s):
                        v=orient(k,s);h=self.geometry[k][1];t=v['rotationRad']
                        sign=1 if v is member[k,axis]['section']['positive'] else -1
                        indices={i for i,r in enumerate(bars) if (h/2+sign*r['y'])*math.cos(t)
                            +r['z']*math.sin(t)+self.geometry[k][0]/2*abs(math.sin(t))>v['neutralDepth']}
                        need(len(indices)==v['tensionBars'] and abs(sum(bars[i]['area'] for i in indices)
                             -v['tensionArea'])<1e-12,'through tension layer')
                        return indices
                    unions=[]
                    for s in (-1,1):
                        p,q=ids(left,s),ids(right,s)
                        common.append(len(p&q))
                        unions.append(500000*sum(bars[i]['area'] for i in sorted(p|q)))
                    union=max(unions)
                    need(union<=unique+1e-9 and union<=active+1e-9,'horizontal cut budget')
                axialError=sum(max(abs(e[k][0]),abs(e[k][6]))for k in beams)
                need(axialError<1e-7,'beam axial action')
                adj=highest(co,'VeMax')
                demand=total+adj['VeMax']
                need(active<=total+1e-9 and peak(v)<=adj['VeMax']+1e-9 and
                     abs(signed)<=active+1e-9,'panel action hierarchy')
                yield dict(node=n,axis=axis,capacity=cap,allSteel=total,tension=active,
                   column=adj['member'],Pu=adj['Pu'],adjacent=adj['VeMax'],faceM=face,
                   signedColumnShears=v,upperDemand=demand,margin=cap-demand,
                   maxExtraAreaMM2=(cap-demand)*2,requiredFc=40*(demand/cap)**2,
                   upper=demand/cap,activeUpper=(active+adj['VeMax'])/cap,
                   throughBars=through,sharedTensionBars=common,uniqueSteel=unique,activeUnion=union,
                   uniqueCut=(unique+adj['VeMax']+axialError)/cap,
                   flexuralCut=(union+adj['VeMax']+axialError)/cap,
                   actualVAdverse=(active+peak(v))/cap,faceSignDiagnostic=peak(signed-x for x in v)/cap,
                   grossDiagnostic=peak(gross-x for x in v)/cap,relation=relation,paired=max(direction),
                   minColumnDesign=z,maxBeamDesign=b,additionalBeamMoment=z/1.2-b,
                   axial=max(r['axialRatio'] for r in co))

def envelope(members,planes):
    def pick(rows,key):
        v=highest(rows,key)
        return {k:x for k,x in v.items() if k!='section'}
    out={}
    columns=[v for v in members if v['member'].startswith('C')]
    for label in ('C','BX','BY'):
        group=[v for v in members if v['member'].startswith(label)]
        out[label]=pick(group,'ratioUpper')
    sensitivity={}
    for j in (2,3,4,5):
        key='trial'+str(j);res='steel'+str(j)
        p=highest(columns,key)
        sensitivity[j]=dict(over=sum(x[key]>1 for x in columns),peak=p[key],
                            maxResidualRatio=highest(columns,res)[res],Ve=p['VeMax'],
                            residualCapacity=p['VeMax']/p[res],
                            member=p['member'],axis=p['axis'],case=p['case'])
    p=pick(planes,'upper')
    maxima={k:max(v[k] for v in planes) for k in ('upper','activeUpper','uniqueCut','flexuralCut','actualVAdverse',
        'faceSignDiagnostic','grossDiagnostic','relation','paired','axial')}
    return dict(memberAxisCases=len(members),columnAxisCases=len(columns),panelPlaneCases=len(planes),
        over=dict(trial=sum(v['ratioUpper']>1 for v in members),
               originalPerimeter=sum(v['perimeter']>1 for v in members),
               panel=sum(v['upper']>1 for v in planes),relation=sum(v['relation']>1 for v in planes),
               axialThreshold=sum(v['axial']>1 for v in planes),torsion=sum(v['torsion']>1 for v in members)),
        criticalMembers=out,torque=pick(members,'torsion'),columnShearAt70=sensitivity,
        largestElasticToVe=max(v['elastic']/v['VeMax'] for v in members),
        maxima=maxima,criticalPanel=p,criticalRelation=pick(planes,'relation'),
        criticalUniqueCut=pick(planes,'uniqueCut'),criticalFlexuralCut=pick(planes,'flexuralCut'),
        throughCases=sum(q['throughBars']>0 for q in planes),
        minMomentHeadroom=min(v['additionalBeamMoment']for v in planes))

def test_recovery(a,r,data,fx,w):
    """Read-only perturbations. The last one is self-equilibrated but not compatible."""
    def reject(reason,fn):
        try:fn()
        except ValueError as ex:
            need(reason in str(ex),'unexpected rejection: '+str(ex))
            return reason
        raise ValueError('undetected alteration: '+reason)
    outcomes=[]
    outcomes.append(reject('eccentric input hash',lambda:a.load({**r,'offset':-r['offset']})))
    q=deepcopy(data);q['rows'].pop()
    outcomes.append(reject('complete paired results',lambda:a.recover(r,q,'linear',fx,w)))
    q=deepcopy(data);q['physical']['memberResults']['C100']['end'][3]+=.001
    outcomes.append(reject('allDirectEnds',lambda:a.recover(r,q,'direct',fx,w)))
    q=deepcopy(data);ix=indexed(q['rows'],'entityId')
    for k,inc in (('BY300',1.),('BY310',-1.)):
        moments=indexed(ix[k]['moments'],'axis')
        for end in moments['Mz']['diagnostic']['ends']:end['firstOrder']+=inc
    outcomes.append(reject('compatibility',lambda:a.recover(r,q,'linear',fx,w)))
    return outcomes

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('book',type=Path);ap.add_argument('offsets',type=Path)
    ap.add_argument('--trial',type=Path)
    ap.add_argument('--out',type=Path,required=True)
    args=ap.parse_args()
    a=Eccentric(args.book);manifest=read(args.offsets)
    keys={(c,k) for c in a.cases if c.startswith(('MAX-E','MIN-E')) for k in (-.05,.05)}
    rows=manifest['rows']
    need(manifest['sourceHash']==a.id and len(rows)==len(keys)==16
         and {(v['comboId'],v['offset']) for v in rows}==keys and
         len({v['sourceHash']for v in rows})==8,'manifest completeness')
    hoops=a.hoops()
    inputs={p.resolve() for p in (args.book,args.offsets,args.trial) if p}
    need(args.out.resolve() not in inputs and args.out.resolve().parent!=args.offsets.resolve().parent,
         'use a separate output directory')
    if args.trial:
        trial=read(args.trial)
        need(trial['sourceHash']==a.id and trial['geometryStatus']=='OK'
             and not trial['designTransferAllowed'] and not trial['appliedToModel']
             and not trial['qualifiedSeismicCredit'] and not trial['fabricationApproved']
             and trial['quantity']['levels']==hoops['levels'] and trial['quantity']['ties']==hoops['ties']
             and trial['columns']==18 and trial['faces']==42 and trial['interfaces']==30,'trial match')
        hoops.update(trialHash=trial['trialHash'],trialFile=digest(args.trial))
    checks={m:defaultdict(float) for m in MODES}
    full={m:([],[]) for m in MODES};trace=[]
    for r in rows:
        c,fx,w,err=a.load(r)
        src=args.offsets.parent/(r['comboId']+'-'+r['sourceHash']+'.json')
        data=read(src)
        need(data['sourceHash']==r['sourceHash'] and data['comboId']==c['id']
             and data['physical']['combo']==c and data['physical']['method']=='direct'
             and not data['designTransferAllowed'],'result identity')
        if not trace:guards=test_recovery(a,r,data,fx,w)
        item=dict(case=c['id']+'@'+format(r['offset'],'+.0%'),shifted=r['sourceHash'],digest=digest(src))
        for m in MODES:
            e,metrics=a.recover(r,data,m,fx,w);metrics['shift']=err
            for key,v in metrics.items():checks[m][key]=max(checks[m][key],v)
            values=a.action(c,e)
            mm=list(values.values());pp=list(a.planes_for(c,e,w,values))
            need(len(mm)==57 and len(pp)==36,'complete member and joint checks')
            for row in mm+pp:row['case']=item['case']
            full[m][0].extend(mm);full[m][1].extend(pp)
            item[m]=dict(divisions=r[m]['mesh'],shear=highest(mm,'ratioUpper')['ratioUpper'],
                          torsion=highest(mm,'torsion')['torsion'],panel=highest(pp,'upper')['upper'],
                          relation=highest(pp,'relation')['relation'])
        trace.append(item)
    modes={m:envelope(*full[m]) for m in MODES}
    output=dict(sourceHash=a.id,manifestHash=digest(args.offsets),methods=modes,offsets=trace,
       units=dict(force='kN',moment='kN.m',strength='MPa',length='m unless stated',ratio='dimensionless'),
       equilibriumMax=checks,mutationGuards=guards,confinement=hoops,status='NOT_CHECKED',designTransferAllowed=False,
       appliedToModel=False,methodReviewRequired=True,independentFrameSolve=False,
       matchedThroughBars=a.through,hasSeparateTrial=bool(args.trial),designSettingsApproved=False,
       scope='Synthetic 3-storey frame. Six equal columns per rigid floor. No nominal action reuse.',
       references=['KDS 14 20 80 4.4.4, 4.5.1-5, 4.6.1-4','KDS 14 20 22 4.3-5',
                   'KDS 14 20 20 4.1.1-2','KDS 14 20 10 4.2.3'],
       assumptions=[
        'Direct uses saved end actions checked against second-order equilibrium with P times chord drift.',
        'Linear N, V, T recovered from first-order end moments and eccentric loads. No original linear interior vectors.',
        'Linear checks integrate Timoshenko bending, shear, axial and torsion from all fixed bases and verify beam and floor closure.',
        'Each member uses that same case and Pu. Mpr plastic mechanisms and elastic torsion are separate assumptions.',
        'Unreduced 4.5-3 and 4.5-4 areas at each pitch, no presumed 4-side reduction or core exception.',
        'Unreduced confinement quantity and Vc=0. Column five-leg credit at 70 mm is conditional only.',
        'Panel upper uses all beam bars at 1.25fy and adverse absolute adjacent Ve. Centered unconfined panel.',
        'activeUpper substitutes flexural tension layers. actualVAdverse substitutes simultaneous elastic column V too.',
        'uniqueCut uses matched straight through bars once under zero beam axial force and <=1.25fy tension. flexuralCut uses both reversal unions of tensile layers.',
        'At each elevation opposite tensile actions cancel their minimum. Equal axial tension/compression totals bound the remaining positive and negative force by sum of pairwise maxima.',
        'Cut bounds retain adverse Ve. They screen net face resultants only. No code demand reduction or local bond, diaphragm, steel overstrength, strut or slab check.',
        'faceSignDiagnostic tests the elastic face sign with hypothetical 1.25fy tension and actual column V.',
        'grossDiagnostic uses signed 1.5 M/h of a homogeneous uncracked rectangle, center cut at diaphragm.',
        'Signed column shear array order is lower and upper. Diaphragm force injection into a yielding panel is unverified.',
        'Sign and gross tests are sensitivities, invalid as yielding joint equilibrium or acceptance checks.',
        'maxExtraAreaMM2 and additionalBeamMoment are separate fixed-action arithmetic headroom only.',
        'A trial file, if supplied, matches source identity and counts only. No changes to bars or constitutive inputs.',
        'Where no trial file is supplied, five legs and regular pitches are hypothetical and may be geometrically impossible.',
        'Slab action, joint force paths, panel pours, actual anchorage and seismic detailing require review.'])
    with args.out.open('x',encoding='utf8',newline='\n') as stream:
        print(json.dumps(output,ensure_ascii=False,indent=2,allow_nan=False),file=stream)
    for m,v in modes.items():print(m,v['maxima'],v['over'])
if __name__=='__main__':main()
