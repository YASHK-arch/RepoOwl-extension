/**
 * RepoOwl Sidebar Card — standalone zero-DB content script.
 * Reads repository issue & duplicate counts directly from the GitHub API.
 */

const CARD_ID = 'repoowl-sidebar-card';

async function getGitHubToken() {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    const result = await new Promise((r) => chrome.storage.local.get(['repoOwlConfig'], r));
    return result.repoOwlConfig?.githubToken || '';
  }
  return '';
}

const CARD_CSS = `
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
`;

function getRepoFromPath() {
  const m = window.location.pathname.match(/^\/([^/]+)\/([^/]+)\/?$/);
  if (!m) return null;
  const excluded = ['login', 'signup', 'explore', 'topics', 'trending', 'marketplace', 'settings', 'notifications', 'dashboard'];
  if (excluded.includes(m[1].toLowerCase())) return null;
  const excludedRepos = ['orgs', 'apps', 'marketplace'];
  if (excludedRepos.includes(m[2].toLowerCase())) return null;
  return `${m[1]}/${m[2]}`;
}

async function fetchStats(repoFullName, token) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  try {
    const [openRes, dupRes] = await Promise.all([
      fetch(`https://api.github.com/search/issues?q=${encodeURIComponent(`repo:${repoFullName} is:issue is:open`)}&per_page=1`, { headers }),
      fetch(`https://api.github.com/search/issues?q=${encodeURIComponent(`repo:${repoFullName} is:issue label:duplicate`)}&per_page=1`, { headers }),
    ]);
    if (!openRes.ok || !dupRes.ok) return null;
    const openJson = await openRes.json();
    const dupJson = await dupRes.json();
    return {
      open: openJson.total_count ?? 0,
      duplicates: dupJson.total_count ?? 0,
    };
  } catch {
    return null;
  }
}

function findSidebarTarget() {
  const h2s = Array.from(document.querySelectorAll('h2'));
  const aboutH2 = h2s.find((h) => h?.textContent?.trim() === 'About');
  if (aboutH2) {
    const row = aboutH2.closest('.BorderGrid-row');
    if (row && row.parentElement) return { grid: row.parentElement, firstRow: row };
    if (aboutH2.parentElement?.parentElement) {
      return { grid: aboutH2.parentElement.parentElement, firstRow: aboutH2.parentElement };
    }
  }
  const pane = document.querySelector('[data-component="PageLayout.Pane"]');
  if (pane) {
    const grid = pane.querySelector('.BorderGrid');
    if (grid && grid.firstElementChild) return { grid, firstRow: grid.firstElementChild };
  }
  const legacy = document.querySelector('.Layout-sidebar .BorderGrid');
  if (legacy && legacy.firstElementChild) return { grid: legacy, firstRow: legacy.firstElementChild };
  return null;
}

function buildCard(stats, repoFullName) {
  const statsHtml = stats
    ? `
      <div class="ro-sc-stats">
        <div class="ro-sc-stat">
          <span class="ro-sc-stat-num">${stats.open}</span>
          <span class="ro-sc-stat-label">Open Issues</span>
        </div>
        <div class="ro-sc-stat">
          <span class="ro-sc-stat-num">${stats.duplicates}</span>
          <span class="ro-sc-stat-label">Duplicates</span>
        </div>
      </div>
      <div class="ro-sc-meta">
        <span class="ro-sc-dot"></span>
        Zero-DB Plugin Pipeline · ${repoFullName}
      </div>
    `
    : `<div class="ro-sc-empty">Loading live GitHub stats…</div>`;

  const wrapper = document.createElement('div');
  wrapper.id = CARD_ID;
  wrapper.innerHTML = `
    <style>${CARD_CSS}</style>
    <div class="ro-sc-header">
      <div class="ro-sc-title">🦉 RepoOwl</div>
      <span class="ro-sc-badge-active">Zero-DB</span>
    </div>
    ${statsHtml}
    <a href="#" class="ro-sc-link ro-sc-settings-btn">Settings &amp; Plugins &rarr;</a>
  `;

  const btn = wrapper.querySelector('.ro-sc-settings-btn');
  if (btn && typeof chrome !== 'undefined' && chrome.runtime) {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      chrome.runtime.sendMessage({ action: 'open_settings' });
    });
  }
  return wrapper;
}

async function injectCard(repoFullName, stats) {
  if (document.getElementById(CARD_ID)) return;
  const target = findSidebarTarget();
  if (!target) return;

  const rowWrapper = document.createElement('div');
  rowWrapper.className = 'BorderGrid-row';
  rowWrapper.style.cssText = 'border-top: none !important;';

  const cellWrapper = document.createElement('div');
  cellWrapper.className = 'BorderGrid-cell';
  cellWrapper.appendChild(buildCard(stats, repoFullName));
  rowWrapper.appendChild(cellWrapper);

  target.grid.insertBefore(rowWrapper, target.firstRow);
}

let injectionAttempts = 0;
async function tryInject(repoFullName, stats) {
  if (document.getElementById(CARD_ID)) return;
  if (injectionAttempts >= 20) return;
  injectionAttempts++;
  if (!findSidebarTarget()) {
    setTimeout(() => tryInject(repoFullName, stats), 250);
    return;
  }
  await injectCard(repoFullName, stats);
}

async function run() {
  const repo = getRepoFromPath();
  if (!repo) return;
  const token = await getGitHubToken();
  injectionAttempts = 0;
  tryInject(repo, null);

  const stats = await fetchStats(repo, token);
  const existing = document.getElementById(CARD_ID);
  if (existing) existing.closest('.BorderGrid-row')?.remove();
  injectionAttempts = 0;
  tryInject(repo, stats);
}

let lastPath = window.location.pathname;
new MutationObserver(() => {
  const currentPath = window.location.pathname;
  if (currentPath !== lastPath) {
    lastPath = currentPath;
    const existing = document.getElementById(CARD_ID);
    if (existing) existing.closest('.BorderGrid-row')?.remove();
    run();
  }
}).observe(document.body, { childList: true, subtree: true });

run();
