// KDS 14 31 10:2024, 4.4.3.1. Distinct from the elastic service screen.
// Dimensions in mm, length in m, E/fy in MPa, signed T in kN·m.
// C [mm³] is the torsional shear constant, never the solver's J [m⁴].
const positive=n=>Number.isFinite(n)&&n>0;
const phi=.90;

function tube(s,t) {
 const {shape,b,h,length,fy,E,fabrication}=s;
 const pipe=shape==='PIPE';
 const flatWidth=pipe?null:Math.max(b,h)-(fabrication==='built-up'?2:3)*t;
 const slenderness=(pipe?h:flatWidth)/t;
 const C=pipe?Math.PI*(h-t)**2*t/2:2*(b-t)*(h-t)*t-4.5*(4-Math.PI)*t**3;
 const base={designThickness:t,flatWidth,slenderness,C};
 if(!(2*t<Math.min(b,h))||!pipe&&Math.min(b,h)<=3*t||!positive(C)||!positive(slenderness))
  return {reason:'STEEL_TORSION_GEOMETRY_REQUIRED'};
 let Fcr=.6*fy,branch='4.4-8';
 if(pipe){
  const a=1.23*E/(Math.sqrt(length*1000/h)*slenderness**1.25);
  const bcr=.60*E/slenderness**1.5;
  Object.assign(base,{Fcr6:a,Fcr7:bcr});
  if(![a,bcr].every(positive))return {reason:'STEEL_TORSION_INPUT_REQUIRED'};
  branch=Math.max(a,bcr)>=Fcr?'0.60Fy':a>=bcr?'4.4-6':'4.4-7';
  Fcr=Math.min(Fcr,Math.max(a,bcr));
 }else{
  const limit=Math.sqrt(E/fy);
  if(slenderness>260)return {...base,reason:'STEEL_TORSION_WALL_RANGE'};
  if(slenderness>3.07*limit){
   branch='4.4-10';
   Fcr=.458*Math.PI**2*E/slenderness**2;
  }else if(slenderness>2.45*limit){
   branch='4.4-9';
   Fcr*=2.45*limit/slenderness;
  }
 }
 const Tn=Fcr*C/1e6,capacity=phi*Tn;
 return [Fcr,Tn,capacity].every(positive)?{...base,branch,Fcr,Tn,capacity}:
  {reason:'STEEL_TORSION_INPUT_REQUIRED'};
}

// Manufacturing and tube classification are separate from a numerical
// comparison. 'nominal' enables replay of an existing calculation sheet
// without asserting its manufacturing route. No inferred weld approval.
export function kdsSteelTorsion(input={}) {
 const {shape,b,h,t,length,fy,E,T,fabrication='unknown'}=input??{};
 const demand=Number.isFinite(T)?Math.abs(T):null;
 const base={id:'steel-torsion-strength',unit:'kN·m',demand};
 const missing=(reason,torsion=null)=>({...base,status:'NOT_CHECKED',reason,capacity:null,ratio:null,torsion});
 const pipe=shape==='PIPE';
 if(demand===null||![b,h,t,length,fy,E].every(positive))return missing('STEEL_TORSION_INPUT_REQUIRED');
 if(!['BOX','PIPE'].includes(shape)||pipe&&b!==h||2*t>=Math.min(b,h)||
    [input.tw,input.tf].some(value=>value!==undefined&&value!==t))return missing('STEEL_TORSION_GEOMETRY_REQUIRED');
 if(!['unknown','erw','saw','nominal','built-up'].includes(fabrication)||pipe&&fabrication==='built-up')
  return missing('STEEL_TORSION_FABRICATION_REQUIRED');
 const reduced=!pipe&&['unknown','erw'].includes(fabrication);
 const scope=fabrication==='built-up'?'built-up-reference':fabrication==='nominal'?'nominal-reference':
  fabrication==='unknown'?(pipe?'pipe-reference':'erw-assumption'):'tube';
 const values=tube(input,reduced ? .93*t : t);
 const nominal=reduced?tube(input,t):values;
 const {reason,capacity,...detail}=values;
 const torsion={method:'KDS 14 31 10:2024 4.4.3.1',shape,fabrication,scope,b,h,nominalThickness:t,
  length,fy,E,phi,nominalCapacity:nominal.capacity??null,...detail};
 if(reason)return missing(reason,torsion);
 const ratio=demand/capacity;
 if(!Number.isFinite(ratio))return missing('STEEL_TORSION_INPUT_REQUIRED',torsion);
 const exceeded=demand>capacity;
 // 4.4.3.2 uses a strict > 20 % threshold, including at the exact boundary.
 torsion.interactionRequired=demand>.20*capacity;
 return {...base,capacity,ratio,torsion,status:exceeded?'NG':scope==='tube'?'OK':'NOT_CHECKED',
  reason:exceeded?'STEEL_TORSION_STRENGTH_EXCEEDED':scope==='tube'?null:'STEEL_TORSION_FABRICATION_REQUIRED'};
}
