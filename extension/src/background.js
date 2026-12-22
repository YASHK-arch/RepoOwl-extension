/**
 * RepoOwl Background Service Worker (Zero-DB Plugin Architecture)
 *
 * No Supabase, no browser-side LLM calls, no contributor sync queues.
 * Only handles:
 *   - opening extension settings
 *   - installing GitHub Actions plugin workflows into org repositories
 *   - saving path_labels / triage_config inside repoowl.json
 */

import { initializeRepoOwl, INSTALLER_VERSION } from './background/githubInstaller.js';

function createBroadcast(logType) {
  return (message) => {
    chrome.runtime
      .sendMessage({ action: 'sync_progress', log_type: logType, message })
      .catch(() => {});
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.action === 'open_settings') {
    chrome.runtime.openOptionsPage();
    return false;
  }

  if (message.action === 'initialize_repoowl_pr') {
    const logs = [];
    const broadcast = (msg) => {
      logs.push(msg);
      createBroadcast('pr')(msg);
    };
    initializeRepoOwl(
      message.repoName,
      message.githubPat,
      message.groqApiKey,
      broadcast,
      message.turingBackendUrl,
      Boolean(message.turingEnabled)
    )
      .then(() => sendResponse({ success: true, logs, version: INSTALLER_VERSION }))
      .catch((err) => sendResponse({ error: err.message, logs }));
    return true;
  }

  if (message.action === 'save_path_labels') {
    saveRepoOwlJsonField(message.repoName, 'path_labels', message.pathLabels)
      .then(() => sendResponse({ success: true }))
      .catch((err) => sendResponse({ error: err.message }));
    return true;
  }

  if (message.action === 'save_triage_config') {
    saveRepoOwlJsonField(message.repoName, 'triage_config', message.triageConfig)
      .then(() => sendResponse({ success: true }))
      .catch((err) => sendResponse({ error: err.message }));
    return true;
  }

  return false;
});

async function saveRepoOwlJsonField(repoFullName, field, value) {
  const storage = await chrome.storage.local.get(['repoOwlConfig']);
  const pat = storage.repoOwlConfig?.githubToken;
  if (!pat) {
    throw new Error('GitHub PAT is required to update repoowl.json.');
  }

  const headers = {
    Authorization: `Bearer ${pat}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
  };

  const url = `https://api.github.com/repos/${repoFullName}/contents/repoowl.json`;
  let existing = {};
  let sha = undefined;

  const getRes = await fetch(url, { headers });
  if (getRes.ok) {
    const data = await getRes.json();
    sha = data.sha;
    try {
      existing = JSON.parse(atob((data.content || '').replace(/\n/g, '')));
    } catch {
      existing = {};
    }
  }

  const updated = { ...existing, [field]: value };
  const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(updated, null, 2))));
  const putRes = await fetch(url, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      message: `chore(repoowl): update ${field} in repoowl.json`,
      content: encoded,
      ...(sha ? { sha } : {}),
    }),
  });

  if (!putRes.ok) {
    const err = await putRes.text();
    throw new Error(`Failed updating repoowl.json: ${err}`);
  }
}
