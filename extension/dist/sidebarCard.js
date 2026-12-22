(function(){var e=`repoowl-sidebar-card`,t=/<!--\s*repoowl-data\s+(\{[\s\S]*?\})\s*-->/;async function n(){return typeof chrome<`u`&&chrome.storage?.local&&(await new Promise(e=>chrome.storage.local.get([`repoOwlConfig`],e))).repoOwlConfig?.githubToken||``}function r(e){return String(e||``).replace(/&/g,`&amp;`).replace(/</g,`&lt;`).replace(/>/g,`&gt;`).replace(/"/g,`&quot;`)}var i=`
#repoowl-sidebar-card {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
  margin-bottom: 16px;
  padding: 14px;
  border: 1px solid var(--borderColor-default, var(--color-border-default, #d0d7de));
  border-radius: 6px;
  background: var(--bgColor-default, var(--color-canvas-default, #ffffff));
  color: var(--fgColor-default, var(--color-fg-default, #1f2328));
}
.ro-sc-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
  gap: 8px;
}
.ro-sc-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.ro-sc-badge-active {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 20px;
  background: #dafbe1;
  color: #1a7f37;
  border: 1px solid #a7d7b0;
  white-space: nowrap;
}
.ro-sc-badge-dup {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 20px;
  background: #ffebe9;
  color: #cf222e;
  border: 1px solid #ff8182;
  white-space: nowrap;
}
.ro-sc-badge-pending {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 20px;
  background: #fff8c5;
  color: #9a6700;
  border: 1px solid #d4a72c;
  white-space: nowrap;
}
.ro-sc-stats {
  display: flex;
  gap: 8px;
  margin-bottom: 10px;
}
.ro-sc-stat {
  flex: 1;
  background: var(--bgColor-muted, var(--color-canvas-subtle, #f6f8fa));
  border: 1px solid var(--borderColor-default, var(--color-border-default, #d0d7de));
  border-radius: 6px;
  padding: 8px 6px;
  text-align: center;
}
.ro-sc-stat-num {
  font-size: 20px;
  font-weight: 700;
  line-height: 1.2;
  display: block;
}
.ro-sc-stat-label {
  font-size: 9px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--fgColor-muted, var(--color-fg-muted, #656d76));
  margin-top: 2px;
  display: block;
}
.ro-sc-section {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--borderColor-muted, var(--color-border-muted, #eaeef2));
}
.ro-sc-section-label {
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--fgColor-muted, var(--color-fg-muted, #656d76));
  margin-bottom: 5px;
}
.ro-sc-summary {
  font-size: 12px;
  line-height: 1.45;
  margin: 0;
  color: var(--fgColor-default, var(--color-fg-default, #1f2328));
}
.ro-sc-chip {
  display: inline-block;
  font-size: 11px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 999px;
  background: #ddf4ff;
  color: #0969da;
  border: 1px solid #54aeff;
  text-decoration: none;
  margin-right: 4px;
  margin-bottom: 4px;
}
.ro-sc-chip--dup {
  background: #ffebe9;
  color: #cf222e;
  border-color: #ff8182;
}
.ro-sc-label-chip {
  display: inline-block;
  font-size: 10px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--bgColor-muted, #f6f8fa);
  border: 1px solid var(--borderColor-default, #d0d7de);
  color: var(--fgColor-default, #1f2328);
  margin-right: 4px;
  margin-bottom: 4px;
}
.ro-sc-files {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.ro-sc-files code {
  font-size: 10.5px;
  background: var(--bgColor-muted, #f6f8fa);
  padding: 1px 5px;
  border-radius: 4px;
  word-break: break-all;
  display: inline-block;
}
.ro-sc-meta {
  font-size: 10px;
  color: var(--fgColor-muted, var(--color-fg-muted, #656d76));
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 8px;
}
.ro-sc-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #1a7f37;
  flex-shrink: 0;
  display: inline-block;
}
.ro-sc-link {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  width: 100%;
  padding: 6px 10px;
  border-radius: 6px;
  border: 1px solid var(--borderColor-default, var(--color-border-default, #d0d7de));
  background: var(--bgColor-default, var(--color-canvas-default, #ffffff));
  color: var(--fgColor-default, var(--color-fg-default, #1f2328));
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  text-decoration: none;
  box-sizing: border-box;
  margin-top: 10px;
}
.ro-sc-link:hover {
  background: var(--bgColor-muted, #f6f8fa);
  text-decoration: none;
}
.ro-sc-empty {
  font-size: 11px;
  color: var(--fgColor-muted, #656d76);
  text-align: center;
  padding: 6px 0;
}
`;function a(){let e=[`login`,`signup`,`explore`,`topics`,`trending`,`marketplace`,`settings`,`notifications`,`dashboard`,`orgs`,`apps`],t=window.location.pathname.match(/^\/([^/]+)\/([^/]+)\/issues\/(\d+)\/?$/);if(t&&!e.includes(t[1].toLowerCase()))return{type:`issue`,repo:`${t[1]}/${t[2]}`,issueNumber:parseInt(t[3],10)};let n=window.location.pathname.match(/^\/([^/]+)\/([^/]+)\/?$/);return n&&!e.includes(n[1].toLowerCase())&&![`orgs`,`apps`,`marketplace`].includes(n[2].toLowerCase())?{type:`repo`,repo:`${n[1]}/${n[2]}`}:null}async function o(e,t){let n={Accept:`application/vnd.github+json`,"X-GitHub-Api-Version":`2022-11-28`};t&&(n.Authorization=`Bearer ${t}`);try{let[t,r]=await Promise.all([fetch(`https://api.github.com/search/issues?q=${encodeURIComponent(`repo:${e} is:issue is:open`)}&per_page=1`,{headers:n}),fetch(`https://api.github.com/search/issues?q=${encodeURIComponent(`repo:${e} is:issue label:duplicate`)}&per_page=1`,{headers:n})]);if(!t.ok||!r.ok)return null;let[i,a]=await Promise.all([t.json(),r.json()]);return{open:i.total_count??0,duplicates:a.total_count??0}}catch{return null}}async function s(e,n,r){let i={Accept:`application/vnd.github+json`,"X-GitHub-Api-Version":`2022-11-28`};r&&(i.Authorization=`Bearer ${r}`);try{let r=await fetch(`https://api.github.com/repos/${e}/issues/${n}/comments?per_page=100`,{headers:i});if(!r.ok)return null;let a=await r.json();for(let e=a.length-1;e>=0;e--){let n=a[e]?.body||``;if(!n.includes(`<!-- repoowl-analysis -->`))continue;let r=n.match(t);if(r&&r[1])try{return JSON.parse(r[1])}catch{return null}}return null}catch{return null}}function c(){let e=Array.from(document.querySelectorAll(`h2`)).find(e=>e?.textContent?.trim()===`About`);if(e){let t=e.closest(`.BorderGrid-row`);if(t&&t.parentElement)return{container:t.parentElement,before:t,wrapBorderGrid:!0}}let t=document.querySelector(`[data-component="PageLayout.Pane"]`);if(t){let e=t.querySelector(`.BorderGrid`);return e&&e.firstElementChild?{container:e,before:e.firstElementChild,wrapBorderGrid:!0}:{container:t,before:t.firstElementChild,wrapBorderGrid:!1}}let n=document.querySelector(`.Layout-sidebar .BorderGrid`);return n&&n.firstElementChild?{container:n,before:n.firstElementChild,wrapBorderGrid:!0}:null}function l(){let e=[document.querySelector(`[data-testid="issue-viewer-metadata-pane"]`),document.querySelector(`[data-testid="issue-metadata-pane"]`),document.querySelector(`#partial-discussion-sidebar`),document.querySelector(`[class*="IssueViewer-module__sidebar"]`),document.querySelector(`.Layout-sidebar`),document.querySelector(`[data-component="PageLayout.Pane"]`)].filter(Boolean);return e.length>0?{container:e[0],before:e[0].firstElementChild,wrapBorderGrid:!1}:null}function u(e){let t=e.querySelector(`.ro-sc-settings-btn`);t&&typeof chrome<`u`&&chrome.runtime&&t.addEventListener(`click`,e=>{e.preventDefault(),chrome.runtime.sendMessage({action:`open_settings`})})}function d(t,n){let a=t?`
      <div class="ro-sc-stats">
        <div class="ro-sc-stat">
          <span class="ro-sc-stat-num">${t.open}</span>
          <span class="ro-sc-stat-label">Open Issues</span>
        </div>
        <div class="ro-sc-stat">
          <span class="ro-sc-stat-num">${t.duplicates}</span>
          <span class="ro-sc-stat-label">Duplicates</span>
        </div>
      </div>
      <div class="ro-sc-meta">
        <span class="ro-sc-dot"></span>
        Zero-DB Plugin Pipeline · ${r(n)}
      </div>
    `:`<div class="ro-sc-empty">Loading live GitHub stats…</div>`,o=document.createElement(`div`);return o.id=e,o.innerHTML=`
    <style>${i}</style>
    <div class="ro-sc-header">
      <div class="ro-sc-title">🦉 RepoOwl</div>
      <span class="ro-sc-badge-active">Zero-DB</span>
    </div>
    ${a}
    <a href="#" class="ro-sc-link ro-sc-settings-btn">Settings &amp; Plugins &rarr;</a>
  `,u(o),o}function f(t,n,a,o){let s=`<span class="ro-sc-badge-pending">Pending</span>`,c=`<div class="ro-sc-empty">${o?`Loading RepoOwl analysis…`:`No analysis comment yet.`}</div>`;if(t){let e=!!t.is_duplicate,i=Array.isArray(t.duplicate_of)?t.duplicate_of:[],o=Array.isArray(t.related_issues)?t.related_issues:[],l=Array.isArray(t.affected_files)?t.affected_files:[],u=Array.isArray(t.contextual_labels)?t.contextual_labels:[];s=e?`<span class="ro-sc-badge-dup">⚠️ Duplicate</span>`:`<span class="ro-sc-badge-active">✅ Unique</span>`;let d=e&&i.length>0?`<div class="ro-sc-section">
             <div class="ro-sc-section-label">Duplicate Of</div>
             <div>${i.map(e=>`<a class="ro-sc-chip ro-sc-chip--dup" href="https://github.com/${n}/issues/${e}">#${e}</a>`).join(``)}</div>
           </div>`:``,f=o.length>0?`<div class="ro-sc-section">
             <div class="ro-sc-section-label">Related Issues</div>
             <div>${o.map(e=>`<a class="ro-sc-chip" href="https://github.com/${n}/issues/${e}">#${e}</a>`).join(``)}</div>
           </div>`:``,p=l.length>0?`<div class="ro-sc-section">
             <div class="ro-sc-section-label">Affected Files (${l.length})</div>
             <ul class="ro-sc-files">${l.map(e=>`<li><code>${r(e)}</code></li>`).join(``)}</ul>
           </div>`:``,m=u.length>0?`<div class="ro-sc-section">
             <div class="ro-sc-section-label">Suggested Labels</div>
             <div>${u.map(e=>`<span class="ro-sc-label-chip">${r(e)}</span>`).join(``)}</div>
           </div>`:``;c=`
      <p class="ro-sc-summary">${r(t.analysis_summary||`Analyzed by RepoOwl.`)}</p>
      ${d}
      ${f}
      ${p}
      ${m}
      <div class="ro-sc-meta">
        <span class="ro-sc-dot"></span>
        #${a} · ${r(t.dedup_source||`plugin`)} · codebase-awareness
      </div>
    `}let l=document.createElement(`div`);return l.id=e,l.innerHTML=`
    <style>${i}</style>
    <div class="ro-sc-header">
      <div class="ro-sc-title">🦉 RepoOwl Analysis</div>
      ${s}
    </div>
    ${c}
    <a href="#" class="ro-sc-link ro-sc-settings-btn">Settings &amp; Plugins &rarr;</a>
  `,u(l),l}function p(t,n){if(!(!t||document.getElementById(e))){if(t.wrapBorderGrid){let e=document.createElement(`div`);e.className=`BorderGrid-row`,e.style.cssText=`border-top: none !important;`;let r=document.createElement(`div`);r.className=`BorderGrid-cell`,r.appendChild(n),e.appendChild(r),t.container.insertBefore(e,t.before)}else t.container.insertBefore(n,t.before)}}function m(){let t=document.getElementById(e);if(!t)return;let n=t.closest(`.BorderGrid-row`);n?n.remove():t.remove()}var h=0;async function g(){let t=++h;m();let r=a();if(!r)return;let i=await n();if(t!==h)return;let u=r.type===`issue`?l:c,g=(n,r=0)=>{if(t!==h||document.getElementById(e))return;let i=u();if(!i){r<25&&setTimeout(()=>g(n,r+1),250);return}p(i,n)};if(r.type===`repo`){g(d(null,r.repo));let e=await o(r.repo,i);if(t!==h)return;m(),g(d(e,r.repo));return}g(f(null,r.repo,r.issueNumber,!0));let _=await s(r.repo,r.issueNumber,i);t===h&&(m(),g(f(_,r.repo,r.issueNumber,!1)))}var _=window.location.pathname,v=()=>{window.location.pathname!==_&&(_=window.location.pathname,g())};new MutationObserver(v).observe(document.body,{childList:!0,subtree:!0}),document.addEventListener(`turbo:load`,v),setInterval(v,600),g()})();