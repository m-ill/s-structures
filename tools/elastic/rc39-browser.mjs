// Isolated C39 UI only. No chat, production project, credential or download.
import {createServer} from 'node:http';
import {resolvePublicAsset} from '../../server/staticAssets.mjs';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const [entry,exe,dir,mode,...other]=process.argv.slice(2);
assert.ok(dir&&!other.length&&(!mode||mode==='--full'),'PLAYWRIGHT_ENTRY BROWSER NEW_OUTPUT [--full]');
const {chromium}=await import(pathToFileURL(resolve(entry)));
await mkdir(dir);
const root=resolve('.');
const requests=[];
const server=createServer(async(req,res)=>{
 try{
  const path=req.url.split('?')[0],asset=resolvePublicAsset(root,path);
  if(!asset||!/^\/(src|assets\/fonts\/danb)\//.test(path))throw Error('path');
  const b=await readFile(asset.filePath);
  requests.push(path);
  res.setHeader('Content-Type',asset.contentType);res.end(b);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
try{
 browser=await chromium.launch({executablePath:resolve(exe),headless:true,args:['--disable-background-networking']});
 const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1360,height:880}});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 page.on('response',r=>{if(r.status()>=400)errors.push(r.url());});
 await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 const click=id=>page.click(id),tab=t=>click('[data-tab="'+t+'"]');
 const snap=k=>page.screenshot({path:join(dir,k+'.png')});
 const check=async()=>{
  const {dx,error}=await page.evaluate(()=>({dx:document.documentElement.scrollWidth-innerWidth,
   error:document.getElementById('error').textContent}));
  assert.equal(dx,0);assert.equal(error,'');assert.deepEqual(errors,[]);
 };
 const download=async id=>{
  const event=page.waitForEvent('download');await click('#'+id);
  const item=await event;
  return readFile(await item.path(),'utf8');
 };
 await page.goto(origin+'/src/ui/rc39/index.html');
 await page.waitForSelector('#node',{timeout:10000});await check();await snap('joint');
 assert.equal(requests.filter(p=>p.endsWith('.woff2')).length,0);
 assert.equal(JSON.parse(await download('packet')).data.designTransferAllowed,false);
 const layout=JSON.parse(await download('layout'));
 assert.equal(layout.joints.length,18);assert.equal(layout.denseAlternative.levels.length,124);
 assert.equal(layout.denseAlternative.applied,false);
 assert.deepEqual(layout.beamInspection.tail90,[57.4,57.7,58]);
 assert.match(await page.textContent('#view'),/364/);
 for(const node of await page.locator('#node option').allTextContents()){
  await page.selectOption('#node',node);
  assert.ok((await page.textContent('#view svg')).includes(node));
  assert.ok((await page.getAttribute('#joints3d','href')).endsWith('rc39-joints.html#'+node));await check();
 }
 await tab('beam');assert.match(await page.textContent('#view'),/57\.7/);await page.selectOption('#floor','3');await page.selectOption('#axis','Y');await check();
 await tab('shear');await page.selectOption('#trial','allSteel');await check();await snap('shear');
 const trial=await page.textContent('#view');
 for(const term of ['0.9640','1.2605','832','4,800','408'])assert.ok(trial.includes(term),term);
 await tab('mat');await page.fill('#tip','40');assert.match(await page.textContent('#embed'),/13.82/);
 await page.fill('#tip','25');assert.match(await page.textContent('#embed'),/28.82/);
 await page.fill('#tip','55');assert.match(await page.textContent('#embed'),/50 mm/);
 await page.setViewportSize({width:390,height:844});
 for(const k of ['joint','beam','shear','mat','moment']){await tab(k);await check();if(k==='mat')await snap('phone');}
 await page.setViewportSize({width:1360,height:880});
 await click('#load');
 await page.waitForSelector('#pairs',{timeout:90000});await check();
 const csv=await download('pairs');assert.equal(csv.trim().split('\n').length,703);
 const intervals=await download('zones');assert.ok(intervals.includes('MAX-EX-N'));
 await page.selectOption('#change','removed');assert.equal((await download('pairs')).trim().split('\n').length,5);
 await page.fill('#search','C111');assert.equal((await download('pairs')).trim().split('\n').length,3);
 await page.fill('#search','');await page.selectOption('#method','sway');await page.selectOption('#scope','all');
 assert.equal((await download('pairs')).trim().split('\n').length,95);
 await page.selectOption('#change','any');await click('#next');await click('[data-id="3"]');await check();
 await click('#run');await click('#stop');await check();
 if(mode==='--full')await click('#run');
 await click('#report');await page.waitForSelector('#print:enabled');
 assert.ok((await download('html')).includes('data:font/woff2;base64,'));
 assert.match(await page.textContent('#paperText'),/18쪽/);
 await check();await snap('paper');
 if(mode==='--full'){
  await page.waitForFunction(()=>!document.querySelector('#run').disabled,null,{timeout:900000});
  await check();assert.match(await page.textContent('#message'),/일치합니다/);
  await tab('moment');assert.ok((await download('zones')).includes('OK'));
 }
 await writeFile(join(dir,'status.json'),JSON.stringify({version:browser.version(),full:!!mode,errors,
  requests:requests.length,tabs:6}));
 console.log('C39 browser',browser.version(),mode||'quick',errors);
}finally{
 if(browser)await browser.close();
 server.close();
}
