import {dimensions} from './sectionLayout.js';
import {kdsCrackSpacing} from '../rc/kdsCrackControl.js';

// KDS 14 20 20:2022 4.2.3(4),(6), mm and MPa. Ordinary flexure,
// single rows, same bar product and centre inset on all four faces.
// Both moment signs are covered. No crack-width or water-tightness waiver.
const invalid=1e9;
function valid(s,g,environment){
 return (environment==='dry'||environment==='other')&&s.kind==='beam'&&
  Number.isFinite(s.fy)&&s.fy>0&&s.fy<=600&&Number.isFinite(s.tolerance)&&s.tolerance>=0&&
  Number.isInteger(s.top)&&s.top>=2&&Number.isInteger(s.bottom)&&s.bottom>=2&&
  Number.isInteger(s.side)&&s.side>=0&&Number.isFinite(s.b)&&Number.isFinite(s.h)&&
  Number.isFinite(g?.db)&&g.db>0&&g.inset>g.db/2&&2*g.inset<Math.min(s.b,s.h);
}
const ratio=(x,y)=>y>0&&Number.isFinite(x/y)?x/y:invalid;

// Extra layout assumption for a reversible, full-height cage: require
// a distinct additional bar inside each half on each side, even after
// the position reserve. Corner main bars bound the uniform pitch.
// The code does not prescribe a separate numeric count of two.
function sideRoom(s,g){
 const clear=s.h-2*g.inset;
 return clear/2-clear/(s.side+1);
}
function spacingRow(s,g,environment,skin){
 const id=skin?'rc-skin':'rc-crack';
 const base={id,at:null,unit:'mm',designTransferAllowed:false};
 if(skin&&Number.isInteger(s.side)&&s.side>=0&&s.side<2)
  return {...base,status:'NG',unit:'bars',demand:2,capacity:s.side,ratio:s.side?2:null,
   reason:s.side?'BEAM_SKIN_HALF_DEPTH_COVERAGE_REQUIRED':'BEAM_SKIN_REINFORCEMENT_REQUIRED',
   basis:'one-extra-bar-inside-each-half-per-side'};
 if(!valid(s,g,environment))
  return {...base,status:'NOT_CHECKED',demand:null,capacity:null,ratio:null,
   reason:['dry','other'].includes(environment)?'CRACK_SPACING_INPUT_REQUIRED':'CRACK_ENVIRONMENT_REQUIRED'};
 const t=s.tolerance;
 if(skin&&sideRoom(s,g)<=t)
  return {...base,status:'NG',demand:t,capacity:sideRoom(s,g),ratio:t/sideRoom(s,g),
   reason:'BEAM_SKIN_POSITION_RESERVE',basis:'one-extra-bar-inside-each-half-per-side'};
 const intervals=skin?s.side+1:Math.min(s.top,s.bottom)-1;
 const pitch=((skin?s.h:s.b)-2*g.inset)/intervals;
 // The first upper bound decreases with cc. Use the larger surface
 // distance, not the smaller distance used by the minimum cover check.
 const cover=g.inset-g.db/2+t,spacing=pitch+2*t;
 const value=kdsCrackSpacing({spacing,cover,fy:s.fy,environment});
 const {capacity,first,second,kappa,fs,stressBasis}=value;
 const ok=value.status==='OK'&&spacing<=capacity;
 return {...base,status:ok?'OK':'NG',reason:ok?null:capacity<=0?'CRACK_SPACING_NONPOSITIVE_LIMIT':
  skin?'BEAM_SKIN_SPACING_EXCEEDED':'FLEXURAL_BAR_SPACING_EXCEEDED',
  demand:spacing,capacity,ratio:value.ratio,cover,pitch,first,second,kappa,fs,environment,stressBasis,
  face:skin?'both-sides':s.top===s.bottom?'both':s.top<s.bottom?'top':'bottom'};
}

export function crackRows(s,g,environment){
 if(s.kind==='column')return [];
 const rows=[spacingRow(s,g,environment,false)];
 if(s.h>900)rows.push(spacingRow(s,g,environment,true));
 return rows;
}

// Ranking only. The existing KDS implementation above owns the verdict.
export function crackScreen(s,g,environment){
 if(s.kind==='column')return 0;
 if(!valid(s,g,environment))return invalid;
 const t=s.tolerance,cover=g.inset-g.db/2+t;
 const k=environment==='dry'?280:210,fs=2*s.fy/3;
 const cap=Math.min(375*k/fs-2.5*cover,300*k/fs);
 let pitch=(s.b-2*g.inset)/(Math.min(s.top,s.bottom)-1);
 if(s.h>900){
  if(s.side<2||sideRoom(s,g)<=t)return invalid;
  pitch=Math.max(pitch,(s.h-2*g.inset)/(s.side+1));
 }
 return ratio(pitch+2*t,cap);
}

/**
 * Necessary condition only, within the declared ordinary indoor catalog.
 * The lower bound intentionally ignores extra compression-member spacing.
 * Nominal pitch must allow BOTH loss of clearance and growth of maximum
 * centre spacing. For a given bar pair, larger cover only lowers the cap.
 * No conclusion is drawn for independently supplied bar centroids.
 */
export function pitchConflict(s,c,environment) {
 if(!environment||s.kind!=='beam'||s.material!=='rc'||s.centroidDepth!==undefined)return null;
 const t=s.tolerance,minimum=(s.fc>=40?30:40)+t;
 const cover=Math.min(...c.cover.filter(x=>x>=minimum));
 if(!Number.isFinite(cover))return null;
 let best=null,pairs=0;
 for(const diameter of c.diameter)for(const tie of c.tie){
  const g=dimensions({...s,diameter,tie,cover});
  if(g.reason)return null;
  const low=g.db+Math.max(25,g.db,4*s.aggregate/3)+2*t;
  const result=kdsCrackSpacing({spacing:low+2*t,cover:g.inset-g.db/2+t,fy:s.fy,environment});
  if(!Number.isFinite(result.capacity))return null;
  const high=result.capacity-2*t;
  if(low<=high+1e-8)return null;
  pairs++;
  if(!best||low-high<best.gap)best={diameter,tie,cover,low,high,gap:low-high};
 }
 return best?{...best,pairs,environment,reason:'CATALOG_PITCH_CONFLICT'}:null;
}
