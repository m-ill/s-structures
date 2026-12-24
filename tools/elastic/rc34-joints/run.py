"""Recompute the five fixed RC34 joint sensitivities from the raw numerical trials.

Run from the repository root with --work containing fitNAME and offset-NAME.
All trial logs and the public summary go under a new --out directory.
"""
import argparse
import json
from pathlib import Path
import runpy
import subprocess
import sys
from materials import read,need,HERE,ROOT,SCENARIOS
api=runpy.run_path(str(HERE/'offset-panel.py'))
Eccentric,digest,peak=(api[k] for k in ('Eccentric','digest','peak'))
STUDIES=('P','T','W','J0','S40')

def equilibrium(a,r,linear):
    """All force components and gravity-axis torque. Linear additionally closes all moments."""
    balance=compatibility=displacement=ends=0.
    for q in r['responses']:
        x=[0.]*6
        def add(f,pt):
            for j in range(3):
                k=(j+1)%3;l=(j+2)%3
                x[j]+=f[j];x[j+3]+=pt[k]*f[l]-pt[l]*f[k]
        def pos(n):return [a.nd[n][i] for i in 'xyz']
        weights={k:0. for k in a.mm}
        combo=next(v for v in a.model['loadCombinations']if v['id']==q['id'])
        for v in a.model['loads']:
            factor=combo['factors'].get(v['case'],0)
            if v['type']=='nodal':
                p=pos(v['node']);size=v['P']*factor
            else:
                k=v['member'];size=v['w']*factor*a.L[k];weights[k]+=v['w']*factor
                left,right=[pos(a.mm[k][t])for t in ('n1','n2')]
                p=[(x0+x1)/2 for x0,x1 in zip(left,right)]
            f=[0.]*3;f['xyz'.index(v['dir'][1])]=size*(1 if v['dir'][0]=='+' else -1)
            add(f,p)
        need({v['node']for v in q['reactions']}==a.base and len(q['reactions'])==6,'six bases')
        for b in q['reactions']:
            add([b['r'+i] for i in 'xyz'],pos(b['node']))
            for j,i in enumerate('xyz'):x[3+j]+=b['rm'+i]
        balance=max(balance,peak(x if linear else [*x[:3],x[-1]]))
        if linear:
            e={v['id']:v['end']for v in q['forces']}
            err,d=a.compatibility(e,weights)
            compatibility=max(compatibility,err)
            displacement=max(displacement,peak(u-v for n in d for u,v in zip(d[n],q['displacements'][n])))
            for v in q['forces']:
                row=e[v['id']]
                for j,k in enumerate(('N','Vy','Vz','Tq')):
                    ends=max(ends,abs(abs(v[k])-max(abs(row[j]),abs(row[j+6]))))
    need(max(balance,ends)<1e-6 and max(displacement,compatibility)<1e-9,'equilibrium '+str([balance,ends,displacement,compatibility]))
    return dict(balance=balance,**(dict(compatibility=compatibility,displacement=displacement,ends=ends) if linear else {}))

def numerical(row):
    ids=['seismic-hook-tail','tie-yield-strength','concrete-strength']
    if row['entityId'][0]=='C':
        ids+=['column-dimension','column-aspect','column-minimum-ratio','column-maximum-ratio',
              'column-unconfined-cover','column-horizontal-support-spacing','column-hoop-spacing',
              'column-nominal-hoop-area','column-nominal-hoop-area']
    else:
        ids+=['beam-axial-load','beam-width','beam-width-to-depth','beam-width-at-support',
              'beam-reversal-capacity','beam-continuous-capacity','beam-clear-span','beam-hoop-spacing',
              'beam-first-hoop','beam-first-hoop']
        ids += [k+'@'+side for side in ('top','bottom') for k in ('beam-continuous-face-bars',
                'beam-minimum-face-steel','beam-maximum-face-ratio')]
    details=row['specialFrame']
    need(sorted(z['id']+('@'+z['face'] if z.get('face') else '') for z in details)==sorted(ids),
         'incomplete or duplicated confinement checks')
    return row['status']=='OK' and not row['incomplete'] and row['ratio']<=1+1e-10 and all(
        z['status']=='OK' and z['ratio']<=1+1e-10 for z in details)

def nominal(name,node,data,out,directory):
    folder=data/('fit'+name)
    modes=['direct','linear']
    def execute(*argv):
        subprocess.run(argv,cwd=ROOT,check=True,stdout=subprocess.DEVNULL)
    execute(sys.executable,'-B',HERE/'materials.py',name,'--work',data,'--out',out,'--result',*modes)
    flags=['--v8-pool-size=1','--no-concurrent-recompilation','--no-maglev'] if name=='C675' else []
    execute(node,*flags,HERE/'kernels.mjs',data,out,name,*modes)
    trial_args=[]
    if name in ('J0','S40'):
        trial=out/(name+'-trial.json')
        execute(node,HERE/'rc34-detail-trial.mjs',folder/'test-book.json',trial,
                *(['--s40'] if name=='S40' else []))
        execute(node,HERE/'rc34-joint-layout.mjs',folder/'test-book.json',folder/'direct.json',
                folder/'linear.json','--out',out/(name+'-joint-layout.json'))
        trial_args=['--trial',trial]
    execute(sys.executable,'-B',HERE/'offset-panel.py',folder/'test-book.json',
            directory/'offsets.json',*trial_args,'--out',out/(name+'-offset-panel.json'))
    a=Eccentric(folder/'test-book.json')
    kernel=read(out/(name+'-kernel.json'))
    get=lambda label:read(out/(name+'-material-'+label+'.json'))
    static=get('static')
    need(static['sourceHash']==kernel['sourceHash']==a.id,'nominal identity')
    item=dict(sourceHash=a.id,materials=static['gradeCountByMember'],productionScopeError=kernel.get('existingScopeError'),
        anchorOutOfRange={k:static['anchorage']['scenarios'][k]['outOfRangeEnds']for k in SCENARIOS},cases={})
    profiles=set()
    for m in modes:
        path=folder/(m+'.json');r=read(path);v=get(m);k=kernel['runs'][m]
        need(r['sourceHash']==v['sourceHash']==a.id and v['fileDigest']==digest(path)
            and k['checked']==57 and not k['unresolved'],'analysis evidence')
        profiles.update(q['profileHash'] for q in r['responses'])
        conf=[t for t in r['rows'] if t['checkId']=='rc-confinement' and t['comboId'] in a.cases]
        need(len(conf)==len({(q['entityId'],q['comboId'])for q in conf})==702,'confinement coverage')
        item['cases'][m]=dict(digest=v['fileDigest'],equilibrium=equilibrium(a,r,m=='linear'),
           kernelCompared=k['checked'],maxMprError=k['maxAbsoluteErrors']['probable'],
           memberAxes=v['memberCases'],planes=v['relationCases'],originalNG=r['summary']['ngByCheck'],
           originalConfinementReview=sum(bool(x['review'])for x in conf),
           confinementNumerical=sum(numerical(t) for t in conf),
           originalPerimeterOver=v['perimeterCasesOver'],
           candidateOver=v['trialCasesOver'],trial=v['worstRatioUpper'],torque=v['peak']['torsion']['torsion'],
           panel=v['panels']['nominal']['ratio'],columnBeam=v['columnBeamBound']['ratio'],
           axialThresholdPlanes=v['axialThresholdCases'],fcRequired=v['panels']['nominal']['critical']['minFc'],
           panelSensitivity={j:v['panels'][j]['ratio'] for j in SCENARIOS})
    need(len(profiles)==1,'identical nominal stiffness')
    item['stiffnessProfile']=next(iter(profiles))
    return item

def combine(name,nominalReport,directory,out):
    off=read(out/(name+'-offset-panel.json'))
    need(off['sourceHash']==nominalReport['sourceHash'] and
         off['manifestHash']==digest(directory/'offsets.json'),'offset identity')
    for row in off['offsets']:
        file=directory/(row['case'].split('@')[0]+'-'+row['shifted']+'.json')
        need(row['digest']==digest(file),'offset result stale')
    result={}
    for m,v in nominalReport['cases'].items():
        z=off['methods'][m]
        values=dict(trial=max(t['ratioUpper'] for t in z['criticalMembers'].values()),
            torque=z['torque']['torsion'],panel=z['maxima']['upper'],columnBeam=z['maxima']['relation'])
        result[m]=dict(strengthCombos=34,memberAxes=v['memberAxes']+z['memberAxisCases'],
            planes=v['planes']+z['panelPlaneCases'],perimeterOver=v['originalPerimeterOver']+z['over']['originalPerimeter'],
            trialOver=v['candidateOver']+z['over']['trial'],maxima={k:max(v[k],t) for k,t in values.items()},
            offsetMinusNominal={k:t-v[k] for k,t in values.items()},offsetResidualMax=max(off['equilibriumMax'][m].values()))
    return result

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--node',default='node')
    ap.add_argument('--work',type=Path,required=True)
    ap.add_argument('--out',type=Path,required=True)
    ap.add_argument('--s40-offsets',type=Path)
    args=ap.parse_args()
    work,out=args.work.resolve(),args.out.resolve()
    out.mkdir()
    dirs={n:(args.s40_offsets.resolve() if n=='S40' and args.s40_offsets
             else work/('offset-'+n)) for n in STUDIES}
    studies={n:nominal(n,args.node,work,out,dirs[n]) for n in STUDIES}
    combined={n:combine(n,z,dirs[n],out) for n,z in studies.items()}
    report=dict(studies=studies,withOffsets=combined,status='NOT_CHECKED',designTransferAllowed=False,
        fabricationApproved=False,methodReviewRequired=True,independentFrameSolve=False,
        units=dict(force='kN',moment='kN.m',strength='MPa',length='m',rotation='rad',ratio='dimensionless'),
        limits=['Numbers are conditional mechanics only. Original NG and review flags remain.',
           'Confinement numbers are source strength rows only. No change to method flags or geometry credit.',
           'All grades use F40 panels in the input. Panel sensitivity changes the panel alone at fixed force.',
           'Nominal equilibrium closes all forces and Mz. First order also closes Mx, My and deformation.',
           'Nominal kernels sample 57 critical member axes. Python checks every listed strength case.',
           'Five-leg transverse and no-slab joint assumptions require qualification and real cage geometry.',
           'See separate J0 and S40 layout trials. Never infer constructibility from these numbers.'])
    with (out/'candidate-summary.json').open('x', encoding='utf8', newline='\n') as target:
        print(json.dumps(report,ensure_ascii=False,indent=2,allow_nan=False),file=target)
    for n,z in studies.items():print(n,list(z['cases']))
    print('S40 + 16 offsets',combined['S40'])
if __name__=='__main__':main()
