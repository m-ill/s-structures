// Optional offline UI acceptance. Use an already installed browser and Playwright.
// node tools/elastic/rc35-table-browser.mjs PLAYWRIGHT_INDEX BROWSER NEW_OUT
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const [entry,app,out]=process.argv.slice(2);
assert.ok(entry&&app&&out&&process.argv.length===5,'use PLAYWRIGHT_INDEX BROWSER NEW_OUT');
const {chromium}=await import(pathToFileURL(path.resolve(entry)).href);
const file='reports/rc35/index.html',base=pathToFileURL(path.resolve(file)).href;
const u=path.resolve(out)+path.sep,tag='rc35';
fs.mkdirSync(path.resolve(out));
const browser=await chromium.launch({executablePath:app,headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-default-browser-check','--disable-extensions','--window-size=1360,890']});
const errors=[],remote=[],sizes={};
try{
 const page=await browser.newPage({locale:'ko-KR',viewport:{width:1400,height:900},acceptDownloads:true});
 page.setDefaultTimeout(10000);
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(['error','warning'].includes(m.type()))errors.push(m.text().slice(0,150))});
 await page.route(/^https?:/i,route=>{remote.push(route.request().url());return route.abort()});
 await page.goto(base);
 if(errors.length)throw Error(errors.join(' | '));
 await page.waitForSelector('#views button');
 const stats={ends:58,old:692,comp:1166,ties:6,panel:108,levels:216,base:32,service:36,press:1224};
 const view=async k=>page.locator('#views button[data-view='+k+']').click();
 const count=async n=>assert.equal((await page.innerText('#count')).split(' / ')[0].replaceAll(',',''),String(n));
 const measure=()=>page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth,document.querySelector('#scroller').clientWidth,document.querySelector('#scroller').scrollWidth]);
 sizes.desktop=await measure();assert.equal(sizes.desktop[0],sizes.desktop[1]);
 await page.screenshot({path:u+tag+'-desktop.png'});
 for(const [key,n]of Object.entries(stats)){
  await view(key);await count(n);
  assert.equal(await page.locator('tbody tr').count(),Math.min(24,n));
  await page.locator('tbody tr').nth(2).click();
  assert.equal(await page.locator('tr.sel').count(),1);
  await page.locator('#inspector details summary').click();
  assert.ok(await page.locator('details dl dd').count()>=8);
  await page.locator('th button').last().click();
  if(n>24){await page.click('#next');assert.ok((await page.innerText('#folio')).startsWith('2 / '));await page.click('#prev')}
  await page.selectOption('#group',{index:1});
  assert.ok(await page.locator('tbody tr').count()>=1);
  await page.fill('#search','zzzznone123');await count(0);assert.equal(await page.locator('#csv').isDisabled(),true);
  await page.click('#reset');await count(n)
 }
 await page.locator('.cards button[data-view="levels"]').click();
 await count(216);
 await page.selectOption('#group',{label:'N100'});await count(12);
 await page.fill('#search','BY100:B3 CT3-1');assert.ok((await page.innerText('tbody')).includes('709'));
 await page.locator('tbody tr').filter({hasText:'709'}).click();
 const panelSummary=await page.innerText('aside');
 for(const text of ['11단','0.152903','2.220079'])assert.ok(panelSummary.includes(text),panelSummary);
 await page.screenshot({path:u+tag+'-levels.png'});
 const sensitivity=async size=>{
  const panel=page.locator('section.pitch'),live=panel.locator('[aria-live=polite]');
  assert.equal(await page.getByLabel('간격',{exact:true}).inputValue(),'72');
  assert.equal(await page.getByLabel('횡구속',{exact:true}).inputValue(),'5');
  assert.equal(await page.getByLabel('전단',{exact:true}).inputValue(),'2');
  assert.equal(await live.count(),1);
  const critical=[
   ['70','2','1.985611','1.985630',3600,'2.016147','2.016088',3600],
   ['70','4','0.992805','0.992815',0,'1.000381','1.000372',8],
   ['70','5','0.794244','0.794252',0,'0.800303','0.800295',0],
   ['72','5','0.816937','0.816945',0,'0.823168','0.823161',0],
   ['72','2','2.042342','2.042363',3600,'2.074663','2.074600',3600],
   ['72','4','1.021171','1.021181',184,'1.029188','1.029177',216]
  ];
  for(const [mm,legs,v1,v2,n,t1,t2,m] of critical){
   await page.selectOption('#pitch',mm);
   await page.selectOption('#shearLegs',legs);
   for(const c of ['5','2','4']){
    await page.selectOption('#legs',c);
    const demand=Number(mm)*4.215384,provided=Number(c)*71.33;
    const expected=[
     '횡구속 필요 '+demand.toFixed(2)+' / 가정 '+provided.toFixed(2)+' mm²',
     '횡보강량 비 '+(demand/provided).toFixed(4)+(demand>provided?' · 부족':' · 공칭량 이내'),
     '기둥 전단 단독 · 최대비와 초과 수',
     '직접 '+v1+' · 초과 '+n+' / 3,600','확대 '+v2+' · 초과 '+n+' / 3,600',
     '비틀림 여유 추가 차감 · 최대비와 초과 수',
     '직접 '+t1+' · 초과 '+m+' / 3,600','확대 '+t2+' · 초과 '+m+' / 3,600'
    ];
    assert.deepEqual(await live.locator('p,strong').allTextContents(),expected);
    const [w,ww]=await measure();assert.equal(w,ww);
    assert.ok(await panel.evaluate(s=>s.scrollWidth<=s.clientWidth));
   }
  }
  const text=await panel.innerText();
  for(const t of ['설계 미반영','정착은 미확인','철근 제거에 쓸 수 없습니다'])assert.ok(text.includes(t));
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({path:u+tag+'-'+size+'-pitch.png'});
 };
 await sensitivity('desktop');
 assert.equal(await page.locator('.heights button').count(),12);
 await page.locator('.heights button').nth(1).click();await count(12);
 assert.ok((await page.innerText('aside')).includes('102 mm'));
 assert.equal(await page.locator('.heights [aria-pressed=true]').innerText(),'2');
 await page.goto(base+'#levels');await page.waitForFunction(()=>document.querySelector('#count').textContent.startsWith('216'));
 assert.ok((await page.innerText('tr.sel')).includes('709'));
 await page.screenshot({path:u+tag+'-direct.png'});
 await page.click('#reset');await count(216);
 const req=page.waitForEvent('download');await page.click('#csv');const dd=await req;
 const levelFile=fs.readFileSync(await dd.path());
 const raw=fs.readFileSync(file,'utf8').replaceAll('\r\n','\n').split('const data=')[1].split(';\nconst db=')[0];
 const source=JSON.parse(raw).levels;
 assert.equal(source.split('\n').length,217);
 assert.ok(levelFile.equals(Buffer.from('\ufeff'+source.replaceAll('\n','\r\n')+'\r\n')));
 await view('old');
 await page.selectOption('#group',{label:'기둥'});await count(314);
 await page.selectOption('#group',{label:'보'});await count(378);
 await page.click('#reset');await page.fill('#search','MIN-EX-P BX31');await count(1);
 await view('comp');await page.selectOption('#group',{label:'직접 2차'});await count(692);await page.selectOption('#group',{label:'직접 · 단면비 증가'});await count(410);await page.selectOption('#group',{label:'확대 · 단면비 감소'});await count(138);
 await view('ends');await page.selectOption('#group',{label:'직접 2차'});await count(8);
 const wait=page.waitForEvent('download');
 await page.click('#csv');const d=await wait;
 const csv=fs.readFileSync(await d.path(),'utf8');const split=csv.trim().split(/\r?\n/);
 assert.equal(split.length,9);assert.ok(split.slice(1).every(x=>x.startsWith('직접 2차,')));
 await view('ties');await page.locator('tbody tr').nth(3).click();assert.ok((await page.innerText('aside')).includes('1.80948'));
 await page.screenshot({path:u+tag+'-ties.png'});
 await page.setViewportSize({width:390,height:844});
 for(const [k,n]of Object.entries(stats)){
  await view(k);await count(n);const a=await measure();assert.equal(a[0],a[1],k+' mobile overflow');sizes[k]=a;
  await page.locator('tbody tr button').first().click();
  await page.locator('aside button.mobile').click()
 }
 await view('levels');
 await page.locator('tbody tr button').first().click();
 await page.locator('.heights button').nth(10).click(); await count(12);
 assert.equal(await page.locator('.heights [aria-pressed=true]').innerText(),'11');
 assert.ok((await page.innerText('aside')).includes('709 mm'));
 await page.screenshot({path:u+tag+'-vertical.png'});
 await sensitivity('mobile');
 await view('ends');await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:u+tag+'-mobile.png'});
 {
  const refs=await page.locator('a[href]').evaluateAll(el=>el.map(x=>x.getAttribute('href')));
  assert.equal(refs.length,5);assert.ok(refs.every(s=>s.startsWith('../')));
  await page.locator('.foot details summary').click();
  assert.ok((await page.innerText('.foot')).includes('2398f618080baa87'));
 }
 assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
 console.log(JSON.stringify({app:browser.version(),tableCount:Object.keys(stats).length,rows:Object.values(stats).reduce((x,y)=>x+y),csv:split.length-1,levelRows:216,pitchChecks:36,errors,remote,sizes}))
}finally{await browser.close()}
