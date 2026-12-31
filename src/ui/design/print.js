import {designReport} from '../../report/danb/designReport.js';
import {standaloneReport} from '../../report/danb/reportKit.js';

export function download(target,data,type,name) {
  const a=target.document.createElement('a');
  const url=target.URL.createObjectURL(new Blob([data],{type}));
  a.download=name;
  a.href=url;
  a.click();
  target.setTimeout(()=>target.URL.revokeObjectURL(url),30000);
}
export function printView(target,get,build=designReport){
  const box=get('paper'),frame=box.querySelector('iframe');
  function resize(){
    const {clientWidth:w,clientHeight:h}=box;
    if(!w||!h)return;
    const scale=Math.min(1,w/845);
    frame.style.cssText='width:'+Math.floor(w/scale)+'px;height:'+Math.floor(h/scale)+'px;transform:scale('+scale+')';
  }
  const observer=new target.ResizeObserver(resize);
  observer.observe(box);
  let loaded,token=0,ready,finishLoad;
  function clear(){
    token++;
    loaded=ready=null;
    finishLoad?.();
    finishLoad=frame.onload=null;
    frame.removeAttribute('srcdoc');
    box.hidden=true;
  }
  async function open(result) {
    box.hidden=false;
    resize();
    if(loaded===result)return ready;
    finishLoad?.();
    loaded=result;
    const stamp=++token;
    ready=(async()=>{
      const report=build(result);
      // A srcdoc frame inherits the local app's same-origin font policy.
      // Only the separately downloaded document should embed the font data.
      const html=await standaloneReport(report,{preview:true});
      if(stamp!==token)return null;
      await new Promise(resolve=>{
        finishLoad=frame.onload=resolve;
        frame.srcdoc=html;
      });
      if(stamp!==token)return null;
      finishLoad=frame.onload=null;
      const doc=frame.contentDocument;
      // Fragment links in srcdoc otherwise resolve against the application
      // URL and replace the report with the entire app in a sandbox.
      const follow=event=>{
        const href=event.target.closest?.('a[href^="#pj-"]')?.getAttribute('href');
        if(!href)return;
        event.preventDefault();
        const destination=doc.getElementById(href.slice(1));
        if(!destination)return;
        destination.setAttribute('tabindex','-1');
        destination.focus({preventScroll:true});
        destination.scrollIntoView({block:'start'});
      };
      if(html.includes('href="#pj-')){
        doc.addEventListener('click',follow);
        doc.addEventListener('auxclick',follow);
      }
      try{
        const faces=await Promise.all([400,700,800].map(w=>doc.fonts.load(w+' 12px "Nanum Gothic"','단비')));
        if(!faces.every(set=>set.some(face=>face.status==='loaded')))throw Error();
        await doc.fonts.ready;
      }catch{
        if(stamp!==token)return null;
        throw Error('단비 계산서 글꼴을 읽지 못했습니다. 연결을 확인하고 다시 시도하세요.');
      }
      if(stamp!==token)return null;
      const pages=[...doc.querySelectorAll('.page')];
      if(pages.length!==report.pages.length||pages.some(p=>{
        const bottom=p.querySelector('.pfoot').getBoundingClientRect().top;
        return p.getBoundingClientRect().height>1122.6||[...p.children].some(child=>
          !child.classList.contains('pfoot')&&child.getBoundingClientRect().bottom>bottom+1);
      }))throw Error('계산서 용지 범위를 넘었습니다. 부재명과 조합명 길이를 확인하세요.');
      return {asHtml:()=>standaloneReport(report),count:pages.length,print:()=>frame.contentWindow.print()};
    })().catch(error=>{
      if(stamp!==token)return null;
      loaded=ready=null;
      throw error;
    });
    return ready;
  }
  return {clear,open,dispose(){clear();observer.disconnect();}};
}
