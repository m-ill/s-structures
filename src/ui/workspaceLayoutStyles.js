// Responsive layer for the enhanced index. The no-script drawing fallback
// and its print layout remain independent.
export const layoutStyles = `
@media screen {
.ss-workspace {--ss-ink:#183957;--ss-border:#c9d7e4;--ss-blue:#054773;--ss-hover:#e9f3fd;}
.ss-workspace button,.ss-workspace select {cursor:pointer}
.ss-workspace :is(button,select,input,summary,a):focus-visible {outline:3px solid #4493d6;outline-offset:1px}
.ss-workspace #topbar {z-index:33;height:auto;min-height:50px;flex-wrap:nowrap;gap:5px;overflow:visible;padding:6px 12px;align-content:center}
.ss-workspace #topbar::after,.ss-workspace #topbar .tb-sep {display:none}
.ss-workspace #topbar > * {order:0;flex:none;min-width:0}
.ss-workspace #topbar .spacer {flex:1;min-width:0}
.ss-workspace #topbar .logo {margin:0 9px 0 4px;font-size:14px;letter-spacing:.25px}
.ss-workspace #topbar .tb-btn {padding:0 8px;display:inline-flex;align-items:center;justify-content:center;
 height:32px;min-height:32px;min-width:30px;border-radius:5px;font-size:13px}
.ss-workspace #topbar .mode {display:none!important}
.ss-workspace #topbar #menuBtn {font-size:17px}
.ss-workspace #topbar :is(.ss-pages,.ss-zoom,.ss-history) {display:flex;align-items:center;gap:0}
.ss-workspace #topbar .ss-pages {margin:0 6px}
.ss-workspace #pageInfo {min-width:42px;text-align:center;white-space:nowrap;font-size:12px}
.ss-workspace #topbar .ss-history button {font-size:17px}
.ss-workspace #topbar .ss-mode-tab {height:34px;min-height:34px;padding:0 10px;font-size:13px}
.ss-workspace #topbar .ss-mode-tab.active {color:#102c45;background:#ffb738;border-color:#ffb738}
.ss-workspace #topbar #ssPhase13WorkspaceOpen {height:32px;min-height:32px;padding:0 9px;font-size:12px}
.ss-workspace #topbar .ss-topbar-common {margin:0;max-width:none;min-height:32px;flex:none;width:auto}
.ss-workspace #topbar .ss-topbar-common .ss-ribbon-title,
.ss-workspace #topbar .ss-topbar-common .ss-ribbon-items > span:not([id]) {display:none}
.ss-workspace #topbar .ss-topbar-common :is(.ss-ribbon-items,.ss-ribbon-group){overflow:visible;min-height:32px;padding:0;flex-wrap:nowrap}
.ss-workspace #topbar .view-btn {flex:none;height:30px;min-height:30px;font-size:12px;padding:0 8px}
.ss-workspace #topbar #ssCommandSearch {display:inline-flex;align-items:center;gap:6px;border:1px solid #6994b8;
  background:rgba(255,255,255,.07);color:white;min-height:32px;padding:0 9px;border-radius:6px;font-size:12px;white-space:nowrap}
#ssCommandSearch kbd {font:11px system-ui;color:#cee4f6}
#ssCommandSearch svg {height:15px;width:15px}
.ss-workspace #topbar #ssCommandSearch:hover {background:#176598}
.ss-workspace #topbar :is(button,a):focus-visible {outline-color:#ffdf9b}
.ss-workspace #subbar:has(.ss-ux-ribbon-more[open]) {z-index:10000}
.ss-workspace #subbar {z-index:32;gap:6px;align-items:center;align-content:flex-start;flex-wrap:nowrap;
  min-height:46px;max-height:min(29dvh,205px);overflow:auto;padding:5px 12px;scrollbar-width:thin;
  border-bottom:1px solid var(--ss-border);box-shadow:0 2px 4px #1839570c}
.ss-workspace #ssNativeRibbon {flex:1 1 auto;min-width:0;width:auto}
.ss-workspace #ssNativeRibbon > .ss-ribbon-panel {min-height:34px;gap:6px}
.ss-workspace #ssNativeRibbon .ss-ribbon-group {gap:6px;min-height:34px;padding:1px 6px 1px 0}
.ss-workspace #ssNativeRibbon .ss-ribbon-items {row-gap:4px}
.ss-workspace #ssNativeRibbon .ss-ribbon-title {flex-basis:auto}
.ss-workspace #ssNativeRibbon [data-ss-ribbon-group="model-panel"] .ss-ribbon-title {display:none}
.ss-workspace #ssNativeRibbon .ss-ribbon-command,.ss-workspace #subbar .ss-canvas-actions button,
.ss-palette-link,.ss-workspace .ss-ux-ribbon-more>summary {
  display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--ss-border);border-radius:6px;
  padding:0 9px;height:32px;font:500 12px/1.3 system-ui,sans-serif;background:white;color:var(--ss-ink);white-space:nowrap}
.ss-workspace #ssNativeRibbon .ss-ribbon-command.active,
.ss-workspace #ssNativeRibbon .ss-elastic-run-all,
.ss-workspace #subbar .ss-canvas-actions button.on {background:var(--dku);color:#fff;border-color:var(--dku)}
.ss-workspace #ssNativeRibbon .ss-ribbon-command:hover:not(.active):not(.ss-elastic-run-all),
.ss-workspace .ss-ux-ribbon-more>summary:hover,.ss-workspace .ss-ux-ribbon-more[open]>summary,
.ss-workspace .ss-palette-link:hover {background:var(--ss-hover);color:var(--dku);border-color:#6595bf}
.ss-workspace #ssNativeRibbon .ss-elastic-workflow-step {padding:0 6px}
.ss-workspace #ssNativeRibbon [data-ss-action-proxy="mElasticReport"] {font-weight:650;color:#084c83;border-color:#7eabc9;background:#f0f7ff}
.ss-workspace .ss-canvas-actions {display:flex;flex:none;align-items:center;gap:4px;margin-left:auto}
.ss-workspace .ss-ux-ribbon-more>summary {gap:7px;list-style:none;cursor:pointer}
.ss-ux-ribbon-more>summary::-webkit-details-marker {display:none}
.ss-workspace .ss-ux-ribbon-more>summary::after {content:'';height:5px;width:5px;transform:rotate(45deg);border:solid currentColor;border-width:0 1.5px 1.5px 0;margin-bottom:3px}
.ss-workspace .ss-ux-ribbon-more[open]>summary::after {transform:rotate(225deg);margin:4px 0 0}
.ss-workspace .ss-ux-ribbon-more[hidden] {display:none}
.ss-workspace .ss-ux-ribbon-more[open]>.ss-ux-more-body {position:fixed;z-index:2;box-sizing:border-box;padding:14px;gap:9px;
  background:#fff;border:1px solid #b3c8dc;box-shadow:0 10px 28px #142f4b30;border-radius:9px;overflow:auto;overscroll-behavior:contain}
.ss-workspace #ssNativeRibbon .ss-ux-more-body .ss-ribbon-group {border:none;padding:0;max-width:100%;align-items:flex-start}
.ss-workspace #ssNativeRibbon .ss-ux-more-body .ss-ribbon-title {line-height:32px}
.ss-workspace .ss-ux-more-body .ss-work-hint {display:block;flex:1 0 100%;white-space:normal;line-height:1.55}
.ss-workspace .ss-ux-more-body .ss-ux-shortcuts {display:flex;gap:6px;flex-wrap:wrap;max-width:100%}
.ss-workspace .ss-layout-origin {display:none}
.ss-workspace #menuDrop {width:min(310px,calc(100vw - 16px));padding:8px;box-shadow:0 10px 30px #0c34552e;overscroll-behavior:contain}
.ss-workspace #menuDrop button {min-height:33px}
.ss-workspace #menuDrop .ss-credit {display:block;margin:9px 12px!important;color:#56718d!important}
.ss-workspace #ssReleaseStatus {display:block;white-space:normal;margin:4px 10px;padding:5px 0}
.ss-workspace #palette {flex:0 0 200px;scrollbar-width:thin;padding:10px;background:#f5f8fc;border-color:#cfdae5;overscroll-behavior:contain}
.ss-workspace #palette #palCollapse {position:sticky;top:-10px;z-index:3;background:white;color:#365574;box-shadow:0 2px 6px #12365109}
.ss-workspace #palette h4 {margin-top:9px;color:#476786}
.ss-workspace #palette .tool-btn {display:flex;align-items:center;gap:8px;margin:1px 0;padding:6px 9px;min-height:32px;font-size:13px;line-height:1.35}
.ss-workspace #palette .ic {width:18px;margin:0;text-align:center}
.ss-workspace #palette .tool-btn.active {background:#084e84}
.ss-workspace #palette select {max-width:100%}
.ss-workspace #canvasWrap {min-width:0;min-height:0}
/* The native canvas uses its actual client box for both projection and picks. */
.ss-workspace:not(.ss-model-only) #main {box-sizing:border-box;
 padding-left:var(--ss-panel-left,0px);padding-right:var(--ss-panel-right,0px)}
.ss-workspace #canvasWrap #paletteToggle {display:none!important}
.ss-workspace #canvasWrap #quickBar {left:12px;transform:none;width:max-content;max-width:calc(100% - 158px);overflow:auto;scrollbar-width:thin}
.ss-workspace #canvasWrap #quickBar button {flex:none}
.ss-workspace:not([data-ss-active-mode="modeling"]) #canvasWrap #quickBar {display:none!important}
.ss-workspace #canvasWrap #playerBar {left:50%;max-width:calc(100% - 18px)}
.ss-workspace:has(#ssDesignInputStale:not([hidden])) #canvasWrap #statusChip {display:none!important}
.ss-workspace #canvasWrap #statusChip {max-width:calc(100% - 24px);overflow:hidden;text-overflow:ellipsis}
@media (max-width:1330px) {
 .ss-workspace #topbar .logo {display:none}
 .ss-workspace #topbar .ss-mode-tab {padding:0 8px}
 .ss-workspace #topbar kbd {display:none}
 .ss-workspace #topbar .ss-pages {margin:0}
}
@media (max-width:1140px) {
 .ss-workspace #topbar {flex-wrap:wrap;padding:5px 9px;gap:4px}
 .ss-workspace #topbar::after {content:"";display:block;order:1;flex:0 0 100%;height:0}
 .ss-workspace #topbar :is(.ss-pages,.ss-zoom,.ss-topbar-common) {order:2}
 .ss-workspace #topbar .ss-topbar-common {margin-left:auto}
 .ss-workspace #topbar .ss-mode-tab {padding:0 7px}
 .ss-workspace #subbar {gap:5px;padding:5px 9px}
 .ss-workspace #ssNativeRibbon .ss-ribbon-title {display:none}
 .ss-workspace #ssNativeRibbon .ss-ribbon-command,.ss-workspace .ss-ux-ribbon-more>summary {padding:0 7px}
}
@media (max-width:900px) {
 .ss-workspace .ss-work-window .ss-ux-nav {flex-wrap:nowrap;overflow-x:auto;align-items:center;gap:5px;scrollbar-width:thin;padding:6px 10px}
 .ss-workspace .ss-work-window .ss-ux-nav button {flex:none;white-space:nowrap}
 .ss-workspace .ss-work-window .ss-work-header h2 {min-width:0;flex:1;line-height:1.25}
 .ss-workspace .ss-work-window .ss-work-header button {flex:none}
 .ss-workspace .ss-work-window .ss-work-footer {gap:5px;padding:6px 10px;max-height:24%;overflow:auto;flex-wrap:wrap}
 .ss-workspace .ss-work-window .ss-work-footer button {padding:5px 7px;white-space:nowrap}
}
@media (max-width:810px) {
 .ss-workspace #topbar #ssCommandSearch span {display:none}
 .ss-workspace #subbar {flex-wrap:wrap}
 .ss-workspace #ssNativeRibbon {flex:1 1 auto}
 .ss-workspace #subbar .ss-canvas-actions {margin-left:0}
}
@media (max-width:740px) {
 .ss-workspace #topbar {padding:5px 8px;gap:4px 3px}
 .ss-workspace #topbar::after,.ss-workspace #topbar .ss-zoom {display:none}
 .ss-workspace #topbar .logo {display:none}
 .ss-workspace #topbar .spacer {display:block;flex:1}
 .ss-workspace #topbar #ssModeTabs {order:1;display:grid;width:100%;grid-template-columns:.84fr 1.24fr 1fr 1fr;gap:3px}
 .ss-workspace #topbar .ss-mode-tab {padding:0 2px;font-size:clamp(11px,3.1vw,13px)}
 .ss-workspace #topbar .ss-pages,.ss-workspace #topbar .ss-topbar-common {order:2;min-height:30px}
 .ss-workspace #topbar .tb-btn {min-width:29px;padding:0 6px}
 .ss-workspace #topbar .view-btn {padding:0 6px}
 .ss-workspace #topbar #ssPhase13WorkspaceOpen {padding:0 8px}
 .ss-workspace #subbar {max-height:clamp(78px,25dvh,168px);padding:5px 8px}
 .ss-workspace #ssNativeRibbon > .ss-ribbon-panel {gap:5px}
 .ss-workspace #ssNativeRibbon .ss-ribbon-group {border:none;gap:3px;padding:0}
 .ss-workspace #ssNativeRibbon .ss-ribbon-items {gap:4px}
 .ss-workspace #subbar .ss-canvas-actions {margin-left:0}
 .ss-workspace #palette {position:absolute;z-index:34;inset:0 auto 0 0;width:min(250px,80vw);box-shadow:8px 0 25px #16395026}
 .ss-workspace #palette .tool-btn {min-height:39px}
 .ss-workspace #canvasWrap #navCluster {right:8px;gap:4px}
 .ss-workspace #canvasWrap .nav-btn {width:38px;height:38px;font-size:16px;box-shadow:0 2px 8px #193a571f}
 .ss-workspace #canvasWrap #quickBar {bottom:9px;left:8px;max-width:calc(100% - 16px);gap:2px;padding:4px}
 .ss-workspace #canvasWrap .qb-btn {width:clamp(30px,10vw,40px);height:35px;padding:0}
 .ss-workspace #canvasWrap #playerToggle {right:8px;bottom:63px;padding:7px 10px;font-size:12px}
 .ss-workspace #canvasWrap #playerBar {bottom:8px;width:min(480px,calc(100% - 16px));padding:6px;gap:4px}
 .ss-workspace #canvasWrap #playerBar button {flex:none}
 .ss-workspace #canvasWrap #playerBar #plInfo {min-width:0;width:clamp(82px,27vw,115px);font-size:11px;line-height:13px;white-space:normal;word-break:keep-all;overflow-wrap:anywhere}
 .ss-workspace #canvasWrap #playerBar input {min-width:36px;flex:1 1 0}
 .ss-workspace #canvasWrap #propPanel {max-width:calc(100% - 18px);max-height:calc(100% - 18px)}
 .ss-workspace #canvasWrap #statusChip {font-size:11px;left:8px;word-break:keep-all}
}
.ss-workspace #ssElasticWorkflow,.ss-workspace #ssAnalysisCenter {overscroll-behavior:contain;scrollbar-width:thin;max-height:calc(100dvh - 16px)}
.ss-workspace #ssElasticWorkflow .ss-ew-header,.ss-workspace #ssAnalysisCenter .ss-ac-header {position:sticky;top:-10px;
 background:#f8fbfd;z-index:4;padding:8px 0;border-bottom:1px solid #d6e2eb}
.ss-workspace #ssElasticWorkflow .ss-ew-footer {z-index:3}
.ss-workspace #ssElasticWorkflow .ss-ew-nav {display:grid;grid-template-columns:repeat(auto-fit,minmax(62px,1fr));gap:4px;overflow:visible}
.ss-workspace #ssElasticWorkflow .ss-ew-nav-step {font-size:11px;min-height:31px;padding:0 2px}
.ss-workspace #ssAnalysisCenter {font:12px/1.5 system-ui,sans-serif}
.ss-workspace #ssAnalysisCenter .ss-ac-toolbar {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;margin:12px 0}
.ss-workspace #ssAnalysisCenter #ssAcKind {grid-column:1/3}
.ss-workspace #ssAnalysisCenter :is(.ss-ac-toolbar button,.ss-ac-run,select,.ss-ac-result>button,.ss-ac-job button) {
  appearance:auto;min-height:33px;min-width:0;max-width:100%;padding:3px 6px;background:white;color:#143d60;
  border:1px solid var(--ss-border);border-radius:5px;font:500 12px/1.3 system-ui}
.ss-workspace #ssAnalysisCenter .ss-ac-toolbar button:is(#ssAcAdd,#ssAcRunAll):enabled,
.ss-workspace #ssAnalysisCenter button.ss-ac-run:enabled {color:white;background:#07598f;border-color:#07598f}
.ss-workspace #ssAnalysisCenter #ssAcDelete:enabled {color:#9d3020}
.ss-workspace #ssAnalysisCenter button:disabled {background:#f1f4f7;color:#71859a;cursor:not-allowed}
.ss-workspace #ssAnalysisCenter :is(.ss-ac-compute,.ss-ac-item) {border-radius:6px}
.ss-workspace #ssAnalysisCenter .ss-ac-compute-segments button {min-height:34px;font:500 12px system-ui}
.ss-workspace #ssAnalysisCenter .ss-ac-item.active {background:#eaf4ff}
.ss-workspace #ssAnalysisCenter .ss-ac-name {cursor:pointer;font-weight:600}
.ss-workspace #ssAnalysisCenter .ss-ac-field {min-width:0}
.ss-workspace #ssAnalysisCenter .ss-ac-field input {min-height:32px}
.ss-workspace #ssAnalysisCenter .ss-ac-input-error {position:sticky;bottom:0;z-index:2;overflow-wrap:anywhere;background:#fff1ee;padding:9px;color:#8d2016;border-left:3px solid #ba3b22}
.ss-workspace #ssAnalysisCenter [aria-invalid="true"] {border-color:#ba3b22}
.ss-workspace #ssAnalysisCenter :is(.ss-ac-empty,.ss-ac-note) {overflow-wrap:anywhere}
.ss-workspace #ssAnalysisCenter .ss-ac-empty {background:#e9f3fc;color:#204c71;border-radius:6px;padding:11px}
.ss-workspace #ssAnalysisCenter:not(:has(.ss-ac-item)) :is(#ssAcSettings,#ssAcResult,#ssResultSwitch) {display:none}
.ss-workspace #ssAnalysisCenter .ss-ac-item:has(.ss-ac-run:disabled) .ss-ac-name {color:#57728c}
.ss-workspace #ssAnalysisCenter :is(textarea,input,select) {scroll-margin-block:58px}
.ss-workspace #ssAnalysisCenter :is(td,pre) {overflow-wrap:anywhere;white-space:pre-wrap}
.ss-workspace #ssElasticWorkflow .ss-ew-header h2,.ss-workspace #ssAnalysisCenter .ss-ac-header h2 {line-height:1.3}
.ss-workspace :is(#ssEwClose,#ssAcClose) {min-height:32px;min-width:46px}
@media (max-width:740px),(max-height:530px) {
 .ss-workspace :is(#ssElasticWorkflow,#ssAnalysisCenter) {top:8px!important;bottom:auto!important;
   left:8px!important;right:auto!important;height:calc(100dvh - 16px)!important;
   width:min(540px,calc(100vw - 16px))!important;min-height:0!important;min-width:0!important}
 .ss-workspace :is(#ssElasticWorkflow,#ssAnalysisCenter) .ss-floating-resize {display:none}
 .ss-workspace #ssAnalysisCenter :is(input,select,textarea) {max-width:100%;min-width:0}
}
/* Reserve the touch controls' own space. The canvas and pointer conversion
   still use the wrapper's client box, so drawing, hit tests and fit agree. */
@media (min-width:741px) and (max-width:1024px), (min-width:741px) and (pointer:coarse) {
 .ss-workspace #canvasWrap {margin:48px 0 64px;overflow:visible}
 .ss-workspace #canvasWrap #navCluster {flex-direction:row;top:-43px;bottom:auto;right:8px;gap:6px}
 .ss-workspace #canvasWrap .nav-btn {width:38px;height:38px;font-size:16px}
 .ss-workspace #canvasWrap #statusChip {top:-43px;max-width:calc(100% - 240px);white-space:normal;line-height:15px;padding:3px 9px}
 .ss-workspace #canvasWrap #quickBar {left:8px;bottom:-58px;padding:4px 6px;gap:3px;max-width:calc(100% - 133px)}
 .ss-workspace #canvasWrap .qb-btn {width:clamp(40px,5vw,45px);height:42px}
 .ss-workspace #canvasWrap #playerToggle {bottom:-52px}
 .ss-workspace #canvasWrap #playerBar {bottom:-56px}
}
@media (max-width:519px) and (min-height:531px) {
 /* Four rows of elastic controls, including the load selector, fit above the canvas. */
 .ss-workspace[data-ss-active-mode="elastic"] #subbar {max-height:168px}
}
@media (max-width:740px) and (min-height:531px) {
 .ss-workspace #canvasWrap {margin:43px 0 51px;overflow:visible}
 .ss-workspace[data-ss-active-mode="modeling"] #canvasWrap,
 .ss-workspace #canvasWrap:has(#playerBar[style*="flex"]) {margin-bottom:105px}
 .ss-workspace #canvasWrap #statusChip {top:-39px;max-width:calc(100% - 16px);white-space:normal;line-height:14px;padding:2px 7px}
 .ss-workspace #canvasWrap #navCluster {left:8px;right:auto;bottom:-44px;flex-direction:row}
 .ss-workspace #canvasWrap #playerToggle {bottom:-43px;min-height:36px}
 .ss-workspace #canvasWrap #quickBar {bottom:-98px}
 .ss-workspace #canvasWrap #playerBar {bottom:-99px}
}
@media (max-height:530px) {
 .ss-workspace #subbar {max-height:78px}
}
@media (max-height:530px) and (min-width:741px) and (max-width:1024px) {
 .ss-workspace #canvasWrap {margin:40px 0 46px}
 .ss-workspace #canvasWrap #statusChip {top:-39px;padding:2px 7px}
 .ss-workspace #canvasWrap #navCluster {top:-36px;gap:5px}
 .ss-workspace #canvasWrap .nav-btn {width:32px;height:32px}
 .ss-workspace #canvasWrap #quickBar {bottom:-43px;padding:2px 5px}
 .ss-workspace #canvasWrap .qb-btn {height:34px}
 .ss-workspace #canvasWrap #playerBar {bottom:-43px;padding:3px 7px}
 .ss-workspace #canvasWrap #playerToggle {bottom:-40px;padding:9px 12px}
}
@media (max-height:530px) and (max-width:740px) {
 .ss-workspace #topbar {padding-block:3px;gap:2px}
 .ss-workspace #topbar #ssModeTabs {width:auto;flex:1;min-width:238px}
 .ss-workspace #topbar .ss-mode-tab {font-size:11px}
 .ss-workspace #subbar {max-height:clamp(43px,calc(100dvh - 266px),78px)}
 .ss-workspace #canvasWrap {margin:40px 0 46px;overflow:visible}
 .ss-workspace #canvasWrap #navCluster {flex-direction:row;top:-36px;right:6px;bottom:auto}
 .ss-workspace #canvasWrap .nav-btn {width:32px;height:32px}
 .ss-workspace #canvasWrap #statusChip {top:-38px;max-width:calc(100% - 202px);white-space:normal;line-height:14px;padding:2px 6px}
 .ss-workspace #canvasWrap #quickBar {bottom:-43px;max-width:calc(100% - 118px);padding:2px 4px}
 .ss-workspace #canvasWrap #playerBar {bottom:-43px;padding:3px 6px}
 .ss-workspace #canvasWrap #playerToggle {bottom:-40px;min-height:34px}
}
.ss-workspace.ss-model-only #main #canvasWrap {margin:0;overflow:hidden}
}
`;


export const commandStyles = `
#ssWebMcpStatus {max-width:100%;border-top:1px solid #d8e2ed;padding-top:8px;overflow-wrap:anywhere;color:#476584}
#ssCommandDialog {box-sizing:border-box;width:min(540px,94vw);max-height:86dvh;overflow:hidden;padding:0;border:1px solid #cfdeeb;
  border-radius:12px;background:white;box-shadow:0 20px 70px #122d4945;color:#163859;font:14px/1.5 system-ui,sans-serif;margin:auto}
#ssCommandDialog::backdrop,#ssElasticDesk::backdrop {background:#0b223f48}
#ssCommandDialog>div:first-child {display:flex;gap:8px;padding:12px;border-bottom:1px solid #dde6ef}
#ssCommandDialog input {min-width:0;flex:1;font:inherit;padding:9px;border:1px solid #88a9c8;border-radius:6px}
#ssCommandDialog button {border:none;background:white;padding:9px;border-radius:6px;color:inherit;font:inherit}
#ssToolMatches {padding:6px;max-height:clamp(68px,calc(83dvh - 130px),408px);overflow:auto;overscroll-behavior:contain}
#ssToolMatches button {display:flex;padding:12px;width:100%;align-items:center;justify-content:space-between;gap:12px}
#ssToolMatches [aria-selected=true] {background:#e8f2fc;color:#053f70;font-weight:650}
#ssToolMatches small,#ssCommandDialog p {font-size:12px;color:#516b84;font-weight:400}
#ssCommandDialog p {margin:0;padding:10px 17px;border-top:1px solid #dde6ef;white-space:pre-wrap}
#ssCommandDialog button:hover {background:#f0f6fc}
`;
