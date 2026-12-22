import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { startServer } from '../../server/main.mjs';

// S-Structures only. Use installed local binaries, an empty state directory,
// an ephemeral loopback port, and isolated browser profiles for every run.
export async function browserSession(args = process.argv.slice(2)) {
  const [modulePath,executablePath,output] = args;
  if (!output || !modulePath || !executablePath) throw new Error('Specify local Playwright index.mjs, browser executable and a new output folder.');
  const { chromium } = await import(pathToFileURL(path.resolve(modulePath)).href);
  const out = path.resolve(output);
  fs.mkdirSync(out,{recursive:false});
  const state = fs.mkdtempSync(path.join(os.tmpdir(),'s-elastic-'));
  const errors=[], requests=[];
  let browser, app;
  async function close() {
    try { await browser?.close(); }
    finally {
      await app?.close?.();
      if (app?.server.listening) app.server.close();
      const parent=path.resolve(os.tmpdir());
      if (path.dirname(state)===parent && /^s-elastic-[a-z0-9]{6}$/i.test(path.basename(state)) && !fs.lstatSync(state).isSymbolicLink()) {
        fs.rmSync(state,{recursive:true,force:true});
      }
    }
  }
  try {
    app = await startServer({env:{},host:'127.0.0.1',stateRoot:state,configPath:path.join(state,'absent.json')});
    app.server.listen(0,'127.0.0.1');
    await once(app.server,'listening');
    const origin = 'http://127.0.0.1:'+app.server.address().port;
    browser = await chromium.launch({executablePath,headless:true,args:['--disable-background-networking']});
    function captureErrors(p) {
      p.on('pageerror',e=>errors.push(e.message.slice(0,160)));
      p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,190));});
      p.on('response',r=>{
        const u=new URL(r.url());
        if(r.status()>=400)errors.push([r.status(),u.pathname]);
        if(u.pathname.startsWith('/assets/fonts/danb/')) requests.push(u.pathname);
      });
    }
    async function open(viewport, options={}) {
      const page=await browser.newPage({viewport,acceptDownloads:true,serviceWorkers:'block',...options});
      page.setDefaultTimeout(35000);
      captureErrors(page);
      await page.route('**/*',r=>{
        if(r.request().url().startsWith(origin+'/')) return r.continue();
        errors.push('Blocked external request');
        return r.abort();
      });
      await page.goto(origin+'/index.html');
      await page.waitForFunction(()=>!!window.SStructuresAgent?.getElasticContext);
      return page;
    }
    return {browser,errors,requests,captureErrors,open,close,file:name=>path.join(out,name)};
  } catch (e) { await close(); throw e; }
}
