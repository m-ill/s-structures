"""Independent C675-only comparison of 18 nominal and 16 eccentric cases.
Run at the repository root. No solve, original model changes or design approval.
"""
from argparse import ArgumentParser
import hashlib
import json
import math
from pathlib import Path
import runpy
import subprocess
from materials import C675, HERE, ROOT, indexed, need, read
from geometry675 import geometry

BASE = runpy.run_path(str(HERE/'run.py'))
API = BASE['api']
peak, envelope = API['peak'], API['envelope']
MODES = API['MODES']

def save(path,data):
    with path.open('x',encoding='utf8',newline='\n') as f:
        print(json.dumps(data,ensure_ascii=False,indent=2,allow_nan=False),file=f)

def near(a,b,eps=1e-7):
    need(abs(a-b)<eps,f'{a} != {b}')

def force(x):
    return dict(N=-x[0],Vy=max(-x[1],x[7],key=abs),Vz=max(-x[2],x[8],key=abs),Tq=-x[3])

def concurrent(a,mode,raw,rows,phy,manifest,path):
    # Verify all original physical end vectors and reconstruct eccentric
    # linear forces from the paired moments. Linear nominal end vectors
    # are also available in the original run and checked term by term.
    checks={};events={};recovered=[]
    def add(name,c,record,data,fx,w):
        e,errors=a.recover(record,data,mode,fx,w)
        for k,v in errors.items():checks[k]=max(checks.get(k,0.),v)
        mm=a.action(c,e)
        pp=list(a.planes_for(c,e,w,mm))
        need(len(mm)==57 and len(pp)==36 and name not in events,'axis and case coverage')
        for x in [*mm.values(),*pp]:x['case']=name
        events[name]=(mm,pp)
        return e
    combos=indexed(a.model['loadCombinations'])
    responses=indexed(raw['responses'])
    need(phy.keys()==responses.keys()==combos.keys() and len(combos)==21,'all 21 cases')
    for key,c in combos.items():
        z=responses[key]
        need(phy[key]['combo']==c and phy[key]['method']=='direct','nominal state')
        record={mode:{'mesh':z['mesh']['divisions'],'reactions':z['reactions']}}
        fx,w=a.load_vectors(c,a.model['loads'])
        if key in a.cases:
            e=add(key,c,record,dict(rows=rows[key],physical=phy[key]),fx,w)
        else:
            # No stability moment diagnostics exist for these three cases.
            # Leave N, V, T zero until recovered from real end moments.
            x=phy[key]['memberResults'] if mode=='direct' else indexed(z['forces'])
            need(x.keys()==a.mm.keys() and all(len(v['end'])==12 for v in x.values()),'service ends')
            e={k:[u if i in (4,5,10,11) else 0. for i,u in enumerate(v['end'])] for k,v in x.items()}
            e,metrics=a.balance(record,phy[key],mode,fx,w,e)
            for k,v in metrics.items():checks[k]=max(checks.get(k,0.),v)
            checks['serviceEndForces']=max(checks.get('serviceEndForces',0.),
                metrics['allDirectEnds'] if mode=='direct' else
                peak(u-v for k,m in x.items() for u,v in zip(e[k],m['end'])))
        for f in z['forces']:
            x=e[f['id']]
            for k,v in force(x).items():
                error=abs(f[k]-v) if k=='N' else abs(abs(f[k])-abs(v))
                checks[k]=max(checks.get(k,0.),error)
            if mode=='linear':
                need(len(f['end'])==12,'linear vector')
                checks['allLinearEnds']=max(checks.get('allLinearEnds',0.),peak(
                    x1-x2 for x1,x2 in zip(x,f['end'])))
    for r in manifest['rows']:
        c,fx,w,err=a.load(r);need(err<1e-9,'offset signs')
        data=read(path/(r['comboId']+'-'+r['sourceHash']+'.json'))
        need(data['sourceHash']==r['sourceHash'] and data['comboId']==c['id'],'offset identity')
        key=c['id']+'@'+format(r['offset'],'+.0%')
        e=add(key,c,r,data,fx,w)
        recovered.append(dict(key=key,forces={k:force(v)for k,v in e.items()}))
    need(len(events)==34 and len(recovered)==16 and peak(checks.values())<1e-6,'paired states')
    return events,checks,recovered

def collect(events):
    members=[q for mm,pp in events.values() for q in mm.values()]
    planes=[p for mm,pp in events.values() for p in pp]
    return envelope(members,planes)

def contrast(events,js):
    # Compare the production neutral axis to every admissible equilibrium
    # root before reporting branch choice. Retain the adverse Python bounds.
    need(set(events)==set(js['rows']),'kernel case coverage')
    errors={};multi=changed=missed=0;worst=None;examples=set();failed=[];before=0.
    def test(field,delta,limit):
        need(math.isfinite(delta),'finite differences')
        if delta>errors.get(field,-math.inf):errors[field]=delta
        if delta>limit:failed.append([name,id,field,delta])
    for name,(members,planes) in events.items():
        table=js['rows'][name]
        need(len(table)==len(members)==57,'kernel axes')
        for (k,axis),r in members.items():
            id=k+'-'+axis;row=table[id]
            for side,(mpr,c,design,num,area,d) in zip(('negative','positive'),row['sides']):
                sec=r['section'][side]
                for field,value in [('probable',mpr),('design',design)]:
                    roots=sec['distinctRoots'].get(field,[dict(moment=sec[field],depth=sec['neutralDepth'])])
                    gap=min(abs(v['moment']-value) for v in roots if not v.get('splitLayer'))
                    before=max(before,gap);missed+=int(gap>.002)
                    select=min(roots,key=lambda v:abs(c-v['depth']) if field=='probable' else abs(value-v['moment']))
                    test(field,abs(select['moment']-value),.002)
                    if field=='probable':test('neutralDepth',abs(select['depth']-c),.00001)
                    if len(roots)>1:
                        multi+=1;changed+=int(select!=roots[0])
                        spread=max(t['moment'] for t in roots)-min(t['moment']for t in roots)
                        examples.add(k)
                        if worst is None or spread>worst['spread']:
                            worst=dict(case=name,axis=id,side=side,field=field,spread=spread)
                test('tensionBars',abs(num-sec['tensionBars']),0)
                test('tensionArea',abs(area-sec['tensionArea']),1e-9)
                test('d',abs(d-sec['d']),1e-5)
            test('VeOver',max(0,row['Ve']-r['VeMax']),.002)
            test('VeUnder',max(0,r['Ve']-row['Ve']),.002)
            test('torsion',abs(row['torsion']-r['torsion']),1e-8)
            test('upperOver',max(0,row['ratio']-r['ratioUpper']),3e-6)
            test('ratioUnder',max(0,r['ratio']-row['ratio']),3e-6)
            if k.startswith('C'):
                test('fourOver',max(0,row['four']-r['trial4']),3e-6)
    return dict(compared=len(events)*57,rootInstances=multi,nonlowestChoices=changed,multiRootMembers=sorted(examples),
        beforeSplitLayerTest=dict(aboveTolerance=missed,maxMomentError=before,tolerance=.002),
        worstRootSpread=worst,kernelDeltas=errors,unmatched=len(failed),firstMismatch=failed[:2])

def raw_joint(a,raw):
    keys={(k,'joint:'+n)for k in a.cases for n in a.jj}
    answer={}
    for check in ('joint-anchorage','joint-confinement','joint-hoop-detail','joint-shear',
                  'joint-equilibrium','joint-member-strength-ratio'):
        rows=[q for q in raw['rows']if q['checkId']==check and q['comboId'] in a.cases]
        need(len(rows)==len(keys) and {(q['comboId'],q['entityId'])for q in rows}==keys,'joint coverage')
        answer[check]=dict(OK=sum(q['status']=='OK' for q in rows),NG=sum(q['status']=='NG' for q in rows),
              pending=sum(q['status']=='NOT_CHECKED' for q in rows),review=sum(q['review'] is True for q in rows))
    return answer

def crosscheck(events,mode,raw,js,nominal,joined,stats):
    r=collect(events);co=js['coverage'];total=co['total'];s=js['summary']
    need(not co['designTransferAllowed'] and co['sourceRowsReclassified']==0 and not co['qualifiedSeismicCredit']
         and co['geometryStatus']=='OK' and co['methodReviewRequired'] and total['rows']==702,'confinement gate')
    need(s['memberCases']==1026 and s['panelCases']==648 and not s['unresolved'] and not s['ng'],'native check scope')
    need(joined['memberAxes']==r['memberAxisCases']==1938 and joined['planes']==r['panelPlaneCases']==1224,
         'all strength cases')
    need(joined['perimeterOver']==r['over']['originalPerimeter'] and
         joined['trialOver']==r['over']['trial'],'over-count consistency')
    maxima=r['maxima'];checks=joined['maxima']
    near(checks['trial'],max(v['ratioUpper']for v in r['criticalMembers'].values()))
    near(checks['panel'],maxima['upper']);near(checks['columnBeam'],maxima['relation'])
    near(checks['torque'],r['torque']['torsion'])
    panels={};relations={}
    for key,(mm,pp) in events.items():
        if '@' in key:continue
        for p in pp:
            ix=(p['node'],p['axis'])
            panels[ix]=max(panels.get(ix,0),p['upper'])
            relations[ix]=max(relations.get(ix,0),p['relation'])
    need(len(js['joints'])==len(panels)==36,'native panels')
    deltas=[]
    for row in js['joints']:
        k=(row['node'],row['axis'])
        deltas.append((row['panel']['ratio']-panels[k],row['relation']['ratio']-relations[k]))
    worst=r['criticalPanel']
    retain=('node','axis','case','upper','upperDemand','margin','requiredFc','maxExtraAreaMM2')
    coverage=contrast(events,js)
    coverage.update(nominalPanelMaxGap=peak(v[0]for v in deltas),
                    nominalColumnBeamMaxGap=peak(v[1]for v in deltas),
                    nativeOverUpper=sum(max(v)>3e-6 for v in deltas))
    need(stats['NG']==raw['summary']['ngByCheck'],'source status')
    return dict(mode=mode,savedCases=21,nominalStrength=18,eccentricStrength=16,
        sourceNG=stats['NG'],sourceJointRows=stats['joints'],confinement=total,
        compared=coverage,nominalEquilibrium=nominal['equilibrium'],equilibrium=stats['checks'],
        fullStrength=dict(memberAxes=r['memberAxisCases'],panelPlanes=r['panelPlaneCases'],
            over=r['over'],maxima=checks,criticalPanel={k:worst[k]for k in retain},
            panelDiagnostics={k:maxima[k] for k in ('activeUpper','uniqueCut','flexuralCut','actualVAdverse')},
            nominalPanelByConcrete=nominal['panelSensitivity'],compatibleDirections=maxima['paired'],
            columnShearAt70=r['columnShearAt70']))

def solve(node,work,out):
    folder=work/'fitC675';directory=work/'offset-C675';book=folder/'test-book.json'
    a=API['Eccentric'](book);manifest=read(directory/'offsets.json')
    need(a.id==manifest['sourceHash']==C675 and read(book)['fixtureVersion']=='rc34-column-study-v1','C675 only')
    digest=API['digest']
    files=[book,folder/'physical.json',folder/'direct.json',folder/'linear.json',directory/'offsets.json']
    hashes={f.name:digest(f) for f in files}
    out.mkdir()
    base=BASE['nominal']('C675',node,work,out,directory)
    joined=BASE['combine']('C675',base,directory,out)
    raw={k:read(folder/(k+'.json'))for k in MODES}
    physical=read(folder/'physical.json')
    direct=raw['direct']
    rows={k:[r for r in direct['rows'] if r['checkId']=='rc-stability' and r['comboId']==k]for k in a.cases}
    results={};statistics={};offsets=dict(sourceHash=a.id)
    for mode,run in raw.items():
        results[mode],checks,offsets[mode]=concurrent(a,mode,run,rows,physical,manifest,directory)
        statistics[mode]=dict(checks=checks,joints=raw_joint(a,run),NG=run['summary']['ngByCheck'])
    save(out/'C675-recovered.json',offsets)
    # Serial compilation keeps the detailed 3-D pass within a single CPU worker.
    subprocess.run([node,'--v8-pool-size=1','--no-concurrent-recompilation','--no-maglev',
                    HERE/'c675-native.mjs',folder,out],cwd=ROOT,check=True)
    native=read(out/'C675-native.json');off=read(out/'C675-offset-panel.json')
    hoops=off['confinement']
    geo,tight=geometry(a,book,out/'C675-geometry.json',hoops)
    need(native['scheduleHash']==geo['scheduleHash'] and native['sourceHash']==a.id,'native source')
    checks={k:crosscheck(results[k],k,raw[k],native['runs'][k],base['cases'][k],joined[k],statistics[k]) for k in MODES}
    static=read(out/'C675-material-static.json')
    anchors=static['anchorage']
    need(hashes=={f.name:digest(f) for f in files},'input changed')
    BASE['combine']('C675',base,directory,out)
    for q in checks.values():
        need(not q['compared']['unmatched'] and not q['compared']['nativeOverUpper'],
             'native mismatch '+str(q['compared']))
    return dict(version='rc34-c675-comparison-v1',status='NOT_CHECKED',sourceHash=a.id,inputs=hashes,designTransferAllowed=False,
        appliedToModel=False,methodReviewRequired=True,independentFrameSolve=False,
        fabricationApproved=False,qualifiedSeismicCredit=False,sourceRowsReclassified=0,
        units='kN, kN.m, MPa. Native coordinates and numerical errors in m. Geometry and pitches in mm. Mass in kg.',
        geometry=geo,pitchStudy=tight,legs={k:{x:y for x,y in v.items() if x!='locations'}
            for k,v in hoops['byNominalLegCount'].items()},modes=checks,
        anchorage=dict(straight=anchors['straight'],throughPairs=anchors['throughPairs'],
            worstTension=anchors['scenarios']['nominal']['worstTension'],
            outsideRange=base['anchorOutOfRange'],farCoreMargin=0),
        guards=off['mutationGuards'],limits=[
          '18 original strength cases and 16 eccentric cases per method. The other 3 nominal cases have equilibrium checks only.',
          'The 16 eccentric linear end vectors were recovered from end moments, loads and reactions with compatibility checks.',
          'Conditional five-leg credit. Four-leg shear sensitivity cannot qualify confinement or replace the original rows.',
          'Panel upper uses every beam bar and adverse adjacent shear. Slab, signed joint equilibrium and steel overstrength remain open.',
          'Alternative cut ratios and extra slab area are diagnostics only. No assumed reductions or extra reinforcement approval.',
          'Multiple neutral-axis roots are tracked separately. Numerical comparisons do not resolve physical branch choice.',
          'No load reanalysis, ground check, construction tolerances, fabrication approval or design transfer.'])

def fingerprint(summary):
    data={k:v for k,v in summary.items() if k!='digest'}
    body=json.dumps(data,sort_keys=True,separators=(',',':'),ensure_ascii=False,allow_nan=False)
    return hashlib.sha256(body.encode()).hexdigest()

def verify(s):
    """Small artifact checks only. This path does not recalculate the model."""
    need(s['version']=='rc34-c675-comparison-v1' and s['digest']==fingerprint(s)
         and s['sourceHash']==C675 and len(s['inputs'])==5,'C675 artifact identity')
    need(s['status']=='NOT_CHECKED' and s['sourceRowsReclassified']==0 and s['methodReviewRequired']
         and not any(s[k] for k in ('designTransferAllowed','appliedToModel','independentFrameSolve',
                                    'fabricationApproved','qualifiedSeismicCredit')),'scope')
    g=s['geometry'];t=s['pitchStudy']
    need(g['zones']==57 and g['hookContacts']==2*g['crossTies'] and g['beamBarFragments']==456
         and g['crossingsAfter']==0 and 0<g['maximumSupportGap']<150
         and min(g[k] for k in ('minHoopToTie','minTieToTieBound','minBeamToCage','minInterface'))>0,
         'geometry coverage')
    need(s['anchorage']['straight']==336 and s['anchorage']['throughPairs']==60 and
         s['anchorage']['farCoreMargin']==0 and len(t['floors'])==3 and t['legs']==4 and
         t['physicalLegs']==5 and s['legs']['4']['exceed']==54 and not s['legs']['5']['exceed'] and
         all(not q['nonuniformNecessaryCounts'] and q['crossingAt65']<0 for q in t['floors']),'detail controls')
    need(set(s['modes'])==set(MODES) and len(s['guards'])==4,'method and mutation coverage')
    for mode,record in s['modes'].items():
        full=record['fullStrength'];diff=record['compared']
        need(record['mode']==mode and record['savedCases']==21 and record['nominalStrength']==18
             and record['eccentricStrength']==16 and len(record['sourceJointRows'])==6 and all(
             r['OK']+r['NG']+r['pending']==324 for r in record['sourceJointRows'].values()),'case coverage')
        need(diff['compared']==full['memberAxes']==1938 and full['panelPlanes']==1224
             and not diff['unmatched'] and not diff['nativeOverUpper'] and
             record['confinement']['rows']==record['confinement']['methodReview']==702,'numerical review')
        need(peak(record['equilibrium'].values())<1e-6 and
             (mode=='direct' or record['equilibrium']['compatibility']<1e-9),'equilibrium checks')

def main():
    p=ArgumentParser(description=__doc__)
    p.add_argument('--node',default='node')
    p.add_argument('--work',type=Path)
    p.add_argument('--out',type=Path)
    p.add_argument('--check',type=Path,help='Check a saved small summary only, no analysis inputs')
    args=p.parse_args()
    if args.check:
        if args.work or args.out:p.error('--check is standalone')
        verify(read(args.check))
        print('C675 summary and review gates verified. No model recalculation.')
        return
    if not (args.work and args.out):p.error('full comparison needs --work and --out')
    out=args.out.resolve()
    result=solve(args.node,args.work.resolve(),out)
    def slim(x):
        if isinstance(x,float):return float(format(x,'.10g'))
        if isinstance(x,list):return [slim(z)for z in x]
        if isinstance(x,dict):return {k:slim(v)for k,v in x.items()}
        return x
    result=slim(result)
    result['digest']=fingerprint(result)
    verify(result)
    save(out/'C675-summary.json',result)
    for k,v in result['modes'].items():print(k,v['savedCases'],v['fullStrength']['maxima'])

if __name__=='__main__':main()
