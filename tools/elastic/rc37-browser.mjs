// The application opens the public RC37 desk in a separate tab. Use an
// isolated server and profile, with no assistant, project import or cloud.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {browserSession} from './browser-session.mjs';
import {reference37} from '../../src/design/rc31/rc37Reference.js';

const full=process.argv.includes('--full');
const session=await browserSession();
const file=session.file;
const checks={version:session.browser.version(),full,errors:session.errors,viewports:[],rows:{},stations:0};
let page;
const q=k=>page.locator('#'+k);
const text=k=>q(k).textContent();
const tab=name=>page.locator('#tabs [data-tab="'+name+'"]').click();
const pause=async()=>{
 await q('stop').waitFor({state:'hidden',timeout:1100000});
 assert.equal(await text('alert'),'');
 assert.match(await text('message'),/일치|저장 요청/);
};
async function download(k){
 await q('exports').click();
 const event=page.waitForEvent('download',{timeout:120000});
 await page.locator('[data-option="'+k+'"]').click();
 const path=await (await event).path();
 return fs.readFileSync(path,'utf8');
}
async function search(s){
 await q('query').fill(s);
 await q('query').press('Enter');
}
async function widthCheck(width,name){
 const diff=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
 checks.viewports.push({width,name,diff});assert.ok(diff<=1,name+' overflow at '+width);
 assert.doesNotMatch(await text('view'),/undefined|NaN|Infinity/);
}
try{
 const main=await session.open({width:1440,height:968});
 const current=()=>main.evaluate(()=>window.SStructuresAgent.getElasticContext().modelInputHash);
 const hash=await current();
 await main.locator('[data-ss-mode="elastic"]').click();
 await main.locator('[data-ss-action-proxy="mElasticReport"]').click();
 await main.locator('#ssElasticDesk #rc31').click();
 const open=main.context().waitForEvent('page',{timeout:15000});
 await main.locator('#rc37').click();
 page=await open;
 session.captureErrors(page);
 page.on('console',msg=>{if(msg.type()==='error')console.log('Page resource',msg.location().url);});
 await page.locator('.hero').waitFor({timeout:18000});
 assert.equal(new URL(page.url()).pathname,'/src/ui/rc37/index.html');
 assert.equal(await current(),hash);
 const target=page.url();
 assert.equal(JSON.parse(await download('summary')).digest,reference37.digest);
 await q('run').click();await page.locator('[data-option=full]').click();await q('stop').click();
 assert.match(await text('message'),/계산 중단/);
 for(const width of [1440,980,765,540,390,320]){
  await page.setViewportSize({width,height:width===1440?968:828});
  for(const name of ['home','scope','joints','strength']){
   await tab(name);
   await widthCheck(width,name);
   if((width===1440||width===390)&&(name==='home'||name==='joints'))
    await page.screenshot({path:file(name+'-'+width+'.png'),fullPage:true});
  }
 }
 // The outer elastic desk can load its own report. RC37 must not
 // preload fonts, attachment files or numerical packages.
 assert.deepEqual(await page.evaluate(()=>performance.getEntriesByType('resource')
  .map(r=>new URL(r.name).pathname).filter(p=>p.includes('/fonts/danb/')||p.endsWith('.pdf'))),[]);
 await page.setViewportSize({width:1280,height:960});
 await search('N201 3단');
 assert.match(await text('view'),/N201 · 3단 B형/);
 await search('N211 17단');
 assert.match(await text('alert'),/12단/);
 await search('N999');
 assert.match(await text('alert'),/N111/);
 await search('C311 배근');
 assert.match(await text('view'),/N311 · 1단 B형/);
 const v=reference37.data.joints;
 const count=await page.evaluate(panels=>{
  let steps=0;
  for(const item of panels){
   document.querySelector('[data-node="'+item.id+'"]').click();
   for(let i=0;i<12;i++){
    document.querySelector('[data-level="'+i+'"]').click();
    const text=document.getElementById('view').textContent;
    const want=(item.firstPhase+i)%2?'B형':'A형';
    if(!text.includes(item.id+' · '+(i+1)+'단 '+want)||
      !text.includes('하단 기준 높이 '+item.positionsMm[i]+' mm')||
      document.querySelectorAll('.drawing svg').length!==2)throw Error('level '+item.id+' '+i);
    steps++;
   }
  }
  return steps;
 },v.panels);
 checks.stations=count;assert.equal(count,216);
 await search('C301 ULS-G2');
 await pause();
 await page.locator('#chart svg').waitFor();
 assert.match(await text('view'),/분할 수에 민감/);
 await page.locator('[data-jump=peak]').click();
 assert.match(await page.locator('.reading').textContent(),/—/);
 await page.locator('[data-jump=witness]').click();
 assert.match(await page.locator('.reading').textContent(),/이 위치 초과/);
 await q('zoom').click();
 await page.locator('[data-jump=i]').click();
 assert.match(await page.locator('.reading').textContent(),/한계 이내/);
 await page.locator('[data-jump=witness]').click();
 await page.screenshot({path:file('ledger.png'),fullPage:true});
 const select=(field,value)=>page.locator('[data-field='+field+']').selectOption(value);
 await select('filter','edge');
 assert.equal(await page.locator('[data-field=index] option').count(),4);
 await select('filter','gap');
 assert.equal(await page.locator('[data-field=index] option').count(),10);
 await select('track','original');
 await select('method','sway');
 assert.match(await text('view'),/474쌍 초과/);
 await search('BX11 MAX-EX-N');
 await page.setViewportSize({width:320,height:845});
 await widthCheck(320,'ledger');
 await page.setViewportSize({width:1280,height:900});
 assert.ok((await download('zones')).includes('강도 미실행'));
 const command=full?'full':'joints';
 console.log('Run',session.browser.version(),command);
 await q('run').click();await page.locator('[data-option='+command+']').click();await pause();
 if(full){
  const record=JSON.parse(await download('record'));
  assert.equal(record.r.routes.direct.sections.failures,0);
  assert.equal(record.r.routes.sway.sections.failures,0);
  assert.equal(record.detail.schedule,v.schedule);
  assert.equal(record.q.designTransferAllowed,false);
  assert.equal(record.q.original.direct.ledger.length,702);
  checks.review=record.digest;
 }
 for(const [k,n] of [['zones',1184],['members',702],['faces',8],['joints',1010]]){
  const csv=await download(k),rows=csv.trim().split('\r\n').length-1;
  assert.equal(rows,n);checks.rows[k]=rows;
  if(k==='zones'&&full)assert.doesNotMatch(csv,/강도 미실행|판정 미기록/);
  if(k==='joints')assert.match(csv,/individual_ct_screen/);
 }
 await select('method','sway');
 assert.equal((await download('zones')).trim().split('\r\n').length,621);
 await q('report').click();
 await page.waitForFunction(()=>!document.getElementById('print').disabled);
 const paper=page.frameLocator('#preview');
 assert.equal(await paper.locator('.page').count(),11);
 assert.match(await paper.locator('.page').first().textContent(),/692건/);
 const ht=await q('preview').evaluate(el=>el.offsetHeight);
 assert.ok(ht>12000&&ht<13700);
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:900});
  await page.waitForFunction(()=>Math.abs(document.querySelector('#preview').getBoundingClientRect().width-
   Math.min(850,document.getElementById('sheet').clientWidth))<2);
  await widthCheck(width,'paper');
 }
 const waiting=page.waitForEvent('download');
 await q('saveHtml').click();
 const html=fs.readFileSync(await (await waiting).path(),'utf8');
 assert.ok(html.includes('font/woff2')&&html.includes('C201')&&html.includes('11.933')&&html.includes('1,184'));
 await page.screenshot({path:file('print.png')});
 assert.equal(await current(),hash);
 await page.goto(new URL('../rc36/index.html',target).href);
 await page.locator('a[href$="/rc37/index.html"]').waitFor();
 assert.deepEqual(session.errors,[]);
 fs.writeFileSync(file('browser.json'),JSON.stringify(checks,null,2));
 console.log('RC37 passed',checks.version,checks.full,checks.stations);
}catch(e){
 if(page){
  console.log('Last status',await q('message').textContent({timeout:900}).catch(()=>''),await q('alert').textContent({timeout:900}).catch(()=>''),session.errors.slice(0,3));
  await page.screenshot({path:file('failed.png')}).catch(()=>{});
 }
 throw e;
}finally{await session.close();}
