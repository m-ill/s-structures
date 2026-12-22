import {formatPracticalCounts} from '../report/practicalSummaryFormat.js';
import {installPracticalDesignControls} from './indexPracticalDesign.js';
export function installIndexDesignReview(target, bridge) {
  const doc=target.document,host=doc?.querySelector?.('[data-ss-ribbon-panel="elastic"]');
  if(!host||!doc.body) return null;
  const el=(tag,text)=>{const node=doc.createElement(tag);if(text) node.textContent=text;return node;};
  const button=(text,fn)=>{const node=el('button',text);node.type='button';node.addEventListener('click',fn);return node;};
  const clear=node=>{for(const child of Array.from(node.children)) node.removeChild(child);node.textContent='';};
  const panel=el('section');panel.id='ssDesignReview';panel.hidden=true;panel.setAttribute('role','dialog');panel.setAttribute('aria-label','탄성 설계 검토');
  panel.style.cssText='position:fixed;inset:6%;z-index:19010;background:white;color:#172338;border:1px solid #bdc9d6;border-radius:10px;box-shadow:0 12px 50px #0005;padding:24px;overflow:auto;font:14px system-ui';
  const style=el('style');style.textContent='#ssDesignReview button{padding:8px 12px;margin:5px;border:1px solid #b6c3d6;border-radius:6px;background:#edf3fa;color:#183d68}#ssDesignReview button:disabled{opacity:.45;cursor:not-allowed}#ssDesignReview textarea{width:95%;padding:10px}#ssDesignReview pre{white-space:pre-wrap;background:#f3f6fa;padding:12px;max-height:220px;overflow:auto}#ssDesignReview label{display:block;margin:8px}';panel.appendChild(style);
  panel.appendChild(el('h2','탄성 설계 검토'));
  style.textContent+=`
    #ssDesignReview .ss-review-cases,#ssDesignReview .ss-review-sources label{display:flex!important;min-width:0;margin:4px 0!important;overflow-wrap:anywhere}
    #ssDesignReview .ss-review-cases textarea{min-height:48px;resize:vertical}
    #ssDesignReview .ss-review-sources{max-height:min(29dvh,225px);overflow:auto}
    #ssDesignReview .ss-review-sources label{flex-direction:row;align-items:center;gap:9px;background:#eff5fa;padding:7px;border-radius:6px;cursor:pointer}
    #ssDesignReview .ss-review-sources input{flex:none;width:17px;height:17px}
    #ssDesignReview .ss-review-sources small{display:block;font-size:11px;color:#49637a;margin-top:3px}
    #ssDesignReview .ss-review-help{color:#49637a;font-size:13px;margin:5px 0}
    #ssDesignReview .ss-review-output{overflow-wrap:anywhere;min-width:0}
    #ssDesignReview .ss-review-summary{padding:9px 12px;border-left:3px solid #0a70ad;background:#eff6fc;overflow-wrap:anywhere}
    #ssDesignReview .ss-review-summary.is-error{color:#8e3d0d;background:#fff3eb;border-color:#ad4b10}
    #ssDesignReview .ss-review-summary:empty,#ssDesignReview .ss-review-output:empty,#ssDesignReview details[hidden]{display:none}
    #ssDesignReview .ss-review-primary:not(:disabled){background:#08669f;color:white;border-color:#08669f}
    #ssDesignReview .ss-review-trace summary{cursor:pointer;color:#00467f;font-weight:600;margin:8px 0}
  `;
  panel.appendChild(el('p','하중 조합을 지정한 정적·P–Δ 케이스를 실행한 뒤 조합마다 검토할 기록을 하나씩 고르세요. 이 단계는 예비 설계 검토입니다.'));
  const caseLabel=el('label','실행할 해석 케이스 ID (쉼표로 구분)');caseLabel.className='ss-review-cases';
  const caseInput=el('textarea');caseInput.setAttribute('aria-label','실행할 해석 케이스 ID');caseInput.rows=1;
  caseInput.placeholder='실행할 케이스 ID 입력';
  caseLabel.appendChild(caseInput);panel.appendChild(caseLabel);
  const caseHint=el('p');caseHint.className='ss-review-help';panel.appendChild(caseHint);
  const sourceList=el('div'),status=el('p'),detail=el('pre'),canonicalSummary=el('p'),output=el('div');status.setAttribute('role','status');
  sourceList.className='ss-review-sources';status.className='ss-review-summary';output.className='ss-review-output';
  const trace=el('details');trace.className='ss-review-trace';trace.hidden=true;
  trace.appendChild(el('summary','계산 기록과 진단 정보'));trace.appendChild(detail);
  const createCase=button('정적 케이스 만들기',()=>bridge.designInputPanel?.openStaticCase?.());
  if(bridge.designInputPanel?.openStaticCase)panel.appendChild(createCase);
  const requestedCases=()=>String(caseInput.value||'').split(/[,\s]+/).filter(Boolean);
  caseInput.addEventListener('input',()=>syncButtons());
  let sequence=0,reviewId=null,selection=[],busy=null,epoch=0,caseSignature=null;
  let analysisButton,reviewButton,reportButton,cancelButton,lookupButton,refreshButton;
  function syncButtons(){
    for(const b of [createCase,refreshButton])if(b)b.disabled=!!busy;
    if(analysisButton)analysisButton.disabled=!!busy||!requestedCases().length;
    if(reviewButton)reviewButton.disabled=!!busy||!selection.some(x=>x.input.checked);
    for(const b of [reportButton,lookupButton])if(b)b.disabled=!!busy||!reviewId;
    if(cancelButton)cancelButton.disabled=busy!=='review';
    for(const row of selection)row.input.disabled=!!busy;
    caseInput.disabled=!!busy;panel.setAttribute('aria-busy',String(!!busy));
  }
  function clearReview(){reviewId=null;clear(output);canonicalSummary.textContent='';syncButtons();}
  function clearMessage(){
    status.textContent='';status.classList?.remove('is-error');
    detail.textContent='';trace.open=false;trace.hidden=true;
  }
  async function runOperation(kind,run){
    if(busy)return;const token=++epoch;busy=kind;clearReview();clearMessage();
    status.textContent=kind==='review'?'설계 검토 계산 중…':'해석 실행 중…';
    try{const result=await run();if(token!==epoch)return;show(result);if(kind==='review'&&result.ok&&!result.stale)reviewId=result.designRunId;}
    catch(error){if(token===epoch)show({ok:false,code:error.code||error.message||'REVIEW_UI_OPERATION_FAILED'});}
    finally{
      if(token===epoch){
        busy=null;
        if(kind==='analysis'){refreshSources();practical?.refreshCurrentness();}
        syncButtons();
        status.scrollIntoView?.({block:'nearest'});
      }
    }
  }
  const requestId=()=>`review-ui-${Date.now()}-${++sequence}`;
  function show(value) {
    const summary=value.summary||value.result?.summary;
    const practical=summary?.practical;
    canonicalSummary.textContent=practical?`RC 실무 검토 집계 · ${formatPracticalCounts(practical)} · 요구 검토 충족 ${practical.complete?'예':'아니오'}`:'';
    status.classList?.toggle('is-error',!value.ok||!!value.stale);
    const success=busy==='analysis'?'해석 완료. 검토할 조합과 기록을 확인하세요.':busy==='review'?'예비 설계 검토 완료. 결과 조회와 보고서 생성을 사용할 수 있습니다.':'작업 완료';
    status.textContent=value.ok?(value.stale?'오래된 결과입니다. 다시 실행하세요.':success):`차단 · ${value.code||value.message||'입력과 계산 기록을 확인하세요.'}`;
    const data=summary||value.steps||value.details;
    detail.textContent=data?JSON.stringify(data,null,2):'';
    trace.hidden=!data;trace.open=!!data&&!value.ok;
    if(value.stale)clearReview();
  }
  function refreshSources({preserveReview=false}={}) {
    if(busy)return;
    const retained=preserveReview&&reviewId?bridge.getDesignReview(reviewId):null;
    const preserve=!!retained?.ok&&!retained.stale;
    const previous=selection.filter(row=>row.input.checked).map(row=>row.source);
    if(!preserve){
      if(reviewId||preserveReview)clearMessage();
      clearReview();
    }
    clear(sourceList);selection=[];
    const candidates=[], selectedCombinations=new Set();
    if(bridge.listDesignAnalysisSources)for(const row of bridge.listDesignAnalysisSources().slice().reverse())if(row.comboId&&!row.stale&&row.executionStatus==='completed')candidates.push({source:{analysisRunId:row.analysisRunId,comboId:row.comboId},caseId:row.caseId,method:row.method});
    for(const item of bridge.getCurrentModel().analysisCases||[]) {
      if(bridge.listDesignAnalysisSources)break;
      if(item.kind!=='static') continue;
      const published=bridge.getAnalysisCaseResult(item.id);
      if(!published?.runRecordId) continue;
      const row=(bridge.getWorkflowAnalysisMetadata||bridge.getWorkflowAnalysisResult)(published.runRecordId);
      const comboId=row.legacyRecord?.provenance?.combination?.id;
      if(!comboId) continue;
      if(!row.ok||row.stale||row.executionStatus!=='completed') continue;
      candidates.push({source:{analysisRunId:row.analysisRunId,comboId},caseId:item.id,method:item.settings?.pDeltaMethod||'off'});
    }
    for(const {source,caseId,method} of candidates) {
      const label=el('label'),input=el('input');input.type='checkbox';
      const sameRun=previous.some(item=>item.analysisRunId===source.analysisRunId&&item.comboId===source.comboId);
      input.checked=!selectedCombinations.has(source.comboId)&&(preserve&&previous.length?sameRun:true);
      if(input.checked)selectedCombinations.add(source.comboId);
      const mode={off:'1차',direct:'직접 P–Δ',legacy:'기존 P–Δ'}[method]||method;
      const title=el('span',`${source.comboId} · ${caseId} (${mode})`);
      title.appendChild(el('small',`실행 ID ${source.analysisRunId}`));
      label.appendChild(input);label.appendChild(title);sourceList.appendChild(label);
      selection.push({input,source});
      input.addEventListener('change',()=>{
        if(input.checked)for(const row of selection)if(row.input!==input&&row.source.comboId===source.comboId)row.input.checked=false;
        clearMessage();clearReview();practical?.refreshCurrentness();
      });
    }
    if(!selection.length) sourceList.appendChild(el('p','현재 입력으로 해석을 완료한 정적 조합이 없습니다. 하중 조합을 지정한 케이스를 먼저 실행하세요.'));
    if(preserve&&previous.length&&selection.filter(row=>row.input.checked).length!==previous.length){clearReview();clearMessage();}
    syncButtons();
  }
  analysisButton=button('선택 케이스 실행',()=>runOperation('analysis',async()=>{
    const caseIds=requestedCases();
    const plan=bridge.planElasticWorkflow({caseIds,computeTarget:'cpu'});
    if(!plan.ok)return plan;
    const popup=target.SStructuresElasticResultPopup;
    const alreadyOpen=popup?.getState?.().open;
    try{return await bridge.runElasticWorkflow({plan,requestId:requestId()});}
    finally{
      const after=popup?.getState?.();
      if(!panel.hidden&&!alreadyOpen&&after?.open&&caseIds.includes(after.selectedCaseId))popup.close?.();
    }
  }));panel.appendChild(analysisButton);
  analysisButton.className='ss-review-primary';
  refreshButton=button('완료 기록 새로고침',()=>{clearMessage();refreshSources();practical?.refreshCurrentness();});panel.appendChild(refreshButton);panel.appendChild(sourceList);
  reviewButton=button('설계 검토 실행',()=>runOperation('review',async()=>{
    const plan=bridge.planDesignReview({sources:selection.filter(x=>x.input.checked).map(x=>x.source)});
    if(!plan.ok)return plan;
    return bridge.startDesignReviewAsync({plan,requestId:requestId()});
  }));reviewButton.className='ss-review-primary';panel.appendChild(reviewButton);
  cancelButton=button('설계 검토 취소',()=>{if(busy!=='review')return;epoch++;busy=null;clearReview();show(bridge.cancelDesignReview());});panel.appendChild(cancelButton);
  lookupButton=button('검토 결과 조회',()=>{if(!busy&&reviewId)show(bridge.getDesignReview(reviewId));});panel.appendChild(lookupButton);
  reportButton=button('보고서 생성',()=>{
    if(busy||!reviewId)return;const artifactReviewId=reviewId;
    clear(output);
    const report=bridge.createDesignReviewReport(artifactReviewId);show(report);
    if(!report.ok){status.scrollIntoView?.({block:'nearest'});return;}
    const capability=bridge.getDesignReviewExportCapability(reviewId);
    const blocked = capability.pdf?.code === 'PDF_PAGE_LIMIT'
      ? '최소 ' + capability.pdf.minimumPages + '쪽으로 자동 저장 한도 ' + capability.pdf.maxPages + '쪽을 넘습니다. HTML을 저장해 브라우저에서 인쇄하세요.'
      : '사용 불가. HTML을 저장해 브라우저에서 인쇄하세요.';
    output.appendChild(el('p', '보고서 해시 ' + report.reportSnapshotHash + ' · PDF 자동 저장 ' +
      (capability.automaticPdf ? '사용 가능' : blocked)));
    for(const [name,type,content] of [['HTML','text/html',report.reports['ko-KR'].html],['JSON','application/json',report.json],['CSV','text/csv',report.csv]]) {
      output.appendChild(button(`${name} 저장`,()=>{
        if(busy||reviewId!==artifactReviewId){show({ok:false,code:'STALE_REPORT_SELECTION'});return;}
        const current=bridge.getDesignReviewMetadata?.(artifactReviewId) ?? bridge.getDesignReviewReport(artifactReviewId);if(!current.ok||current.stale){show({ok:false,code:'STALE_INPUT'});return;}
        const url=target.URL.createObjectURL(new target.Blob([content],{type:`${type};charset=utf-8`}));
        const a=el('a');a.href=url;a.download=`${artifactReviewId}.${name.toLowerCase()}`;doc.body.appendChild(a);a.click();doc.body.removeChild(a);target.setTimeout(()=>target.URL.revokeObjectURL(url),1000);
      }));
    }
    const pdfButton = button('예비 검토 PDF 자동 저장', async () => {
      if (busy || reviewId !== artifactReviewId || !capability.automaticPdf) return;
      show(await bridge.exportDesignReviewPdf(artifactReviewId));
    });
    pdfButton.disabled = !capability.automaticPdf;
    if (pdfButton.disabled) pdfButton.title = capability.pdf?.code ? blocked + ' (' + capability.pdf.code + ')' : blocked;
    output.appendChild(pdfButton);
    output.scrollIntoView?.({block:'nearest'});
  });panel.appendChild(reportButton);syncButtons();
  panel.appendChild(status);panel.appendChild(canonicalSummary);panel.appendChild(output);panel.appendChild(trace);
  const practical=installPracticalDesignControls({target,bridge,panel,getSources:()=>selection.filter(x=>x.input.checked).map(x=>x.source),refreshSources});
  panel.appendChild(button('닫기',()=>{panel.hidden=true;}));doc.body.appendChild(panel);
  const api={
    adoptReview(id){
      if(busy)return;
      const result=bridge.getDesignReview(id);
      if(result.ok&&!result.stale){reviewId=id;clear(output);show(result);syncButtons();}
    },
    open({caseIds}={}){
      if(doc.getElementById?.('ssPhase13Workspace')?.hidden===false)target.SStructuresPhase13Workspace?.close?.();
      bridge.elasticSetupWorkflow?.close?.();bridge.designInputPanel?.close?.();
      if(!busy){
        const cases=bridge.getCurrentModel().analysisCases||[];
        const eligible=cases.filter(row=>row.kind==='static'&&row.settings?.comboId);
        const signature=JSON.stringify(cases.map(row=>[row.id,row.kind,row.settings?.comboId,row.settings?.pDeltaMethod]));
        if(Array.isArray(caseIds)||signature!==caseSignature){
          caseInput.value=(Array.isArray(caseIds)?caseIds:eligible.map(row=>row.id)).join(', ');
        }
        caseSignature=signature;
        caseHint.textContent=eligible.length?`하중 조합 지정 케이스 ${eligible.length}개 · ${eligible.map(row=>row.id+' / '+row.settings.comboId).join(', ')}`:'하중 조합을 지정한 정적 케이스가 없습니다. 정적 케이스 만들기에서 조합을 확인하세요.';
        refreshSources({preserveReview:true});
        practical?.refreshCurrentness();
      }
      panel.hidden=false;
      if(panel.__uxShell?.body)panel.__uxShell.body.scrollTop=0;
    },
    close(){panel.hidden=true;},
    refreshSources,
  };
  host.appendChild(button('탄성 설계 검토',api.open));return api;
}
