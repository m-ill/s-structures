import {createBrowserTools, browserDescriptorBytes, BROWSER_DESCRIPTOR_BUDGET} from './browserTools.js';
import { createWebMcpTools, WEBMCP_VERSION } from './tools.js';
import { workflowStatus } from './workflowStatus.js';

export function registerDefinitions(target,definitions,state) {
  const context=target.document?.modelContext,controller=new AbortController();let active=true;
  state.status='unsupported';state.registered=[];state.errors=[];
  state.availableToolCount=definitions.length;
  state.dispose=()=>{active=false;controller.abort();state.status='disposed';const report=definitions.dispose?.();state.errors.push(...(report?.errors||[]));};
  if(target.isSecureContext===false||typeof context?.registerTool!=='function')return state;
  const advertised=createBrowserTools(definitions,{onDiscovery:()=>{state.discoveryConfirmed=true;state.render?.();}});
  state.descriptorBytes=browserDescriptorBytes(advertised,target.location?.href||'https://m-ill.github.io/s-structures/');
  if(state.descriptorBytes>BROWSER_DESCRIPTOR_BUDGET){state.status='configuration-too-large';state.errors.push({code:'DESCRIPTOR_BUDGET',bytes:state.descriptorBytes});return state;}
  for(const definition of advertised) {
    try {
      const registration=context.registerTool({...definition,execute(args){if(!active)throw new Error('WebMCP page session is inactive.');return definition.execute(args);}},{signal:controller.signal});
      state.registered.push(definition.name);
      Promise.resolve(registration).catch(error=>{if(active){state.errors.push({tool:definition.name,message:String(error?.message||error)});state.status='registration-failed';state.render?.();}});
    }catch(error){state.errors.push({tool:definition.name,message:String(error?.message||error)});}
  }
  state.status=state.errors.length?'registration-failed':'registered';return state;
}

export function installWebMcp(target,bridge) {
  if(target.SStructuresWebMcp)return target.SStructuresWebMcp;
  const project=new URLSearchParams(target.location?.search||'').get('project')||'local-model';
  const nonce=target.crypto?.randomUUID?.()||`session-${Date.now()}-${Math.random()}`;
  const state={version:WEBMCP_VERSION,status:'unsupported',registered:[],errors:[],project,nonce,session:nonce,active:true,lastAction:null};
  target.SStructuresWebMcp=state;
  const doc=target.document,host=doc?.querySelector?.('[data-ss-ribbon-panel="elastic"]');
  const label=host?doc.createElement('p'):null;
  if(label){label.id='ssWebMcpStatus';label.setAttribute('role','status');label.style.cssText='font:12px system-ui;margin:4px;color:#284d73';host.appendChild(label);}
  state.render=()=>{
    if(!label)return;
    const inactive={
      'unsupported':'브라우저 연결 미지원','disposed':'연결 종료','top-level-required':'개별 탭에서 연결 가능',
      'registration-failed':'도구 등록 오류','configuration-too-large':'브라우저 도구 크기 초과',
    };
    const connection=inactive[state.status] || (state.lastAction?'도구 응답 확인':state.discoveryConfirmed?'에이전트 조회 확인':'등록 요청 완료 · 연결 미확인');
    const tools=state.registered.length?' · 등록 요청 '+state.registered.length+'개':'';
    label.textContent='WebMCP '+connection+tools+' · 앱 기능 '+(state.availableToolCount||state.definitions?.length||0)+'개'+
      (state.lastAction?' · '+state.lastAction:'')+' · 저장 해석 기준 '+workflowStatus(bridge,state.reviewId);
  };
  const definitions=createWebMcpTools({agent:target.SStructuresAgent,bridge,onActivity:action=>{state.lastAction=action.tool;if(action.changed)state.changed=true;if(action.designRunId){state.reviewId=action.designRunId;bridge.designReviewPanel?.adoptReview?.(action.designRunId);}state.render();},setView:view=>{
    target.SStructuresPhase13Workspace?.close?.();
    if(['design-input','design-review'].includes(view)){target.SStructuresNativeUI?.setMode?.('elastic');const panel=view==='design-input'?bridge.designInputPanel:bridge.designReviewPanel;if(!panel)return {ok:false,code:'VIEW_UNAVAILABLE'};panel.open();}
    else {if(!target.SStructuresNativeUI?.setMode)return {ok:false,code:'VIEW_UNAVAILABLE'};target.SStructuresNativeUI.setMode(view);}
    return {ok:true,view};
  }});
  state.definitions=definitions;
  state.call=(binding,name,args)=>{
    if(!state.active||binding.session!==state.session||binding.nonce!==state.nonce||binding.project!==state.project)throw Object.assign(new Error('SESSION_BINDING_INVALID'),{code:'SESSION_BINDING_INVALID'});
    const tool=definitions.find(x=>x.name===name);if(!tool)throw new Error('TOOL_NOT_FOUND');return tool.execute(structuredClone(args));
  };
  if(target.top&&target.top!==target){state.status='top-level-required';state.dispose=()=>{state.active=false;definitions.dispose();state.status='disposed';};}
  else {registerDefinitions(target,definitions,state);const dispose=state.dispose;state.dispose=()=>{state.active=false;dispose();state.render();};}
  state.render();target.addEventListener?.('pagehide',event=>{if(!event.persisted)state.dispose();});return state;
}
