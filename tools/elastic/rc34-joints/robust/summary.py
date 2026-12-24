"""Independent geometric and arithmetic checks for two public frame snapshots.
Run from the repository root. See README.md for the single-process command.
"""
from argparse import ArgumentParser
import subprocess
from itertools import combinations
from grid import (Path,math,read,dump,need,frame,Profile,at_bar,bounds,mul,chords,
                  plan_distance,pitch_limit,uniforms,free_pitch)

def same(x,y,eps=1e-6):
    need(abs(x-y)<eps,f'{x} != {y}')


def active_gaps(p):
    """Outer hoop stays. A credited body must persist through both phases."""
    half=(580-p.db)/2
    answer=[]
    for pair in ((0,1,2),(3,4,5)):
        body=[]
        for phase in p.spec['shape']['phases']:
            coords={}
            for i in pair:
                tie=phase[i];axis=2 if i<3 else 1
                line=max((q for q in tie['primitives'] if q['kind']=='line'),
                         key=lambda q:math.dist(q['start'],q['end']))
                same(line['start'][axis],line['end'][axis])
                coords[i]=line['start'][axis]*1000
            body.append(coords)
        gap={}
        for count in (1,2,3):
            for ids in combinations(pair,count):
                levels=[sorted([-half,*(q[i] for i in ids),half]) for q in body]
                tag='+'.join('CT'+str(i+1) for i in ids)
                gap[tag]=max(b-a for xs in levels for a,b in zip(xs,xs[1:]))
        answer.append(gap)
    return answer

def foundation_screen(model,p):
    # Only the supplied square, centred top mats and straight embedded bars.
    # A separate footing design check remains required for any new layout.
    fs=model['designDetails']['foundations']
    need(len(fs)==6,'foundation scope')
    gaps=[]
    for foot in fs:
        need(foot['B']==foot['L']==3.178 and foot['cover']==.09 and
             foot['barDistribution']=='uniform' and foot['columnEmbedmentLength']==.4,'footing layout')
        for key,axis in (('topB','z'),('topL','y')):
            m=foot['reinforcement'][key]
            need(m['diameter']==.0159 and m['spacing']==.142,'top mat')
            edge=90+15.9/2
            for i in range(1+math.floor((3178-2*edge)/142+1e-10)):
                where=-1589+edge+i*142
                gaps.extend(abs(where-1000*b[axis])-(15.9+19.1)/2 for b in p.spec['shape']['bars'])
    return min(gaps)

def validate_shape(p):
    sh=p.spec['shape'];db=p.db
    need(sh['B']==sh['H']==.66 and sh['cover']==.04 and len(sh['bars'])==16,'column')
    same(sh['diameter']*1000,db)
    checked=[];surface=[];lengths=[];parallel=[]
    for phase,ties in enumerate(sh['phases']):
        need(len(ties)==6 and len({k for piece in ties for k in piece['bars']})==12,'support')
        total=0.
        for piece in [sh['hoop'],*ties]:
            angles=([135,90] if phase==0 else [90,135]) if piece in ties else [135,135]
            if piece in ties:
                need(piece['hookAngles']==angles and bounds(piece,0)==(0.,0.),'phase')
            expected=piece.get('bars',range(1,17))
            for i,bar in enumerate(sh['bars'],start=1):
                gap=at_bar(piece,bar,db)
                need(gap>=-3e-6,'upright overlap')
                if i in expected:checked.append(abs(gap))
            surface.extend(330.-max(abs(x) for x in bounds(piece,i))-db/2 for i in (1,2))
            length=0.
            for q in piece['primitives']:
                if q['kind']=='arc':
                    need(q['radius']*1000>=2.5*db-1e-7,'inside radius')
                    length+=q['radius']*abs(q['sweep'])
                else:length+=math.dist(q['end'],q['start'])
            same(length,piece['length']);total+=length
            for angle,index in zip(angles,(0,-1)):
                q=piece['primitives'][index];bend=piece['primitives'][1 if index==0 else -2]
                same(abs(math.degrees(bend['sweep'])),angle)
                need(1000*math.dist(q['end'],q['start'])+1e-7>=max(6*db,75 if angle==135 else 0),'tail')
        lengths.append(total)
        # Within each parallel triplet the plan projection alone is a lower bound.
        for triplet in (ties[:3],ties[3:]):
            for t,u in combinations(triplet,2):
                parallel.append(min(plan_distance(a,b,c,d)-e-f-db for a,b,e in chords(t)for c,d,f in chords(u)))
    same(*lengths);need(max(checked)<3e-6 and min(parallel)>0,'contact')
    need(min(surface)>=40-1e-6,'cover')
    return dict(db=db,closure=p.spec['closure'],hx=active_gaps(p),cover=min(surface),maxContactResidual=max(checked)+2e-6,
                parallelClear=min(parallel),kgPerLevel=lengths[0]*(.56 if db==9.53 else .995))

def panel_gaps(p,xs,offsets):
    return min(min(p.hoop_bar(x),*(p.ct_bar(i,x+o,j%2) for i,o in enumerate(offsets))) for j,x in enumerate(xs))

def verify(book,stories,trial,p,shape):
    model=read(book)['pages'][0]['model']
    nodes={q['id']:q['z']*1000 for q in model['nodes']}
    height={q['nodeId']:q['jointPanelHeight']*1000 for q in model['designDetails']['connections']}
    columns=[c for c in model['members'] if c['id'].startswith('C')]
    zones={v['id']:v for v in trial['zones']};links={(v['from'],v['to']):v for v in trial['links']}
    need(len(zones)==36 and len(links)==30 and len(trial['panels'])==18,'36 zones')
    db=p.db;mm=trial['mm'];legs=trial['legs'];limit=pitch_limit(db,legs)
    credited=[{k:g for k,g in direction.items() if k.count('CT')==legs-2 and g<=350}
              for direction in shape['hx']]
    need(all(credited),'no continuous credited set with hx <= 350')
    hx=max(max(q.values())for q in credited)
    maxStep=min(660/4,6*19.1,max(100,min(150,100+(350-hx)/3)))
    same(limit,trial['pitchLimitByAmount']*1000)
    same(p.spec['shift'],trial['barShift'])
    same(trial['anchorShortening']*1000,db-9.53)
    need(all(w=='OK' for w in trial['seedChecks'].values()),'native shape')
    ends=paired=0
    for item in model['designDetails']['reinforcement']:
        if not item['memberId'].startswith('B'):continue
        for side in ('start','end'):
            ext=item[side+'Extension']
            if ext:
                tip=(ext-item['endSetback'+side.title()])*1000-(db-9.53)
                same(tip,330-40-db);ends+=len(item['bars'])
            else:
                same(item['endSetback'+side.title()],0.);paired+=len(item['bars'])
    need(ends==trial['terminalCount']==336 and paired==120,'beam path count')
    available=2*(330.-40.-db)+(40.+db)/1.6
    required=3.5*max(8*12.7,150.,400*12.7/(5.4*math.sqrt(40)))
    same(required/available,trial['maxAnchorRatio'])
    low=min(*mm,p.span[0])-db/2;high=max(*mm,p.span[1])+db/2
    ct=min(p.hoop_ct(i,x)for i,x in enumerate(mm))
    cross=min(abs(a-b)-db for a in mm[:3] for b in mm[3:])
    need(min(ct,cross)>0,'cross tie collision')
    along=[];faces=[];steps=[];joint=[];breaks=[];levels=0;intervals={}
    for c in columns:
        u=c['n1'];v=c['n2'];cid=c['id']
        length=nodes[v]-nodes[u]-(height.get(u,0.)+height[v])/2
        for k,L in ((cid,length),(v,height[v])):
            z=zones[k];n=z['count'];levels+=n
            xs=mul(z['positions']) if k==v else [(i+.5)*L/n for i in range(n)]
            pitches=[b-a for a,b in zip(xs,xs[1:])]
            need(len(xs)==n and 2*xs[0]<=pitches[0]+1e-6 and 2*(L-xs[-1])<=pitches[-1]+1e-6,'edge')
            same(xs[0],z['first']*1000);same(L-xs[-1],z['last']*1000)
            same(max(pitches),z['peakPitch']*1000);same(max(pitches)/limit,z['ratio'])
            faces.append(min(xs[0]+low,L-xs[-1]-high));same(faces[-1],z['face']*1000)
            along.append(min(pitches)+low-high);same(along[-1],z['between']*1000)
            intervals[k]=max(pitches);steps.extend(pitches)
            if k==v:
                need(z['firstPhase']==0,'panel phase')
                floor=int(v[1])-1
                if v.endswith('00'):
                    p.fields(stories[floor][1]);joint.append(panel_gaps(p,xs,mm))
                else:need(xs==mul(zones[v[:2]+'00']['positions']),'same floor pattern')
            elif u not in height:need(z['firstPhase']==0,'base phase')
        for a,b in ((u,cid),(cid,v)):
            if a not in zones:continue
            z,y=zones[a],zones[b]
            need((z['firstPhase']+z['count'])%2==y['firstPhase'],'alternate 90/135')
            edge=1000*(z['last']+y['first']);row=links[a,b]
            same(edge,row['pitch']*1000);same(edge/limit,row['ratio'])
            steps.append(edge);breaks.append(edge+low-high);same(breaks[-1],row['gap']*1000)
            intervals[a+'-'+b]=edge
    same(max(steps),trial['maxPitch']*1000);same(max(steps)/limit,trial['maxQuantityRatio'])
    same(min(joint),trial['firstContact']['lowerBound']*1000,1e-5)
    same(levels*shape['kgPerLevel'],trial['candidateMassKg'],1e-4)
    need(levels==trial['levels'] and trial['hookContacts']==levels*12 and trial['ties']==levels*6,'quantities')
    worst=min(min(joint),ct,1000*trial['hookGap'],cross,min(faces),min(along),min(breaks),trial['selfGap']*1000)
    need(worst>0 and max(steps)<=min(limit,70,maxStep)+1e-6,'layout infeasible')
    shortage=[k for k,z in intervals.items() if z>pitch_limit(db,4)+1e-7]
    witness=trial['firstContact']
    return dict(name=trial['name'],scheduleHash=trial['scheduleHash'],diameter=db,creditedLegs=legs,
        eligibleCT=[list(q)for q in credited],hx=hx,spacingLimit=maxStep,
        planeOffsets=mm,closure=p.spec['closure'],tail=p.spec['tail'],topMatClear=foundation_screen(model,p),
        levels=levels,kg=trial['candidateMassKg'],maxPitch=max(steps),minPitch=min(steps),
        limit=limit,ratio=max(steps)/limit,ratioByLegs={n:max(steps)/pitch_limit(db,n)for n in range(2,6)},
        fourLegShortfalls=shortage,coveredZones=len(zones),coveredInterfaces=len(links),
        panelByFloor=joint,beamGap=min(joint),witness={k:witness[k] for k in ('id','bar','mark','level')},
        hoopToTie=min(ct,1000*trial['hookGap']),orthogonal=cross,selfGapJS=trial['selfGap']*1000,
        face=min(faces),adjacent=min(along),boundary=min(breaks),minimum=worst,
        columnBarShift=p.spec['shift']*1000,terminalShortening=db-9.53,
        available=available,required=required,anchorRatio=required/available,
        terminalCount=ends,throughPairs=paired//2,farCoreMargin=0)

def screen(stories,trials,profiles):
    L,paths=stories[-1];same(L,840.)
    out=[]
    for t,p in zip(trials,profiles):
        p.fields(paths);legs=4 if p.db<10 else 2
        result=uniforms(L,paths,p,legs)
        need(all(x.get('ct2ConflictEverywhere') for x in result['survivors']),'unresolved pitch')
        controls=[p.regular(L,i) for i in (12,13,14)]
        actual65=min(p.hoop_bar(30+i*65) for i in range(13))
        need(actual65<0,'central crossing')
        reach=free_pitch(p,L,t['mm'],pitch_limit(p.db,legs))
        out.append(dict(db=p.db,closure=p.spec['closure'],legs=legs,uniform=result,
                  centred65HoopGap=actual65,regular=controls,nonuniformNecessary=reach))
    # A 0.5 mm perturbation at just the second station must fail the
    # new D10 fit. Not a construction tolerance or a code requirement.
    weak=profiles[1].ct_bar(1,50.9+trials[1]['mm'][1],1)
    need(weak<0,'negative control')
    return dict(panel=L,uniformAndVariable=out,shiftedHalfMillimetreGap=weak)

def run():
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('--detail-book',dest='base',type=Path,required=True)
    parser.add_argument('--s40-book',dest='s40',type=Path,required=True)
    parser.add_argument('--joints',type=Path,help='Optional rc34-joints run output for identity checks only')
    parser.add_argument('--node',default='node')
    parser.add_argument('--out',type=Path,required=True)
    args=parser.parse_args();folder=args.out
    books={k:frame(v) for k,v in (('base',args.base),('s40',args.s40))}
    need(books['base'][0]=='5eafe459dd3bb9b6f483458fadaf278e86d9dc7e1d34377e631f2036ed1fb948','base input')
    need(books['s40'][0]=='8cf4a0062cd87f1bb863174442253d563c67b48a8a32d938a59f2367b9eb4358','S40 input')
    if args.joints:
        j=read(args.joints/'candidate-summary.json')
        off=read(args.joints/'S40-offset-panel.json')
        need(j['studies']['S40']['sourceHash']==off['sourceHash']==books['s40'][0],'joint source')
        need(all(r['status']=='NOT_CHECKED' and r['designTransferAllowed'] is False for r in (j,off)),'joint gate')
        for key in ('direct','linear'):
            need(j['withOffsets']['S40'][key]['strengthCombos']==34,'joint coverage')
        print('S40 joint run identity checked, no load results transferred.')
    here=Path(__file__).resolve().parent
    folder.mkdir(parents=True,exist_ok=False)
    for script,book,name in [('shape',args.base,'shapes'),('assess',args.base,'base'),('assess',args.s40,'s40')]:
        subprocess.run([args.node,'--v8-pool-size=1',here/(script+'.mjs'),book,folder/(name+'.json')],check=True)
    shapes=read(folder/'shapes.json')
    profiles=[Profile(v) for v in shapes['variants'][:3]]
    tests=[validate_shape(p) for p in profiles]
    result=dict(status='NOT_CHECKED',appliedToModel=False,designTransferAllowed=False,
        fabricationApproved=False,qualifiedSeismicCredit=False,
        scope='C660, Fc40, SD400 main bars, SD500 hoops and all six matching cross ties per level. Sensitivity only.',
        exclusions='No slab, steel qualification, footing design, load, strength, field tolerance or code approval. Changed stations and section geometry need new analysis.',
        geometry='Millimetres. Paired incidence combines six joints per story. No reduced hoop rule. Hoop path sagitta and native self-contact bounds. Gaps exclude intentional contact.',
        method='KDS 14 20 80 4.5.4 and 4.6.2, KDS 14 20 50 4.1.1, 4.1.2. Apply nominal Ash to both directions. No physical leg omitted. Uniform screen assumes both end offsets <= half pitch, constant CT offsets.',
        credit='All six ties remain in every plane group. Only the same continuously effective legs count in both phases. The three-leg trial needs CT2 and CT5. No field tolerance is implied by nominal gaps.',
        shapeChecks=tests,books={})
    for key,book in [('base',args.base),('s40',args.s40)]:
        digest,stories=books[key]
        data=read(folder/(key+'.json'));trials=data['trials']
        need(data['sourceHash']==digest and all(v['sourceHash']==digest for v in trials),'book mismatch')
        need(key!='base' or digest==shapes['sourceHash'],'shape mismatch')
        need([v['name'] for v in trials]==['D10-reference','D10-four','D13-three','D13-shift'],'trials')
        reports=[]
        for t,j in zip(trials,[0,1,2,2]):
            p=profiles[j]
            need(all(t[k]==p.spec[k] for k in ('closure','tail','db')),'shape')
            reports.append(verify(book,stories,t,p,tests[j]))
        result['books'][key]=dict(sourceHash=digest,proposals=reports,
                                   controls=screen(stories,trials[:3],profiles))
        print(key,[(r['name'],round(r['ratio'],6),round(r['minimum'],6))for r in reports])
    def rounded(x):
        if isinstance(x,float):return round(x,9)
        if isinstance(x,list):return [rounded(i)for i in x]
        if isinstance(x,dict):return {k:rounded(v)for k,v in x.items()}
        return x
    dump(folder/'summary.json',rounded(result))
if __name__=='__main__':run()
