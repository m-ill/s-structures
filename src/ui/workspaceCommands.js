// A small, local command palette. Entries only navigate to an existing
// control or a review window. Typing a query cannot edit or run a model.
const entries = [
  ['탄성해석 계산서','정적 · 1차 / Direct','반력 변위 부재력 판 쉘 PDF 정적 MPC 2차 pdelta p-delta', 'static'],
  ['고유진동 · 모달','탄성해석 계산서','고유치 주기 진동수 모드 질량참여율 modal','modal'],
  ['선형 좌굴','탄성해석 계산서','좌굴계수 임계하중 선행하중 buckling','buckling'],
  ['골조 해석 설정','고급해석','전단변형 기하강성 전단면적 일관식 Timoshenko Euler Bernoulli','frameOptions'],
  ['입력 하중값 표시','도면','표시 필터 하중 케이스 숫자 숨김 겹침','loadDisplay'],
  ['입력 하중 목록','도면','도면 수치표 겹침 생략 하중 ID 검색','loadList'],
  ['응답스펙트럼','탄성해석 계산서','RSA CQC SRSS 동적해석 모드 방향 질량원 지진','responseSpectrum'],
  ['선형 시간이력','탄성해석 계산서','THA 가속도 지반운동 직접적분 모드중첩 감쇠','linearTha'],
  ['해석 케이스','해석 관리','조건 기록 case 조합 동적 좌굴 모드','cases'],
  ['단면·배근 최적화','일반구조설계','철근 피복 단비 계산서 강재 단면 자중 재해석','projectDesign'],
  ['설계 입력 변경','일반구조설계','재료 단면 배근 접합부 기초 하중 기준','inputs'],
  ['탄성 설계 검토','일반구조설계','보완안 사용성 이음 검토 결과 도면 출력','review'],
  ['실무 워크벤치','프로젝트','작업 이력 상세','workbench'],
  ['모델링','작업 탭','부재 기둥 구조 도구 절점 철골','modeling'],
  ['재료·단면','모델링','부재 속성 단면 선택 라이브러리','material'],
  ['작업면','모델링','xy yz xz 오프셋 그리드','plane'],
  ['일반구조설계','작업 탭','해석 절차 하중 하중조합 질량 모델검증','elastic'],
  ['비선형해석','작업 탭','pushover 푸시오버 성능 비선형 시간이력','nonlinear'],
  ['태블릿메모','작업 탭','스케치 펜 지우개 그리기 이미지','memo'],
  ['프로젝트 메뉴','파일과 설정','저장 열기 내보내기 JSON 가져오기 환경 도움말','menu'],
];

export function installCommandSearch(target,bridge,{closeMenus}) {
  const doc=target.document;
  const make=(tag,text)=>{const n=doc.createElement(tag);if(text)n.textContent=text;return n;};
  const trigger=make('button');
  trigger.type='button'; trigger.id='ssCommandSearch'; trigger.title='도구 찾기 (Ctrl+K)';
  trigger.setAttribute('aria-label','도구 찾기');trigger.setAttribute('aria-keyshortcuts','Control+k Meta+k');
  trigger.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg><span>도구 찾기</span><kbd>Ctrl K</kbd>';
  const bar=doc.getElementById('topbar');
  bar.insertBefore(trigger,doc.getElementById('ssPhase13WorkspaceOpen')||doc.getElementById('accountBtn'));
  const dialog=make('dialog');dialog.id='ssCommandDialog';dialog.setAttribute('aria-label','도구 찾기');
  const input=make('input'); input.type='search'; input.autocomplete='off';input.placeholder='반력, 하중조합, 시간이력 등으로 검색';
  input.setAttribute('aria-label','도구 검색');input.setAttribute('aria-controls','ssToolMatches');
  input.setAttribute('role','combobox');input.setAttribute('aria-expanded','true');input.setAttribute('aria-autocomplete','list');
  const list=make('div');list.id='ssToolMatches';list.setAttribute('role','listbox');list.setAttribute('aria-label','도구 목록');
  const close=make('button','닫기');close.type='button';close.addEventListener('click',()=>dialog.close());
  const head=make('div');head.append(input,close);
  const message=make('p');message.setAttribute('role','status');
  dialog.append(head,list,message);doc.body.append(dialog);
  let choice=0, matches=[];
  function activate(key) {
    const mode=id=>target.SStructuresNativeUI?.setMode(id);
    dialog.close();
    switch(key){
      case 'linearTha': case 'responseSpectrum': case 'static': case 'modal': case 'buckling':
        mode('elastic');bridge.elasticDesk?.open({kind:key});break;
      case 'frameOptions':
        mode('elastic');
        target.SStructuresElasticSetupWorkflow?.open(5);
        doc.getElementById('ssEwFrameGeometry')?.focus();
        break;
      case 'loadList': doc.getElementById('ssOpenInputLoadList')?.click();break;
      case 'loadDisplay': {
        mode('elastic');
        const field=doc.getElementById('ssInputLoadCase');
        if (field && !field.disabled) field.focus();
        else target.SStructuresElasticSetupWorkflow?.open(1);
        break;
      }
      case 'cases': target.SStructuresAnalysisCenter?.open();break;
      case 'projectDesign': mode('elastic');bridge.elasticDesk?.design?.open();break;
      case 'inputs': mode('elastic');bridge.designInputPanel?.open();break;
      case 'review': mode('elastic');bridge.designReviewPanel?.open();break;
      case 'workbench': doc.getElementById('ssPhase13WorkspaceOpen')?.click();break;
      case 'material': case 'plane': mode('modeling');doc.querySelectorAll('.ss-palette-link')[key==='plane'?0:1]?.click();break;
      case 'menu': doc.getElementById('menuBtn')?.click();break;
      default: mode(key);
    }
  }
  function select(index){
    choice=index;
    const nodes=[...list.children];
    for (const [i,node] of nodes.entries())node.setAttribute('aria-selected',String(i===choice));
    if (nodes[index]) {
      input.setAttribute('aria-activedescendant',nodes[index].id);
      nodes[index].scrollIntoView({block:'nearest'});
    } else input.removeAttribute('aria-activedescendant');
  }
  function render(){
    const tokens=input.value.toLowerCase().trim().split(/\s+/);
    matches=entries.filter(row=>tokens.every(k=>row.join(' ').toLowerCase().includes(k)));
    list.replaceChildren();
    for (const [i,[name,group,,key]] of matches.entries()) {
      const hit=make('button');hit.type='button';hit.id='ssTool-'+key;
      hit.setAttribute('role','option');hit.tabIndex=-1;
      hit.append(make('span',name),make('small',group));
      hit.addEventListener('click',event=>{event.stopPropagation();activate(key);});list.append(hit);
    }
    message.textContent=matches.length?'↑ ↓ 선택     Enter 열기     Esc 닫기':'검색 결과가 없습니다. 다른 단어를 입력해 주세요.';
    select(0);
  }
  function open(){
    if(dialog.open)return;
    closeMenus();input.value='';dialog.showModal();input.focus();render();
  }
  trigger.addEventListener('click',open);
  input.addEventListener('input',render);
  input.addEventListener('keydown',e=>{
    if (e.isComposing || !matches.length) return;
    if(e.key==='Enter'){e.preventDefault(); activate(matches[choice][3]);}
    if(['ArrowDown','ArrowUp'].includes(e.key)){
      e.preventDefault();select((choice+matches.length+(e.key==='ArrowDown'?1:-1))%matches.length);
    }
  });
  dialog.addEventListener('keydown',event=>event.stopPropagation());
  doc.addEventListener('keydown',e=>{
    if ((e.ctrlKey || e.metaKey) && e.key?.toLowerCase()==='k' && !e.isComposing && !e.altKey &&
        !e.defaultPrevented && !doc.querySelector('dialog[open]')){
      e.preventDefault();e.stopPropagation();open();
    }
  },true);
  return {open};
}
