// DANB 1.8.0 Sync · reportKit / rep3 common print rules, isolated to the exported document.
export const printStyle = `:root{
  --bg:#f4f4f5; --panel:#ffffff; --ink:#18181b; --muted:#6b7280; --line:#e0e2e6;
  --acc:#18181b; --acc2:#3f3f46; --pos:#c02626; --neg:#2f5aa8; --warn:#8a6d1f; --warnbg:#faf6e8;
  --ok:#2f7d4f; --jng:#c02626; --jok:#1d4ed8; --jgr:var(--ok);
  --chip:#eeeef0; --mono:"Nanum Gothic","NanumGothic","Malgun Gothic",monospace; --monokr:var(--mono);
  --sans:"Nanum Gothic","NanumGothic","Malgun Gothic","Apple SD Gothic Neo",system-ui,sans-serif;
  --title:var(--sans);
}
*{box-sizing:border-box}
html,body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--sans);font-size:13.5px;line-height:1.45}
h1,h2,h3{margin:0;font-weight:700}
.page h1,.page h2,.page h3{font-family:var(--sans)}
table.t{border-collapse:collapse;width:100%;font-size:12.5px}
table.t th,table.t td{border-bottom:1px solid var(--line);padding:4px 6px;text-align:center;white-space:nowrap;vertical-align:middle;font-size:12.5px}
table.t th{background:#f4f4f5;color:var(--muted);font-weight:600;text-align:center}
table.t td:first-child,table.t th:first-child{text-align:center}
table.t td.num{font-family:var(--mono);font-size:12.5px}
table.t tr.hl td{background:#f0f0f2}
body.report-view #report{display:block;background:#9aa3b1;padding:20px 0}
.page{width:210mm;min-height:296mm;margin:0 auto 16px;background:#fff;padding:10mm 12mm 13mm;box-shadow:0 4px 20px rgba(0,0,0,.25);font-size:12px;line-height:1.5;position:relative;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page h2{font-size:15px;margin:16px 0 8px;padding:0 0 5px;border-bottom:2.5px solid #111;color:#111;font-weight:800;display:flex;align-items:baseline;gap:10px}
.page h2 .sn{font-size:15px;font-weight:900;color:#111;letter-spacing:1px}
.page h3{font-size:11.5px;margin:10px 0 4px;color:#111;font-weight:700}
.rhead{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:1px solid #999;padding-bottom:3px;font-size:10px;color:#555}
.rhead .meta.right{font-weight:700;color:#111}
.pfoot{position:absolute;left:14mm;right:14mm;bottom:8mm;font-size:10px;color:#555;display:flex;justify-content:space-between;border-top:1px solid #bbb;padding-top:4px}
.ptail{position:absolute;left:14mm;right:14mm;bottom:15mm;font-size:8.5px;color:#666;display:flex;justify-content:space-between;gap:10px;word-break:keep-all}
.ptail .r{color:#c9c9c9;font-size:7px;white-space:nowrap;align-self:flex-end}
.pfoot .r{font-weight:700;color:#111}.pfoot{display:grid;grid-template-columns:1fr auto 1fr;align-items:center}.pfoot .r{justify-self:end}.pfoot .c{text-align:center}.pfoot .brand{display:flex;align-items:center;gap:0}.pfoot .brand svg{flex:none;margin-right:4px}.pfoot .brand b{color:#666;letter-spacing:.14em;font-size:9px}.pfoot .brand small{color:#c4c4c4;font-size:7.5px;margin-left:8px;letter-spacing:.06em;white-space:nowrap}.pfoot .c{color:#333}
.rtitle{margin:7mm 0 4mm}
.rtitle .trow{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:10px}
.rtitle .t1{font-size:28px;font-weight:900;letter-spacing:2px;color:#111;line-height:1.1}
.rtitle .t1e{font-size:11px;letter-spacing:3px;color:#666;margin-top:4px}
.rtitle .t2{font-size:12px;color:#444;margin:6px 0 0}
.kbadge{border:2px solid #111;padding:6px 12px;font-weight:800;font-size:13px;border-radius:4px;margin-top:6px}
table.t.tb td.k{width:16%;background:#f3f4f6;color:#333}table.t.tb td.v{width:34%;text-align:left;font-weight:700;font-family:var(--sans)}.page table.t.tb td{font-size:11px;padding:6px 8px}
.kcards{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:6px 0 4px}.kcards.sub.n5{grid-template-columns:1fr 1fr 1fr 1.2fr 1.2fr}.kcards.sub{grid-template-columns:1fr 1fr 1fr 1.35fr 1.35fr 1.2fr;gap:4px;margin-top:4px}.kcards.sub .kc{padding:4px 8px;background:#fff;border-color:#e4e4e7}.kcards.sub .kc .k{font-size:9px;color:#777}.kcards.sub .kc .v{font-size:13px;font-weight:700;white-space:nowrap}.kcards.sub .kc .v small{font-size:9px}
.kcards.two{grid-template-columns:1fr 1fr}
.kc.big{background:#111;color:#fff;border-color:#111}.kc.big .k{color:#ccc}.kc.big .v{font-size:24px;color:#fff}.kc.big .v{font-size:28px}.kc.big .v small{color:#ccc}
.kc{border:1px solid #d4d4d8;border-radius:6px;padding:6px 10px;background:#fafafa}
.kc .k{font-size:10px;color:#555}.kc .v{font-size:16px;font-weight:800;font-family:var(--monokr);color:#111}.kc .v small{font-size:10px;color:#666;margin-left:4px;font-family:var(--sans)}
table.t.rep td.k{width:34%;color:#333} table.t.rep td.v{font-family:var(--monokr);font-weight:700;text-align:left;width:30%} table.t.rep td.n{color:#666;text-align:left;font-size:10px}#report.rep-open table.t.rep td.v,#report.rep-open table.t.rep td.n{white-space:normal;word-break:keep-all}
table.t.rep.tb td.v{font-family:var(--sans)}
table.t.rep2{font-size:11px} table.t.rep2 td.f{font-family:var(--mono);color:#444;text-align:left;font-size:10px}
table.t.rep2 th{background:#e8e9ec;color:#111;border-top:1px solid #777;border-bottom:1px solid #777}table.t.rep2 td{border-bottom:1px solid #d0d2d6}table.t tr.res td{background:#f0f0f2;font-weight:700;border-top:1.5px solid #111;border-bottom:1.5px solid #111}table.t.rep2 tr.res td.num{font-size:12.5px}table.t.rep2 tr.hl td{font-weight:700}
table.t.final td,table.t.final th{font-size:11px;padding:6px 8px}
.page .note{font-size:10px;color:#555;margin:4px 0 8px}.page .note,.page .notebox,.pfoot{word-break:keep-all}
.notebox{border:1.5px solid #111;padding:5px 10px;font-size:10px;margin-top:6px;background:#f4f4f5}
.page .fig2 svg{max-height:88mm}.page svg.fig{border:0;border-radius:0}.rbar .seg.rmode button{white-space:nowrap}
.page .notebox,.page .bigline{margin-top:4px}.page table,.page svg,.page .kcards,.page .fig2,.page .dsum,.page .cwrap{page-break-inside:avoid;break-inside:avoid}
.dsum{border:1.5px solid #111;border-radius:6px;padding:6px 10px;margin:6px 0 2px;display:grid;grid-template-columns:120px 1fr;gap:10px;align-items:center}
.dsum .dt{font-size:11px;font-weight:800;letter-spacing:.08em}.dsum .dt small{display:block;font-weight:500;letter-spacing:0;color:#666;font-size:9px;margin-top:2px}
.dsum .dg{display:grid;grid-template-columns:repeat(2,1fr);gap:2px 16px}.dsum .di{display:flex;justify-content:space-between;border-bottom:1px dotted #cfd1d5;padding:1px 0;font-size:10.5px;white-space:nowrap}.dsum .di .k{color:#444}.dsum .di .v{font-family:var(--monokr);font-weight:800;color:#111}.dsum .di .v.pos{color:var(--pos)}.dsum .di .v.neg{color:var(--neg)}
.rtitle .t1{font-size:20px}.rtitle .t1e{font-size:9px}.rtitle .t2{font-size:10.5px}
.page h2,.page h2 .sn,.page h2 .st{font-size:13px}
.page h3{font-size:10.5px}
.page table.t,.page table.t.rep2,.page table.t.rep2.wide,.page table.t.rep2.wide td,.page table.t.final td,.page table.t.final th,.page table.t.rep,.page table.t.mem th,.page table.t.mem td,.page table.t.apb th,.page table.t.apb td,.page table.t.rep2 tr.res td.num,.page table.t.rep2 td.num,.page table.t.final td.num.gov,.page table.t.final td:first-child{font-size:10.5px}
.page table.t.rep2 td.f,.page table.t.rep2.wide th,.page table.t.rep td.n,.page .note,.page .notebox,.page .hint,.rhead,.pfoot,.dsum .dt,.dsum .dt small,.page .kc .k,.page .kc .v small,.page .kcards.sub .kc .k,.page .kcards.sub .kc .v small,.page .ccap,.page .legend{font-size:9.5px}
.dsum .di .v{font-size:10.5px}.dsum .di .k{font-size:9px}
.page .kc.big .v{font-size:20px}.page .kcards.sub .kc .v{font-size:13px}.page .kc .v{font-size:13px}
#report.rep3 .page :where(*:not(svg,svg *,sub,sup,.pfoot,.pfoot *,.ptail,.ptail *)){font-size:10.5px}#report.rep3 .page .rtitle .t1{font-size:20px}#report.rep3 .page h2,#report.rep3 .page h2 .sn,#report.rep3 .page h2 .st{font-size:13px}#report.rep3 .page h2 .ref{font-size:10.5px}#report.rep3.rep-en .calcwrap .step{grid-template-columns:265px minmax(0,1fr) minmax(105px,max-content)}#report.rep3 .page table.t tr.gov td{border-top:2px solid #111;border-bottom:2px solid #111;font-weight:800}
@media print{ html[data-theme="dark"]{--jng:#c02626;--jok:#1d4ed8;--bg:#f4f4f5;--panel:#fff;--ink:#18181b;--muted:#6b7280;--line:#e0e2e6;--acc:#18181b;--acc2:#3f3f46;--pos:#c02626;--neg:#2f5aa8;--warn:#8a6d1f;--warnbg:#faf6e8;--ok:#2f7d4f;--chip:#eeeef0} html[data-theme="dark"] body{background:#fff;color:#18181b} html{background:#fff}    body.report-view{background:#fff} body.report-view #report{padding:0;background:#fff} .page{box-shadow:none;margin:0;page-break-after:always;break-after:page;width:210mm;height:295mm;min-height:0;box-sizing:border-box;padding:10mm 12mm 13mm;position:relative;overflow:visible}    .page:last-child{page-break-after:auto;break-after:auto} .page.apx,.page.apx .calcwrap,.page.apx .card{break-inside:auto;page-break-inside:auto} .pfoot{position:absolute;left:11mm;right:11mm;bottom:5mm;margin:0} .ptail{left:11mm;right:11mm;bottom:12mm} @page{size:A4;margin:0} .rbar,#toast,.modal,.pop{display:none !important} }
table.t.rep2.wide{font-size:10.5px;table-layout:fixed;width:100%}table.t.rep2.wide th,table.t.rep2.wide td{white-space:normal;padding:3px 3px;line-height:1.25}table.t.rep2.wide th{font-size:9.5px}.dsum .di .v{font-size:10.5px}
.rhead{visibility:hidden}
.page.sump .rtitle{margin:4mm 0 3mm}.page.sump h2{margin:7px 0 4px}
.page.sump table.t.rep td,.page.sump table.t.rep2 td,.page.sump table.t.final td,.page.sump table.t.rep2 td.num,.page.sump table.t.final td.num,.page.sump table.t.final td:first-child{font-size:11px;padding:3.5px 8px}
.page.sump table.t.rep td.n{font-size:9.5px}
.page.sump table.t.rep2 th{font-size:10.5px}
.page.sump .bc{grid-template-columns:1.15fr 1fr}
.page.sump .bc table.rep td{font-size:11px;padding:5px 8px}
.page.sump .bc table.rep td.k{white-space:normal;word-break:keep-all;line-height:1.25}
.page.sump .note{font-size:9.5px}
.page.sump .notebox{font-size:9.5px;padding:5px 9px;line-height:1.4}
.page table.t th,.page table.t td{border-left:1px solid #e5e8ec;vertical-align:middle}.page table.t.rep td.v{text-align:center}.page table.t th:first-child,.page table.t td:first-child{border-left:0}
.page h2{white-space:nowrap;overflow:hidden}.page h2 .ref{font-size:9.5px;font-weight:500;color:#666;margin-left:8px}
.page table.t,.page table.t.rep2,.page table.t.rep2.wide,.page table.t.final td,.page table.t.final th,.page table.t.rep{font-size:10.5px}
.page table.t.rep2 th,.page table.t.rep2 td{text-align:center;vertical-align:middle}.page table.t.rep2 td:first-child,.page table.t.rep2 th:first-child{text-align:center}
.page table.t.rep2 td.f{text-align:center;font-size:9.5px}.page table.t.rep2 tr.res td.num,.page table.t.rep2 td.num,.page table.t.final td.num.gov,.page table.t.final td:first-child{font-size:10.5px}.page table.t.rep2 tr.res td.num{font-size:12.5px}.page h3 .ref{font-size:9px;font-weight:500;color:#666;margin-left:8px}
.page table.t.rep2.wide th{font-size:9.5px}.page table.t.mem th,.page table.t.mem td{font-size:10.5px;padding:3px 3px}.page table.t.apb{width:100%;table-layout:fixed}.page table.t.apb th,.page table.t.apb td{padding:2px 3px;font-size:10.5px}.page .grid2{min-width:0}.page .grid2>*{min-width:0}.page table.t.rep2.wide th:first-child{width:13%}.page table.t.rep2.wide td{font-size:10.5px}
.page .note,.page .psum,.page .ccap{font-size:9.5px}.page .dsum .di{font-size:10.5px}
.page table.t.rep.wrap td.v,.page table.t.rep.wrap td.n{white-space:normal;word-break:keep-all}
.page .figs2{display:grid;grid-template-columns:1fr 1fr;gap:6px;align-items:start}.page .figs2 .fig2{margin:0}.page .figs2 .fig2 svg{max-height:66mm;width:100%;height:auto}
.page table.t td.ng,.page table.t td.ok{font-weight:800}.page table.t td.ok{color:#1d4ed8}.page table.t td.ng{color:#c02626}`;
