// Uses a locally installed Playwright, a browser executable, and a NEW output
// directory. Append --probe to wait for the first completed numerical solve.
// No sample result or active project is injected. Never runs a complete design.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {browserSession} from './browser-session.mjs';
import {createProductBook,extractProductModel,productModelSignature,PRODUCT_BOOK_FORMAT} from '../../src/ui/indexNativePersistence.js';
import {createRc31Model} from '../../src/design/rc31/model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {RC34_REQUEST,RC31_VERSION} from '../../src/design/rc31/workflow.js';

const args=process.argv.slice(2), probe=args.includes('--probe');
const initialModel=createRc31Model(), expected=frameHash(initialModel);
const nodeBook=JSON.stringify(createProductBook(initialModel,{fixtureVersion:RC31_VERSION}));
const session=await browserSession(args.filter(s=>s!=='--probe'));
const report={browser:session.browser.version(),probe,request:RC34_REQUEST,viewports:[],errors:session.errors};
const nextPaint=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
const activeModel=page=>page.evaluate(()=>window.SStructuresAgent.getElasticContext().modelInputHash);

function runtimeDeltas(actual){
  // Signatures always require exact equality for the same serialized model.
  // Independent builds may yield slightly different trigonometric coordinates.
  const changed=[];
  function compare(a,b,key=''){
    if(a===b)return;
    if(a&&b&&typeof a==='object'&&typeof b==='object'){
      for(const k of new Set([...Object.keys(a),...Object.keys(b)]))compare(a[k],b[k],key+'.'+k);
    }else changed.push({key,delta:Math.abs(a-b)});
  }
  compare(extractProductModel(nodeBook),actual);
  return {count:changed.length,fields:[...new Set(changed.map(c=>c.key.replaceAll(/\.\d+\./g,'.[].')))],
    maxDelta:Math.max(0,...changed.map(c=>c.delta))};
}

async function measure(dialog){
  return dialog.evaluate(el=>{
    const root=el.firstElementChild.shadowRoot;
    const get=id=>root.getElementById(id);
    const rect=el.getBoundingClientRect();
    const controls=[...root.querySelectorAll('header button,aside button:not([hidden])')].filter(n=>n.offsetWidth>0);
    const clipped=controls.filter(n=>{
      const b=n.getBoundingClientRect();
      return b.left<rect.left-1 || b.right>rect.right+1 || n.scrollWidth>n.clientWidth+1 || n.scrollHeight>n.clientHeight+1 ||
        n.closest('header') && (b.top<rect.top-1 || b.bottom>rect.bottom+1);
    }).map(n=>n.id);
    const paper=get('paper'), intro=get('intro'), frame=root.querySelector('iframe');
    const scale=new DOMMatrix(frame.style.transform).a;
    const fullWidth=parseFloat(frame.style.width), fullHeight=parseFloat(frame.style.height);
    return {width:innerWidth,height:innerHeight,clipped,
      fits:rect.left>=-1 && rect.top>=-1 && rect.right<=innerWidth+1 && rect.bottom<=innerHeight+1,
      horizontalOverflow:[el,root.querySelector('section'),root.querySelector('header'),root.querySelector('aside'),intro]
        .some(n=>n.scrollWidth>n.clientWidth+1),
      procedureHeight:intro.scrollHeight,procedureViewport:intro.clientHeight,
      procedureReachable:intro.clientHeight>0 && intro.clientHeight<=paper.clientHeight+1 &&
        (intro.scrollHeight<=intro.clientHeight+1 || ['auto','scroll'].includes(getComputedStyle(intro).overflowY)),
      frame:{scale,fullWidth,fullHeight,canvasWidth:paper.clientWidth,canvasHeight:paper.clientHeight}};
  });
}

function verifySize(info){
  assert.equal(info.fits,true,JSON.stringify(info));
  assert.deepEqual(info.clipped,[]);
  assert.equal(info.horizontalOverflow,false,JSON.stringify(info));
  assert.equal(info.procedureReachable,true,JSON.stringify(info));
  const {scale,fullWidth,fullHeight,canvasWidth,canvasHeight}=info.frame;
  assert.ok(scale>0 && scale<=1 && fullWidth>=836 && canvasHeight>0);
  assert.ok(Math.abs(scale*fullWidth-canvasWidth)<1.1 && Math.abs(scale*fullHeight-canvasHeight)<1.1);
}

async function requireWorkerStopped(closed){
  let timer;
  try{
    const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('RC31_WORKER_NOT_TERMINATED')),6000);});
    await Promise.race([closed,timeout]);
  }finally{clearTimeout(timer);}
}

async function test(viewport){
  const mobile=viewport.width<500;
  const page=await session.open(viewport,{isMobile:mobile,hasTouch:mobile});
  const label=String(viewport.width);
  const outer=page.locator('#ssElasticDesk');
  const inner=page.locator('dialog[aria-label="3층 RC 탄성설계"]');
  const q=id=>inner.locator('#'+id);
  const snapshot=name=>page.screenshot({path:session.file(label+'-'+name+'.png')});
  // The parent and its per-combination workers share a URL. The worker
  // count depends on available CPUs and how far the analysis progressed.
  const isRcWorker=w=>w.url().endsWith('/rc31Worker.js');
  const seen=new Set(),terminated=new Set();
  page.on('worker',w=>{
    if(!isRcWorker(w))return;
    seen.add(w);
    w.once('close',()=>terminated.add(w));
  });
  async function verifyCleanup(){
    const deadline=Date.now()+6000;
    while(terminated.size!==seen.size&&Date.now()<deadline)
      await new Promise(resolve=>setTimeout(resolve,25));
    await nextPaint(page);
    assert.equal(page.workers().filter(isRcWorker).length,0);
    assert.equal(terminated.size,seen.size);
    return seen.size;
  }
  try{
    const initial=await activeModel(page);
    assert.ok(initial);
    await page.locator('[data-ss-mode="elastic"]').click();
    const entry=page.locator('[data-ss-action-proxy="mElasticReport"]');
    await entry.click();
    await outer.locator('#rc31').click();
    await inner.waitFor({state:'visible'});
    await nextPaint(page);
    assert.equal(await inner.count(),1);
    assert.equal(await q('run').isEnabled(),true);
    for(const id of ['html','print'])assert.equal(await q(id).isEnabled(),false);
    assert.deepEqual(JSON.parse(await q('request').textContent()),RC34_REQUEST);
    const info=await measure(inner);
    await snapshot('ready');
    verifySize(info);
    if(mobile){
      await page.setViewportSize({width:320,height:640});
      await nextPaint(page);
      info.narrow=await measure(inner);
      await snapshot('narrow');
      verifySize(info.narrow);
      await page.setViewportSize(viewport);
      await nextPaint(page);
      verifySize(await measure(inner));
    }
    const [download]=await Promise.all([page.waitForEvent('download'),q('book').click()]);
    assert.equal(download.suggestedFilename(),'RC31-before-book.json');
    const raw=await readFile(await download.path(),'utf8');
    const book=JSON.parse(raw);
    assert.equal(book.format,PRODUCT_BOOK_FORMAT);
    assert.equal(book.version,2);
    assert.equal(book.fixtureVersion,RC31_VERSION);
    assert.equal(book.pages.length,1);
    const model=extractProductModel(raw);
    assert.deepEqual(book.signature,productModelSignature(model));
    const runtime=await page.evaluate(async({raw,nodeBook})=>{
      const {createProductBook,extractProductModel}=await import('/src/ui/indexNativePersistence.js');
      const {createRc31Model}=await import('/src/design/rc31/model.js');
      const {frameHash}=await import('/src/design/rc31/analysis.js');
      function check(text){
        const source=extractProductModel(text);
        const fresh=createProductBook(source);
        return {loaded:frameHash(source),resaved:frameHash(extractProductModel(JSON.stringify(fresh))),
          digest:fresh.signature.digest};
      }
      return {generated:frameHash(createRc31Model()),browser:check(raw),node:check(nodeBook)};
    },{raw,nodeBook});
    assert.equal(frameHash(model),runtime.generated);
    for(const id of ['loaded','resaved']){
      assert.equal(runtime.browser[id],runtime.generated);
      assert.equal(runtime.node[id],expected);
    }
    assert.equal(runtime.browser.digest,book.signature.digest);
    assert.equal(runtime.node.digest,JSON.parse(nodeBook).signature.digest);
    const differences=runtimeDeltas(model);
    console.log(label,'cross-runtime comparison',JSON.stringify(differences).slice(0,600));
    assert.ok(differences.fields.every(k=>['.designDetails.reinforcement.[].bars.[].y',
      '.designDetails.reinforcement.[].bars.[].z'].includes(k)) && differences.maxDelta<1e-10);
    assert.equal(model.designDetails.foundations.length,6);
    assert.equal(model.designDetails.reinforcement.length,39);
    assert.equal(model.designDetails.connections.length,18);
    info.book={version:book.version,signatureVersion:book.signature.version,runtime,differences};
    await download.delete();
    const start=Date.now();
    const [worker]=await Promise.all([page.waitForEvent('worker',isRcWorker),q('run').click()]);
    const closed=new Promise(resolve=>worker.once('close',resolve));
    const status=q('status');
    const target=probe?/2차 해석\s+([1-9]\d*)\s*\/\s*21/:/2차 해석\s+\d+\s*\/\s*21/;
    await status.filter({hasText:/2차 해석|검토 중단/}).waitFor({timeout:45000});
    if(probe)await status.filter({hasText:/2차 해석\s+[1-9]\d*\s*\/|검토 중단/}).waitFor({timeout:120000});
    info.progress=await status.innerText();
    assert.match(info.progress,target);
    info.progressMs=Date.now()-start;
    assert.ok(await q('run').isDisabled());
    assert.ok(await q('stop').isVisible());
    if(probe)assert.ok(await q('bar').evaluate(el=>el.value>=1));
    await q('stop').scrollIntoViewIfNeeded();
    await nextPaint(page);
    assert.ok(await status.evaluate(n=>{
      const box=n.getBoundingClientRect(),area=n.closest('aside').getBoundingClientRect();
      return box.top>=area.top-1 && box.bottom<=area.bottom+1;
    }),'Progress must be readable alongside the stop control');
    await snapshot('progress');
    const cancel=Date.now();
    await q('stop').click();
    await status.filter({hasText:'계산을 중단했습니다'}).waitFor({timeout:5000});
    await requireWorkerStopped(closed);
    info.cancelMs=Date.now()-cancel;
    info.workersOnCancel=await verifyCleanup();
    assert.ok(terminated.has(worker));
    assert.ok(await q('run').isEnabled());
    for(const id of ['files','bar','stop'])assert.equal(await q(id).isVisible(),false);
    for(const id of ['html','print'])assert.equal(await q(id).isEnabled(),false);
    await q('close').click();
    await inner.waitFor({state:'detached'});
    assert.ok(await outer.isVisible());
    // Exercise the actual parent listener again after cleanup. The fresh
    // window must not retain the prior cancellation, worker, or output.
    await outer.locator('#rc31').click();
    await inner.waitFor({state:'visible'});
    assert.equal(await inner.count(),1);
    assert.equal(await q('status').innerText(),'준비됨');
    assert.equal(await q('run').isEnabled(),true);
    assert.deepEqual(JSON.parse(await q('request').textContent()),RC34_REQUEST);
    for(const id of ['html','print'])assert.equal(await q(id).isEnabled(),false);
    const [restart]=await Promise.all([
      page.waitForEvent('worker',isRcWorker),q('run').click()
    ]);
    assert.notEqual(restart,worker);
    const restartedClosed=new Promise(resolve=>restart.once('close',resolve));
    await status.filter({hasText:/초기안\s*·\s*2차 해석\s+\d+\s*\/\s*21/}).waitFor({timeout:45000});
    info.restartProgress=await status.innerText();
    assert.ok(await q('stop').isVisible());
    assert.ok(await q('run').isDisabled());
    for(const id of ['html','print'])assert.equal(await q(id).isEnabled(),false);
    const escape=Date.now();
    await page.keyboard.press('Escape');
    await inner.waitFor({state:'detached'});
    await requireWorkerStopped(restartedClosed);
    info.closeWhileRunningMs=Date.now()-escape;
    await outer.locator('#close').click();
    await outer.waitFor({state:'hidden'});
    await nextPaint(page);
    assert.equal(await activeModel(page),initial);
    info.workerEvents=await verifyCleanup();
    assert.ok(terminated.has(restart));
    assert.ok(info.workerEvents>info.workersOnCancel);
    info.workerClosures=terminated.size;
    report.viewports.push(info);
    console.log('PASS',label,'Book v2',info.progress.replaceAll('\n',' '),'cancel',info.cancelMs+'ms');
  }catch(error){
    await snapshot('error').catch(()=>{});
    console.error(label,'status',await q('status').textContent({timeout:1000}).catch(()=>null));
    throw error;
  }finally{await page.close();}
}
try{
  for(const size of [{width:1366,height:768},{width:390,height:844}])await test(size);
  assert.deepEqual(session.errors,[]);
}finally{
  try{await writeFile(session.file('smoke.json'),JSON.stringify(report,null,2));}
  finally{await session.close();}
}
