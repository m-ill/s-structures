// Optional local rendering with existing browser and Playwright installations.
import {writeFileSync,mkdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {report39} from '../../src/report/danb/rc39Report.js';
import {standaloneReport} from '../../src/report/danb/reportKit.js';
const [entry,exe,dir,mode,book,raw,...other]=process.argv.slice(2);
const field=mode==='--field',only=mode==='--c40';
assert(entry&&exe&&dir&&!other.length&&(field?book&&raw:only?!book&&!raw:!mode&&process.argv.length===5),
 'PLAYWRIGHT_ENTRY BROWSER NEW_DIRECTORY [--field BOOK_DIRECTORY ACTIONS_RAW_JSON | --c40]');
const count=only?8:field?18:18,name=only?'rc40-danb':field?'rc39-field':'rc39-danb';
const {chromium}=await import(pathToFileURL(resolve(entry)).href);
const report=only?(await import('./rc40-report.mjs')).report40():field?(await import('./rc39-field.mjs')).field39(book,raw):report39();
if(field||only)console.log(report.contentHash);
const source=await standaloneReport(report);
assert.equal(report.pages.length,count);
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
  for(const svg of document.querySelectorAll('svg')){
   const texts=Array.from(svg.querySelectorAll('text')),outer=svg.getBoundingClientRect();
   for(const [i,t]of texts.entries()){
    const a=t.getBoundingClientRect();
    if(a.left<outer.left-1||a.right>outer.right+1||a.top<outer.top-1||a.bottom>outer.bottom+1)
     throw Error('clipped label '+t.textContent);
    for(const q of texts.slice(i+1)){
     const b=q.getBoundingClientRect();
     if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)
      throw Error('overlap '+t.textContent+' / '+q.textContent);
    }
   }
  }
  return {fonts:[...document.fonts].map(f=>[f.family,f.status]),pages:[...document.querySelectorAll('.page')].map(p=>{
   const foot=p.querySelector('.pfoot').getBoundingClientRect(),rect=p.getBoundingClientRect();
   const body=[...p.children].filter(c=>!c.classList.contains('pfoot'));
   const bottom=Math.max(...body.map(e=>e.getBoundingClientRect().bottom));
   return {width:rect.width,height:rect.height,footGap:foot.top-bottom,overflow:p.scrollWidth-p.clientWidth,
    clips:[...p.querySelectorAll('td,th,.note,.notebox')].filter(e=>e.scrollWidth>e.clientWidth+1).length};
  })};
 });
 console.log(browser.version(),audit.pages.map(p=>[Math.round(p.footGap),Math.round(p.height),p.clips,p.overflow]));
 assert.deepEqual(errors,[]);
 assert.ok(audit.fonts.length>=3&&audit.fonts.every(f=>f[1]==='loaded'));
 assert.ok(audit.pages.length===count&&audit.pages.every(t=>t.height<=1123&&t.footGap>=8&&t.clips===0&&t.overflow<=1));
 const bytes=await page.pdf({format:'A4',preferCSSPageSize:true,printBackground:true,tagged:true});
 mkdirSync(dir);
 for(const [k,v]of [[name+'.html',source],[name+'.pdf',bytes],['audit.json',JSON.stringify(audit)]]){
  writeFileSync(join(dir,k),v,{flag:'wx'});
 }
}finally{await browser.close();}
