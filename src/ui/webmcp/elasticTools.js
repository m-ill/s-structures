import { id, hash, object, array, choice } from './schemas.js';
import { ELASTIC_QUERY_CHANNELS } from '../../core/elasticResultPacket.js';

const index = {type:'integer',minimum:0,maximum:1e8};
const number = {type:'number',minimum:-1e12,maximum:1e12};
const positive = {...number,exclusiveMinimum:0};
const nonnegative = {...number,minimum:0};
const ratio = {type:'number',minimum:0,maximum:1};
const axis = choice('x','y','z');
const paging = {offset:index,limit:{type:'integer',minimum:1,maximum:25}};
const ids = array(id,1200,0);
const spectrum = object({
  directions:array(axis,3), method:choice('CQC','SRSS'), dampingRatio:ratio, scale:positive,
  applyBaseShearScaling:{type:'boolean'}, minimumBaseShear:object({x:nonnegative,y:nonnegative,z:nonnegative}),
  points:array(object({period:nonnegative,sa:nonnegative},['period','sa']),2048),
},['method','directions','dampingRatio','scale','points']);
export const dynamicInput = object({
  kind:choice('responseSpectrum','linearTha'), stationRatio:ratio, memberIds:ids, supportIds:ids, nodeIds:ids, linkIds:ids,
  massSourceId:id, modalModeCount:{type:'integer',minimum:1,maximum:48}, spectrum,
  direction:axis, integration:choice('direct','modal'), dampingType:choice('modal','rayleigh'), dampingRatio:ratio, energyTol:nonnegative,
  dt:positive, targetDt:positive, step:index, accelerations:array(number,20000,2),
  accelerationUnit:choice('m/s2','m/s²','g'), accelerationScale:positive, recordId:id, ...paging,
});
export function createElasticTools({tool,agent,signal}) {
  return [
    tool('get_elastic_context','List current elastic result handles by case, single combination and method, plus mass sources. No solve, no download. Start here.',
      object(paging),true,args=>agent.getElasticContext(args)),
    tool('read_elastic_result','Read one page of signed elastic results by sourceId. For stations supply memberId. For modal and buckling results read modes or shapes with 1-based mode. Peaks are independent. No design approval.',
      object({sourceId:hash,channel:choice(...ELASTIC_QUERY_CHANNELS),memberId:id,mode:{type:'integer',minimum:1,maximum:10000},...paging},['sourceId','channel']),
      true,args=>agent.getElasticResult(args)),
    tool('get_elastic_report_page','Read one DANB calculation sheet as an HTML fragment, 1-based. Use memberId for stations or a 1-based mode for eigenvectors. No print or file write.',
      object({sourceId:hash,memberId:id,mode:{type:'integer',minimum:1,maximum:10000},page:{type:'integer',minimum:1,maximum:10000}},['sourceId']),
      true,args=>agent.getElasticReportPage(args)),
    tool('compute_elastic_response','Run bounded RSA or linear history recovery using the current context IDs. Set caseId or input.kind and explicit settings. Independent peaks are not simultaneous forces.',
      object({sessionId:id,modelId:id,modelInputHash:hash,caseId:id,input:dynamicInput},['sessionId','modelId','modelInputHash']),
      false,async args=>{
        const result = await agent.computeElasticResponse({...args,input:{...args.input,limit:args.input?.limit??12}},signal);
        if (!result?.ok) return result;
        // Directional mode lists are repeated for every row page. Keep periods
        // and participation, return channel-specific modal values only.
        const {summary,...rest} = result;
        const cases = summary.cases.map(({modes,...item})=>item);
        const reduced = {...summary,cases};
        // The input curve can be much longer than the requested result page.
        // Its complete copy stays in the local calculation document.
        if (summary.spectrum) {
          const {points,...spectrum} = summary.spectrum;
          reduced.spectrum = spectrum;
        }
        return {...rest,summary:reduced};
      }),
  ];
}
