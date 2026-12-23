import { observeIssueList } from './badgeInjector.js';
import { observeIssueDetail } from './issueDetailInjector.js';
import { injectPRBadges } from './prDetailInjector.js';
import {
  fetchRepositoryInsights,
  fetchIssueInsight,
  fetchPullRequestInsights,
} from './fetchIssueInsights.js';
import { parseGitHubIssuesPage } from '../lib/githubContext.js';
import { openInsightsOverlay } from '../overlay/OverlayRoot.jsx';

import contentCss from './content.css?inline';

const STORAGE_KEY = 'trackedRepositories';
const DEFAULT_REPO = 'Turing-agent/RepoOwl-core';

let currentObserver = null;

function injectContentStyles() {
  if (document.getElementById('repoowl-content-styles')) return;
  const style = document.createElement('style');
  style.id = 'repoowl-content-styles';
  style.textContent = contentCss;
  document.head.appendChild(style);
}

function showUntrackedWarning() {
  if (document.getElementById('repoowl-untracked-warning')) return;

  const container =
    document.querySelector('turbo-frame#repo-content-turbo-frame') ||
    document.querySelector('#js-repo-pjax-container') ||
    document.querySelector('main');
  if (!container) return;

  const warningDiv = document.createElement('div');
  warningDiv.id = 'repoowl-untracked-warning';
  warningDiv.className = 'repoowl-untracked-warning';
  warningDiv.innerHTML = `
    <div style="padding: 16px; margin: 16px; background-color: var(--color-attention-subtle, #fff8c5); border: 1px solid var(--color-attention-muted, rgba(212,167,44,0.4)); border-radius: 6px; display: flex; align-items: center; justify-content: space-between; color: var(--color-fg-default, #24292f); position: relative;">
      <button class="repoowl-close-btn" style="position: absolute; top: 8px; left: 8px; background: none; border: none; cursor: pointer; color: var(--color-fg-muted, #57606a); padding: 4px; display: flex; align-items: center; justify-content: center;" aria-label="Close" title="Close">
        <svg aria-hidden="true" height="14" viewBox="0 0 16 16" width="14" fill="currentColor">
          <path d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.749.749 0 0 1 1.275.326.749.749 0 0 1-.215.734L9.06 8l3.22 3.22a.749.749 0 0 1-.326 1.275.749.749 0 0 1-.734-.215L8 9.06l-3.22 3.22a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z"></path>
        </svg>
      </button>
      <div style="margin-left: 20px;">
        <strong>RepoOwl:</strong> This repository is not tracked yet. Add it in settings to display plugin insights.
      </div>
      <button class="repoowl-settings-btn" style="background-color: var(--color-success-emphasis, #2da44e); color: var(--color-fg-on-emphasis, #ffffff); border: none; padding: 5px 16px; border-radius: 6px; font-weight: bold; cursor: pointer;">
        Configure Repository
      </button>
    </div>
  `;

  warningDiv.querySelector('.repoowl-settings-btn').addEventListener('click', () => {
    chrome.runtime.sendMessage({ action: 'open_settings' });
  });
  warningDiv.querySelector('.repoowl-close-btn').addEventListener('click', () => {
    warningDiv.remove();
  });

  container.insertBefore(warningDiv, container.firstChild);
}

/**
 * Pure read-only bootstrap:
 * All analysis (duplicate detection, codebase awareness, PR review, Turing-agent)
 * runs server-side inside org-owned GitHub Actions / plugin services and writes
 * verdicts directly onto GitHub comments & labels. The extension only reads and renders.
 */
function cleanupInjectedBadges() {
  document.querySelectorAll('[data-repoowl-badge]').forEach((el) => el.remove());
  document.getElementById('repoowl-untracked-warning')?.remove();
}

async function bootstrap() {
  if (currentObserver) {
    currentObserver.disconnect();
    currentObserver = null;
  }

  const page = parseGitHubIssuesPage();
  cleanupInjectedBadges();
  if (!page) return;

  injectContentStyles();

  let isTracked = true;
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    const result = await new Promise((resolve) =>
      chrome.storage.local.get([STORAGE_KEY], resolve)
    );
    const repos = Array.isArray(result[STORAGE_KEY]) ? result[STORAGE_KEY] : [DEFAULT_REPO];
    isTracked = repos.includes(page.repository.fullName);
  }

  if (!isTracked) {
    showUntrackedWarning();
    return;
  }

  if (page.type === 'new') {
    // Contributor draft LLM checks removed from browser — org plugins run server-side on open.
    return;
  }

  if (page.type === 'pr_detail') {
    injectPRBadges();
    return;
  }

  // Phase 1: Instant paint from local cache (written after GitHub API fetches)
  const cacheKey =
    page.type === 'pr_list'
      ? `pr_cache_${page.repository.fullName}`
      : `issue_cache_${page.repository.fullName}`;

  const liveInsights = { byNumber: new Map(), byId: new Map(), error: null };
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const cacheResult = await chrome.storage.local.get([cacheKey]);
      const cachedRows = cacheResult[cacheKey] || [];
      for (const row of cachedRows) {
        const num = row.pr_number ?? row.issue_number;
        if (num != null) {
          liveInsights.byNumber.set(num, { ...row, is_processed: true });
          liveInsights.byId.set(num, { ...row, is_processed: true });
        }
      }
    }
  } catch (e) {
    console.warn('[RepoOwl] Could not read local cache:', e);
  }

  const handleBadgeClick = (issueNumber) => {
    const initialInsight = liveInsights.byNumber.get(issueNumber) ?? null;
    openInsightsOverlay({
      repositoryFullName: page.repository.fullName,
      issueNumber,
      initialInsight,
      insightsById: liveInsights.byId,
    });
  };

  if (page.type === 'list' || page.type === 'pr_list') {
    const fetchFunc = page.type === 'pr_list' ? fetchPullRequestInsights : fetchRepositoryInsights;
    currentObserver = observeIssueList(page.repository.fullName, liveInsights, handleBadgeClick);

    fetchFunc(page.repository.fullName)
      .then((fresh) => {
        if (fresh.error) {
          console.warn('[RepoOwl]', fresh.error);
          return;
        }
        liveInsights.byNumber = fresh.byNumber;
        liveInsights.byId = fresh.byId;

        if (typeof chrome !== 'undefined' && chrome.storage?.local) {
          chrome.storage.local
            .set({ [cacheKey]: Array.from(fresh.byNumber.values()) })
            .catch(() => {});
        }

        document.querySelectorAll('[data-repoowl-badge]').forEach((el) => el.remove());
      })
      .catch((err) => console.warn('[RepoOwl] Background GitHub fetch error:', err));

    return;
  }

  // Issue detail page: paint cached badge, then load canonical <!-- repoowl-analysis --> comment
  currentObserver = observeIssueDetail(
    page.repository.fullName,
    page.issueNumber,
    liveInsights,
    handleBadgeClick
  );

  fetchIssueInsight(page.repository.fullName, page.issueNumber)
    .then(({ data }) => {
      if (!data) return;
      const expected = `/${page.repository.fullName}/issues/${page.issueNumber}`;
      if (window.location.pathname.replace(/\/+$/, '') !== expected) return;
      liveInsights.byNumber.set(page.issueNumber, data);
      liveInsights.byId.set(page.issueNumber, data);
      document.querySelectorAll('[data-repoowl-badge]').forEach((el) => el.remove());
    })
    .catch((err) => console.warn('[RepoOwl] Issue detail fetch error:', err));
}

bootstrap().catch((err) => console.warn('[RepoOwl] bootstrap error:', err));

let lastBootPath = window.location.pathname;
const checkSpaNav = () => {
  if (window.location.pathname !== lastBootPath) {
    lastBootPath = window.location.pathname;
    bootstrap().catch((err) => console.warn('[RepoOwl] SPA nav bootstrap error:', err));
  }
};

document.addEventListener('turbo:load', () => {
  lastBootPath = window.location.pathname;
  bootstrap().catch((err) => console.warn('[RepoOwl] turbo:load bootstrap error:', err));
});

document.addEventListener('pjax:end', () => {
  lastBootPath = window.location.pathname;
  bootstrap().catch((err) => console.warn('[RepoOwl] pjax:end bootstrap error:', err));
});

setInterval(checkSpaNav, 600);
