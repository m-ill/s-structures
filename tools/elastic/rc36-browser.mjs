// Use the installed browser only. Opens an isolated loopback S-Structures
// profile with service workers off. No external process or model writes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {browserSession} from './browser-session.mjs';
const full=process.argv.includes('--full');
const session=await browserSession();
const file=session.file;
let page;
const q=id=>page.locator('#'+id);
const tab=key=>page.locator('nav [data-go="'+key+'"]').click();
const wait=async()=>{await q('cancel').waitFor({state:'hidden',timeout:1000000});
 assert.equal(await q('error').textContent(),'');};
const eq=assert.deepStrictEqual;
const log={browser:session.browser.version(),full,widths:[],errors:session.errors};
async function save(k){
 await q('save').click();
 const pending=page.waitForEvent('download');
 await page.locator('#menu [data-save="'+k+'"]').click();
 const d=await pending,path=await d.path();
 return fs.readFileSync(path,'utf8');
}
try{
 page=await session.open({width:1440,height:980});
 const target=new URL('/src/ui/rc36/index.html',page.url());
 assert.equal((await page.goto(target.href)).status(),200);await page.locator('.measure').first().waitFor({timeout:10000});
 assert.equal(session.requests.length,0);
 for(const width of [1440, 840, 641, 390, 320]){
  await page.setViewportSize({width,height:width===1440?980:845});
  await tab('home');
  await page.screenshot({path:file('home-'+width+'.png'),fullPage:true});
  for(const key of ['home','stability','ties','position','alternatives','strength']){
   await tab(key);
   const gap=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
   log.widths.push({width,key,gap});assert.ok(gap<=1);
   assert.ok(await q('nav').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   assert.doesNotMatch(await q('view').textContent(),/NaN|Infinity|undefined/);
   if(key==='alternatives'){
    assert.match(await q('view').textContent(),/3,844/);
    assert.match(await q('view').textContent(),/C211/);
    if(width===1440||width===320)await page.screenshot({path:file('alt-'+width+'.png'),fullPage:true});
   }
   if(width===1440&&key==='ties')await page.screenshot({path:file('ties.png'),fullPage:true});
  }
 }
 await page.setViewportSize({width:1280,height:900});
 eq(JSON.parse(await save('summary')).paired.direct.detail.cases,692);
 await q('run').click();await page.locator('#menu [data-run="all"]').click();
 await q('cancel').click();eq(await q('cancel').isVisible(),false);
 await tab('position');await page.locator('#view [data-run="position"]').click();await wait();
 await q('filter').waitFor();
 for(const [trial,route,filter,n]of [['R36','direct','base',692],['R36','direct','candidate',700],
  ['R36','direct','new',8],['R36','direct','both',54],['R36','direct','missed',4],
  ['R35','direct','new',0],['R35','direct','both',72],['R35','sway','both',48],
  ['R35','direct','component',270],['R35','direct','vector',422],['R36','direct','all',702]]){
  for(const [id,value]of Object.entries({trial,route,filter}))await q(id).selectOption(value);
  eq(await page.locator('#case option').count(),n);
 }
 await q('search').fill('BX11');eq(await page.locator('#case option').count(),18);
 await q('case').selectOption({index:0});await q('next').click();await q('prev').click();
 await q('case').selectOption('MAX-WX-N · BX11');
 assert.match(await q('caseView').textContent(),/1,043\.761/);
 await page.screenshot({path:file('position.png'),fullPage:true});
 for(const [k,n]of [['intervals',8820],['positions',2808]]){
  const csv=await save(k);eq(csv.trim().split('\r\n').length,n+1);
 }
 if(full){
  await q('run').click();await page.locator('#menu [data-run="all"]').click();
  await wait();
  assert.match(await q('source').textContent(),/6 \/ 6/);
  for(const [k,n]of [['axes',3600],['stories',600],['ties35',1152],['ties36',216],['ends',90],
   ['offset',400],['original',1384],['sections',11580],['alternatives',23400],['alternativeZones',5554]])eq((await save(k)).trim().split('\r\n').length,n+1);
 }
 const packet=JSON.parse(await save('packet'));
 eq(packet.complete,full);eq(packet.designTransferAllowed,false);eq(packet.results.position.rows.length,702);
 await tab('paper');
 await q('html').waitFor();await page.waitForFunction(()=>!document.getElementById('html').disabled);
 const pdf=page.frameLocator('#preview');eq(await pdf.locator('.page').count(),8);
 const height=await q('preview').evaluate(el=>el.offsetHeight);
 assert.ok(height>=8900&&height<=9800);
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:900});
  await page.waitForFunction(()=>Math.abs(document.querySelector('#preview').getBoundingClientRect().width-
   Math.min(850,document.querySelector('#paperWrap').clientWidth))<2);
  eq(await q('preview').evaluate(el=>el.offsetHeight),height);
 }
 const download=page.waitForEvent('download');await q('html').click();
 const html=fs.readFileSync(await (await download).path(),'utf8');
 assert.ok(html.includes('font/woff2')&&html.includes('R36S')&&html.includes('ALT3'));
 await page.screenshot({path:file('preview.png')});
 assert.ok(session.requests.every(x=>/^\/assets\/fonts\/danb\//.test(x)));
 await page.goto(new URL('../rc35/index.html',target).href);
 await page.locator('a[href$="/rc36/index.html"]').waitFor();
 eq(session.errors,[]);
 fs.writeFileSync(file('browser.json'),JSON.stringify(log,null,2));
 console.log('R36 browser verification completed',log.browser,full);
}catch(e){
 console.log('Last state',await q('status').textContent({timeout:1000}).catch(()=>''),await q('printStatus').textContent({timeout:1000}).catch(()=>''),session.errors.slice(0,4));
 throw e;
}finally{await session.close();}
