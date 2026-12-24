"""One CPU. Millimetre geometry of the two unmodified 660 mm frame Books.
Combine identical opposing support paths only after verifying full coverage.
Columns keep six real cross ties. Reduced leg counts affect arithmetic only.
"""
import hashlib
import json
import math
import runpy
from collections import defaultdict
from pathlib import Path
from functools import lru_cache

BOOK=runpy.run_path('tools/elastic/rc31-book.py')
def need(ok,msg):
    if not ok: raise ValueError(msg)
def read(p):return json.loads(Path(p).read_bytes(),object_pairs_hook=BOOK['unique'])
def dump(p,obj):
    with Path(p).open('x',encoding='utf8',newline='\n') as handle:
        print(json.dumps(obj,ensure_ascii=False,indent=2,allow_nan=False),file=handle)
def mul(x):return tuple(q*1000 for q in x)
def point(t,q):
    return tuple(1000*(v+q['radius']*(x*math.cos(t)+y*math.sin(t))) for v,x,y in zip(q['center'],q['u'],q['v']))
def bounds(piece,axis):
    vals=[]
    for q in piece['primitives']:
        if q['kind']=='line':
            vals.extend((1000*q['start'][axis],1000*q['end'][axis]))
        else:
            t=math.atan2(q['v'][axis],q['u'][axis]);a,b=sorted((0.,q['sweep']))
            vals.extend(point(w,q)[axis] for w in (a,b,*(t+i*math.pi for i in range(-3,4) if a<t+i*math.pi<b)))
    return min(vals),max(vals)

def chords(piece):
    """Bound each analytic arc by an inscribed polygon and its sagitta."""
    out=[]
    for q in piece['primitives']:
        if q['kind']=='line':
            a,b=mul(q['start']),mul(q['end']);n=max(1,math.ceil(abs(b[0]-a[0])/.025))
            pts=[tuple(x+(y-x)*i/n for x,y in zip(a,b)) for i in range(n+1)]
            sag=0.
        else:
            w=q['sweep'];n=math.ceil(abs(w)*90/math.pi)
            pts=[point(i*w/n,q) for i in range(n+1)]
            sag=1000*q['radius']*(1-math.cos(w/(2*n)))
        out.extend((a,b,sag) for a,b in zip(pts,pts[1:]))
    return out

def plan_distance(a,b,c,d):
    """Exact distance of two projected segments."""
    ax,ay=a[1:];bx,by=b[1:];cx,cy=c[1:];dx,dy=d[1:]
    p,q=bx-ax,by-ay;r,s=dx-cx,dy-cy
    det=p*s-q*r
    if abs(det)>1e-13 and 0<=((cx-ax)*s-(cy-ay)*r)/det<=1 and 0<=((cx-ax)*q-(cy-ay)*p)/det<=1:
        return 0.
    def dist(x,y,u,v):
        n=u*u+v*v;t=min(1,max(0,(u*x+v*y)/n)) if n else 0.
        return math.hypot(x-u*t,y-v*t)
    return min(dist(cx-ax,cy-ay,p,q),dist(dx-ax,dy-ay,p,q),
               dist(ax-cx,ay-cy,r,s),dist(bx-cx,by-cy,r,s))

def frame(path):
    raw=json.loads(Path(path).read_bytes(),parse_float=BOOK['Literal'],object_pairs_hook=BOOK['unique'])
    literal=raw['pages'][0]['model']
    for c in literal['analysisCases']:
        for k in ('status','lastRun','staleReason'):c.pop(k,None)
    digest=hashlib.sha256(BOOK['canonical'](literal).encode()).hexdigest()
    m=BOOK['book_model'](Path(path),{'sourceHash':digest},raw['fixtureVersion'])
    dd={x['memberId']:x for x in m['designDetails']['reinforcement']}
    jj={x['nodeId']:x for x in m['designDetails']['connections']}
    mm={x['id']:x for x in m['members']}
    need(len(dd)==len(mm)==39 and len(jj)==18,'scope')
    mats={r['id']+'@'+str(r['version']):r['strength'] for r in m['materials'] if 'strength'in r}
    need(all(mats[r['barMaterialId']]['steel']['Fy']==400 and
             mats[r['stirrupMaterialId']]['steel']['Fy']==500 for r in dd.values()),'bars')
    need(all(mats[j['jointMaterialId']]['concrete']['fck']==40 and j['jointCover']==.04 for j in jj.values()),'joints')
    need(all(mats[t['matId']]['concrete']['fck']==40 for t in mm.values()),'members')
    stories=[]
    for story in '123':
        ys=[j for k,j in jj.items() if k[1]==story]
        L=ys[0]['jointPanelHeight']*1000;paths=defaultdict(list)
        need(len(ys)==6 and all(v['jointPanelHeight']*1000==L for v in ys),'six equal panel heights')
        for j in ys:
            for k in j['memberIds']:
                if k[0]!='B':continue
                mbr=mm[k];d=dd[k];begin=mbr['n1']==j['nodeId']
                need(d['startFabricationShape']==d['endFabricationShape']=='straight' and
                     not d['lapRequired'] and mbr['localAxis']['roll']==0,'straight beam bars only')
                # A D13 trial would shorten straight tips by 3.17 mm. Even the
                # through-bar half arms reach the panel centre. Use this union.
                for b in d['bars']:
                    axis=2 if k[1]=='X' else 1
                    transverse=1000*b['z']*(-1 if axis==2 else 1)
                    h=b['y']*1000+L/2
                    need(abs(b['diameter']-.0127)<1e-10,'D13 beam bars')
                    paths[axis,h,transverse].append(begin)
        need(all(set(locations)=={True,False} for locations in paths.values()),'opposite arm coverage')
        stories.append((L,sorted(paths)))
    return digest,stories

def pitch_limit(db,legs,width=660.):
    core=width-80.;hc=core-db
    ratios=(.3*hc*40/500*((width/core)**2-1),.09*hc*40/500)
    return legs*(71.33 if db==9.53 else 126.7)/max(ratios)

class Profile:
    def __init__(self,variant):
        self.spec=variant;sh=variant['shape'];self.db=variant['db']
        self.root=chords(sh['hoop']);self.span=bounds(sh['hoop'],0)
        self.axes=[[[None,*[bounds(t,k)for k in (1,2)]]for t in phase] for phase in sh['phases']]
        self.limits=[]
        for i in range(6):
            near=set()
            for ph in sh['phases']:
                tie=chords(ph[i]);R=self.db+8.
                for a,b,e in self.root:
                    for c,d,f in tie:
                        if any(max(a[j],b[j])+R<min(c[j],d[j]) or max(c[j],d[j])+R<min(a[j],b[j]) for j in (1,2)):continue
                        gap=plan_distance(a,b,c,d)
                        if gap<=R:near.add((min(a[0],b[0]),max(a[0],b[0]),gap,e+f))
            need(near,'pair contact ranges')
            self.limits.append(near)

    @lru_cache(maxsize=None)
    def hoop_ct(self,i,offset):
        return min(math.hypot(max(lo-offset,offset-hi,0.),r)-e-self.db for lo,hi,r,e in self.limits[i])

    def fields(self,paths):
        # Analytic projection for each planar cross tie. Beam pairs cross full
        # diameter over the union of all six joints, preserving 3-D separation.
        self.bars=defaultdict(list)
        self.cross=[[{} for i in range(6)] for p in range(2)]
        for axis,h,r in paths:
            for p in (0,1):
                for i in range(6):
                    lo,hi=self.axes[p][i][axis]
                    self.cross[p][i][h]=min(self.cross[p][i].get(h,1e3),max(lo-r,r-hi,0.))
            for a,b,e in self.root:
                if r<min(a[axis],b[axis])-35 or r>max(a[axis],b[axis])+35:continue
                x,y=a[0],a[axis]-r;u,v=b[0]-x,b[axis]-a[axis]
                self.bars[h].append((x,y,u,v,u*u+v*v,e))
        self.clear=(self.db+12.7)/2
        self.heights=sorted(self.bars)

    def hoop_bar(self,z):
        gap=20.
        for h,lines in self.bars.items():
            rel=h-z
            if abs(rel)>55:continue
            for x,y,u,v,w,e in lines:
                t=min(1.,max(0.,((rel-x)*u-y*v)/w)) if w else 0.
                gap=min(gap,math.hypot(x+u*t-rel,y+v*t)-e-self.clear)
        return gap

    def ct_bar(self,i,x,phase):
        return min(math.hypot(x-h,r)-self.clear for h,r in self.cross[phase][i].items())

    def regular(self,L,count):
        s=L/count;pts=[(j+.5)*s for j in range(count)]
        z=min(pts,key=self.hoop_bar)
        return dict(count=count,spacing=s,hoopGap=self.hoop_bar(z),at=z,
                    four=s/pitch_limit(self.db,4),three=s/pitch_limit(self.db,3))

def clip(poly,a,b,c):
    # Retain a*s+b*first <= c, including boundary contacts.
    out=[]
    for u,v in zip(poly,poly[1:]+poly[:1]):
        x=a*u[0]+b*u[1]-c;y=a*v[0]+b*v[1]-c
        if (x<=0)!=(y<=0):
            out.append(tuple(q+(p-q)*(x/(x-y)) for q,p in zip(u,v)))
        if y<=0:out.append(v)
    return out

def crossing_heights(p,paths):
    """Centre heights where a beam and an actual straight hoop leg coincide."""
    levels=set()
    for axis,h,r in paths:
        for q in p.spec['shape']['hoop']['primitives']:
            if q['kind']!='line':continue
            a,b=mul(q['start']),mul(q['end'])
            if min(a[axis],b[axis])<r<max(a[axis],b[axis]):
                levels.add(h-a[0]-(r-a[axis])*(b[0]-a[0])/(b[axis]-a[axis]))
    need(all(any(abs(h-q)<1e-6 for q in levels) for h in p.heights),'straight side coverage')
    return sorted(levels)

def uniforms(L,paths,profile,legs):
    # All line intersections are necessary. Curved sides only tighten.
    db=profile.db;heights=crossing_heights(profile,paths)
    r=(db+12.7)/2-1e-7
    sh=profile.spec['shape']
    need(sh['B']==sh['H'] and sh['cover']==.04 and sh['B'] in (.66,.675),'uniform frame')
    cap=pitch_limit(db,legs,1000*sh['B'])+1e-7
    lo=math.ceil(L/cap);hi=math.floor(L/(2*r))+1
    feasible=[]
    for n in range(lo,hi+1):
        mn=max(2*r,L/n);mx=min(cap,L/(n-1))
        if mn>mx+1e-9:continue
        poly=[(mn,0.),(mx,0.),(mx,mx/2),(mn,mx/2)]
        for abc in ((-.5,1,0),(n-1,1,L),(.5-n,-1,-L)):poly=clip(poly,*abc)
        candidates=[poly] if poly else []
        for j in range(n):
            for h in heights:
                result=[]
                for p in candidates:
                    coords=[a+j*s for s,a in p]
                    if max(coords)<=h-r or min(coords)>=h+r:result.append(p);continue
                    for sign in (1,-1):
                        q=clip(p,sign*j,sign,sign*h-r)
                        if q:result.append(q)
                candidates=result
                if not candidates:break
            if not candidates:break
        if candidates:
            entry=dict(count=n,pitchMin=min(s for p in candidates for s,x in p),
                       pitchMax=max(s for p in candidates for s,x in p))
            # CT2 has a coplanar XY crossing with the hoop at height zero,
            # so |delta| >= db. Staying within both panel faces requires
            # |delta| <= s/2 - db/2. The central through bar intersects
            # CT2 in projection for *both* alternating hook phases.
            if n==24 and db==9.53 and L==840:
                need(min(r+e for lo,hi,r,e in profile.limits[1] if lo==hi==0.)<1e-9,'CT2 hoop')
                need(all(profile.cross[ph][1][L/2]<1e-9 for ph in (0,1)),'CT2 bar')
                # Maximum of an absolute affine form on the polygon occurs
                # at a vertex, and a delta bound is affine in s.
                far=max(abs(x+j*s+sgn*off-L/2) for p in candidates for s,x in p
                        for j,sgn in ((11,1),(12,-1)) for off in (db-1e-7,s/2-db/2+1e-7))
                entry.update(ct2MaxSeparation=far,ct2Required=profile.clear,
                             ct2ConflictEverywhere=far<r)
            feasible.append(entry)
    return dict(minCount=lo,maxCount=hi,spacingLimit=cap-1e-7,survivors=feasible)

def available(p,L,phase,offsets):
    # Exact forbidden regions from planar CT paths. The outer hoop adds at
    # least the two central straight sides at height zero.
    db=p.db;R=p.clear-1e-7
    forbidden=[(h-R,h+R) for h in p.heights]
    for i,q in enumerate(offsets):
        for h,t in p.cross[phase][i].items():
            if t>=R:continue
            width=math.sqrt(R*R-t*t)
            forbidden.append((h-q-width,h-q+width))
    bottom=db/2-min(*offsets,p.span[0]);top=L-db/2-max(*offsets,p.span[1])
    out=[]
    for lo,hi in sorted(forbidden):
        if lo>bottom:out.append((bottom,min(top,lo)))
        bottom=max(bottom,hi)
        if bottom>top:break
    if bottom<=top:out.append((bottom,top))
    return [(a,b) for a,b in out if a<=b]

def free_pitch(p,L,offsets,maxPitch):
    # Necessary reachability when successive physical assemblies do not
    # interlace. CT and outer legs share one common translated station list.
    win=[available(p,L,phase,offsets) for phase in (0,1)]
    lower=max(*offsets,p.span[1])-min(*offsets,p.span[0])+p.db-1e-7
    counts=[]
    for flip in (0,1):
        states=[(0.,0.)]
        for k in range(math.floor(L/lower)+1):
            nxt=[]
            for x,y in states:
                for a,b in win[(k+flip)%2]:
                    u=max(x+(lower if k else 0),a)
                    v=min(y+(maxPitch if k else maxPitch/2),b)
                    if u<=v:nxt.append((u,v))
            states=nxt
            if not states:break
            if max(y for x,y in states)>=L-maxPitch/2:counts.append(k+1)
    return dict(nonInterlacedMin=lower+1e-7,counts=sorted(set(counts)))

def at_bar(piece,bar,db):
    # Arc/chord distance differs by at most the chord sagitta. Refine
    # only pieces that could touch a particular upright centre line.
    center=(0.,bar['y']*1000,bar['z']*1000)
    def lower(a,b):return plan_distance(a,b,center,center)
    best=1e3
    for q in piece['primitives']:
        if q['kind']=='line':
            best=min(best,lower(mul(q['start']),mul(q['end'])))
            continue
        stack=[(0.,q['sweep'])]
        while stack:
            a,b=stack.pop()
            err=1000*q['radius']*(1-math.cos((b-a)/2))
            gap=lower(point(a,q),point(b,q))
            if gap-err>=best:continue
            if err<1e-6:
                best=min(best,gap-err)
            else:
                mid=(a+b)/2
                stack.extend(((a,mid),(mid,b)))
    return best-(db+1000*bar['diameter'])/2
