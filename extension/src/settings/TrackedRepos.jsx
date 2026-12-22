import { useState, useEffect, useCallback, useMemo } from 'react';
import { INSTALLER_VERSION } from '../background/githubInstaller.js';
import {
  fetchAllAccessibleRepos,
  fetchPendingRepoInvitations,
  acceptRepoInvitation,
} from '../lib/githubAuth.js';

const STORAGE_KEY = 'trackedRepositories';
const CONFIG_KEY = 'repoOwlConfig';
const DEFAULT_REPO = 'Turing-agent/RepoOwl-core';

function getRoleBadge(repo) {
  if (repo.permissions?.admin) return { label: 'Admin', bg: '#dafbe1', color: '#1a7f37', border: '#82e298' };
  if (repo.permissions?.push) return { label: 'Write', bg: '#ddf4ff', color: '#0969da', border: '#54aeff' };
  return { label: 'Read', bg: '#f6f8fa', color: '#57606a', border: '#d0d7de' };
}

export function TrackedRepos() {
  const [repos, setRepos] = useState([]);
  const [newRepo, setNewRepo] = useState('');
  const [status, setStatus] = useState({ type: '', message: '' });
  const [setupLogs, setSetupLogs] = useState([]);
  const [installing, setInstalling] = useState(null);
  const [installerVersions, setInstallerVersions] = useState({});

  const [githubToken, setGithubToken] = useState('');
  const [accessibleRepos, setAccessibleRepos] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [loadingAccessible, setLoadingAccessible] = useState(false);
  const [acceptingId, setAcceptingId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.get([STORAGE_KEY, CONFIG_KEY, 'repoOwlInstallerVersions'], (result) => {
        const saved =
          Array.isArray(result[STORAGE_KEY]) && result[STORAGE_KEY].length > 0
            ? result[STORAGE_KEY]
            : [DEFAULT_REPO];
        setRepos(saved);
        setInstallerVersions(result.repoOwlInstallerVersions || {});
        setGithubToken(result[CONFIG_KEY]?.githubToken || '');
      });

      const onChanged = (changes, area) => {
        if (area === 'local' && changes[CONFIG_KEY]?.newValue) {
          setGithubToken(changes[CONFIG_KEY].newValue.githubToken || '');
        }
      };
      chrome.storage.onChanged?.addListener(onChanged);
      return () => chrome.storage.onChanged?.removeListener(onChanged);
    } else {
      setRepos([DEFAULT_REPO]);
    }
  }, []);

  const loadAccessible = useCallback(async (token) => {
    if (!token) {
      setAccessibleRepos([]);
      setInvitations([]);
      return;
    }
    setLoadingAccessible(true);
    try {
      const [repoList, inviteList] = await Promise.all([
        fetchAllAccessibleRepos(token),
        fetchPendingRepoInvitations(token),
      ]);
      setAccessibleRepos(repoList);
      setInvitations(inviteList);
    } catch {
      // keep existing list
    } finally {
      setLoadingAccessible(false);
    }
  }, []);

  useEffect(() => {
    loadAccessible(githubToken);
  }, [githubToken, loadAccessible]);

  useEffect(() => {
    const logListener = (msg) => {
      if (msg.action === 'sync_progress' && msg.message) {
        setSetupLogs((prev) => [...prev.slice(-49), msg.message]);
      }
    };
    if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
      chrome.runtime.onMessage.addListener(logListener);
      return () => chrome.runtime.onMessage.removeListener(logListener);
    }
  }, []);

  const saveRepos = (next) => {
    setRepos(next);
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.set({ [STORAGE_KEY]: next });
    }
  };

  const addRepoByName = (fullName) => {
    const repo = fullName.trim();
    if (!repo || repo.split('/').length !== 2) {
      setStatus({ type: 'error', message: 'Repository must be in owner/repo format.' });
      return;
    }
    if (repos.includes(repo)) {
      setStatus({ type: 'error', message: `${repo} is already tracked.` });
      return;
    }
    saveRepos([repo, ...repos]);
    setStatus({ type: 'success', message: `Added ${repo}.` });
  };

  const handleAdd = (e) => {
    e.preventDefault();
    addRepoByName(newRepo);
    setNewRepo('');
  };

  const handleDelete = (repo) => {
    saveRepos(repos.filter((r) => r !== repo));
    setStatus({ type: 'success', message: `Removed ${repo}.` });
  };

  const handleAcceptInvite = async (invite) => {
    if (!githubToken) return;
    const fullName = invite.repository?.full_name;
    setAcceptingId(invite.id);
    try {
      const result = await acceptRepoInvitation(githubToken, invite.id);
      if (result.ok && fullName) {
        setInvitations((prev) => prev.filter((i) => i.id !== invite.id));
        if (!repos.includes(fullName)) saveRepos([fullName, ...repos]);
        setStatus({ type: 'success', message: `Accepted invite and tracked ${fullName}.` });
        loadAccessible(githubToken);
      } else {
        setStatus({
          type: 'error',
          message: `Failed accepting invite for ${fullName || 'repo'} (${result.message || 'error'}). If this is an org repo, grant OAuth access at github.com/settings/applications or accept at github.com/${fullName}/invitations.`,
        });
      }
    } finally {
      setAcceptingId(null);
    }
  };

  const handleInstallPlugins = (repo) => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    chrome.storage.local.get([CONFIG_KEY], (result) => {
      const keys = result[CONFIG_KEY] || {};
      const pat = keys.githubToken || window.prompt(`Enter GitHub PAT (repo + workflow scopes) for ${repo}:`);
      if (!pat) return;

      setInstalling(repo);
      setSetupLogs([`--- Installing RepoOwl plugin workflows in ${repo} ---`]);
      setStatus({ type: '', message: '' });

      chrome.runtime.sendMessage(
        {
          action: 'initialize_repoowl_pr',
          repoName: repo,
          githubPat: pat,
          groqApiKey: keys.groqApiKey || '',
          turingEnabled: Boolean(keys.turingEnabled),
          turingBackendUrl: keys.turingBackendUrl || '',
        },
        (response) => {
          setInstalling(null);
          if (chrome.runtime.lastError) {
            setStatus({ type: 'error', message: chrome.runtime.lastError.message });
            return;
          }
          if (response?.success) {
            setStatus({ type: 'success', message: `Plugin workflows installed in ${repo}.` });
            const nextVersions = { ...installerVersions, [repo]: response.version ?? INSTALLER_VERSION };
            setInstallerVersions(nextVersions);
            chrome.storage.local.set({ repoOwlInstallerVersions: nextVersions });
          } else {
            setStatus({ type: 'error', message: response?.error || 'Installation failed.' });
          }
        }
      );
    });
  };

  // Filter right-hand list using either the dedicated search box or Add Repository input
  const activeFilter = (searchQuery || newRepo).trim().toLowerCase();
  const filteredAccessible = useMemo(() => {
    if (!activeFilter) return accessibleRepos;
    return accessibleRepos.filter(
      (r) =>
        r.full_name.toLowerCase().includes(activeFilter) ||
        (r.owner?.login || '').toLowerCase().includes(activeFilter)
    );
  }, [accessibleRepos, activeFilter]);

  const filteredInvites = useMemo(() => {
    if (!activeFilter) return invitations;
    return invitations.filter((i) =>
      (i.repository?.full_name || '').toLowerCase().includes(activeFilter)
    );
  }, [invitations, activeFilter]);

  return (
    <>
      <div className="ro-panel-badge">Org Plugins</div>
      <h1 className="ro-panel-title">Tracked Repositories</h1>
      <p className="ro-panel-desc">
        The extension displays read-only badges and overlays for tracked repositories using
        GitHub comments generated by org-owned plugin workflows. No contributor database required.
      </p>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.15fr) minmax(320px, 1fr)',
          gap: '20px',
          alignItems: 'start',
          maxWidth: '1120px',
        }}
      >
        {/* ── Left Column: Add + Tracked List ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
          <div className="ro-section" style={{ marginBottom: 0 }}>
            <h2 className="ro-section-title">Add Repository</h2>
            <form onSubmit={handleAdd} className="ro-field" style={{ display: 'flex', gap: '10px', marginBottom: 0 }}>
              <input
                type="text"
                className="ro-input"
                placeholder="owner/repo (filters accessible list →)"
                value={newRepo}
                onChange={(e) => setNewRepo(e.target.value)}
                spellCheck={false}
              />
              <button type="submit" className="ro-btn ro-btn--primary">Add</button>
            </form>
            {status.message && (
              <p className={`ro-status ro-status--${status.type}`} style={{ marginTop: '12px' }}>
                {status.message}
              </p>
            )}
          </div>

          <div className="ro-section" style={{ marginBottom: 0 }}>
            <h2 className="ro-section-title">Tracked Repositories ({repos.length})</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {repos.map((repo) => {
                const installed = (installerVersions[repo] ?? 0) >= INSTALLER_VERSION;
                return (
                  <div
                    key={repo}
                    style={{
                      border: '1px solid #d0d7de',
                      borderRadius: '6px',
                      padding: '12px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '12px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: '14px', wordBreak: 'break-all' }}>{repo}</strong>
                      <div style={{ fontSize: '12px', color: installed ? '#1a7f37' : '#57606a', marginTop: '2px' }}>
                        {installed ? '✓ Plugin workflows installed' : 'Zero-DB viewer active'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        type="button"
                        className="ro-btn ro-btn--primary"
                        onClick={() => handleInstallPlugins(repo)}
                        disabled={installing === repo}
                      >
                        {installing === repo ? 'Installing…' : installed ? 'Update Workflows' : 'Install Workflows'}
                      </button>
                      <button
                        type="button"
                        className="ro-btn ro-btn--secondary"
                        style={{ color: '#cf222e' }}
                        onClick={() => handleDelete(repo)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {setupLogs.length > 0 && (
            <div className="ro-section" style={{ marginBottom: 0 }}>
              <h2 className="ro-section-title">Installer Logs</h2>
              <div
                style={{
                  background: '#1f2328',
                  color: '#e6edf3',
                  fontFamily: 'monospace',
                  fontSize: '11px',
                  padding: '12px',
                  borderRadius: '6px',
                  maxHeight: '200px',
                  overflowY: 'auto',
                  whiteSpace: 'pre-wrap',
                }}
              >
                {setupLogs.map((l, i) => (
                  <div key={i}>{l}</div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* ── Right Column: Accessible Repos & Pending Invites ── */}
        <div className="ro-section" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', gap: '8px' }}>
            <h2 className="ro-section-title" style={{ marginBottom: 0 }}>
              Accessible Repos ({filteredAccessible.length})
            </h2>
            {githubToken && (
              <button
                type="button"
                className="ro-btn ro-btn--secondary"
                style={{ fontSize: '11px', padding: '3px 10px' }}
                onClick={() => loadAccessible(githubToken)}
                disabled={loadingAccessible}
              >
                {loadingAccessible ? 'Refreshing…' : 'Refresh'}
              </button>
            )}
          </div>

          {!githubToken ? (
            <div style={{ fontSize: '12px', color: '#57606a', padding: '12px', background: '#f6f8fa', borderRadius: '6px', border: '1px solid #d0d7de' }}>
              Connect GitHub under <strong>GitHub Auth</strong> to automatically list all owned,
              collaborator, organization, and pending-invite repositories.
            </div>
          ) : (
            <>
              <div style={{ fontSize: '11px', color: '#57606a', marginBottom: '8px' }}>
                Missing an org repo?{' '}
                <a href="https://github.com/settings/applications" target="_blank" rel="noreferrer" style={{ color: '#0969da' }}>
                  Grant org access in GitHub Settings ↗
                </a>
              </div>
              <input
                type="text"
                className="ro-input"
                placeholder="Search accessible repos & orgs…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                spellCheck={false}
                style={{ marginBottom: '10px', fontSize: '12px' }}
              />

              {/* Pending Collaborator Invitations */}
              {filteredInvites.length > 0 && (
                <div style={{ marginBottom: '12px' }}>
                  <div style={{ fontSize: '11px', fontWeight: 600, color: '#9a6700', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    Pending Collaborator Invites ({filteredInvites.length})
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {filteredInvites.map((invite) => {
                      const fullName = invite.repository?.full_name || 'Unknown repo';
                      return (
                        <div
                          key={invite.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '8px',
                            padding: '8px 10px',
                            background: '#fff8c5',
                            border: '1px solid #d4a72c',
                            borderRadius: '6px',
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '12px', fontWeight: 600, color: '#1f2328', wordBreak: 'break-all' }}>
                              {fullName}
                            </div>
                            <div style={{ fontSize: '10px', color: '#9a6700' }}>
                              Invited by @{invite.inviter?.login || 'owner'} · {invite.permissions || 'collaborator'}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="ro-btn ro-btn--primary"
                            style={{ fontSize: '11px', padding: '4px 10px', whiteSpace: 'nowrap' }}
                            disabled={acceptingId === invite.id}
                            onClick={() => handleAcceptInvite(invite)}
                          >
                            {acceptingId === invite.id ? 'Accepting…' : 'Accept & Add'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Accessible Repositories List */}
              <div
                style={{
                  maxHeight: '460px',
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                  paddingRight: '2px',
                }}
              >
                {loadingAccessible && accessibleRepos.length === 0 ? (
                  <div style={{ fontSize: '12px', color: '#57606a', padding: '12px 0', textAlign: 'center' }}>
                    Loading accessible repositories…
                  </div>
                ) : filteredAccessible.length === 0 ? (
                  <div style={{ fontSize: '12px', color: '#57606a', padding: '12px 0', textAlign: 'center' }}>
                    No matching repositories found.
                  </div>
                ) : (
                  filteredAccessible.map((repo) => {
                    const isTracked = repos.includes(repo.full_name);
                    const badge = getRoleBadge(repo);
                    return (
                      <div
                        key={repo.full_name}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '8px 10px',
                          border: '1px solid #d0d7de',
                          borderRadius: '6px',
                          background: isTracked ? '#f6f8fa' : '#ffffff',
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <a
                            href={repo.html_url}
                            target="_blank"
                            rel="noreferrer"
                            style={{ fontSize: '12px', fontWeight: 600, color: '#0969da', textDecoration: 'none', wordBreak: 'break-all' }}
                          >
                            {repo.full_name}
                          </a>
                          <div style={{ display: 'flex', gap: '4px', marginTop: '3px', flexWrap: 'wrap', alignItems: 'center' }}>
                            <span style={{ fontSize: '10px', fontWeight: 600, padding: '1px 6px', borderRadius: '999px', background: badge.bg, color: badge.color, border: `1px solid ${badge.border}` }}>
                              {badge.label}
                            </span>
                            {repo.private && (
                              <span style={{ fontSize: '10px', padding: '1px 6px', borderRadius: '999px', background: '#f6f8fa', color: '#57606a', border: '1px solid #d0d7de' }}>
                                Private
                              </span>
                            )}
                            {repo.owner?.type === 'Organization' && (
                              <span style={{ fontSize: '10px', padding: '1px 6px', borderRadius: '999px', background: '#fbefff', color: '#8250df', border: '1px solid #d8b9ff' }}>
                                Org
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          className={`ro-btn ${isTracked ? 'ro-btn--secondary' : 'ro-btn--primary'}`}
                          style={{ fontSize: '11px', padding: '4px 10px', whiteSpace: 'nowrap' }}
                          disabled={isTracked}
                          onClick={() => addRepoByName(repo.full_name)}
                        >
                          {isTracked ? 'Added ✓' : '+ Add'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
