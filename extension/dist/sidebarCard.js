(function(){var e=`repoowl-sidebar-card`;async function t(){return typeof chrome<`u`&&chrome.storage?.local&&(await new Promise(e=>chrome.storage.local.get([`repoOwlConfig`],e))).repoOwlConfig?.githubToken||``}function n(){let e=window.location.pathname.match(/^\/([^/]+)\/([^/]+)\/?$/);return!e||[`login`,`signup`,`explore`,`topics`,`trending`,`marketplace`,`settings`,`notifications`,`dashboard`].includes(e[1].toLowerCase())||[`orgs`,`apps`,`marketplace`].includes(e[2].toLowerCase())?null:`${e[1]}/${e[2]}`}async function r(e,t){let n={Accept:`application/vnd.github+json`,"X-GitHub-Api-Version":`2022-11-28`};t&&(n.Authorization=`Bearer ${t}`);try{let[t,r]=await Promise.all([fetch(`https://api.github.com/search/issues?q=${encodeURIComponent(`repo:${e} is:issue is:open`)}&per_page=1`,{headers:n}),fetch(`https://api.github.com/search/issues?q=${encodeURIComponent(`repo:${e} is:issue label:duplicate`)}&per_page=1`,{headers:n})]);if(!t.ok||!r.ok)return null;let i=await t.json(),a=await r.json();return{open:i.total_count??0,duplicates:a.total_count??0}}catch{return null}}function i(){let e=Array.from(document.querySelectorAll(`h2`)).find(e=>e?.textContent?.trim()===`About`);if(e){let t=e.closest(`.BorderGrid-row`);if(t&&t.parentElement)return{grid:t.parentElement,firstRow:t};if(e.parentElement?.parentElement)return{grid:e.parentElement.parentElement,firstRow:e.parentElement}}let t=document.querySelector(`[data-component="PageLayout.Pane"]`);if(t){let e=t.querySelector(`.BorderGrid`);if(e&&e.firstElementChild)return{grid:e,firstRow:e.firstElementChild}}let n=document.querySelector(`.Layout-sidebar .BorderGrid`);return n&&n.firstElementChild?{grid:n,firstRow:n.firstElementChild}:null}function a(t,n){let r=t?`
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
        Zero-DB Plugin Pipeline · ${n}
      </div>
    `:`<div class="ro-sc-empty">Loading live GitHub stats…</div>`,i=document.createElement(`div`);i.id=e,i.innerHTML=`
    <style>
#repoowl-sidebar-card {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
  margin-bottom: 16px;
  padding: 16px;
  border: 1px solid var(--color-border-default, #d0d7de);
  border-radius: 6px;
  background: var(--color-canvas-default, #ffffff);
}
.ro-sc-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}
.ro-sc-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-fg-default, #1f2328);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.ro-sc-badge-active {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 20px;
  background: var(--color-success-subtle, #dafbe1);
  color: var(--color-success-fg, #1a7f37);
  border: 1px solid var(--color-success-muted, #a7d7b0);
}
.ro-sc-stats {
  display: flex;
  gap: 8px;
  margin-bottom: 10px;
}
.ro-sc-stat {
  flex: 1;
  background: var(--color-canvas-subtle, #f6f8fa);
  border: 1px solid var(--color-border-default, #d0d7de);
  border-radius: 6px;
  padding: 8px 6px;
  text-align: center;
}
.ro-sc-stat-num {
  font-size: 20px;
  font-weight: 700;
  color: var(--color-fg-default, #1f2328);
  line-height: 1.2;
  display: block;
}
.ro-sc-stat-label {
  font-size: 9px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-fg-muted, #656d76);
  margin-top: 2px;
  display: block;
}
.ro-sc-meta {
  font-size: 10px;
  color: var(--color-fg-muted, #656d76);
  display: flex;
  align-items: center;
  gap: 5px;
  margin-bottom: 10px;
}
.ro-sc-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-success-fg, #1a7f37);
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
  border: 1px solid var(--color-border-default, #d0d7de);
  background: var(--color-canvas-default, #ffffff);
  color: var(--color-fg-default, #1f2328);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  text-decoration: none;
  box-sizing: border-box;
  margin-top: 6px;
}
.ro-sc-link:hover {
  background: var(--color-canvas-subtle, #f6f8fa);
  text-decoration: none;
}
.ro-sc-empty {
  font-size: 11px;
  color: var(--color-fg-muted, #656d76);
  text-align: center;
  padding: 6px 0 10px;
}
</style>
    <div class="ro-sc-header">
      <div class="ro-sc-title">🦉 RepoOwl</div>
      <span class="ro-sc-badge-active">Zero-DB</span>
    </div>
    ${r}
    <a href="#" class="ro-sc-link ro-sc-settings-btn">Settings &amp; Plugins &rarr;</a>
  `;let a=i.querySelector(`.ro-sc-settings-btn`);return a&&typeof chrome<`u`&&chrome.runtime&&a.addEventListener(`click`,e=>{e.preventDefault(),chrome.runtime.sendMessage({action:`open_settings`})}),i}async function o(t,n){if(document.getElementById(e))return;let r=i();if(!r)return;let o=document.createElement(`div`);o.className=`BorderGrid-row`,o.style.cssText=`border-top: none !important;`;let s=document.createElement(`div`);s.className=`BorderGrid-cell`,s.appendChild(a(n,t)),o.appendChild(s),r.grid.insertBefore(o,r.firstRow)}var s=0;async function c(t,n){if(!document.getElementById(e)&&!(s>=20)){if(s++,!i()){setTimeout(()=>c(t,n),250);return}await o(t,n)}}async function l(){let i=n();if(!i)return;let a=await t();s=0,c(i,null);let o=await r(i,a),l=document.getElementById(e);l&&l.closest(`.BorderGrid-row`)?.remove(),s=0,c(i,o)}var u=window.location.pathname;new MutationObserver(()=>{let t=window.location.pathname;if(t!==u){u=t;let n=document.getElementById(e);n&&n.closest(`.BorderGrid-row`)?.remove(),l()}}).observe(document.body,{childList:!0,subtree:!0}),l()})();