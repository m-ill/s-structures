// The read-only desk and printable report load no solver on startup.
import {stableHash} from '../../core/stableHash.js';
import {reference37} from './rc37Reference.js';

export function read37(){
 const {data,digest}=reference37;
 if(data?.schema!=='rc37-review-v1'||data.status!=='REVIEW_REQUIRED'||
  data.designTransferAllowed!==false||data.fabricationApproved!==false||
  data.engineeringQualification!=='NOT_ESTABLISHED'||data.appliedToModel!==false||
  data.sourceRowsReclassified!==0||data.ctShearKN!==0||
  data.joints.source!==data.strength.source||data.joints.source!==data.scope.proposed.source||
  data.joints.schedule!==data.strength.schedule||data.joints.source!==data.external.source||
  data.external.reference!==data.scope.original.source||stableHash(data)!==digest)
  throw Error('RC37_REFERENCE');
 return data;
}
