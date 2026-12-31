import {rebarCatalogProduct} from '../../materials/rebarProductCatalog.js';

export const rebar=diameter=>rebarCatalogProduct({diameter});
export const positive=(...xs)=>xs.every(x=>Number.isFinite(x)&&x>0);
export const natural=(...xs)=>xs.every(x=>Number.isFinite(x)&&x>=0);
export const count=x=>Number.isInteger(x)&&x>0&&x<=200;
export function requireInput(valid,why){
 if(!valid)throw Object.assign(new Error(why),{input:true});
}

// "printed" is read here only, never to fill in a missing input or a resistance.
export function auditFor(item,actual){
 const {id,mark,page,kind,method,sourceMark,schedulePage,instance,duplicateOf}=item;
 const holds=[],checks=[],comparisons=[],forces={},capacity={};
 const model=Object.keys(actual).some(k=>actual[k]!==undefined);
 const result={id,mark,page,kind,method,status:'NOT_CHECKED',loads:{},forces,capacity,checks,comparisons,holds,
  source:{page,sourceMark,schedulePage,instance,duplicateOf,scope:model?'actual':'worksheet'},designTransferAllowed:false};
 const hold=message=>{if(message&&!holds.includes(message))holds.push(message);};
 const compare=(key,label,computed,unit)=>{
  const row=item.printed?.[key];
  if(!Array.isArray(row))return;
  const [printed,digits,p,basis]=row;
  if(!Number.isFinite(printed)||!Number.isInteger(digits)||digits<0||digits>10||
     Number(printed.toFixed(digits))!==printed){hold('원표 숫자·표시 자릿수 확인');return;}
  const valid=Number.isFinite(computed),delta=valid?computed-printed:null;
  const match=valid&&Math.abs(delta)<=.5*10**-digits+1e-9;
  comparisons.push({id:key,label,computed:valid?computed:null,printed,unit,delta,match,page:p,digits,basis:basis||result.source.scope});
 };
 const check=(key,label,demand,cap,unit,scope,override)=>{
  const valid=natural(demand,cap)&&cap>0&&Number.isFinite(demand/cap);
  const ratio=valid?demand/cap:null;
  const status=valid?(override||(ratio>1?'NG':'OK')):'NOT_CHECKED';
  checks.push({id:key,label,demand:Number.isFinite(demand)?demand:null,capacity:Number.isFinite(cap)?cap:null,unit,ratio,status,scope});
 };
 if(Array.isArray(item.notes))item.notes.filter(x=>typeof x==='string').forEach(hold);
 return {item,actual,model,hold,compare,check,result,forces,capacity};
}
