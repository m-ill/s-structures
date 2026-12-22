// Original DANB Nanum Gothic files. Fetched from packaged assets only on an
// explicit report request. Standalone exports embed both the fonts and OFL.
const faces = [
  ['400', new URL('../../../assets/fonts/danb/regular.woff2',import.meta.url),340688],
  ['700', new URL('../../../assets/fonts/danb/bold.woff2',import.meta.url),417252],
  ['800 900', new URL('../../../assets/fonts/danb/extra-bold.woff2',import.meta.url),376972],
];
const license = new URL('../../../assets/fonts/danb/OFL.txt', import.meta.url);

async function localBytes(url, maxBytes) {
  if (url.protocol === 'file:' && typeof process !== 'undefined' && process.versions?.node) {
    const fs = await import('node:fs/promises');
    const stat = await fs.stat(url);
    if (stat.size > maxBytes) throw new Error('REPORT_ASSET_TOO_LARGE');
    return new Uint8Array(await fs.readFile(url));
  }
  const res = await fetch(url, {redirect:'error', credentials:'same-origin', signal:AbortSignal.timeout(15000)});
  if (!res.ok || Number(res.headers.get('content-length')) > maxBytes) throw new Error('REPORT_ASSET_UNAVAILABLE');
  const reader = res.body.getReader(), data = new Uint8Array(maxBytes);
  let at = 0;
  for (;;) {
    const {done,value} = await reader.read();
    if (done) return data.subarray(0,at);
    if (at + value.length > maxBytes) {
      await reader.cancel();
      throw new Error('REPORT_ASSET_TOO_LARGE');
    }
    data.set(value,at);
    at += value.length;
  }
}
function base64(data) {
  let s = '';
  for (let i=0; i<data.length; i+=8192) s += String.fromCharCode(...data.subarray(i,i+8192));
  return btoa(s);
}
let pending;
export function previewFonts() {
  return faces.map(([weight,url]) =>
    "@font-face{font-family:'Nanum Gothic';font-style:normal;font-weight:"+weight+
    ";font-display:swap;src:url("+JSON.stringify(url.href)+") format('woff2')}").join('\n');
}
export function danbFonts() {
  return pending ||= Promise.all([
    localBytes(license, 8192).then(data => {
      const text = new TextDecoder().decode(data);
      if (!text.includes('SIL OPEN FONT LICENSE') || text.includes('<') || text.includes('-->')) throw new Error('REPORT_FONT_LICENSE_INVALID');
      return '<template id="font-license">' + text.replaceAll('&','&amp;') + '</template>';
    }),
    ...faces.map(async ([weight,url,length]) => {
      const data = await localBytes(url,length);
      if (data.length !== length || String.fromCharCode(...data.subarray(0,4)) !== 'wOF2') throw new Error('REPORT_FONT_INVALID');
      return "@font-face{font-family:'Nanum Gothic';font-style:normal;font-weight:"+weight+
        ";font-display:swap;src:url(data:font/woff2;base64,"+base64(data)+") format('woff2')}";
    }),
  ]).then(([notice,...rules]) => Object.freeze({notice, css:rules.join('\n')}))
    .catch(error => { pending = null; throw error; });
}
