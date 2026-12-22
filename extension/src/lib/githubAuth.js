/**
 * Serverless GitHub Authentication Helper (Zero-DB, No Supabase)
 *
 * Supports:
 *   1. GitHub OAuth Device Flow (requires public VITE_GITHUB_CLIENT_ID; no client secret or backend needed)
 *   2. Direct GitHub Personal Access Token (PAT) fallback (scopes: repo, workflow, read:org)
 */

const GITHUB_CLIENT_ID = import.meta.env?.VITE_GITHUB_CLIENT_ID || '';

export const REQUIRED_GITHUB_SCOPES = 'repo workflow read:org';

export function hasDeviceFlowConfig() {
  return Boolean(GITHUB_CLIENT_ID && !GITHUB_CLIENT_ID.startsWith('YOUR_'));
}

export async function startGitHubDeviceFlow() {
  if (!hasDeviceFlowConfig()) {
    throw new Error('Set VITE_GITHUB_CLIENT_ID in extension env to enable OAuth login, or use a GitHub PAT.');
  }

  const res = await fetch('https://github.com/login/device/code', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: GITHUB_CLIENT_ID,
      scope: REQUIRED_GITHUB_SCOPES,
    }),
  });
  if (!res.ok) {
    throw new Error(`GitHub device flow failed (${res.status}).`);
  }
  return res.json(); // { device_code, user_code, verification_uri, expires_in, interval }
}

export async function pollGitHubDeviceTokenOnce(deviceCode) {
  const res = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: GITHUB_CLIENT_ID,
      device_code: deviceCode,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    }),
  });
  return res.json();
}

export async function pollGitHubDeviceToken(deviceCode, intervalSec = 5, expiresInSec = 900) {
  const deadline = Date.now() + expiresInSec * 1000;
  let waitMs = Math.max(5, intervalSec) * 1000;

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, waitMs));
    const data = await pollGitHubDeviceTokenOnce(deviceCode);
    if (data.access_token) return data.access_token;
    if (data.error === 'slow_down') {
      waitMs += 5000;
      continue;
    }
    if (data.error === 'authorization_pending') continue;
    throw new Error(data.error_description || data.error || 'GitHub authorization failed.');
  }

  throw new Error('GitHub authorization timed out.');
}

export async function fetchGitHubUser(token) {
  const res = await fetch('https://api.github.com/user', {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
    },
  });
  if (!res.ok) throw new Error(`Invalid GitHub token (${res.status}).`);
  return res.json();
}

export async function fetchUserRepos(token) {
  const repos = await fetchAllAccessibleRepos(token);
  return repos.filter((r) => r.permissions?.push || r.permissions?.admin);
}

/**
 * Fetches ALL repositories the connected user can access:
 * owned, collaborator, and organization member repos (paginated).
 */
export async function fetchAllAccessibleRepos(token, maxPages = 3) {
  const all = [];
  for (let page = 1; page <= maxPages; page++) {
    const res = await fetch(
      `https://api.github.com/user/repos?affiliation=owner,collaborator,organization_member&sort=updated&per_page=100&page=${page}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
        },
      }
    );
    if (!res.ok) break;
    const batch = await res.json();
    if (!Array.isArray(batch) || batch.length === 0) break;
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all;
}

/**
 * Fetches pending collaborator / organization repository invitations.
 */
export async function fetchPendingRepoInvitations(token) {
  const res = await fetch('https://api.github.com/user/repository_invitations?per_page=50', {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
    },
  });
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

/**
 * Accepts a pending collaborator invitation on GitHub.
 */
export async function acceptRepoInvitation(token, invitationId) {
  const res = await fetch(`https://api.github.com/user/repository_invitations/${invitationId}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
    },
  });
  if (res.ok || res.status === 204) return { ok: true };
  let message = `HTTP ${res.status}`;
  try {
    const body = await res.json();
    if (body?.message) message = body.message;
  } catch {
    // ignore
  }
  return { ok: false, status: res.status, message };
}
