import { strict as assert } from 'node:assert';
import { pathToFileURL } from 'node:url';

// Reopen the downloaded, self-contained report offline and exercise real print layout.
export async function verifyPrint({browser,captureErrors,file,desk,name}) {
  const exported=file(name+'.html');
  const print=await browser.newPage();
  captureErrors(print);
  const url=pathToFileURL(exported).href;
  await print.route('**/*',r=>r.request().url()===url?r.continue():r.abort());
  await print.goto(url);
  await print.emulateMedia({media:'print'});
  const layout=await print.evaluate(async()=>{
    for(const weight of [400,700,800])await document.fonts.load(weight+' 12px "Nanum Gothic"','구조계산');
    await document.fonts.ready;
    const pages=[...document.querySelectorAll('#report.rep3 > .page')];
    const issues=[];
    for (const [i,p] of pages.entries()){
      const footer=p.querySelector('.pfoot'), rect=p.getBoundingClientRect(),edge=footer.getBoundingClientRect().top;
      const body=[...p.children].filter(e=>e!==footer);
      const bottom=Math.max(...body.map(e=>e.getBoundingClientRect().bottom));
      if (rect.height>1120 || bottom>edge-2 || p.scrollWidth>p.clientWidth+1 || !footer.innerText.includes((i+1)+' / '+pages.length)) {
        issues.push({i,bottom,edge,width:rect.width,height:rect.height});
      }
    }
    return {sheets:pages.length,issues,fonts:[...document.fonts].map(f=>f.status),external:performance.getEntriesByType('resource').filter(r=>!r.name.startsWith('data:')).length};
  });
  assert.deepEqual(layout.issues,[]);
  assert.deepEqual(layout.fonts,['loaded','loaded','loaded']);
  assert.equal(layout.external,0);
  assert.equal((await desk('#count').textContent()).trim(),layout.sheets+'쪽 · A4');
  await print.pdf({path:file(name+'.pdf'),preferCSSPageSize:true,printBackground:true});
  await print.close();
  return layout;
}
