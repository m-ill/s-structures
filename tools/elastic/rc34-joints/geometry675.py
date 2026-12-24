"""C675 geometry from raw member paths and native arcs. Comparisons only."""
import itertools
import json
import hashlib
import math
import runpy
from materials import C675, HERE, ROOT, COMMON, indexed, need, read
from robust import grid

K = runpy.run_path(str(ROOT/'tools/elastic/rc34-detail-check.py'))

def digest(data):
    return hashlib.sha256(COMMON['canonical'](data).encode()).hexdigest()

def check(a,b,tol=1e-8):
    need(abs(a-b)<tol,f'C675 geometry {a} != {b}')

def fit(a,book,shape,offsets):
    # Physical ties stay in place. Only the arithmetic leg credit changes.
    lim=grid.pitch_limit(9.53,4,675.)
    p=grid.Profile(dict(shape=shape,db=9.53));rows=[]
    h,stories=grid.frame(book);need(h==C675,'C675 pitch input')
    for story,(length,arms) in enumerate(stories,1):
        p.fields(arms)
        test=grid.uniforms(length,arms,p,4)
        need(not test['survivors'],'surviving constant pitch needs review')
        free=grid.free_pitch(p,length,offsets,lim)
        need(not free['counts'],'nonuniform layout requires additional testing')
        n=math.ceil(length/65);first=(length-(n-1)*65)/2
        z=[first+i*65 for i in range(n)]
        gap=min(p.hoop_bar(v)for v in z)
        need(n==13 and gap<0. and any(abs(v-length/2)<1e-8 for v in grid.crossing_heights(p,arms)),
             '65 mm collision control')
        height=1000*a.clear['C'+str(story)+'00']
        def even(s):
            k=math.ceil(height/s);return k+k%2
        rows.append(dict(storey=story,clearColumn=height,columnCountAtLimit=even(lim),
            columnCountAt65=even(65),panelHeight=length,at65Count=n,firstAt65=first,
            minFaceAt65=first-9.53/2-max(abs(x)for x in offsets),
            crossingAt65=gap,uniformRejectedCounts=[test['minCount'],test['maxCount']],
            nonInterlacedMinPitch=free['nonInterlacedMin'],nonuniformNecessaryCounts=free['counts']))
    # Both physical phases and every possible loss of one counted CT per direction.
    hx=0.;half=(675-80-9.53)/2
    for phase in shape['phases']:
        for axis,group in ((2,phase[:3]),(1,phase[3:])):
            centres=[t['primitives'][2]['start'][axis]*1000 for t in group]
            for selected in itertools.combinations(centres,2):
                xx=sorted([-half,*selected,half])
                hx=max(hx,max(v-u for u,v in zip(xx,xx[1:])))
    return dict(diameter=9.53,legs=4,maximumPitch=lim,maxProjectedSpacing=hx,physicalLegs=5,offsets=offsets,
        restriction='Fixed beam bars, closure and six CT planes. Both edge centres within half pitch. Variable pitch also assumes disjoint vertical envelopes.',
        floors=rows)

def geometry(a,book,path,hoops):
    raw=read(path);g=raw['candidate']
    inp=json.loads(path.read_bytes(),parse_float=COMMON['Literal'],object_pairs_hook=COMMON['unique'])['candidate']
    need(g['status']=='OK' and raw['sourceHash']==g['sourceHash']==a.id==C675 and
        g['scheduleHash']==digest([a.id,inp['schedule'],inp['shapes']]),'C675 schedule')
    keys=('nodes','members','designDetails','sections','globalSections','officeSections',
          'materials','globalMaterials','officeMaterials')
    need(digest({k:a.literal[k] for k in keys if k in a.literal})==g['placement']['geometryInputHash'],
         'original source geometry')
    need(not g['appliedToModel'] and not g['placement']['appliedToAnalysis'] and all(
        q['methodReviewRequired'] and not any(q[k] for k in ('designTransferAllowed','fabricationApproved',
        'qualifiedSeismicCredit')) for q in (raw,g)),'C675 scope')
    shapes=indexed(g['shapes'],'shapeId');rows=indexed(g['schedule'])
    need(set(rows)==set(a.mm)|set(a.jj) and len(rows)==57 and len(shapes)==7,'coverage')
    support={k:K['supported_clear'](v)for k,v in shapes.items()}
    check(max(support.values()),g['summary']['maxSupportedClear'],1e-6)
    need(max(support.values())<.150,'support screen')
    cache={};pCache={};ends={};steps={}
    mass=oldMass=0.;levels=ties=removed=nPaths=0
    panelGap=hookGap=pairGap=1.;faceExtent=0.;interfaces=[]
    panels=indexed(g['joints'],'node')
    for key,x in rows.items():
        j=a.jj.get(key)
        ident=j['columnMemberId'] if j else key
        d=a.dd[ident];m=a.mm[ident];col=ident.startswith('C')
        sid=x['shapeId'];sh=shapes[sid]
        need(a.geometry[ident]==(sh['B'],sh['H']) and
             sh['bars']==[{k:b[k] for k in ('y','z','diameter')}for b in d['bars']],'section')
        orig=list(map(float,d['crossTiePlaneOffsets']))
        off=x['offsets']
        need(off==(K['PROPOSED_PLANES'] if col else orig) and x['pairs']==d['crossTieBarPairs']
             and x['status']=='OK' and x['detail']['status']=='OK','ties')
        if col:need(orig==K['SOURCE_PLANES'] and x['pairs']==K['PAIRS'],'source')
        if sid not in cache:
            cache[sid]=K['check_shape'](d,sh,off)
            for phase in sh['phases']:
                for u,v in itertools.combinations(phase,2):
                    gap=K['path_gap'](K['chords'](u),K['chords'](v))[0]-.00953
                    pairGap=min(pairGap,gap)
            margin=min((sh['H'] if axis==1 else sh['B'])*500-
                max(map(abs,grid.bounds(part,axis)))-4.765 for axis in (1,2)
                for part in [sh['hoop'],*sh['phases'][0],*sh['phases'][1]])
            need(margin>=sh['cover']*1000-1e-7,'arc cover')
        outer,old,new,refined,phases,reported=cache[sid]
        hookGap=min(hookGap,reported)
        check(x['detail']['hoopCrossTieClearanceLowerBound'],reported)
        need(refined>=reported-1e-8,'arc refinement')
        if j:
            L=j['jointPanelHeight'];start=0.;prev=n=round(L/j['reinforcement']['spacing'])
            need(list(map(float,j['jointCrossTiePlaneOffsets']))==orig,'panel input')
            paths=K['beam_bar_paths'](a.nd,[a.mm[i] for i in j['memberIds']],a.dd,j)
            gap,count=K['panel_clearance'](paths,x,phases,pCache)
            check(gap,panels[key]['beamClearanceLowerBound'],1e-6)
            panelGap=min(panelGap,gap);nPaths+=count
        else:
            L=a.clear[key];s=d['stirrups']['spacing']
            start=a.jj.get(m['n1'],{}).get('jointPanelHeight' if col else 'jointWidth',0)/2
            n=math.ceil(L/s-1e-10);n+=n%2 if col else 0
            prev=round(a.L[key]/s);check(prev*s,a.L[key])
            removed+=sum(not start-1e-9<(i+.5)*s<start+L+1e-9 for i in range(prev))
        need(n==x['count'] and n%2==0 and prev==x['original']['levels'],'alternation')
        s=L/n
        for expected,value in [(start,x['start']),(start+L,x['end']),(s,x['spacing']),
             (start+s/2,x['first']),(start+L-s/2,x['last'])]:check(expected,value)
        lo,hi=(v*.001 for v in grid.bounds(sh['hoop'],0))
        e0=s/2+min(lo,*off)-.00953/2;e1=s/2-max(hi,*off)-.00953/2
        need(min(e0,e1)>0,'adjacent planes');check(e0,x['clearStart']);check(e1,x['clearEnd'])
        if col:steps[key]=s;ends[key]=(e0,e1)
        else:faceExtent=max(faceExtent,s/2+max(abs(lo),abs(hi)))
        mass+=(outer+new)*n*.56;oldMass+=(outer+old)*prev*.56
        levels+=n;ties+=n*len(off)
    for node,j in panels.items():
        for link in j['links']:
            k=link['member'];i=int(link['below'])
            gap=ends[k][i]+ends[node][1-i]
            pitch=(steps[k]+steps[node])/2
            need(link['alternationContinuous'] and gap>0 and pitch<=.0700001,'interface')
            check(gap,link['separation']);check(pitch,link['pitch'])
            steps[node+'-'+k]=pitch;interfaces.append(gap)
    need(len(interfaces)==30 and len(steps)==66 and min(hookGap,pairGap,panelGap)>0
         and faceExtent<=.05 and nPaths==456,'geometry evidence')
    check(faceExtent,g['summary']['maxHoopExtent'])
    check(mass,g['summary']['quantity']['mass']);check(oldMass,raw['summary']['quantity']['mass'])
    check(panelGap,g['summary']['criticalClearance']['lowerBound'],1e-6)
    need(removed==raw['summary']['quantity']['levelsInPanels'] and
         levels==hoops['levels'] and ties==hoops['ties'] and 2*ties==g['summary']['hookContacts'],'counts')
    for legs,h in hoops['byNominalLegCount'].items():
        cap=grid.pitch_limit(9.53,int(legs),675.)
        check(cap,h['limitMM'])
        bad={k for k,z in steps.items()if z*1000>cap+1e-7}
        need(len(bad)==h['exceed'] and (h['locations'] is None or set(h['locations'])==bad),'Ash')
    x=rows['C100'];s=shapes[x['shapeId']]
    evidence=dict(scheduleHash=g['scheduleHash'],zones=len(rows),hookContacts=2*ties,beamBarFragments=nPaths,
        crossingsBefore=raw['summary']['projectionCrossings'],crossingsAfter=g['summary']['projectionCrossings'],
        overlapRemoved=removed,levels=levels,crossTies=ties,massBefore=oldMass,massTrial=mass,
        maximumSupportGap=max(support.values())*1000,maximumHoopExtent=faceExtent*1000,
        minHoopToTie=hookGap*1000,minTieToTieBound=pairGap*1000,minBeamToCage=panelGap*1000,
        beamWitness={k:g['summary']['criticalClearance'][k] for k in ('id','bar','mark','level')},
        minInterface=min(interfaces)*1000,minBeamClearMinus4H=min((a.clear[k]-4*a.geometry[k][1])*1000
             for k in a.bm),longitudinalFraction=sum(b['area'] for b in a.dd['C100']['bars'])/a.width**2)
    return evidence,fit(a,book,s,[1000*v for v in x['offsets']])
