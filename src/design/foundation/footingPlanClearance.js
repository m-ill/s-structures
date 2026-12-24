import {getKcscRuleSources} from '../../metadata/kcscRuleSources.js';
function rectangle(context){
 const f=context?.footing,n=context?.node,x=f?.columnOffsetX??0,y=f?.columnOffsetY??0;
 if(![f?.B,f?.L,n?.x,n?.y,x,y].every(Number.isFinite)||f.B<=0||f.L<=0)return null;
 const cx=n.x-x,cy=n.y-y;if(![cx,cy].every(Number.isFinite))return null;
 return {x:cx,y:cy,B:f.B,L:f.L,scale:Math.max(Math.abs(n.x),Math.abs(n.y),Math.abs(x),Math.abs(y),f.B,f.L)};
}
// At a boundary, use the decimal values serialized in the Book. A tolerance
// that accepts a small overlap can turn a real violation into a false OK.
// Twice each gap and twice the required distance share one integer scale.
// Compare squared distances before converting anything back to a Number.
function decimalBoundary(a,b,required){
 const fields=({node:n,footing:f})=>[n.x,n.y,f.columnOffsetX??0,f.columnOffsetY??0,f.B,f.L];
 const parts=[...fields(a),...fields(b),required].map(value=>{
  const [mantissa,power='0']=String(value).split('e'),[whole,fraction='']=mantissa.split('.');
  return {digits:BigInt(whole+fraction),exponent:Number(power)-fraction.length};
 });
 const exponent=Math.min(...parts.map(p=>p.exponent));
 const v=parts.map(p=>p.digits*10n**BigInt(p.exponent-exponent));
 const abs=x=>x<0n?-x:x,positive=x=>x>0n?x:0n;
 const gap=i=>2n*abs(v[i]-v[i+2]-v[i+6]+v[i+8])-v[i+4]-v[i+10];
 const x=gap(0),y=gap(1),overlap=x<0n&&y<0n;
 const delta=positive(x)**2n+positive(y)**2n-(2n*v[12])**2n;
 const length=t=>Number(String(t*5n)+'e'+String(exponent-1));
 const gapX=length(x),gapY=length(y);
 const clearance=delta===0n?required:Math.hypot(Math.max(0,gapX),Math.max(0,gapY));
 return {gapX,gapY,overlap,clearance,failed:overlap||delta<0n};
}
function pairDistance(current,peer,a,b,required){
 const gapX=Math.abs(a.x-b.x)-(a.B+b.B)/2,gapY=Math.abs(a.y-b.y)-(a.L+b.L)/2;
 const overlap=gapX<0&&gapY<0,clearance=Math.hypot(Math.max(0,gapX),Math.max(0,gapY));
 if(![gapX,gapY,clearance].every(Number.isFinite))return null;
 // This bound selects a more precise computation. It never relaxes a limit.
 const scale=Math.max(a.scale,b.scale,required,clearance);
 const bound=Math.max(32*Number.MIN_VALUE,32*Number.EPSILON*scale);
 if(Math.abs(clearance-required)<=bound||Math.abs(gapX)<=bound||Math.abs(gapY)<=bound){
  const exact=decimalBoundary(current,peer,required);
  if(![exact.gapX,exact.gapY,exact.clearance].every(Number.isFinite))return null;
  return exact;
 }
 return {gapX,gapY,overlap,clearance,failed:overlap||clearance<required};
}
export function evaluateFootingPlanClearance({current,peers,comparisonBudget={remaining:100000}}){
 const f=current.footing,required=f.footprintClearance,base={qualification:'explicit-project-plan-constraint',siteFitVerified:false,methodReviewRequired:true,designTransferAllowed:false,codeReferences:getKcscRuleSources(['142070']).map(r=>({...r,clause:'4.2.1'})),scope:'axis-aligned global X/B and Y/L rectangular projections of registered footings; minimum plan clearance applies regardless of elevation; not a 3D collision, cadastral or excavation check'};
 const nc=reason=>({...base,status:'NOT_CHECKED',ratio:null,incomplete:true,reason});
 if(!Number.isFinite(required)||required<0||typeof f.footprintClearanceReference!=='string'||!f.footprintClearanceReference.trim())return {...nc('FOOTPRINT_CLEARANCE_INPUT_REQUIRED'),blockerKind:'input-required',requiredInputFields:['footprintClearance','footprintClearanceReference'],inputTargets:[{type:'foundation-record',id:f.id,version:f.version}]};
 const own=rectangle(current);if(!own)return nc('FOOTPRINT_PLAN_GEOMETRY_REQUIRED');
 if(!Number.isSafeInteger(comparisonBudget.remaining)||comparisonBudget.remaining<0)return nc('FOOTPRINT_COMPARISON_BUDGET_INVALID');
 let compared=0,missing=0,violations=0,minimumClearance=null,governing=null;const pairs=[];
 for(const [id,peer] of peers){
  if(id===f.id)continue;if(comparisonBudget.remaining===0)break;comparisonBudget.remaining--;compared++;
  const other=rectangle(peer),entry={peerId:id,peerVersion:peer.footing?.version??null};
  if(!other){missing++;if(pairs.length<50)pairs.push({...entry,status:'NOT_CHECKED',reason:'FOOTPRINT_PLAN_GEOMETRY_REQUIRED'});continue;}
  const distance=pairDistance(current,peer,own,other,required);
  if(!distance){missing++;if(pairs.length<50)pairs.push({...entry,status:'NOT_CHECKED',reason:'FOOTPRINT_PLAN_NUMERIC_RANGE_UNSUPPORTED'});continue;}
  const {gapX,gapY,overlap,clearance,failed}=distance;
  const ratio=!overlap&&clearance>0&&Number.isFinite(required/clearance)?required/clearance:!failed?0:null;
  const row={...entry,status:failed?'NG':'OK',clearance,required,overlap,gapX,gapY,ratio};
  if(failed)violations++;
  minimumClearance=minimumClearance===null?clearance:Math.min(minimumClearance,clearance);
  if(!governing||row.overlap&&!governing.overlap||row.status==='NG'&&governing.status!=='NG'||row.overlap===governing.overlap&&row.clearance<governing.clearance)governing=row;
  if(pairs.length<50)pairs.push(row);
 }
 const expected=Math.max(0,peers.size-(peers.has(f.id)?1:0)),notComparedCount=expected-compared,incomplete=missing>0||notComparedCount>0;
 return {...base,status:violations?'NG':incomplete?'NOT_CHECKED':'OK',ratio:governing?.ratio??null,incomplete,reason:violations?'FOOTPRINT_PLAN_CLEARANCE_VIOLATION':incomplete?'FOOTPRINT_PLAN_COVERAGE_INCOMPLETE':null,pairs,governing,minimumClearance,required,comparedCount:compared,violationCount:violations,missingGeometryCount:missing,notComparedCount,detailsTruncated:compared>pairs.length,reference:f.footprintClearanceReference,units:{clearance:'m'}};
}
