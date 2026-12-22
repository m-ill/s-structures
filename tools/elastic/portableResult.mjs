import { dynamicElasticReport,elasticCaseReport,standaloneReport,elasticReportPage } from '../../src/elastic.js';
import { elasticFailure } from '../../src/core/elasticResultPacket.js';

export {elasticFailure};

export async function makeResult(access,binding,query,dynamic,full) {
  const context=access.context();
  if (!context.ok) return context;
  if (dynamic) {
    if (!full) {
      const result=await access.dynamic({...binding,...query,input:{limit:12,...query.input}});
      if (!result.ok) return result;
      const {summary,...rest}=result;
      const reduced = {...summary,cases:summary.cases.map(({modes,...c})=>c)};
      if (summary.spectrum) {
        const {points,...spectrum}=summary.spectrum;
        reduced.spectrum=spectrum;
      }
      return {...rest,summary:reduced};
    }
    if (query.input?.offset || query.input?.limit!=null) return elasticFailure('REPORT_WINDOW_NOT_ALLOWED');
    const result=await access.dynamicDocument({...binding,...query});
    if (!result.ok) return result;
    if (result.page.nextOffset!=null) return elasticFailure('REPORT_SCOPE_TOO_LARGE');
    return reportFile(dynamicElasticReport(result,context.project));
  } else {
    const source=context.sources.find(c=>c.method===query.method && c.comboId===query.comboId);
    if(!source?.available)return elasticFailure(source?.code || 'ANALYSIS_NOT_COMPLETED');
    const filter={...query,sourceId:source.sourceId};
    if(query.channel!=='report') return access.read(filter);
    return caseReport(access.document(filter),query,full);
  }
}

export function caseReport(doc,query,full) {
  if(!doc.ok)return doc;
  if(!full)return elasticReportPage(doc,query);
  if(query.page!=null)return elasticFailure('REPORT_WINDOW_NOT_ALLOWED');
  return reportFile(elasticCaseReport(doc));
}

async function reportFile(report) {
  return {ok:true,sourceId:report.sourceId,documentHash:report.documentHash,pageCount:report.pages.length,template:report.template,
    designTransferAllowed:false,html:await standaloneReport(report)};
}
