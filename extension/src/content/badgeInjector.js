/**
 * RepoOwl Badge Injector — Updated for GitHub's new Primer React list view.
 *
 * Confirmed DOM structure (2024+ GitHub):
 *   UL.ListView-module__ul
 *     LI.ListItem-module__listItem          ← row container
 *       DIV.Title-module__container         ← contains H3 + trailing badges spans
 *         H3                                ← heading
 *           A[data-testid="issue-pr-title-link"]  ← title link (LEFT zone anchor)
 *         SPAN.trailingBadgesSpacer
 *         SPAN.trailingBadgesContainer
 *       DIV.LeadingContent-module__container
 *       DIV.MainContent-module__container
 *       DIV.MetadataContainer-module__container  ← RIGHT zone
 *
 * Badge states:
 *   pending   → right zone, grey, non-clickable
 *   ready     → right zone, blue, clickable
 *   duplicate → left zone (before H3), red, clickable
 */

import { parseIssueLink } from '../lib/githubContext.js';

const BADGE_ATTR = 'data-repoowl-badge';
const PROCESSED_ATTR = 'data-repoowl-processed';

const OBSERVER_ROOT_SELECTORS = [
  'turbo-frame#repo-content-turbo-frame',
  '#js-repo-pjax-container',
  'main',
  'body',
];

/* ─── Badge factory ─────────────────────────────────────────────────── */
export function createBadge(issueNumber, status, duplicateIds = []) {
  const el = document.createElement('span');
  el.setAttribute(BADGE_ATTR, String(issueNumber));

  if (status === 'spam') {
    el.className = 'repoowl-badge repoowl-badge--duplicate'; // reuse red styling
    el.innerHTML = `<span class="repoowl-badge__icon">🚨</span> Spam / Invalid`;
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.setAttribute('aria-label', `Spam or invalid issue. Click for details.`);
  } else if (status === 'duplicate') {
    el.className = 'repoowl-badge repoowl-badge--duplicate';
    el.innerHTML = `<span class="repoowl-badge__icon">⚠️</span> Duplicate`;
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.setAttribute('aria-label', `Duplicate issue. Click for details.`);
  } else if (status === 'duplicate_right' || status === 'spam_right') {
    el.className = 'repoowl-badge repoowl-badge--duplicate-right';
    el.innerHTML = `<span class="repoowl-badge__icon">⚠️</span> Duplicate`;
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.setAttribute('aria-label', `Duplicate issue. Click for details.`);
  } else if (status === 'ready') {
    el.className = 'repoowl-badge repoowl-badge--ready';
    el.innerHTML = `<span class="repoowl-badge__icon">✨</span> AI Insights`;
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.setAttribute('aria-label', 'View AI-generated insights for this issue');
  } else {
    el.className = 'repoowl-badge repoowl-badge--pending';
    el.innerHTML = `<span class="repoowl-badge__icon">⏳</span> Pending`;
    el.setAttribute('aria-label', 'Analysis pending');
  }

  return el;
}

/* ─── Row detection ─────────────────────────────────────────────────── */
function findRowFromLink(link) {
  let el = link;
  for (let i = 0; i < 10; i++) {
    el = el?.parentElement;
    if (!el) break;
    if (
      (el.tagName === 'LI' && (el.className?.includes('ListItem') || el.className?.includes('IssueRow'))) ||
      el.getAttribute?.('role') === 'listitem' ||
      el.getAttribute?.('role') === 'row' ||
      el.id?.startsWith('issue_')
    ) {
      return el;
    }
  }

  return (
    link.closest('[id^="issue_"]') ??
    link.closest('li') ??
    link.closest('[role="listitem"]') ??
    link.closest('[role="row"]') ??
    link.parentElement?.parentElement ??
    null
  );
}

/* ─── Injection targets ─────────────────────────────────────────────── */
function findLeftTarget(row) {
  const createdAtContainer =
    row.querySelector('[data-testid="created-at"]') ??
    row.querySelector('[class*="Description-module"]') ??
    row.querySelector('[class*="Metadata-module"]');
  if (createdAtContainer) {
    return { container: createdAtContainer, mode: 'append' };
  }

  const titleContainer =
    row.querySelector('[data-listview-item-title-container="true"]') ??
    row.querySelector('[class*="Title-module__container"]') ??
    row.querySelector('h3');
  if (titleContainer) {
    return { container: titleContainer, mode: 'append' };
  }

  const titleLink =
    row.querySelector('a[data-testid="issue-pr-title-link"]') ??
    row.querySelector('a[data-hovercard-type="issue"]') ??
    row.querySelector('a[href*="/issues/"]');

  if (titleLink?.parentElement) {
    return { container: titleLink.parentElement, mode: 'append' };
  }

  return null;
}

function findRightTarget(row) {
  const container =
    row.querySelector('[class*="MetadataContainer-module__container"]') ??
    row.querySelector('[class*="trailingContent"]') ??
    row.querySelector('[class*="Metadata-module"]');
  if (container) {
    const assignees = container.querySelector('[data-testid="list-row-assignees"]');
    if (assignees) {
      return { container, beforeNode: assignees, mode: 'before' };
    }
    return { container, mode: 'append' };
  }

  const legacy =
    row.querySelector('[class*="text-right"]') ??
    row.querySelector('[class*="IssueRow-module__meta"]') ??
    row.querySelector('[class*="Title-module__container"]') ??
    row.querySelector('h3');
  return legacy ? { container: legacy, mode: 'append' } : null;
}

/* ─── Badge injection ───────────────────────────────────────────────── */
export function injectBadge(row, issueNumber, insight, onBadgeClick) {
  if (row.querySelector(`[${BADGE_ATTR}="${issueNumber}"]`)) return;

  const isPullRequestList = window.location.pathname.includes('/pulls');
  if (isPullRequestList) {
    const repoowlLabel = row.querySelector('a[data-name="repoowl-analyzed"]');
    if (repoowlLabel) {
      repoowlLabel.style.display = 'none'; // hide it natively
      
      const badge = document.createElement('span');
      badge.setAttribute(BADGE_ATTR, String(issueNumber));
      badge.className = 'repoowl-badge repoowl-badge--pr-review';
      badge.innerHTML = `<span style="display:inline-flex;align-items:center;gap:4px;color:#2da44e;font-weight:600;padding:2px 8px;border:1px solid #2da44e;border-radius:20px;background-color:transparent;font-size:12px;">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 500" width="14" height="14">
          <rect width="500" height="500" fill="#ffffff" rx="100" />
          <g stroke="#000000" stroke-linecap="round" stroke-linejoin="round">
            <path d="M 60 280 L 70 110 L 210 200 L 250 230 L 290 200 L 430 110 L 440 280" fill="none" stroke-width="32" />
            <circle cx="150" cy="300" r="90" fill="#ffffff" stroke-width="32" />
            <circle cx="350" cy="300" r="90" fill="#ffffff" stroke-width="32" />
            <path d="M 170 255 L 120 300 L 170 345" fill="none" stroke-width="32" />
            <path d="M 330 255 L 380 300 L 330 345" fill="none" stroke-width="32" />
            <path d="M 215 320 L 285 320 L 250 385 Z" fill="#000000" stroke-width="16" />
            <line x1="275" y1="415" x2="225" y2="465" stroke-width="32" />
          </g>
        </svg> Reviewed by RepoOwl
      </span>`;
      
      const rightTarget = findRightTarget(row);
      if (rightTarget) {
        if (rightTarget.mode === 'before') {
          rightTarget.container.insertBefore(badge, rightTarget.beforeNode);
        } else {
          rightTarget.container.appendChild(badge);
        }
      }
    }
    return; // Never show pending/ready badges for PRs, we strictly rely on labels.
  }

  const isDuplicate = insight?.is_processed === true && insight?.is_duplicate === true;
  const isSpam = insight?.is_processed === true && insight?.analysis_summary?.includes('[SPAM_DETECTED]');

  const isReady = insight?.is_processed === true && !isDuplicate && !isSpam;

  if (isDuplicate || isSpam) {
    const leftTarget = findLeftTarget(row);
    if (leftTarget) {
      const badge = createBadge(issueNumber, isSpam ? 'spam' : 'duplicate');
      badge.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); onBadgeClick(issueNumber); });
      badge.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onBadgeClick(issueNumber); } });
      
      if (leftTarget.mode === 'append') {
        leftTarget.container.appendChild(badge);
      } else if (leftTarget.mode === 'prepend') {
        leftTarget.container.insertBefore(badge, leftTarget.container.firstChild);
      } else {
        leftTarget.container.insertBefore(badge, leftTarget.beforeNode);
      }
    }
    
    // Inject placeholder duplicate/spam badge on the right so comments box doesn't shift
    const rightBadge = createBadge(issueNumber, isSpam ? 'spam_right' : 'duplicate_right');
    rightBadge.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); onBadgeClick(issueNumber); });
    rightBadge.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onBadgeClick(issueNumber); } });
    
    const rightTarget = findRightTarget(row);
    if (rightTarget) {
      if (rightTarget.mode === 'before') {
        rightTarget.container.insertBefore(rightBadge, rightTarget.beforeNode);
      } else {
        rightTarget.container.appendChild(rightBadge);
      }
    }
    
    return; // Done handling duplicates
  }

  // Right zone for ready/pending
  const status = isReady ? 'ready' : 'pending';
  const badge = createBadge(issueNumber, status);

  if (isReady) {
    badge.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); onBadgeClick(issueNumber); });
    badge.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onBadgeClick(issueNumber); } });
  }

  const rightTarget = findRightTarget(row);
  if (rightTarget) {
    if (rightTarget.mode === 'before') {
      rightTarget.container.insertBefore(badge, rightTarget.beforeNode);
    } else {
      rightTarget.container.appendChild(badge);
    }
  } else {
    // Last resort: append to the trailing badges container (inside title)
    const trailingContainer = row.querySelector('[class*="trailingBadgesContainer"]');
    if (trailingContainer) {
      trailingContainer.appendChild(badge);
    } else {
      row.appendChild(badge);
    }
  }
}

/* ─── Scanner ───────────────────────────────────────────────────────── */
export function scanIssueLinks(repositoryFullName, insightsCache, onBadgeClick) {
  const titleLinks = document.querySelectorAll('a[data-testid="issue-pr-title-link"]');
  const fallbackLinks = document.querySelectorAll(
    'a[data-hovercard-type="issue"], a[data-hovercard-type="pull_request"]'
  );
  // Universal fallback for GitHub's 2025/2026 React Issues list DOM
  const universalLinks = document.querySelectorAll(
    `a[href^="/${repositoryFullName}/issues/"], a[href^="https://github.com/${repositoryFullName}/issues/"]`
  );

  const candidateLinks =
    titleLinks.length > 0
      ? titleLinks
      : fallbackLinks.length > 0
      ? fallbackLinks
      : universalLinks;

  const seenIssues = new Set();
  for (const link of candidateLinks) {
    const href = link.getAttribute('href') ?? '';
    if (href.includes('/issues/new') || href.includes('/issues?')) continue;

    // Skip comment-anchor links or sidebar links
    if (href.includes('#issuecomment-')) continue;
    if (link.closest('#repoowl-sidebar-card, [role="navigation"], nav, aside')) continue;

    const parsed = parseIssueLink(href);
    if (!parsed || parsed.fullName !== repositoryFullName) continue;
    if (seenIssues.has(parsed.issueNumber)) continue;

    const row = findRowFromLink(link);
    if (!row) continue;
    seenIssues.add(parsed.issueNumber);

    const insight = insightsCache.byNumber.get(parsed.issueNumber) ?? null;
    injectBadge(row, parsed.issueNumber, insight, onBadgeClick);
  }
}

/* ─── Observer ──────────────────────────────────────────────────────── */
export function observeIssueList(repositoryFullName, insightsCache, onBadgeClick) {
  const observedRoot = document.body;

  let debounceTimer = null;

  const runScan = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (observedRoot.getAttribute(PROCESSED_ATTR) === 'busy') return;
      observedRoot.setAttribute(PROCESSED_ATTR, 'busy');
      try {
        scanIssueLinks(repositoryFullName, insightsCache, onBadgeClick);
      } finally {
        observedRoot.removeAttribute(PROCESSED_ATTR);
      }
    }, 150);
  };

  runScan();

  const observer = new MutationObserver(runScan);
  observer.observe(observedRoot, { childList: true, subtree: true });

  return observer;
}
