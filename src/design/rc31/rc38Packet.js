import {stableHash} from '../../core/stableHash.js';
import {reference38} from './rc38Reference.js';

export function read38({data,digest}=reference38){
 if(!data||data.schema!=='rc38-review-v1'||data.status!=='REVIEW_REQUIRED'||
  data.designTransferAllowed!==false||data.fabricationApproved!==false||data.appliedToModel!==false||
  data.interpretation!=='UNCONFIRMED'||data.engineeringQualification!=='NOT_ESTABLISHED'||
  data.waiverApplied!==false||data.bracingVerified!==false||data.sourceRowsReclassified!==0||
  data.creditedInnerHoops!==0||data.geometry?.base?.groundVerified!==false||
  data.source!==data.geometry.source||data.source!==data.scope?.source||data.source!==data.strength?.source||
  data.source!==data.external?.sourceHash||stableHash(data)!==digest)throw Error('RC38_REFERENCE');
 return data;
}
