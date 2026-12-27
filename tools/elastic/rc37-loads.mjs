// Independent load take-off and the four R35 support-face checks.
// The two mixed elasticity runs only isolate input sensitivity. They are
// deliberately kept outside every Book, strength check and export path.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const rc=name=>import(pathToFileURL(resolve('src/design/rc31',name+'.js')));
const {studyFrame,RC35_FRAMES,studyCases}=await rc('rc35Models');
const {trial37,J37}=await rc('rc37Model');
const {frameHash}=await rc('analysis');
const {frame35,solve35}=await rc('rc35Frame');
const {read37}=await rc('rc37Packet');
const {scope}=read37();
const near=(a,b,tol=1e-8)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<tol,a+' != '+b);
const sum=a=>a.reduce((x,y)=>x+y,0);
const members=['BY300','BY301','BY310','BY311'];
const eq=['EX','EY','EX-NEG','EY-NEG'];
const book={R35:studyFrame('R35'),J37:trial37()};
const audit={};
function takeOff(m,H){
 assert.equal(m.analysisSettings.includeSelfWeight,false);
 assert.equal(m.massSources.length,1);
 const [src]=m.massSources;
 assert.equal(src.includeMemberMass,false);
 assert.equal(src.includeNodeMass,false);
 assert.deepEqual(src.components,[{caseId:'D',factor:1}]);
 const points=new Map(m.nodes.map(n=>[n.id,n])),byMember=new Map();
 for(const {id,n1,n2,secId}of m.members){
  const a=points.get(n1),b=points.get(n2);
  const L=Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
  byMember.set(id,{height:a.z,L,end:b.z});
  if(!members.includes(id))continue;
  const section=m.sections.find(r=>r.id===secId.split('@')[0]);
  assert.equal(section.dimensionUnit,'mm');
  assert.equal(section.params.B,266);
  assert.equal(section.params.H,H);
  near(L,3.4);
  const rows=m.loads.filter(l=>l.case==='D'&&l.member===id);
  assert.equal(rows.length,1);
  near(rows[0].w,24*.266*(H/1000-.150));
 }
 const forces=new Map();
 for(const l of m.loads.filter(x=>x.case==='D')){
  assert.equal(l.dir,'-z');
  const joint=l.type==='nodal',member=joint?null:byMember.get(l.member);
  if(!joint){
   assert.equal(l.type,'udl');
   near(member.height,member.end);
  }
  const z=joint?points.get(l.node).z:member.height;
  const w=joint?l.P:l.w*member.L;
  assert.ok(w>0&&z>=0);
  forces.set(z,(forces.get(z)||0)+w);
 }
 assert.equal(forces.size,4);
 const fixed=forces.get(0);assert.ok(fixed>0);
 forces.delete(0);
 const dead=sum([...forces.values()]),base=.15*dead;
 const moment=sum([...forces].map(([h,w])=>h*w));
 for(const pattern of eq){
  const f=m.loads.filter(l=>l.case===pattern);
  assert.equal(f.length,18);
  assert.equal(new Set(f.map(l=>l.node)).size,18);
  near(sum(f.map(l=>l.P)),base);
  for(const l of f){
   assert.equal(l.dir,(pattern.endsWith('-NEG')?'-':'+')+pattern[1].toLowerCase());
   const z=points.get(l.node).z;
   near(l.P,base*forces.get(z)*z/moment/6);
  }
 }
 return {dead,fixed,base};
}
for(const [name,m]of Object.entries(book)){
 assert.equal(frameHash(m),name==='J37'?J37:RC35_FRAMES.R35);
 audit[name]=takeOff(m,name==='J37'?690:680);
}
const delta=4*.266*.010*3.4*24;
near(audit.J37.dead-audit.R35.dead,delta);
near(audit.J37.base-audit.R35.base,.15*delta);
near(audit.J37.fixed,audit.R35.fixed);
const a=book.R35.loads,b=book.J37.loads;
assert.equal(a.length,b.length);
const changed=a.filter((item,i)=>{
 const other=b[i];
 assert.equal(item.id,other.id);
 if(JSON.stringify(item)===JSON.stringify(other))return false;
 if(item.case==='D'){
  assert.ok(members.includes(item.member));
  near(other.w-item.w,24*.266*.010);
  assert.deepEqual({...item,w:other.w},other);
 }else{
  assert.ok(eq.includes(item.case));
  assert.deepEqual({...item,P:other.P},other);
 }
 return true;
});
assert.equal(changed.length,4+4*18);
for(const name of ['R35','J37']){
 const test=structuredClone(book[name]);
 test.loads.find(l=>l.case==='D'&&l.member===members[0]).w+=.001;
 assert.throws(()=>takeOff(test,name==='J37'?690:680),assert.AssertionError);
 const wrong=structuredClone(book[name]);
 wrong.loads.find(l=>l.case==='EY-NEG').P+=.01;
 assert.throws(()=>takeOff(wrong,name==='J37'?690:680),assert.AssertionError);
}
// Equilibrium from i-end shear and end moment. Cross-check interpolation
// of the two physical end moments plus the loaded simple-span parabola.
function face(actions,L,x,q){
 const left=-actions[5]+x*(actions[1]-q*x/2);
 const ends=(x/L-1)*actions[5]+x/L*actions[11]+q*x*(L-x)/2;
 near(left,ends);
 return left;
}
const events=scope.original.direct.events;
assert.equal(events.length,4);
const study=[];
for(const [stiffness,m] of Object.entries(book)){
 const frame=frame35(m);
 for(const [gravity,loads] of Object.entries(book)){
  const cases=studyCases(loads,true),rows=[];
  for(const combo of new Set(events.map(e=>e.combo))){
   const chosen=cases.filter(c=>c.comboId===combo&&c.offset===0);
   assert.equal(chosen.length,1);
   assert.equal(chosen[0].combo.factors.D,1.2);
   const analysis=solve35(frame,chosen[0],8);
   for(const event of events.filter(e=>e.combo===combo)){
    const {member,side,x}=event;
    const {L}=frame.slots.get(member);
    near(x,side==='i'?.3375:L-.3375);
    assert.equal(event.axis,'Mz');
    const check=state=>face(state.end.get(member),L,x,analysis.loads.udl.get(member));
    const one=check(analysis.first),two=check(analysis.direct);
    const excess=Math.abs(two)-1.4*Math.abs(one),over=excess>1e-9*(1+Math.max(Math.abs(one),Math.abs(two)));
    if(stiffness===gravity){
     const ref=gravity==='R35'?event:scope.proposed.direct.rechecked.find(e=>e.combo===combo&&e.member===member);
     near(one,ref.one);
     near(two,ref.two);
     assert.equal(over,ref.exceeds);
    }
    rows.push({member,side,combo,x,one,two,excess,over});
   }
  }
  assert.equal(rows.length,4);
  for(const row of rows){
   near(row.one,rows[0].one);
   near(row.two,rows[0].two);
  }
  study.push({stiffness,gravity,diagnosticOnly:stiffness!==gravity,over:rows.filter(r=>r.over).length,rows});
 }
}
assert.deepEqual(study.map(x=>x.over),[4,4,0,0]);
assert.equal(changed.filter(x=>x.case==='D').length,4);
assert.equal(frameHash(book.R35),RC35_FRAMES.R35);
assert.equal(frameHash(book.J37),J37);
assert.deepEqual(process.argv.slice(2),['--check']);
console.log(JSON.stringify({audit,delta,study:study.map(({rows,...t})=>({...t,example:rows[0]})),
 approved:false,reclassified:0,designTransferAllowed:false},null,2));
