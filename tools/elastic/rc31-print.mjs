import {pathToFileURL} from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const [pw,exe,folder,filename='danb.pdf']=process.argv.slice(2);
if(!folder||!exe||!pw)throw Error('Supply local Playwright, installed Chromium executable and RC31 output directory');
const {chromium}=await import(pathToFileURL(path.resolve(pw)).href);
const summary=JSON.parse(fs.readFileSync(path.join(folder,'summary.json')));
const browser=await chromium.launch({executablePath:exe,headless:true,args:['--disable-background-networking']});
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route(/^https?:/,route=>{errors.push('Unexpected request');return route.abort();});
 await page.goto(pathToFileURL(path.resolve(folder,'danb.html')).href);
 await page.emulateMedia({media:'print'});
 const result=await page.evaluate(async()=>{
  await document.fonts.ready;
  const pages=[...document.querySelectorAll('.page')];
  const over=[];
  for(const [i,p] of pages.entries()){
   const footer=p.querySelector('.pfoot').getBoundingClientRect().top;
   if(p.scrollWidth>p.clientWidth+1||p.offsetHeight>1120||[...p.children].some(el=>!el.classList.contains('pfoot')&&el.getBoundingClientRect().bottom>footer-3))over.push(i+1);
  }
  const invalid=/undefined|NaN|Infinity/.test(document.body.innerText);
  const faces=[...document.fonts];
  return {pages:pages.length,over,invalid,fontError:!faces.length||faces.some(f=>f.status==='error')};
 });
 if(errors.length||result.invalid||result.fontError||result.pages!==summary.report.pages||result.over.length)
  throw Error(JSON.stringify({errors,result}));
 const pdf=await page.pdf({preferCSSPageSize:true,printBackground:true,format:'A4'});
 fs.writeFileSync(path.join(folder,filename),pdf,{flag:'wx'});
 console.log(JSON.stringify({...result,bytes:pdf.length,browser:browser.version()}));
}finally{await browser.close();}
