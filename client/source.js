/* Built with dictionaries and the matching Remote descriptor by build-client.mjs. */
window.__ModuleLoader__.load({
  id: 'dsh-plugin-dreaming',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef, useCallback } = React;
    const dictionaries = /*__LOCALES__*/ {};
    const contribution = /*__PROTOCOL__*/ {};
    const NS = 'dreaming.memory';
    const PANEL = 'dreaming-memory';
    const categories = ['procedure', 'decision', 'preference', 'fact', 'pitfall'];
    const levels = [1, 2, 3, 4, 5];
    const statuses = ['supported', 'uncertain', 'stale'];
    const css = `
.dreaming-page{
  --dreaming-badge-size:calc(var(--dsw-font-xxxs-11-font-size) + var(--dsh-content-font-delta,0px));
  --dreaming-small-size:calc(var(--dsw-font-xxs-12-font-size) + var(--dsh-content-font-delta,0px));
  --dreaming-intro-size:calc(var(--dsw-font-xs-13-font-size) + var(--dsh-content-font-delta,0px));
  --dreaming-body-size:calc(var(--dsw-font-s-14-font-size) + var(--dsh-content-font-delta,0px));
  --dreaming-title-size:calc(var(--dsw-font-l-20-font-size) + var(--dsh-content-font-delta,0px));
  /* rc.5's m-18 resolves to 16px; section headings sit two pixels below the page title. */
  --dreaming-heading-size:max(calc(var(--dsw-font-m-18-font-size) + var(--dsh-content-font-delta,0px)),calc(var(--dreaming-title-size) - 2px));
  height:100%;width:100%;min-width:0;min-height:0;overflow:auto;box-sizing:border-box;container-type:inline-size;padding:0 clamp(14px,3vw,42px);color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);font-size:var(--dreaming-body-size);line-height:1.55;}
.dreaming-column{width:100%;max-width:1080px;margin-inline:auto;padding-bottom:36px}
[data-platform="darwin"] .dreaming-top{padding-top:calc(28px + var(--dsh-frame-top-clearance,0px));}
.dreaming-page *{box-sizing:border-box}.dreaming-page h1,.dreaming-page h2,.dreaming-page h3,.dreaming-page p{margin:0}
.dreaming-page h1{font-size:var(--dreaming-title-size);font-weight:500;line-height:1.4}.dreaming-page h2{font-size:var(--dreaming-heading-size);font-weight:600;line-height:1.45}.dreaming-page h3{font-size:var(--dreaming-body-size);font-weight:600}
.dreaming-top,.dreaming-actions,.dreaming-row,.dreaming-tags,.dreaming-tabs{display:flex;align-items:center;gap:10px}.dreaming-top{justify-content:space-between;align-items:center;flex-wrap:wrap;gap:18px;margin-bottom:20px;padding-top:28px}
.dreaming-muted{color:var(--dsw-alias-label-secondary)}.dreaming-small{font-size:var(--dreaming-small-size)}.dreaming-page .dreaming-subtitle{font-size:var(--dreaming-intro-size);line-height:calc(var(--dsw-font-xs-13-line-height) + var(--dsh-content-font-delta,0px));margin-top:4px;max-width:630px}
.dreaming-page button,.dreaming-page input,.dreaming-page select{font:inherit;color:inherit;line-height:1.4}.dreaming-page button{cursor:pointer}.dreaming-page button:disabled{cursor:default;opacity:.5}
.dreaming-page button:focus-visible,.dreaming-page input:focus-visible,.dreaming-page select:focus-visible,.dreaming-page a:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
.dreaming-button{border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-base);padding:8px 13px;white-space:nowrap;min-height:36px}
.dreaming-button.primary{background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);border-color:transparent}
.dreaming-page .dreaming-button.primary:disabled{background:var(--dsw-alias-button-primary-dimmed);color:var(--dsw-alias-label-secondary);opacity:1}.dreaming-button.danger{color:var(--dsw-alias-state-error-primary)}
.dreaming-field{display:grid;gap:6px}.dreaming-select,.dreaming-search{border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-base);padding:9px 12px;min-width:0;max-width:100%;min-height:39px}.dreaming-select option{background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary)}
.dreaming-actions{flex-wrap:wrap;min-width:0}.dreaming-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:0 0 22px}.dreaming-stat{border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);padding:14px 17px;background:var(--dsw-alias-card-fill)}.dreaming-stat strong{display:block;font-size:var(--dreaming-title-size);line-height:1.3;font-weight:600;margin:3px 0}.dreaming-stat span{font-size:var(--dreaming-small-size);color:var(--dsw-alias-label-secondary)}
.dreaming-tabs{flex-wrap:wrap;border-bottom:0.5px solid var(--dsw-alias-border-l2);margin-bottom:18px}.dreaming-tab{border:0;background:transparent;padding:9px 0 12px;color:var(--dsw-alias-label-secondary)!important;border-bottom:2px solid transparent}.dreaming-tab[aria-pressed="true"]{font-weight:600}
.dreaming-workspace{display:grid;grid-template-columns:minmax(270px,.85fr) minmax(300px,1.25fr);gap:20px;align-items:start}.dreaming-list{display:grid;gap:8px;max-height:65vh;overflow:auto;padding:3px}
.dreaming-card{text-align:left;display:grid;gap:8px;width:100%;padding:15px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-card-fill)}@media(hover:hover){
  .dreaming-button:not(.primary):hover:not(:disabled),.dreaming-tab:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
  .dreaming-button.primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}
  .dreaming-card:hover{background:var(--dsw-alias-card-fill-hover)}
}
.dreaming-card[aria-pressed="true"],.dreaming-card:has(input:checked){border-color:var(--dsw-alias-border-selected);background:var(--dsw-alias-bg-module-platform)}.dreaming-card-title{font-weight:600;overflow-wrap:anywhere}.dreaming-preview{font-size:var(--dreaming-small-size);color:var(--dsw-alias-label-secondary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.dreaming-tags{gap:6px;flex-wrap:wrap}.dreaming-badge{font-size:var(--dreaming-badge-size);font-weight:500;border-radius:var(--dsw-radius-xs);padding:2px 7px;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary)}.dreaming-badge.supported{color:var(--dsw-alias-state-success-primary)}.dreaming-badge.uncertain{color:var(--dsw-alias-state-warn-primary)}.dreaming-badge.stale{text-decoration:line-through}
.dreaming-switch{appearance:none;flex:none;width:36px;height:22px;border:0.5px solid var(--dsw-alias-label-secondary);border-radius:var(--dsw-radius-xl);background:var(--dsw-alias-bg-module-platform);margin:0;cursor:pointer}.dreaming-switch:before{content:"";display:block;width:14px;height:14px;margin:3px;border-radius:50%;background:var(--dsw-alias-label-secondary)}.dreaming-switch:checked{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}.dreaming-switch:checked:before{transform:translateX(14px);background:var(--dsw-alias-bg-base)}.dreaming-switch:disabled{opacity:.55;cursor:default}
@media(forced-colors:active){.dreaming-switch{appearance:auto}.dreaming-switch:before{display:none}}
.dreaming-empty{padding:42px 22px;text-align:center;border:0.5px dashed var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);color:var(--dsw-alias-label-secondary)}.dreaming-empty strong{display:block;color:var(--dsw-alias-label-primary);margin-bottom:8px}.dreaming-empty svg{margin-bottom:12px}.dreaming-message{padding:12px 15px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-module-platform);margin-bottom:14px;overflow-wrap:anywhere}.dreaming-error{color:var(--dsw-alias-state-error-primary)}.dreaming-confirm{margin-top:15px;padding:15px;border:0.5px solid var(--dsw-alias-state-warn-primary);border-radius:var(--dsw-radius-md)}.dreaming-confirm .dreaming-actions{margin-top:12px}.dreaming-history{display:grid;gap:10px}.dreaming-history-row{display:flex;align-items:center;gap:18px;justify-content:space-between;padding:16px 20px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md)}.dreaming-history-row strong{font-size:var(--dreaming-body-size)}.dreaming-history-row .dreaming-muted{margin-top:3px}.dreaming-caption{margin:14px 0!important}.dreaming-spin{display:inline-block;animation:dreaming-pulse 1.4s ease-in-out infinite}@keyframes dreaming-pulse{50%{opacity:.4}}@media(prefers-reduced-motion:reduce){.dreaming-spin{animation:none}}@container(max-width:720px){.dreaming-workspace{grid-template-columns:1fr}.dreaming-list{max-height:380px}.dreaming-stats{gap:8px}.dreaming-stat{padding:12px}.dreaming-top .dreaming-actions{flex-wrap:wrap}}@container(max-width:480px){.dreaming-stats{grid-template-columns:repeat(2,1fr)}.dreaming-history-row{align-items:flex-start;flex-wrap:wrap}}
.dreaming-progress,.dreaming-turn-session{font-variant-numeric:tabular-nums}
.dreaming-progress .dreaming-row,.dreaming-turn-session .dreaming-row{justify-content:space-between;flex-wrap:wrap;gap:4px 14px}
.dreaming-progress progress{display:block;width:100%;height:10px;margin:7px 0;accent-color:var(--accent)}
.dreaming-progress[data-stage=failed] progress{accent-color:var(--dsw-alias-state-error-primary)}
.dreaming-progress[data-stage=cancelled] progress{accent-color:var(--quiet)}
.dreaming-turn-session{border:1px solid var(--line);border-radius:var(--dsw-radius-md);margin-bottom:12px;overflow:hidden}
.dreaming-turn-session summary,.dreaming-message summary{cursor:pointer}
.dreaming-turn-session>summary{padding:10px 14px;background:var(--wash)}
.dreaming-turn-session>summary .dreaming-row{display:inline-flex;width:calc(100% - 24px);vertical-align:top}
.dreaming-turn-session .dreaming-count{white-space:nowrap;color:var(--accent)}
.dreaming-turns,.dreaming-stage-log{list-style:none;margin:0;padding:0;overflow-wrap:anywhere}
.dreaming-turns>li{border-top:1px solid var(--line)}
.dreaming-turn-line{display:grid;grid-template-columns:86px minmax(0,1fr) auto;gap:4px 12px;align-items:baseline;font-size:var(--dreaming-intro-size);padding:10px 14px}
.dreaming-turn-line strong{display:flex;align-items:center;gap:10px;font-weight:500}
.dreaming-turn-line strong:before{content:'';width:5px;height:5px;border:solid transparent;border-width:0 1.5px 1.5px 0;transform:rotate(-45deg)}
summary.dreaming-turn-line strong:before{border-color:var(--quiet)}
details[open]>summary.dreaming-turn-line strong:before{transform:rotate(45deg)}
summary.dreaming-turn-line:hover{background:var(--wash)}
.dreaming-turn-line .dreaming-badge{white-space:nowrap}
.dreaming-turn-line[data-stage=extracted] .dreaming-badge{color:var(--dsw-alias-state-success-primary)}
.dreaming-turn-line[data-stage=failed] .dreaming-badge{color:var(--dsw-alias-state-error-primary)}
.dreaming-turn-line:is([data-stage=extract],[data-stage=read],[data-stage=reextract]) .dreaming-badge{background:var(--wash);color:var(--accent)}
.dreaming-turns .dreaming-stage-log{color:var(--quiet);margin:0 14px 10px 112px}
.dreaming-stage-log li{display:flex;gap:12px;margin:6px 0;font-size:var(--dreaming-small-size)}
.dreaming-stage-log time{font-variant-numeric:tabular-nums;color:var(--quiet);flex:none}
@container(max-width:600px){
  .dreaming-turn-line{grid-template-columns:1fr auto}
  .dreaming-turn-line .dreaming-muted{grid-row:2;grid-column:1/-1}
  .dreaming-turns .dreaming-stage-log{margin-left:14px}
}
.dreaming-version{font-size:var(--dreaming-small-size);color:var(--dsw-alias-label-secondary);white-space:nowrap}
.dreaming-update{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;border-color:var(--dsw-alias-brand-primary)}.dreaming-update>div{min-width:0}.dreaming-update p{margin-top:4px!important}.dreaming-update .dreaming-actions{margin-left:auto}.dreaming-update a{text-decoration:none;display:inline-flex;align-items:center}.dreaming-update-note{overflow-wrap:anywhere;margin-bottom:12px!important}
.dreaming-page{
  --ink:var(--dsw-alias-label-primary);
  --quiet:var(--dsw-alias-label-secondary);
  --paper:var(--dsw-alias-bg-base);
  --line:var(--dsw-alias-border-l2);
  --accent:color-mix(in srgb,#4174df 76%,var(--ink));
  --wash:color-mix(in srgb,var(--accent) 8%,var(--paper));
  overflow-wrap:anywhere;accent-color:var(--accent)
}
.dreaming-page svg{flex:none}
.dreaming-page .dreaming-button,.dreaming-tab,.dreaming-link,.dreaming-state,.dreaming-tier-label{
  display:inline-flex;align-items:center;justify-content:center;gap:6px
}
.dreaming-page [hidden]{display:none}
.dreaming-page .dreaming-link{background:none;border:0;padding:2px 0;color:var(--accent)}
.dreaming-link:hover,.dreaming-link[aria-pressed=true]{text-decoration:underline;text-underline-offset:4px}
.dreaming-logo{display:grid;place-items:center;flex:none;width:44px;height:44px;border-radius:14px;background:#182a43;color:#f5d68b}
.dreaming-title{gap:14px;flex:1 1 300px}
.dreaming-top .dreaming-actions{gap:8px}
.dreaming-project{
  display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 20px;
  padding:10px 14px;border:0.5px solid var(--line);border-radius:var(--dsw-radius-md);margin-bottom:12px;
  background:color-mix(in srgb,var(--ink) 3%,var(--paper))
}
.dreaming-project label{flex:1 1 260px;min-width:0}
.dreaming-project label span{white-space:nowrap}
.dreaming-project .dreaming-select{flex:1;background:transparent;border:none;min-height:28px;padding:3px;font-weight:500;cursor:pointer;text-overflow:ellipsis}
.dreaming-project .dreaming-tags{gap:6px 16px}
.dreaming-project .dreaming-link{color:var(--quiet)}
.dreaming-state:before{content:'';width:6px;height:6px;border-radius:50%;background:var(--quiet)}
.dreaming-state.supported:before{background:var(--dsw-alias-state-success-primary)}
.dreaming-state.uncertain:before{background:var(--dsw-alias-state-warn-primary)}
.dreaming-tabs{gap:0 clamp(12px,3cqw,30px)}
.dreaming-tab{padding-inline:2px}
.dreaming-tab[aria-pressed=true]{border-color:var(--accent);color:var(--accent)!important}
.dreaming-levels{margin-bottom:18px}
.dreaming-level-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;margin-bottom:9px}
.dreaming-page [data-level="1"]{--tone:color-mix(in srgb,#9764de 74%,var(--ink))}
.dreaming-page [data-level="2"]{--tone:var(--accent)}
.dreaming-page [data-level="3"]{--tone:color-mix(in srgb,#0a9e88 70%,var(--ink))}
.dreaming-page [data-level="4"]{--tone:color-mix(in srgb,#c08232 72%,var(--ink))}
.dreaming-page [data-level="5"]{--tone:color-mix(in srgb,#8090a8 70%,var(--ink))}
.dreaming-page .dreaming-tier{
  display:flex;align-items:center;justify-content:space-between;gap:6px;padding:13px 11px;
  border:1px solid var(--line);border-radius:var(--dsw-radius-md);background:var(--paper);
  font-size:var(--dreaming-intro-size);font-weight:500
}
.dreaming-tier-label{justify-content:flex-start;text-align:left}
.dreaming-tier strong{font-size:var(--dreaming-heading-size);font-variant-numeric:tabular-nums}
.dreaming-page .dreaming-tier[aria-pressed=true],.dreaming-tier:hover,.dreaming-button[aria-expanded=true]{
  background:var(--wash);border-color:var(--accent)
}
.dreaming-page .dreaming-tier[aria-pressed=true]{box-shadow:inset 0 0 0 .5px var(--accent)}
.dreaming-code,.dreaming-badge[data-level]{
  display:inline-flex;justify-content:center;align-items:center;color:var(--tone,var(--accent));
  background:color-mix(in srgb,currentColor 12%,var(--paper));font-size:var(--dreaming-small-size);font-weight:600
}
.dreaming-code{flex:none;min-width:28px;height:22px;padding:0 5px;border-radius:6px}
.dreaming-browser,.dreaming-reader,.dreaming-field,.dreaming-group>*{min-width:0}
.dreaming-browser{position:sticky;top:12px}
.dreaming-browser:only-child{grid-column:1/-1}
.dreaming-query{flex:1;min-width:0;display:flex;align-items:center;position:relative}
.dreaming-query svg{position:absolute;left:11px;color:var(--quiet)}
.dreaming-query .dreaming-search{width:100%;padding-left:34px;font-size:var(--dreaming-intro-size)}
.dreaming-filters{display:grid;gap:10px;margin-top:10px;font-size:var(--dreaming-intro-size)}
.dreaming-filters .dreaming-row>*{flex:1;min-width:0}
.dreaming-filters label{display:flex;align-items:center;gap:5px}
.dreaming-list-meta{display:flex;gap:8px;align-items:center;justify-content:space-between;margin:9px 0}
.dreaming-browser .dreaming-list{position:relative;margin:0 -3px;max-height:min(68vh,760px)}
.dreaming-browser .dreaming-card{gap:7px;padding:13px 14px}
.dreaming-browser .dreaming-card[aria-pressed=true]{border-color:color-mix(in srgb,var(--accent) 62%,var(--line));background:var(--wash)}
.dreaming-browser .dreaming-tags{gap:4px 10px;font-size:var(--dreaming-badge-size)}
.dreaming-browser .dreaming-row{gap:8px}
.dreaming-browser .dreaming-preview{line-height:1.6}
.dreaming-card-title{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.dreaming-count{margin-inline-start:auto}
.dreaming-page .dreaming-back{display:none;scroll-margin-top:12px}
.dreaming-detail{border:0.5px solid var(--line);border-radius:var(--dsw-radius-lg);padding:clamp(14px,2.4cqw,24px);overflow-wrap:anywhere}
.dreaming-detail h2{margin:12px 0 4px}
.dreaming-summary{margin-top:16px;padding:12px 15px;border-radius:var(--dsw-radius-sm);background:var(--wash)}
.dreaming-summary h3{color:var(--accent);font-size:var(--dreaming-small-size)}
.dreaming-summary p,.dreaming-evidence p,.dreaming-group p{margin-top:4px;line-height:1.65}
.dreaming-content{white-space:pre-wrap;line-height:1.8;margin:16px 0!important}
.dreaming-controls{margin:20px 0;padding:0 14px;background:var(--dsw-alias-bg-module-platform);border-radius:var(--dsw-radius-md)}
.dreaming-controls>p{padding:14px 0}
.dreaming-controls .dreaming-select{flex:none;font-size:var(--dreaming-intro-size)}
.dreaming-access{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 0;cursor:pointer}
.dreaming-access:not(:first-child),.dreaming-group,.dreaming-detail-footer{border-top:.5px solid var(--line)}
.dreaming-access strong,.dreaming-access small{display:block}
.dreaming-access small{font-size:var(--dreaming-small-size);margin-top:3px;color:var(--quiet)}
.dreaming-controls .dreaming-confirm{margin:0 0 10px}
.dreaming-source{margin-top:14px;padding-left:14px;border-left:2px solid var(--line)}
.dreaming-source blockquote{margin:6px 0;white-space:pre-wrap;line-height:1.7}
.dreaming-source code{font-size:var(--dreaming-badge-size)}
.dreaming-detail-footer{display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap;margin-top:22px;padding-top:14px}
.dreaming-settings{padding-top:4px}
.dreaming-settings .dreaming-subtitle{margin-bottom:18px}
.dreaming-group{display:grid;grid-template-columns:1fr 2fr;gap:clamp(20px,6cqw,70px);padding:20px 0}
.dreaming-number-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.dreaming-number-grid .dreaming-field{grid-template-rows:1fr auto auto;align-items:end;font-size:var(--dreaming-intro-size)}
.dreaming-number-grid input{width:100%;font-variant-numeric:tabular-nums}
.dreaming-number-grid input[aria-invalid=true]{border-color:var(--dsw-alias-state-error-primary)}
.dreaming-effort{justify-content:space-between;padding-bottom:14px}
.dreaming-effort select{min-width:35%}
.dreaming-settings code{display:block;padding:10px 12px;background:var(--dsw-alias-bg-module-platform);border-radius:var(--dsw-radius-sm);font-size:var(--dreaming-small-size)}
.dreaming-save{position:sticky;bottom:0;justify-content:flex-end;padding:14px 0;border-top:0.5px solid var(--line);background:var(--paper)}
.dreaming-save span{margin-inline-end:auto}
@container(max-width:880px){
  .dreaming-level-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
  .dreaming-page .dreaming-tier{padding:9px}
}
@container(max-width:720px){
  .dreaming-browser{position:static}
  .dreaming-browser .dreaming-list{max-height:42vh}
  .dreaming-page .dreaming-back{display:inline-flex;margin-bottom:10px}
  .dreaming-group{grid-template-columns:1fr;gap:12px}
  .dreaming-top{gap:12px;margin-bottom:14px}
  .dreaming-title{flex-basis:100%}
}
@container(max-width:520px){
  .dreaming-level-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .dreaming-title .dreaming-subtitle{display:none}
  .dreaming-tab{padding:8px 0;font-size:var(--dreaming-intro-size)!important}
  .dreaming-tab svg{display:none}
  .dreaming-project{padding:8px 10px}
  .dreaming-project .dreaming-tags{gap:5px 10px}
  .dreaming-controls label:has(select){flex-direction:column;align-items:stretch}
  .dreaming-top .dreaming-button{padding:7px 9px}
}
@container(max-width:360px){
  .dreaming-number-grid{grid-template-columns:1fr}
  .dreaming-tier-label{flex-wrap:wrap}
  .dreaming-filters .dreaming-row{display:grid;gap:6px}
  .dreaming-top .dreaming-version{display:none}
}
`;
    function Icon({ size = 20 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M9 4a3 3 0 0 0-5 2.2 3.8 3.8 0 0 0-1 6.9A4 4 0 0 0 7 19a3 3 0 0 0 5 1 3 3 0 0 0 5-1 4 4 0 0 0 4-5.9 3.8 3.8 0 0 0-1-6.9A3 3 0 0 0 15 4' }),
        h('path', { d: 'M12 4v16M8 8c-2 0-3 2-2 4m12 0c1-2 0-4-2-4M7 15c2 0 3 1 3 3m7-3c-2 0-3 1-3 3' }));
    }
    function summaryOf(fact) {
      if (fact.summary) return fact.summary;
      const [sentence] = fact.content.trim().split(/(?<=[。！？])|(?<=[.!?])\s+|[\r\n]+/u, 1);
      const chars = Array.from(sentence);
      return chars.length <= 160 ? sentence : chars.slice(0, 159).join('').trimEnd() + '…';
    }
    function UsageStats({ usage, t }) {
      const [session, setSession] = useState('');
      const groups = usage?.groups ?? [];
      const ids = [...new Set(groups.flatMap(group => group.sessionIds))].sort();
      const selected = session && ids.includes(session) ? session : '';
      const rows = selected ? groups.filter(group => group.sessionIds.length === 1 && group.sessionIds[0] === selected) : groups;
      const fields = ['calls', 'unknownCalls', 'promptTokens', 'completionTokens', 'totalTokens', 'cachedTokens', 'reasoningTokens'];
      const totals = Object.fromEntries(fields.map(field => [field, rows.reduce((sum, row) => sum + row[field], 0)]));
      const parts = selected ? [
        { label: t('usage.promptTokens'), value: totals.promptTokens },
        { label: t('usage.completionTokens'), value: totals.completionTokens },
      ] : rows.map(row => ({ label: row.sessionIds.length === 1 ? row.sessionIds[0] : t('usage.shared') + ' · ' + row.sessionIds.join(', '), value: row.totalTokens }));
      const colors = ['chart-messages', 'state-success-primary', 'chart-tools', 'state-warn-primary', 'chart-system', 'state-error-primary'].map(token => `var(--dsw-alias-${token})`);
      const sum = parts.reduce((value, part) => value + part.value, 0);
      let offset = 0;
      const segments = parts.map((part, i) => { const start = offset; offset += sum ? part.value / sum * 100 : 0; return `${colors[i % colors.length]} ${start}% ${offset}%`; });
      return h('section', null,
        h('label', { className: 'dreaming-field' }, t('usage.scope'),
          h('select', { className: 'dreaming-select', value: selected, onChange: event => setSession(event.target.value) },
            h('option', { value: '' }, t('usage.project')), ...ids.map(id => h('option', { key: id, value: id }, id)))),
        h('p', { className: 'dreaming-muted dreaming-caption' }, t('usage.hint')),
        h('div', { className: 'dreaming-stats' }, ...fields.map(field => h('div', { className: 'dreaming-stat', key: field }, h('span', null, t('usage.' + field)), h('strong', null, totals[field].toLocaleString())))),
        !totals.calls && h('p', { className: 'dreaming-empty' }, t('usage.empty')),
        sum > 0 && h('div', { className: 'dreaming-row', style: { flexWrap: 'wrap', alignItems: 'flex-start' } },
          h('div', { role: 'img', 'aria-label': t('usage.chart'), style: { width: 180, height: 180, flexShrink: 0, borderRadius: '50%', background: segments.length === 1 ? colors[0] : `conic-gradient(${segments.join(',')})` } }),
          h('ul', { style: { overflowWrap: 'anywhere', flex: 1, minWidth: 200 } }, ...parts.map((part, i) => h('li', { key: i },
            h('span', { 'aria-hidden': true, style: { display: 'inline-block', width: 10, height: 10, marginRight: 8, background: colors[i % colors.length] } }),
            `${part.label}: ${part.value.toLocaleString()} (${(part.value / sum * 100).toFixed(1)}%)`)))))
    }
    function summarizeRun(log) {
      const latest = log.entries.at(-1);
      const stopped = ['failed', 'cancelled'].includes(latest?.stage);
      const groups = new Map();
      const stages = [];
      for (const turn of log.turns) {
        if (!groups.has(turn.session)) groups.set(turn.session, new Map());
        groups.get(turn.session).set(turn.turn, { ...turn, entries: [] });
      }
      for (const entry of log.entries) {
        const target = entry.target;
        if (target) groups.get(target.session)?.get(target.turn)?.entries.push(entry);
        else stages.push(entry);
      }
      let completed = 0, total = 0;
      const sessions = Array.from(groups, ([session, items]) => {
        const turns = [...items.values()].sort((a, b) => a.turn - b.turn);
        let count = 0;
        for (const turn of turns) {
          turn.stage = turn.entries.at(-1)?.stage ?? 'queued';
          if (turn.stage === 'extracted') count++;
          else if (stopped && turn.stage !== 'failed') turn.stage = 'cancelled';
        }
        completed += count;
        total += turns.length;
        return { session, turns, completed: count };
      });
      return { latest, sessions, stages, completed, total };
    }
    function RunProgress({ log, last, t }) {
      const { latest, completed, total = 0, stages } = log ?? {};
      const stage = latest?.stage ?? last?.stage;
      const finished = stage === 'done' || stage === 'unchanged';
      const stopped = stage === 'failed' || stage === 'cancelled';
      // Reserve the last 10% for the final batch. Intermediate reviews must not fill the bar.
      let value = stopped ? 0 : undefined;
      if (finished) value = 100;
      else if (total) {
        value = 90 * completed / total;
        const phase = stopped ? stages.at(-2)?.stage : stage;
        if (completed === total && phase === 'review') value = 95;
        if (completed === total && phase === 'publish') value = 98;
      }
      let status = stage ? 'runStage.' + stage : 'running';
      if (finished && last?.stage === 'unchanged') status = 'runStage.unchanged';
      if (latest && !finished && !stopped) status = 'stage.' + (stage === 'extracted' && completed < total ? 'extract' : stage);
      return h('div', { className: 'dreaming-progress', 'data-stage': stage },
        h('div', { className: 'dreaming-row', role: 'status' },
          h('strong', { className: stage === 'failed' ? 'dreaming-error' : '' }, t(status)),
          total > 0 && h('span', { className: 'dreaming-small' }, `${t('extractedTurns')} ${completed} / ${total}`)),
        h('progress', { max: 100, value, 'aria-label': t('runLog') }));
    }
    function StageLog({ entries, t }) {
      return h('ol', { className: 'dreaming-stage-log' }, entries.map((entry, i) => h('li', { key: i },
        h('time', { dateTime: entry.at }, new Date(entry.at).toLocaleTimeString()),
        h('span', null, [t('stage.' + entry.stage), entry.index && `${entry.index}/${entry.total}`, ...(entry.skippedItems || [])].filter(Boolean).join(' · ')))));
    }
    function RunLog({ log, t }) {
      function renderTurn(turn) {
        const hasHistory = turn.entries.length > 0;
        const line = h(hasHistory ? 'summary' : 'div', {
          className: 'dreaming-turn-line', 'data-stage': turn.stage, title: hasHistory ? t('stageLog') : undefined,
        }, h('strong', null, 'Turn ' + turn.turn),
          h('span', { className: 'dreaming-muted' }, turn.preview),
          h('span', { className: 'dreaming-badge' }, t('stage.' + turn.stage)));
        return h('li', { key: turn.turn }, hasHistory
          ? h('details', null, line, h(StageLog, { entries: turn.entries, t })) : line);
      }
      return h('section', { className: 'dreaming-run-log', 'aria-label': t('runLog') },
        log?.latest ? h(React.Fragment, null,
          log.sessions.map(({ session, turns, completed }) => h('details', { className: 'dreaming-turn-session', key: session, open: true },
            h('summary', null, h('span', { className: 'dreaming-row' }, h('strong', null, session),
              h('span', { className: 'dreaming-count dreaming-small' }, `${t('extractedTurns')} ${completed} / ${turns.length}`))),
            h('ol', { className: 'dreaming-turns' }, turns.map(renderTurn)))),
          h('h3', null, t('stageLog')),
          h(StageLog, { entries: log.stages, t }))
        : h('p', { className: 'dreaming-muted' }, t(log === undefined ? 'loading' : 'noRunLog')));
    }
    function SessionPicker({ project, call, t, onCancel, onStart, disabled }) {
      const [items, setItems] = useState(null);
      const [chosen, setChosen] = useState([]);
      const [error, setError] = useState('');
      const [retry, setRetry] = useState(0);
      const [estimate, setEstimate] = useState(null);
      useEffect(() => {
        if (!chosen.length) return;
        const controller = new AbortController();
        const timer = setTimeout(async () => {
          try {
            const tokens = await call('estimateTokens', { projectRoot: project, sessionIds: chosen }, controller.signal);
            if (!controller.signal.aborted) setEstimate({ chosen, tokens });
          } catch (error) {
            if (!controller.signal.aborted) setEstimate({ chosen, error: error.message || String(error) });
          }
        }, 200);
        return () => { clearTimeout(timer); controller.abort(); };
      }, [project, chosen, call]);
      useEffect(() => {
        let active = true;
        setItems(null); setChosen([]); setError('');
        call('conversations', { projectRoot: project }).then(value => { if (active) setItems(value); }, error => { if (active) setError(error.message || String(error)); });
        return () => { active = false; };
      }, [project, call, retry]);
      return h('section', { className: 'dreaming-message', 'aria-label': t('selectConversations') },
        h('h2', null, t('selectConversations')),
        h('p', { className: 'dreaming-muted dreaming-caption' }, t('selectionHint')),
        error && h('div', { role: 'alert' }, error, h('button', { type: 'button', className: 'dreaming-button', onClick: () => setRetry(value => value + 1) }, t('refresh'))),
        !items && !error && h('p', { role: 'status' }, t('loading')),
        items && h(React.Fragment, null,
          h('div', { className: 'dreaming-actions' },
            h('button', { type: 'button', className: 'dreaming-button', disabled: disabled || !items.length, onClick: () => setChosen(items.map(item => item.id)) }, t('selectAll')),
            h('button', { type: 'button', className: 'dreaming-button', disabled: disabled || !chosen.length, onClick: () => setChosen([]) }, t('clearSelection')),
            h('span', { role: 'status' }, `${t('selectedCount')}: ${chosen.length} / ${items.length}`)),
          chosen.length > 0 && h('p', { role: 'status', className: 'dreaming-muted' },
            t('estimateLabel'), ' · ', estimate?.chosen !== chosen ? t('loading') :
              estimate.error ? estimate.error : '≈ ' + estimate.tokens.toLocaleString() + ' tokens'),
          !items.length && h('p', { className: 'dreaming-empty' }, t('noConversations')),
          h('div', { className: 'dreaming-list', style: { marginTop: 12 } }, ...items.map(item => h('label', { key: item.id, className: 'dreaming-card' },
            h('span', null, h('input', { type: 'checkbox', disabled, checked: chosen.includes(item.id), onChange: event => setChosen(previous => event.target.checked ? [...previous, item.id] : previous.filter(id => id !== item.id)) }), ' ', item.id),
            h('span', { className: 'dreaming-small dreaming-muted' }, new Date(item.createdAt).toLocaleString()))))),
        h('div', { className: 'dreaming-actions', style: { marginTop: 16 } },
          h('button', { type: 'button', className: 'dreaming-button', onClick: onCancel }, t('cancel')),
          h('button', { type: 'button', className: 'dreaming-button primary', disabled: disabled || !chosen.length, onClick: () => onStart(chosen) }, t('confirmRun'))));
    }
    const paths = {
      memories: 'M3 5h5v15H3z M8 5h5v15H8z M14 6l4-1 4 14-4 1z M4 9h8',
      wiki: 'M12 6c-3-2-6-2-10-1v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1v14',
      runLog: 'M3 12h4l3-9 4 18 3-9h4',
      usage: 'M4 3v17h17 M9 15V9m5 6V4m5 11v-4',
      history: 'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2',
      settings: 'M3 7h3m6 0h9M3 17h9m6 0h3 M6 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0M12 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
      layers: 'M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5',
      project: 'M3 5h7l2 3h9v11H3z',
      refresh: 'M20 10a8 8 0 1 0 0 5M20 4v6h-6',
      dream: 'M19 14A9 9 0 0 1 10 4a9 9 0 1 0 9 10z M18 2v6m-3-3h6',
      search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0z M15 15l6 6',
      filters: 'M3 5h18M6 12h12M9 19h6',
      evidence: 'M4 5h6v8l-4 6H4l3-6H4zM14 5h6v8l-4 6h-2l3-6h-3z',
      back: 'M10 5l-7 7 7 7M4 12h17',
    };
    function Glyph({ name, size = 16 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: paths[name] }));
    }
    function LevelBar({ matches, value, onChange, t }) {
      const counts = [matches.length, 0, 0, 0, 0, 0];
      for (const f of matches) counts[f.level]++;
      return h('section', { className: 'dreaming-levels', 'aria-label': t('levelFilter') },
        h('div', { className: 'dreaming-level-grid' }, [0, ...levels].map(level => {
          const name = level ? t('level.' + level) : t('allLevels');
          return h('button', { type: 'button', key: level, className: 'dreaming-tier', 'data-level': level,
            title: t(level ? 'levelHint.' + level : 'levelOverview'), 'aria-pressed': level === value,
            onClick: () => onChange(level) },
            h('span', { className: 'dreaming-tier-label' },
              h('span', { className: 'dreaming-code' }, level ? 'L' + level : h(Glyph, { name: 'layers' })),
              name.replace(/^L[1-5] /, '')),
            h('strong', null, counts[level]));
        })),
        h('p', { className: 'dreaming-small dreaming-muted' }, t(value ? 'levelHint.' + value : 'levelOverview')));
    }
    function matchMemories(all, hidden, { pausedOnly, category, status, query }) {
      const needle = query.trim().toLowerCase();
      return all.filter(f =>
        (!pausedOnly || hidden.has(f.id)) &&
        (category === 'all' || f.category === category) &&
        (status === 'all' || (status === 'active' ? f.status !== 'stale' : f.status === status)) &&
        (!needle || [f.title, f.summary, f.content, ...f.sources.map(s => s.quote)].join('\n').toLowerCase().includes(needle))
      ).sort((a,b) => a.level - b.level || b.updatedAt.localeCompare(a.updatedAt));
    }
    function MemoryLibrary({ all, hidden, filters, setFilters, selected, onSelect, t, formatDate, renderDetail, empty }) {
      const { query, level, category, status, pausedOnly } = filters;
      const [expanded, setExpanded] = useState(category !== 'all' || pausedOnly);
      const matches = matchMemories(all, hidden, filters);
      const filtered = level ? matches.filter(f => f.level === level) : matches;
      const fact = filtered.find(f => f.id === selected) || filtered[0];
      const filterCount = Number(category !== 'all') + Number(status !== 'active') + Number(pausedOnly);
      const update = changes => setFilters({ ...filters, ...changes });
      const list = useRef(null);
      const detail = useRef(null);
      useEffect(() => {
        const container = list.current;
        if (!container) return;
        const current = container.querySelector('[aria-pressed="true"]');
        container.scrollTop = current ? current.offsetTop - 3 : 0;
      }, [filters]);
      function select(f) {
        onSelect(f.id);
        if (detail.current?.offsetWidth) {
          detail.current.focus({ preventScroll: true });
          detail.current.scrollIntoView({ block: 'start' });
        } else if (detail.current?.parentElement.getBoundingClientRect().top < 0) {
          detail.current.parentElement.scrollIntoView({ block: 'start' });
        }
      }
      const dropdown = (key, value, values, label) => h('select', {
        className: 'dreaming-select', value, 'aria-label': t(key + 'Filter'), onChange: e => update({ [key]: e.target.value }),
      }, values.map(option => h('option', { key: option, value: option }, label(option))));
      return h(React.Fragment, null,
        h(LevelBar, { matches, value: level, onChange: level => update({ level }), t }),
        h('div', { className: 'dreaming-workspace' },
          h('div', { className: 'dreaming-browser' },
            h('div', { className: 'dreaming-row' },
              h('label', { className: 'dreaming-query' }, h(Glyph, { name: 'search' }),
                h('input', { type: 'search', className: 'dreaming-search', value: query, onChange: e => update({ query: e.target.value }), placeholder: t('searchShort'), title: t('search'), 'aria-label': t('search') })),
              h('button', { type: 'button', className: 'dreaming-button', 'aria-expanded': expanded, onClick: () => setExpanded(!expanded) },
                h(Glyph, { name: 'filters' }), t('filters'), filterCount > 0 && ' · ' + filterCount)),
            expanded && h('div', { className: 'dreaming-filters' },
              h('div', { className: 'dreaming-row' },
                dropdown('category', category, ['all', ...categories], c => t(c === 'all' ? 'allCategories' : 'category.' + c)),
                dropdown('status', status, ['active', 'all', ...statuses], s => t('status.' + s))),
              h('label', null, h('input', { type: 'checkbox', checked: pausedOnly, onChange: e => update({ pausedOnly: e.target.checked }) }), t('pausedOnly'))),
            h('div', { className: 'dreaming-list-meta dreaming-small dreaming-muted' },
              h('span', { 'aria-live': 'polite' }, filtered.length + ' ' + t(filtered.length === 1 ? 'oneResult' : 'results')),
              (level || query || filterCount) ? h('button', { type: 'button', className: 'dreaming-link', onClick: () => setFilters(defaultFilters) }, t('resetFilters')) : null),
            filtered.length ? h('div', { ref: list, className: 'dreaming-list', 'aria-label': t('memories') }, ...filtered.map(f =>
              h('button', { type: 'button', key: f.id, className: 'dreaming-card', 'aria-pressed': f.id === fact.id, onClick: () => select(f) },
                h('span', { className: 'dreaming-row' },
                  h('span', { className: 'dreaming-code', 'data-level': f.level, title: t('level.' + f.level) }, 'L' + f.level),
                  h('span', { className: 'dreaming-card-title' }, f.title)),
                h('span', { className: 'dreaming-preview' }, summaryOf(f)),
                h('span', { className: 'dreaming-tags dreaming-small dreaming-muted' },
                  h('span', { className: 'dreaming-state ' + f.status }, t('status.' + f.status)),
                  hidden.has(f.id) && h('span', { className: 'dreaming-badge' }, t('paused')),
                  t('category.' + f.category),
                  h('span', { className: 'dreaming-count' }, f.inherited ? t('shared') : f.sources.length + ' ' + t(f.sources.length === 1 ? 'oneSource' : 'sources')),
                  h('time', { title: formatDate(f.updatedAt) }, new Date(f.updatedAt).toLocaleDateString())))))
              : empty(t(all.length ? 'noMatches' : 'noMemories'), t(all.length ? 'adjustFilters' : 'firstDream'))),
          fact && h('div', { className: 'dreaming-reader' },
            h('button', { type: 'button', className: 'dreaming-link dreaming-back', ref: detail,
              onClick: () => {
                const card = list.current?.querySelector('[aria-pressed="true"]');
                card?.focus({ preventScroll: true });
                card?.scrollIntoView({ block: 'center' });
              } },
              h(Glyph, { name: 'back' }), t('backToList')),
            renderDetail(fact))));
    }
    const defaultFilters = { query: '', level: 0, category: 'all', status: 'active', pausedOnly: false };
    function RunSettings({ settings, t, disabled, onSave, storageDirectory }) {
      const [draft, setDraft] = useState(settings);
      useEffect(() => { setDraft(settings); }, [JSON.stringify(settings)]);
      const dirty = Object.keys(settings).some(key => settings[key] !== draft[key]);
      const minimum = Number(draft.maxProposalChars) + 1001;
      const invalid = draft.maxProposalChars !== '' && draft.maxInputChars !== '' && draft.maxInputChars < minimum;
      const update = (key, value) => setDraft(previous => ({ ...previous, [key]: value }));
      const number = (key, min, max) => h('label', { className: 'dreaming-field' },
        t('setting.' + key),
        h('input', { name: key, type: 'number', className: 'dreaming-search', required: true, min, max, step: 1, disabled, value: draft[key],
          'aria-invalid': key === 'maxInputChars' && invalid, 'aria-describedby': key === 'maxInputChars' && invalid ? 'dreaming-budget-error' : undefined,
          onChange: event => update(key, event.target.value === '' ? '' : Number(event.target.value)) }),
        h('span', { className: 'dreaming-small dreaming-muted' }, min.toLocaleString() + ' – ' + max.toLocaleString()));
      const group = (title, hint, ...children) => h('section', { className: 'dreaming-group' },
        h('div', null, h('h3', null, t(title)), hint && h('p', { className: 'dreaming-muted dreaming-small' }, t(hint))),
        h('div', null, ...children));
      return h('form', { className: 'dreaming-settings', onSubmit: event => {
        event.preventDefault();
        if (dirty && !invalid && !disabled) onSave(draft);
      } },
        h('h2', null, t('settings')),
        h('p', { className: 'dreaming-muted dreaming-subtitle' }, t('settingsHint')),
        group('execution', 'executionHint',
          h('div', { className: 'dreaming-number-grid' },
            number('turnConcurrency', 1, 16), number('runTimeoutSeconds', 1, 3600),
            number('maxSessionsPerRun', 1, 1000), number('maxEventsPerRun', 1, 100000))),
        group('budget', 'budgetHint',
          h('div', { className: 'dreaming-number-grid' }, number('maxInputChars', 4000, 1000000), number('maxProposalChars', 500, 200000)),
          invalid && h('p', { className: 'dreaming-error dreaming-small', role: 'alert', id: 'dreaming-budget-error' }, t('budgetError') + ' ' + minimum.toLocaleString())),
        group('review', null,
          h('label', { className: 'dreaming-row dreaming-effort' }, t('setting.reasoningEffort'),
            h('select', { className: 'dreaming-select', value: draft.reasoningEffort, disabled,
              onChange: event => update('reasoningEffort', event.target.value) },
            ...['off', 'low', 'high', 'max'].map(value => h('option', { key: value, value }, t('effort.' + value))))),
          ...['verify', 'allowImageReview'].map(key => h('label', { key, className: 'dreaming-access' },
            h('span', null, t('setting.' + key), h('small', null, t(key === 'verify' ? 'verifyHint' : 'imageHint'))),
            h('input', { type: 'checkbox', role: 'switch', className: 'dreaming-switch', disabled, checked: draft[key], onChange: event => update(key, event.target.checked) })))),
        storageDirectory && group('storage', 'backupFolder', h('code', null, storageDirectory)),
        h('div', { className: 'dreaming-actions dreaming-save' },
          dirty && h('span', { className: 'dreaming-muted dreaming-small', role: 'status' }, t('unsaved')),
          dirty && h('button', { type: 'button', className: 'dreaming-button', disabled, onClick: () => setDraft(settings) }, t('discardEdits')),
          h('button', { type: 'submit', className: 'dreaming-button primary', disabled: disabled || !dirty || invalid }, t('saveSettings'))));
    }
    function RunOutcome({ result, t }) {
      const total = result.created + result.updated + result.retired;
      const summary = total
        ? `${t('runChanges')} ${total} · ${t('created')} ${result.created} · ${t('updated')} ${result.updated} · ${t('retired')} ${result.retired}`
        : t('noRunChanges');
      return h('div', { role: 'status', className: 'dreaming-small' }, summary, result.deferred && ` · ${t('selectionDeferred')}`);
    }
    function Page({ t, api }) {
      const [problems, setProblems] = useState([]);
      const [turnLog, setTurnLog] = useState(undefined);
      const [connectionError, setConnectionError] = useState('');
      const [projects, setProjects] = useState(null);
      const [project, setProject] = useState('');
      const [snapshot, setSnapshot] = useState(null);
      const [selected, setSelected] = useState('');
      const [filters, setFilters] = useState(defaultFilters);
      const [pageId, setPageId] = useState('');
      const [tab, setTab] = useState('memories');
      const [loading, setLoading] = useState(false);
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState('');
      const [wikiError, setWikiError] = useState('');
      const [actionNotice, setNotice] = useState(null);
      const [confirmation, setConfirmation] = useState(null);
      const [choosingSessions, setChoosingSessions] = useState(false);
      const [update, setUpdate] = useState(null);
      const [updateBusy, setUpdateBusy] = useState(false);
      const [updateDismissed, setUpdateDismissed] = useState(false);
      const alive = useRef(true);
      const version = useRef(0);
      const translate = useRef(t);
      translate.current = t;
      const currentProject = useRef(project);
      currentProject.current = project;
      const friendlyError = useCallback(e => {
        const code = e?.code || '';
        const message = e?.message || String(e);
        return `${translate.current('requestError')}${code ? ` (${code})` : ''}: ${message}`;
      }, []);
      const call = useCallback(async (method, request, signal) => {
        const result = request === undefined ? await api[method]() : await api[method](request, signal);
        if (!result.ok) throw result.error;
        return result.value;
      }, [api]);
      const checkUpdate = useCallback(async manual => {
        setUpdateBusy(true);
        try {
          const value = await call('checkUpdate', { force: Boolean(manual) });
          if (!alive.current) return;
          setUpdate({ ...value, manual });
          if (value.updateAvailable) setUpdateDismissed(false);
        } catch (e) {
          // An automatic check is silent: only a user-initiated request reports its failure.
          if (alive.current) setUpdate(previous => ({ currentVersion: previous?.currentVersion || '', latestVersion: null, updateAvailable: false, checkedAt: '', projectUrl: '', error: e?.message || String(e), manual }));
        } finally {
          if (alive.current) setUpdateBusy(false);
        }
      }, [call]);
      const load = useCallback(async (root, { background = false, clearError = !background, propagate = false } = {}) => {
        if (!root) return;
        const requestVersion = ++version.current;
        setLoading(!background);
        if (clearError) setError('');
        try {
          const value = await call('snapshot', { projectRoot: root });
          if (!alive.current || requestVersion !== version.current) return false;
          setConnectionError('');
          setSnapshot(value);
          setConfirmation(null);
          setSelected(old => value.memories.some(f => f.id === old) ? old : '');
          return true;
        } catch (e) {
          if (alive.current && requestVersion === version.current) setConnectionError(friendlyError(e));
          if (propagate) throw e;
          return false;
        } finally {
          if (alive.current && requestVersion === version.current) setLoading(false);
        }
      }, [call, friendlyError]);
      const loadProjects = useCallback(async () => {
        setError('');
        try {
          const [roots, diagnostics] = await Promise.all([call('projects'), call('diagnostics')]);
          if (!alive.current) return;
          setProblems(diagnostics);
          setProjects(roots);
          setProject(old => roots.includes(old) ? old : roots[0] || '');
        } catch (e) { if (alive.current) setError(friendlyError(e)); }
      }, [call, friendlyError]);
      useEffect(() => {
        alive.current = true;
        void loadProjects();
        void checkUpdate(false);
        return () => { alive.current = false; ++version.current; };
      }, [loadProjects, checkUpdate]);
      useEffect(() => {
        ++version.current;
        setSnapshot(null);
        setChoosingSessions(false);
        setPageId('');
        setWikiError('');
        setSelected('');
        setConfirmation(null);
        setNotice(null);
        setFilters(defaultFilters);
      }, [project]);
      useEffect(() => {
        if (!project) return;
        const controller = new AbortController();
        let timer, after, snapshotToken, run, log;
        setTurnLog(undefined);
        async function listen() {
          while (!controller.signal.aborted) {
            try {
              const result = await call('changes', { projectRoot: project, after, run, turns: log?.turns.length || 0, entries: log?.entries.length || 0 }, controller.signal);
              if (controller.signal.aborted) return;
              if (run !== result.run) log = null;
              run = result.run;
              if (result.log && (!log || result.log.entries.length || result.log.turns.length)) {
                log = { entries: (log?.entries || []).concat(result.log.entries), turns: (log?.turns || []).concat(result.log.turns) };
                setTurnLog({ ...summarizeRun(log), run });
              } else if (!result.log) { log = null; setTurnLog(null); }
              if (snapshotToken !== result.snapshot) {
                if (!await load(project, { background: true, propagate: true })) continue;
                const diagnostics = await call('diagnostics');
                if (!controller.signal.aborted) setProblems(diagnostics);
              }
              after = result.version;
              snapshotToken = result.snapshot;
            } catch (e) {
              if (controller.signal.aborted) return;
              setConnectionError(friendlyError(e));
              after = snapshotToken = undefined;
              timer = setTimeout(listen, 3000);
              return;
            }
          }
        }
        void listen();
        return () => { controller.abort(); clearTimeout(timer); };
      }, [project, load, call, friendlyError]);
      async function moreHistory() {
        const root = project, offset = snapshot?.moreHistory, revision = snapshot?.revision;
        if (offset == null) return;
        try {
          const page = await call('history', { projectRoot: root, offset, expectedRevision: revision });
          if (currentProject.current === root) setSnapshot(old => old?.revision === revision && old.moreHistory === offset ?
            { ...old, revisions: old.revisions.concat(page.items), moreHistory: page.next, historyWarning: page.warning } : old);
        } catch (e) { if (currentProject.current === root) setError(friendlyError(e)); }
      }
      async function act(method, extra = {}) {
        if (busy || !project) return;
        const root = project;
        setBusy(method);
        setWikiError('');
        if (method === 'run') {
          setSnapshot(previous => previous && { ...previous, runResult: undefined, runLog: [] });
          setTurnLog(undefined);
          setTab('runLog');
        }
        setError('');
        setNotice(null);
        setConfirmation(null);
        try {
          const value = await call(method === 'run' ? 'startRun' : method, { projectRoot: root, ...extra });
          if (!alive.current || currentProject.current !== root) return;
          if (method === 'run') setSnapshot(previous => previous && { ...previous, running: true, activeRunId: value.runId, runResult: undefined });
          else if (method !== 'cancelRun') setNotice({ method, value });
        } catch (e) {
          if (alive.current && currentProject.current === root) {
            // A rejected start may leave the previous run unchanged, with no new log delta.
            if (method === 'run') setTurnLog(current => current === undefined ? turnLog : current);
            if (method === 'organizeWiki') setWikiError(friendlyError(e));
            else setError(friendlyError(e));
          }
        } finally {
          if (alive.current && currentProject.current === root) {
            // Read even after failure: a disconnected response can hide a committed revision.
            await load(root, { background: method === 'run', clearError: false });
            if (alive.current && currentProject.current === root) setBusy(false);
          }
        }
      }
      const notice = actionNotice;
      const log = snapshot?.runLog || [];
      const last = log.at(-1);
      const runDetail = entry => entry.errorCode === 'ACCOUNT_QUOTA' ? t('insufficientBalance') : entry.detail;
      const formatDate = value => value ? new Date(value).toLocaleString() : t('never');
      const button = (text, onClick, options = {}) => h('button', { type: 'button', className: 'dreaming-button', onClick, ...options }, text);
      const badge = (kind, value) => h('span', { className: `dreaming-badge ${kind === 'status' ? value : ''}`, 'data-level': kind === 'level' ? value : undefined }, t(`${kind}.${value}`));
      const empty = (title, body) => h('div', { className: 'dreaming-empty' }, h(Icon, { size: 34 }), h('strong', null, title), h('p', null, body));
      const all = snapshot?.memories || [];
      const hidden = new Set(snapshot?.hiddenMemoryIds);
      const pages = snapshot?.wiki || [];
      const page = pages.find(item => item.id === pageId) || pages[0];
      function openSource(id) {
        setFilters({ ...defaultFilters, status: 'all' });
        setSelected(id); setTab('memories');
      }
      const locked = busy || loading || Boolean(connectionError);
      const renderConfirm = () => confirmation && h('div', { className: 'dreaming-confirm', role: 'alert' },
        h('strong', null, confirmation.method === 'setLevel' ? t('shareTitle') : confirmation.method === 'forget' ? t('confirmForgetTitle') : `${t('confirmRollbackTitle')} #${confirmation.args.revision}`),
        h('p', { className: 'dreaming-small dreaming-muted' }, t(confirmation.method === 'setLevel' ? 'shareBody' : confirmation.method === 'forget' ? 'confirmForgetBody' : 'confirmRollbackBody')),
        h('div', { className: 'dreaming-actions' }, button(t('cancel'), () => setConfirmation(null)), button(t('confirm'), () => void act(confirmation.method, confirmation.args), { className: 'dreaming-button danger', disabled: locked })));
      function renderDetail(fact) {
        const summary = fact.summary?.trim();
        const distinct = summary && !fact.content.trimStart().startsWith(summary);
        return h('article', { className: 'dreaming-detail', 'aria-label': t('detail') },
          h('div', { className: 'dreaming-tags' }, badge('level', fact.level), badge('category', fact.category), badge('status', fact.status),
            hidden.has(fact.id) && h('span', { className: 'dreaming-badge' }, t('paused'))),
          h('h2', null, fact.title),
          h('p', { className: 'dreaming-small dreaming-muted' }, t('updatedAt') + ' ' + formatDate(fact.updatedAt)),
          distinct && h('div', { className: 'dreaming-summary' }, h('h3', null, t('summary')), h('p', null, summary)),
          h('p', { className: 'dreaming-content' }, fact.content),
          fact.retiredReason && h('div', { className: 'dreaming-message' }, t('retiredReason') + ' · ' + fact.retiredReason),
          h('div', { className: 'dreaming-controls' },
            fact.inherited ? h('p', { className: 'dreaming-small dreaming-muted' }, t('inherited')) : fact.status !== 'stale' && h('label', { className: 'dreaming-access' },
              h('span', null, h('strong', null, t('levelFilter')), h('small', null, t('levelHint.' + fact.level))),
              h('select', { className: 'dreaming-select', 'aria-label': t('levelFilter'), value: fact.level, disabled: locked, onChange: e => {
                const level = Number(e.target.value);
                if (level === 1) setConfirmation({ method: 'setLevel', args: { id: fact.id, level: 1, expectedRevision: snapshot.revision } });
                else void act('setLevel', { id: fact.id, level, expectedRevision: snapshot.revision });
              } }, levels.map(l => h('option', { key: l, value: l, disabled: l === 1 && fact.status !== 'supported' }, t('level.' + l))))),
            confirmation?.method === 'setLevel' && confirmation.args.id === fact.id && renderConfirm(),
            h('label', { className: 'dreaming-access' },
              h('span', null, h('strong', null, t('agentAccess')), h('small', { id: 'dreaming-access-hint' }, t(fact.level === 1 && !fact.inherited ? 'accessGlobalHint' : 'accessProjectHint'))),
              h('input', { type: 'checkbox', role: 'switch', className: 'dreaming-switch', 'aria-label': t('agentAccess'), 'aria-describedby': 'dreaming-access-hint',
                checked: !hidden.has(fact.id), disabled: locked, onChange: e => void act('setVisibility', { id: fact.id, visible: e.target.checked, expectedRevision: snapshot.revision }) }))),
          !fact.inherited && h('section', { className: 'dreaming-evidence' },
            h('h3', { className: 'dreaming-row' }, h(Glyph, { name: 'evidence' }), t('evidence'), h('span', { className: 'dreaming-badge' }, fact.sources.length)),
            h('p', { className: 'dreaming-small dreaming-muted' }, t('evidenceHint')),
            ...fact.sources.map((source, index) => h('div', { className: 'dreaming-source', key: index },
              h('div', { className: 'dreaming-tags dreaming-small' }, h('strong', null, t('source.' + source.kind)), h('span', { className: 'dreaming-muted' }, formatDate(source.observedAt))),
              h('blockquote', null, source.quote), h('code', { className: 'dreaming-muted' }, source.sessionId + ' · #' + source.seq)))),
          h('div', { className: 'dreaming-detail-footer' }, h('span', { className: 'dreaming-small dreaming-muted' }, t('createdAt') + ' ' + formatDate(fact.createdAt)),
            !fact.inherited && button(t('forget'), () => setConfirmation({ method: 'forget', args: { id: fact.id, expectedRevision: snapshot.revision } }), { className: 'dreaming-button danger', disabled: locked })),
          confirmation?.method === 'forget' && confirmation.args.id === fact.id && renderConfirm());
      }
      return h('section', { className: 'dreaming-page', 'aria-label': t('panel') },
        h('style', null, css),
        h('div', { className: 'dreaming-column' },
        h('header', { className: 'dreaming-top', 'data-window-drag': '' },
          h('div', { className: 'dreaming-row dreaming-title' }, h('span', { className: 'dreaming-logo' }, h(Glyph, { name: 'dream', size: 24 })), h('div', null, h('h1', null, t('panel')), h('p', { className: 'dreaming-muted dreaming-subtitle' }, t('subtitle')))),
          h('div', { className: 'dreaming-actions' },
            update?.currentVersion && h('span', { className: 'dreaming-version' }, `v${update.currentVersion}`),
            button(updateBusy ? t('checking') : t('checkUpdate'), () => void checkUpdate(true), { disabled: updateBusy }),
            button(h(Glyph, { name: 'refresh' }), () => void (project ? load(project) : loadProjects()), { disabled: busy || loading, title: t('refresh'), 'aria-label': loading ? t('loading') : t('refresh') }),
            snapshot?.activeRunId && button(t('cancelRun'), () => void act('cancelRun', { runId: snapshot.activeRunId }), { disabled: Boolean(busy) }),
            button(h(React.Fragment, null, h(Glyph, { name: 'dream' }), busy === 'run' || snapshot?.running ? t('running') : t('dream')), () => setChoosingSessions(true), { className: 'dreaming-button primary', disabled: !project || !snapshot || locked || snapshot.running }))),
        update?.updateAvailable && !updateDismissed && h('div', { role: 'status', className: 'dreaming-message dreaming-update' },
          h('div', null,
            h('strong', null, t('updateAvailable')),
            h('p', { className: 'dreaming-small dreaming-muted' }, `${t('currentVersion')} ${update.currentVersion} · ${t('latestVersion')} ${update.latestVersion}`)),
          h('div', { className: 'dreaming-actions' },
            h('a', { className: 'dreaming-button primary', href: update.projectUrl, target: '_blank', rel: 'noreferrer noopener' }, t('viewUpdate')),
            button(t('dismiss'), () => setUpdateDismissed(true)))),
        update?.error && update.manual && h('p', { role: 'status', className: 'dreaming-small dreaming-muted dreaming-update-note' }, `${t('updateCheckFailed')}: ${update.error}`),
        update?.manual && !update.error && !update.updateAvailable && h('p', { role: 'status', className: 'dreaming-small dreaming-muted' }, t('updateCurrent')),
        error && h('div', { role: 'alert', className: 'dreaming-message dreaming-error' }, error),
        notice && h('div', { role: 'status', className: 'dreaming-message' }, notice.method === 'saveSettings' ? t('settingsSaved') : `${t(notice.method === 'organizeWiki' ? 'wikiDone' : notice.method === 'setVisibility' ? 'visibilitySaved' : notice.method === 'setLevel' ? 'levelChanged' : notice.method === 'forget' ? 'forgotten' : 'rolledBack')} #${notice.value.revision}`),
        connectionError && h('div', { role: 'alert', className: 'dreaming-message dreaming-error' }, connectionError),
        ...problems.map(problem => h('p', { className: 'dreaming-error', key: problem.root }, problem.root + ' · ' + problem.message)),
        projects === null && !error && h('p', { role: 'status', className: 'dreaming-muted' }, t('loading')),
        projects?.length === 0 && empty(t('noProjects'), t('configureProjects')),
        projects?.length > 0 && h('div', { className: 'dreaming-project' }, h('label', { className: 'dreaming-row' }, h(Glyph, { name: 'project' }), h('span', { className: 'dreaming-small dreaming-muted' }, t('project')), h('select', { className: 'dreaming-select', value: project, title: project, disabled: busy, onChange: e => setProject(e.target.value) }, projects.map(root => h('option', { key: root, value: root }, `${root.split(/[\\/]/).filter(Boolean).pop()} — ${root}`)))),
          snapshot && h('div', { className: 'dreaming-tags dreaming-small dreaming-muted' },
            h('span', null, t('activeCount') + ' ' + all.filter(f => f.status !== 'stale').length),
            ...statuses.slice(0, 2).map(status => h('button', { key: status, type: 'button', className: 'dreaming-link dreaming-state ' + status,
              'aria-pressed': tab === 'memories' && filters.status === status,
              onClick: () => {
                setTab('memories'); setConfirmation(null); setSelected('');
                setFilters(tab === 'memories' && filters.status === status ? defaultFilters : { ...defaultFilters, status });
              } }, t(status + 'Count') + ' ' + all.filter(f => f.status === status).length)),
            h('span', { className: 'dreaming-badge' }, t('revision') + ' #' + snapshot.revision))),
        choosingSessions && project && h(SessionPicker, { key: project, project, call, t, disabled: Boolean(busy || snapshot?.running), onCancel: () => setChoosingSessions(false), onStart: sessionIds => { setChoosingSessions(false); void act('run', { sessionIds }); } }),
        snapshot && h(React.Fragment, null,
          (tab !== 'wiki' || snapshot.running) && (turnLog?.latest || last || busy === 'run') && h('section', { className: 'dreaming-message' },
            h(RunProgress, { log: turnLog, last, t }),
            last?.stage === 'failed' && runDetail(last) && h('p', { className: 'dreaming-error dreaming-small' }, runDetail(last)),
            !snapshot.running && snapshot.runResult && h(RunOutcome, { result: snapshot.runResult, t }),
            last && h('details', null, h('summary', null, t('runSteps')),
              h('ol', null, log.map((entry, i) => h('li', { key: i },
                new Date(entry.at).toLocaleTimeString(), ' · ', t('runStage.' + entry.stage), runDetail(entry) && ' · ' + runDetail(entry)))))),
          h('div', { className: 'dreaming-tabs', 'aria-label': t('views') }, ...['memories', 'wiki', 'runLog', 'usage', 'settings', 'history'].map(value => h('button', { type: 'button', key: value, className: 'dreaming-tab', 'aria-pressed': tab === value, onClick: () => { setTab(value); setConfirmation(null); } }, h(Glyph, { name: value }), t(value)))),
          snapshot.settings && h('div', { hidden: tab !== 'settings' }, h(RunSettings, {
            key: project, settings: snapshot.settings, storageDirectory: snapshot.storageDirectory, t,
            disabled: locked || snapshot.running, onSave: settings => void act('saveSettings', { settings }),
          })),
          tab === 'settings' ? null : tab === 'usage' ? h(UsageStats, { key: project, usage: snapshot.usage, t }) : tab === 'runLog' ? h(RunLog, { key: turnLog?.run ?? project, log: turnLog, t }) : tab === 'memories' ? h(MemoryLibrary, {
            all, hidden, filters, selected, t, formatDate, renderDetail, empty,
            setFilters: value => { setFilters(value); setSelected(''); setConfirmation(null); },
            onSelect: id => { setSelected(id); setConfirmation(null); },
          })
            : tab === 'wiki' ? h('div', { className: 'dreaming-workspace' },
              h('div', null,
                wikiError && h('p', { role: 'alert', className: 'dreaming-error' }, t('wikiError') + ' · ' + wikiError),
                button(t(page ? 'wikiContinue' : 'wikiGenerate'), () => void act('organizeWiki'), { disabled: locked || !all.some(f => !f.inherited && !hidden.has(f.id) && f.status === 'supported') }),
                h('div', { className: 'dreaming-list' }, pages.map(item => button(item.title, () => setPageId(item.id), { key: item.id, 'aria-pressed': page?.id === item.id, className: 'dreaming-card' })))),
              page ? h('article', { className: 'dreaming-detail' }, h('h2', null, page.title),
                ...page.sourceIds.map(id => {
                  const source = all.find(item => item.id === id);
                  return source && h('section', { key: id }, h('h3', null, source.title), h('p', { className: 'dreaming-content' }, source.content),
                    button(t('wikiSource'), () => openSource(id)));
                }),
                page.links.length > 0 && h('nav', { className: 'dreaming-actions', 'aria-label': t('wikiRelated') }, h('strong', null, t('wikiRelated')),
                  ...page.links.map(id => button(pages.find(item => item.id === id).title, () => setPageId(id), { key: id }))))
                : empty(t('wikiEmpty'), t('wikiHint')))
            : h('div', null, h('p', { className: 'dreaming-muted dreaming-caption' }, t('historyHint')), confirmation?.method === 'rollback' && renderConfirm(),
              !snapshot.revisions.length && empty(t('noHistory'), t('firstDream')), h('div', { className: 'dreaming-history' }, ...[...snapshot.revisions].sort((a,b) => b.revision - a.revision).map(rev => h('div', { key: rev.revision, className: 'dreaming-history-row' }, h('div', null, h('strong', null, `${t('revision')} #${rev.revision}`), rev.revision === snapshot.revision && h('span', { className: 'dreaming-badge', style: { marginLeft: 8 } }, t('current')), h('p', { className: 'dreaming-small dreaming-muted' }, `${formatDate(rev.createdAt)} · ${rev.facts} ${t('results')}`)), button(t('rollback'), () => setConfirmation({ method: 'rollback', args: { revision: rev.revision } }), { disabled: locked || rev.revision === snapshot.revision }))))),
          tab === 'history' && snapshot.moreHistory != null && button(t('olderVersions'), () => void moreHistory()),
          tab === 'history' && snapshot.historyWarning && h('p', { role: 'alert' }, snapshot.historyWarning),
          tab === 'usage' && snapshot.usage?.incomplete && h('p', { role: 'alert' }, t('usageIncomplete')),
          h('p', { className: 'dreaming-small dreaming-muted dreaming-caption' }, `${t('automation')}: ${snapshot.autoRunAfterTurn ? t('afterTurn') : snapshot.autoRunIntervalMinutes ? t('periodic') : t('manual')}${snapshot.autoRunIntervalMinutes ? ` · ${snapshot.autoRunIntervalMinutes} ${t('minutes')}` : ''} · ${t('lastOperation')}: ${formatDate(snapshot.lastRun?.at)}`),
          snapshot.lastRun?.error && h('p', { className: 'dreaming-small dreaming-error' }, snapshot.lastRun.error))));
    }
    return {
      inject: ['slots', 'locale', 'remote'],
      async apply(ctx) {
        try {
        ctx.effect(() => ctx.locale.register(NS, dictionaries), 'dreaming: dictionaries');
        const unmount = await ctx.remote.$mount(contribution);
        ctx.effect(() => unmount, 'dreaming: remote namespace');
        const t = ctx.locale.bind(NS);
        ctx.inject(['remote.dreamingUi'], child => {
          const api = child.remote.dreamingUi;
          child.slots.inject('main', () => child.slots.register({ name: 'main', key: PANEL, locale: NS, inject: () => ({ api }) }, Page));
          child.slots.inject('sidebar.panellist', () => child.slots.register({ name: 'sidebar.panellist', id: PANEL, order: 20, locale: NS, label: () => t('panel') }, Icon));
        });
        } catch (error) { console.error('[dreaming] Cannot initialize memory panel', error); throw error; }
      },
    };
  },
});
