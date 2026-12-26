// Optional local rendering with existing browser and Playwright installations.
import {writeFileSync,mkdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {report36} from '../../src/report/danb/rc36Report.js';
import {standaloneReport} from '../../src/report/danb/reportKit.js';
const [entry,exe,dir]=process.argv.slice(2);
assert.ok(process.argv.length===5,'PLAYWRIGHT_ENTRY BROWSER NEW_DIRECTORY');
const {chromium}=await import(pathToFileURL(resolve(entry)).href);
const report=report36(),source=await standaloneReport(report);
assert.equal(report.pages.length,8);
assert.doesNotMatch(report.pages.join(''),/NaN|undefined|Infinity/);
const browser=await chromium.launch({executablePath:resolve(exe),headless:true,args:['--disable-background-networking']});
const errors=[];
try{
 const page=await browser.newPage({serviceWorkers:'block'});
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{errors.push('network');return route.abort();});
 await page.emulateMedia({media:'print'});
 await page.setContent(source,{waitUntil:'load'});
 const audit=await page.evaluate(async()=>{
  await document.fonts.ready;
  return {fonts:[...document.fonts].map(f=>[f.family,f.status]),pages:[...document.querySelectorAll('.page')].map(p=>{
   const foot=p.querySelector('.pfoot').getBoundingClientRect(),rect=p.getBoundingClientRect();
   const body=[...p.children].filter(c=>!c.classList.contains('pfoot'));
   const bottom=Math.max(...body.map(e=>e.getBoundingClientRect().bottom));
   return {width:rect.width,height:rect.height,footGap:foot.top-bottom,overflow:p.scrollWidth-p.clientWidth,
    clips:[...p.querySelectorAll('td,th,.note,.notebox')].filter(e=>e.scrollWidth>e.clientWidth+1).length};
  })};
 });
 console.log(JSON.stringify({version:browser.version(),...audit}));
 assert.deepEqual(errors,[]);
 assert.ok(audit.fonts.length>=3&&audit.fonts.every(f=>f[1]!=='error'));
 assert.ok(audit.pages.length===8&&audit.pages.every(t=>t.footGap>=4&&t.clips===0&&t.overflow<=1));
 const bytes=await page.pdf({format:'A4',preferCSSPageSize:true,printBackground:true,tagged:true});
 mkdirSync(dir);
 for(const [k,v]of [['rc36-danb.html',source],['rc36-danb.pdf',bytes],['audit.json',JSON.stringify(audit)]]){
  writeFileSync(join(dir,k),v,{flag:'wx'});
 }
}finally{await browser.close();}
