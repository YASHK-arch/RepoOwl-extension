/**
 * RepoOwl Sidebar Card — zero-DB content script.
 *
 * 1. On repository home pages (/owner/repo): displays live Open Issues & Duplicates counts.
 * 2. On issue detail pages (/owner/repo/issues/N): displays the EXACT analysis content
 *    from the <!-- repoowl-analysis --> comment right in the GitHub right sidebar.
 */

const CARD_ID = 'repoowl-sidebar-card';
const ANALYSIS_MARKER = '<!-- repoowl-analysis -->';
const DATA_REGEX = /<!--\s*repoowl-data\s+(\{[\s\S]*?\})\s*-->/;

async function getGitHubToken() {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    const result = await new Promise((r) => chrome.storage.local.get(['repoOwlConfig'], r));
    return result.repoOwlConfig?.githubToken || '';
  }
  return '';
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const CARD_CSS = `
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
`;

function getPageContext() {
  const excluded = ['login', 'signup', 'explore', 'topics', 'trending', 'marketplace', 'settings', 'notifications', 'dashboard', 'orgs', 'apps'];

  const issueMatch = window.location.pathname.match(/^\/([^/]+)\/([^/]+)\/issues\/(\d+)\/?$/);
  if (issueMatch && !excluded.includes(issueMatch[1].toLowerCase())) {
    return {
      type: 'issue',
      repo: `${issueMatch[1]}/${issueMatch[2]}`,
      issueNumber: parseInt(issueMatch[3], 10),
    };
  }

  const repoMatch = window.location.pathname.match(/^\/([^/]+)\/([^/]+)\/?$/);
  if (repoMatch && !excluded.includes(repoMatch[1].toLowerCase()) && !['orgs', 'apps', 'marketplace'].includes(repoMatch[2].toLowerCase())) {
    return {
      type: 'repo',
      repo: `${repoMatch[1]}/${repoMatch[2]}`,
    };
  }

  return null;
}

async function fetchStats(repoFullName, token) {
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const [openRes, dupRes] = await Promise.all([
      fetch(`https://api.github.com/search/issues?q=${encodeURIComponent(`repo:${repoFullName} is:issue is:open`)}&per_page=1`, { headers }),
      fetch(`https://api.github.com/search/issues?q=${encodeURIComponent(`repo:${repoFullName} is:issue label:duplicate`)}&per_page=1`, { headers }),
    ]);
    if (!openRes.ok || !dupRes.ok) return null;
    const [openJson, dupJson] = await Promise.all([openRes.json(), dupRes.json()]);
    return { open: openJson.total_count ?? 0, duplicates: dupJson.total_count ?? 0 };
  } catch {
    return null;
  }
}

async function fetchIssueAnalysis(repoFullName, issueNumber, token) {
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const res = await fetch(
      `https://api.github.com/repos/${repoFullName}/issues/${issueNumber}/comments?per_page=100`,
      { headers }
    );
    if (!res.ok) return null;
    const comments = await res.json();
    for (let i = comments.length - 1; i >= 0; i--) {
      const body = comments[i]?.body || '';
      if (!body.includes(ANALYSIS_MARKER)) continue;
      const m = body.match(DATA_REGEX);
      if (m && m[1]) {
        try {
          return JSON.parse(m[1]);
        } catch {
          return null;
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

function findRepoSidebarTarget() {
  const h2s = Array.from(document.querySelectorAll('h2'));
  const aboutH2 = h2s.find((h) => h?.textContent?.trim() === 'About');
  if (aboutH2) {
    const row = aboutH2.closest('.BorderGrid-row');
    if (row && row.parentElement) return { container: row.parentElement, before: row, wrapBorderGrid: true };
  }
  const pane = document.querySelector('[data-component="PageLayout.Pane"]');
  if (pane) {
    const grid = pane.querySelector('.BorderGrid');
    if (grid && grid.firstElementChild) return { container: grid, before: grid.firstElementChild, wrapBorderGrid: true };
    return { container: pane, before: pane.firstElementChild, wrapBorderGrid: false };
  }
  const legacy = document.querySelector('.Layout-sidebar .BorderGrid');
  if (legacy && legacy.firstElementChild) return { container: legacy, before: legacy.firstElementChild, wrapBorderGrid: true };
  return null;
}

function findIssueSidebarTarget() {
  const candidates = [
    document.querySelector('[data-testid="issue-viewer-metadata-pane"]'),
    document.querySelector('[data-testid="issue-metadata-pane"]'),
    document.querySelector('#partial-discussion-sidebar'),
    document.querySelector('[class*="IssueViewer-module__sidebar"]'),
    document.querySelector('.Layout-sidebar'),
    document.querySelector('[data-component="PageLayout.Pane"]'),
  ].filter(Boolean);

  if (candidates.length > 0) {
    return { container: candidates[0], before: candidates[0].firstElementChild, wrapBorderGrid: false };
  }
  return null;
}

function attachSettingsHandler(wrapper) {
  const btn = wrapper.querySelector('.ro-sc-settings-btn');
  if (btn && typeof chrome !== 'undefined' && chrome.runtime) {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      chrome.runtime.sendMessage({ action: 'open_settings' });
    });
  }
}

function buildRepoCard(stats, repoFullName) {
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
        Zero-DB Plugin Pipeline · ${escapeHtml(repoFullName)}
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
  attachSettingsHandler(wrapper);
  return wrapper;
}

function buildIssueAnalysisCard(analysis, repoFullName, issueNumber, loading) {
  let badgeHtml = `<span class="ro-sc-badge-pending">Pending</span>`;
  let bodyHtml = `<div class="ro-sc-empty">${loading ? 'Loading RepoOwl analysis…' : 'No analysis comment yet.'}</div>`;

  if (analysis) {
    const isDup = Boolean(analysis.is_duplicate);
    const dupList = Array.isArray(analysis.duplicate_of) ? analysis.duplicate_of : [];
    const relatedList = Array.isArray(analysis.related_issues) ? analysis.related_issues : [];
    const files = Array.isArray(analysis.affected_files) ? analysis.affected_files : [];
    const labels = Array.isArray(analysis.contextual_labels) ? analysis.contextual_labels : [];

    badgeHtml = isDup
      ? `<span class="ro-sc-badge-dup">⚠️ Duplicate</span>`
      : `<span class="ro-sc-badge-active">✅ Unique</span>`;

    const dupHtml =
      isDup && dupList.length > 0
        ? `<div class="ro-sc-section">
             <div class="ro-sc-section-label">Duplicate Of</div>
             <div>${dupList.map((n) => `<a class="ro-sc-chip ro-sc-chip--dup" href="https://github.com/${repoFullName}/issues/${n}">#${n}</a>`).join('')}</div>
           </div>`
        : '';

    const relatedHtml =
      relatedList.length > 0
        ? `<div class="ro-sc-section">
             <div class="ro-sc-section-label">Related Issues</div>
             <div>${relatedList.map((n) => `<a class="ro-sc-chip" href="https://github.com/${repoFullName}/issues/${n}">#${n}</a>`).join('')}</div>
           </div>`
        : '';

    const filesHtml =
      files.length > 0
        ? `<div class="ro-sc-section">
             <div class="ro-sc-section-label">Affected Files (${files.length})</div>
             <ul class="ro-sc-files">${files.map((f) => `<li><code>${escapeHtml(f)}</code></li>`).join('')}</ul>
           </div>`
        : '';

    const labelsHtml =
      labels.length > 0
        ? `<div class="ro-sc-section">
             <div class="ro-sc-section-label">Suggested Labels</div>
             <div>${labels.map((l) => `<span class="ro-sc-label-chip">${escapeHtml(l)}</span>`).join('')}</div>
           </div>`
        : '';

    bodyHtml = `
      <p class="ro-sc-summary">${escapeHtml(analysis.analysis_summary || 'Analyzed by RepoOwl.')}</p>
      ${dupHtml}
      ${relatedHtml}
      ${filesHtml}
      ${labelsHtml}
      <div class="ro-sc-meta">
        <span class="ro-sc-dot"></span>
        #${issueNumber} · ${escapeHtml(analysis.dedup_source || 'plugin')} · codebase-awareness
      </div>
    `;
  }

  const wrapper = document.createElement('div');
  wrapper.id = CARD_ID;
  wrapper.innerHTML = `
    <style>${CARD_CSS}</style>
    <div class="ro-sc-header">
      <div class="ro-sc-title">🦉 RepoOwl Analysis</div>
      ${badgeHtml}
    </div>
    ${bodyHtml}
    <a href="#" class="ro-sc-link ro-sc-settings-btn">Settings &amp; Plugins &rarr;</a>
  `;
  attachSettingsHandler(wrapper);
  return wrapper;
}

function mountCard(target, cardEl) {
  if (!target || document.getElementById(CARD_ID)) return;
  if (target.wrapBorderGrid) {
    const rowWrapper = document.createElement('div');
    rowWrapper.className = 'BorderGrid-row';
    rowWrapper.style.cssText = 'border-top: none !important;';
    const cellWrapper = document.createElement('div');
    cellWrapper.className = 'BorderGrid-cell';
    cellWrapper.appendChild(cardEl);
    rowWrapper.appendChild(cellWrapper);
    target.container.insertBefore(rowWrapper, target.before);
  } else {
    target.container.insertBefore(cardEl, target.before);
  }
}

function removeExistingCard() {
  const existing = document.getElementById(CARD_ID);
  if (!existing) return;
  const gridRow = existing.closest('.BorderGrid-row');
  if (gridRow) gridRow.remove();
  else existing.remove();
}

let currentRunToken = 0;

async function run() {
  const runToken = ++currentRunToken;
  removeExistingCard();

  const ctx = getPageContext();
  if (!ctx) return;

  const token = await getGitHubToken();
  if (runToken !== currentRunToken) return;

  const findTarget = ctx.type === 'issue' ? findIssueSidebarTarget : findRepoSidebarTarget;

  const injectWithRetry = (cardEl, attempt = 0) => {
    if (runToken !== currentRunToken) return;
    if (document.getElementById(CARD_ID)) return;
    const target = findTarget();
    if (!target) {
      if (attempt < 25) setTimeout(() => injectWithRetry(cardEl, attempt + 1), 250);
      return;
    }
    mountCard(target, cardEl);
  };

  if (ctx.type === 'repo') {
    injectWithRetry(buildRepoCard(null, ctx.repo));
    const stats = await fetchStats(ctx.repo, token);
    if (runToken !== currentRunToken) return;
    removeExistingCard();
    injectWithRetry(buildRepoCard(stats, ctx.repo));
    return;
  }

  // Issue detail page: show loading card, then mirror the exact <!-- repoowl-analysis --> comment
  injectWithRetry(buildIssueAnalysisCard(null, ctx.repo, ctx.issueNumber, true));
  const analysis = await fetchIssueAnalysis(ctx.repo, ctx.issueNumber, token);
  if (runToken !== currentRunToken) return;
  removeExistingCard();
  injectWithRetry(buildIssueAnalysisCard(analysis, ctx.repo, ctx.issueNumber, false));
}

let lastPath = window.location.pathname;
const checkNav = () => {
  if (window.location.pathname !== lastPath) {
    lastPath = window.location.pathname;
    run();
  }
};

new MutationObserver(checkNav).observe(document.body, { childList: true, subtree: true });
document.addEventListener('turbo:load', checkNav);
setInterval(checkNav, 600);

run();
