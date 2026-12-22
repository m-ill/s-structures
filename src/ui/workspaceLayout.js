import { layoutStyles,commandStyles } from './workspaceLayoutStyles.js';
import { installCommandSearch } from './workspaceCommands.js';

// Keep the existing control nodes and event handlers. The legacy canvas and
// automation adapters retain references to these nodes across mode changes.
export function installWorkspaceLayout(target,bridge) {
  const doc=target.document;
  const id=k=>doc.getElementById(k), el=(tag,cls,text)=>{
    const node=doc.createElement(tag);
    if (cls) node.className=cls;
    if (text) node.textContent=text;
    return node;
  };
  const bar=id('topbar'), ribbon=id('subbar'), tabs=id('ssModeTabs');
  if (!bar || !ribbon || !tabs || doc.body.classList.contains('ss-workspace')) return;
  const style=el('style',null,layoutStyles+commandStyles);
  style.id='ssWorkspaceLayout';
  doc.head.append(style);
  doc.body.classList.add('ss-workspace');
  const menu=id('menuDrop'), menuBtn=id('menuBtn');
  function wrap(keys,cls,label) {
    const nodes=keys.map(id).filter(Boolean);
    if (!nodes.length) return;
    const wrap=el('div',cls);
    wrap.setAttribute('role','group'); wrap.setAttribute('aria-label',label);
    nodes[0].before(wrap);
    wrap.append(...nodes);
    return wrap;
  }
  wrap(['prevPage','pageInfo','nextPage','newPage'],'ss-pages','페이지');
  wrap(['undoBtn','redoBtn'],'ss-history','편집');
  wrap(['zoomOut','zoomLbl','zoomIn'],'ss-zoom','배율');
  wrap(['ssAnalysisCenterToggle','ssRatioToggle'],'ss-canvas-actions','결과 보기');
  for (const [key,label] of Object.entries({menuBtn:'프로젝트 메뉴',zoomIn:'확대',zoomOut:'축소',
      zoomLbl:'기본 보기',wpOffIn:'작업면 오프셋',matSel:'재료 선택',secSel:'단면 선택',comboSel:'하중조합 선택',
      plSlider:'재생 위치',undoBtn:'실행 취소',redoBtn:'다시 실행'})) {
    id(key)?.setAttribute('aria-label',label);
  }
  const common=bar.querySelector('.ss-topbar-common .ss-ribbon-items');
  if (common) {
    common.setAttribute('aria-label','모델 보기'); common.setAttribute('role','group');
    for(const node of [...common.childNodes]) {
      if (node.nodeType===3 && ['보기:','결과:'].includes(node.textContent.trim())) node.remove();
      if (node.tagName==='SPAN' && !node.id && node.textContent.includes('©')) {
        node.classList.add('ss-credit'); menu?.append(node);
      }
    }
  }
  tabs.addEventListener('keydown',event=>{
    const steps=['ArrowLeft','ArrowRight','Home','End'];
    if (!steps.includes(event.key)) return;
    const buttons=[...tabs.querySelectorAll('[role=tab]')], i=buttons.indexOf(event.target);
    if (i<0) return;
    const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:
      (i+buttons.length+(event.key==='ArrowRight'?1:-1))%buttons.length;
    event.preventDefault(); event.stopPropagation();
    buttons[next].click(); buttons[next].focus({preventScroll:true});
  });
  for(const tab of tabs.querySelectorAll('[role=tab]')){
    const key=tab.getAttribute('data-ss-mode'), panel=doc.querySelector('[data-ss-ribbon-panel="'+key+'"]');
    if (!panel) continue;
    tab.id ||= 'ssTab-'+key; panel.id ||= 'ssPanel-'+key;
    tab.setAttribute('aria-controls',panel.id); panel.setAttribute('role','tabpanel'); panel.setAttribute('aria-labelledby',tab.id);
  }

  const palette=id('palette'), opener=doc.querySelector('[data-ss-palette-toggle]');
  const modelTools=doc.querySelector('[data-ss-ribbon-panel="modeling"]');
  const small=target.matchMedia('(max-width:740px)');
  const details=[], observers=[];
  // This legacy chip summarizes a quick member check. It cannot certify
  // connections, foundations or unreviewed combinations.
  const chip=id('statusChip');
  if (chip && target.MutationObserver) {
    const labelCheck=()=>{
      if (!/전체\s*OK/.test(chip.textContent)) return;
      const walker=doc.createTreeWalker(chip,target.NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node=walker.currentNode;
        if (/전체\s*OK/.test(node.data)) node.data=node.data.replace(/전체\s*OK/g,'· 간이 검토');
      }
      if (/전체\s*OK/.test(chip.textContent)) chip.textContent=chip.textContent.replace(/전체\s*OK/g,'· 간이 검토');
      chip.setAttribute('title','부재 간이 검토 결과입니다. 상세 설계의 미검토 항목을 별도로 확인하세요.');
    };
    labelCheck();
    const observer=new target.MutationObserver(labelCheck);
    observer.observe(chip,{childList:true,characterData:true,subtree:true});
    observers.push(observer);
  }
  const isOpen=()=>palette?.classList.contains('show') && !palette.classList.contains('collapsed');
  const collapse=()=>{if(isOpen())id('palCollapse')?.click();};
  const syncTools=()=>{
    const open=!!isOpen();
    opener?.setAttribute('aria-expanded',String(open));
    opener?.setAttribute('aria-pressed',String(open));
    opener?.classList.toggle('active',open);
    if(opener)opener.title=open?'도구 패널 닫기':'도구 패널 열기';
  };
  function observe(node,fn,attrs){
    const observer=new target.MutationObserver(fn);
    observer.observe(node,{attributes:true,attributeFilter:attrs}); observers.push(observer);
  }
  if (palette && opener && modelTools) {
    opener.setAttribute('aria-controls','palette');
    const jump=(text,getNode)=>{
      const node=el('button','ss-palette-link',text);
      node.type='button';
      node.addEventListener('click',()=>{
        if (!isOpen()) opener.click();
        const focus=getNode();
        if (!focus) return;
        focus.scrollIntoView({block:'center',inline:'nearest'}); focus.focus({preventScroll:true});
      });
      modelTools.append(node);
    };
    jump('작업면',()=>palette.querySelector('[data-wp="auto"]'));
    jump('재료·단면',()=>id('matSel'));
    observe(palette,syncTools,['class']);
    palette.addEventListener('click',event=>{
      if (small.matches && event.target.closest('[data-tool]')) collapse();
    });
    small.addEventListener('change',()=>{if(small.matches)collapse();});
    if(small.matches) collapse();
    syncTools();
  }

  const elastic=doc.querySelector('[data-ss-ribbon-panel="elastic"]');
  const more=elastic?.querySelector('.ss-ux-ribbon-more');
  const detailsBody=more?.querySelector('.ss-ux-more-body');
  if (elastic && more && detailsBody) {
    // Shortcuts have the same ownership as the two design panels. At compact
    // widths group the long setup strip without cloning its buttons.
    const tip=elastic.querySelector('.ss-work-hint');
    if (tip) detailsBody.prepend(tip);
    more.classList.add('ss-results-more');
    more.querySelector('summary').textContent='결과·보고';
    const shortcuts=elastic.querySelector('.ss-ux-shortcuts');
    const design=el('details','ss-ux-ribbon-more ss-design-more');
    const content=el('div','ss-ux-more-body');
    design.append(el('summary',null,'설계 도구'),content);
    const placement=el('span','ss-layout-origin');
    const directButtons=[...elastic.children].filter(n=>n.tagName==='BUTTON' && !n.hasAttribute('data-ss-action-proxy'));
    const block=[...directButtons,shortcuts].filter(Boolean);
    if (block.length) {
      block[0].before(placement);
      placement.after(design); content.append(...block);
    }
    const compact=target.matchMedia('(max-width:1080px)');
    const guided=elastic.querySelector('[data-ss-ribbon-group="elastic-guided-workflow"]');
    if (guided) {
      const launcher=el('details','ss-ux-ribbon-more ss-setup-more');
      const drawer=el('div','ss-ux-more-body');
      launcher.append(el('summary',null,'해석 절차'),drawer); guided.before(launcher);
      const sync=()=>{
        launcher.open=false; launcher.hidden=!compact.matches;
        if(compact.matches)drawer.append(guided);else launcher.after(guided);
      };
      compact.addEventListener('change',sync);
      sync();
    }
    details.push(...elastic.querySelectorAll(':scope > .ss-ux-ribbon-more'));
  }
  const closeExcept=current=>{for(const d of details)if(d!==current && d.open)d.open=false;};
  const align=()=>{
    for(const d of details.filter(d=>d.open)){
      const summary=d.querySelector('summary'), box=d.querySelector('.ss-ux-more-body');
      const r=summary.getBoundingClientRect(), w=target.innerWidth, h=target.innerHeight;
      const width=Math.min(w-16,d===more ? 920:640);
      const left=Math.max(8,Math.min(r.left,w-width-8));
      const below=h-r.bottom-14, above=r.top-14, flip=below<175 && above>below;
      Object.assign(box.style,{width:width+'px',left:left+'px',maxHeight:Math.max(80,flip?above:below)+'px',
        top:flip?'auto':(r.bottom+6)+'px',bottom:flip?(h-r.top+6)+'px':'auto'});
    }
  };
  for(const d of details) {
    d.addEventListener('toggle',()=>{
      if(!d.open)return;
      closeExcept(d); menu?.classList.remove('show'); align();
    });
    d.addEventListener('click',e=>{
      if (e.target.closest('button') && !e.target.closest('[data-res],[data-ss-result-layer],#ssElasticRawLoadToggle')) d.open=false;
    });
  }
  const search=installCommandSearch(target,bridge,{closeMenus:()=>{closeExcept();menu?.classList.remove('show');}});
  target.addEventListener('resize',align);
  ribbon.addEventListener('scroll',align);
  target.addEventListener('sstructures:native-mode-change',()=>{
    closeExcept();ribbon.scrollTop=0;
    if(small.matches)collapse();
  });
  doc.addEventListener('pointerdown',event=>{
    closeExcept(event.target.closest('.ss-ux-ribbon-more'));
    if (small.matches && isOpen() && !palette.contains(event.target) && !modelTools?.contains(event.target)) collapse();
  },true);
  doc.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||event.defaultPrevented||doc.querySelector('dialog[open]'))return;
    const current=details.find(d=>d.open);
    if(current){
      event.preventDefault();event.stopPropagation();current.open=false;current.querySelector('summary').focus();
    }else if(!menu?.classList.contains('show') && !doc.querySelector('.ss-work-window:not([hidden]),.modal-bg.show')) {
      const panel=[target.SStructuresAnalysisCenter,target.SStructuresElasticSetupWorkflow,target.SStructuresElasticResultPopup].find(p=>p?.state?.open);
      if (panel && !event.target?.matches?.('select')) {
        event.preventDefault();event.stopPropagation();
        panel.close();
        if (panel===target.SStructuresAnalysisCenter) id('ssAnalysisCenterToggle')?.focus?.();
      }else if(!panel && small.matches && isOpen()){
        event.preventDefault();event.stopPropagation();collapse();opener?.focus();
      }
    }
  },true);
  if(menu && menuBtn){
    menuBtn.setAttribute('aria-controls','menuDrop');menuBtn.setAttribute('aria-expanded','false');
    observe(menu,()=>{
      const open=menu.classList.contains('show');menuBtn.setAttribute('aria-expanded',String(open));
      if (open)closeExcept();
    },['class']);
  }
  // Keep the original fit as a fallback when the layer API is unavailable.
  id('navFit')?.addEventListener('click',()=>{
    target.SStructuresViewerLayers?.fitToModel?.({reserveLabels:true});
  });
  // A tool change can briefly collapse then reopen a ribbon within one
  // frame. The wrapper then has its old size but the canvas can retain
  // the intermediate size. Observe both sides and reconcile after layout.
  const canvasWrap=id('canvasWrap'), canvas=id('cv');
  if (target.ResizeObserver && canvasWrap && canvas) {
    const main=id('main');
    if (main) installDrawingSpace(target, main, palette, [id('ssElasticWorkflow'), id('ssAnalysisCenter')].filter(Boolean));
    let previousHeight=0,frame=0;
    const observer=new target.ResizeObserver(()=>{
      if (frame) return;
      frame=target.requestAnimationFrame(()=>{
        frame=0;
        const {clientWidth:w,clientHeight:h}=canvasWrap;
        if (!w || !h) return;
        const mismatch=canvas.clientWidth!==w || canvas.clientHeight!==h;
        // A ribbon height change also moves the tools' vertical bounds.
        // Width-only docking must not make floating panels clamp, persist
        // their state or trigger a second round of layout while dragging.
        if (h!==previousHeight || (mismatch && !target.resize)) {
          previousHeight=h;
          target.dispatchEvent(new target.Event('resize'));
        } else if (mismatch) target.resize();
      });
    });
    observer.observe(canvasWrap); observer.observe(canvas); observers.push(observer);
  }
  return {search,closeMenus:closeExcept};
}

function installDrawingSpace(target,main,palette,panels) {
  const desktop=target.matchMedia('(min-width:1025px) and (min-height:531px)');
  // The two floating panels snap within 18px of the viewport's 8px inset.
  const gap=8, edge=gap+18, minDrawingWidth=400;
  let frame=0, lastLeft=0, lastRight=0;
  function layout() {
    frame=0;
    let left=0, right=0;
    if (desktop.matches && !target.document.body.classList.contains('ss-model-only')) {
      // Fixed panel positions are independent of the flex row's padding.
      // Reading the outer border box avoids feeding a narrowed canvas width
      // into the next measurement. Keep the modeling palette usable too.
      const area=main.getBoundingClientRect();
      const tools=palette?.getBoundingClientRect().width || 0;
      for (const panel of panels) {
        if (panel.hidden || !panel.classList.contains('is-open') || panel.getAttribute('aria-hidden')==='true') continue;
        const box=panel.getBoundingClientRect();
        if (!box.width || !box.height || box.bottom<=area.top || box.top>=area.bottom
          || target.getComputedStyle(panel).visibility!=='visible') continue;
        if (Math.abs(box.left-area.left)<=edge) left=Math.max(left,Math.ceil(box.right-area.left)+gap);
        else if (Math.abs(area.right-box.right)<=edge) right=Math.max(right,Math.ceil(area.right-box.left)+gap);
      }
      if (area.width-tools-left-right<minDrawingWidth) left=right=0;
    }
    if (left===lastLeft && right===lastRight) return;
    lastLeft=left; lastRight=right;
    main.style.setProperty('--ss-panel-left',left+'px');
    main.style.setProperty('--ss-panel-right',right+'px');
  }
  function schedule() {
    if (!frame) frame=target.requestAnimationFrame(layout);
  }
  const changes=new target.MutationObserver(schedule);
  const sizes=new target.ResizeObserver(schedule);
  for (const node of [...panels,palette].filter(Boolean)) {
    changes.observe(node,{attributes:true,attributeFilter:['class','style','hidden','aria-hidden']});
    sizes.observe(node);
  }
  changes.observe(target.document.body,{attributes:true,attributeFilter:['class','data-ss-active-mode']});
  target.addEventListener('resize',schedule);
  schedule();
}
