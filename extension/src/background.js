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
import {
  startGitHubDeviceFlow,
  pollGitHubDeviceToken,
  pollGitHubDeviceTokenOnce,
  fetchGitHubUser,
} from './lib/githubAuth.js';

const PENDING_DEVICE_KEY = 'repoOwlPendingDeviceAuth';
const CONFIG_STORAGE_KEY = 'repoOwlConfig';
let activeDevicePollId = 0;

async function finalizeDeviceToken(token) {
  const user = await fetchGitHubUser(token);
  const stored = await chrome.storage.local.get([CONFIG_STORAGE_KEY]);
  const merged = { ...(stored[CONFIG_STORAGE_KEY] || {}), githubToken: token, githubLogin: user.login };
  await chrome.storage.local.set({ [CONFIG_STORAGE_KEY]: merged });
  await chrome.storage.local.remove([PENDING_DEVICE_KEY]);
  chrome.runtime
    .sendMessage({ action: 'github_device_auth_complete', config: merged })
    .catch(() => {});
  return merged;
}

async function runDevicePollLoop(pollId, pending) {
  try {
    const token = await pollGitHubDeviceToken(pending.device_code, pending.interval || 5, Math.max(30, Math.floor((pending.expires_at - Date.now()) / 1000)));
    if (pollId !== activeDevicePollId) return;
    await finalizeDeviceToken(token);
  } catch (err) {
    if (pollId !== activeDevicePollId) return;
    await chrome.storage.local.set({
      [PENDING_DEVICE_KEY]: { ...pending, status: 'error', error: err.message },
    });
    chrome.runtime
      .sendMessage({ action: 'github_device_auth_error', error: err.message })
      .catch(() => {});
  }
}

function createBroadcast(logType) {
  return (message) => {
    chrome.runtime
      .sendMessage({ action: 'sync_progress', log_type: logType, message })
      .catch(() => {});
  };
}

chrome.runtime.onInstalled?.addListener(() => {
  // Drop any stale pending device code from a previous extension version/reload
  chrome.storage.local.remove([PENDING_DEVICE_KEY]).catch(() => {});
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.action === 'open_settings') {
    chrome.runtime.openOptionsPage();
    return false;
  }

  if (message.action === 'start_github_device_flow') {
    const pollId = ++activeDevicePollId;
    startGitHubDeviceFlow()
      .then(async (info) => {
        const pending = {
          device_code: info.device_code,
          user_code: info.user_code,
          verification_uri: info.verification_uri,
          interval: info.interval || 5,
          expires_at: Date.now() + (info.expires_in || 900) * 1000,
          status: 'waiting',
        };
        await chrome.storage.local.set({ [PENDING_DEVICE_KEY]: pending });
        sendResponse({
          success: true,
          info: { user_code: pending.user_code, verification_uri: pending.verification_uri, expires_at: pending.expires_at, status: 'waiting' },
        });
        runDevicePollLoop(pollId, pending);
      })
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (message.action === 'check_pending_github_device_flow') {
    (async () => {
      const res = await chrome.storage.local.get([PENDING_DEVICE_KEY, CONFIG_STORAGE_KEY]);
      if (res[CONFIG_STORAGE_KEY]?.githubToken) {
        return { completed: true, config: res[CONFIG_STORAGE_KEY] };
      }
      const pending = res[PENDING_DEVICE_KEY];
      if (!pending || !pending.device_code || pending.expires_at <= Date.now()) {
        return { completed: false, pending: false };
      }
      const data = await pollGitHubDeviceTokenOnce(pending.device_code);
      if (data.access_token) {
        activeDevicePollId++;
        const merged = await finalizeDeviceToken(data.access_token);
        return { completed: true, config: merged };
      }
      if (data.error === 'authorization_pending' || data.error === 'slow_down') {
        const pollId = ++activeDevicePollId;
        runDevicePollLoop(pollId, pending);
        return { completed: false, pending: true, user_code: pending.user_code };
      }
      await chrome.storage.local.remove([PENDING_DEVICE_KEY]);
      return { completed: false, pending: false, error: data.error_description || data.error };
    })()
      .then((out) => sendResponse(out))
      .catch((err) => sendResponse({ completed: false, error: err.message }));
    return true;
  }

  if (message.action === 'cancel_github_device_flow') {
    activeDevicePollId++;
    chrome.storage.local.remove([PENDING_DEVICE_KEY]).catch(() => {});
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
