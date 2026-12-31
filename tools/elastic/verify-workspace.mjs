// Local desktop/mobile regression. Use real pointer/keyboard actions, never
// force a click on an obscured control. No external app or account is used.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { browserSession } from './browser-session.mjs';

const {browser,errors,requests,open,close,file} = await browserSession();
const checks = [], failures=[];
const sizes = [[568,320],[667,375],[320,640],[390,844],[736,414],[768,1024],[844,390],[1366,768],[1024,660],[1920,1080]];
const write = (name,value) => fs.writeFileSync(file(name),JSON.stringify(value,null,2)+'\n');
const settle = p=>p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
const results = ()=>({browser:browser.version(),checks,errors,failures,fonts:[...new Set(requests)]});
async function rect(locator,desc) {
  const r=await locator.evaluate(e=>{
    const {left:x,top:y,width:w,height:h}=e.getBoundingClientRect();
    return {x,y,w,h,cw:e.clientWidth,sw:e.scrollWidth,vw:innerWidth,vh:innerHeight};
  });
  assert.ok(r.w>0&&r.h>0&&r.x>=-1&&r.y>=-1&&r.x+r.w<=r.vw+1&&r.y+r.h<=r.vh+1,
    desc+' out of view '+JSON.stringify(r));
  assert.ok(r.sw<=r.cw+2,desc+' horizontal clipping '+JSON.stringify(r));
  return r;
}
async function workspace(p,width,height) {
  p.setDefaultTimeout(6000);
  const q=s=>p.locator(s), click=async s=>q(s).first().click(), key=k=>p.keyboard.press(k);
  const image=s=>p.screenshot({path:file(width+'-'+s+'.png')});
  const layouts=[];
  async function drawingSpace(id) {
    if (width>1024) return null;
    const controls=['#cv','#navCluster','#quickBar','#statusChip','#playerToggle','#playerBar'];
    const visible=[];
    for (const selector of controls) {
      if(!await q(selector).isVisible()) continue;
      const box=await rect(q(selector),id+' '+selector);
      for (const [other,r] of visible) {
        assert.ok(box.x>=r.x+r.w-1 || r.x>=box.x+box.w-1 || box.y>=r.y+r.h-1 || r.y>=box.y+box.h-1,
          id+' '+selector+' covers '+other+' '+JSON.stringify([box,r]));
      }
      visible.push([selector,box]);
    }
    return visible.map(([s])=>s);
  }
  async function mode(id) {
    await settle(p);
    assert.equal(await q('#ssModeTabs [aria-selected=true]').count(),1);
    assert.equal(await q('[data-ss-mode="'+id+'"]').getAttribute('aria-selected'),'true',id);
    const top = await rect(q('#topbar'),'topbar'), sub = await rect(q('#subbar'),'ribbon '+id);
    const canvas=await q('#cv').evaluate(e=>{
      const b=e.getBoundingClientRect();
      return {height:b.height,width:b.width,backingWidth:e.width,backingHeight:e.height,dpr:devicePixelRatio,
        wrapWidth:e.parentElement.clientWidth,wrapHeight:e.parentElement.clientHeight};
    });
    assert.ok(canvas.width>=100 && canvas.height>=100,'drawing area '+JSON.stringify(canvas));
    assert.equal(canvas.width,canvas.wrapWidth,'width after switching to '+id);
    assert.equal(canvas.height,canvas.wrapHeight,'height after switching to '+id);
    assert.ok(Math.abs(canvas.width*canvas.dpr-canvas.backingWidth)<=2 &&
      Math.abs(canvas.height*canvas.dpr-canvas.backingHeight)<=2,'canvas mismatch '+JSON.stringify(canvas));
    const separated=await drawingSpace(id);
    layouts.push({mode:id,header:top.h,ribbon:sub.h,...canvas,separated});
  }
  await p.waitForFunction(()=>document.body.classList.contains('ss-workspace'));
  const before=await p.evaluate(()=>SStructuresAgent.getElasticContext().modelInputHash);
  await mode('modeling');
  assert.equal(await p.evaluate(()=>SStructuresWebMcp.availableToolCount),101);
  await image('modeling');
  if (width<=1024) {
    await click('#navZoomIn');await click('#navZoomOut');await click('#navFit');
    const projected=await p.evaluate(()=>{
      const runtime=window.SStructuresNativeRuntime, v=runtime.getViewport();
      return {width:v.width,height:v.height,edge:runtime.model().nodes.map(n=>{
        const [x,y]=v.project([n.x,n.y,n.z]);
        return [Math.min(x,v.width-x), Math.min(y,v.height-y)];
      })};
    });
    const {edge}=projected;
    assert.ok(edge.length && edge.every(([x,y])=>x>=Math.min(35,projected.width/4-1) && y>=Math.min(46,projected.height/4-1)),
      'cropped fit '+JSON.stringify(projected));
    await click('#playerToggle');await settle(p);
    await q('#playerBar').waitFor({state:'visible'});
    await drawingSpace('load step');
    await rect(q('#plInfo'),'step number');
    await rect(q('#plSlider'),'slider');
    await image('player');
    await click('#plClose');await settle(p);
    await q('#playerToggle').waitFor({state:'visible'});
  }
  const palette=q('[data-ss-palette-toggle]');
  if(await palette.getAttribute('aria-expanded')!=='true') await palette.click();
  await click('#palette [data-tool=member]');
  await settle(p);
  assert.equal(await q('#palette [data-tool=member]').evaluate(n=>n.classList.contains('active')),true);
  if(width<=740)assert.equal(await palette.getAttribute('aria-expanded'),'false');
  await q('[data-ss-mode=modeling]').focus();
  for (const [arrow,id] of [['ArrowRight','elastic'],['ArrowRight','nonlinear'],['End','memo'],['Home','modeling']]){
    await key(arrow);await mode(id);
  }
  await click('[data-ss-mode=elastic]'); await settle(p);await image('elastic');
  await click('.ss-results-more>summary');await settle(p);
  await rect(q('.ss-results-more .ss-ux-more-body'),'results');
  assert.match(await q('#ssWebMcpStatus').textContent(),/\b101\b/);
  await key('Escape');
  assert.equal(await q('.ss-results-more').evaluate(e=>e.open),false);
  if(await q('.ss-setup-more>summary').isVisible()) await click('.ss-setup-more>summary');
  await click('[data-ss-elastic-step]');
  const flow=q('#ssElasticWorkflow');
  await image('setup');
  assert.equal(await q('.ss-ew-nav-step').count(),7);
  for (let step=0;step<7;step++) {
    await q('.ss-ew-nav-step').nth(step).click(); await settle(p);
    assert.equal(await q('.ss-ew-nav-step').nth(step).getAttribute('aria-current'),'step');
    await rect(flow,'step '+(step+1));
    await rect(q('#ssEwClose'),'guided close');
  }
  await click('#ssEwPrevious');await click('#ssEwNext');await click('#ssEwClose');
  assert.equal(await flow.isVisible(),false);
  await click('#ssAnalysisCenterToggle');await settle(p);
  await rect(q('#ssAnalysisCenter'),'case center');await image('cases');await click('#ssAcClose');
  for(const [label,selector] of [['설계 입력 변경','#ssDesignInputs'],['탄성 설계 검토','#ssDesignReview']]){
    await click('.ss-design-more>summary');
    await p.getByRole('button',{name:label,exact:true}).first().click();await settle(p);
    await rect(q(selector),label);
    assert.equal(await q('.ss-work-window:visible').count(),1);
    await key('Escape');await q(selector).waitFor({state:'hidden'});
  }
  await click('#ssCommandSearch'); await settle(p); await rect(q('#ssCommandDialog'),'command search');
  await click('#ssTool-menu');await settle(p);await rect(q('#menuDrop'),'project menu');await key('Escape');
  assert.equal(await q('#menuDrop').isVisible(),false);
  await click('#menuBtn');
  await q('#menuDrop').getByRole('button',{name:'모델만 보기',exact:true}).click();
  await settle(p);
  const full=await rect(q('#cv'),'model only');
  const bounds=await rect(q('#main'),'model bounds');
  assert.ok(Math.abs(full.h-bounds.h)<2 && Math.abs(full.w-bounds.w)<2,'model-only gutters '+JSON.stringify([full,bounds]));
  await q('#ssModelOnlyBar').getByRole('button',{name:'전체 도구',exact:true}).click();
  await settle(p);
  await mode('elastic');
  const search=q('#ssCommandDialog input');
  const desk=q('#ssElasticDesk');
  for (const [term,value] of [['반력','static'],['응답스펙트럼','responseSpectrum'],['시간이력','linearTha'],
    ['모달','modal'],['선형 좌굴','buckling']]) {
    await key('Control+k');await search.fill(term);await key('Enter');
    await desk.waitFor({state:'visible'});
    assert.equal(await desk.locator('#mode').inputValue(),value);
    await rect(desk,'calculation sheet');await rect(desk.locator('#close'),'report close');
    await desk.locator('#close').click();
  }
  await key('Control+k');await search.fill('전단변형');await key('Enter');
  await q('#ssEwFrameGeometry').waitFor({state:'visible'});
  assert.equal(await p.evaluate(()=>document.activeElement.id),'ssEwFrameGeometry');
  await click('#ssEwClose');
  await key('Control+k');await search.fill('하중값');await key('Enter');
  assert.equal(await p.evaluate(()=>document.activeElement.id),'ssInputLoadCase');
  await rect(q('#ssInputLoadCase'),'load label filter');
  assert.equal(await p.evaluate(()=>SStructuresAgent.getElasticContext().modelInputHash),before,'navigation must preserve model');
  return {width,height,layouts,steps:7,searches:7};
}
try {
  for(const [width,height] of sizes) {
    const p=await open({width,height});
    try {
      checks.push(await workspace(p,width,height));
      console.log('PASS',width,height);
    } catch (e) {
      const failure={width,height,message:e.message.slice(0,380),at:e.stack?.split('\n').find(line=>line.includes('verify-workspace.mjs'))};
      failures.push(failure); console.error('FAIL',width,failure.message.slice(0,170),failure.at?.split('/').at(-1));
      await p.screenshot({path:file(width+'-error.png')}).catch(()=>{});
    } finally { await p.close(); write('workspace.json',results()); }
  }
  assert.equal(failures.length,0);
  assert.deepEqual(errors,[]);
} finally {await close();}
