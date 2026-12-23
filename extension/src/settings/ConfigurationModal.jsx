import { useState, useEffect } from 'react';
import {
  hasDeviceFlowConfig,
  fetchGitHubUser,
  fetchUserRepos,
} from '../lib/githubAuth.js';
import './ConfigurationModal.css';

const STORAGE_KEY = 'repoOwlConfig';
const PENDING_DEVICE_KEY = 'repoOwlPendingDeviceAuth';
const TRACKED_KEY = 'trackedRepositories';
const CLI_CMD = 'npm run setup:repo';
const CLI_CMD_TURING = 'npm run setup:repo -- --with-turing';

export function ConfigurationModal({ onClose, onComplete, initialConfig = {}, isSetupWindow = false }) {
  const [step, setStep] = useState(initialConfig.githubToken ? 2 : 1);
  const [config, setConfig] = useState({
    githubToken: '',
    githubLogin: '',
    groqApiKey: '',
    turingEnabled: false,
    turingBackendUrl: '',
    ...initialConfig,
  });
  const [repos, setRepos] = useState([]);
  const [selectedRepo, setSelectedRepo] = useState('');
  const [deviceInfo, setDeviceInfo] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [copied, setCopied] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);

  const copyTextSafe = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch {
        return false;
      }
    }
  };

  // Restore any in-flight device code ONLY if it's still valid with GitHub
  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    chrome.storage.local.get([PENDING_DEVICE_KEY, STORAGE_KEY], (res) => {
      if (res[STORAGE_KEY]?.githubToken) return;
      const pending = res[PENDING_DEVICE_KEY];
      if (!pending || pending.expires_at <= Date.now()) {
        chrome.storage.local.remove([PENDING_DEVICE_KEY]).catch(() => {});
        return;
      }
      if (pending.status === 'error') {
        chrome.storage.local.remove([PENDING_DEVICE_KEY]).catch(() => {});
        return;
      }
      setDeviceInfo(pending);
      chrome.runtime?.sendMessage({ action: 'check_pending_github_device_flow' }, (check) => {
        if (check?.completed && check.config) {
          setConfig((prev) => ({ ...prev, ...check.config }));
          setDeviceInfo(null);
          setStep(2);
        } else if (check && !check.pending) {
          setDeviceInfo(null);
        }
      });
    });

    const listener = (msg) => {
      if (msg.action === 'github_device_auth_complete' && msg.config) {
        setConfig((prev) => ({ ...prev, ...msg.config }));
        setDeviceInfo(null);
        setLoading(false);
        setError('');
        setStep(2);
      } else if (msg.action === 'github_device_auth_error') {
        setDeviceInfo(null);
        setLoading(false);
        setError(msg.error || 'GitHub authorization failed.');
      }
    };
    chrome.runtime?.onMessage?.addListener(listener);
    return () => chrome.runtime?.onMessage?.removeListener(listener);
  }, []);

  useEffect(() => {
    if (step === 2 && config.githubToken) {
      fetchUserRepos(config.githubToken)
        .then((list) => {
          setRepos(list);
          if (list.length > 0 && !selectedRepo) setSelectedRepo(list[0].full_name);
        })
        .catch(() => {});
    }
  }, [step, config.githubToken, selectedRepo]);

  const persist = async (next) => {
    setConfig(next);
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [STORAGE_KEY]: next });
    }
  };

  const handleDeviceLogin = () => {
    setLoading(true);
    setError('');
    chrome.runtime.sendMessage({ action: 'start_github_device_flow' }, async (response) => {
      setLoading(false);
      if (chrome.runtime.lastError) {
        setError(chrome.runtime.lastError.message);
        return;
      }
      if (!response?.success) {
        setError(response?.error || 'Could not start GitHub login.');
        return;
      }
      setDeviceInfo(response.info);
      const ok = await copyTextSafe(response.info.user_code);
      if (ok) {
        setCodeCopied(true);
        setTimeout(() => setCodeCopied(false), 3000);
      }
    });
  };

  const handleCopyDeviceCode = async () => {
    if (!deviceInfo?.user_code) return;
    const ok = await copyTextSafe(deviceInfo.user_code);
    if (ok) {
      setCodeCopied(true);
      setTimeout(() => setCodeCopied(false), 2500);
    }
  };

  const handleOpenGitHubDevicePage = () => {
    const url = deviceInfo?.verification_uri || 'https://github.com/login/device';
    if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
      chrome.tabs.create({ url });
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  const handleCancelDeviceFlow = () => {
    chrome.runtime?.sendMessage({ action: 'cancel_github_device_flow' });
    setDeviceInfo(null);
    setLoading(false);
    setError('');
  };

  const handlePatContinue = async () => {
    const token = config.githubToken.trim();
    if (!token) {
      setError('Enter a GitHub PAT (with repo & workflow scopes) or skip for public read-only viewing.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const user = await fetchGitHubUser(token);
      await persist({ ...config, githubToken: token, githubLogin: user.login });
      setStep(2);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCopyCmd = async () => {
    const cmd = config.turingEnabled ? CLI_CMD_TURING : CLI_CMD;
    try {
      await navigator.clipboard.writeText(cmd);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleAuthorizeAndSetup = async () => {
    setLoading(true);
    setError('');
    setStatusMsg('Saving configuration…');
    try {
      await persist(config);

      if (selectedRepo && typeof chrome !== 'undefined' && chrome.storage?.local) {
        const res = await new Promise((r) => chrome.storage.local.get([TRACKED_KEY], r));
        const current = Array.isArray(res[TRACKED_KEY]) ? res[TRACKED_KEY] : [];
        if (!current.includes(selectedRepo)) {
          await chrome.storage.local.set({ [TRACKED_KEY]: [selectedRepo, ...current] });
        }
      }

      if (selectedRepo && config.githubToken && typeof chrome !== 'undefined' && chrome.runtime) {
        setStatusMsg(`Installing zero-DB workflows & skills into ${selectedRepo}…`);
        await new Promise((resolve, reject) => {
          chrome.runtime.sendMessage(
            {
              action: 'initialize_repoowl_pr',
              repoName: selectedRepo,
              githubPat: config.githubToken,
              groqApiKey: config.groqApiKey || '',
              turingEnabled: Boolean(config.turingEnabled),
              turingBackendUrl: config.turingBackendUrl || '',
            },
            (response) => {
              if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
              if (response?.success) return resolve(response);
              reject(new Error(response?.error || 'Workflow setup failed.'));
            }
          );
        });
      }

      setStatusMsg('✅ Ready! Zero-DB plugins & skills configured.');
      setTimeout(() => onComplete?.(config), 900);
    } catch (err) {
      setError(err.message);
      setStatusMsg('');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="ro-modal-overlay">
      <div className="ro-modal-card">
        <div className="ro-modal-header">
          <h2 className="ro-modal-title">
            {step === 1 ? 'Connect GitHub' : 'Set Up Agent & Plugins'}
          </h2>
          {!isSetupWindow && (
            <button className="ro-modal-close" onClick={onClose} aria-label="Close">✕</button>
          )}
        </div>

        <div className="ro-modal-content">
          {error && <div className="ro-modal-error">{error}</div>}
          {statusMsg && (
            <div style={{ padding: '8px 10px', borderRadius: 6, background: '#dafbe1', color: '#1a7f37', fontSize: 12, marginBottom: 10 }}>
              {statusMsg}
            </div>
          )}

          {step === 1 && (
            <div className="ro-step-content">
              <p className="ro-modal-text">
                Sign in with GitHub to authorize RepoOwl (zero database — no Supabase required).
                Permissions requested: <code>repo</code>, <code>workflow</code>, <code>read:org</code>.
              </p>

              {hasDeviceFlowConfig() && !deviceInfo && (
                <button
                  type="button"
                  className="ro-btn ro-btn--primary"
                  onClick={handleDeviceLogin}
                  disabled={loading}
                  style={{ width: '100%', justifyContent: 'center' }}
                >
                  {loading ? 'Generating code…' : 'Sign in with GitHub'}
                </button>
              )}

              {deviceInfo && (
                <div style={{ padding: 12, borderRadius: 8, border: '1px solid #0969da', background: '#ddf4ff', fontSize: 12, textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ color: '#0550ae', fontWeight: 600 }}>
                    Step 1: Copy this code{codeCopied ? ' (copied!)' : ''}
                  </div>
                  <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: 2, fontFamily: 'monospace', color: '#1f2328', background: '#ffffff', border: '1px solid #54aeff', borderRadius: 6, padding: '8px 12px', userSelect: 'all' }}>
                    {deviceInfo.user_code}
                  </div>
                  <div style={{ display: 'flex', gap: 6, justifyContent: 'center', flexWrap: 'wrap' }}>
                    <button type="button" className="ro-btn ro-btn--secondary" style={{ fontSize: 11, padding: '4px 10px', color: '#1f2328', background: '#ffffff', border: '1px solid #d0d7de' }} onClick={handleCopyDeviceCode}>
                      {codeCopied ? 'Copied ✓' : 'Copy Code'}
                    </button>
                    <button type="button" className="ro-btn ro-btn--primary" style={{ fontSize: 11, padding: '4px 12px', color: '#ffffff', background: '#0969da', border: '1px solid #0969da' }} onClick={handleOpenGitHubDevicePage}>
                      Step 2: Open GitHub &amp; Paste
                    </button>
                    <button type="button" className="ro-btn ro-btn--secondary" style={{ fontSize: 11, padding: '4px 10px', color: '#1f2328', background: '#ffffff', border: '1px solid #d0d7de' }} onClick={handleDeviceLogin} disabled={loading}>
                      New Code
                    </button>
                  </div>
                  <div style={{ fontSize: 11, color: '#57606a' }}>
                    Waiting for approval in background…{' '}
                    <button type="button" onClick={handleCancelDeviceFlow} style={{ background: 'none', border: 'none', color: '#cf222e', cursor: 'pointer', textDecoration: 'underline', fontSize: 11, padding: 0 }}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <div className="ro-field" style={{ marginTop: 10 }}>
                <label className="ro-label">
                  {hasDeviceFlowConfig() ? 'Or paste a GitHub PAT' : 'GitHub Personal Access Token'}
                </label>
                <input
                  type="password"
                  placeholder="ghp_..."
                  className="ro-input"
                  value={config.githubToken}
                  onChange={(e) => setConfig({ ...config, githubToken: e.target.value })}
                />
              </div>

              <div className="ro-modal-actions" style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <button type="button" className="ro-btn ro-btn--primary" onClick={handlePatContinue} disabled={loading}>
                  Continue
                </button>
                <button type="button" className="ro-btn ro-btn--secondary" onClick={() => onComplete?.(config)}>
                  Skip (Public Read-Only)
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="ro-step-content" style={{ gap: 10 }}>
              <p className="ro-modal-text">
                Connected as <strong>@{config.githubLogin || 'github-user'}</strong>. Select a repository to
                automatically install RepoOwl workflows and the <code>codebase-awareness</code> skill:
              </p>

              <div className="ro-field">
                <label className="ro-label">Repository</label>
                {repos.length > 0 ? (
                  <select
                    className="ro-input"
                    value={selectedRepo}
                    onChange={(e) => setSelectedRepo(e.target.value)}
                  >
                    {repos.map((r) => (
                      <option key={r.full_name} value={r.full_name}>{r.full_name}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    className="ro-input"
                    placeholder="owner/repo"
                    value={selectedRepo}
                    onChange={(e) => setSelectedRepo(e.target.value)}
                  />
                )}
              </div>

              <div className="ro-field">
                <label className="ro-label">Groq API Key (uploaded as repo secret for skills)</label>
                <input
                  type="password"
                  className="ro-input"
                  placeholder="gsk_... (optional if using GitHub Models only)"
                  value={config.groqApiKey}
                  onChange={(e) => setConfig({ ...config, groqApiKey: e.target.value })}
                />
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={Boolean(config.turingEnabled)}
                  onChange={(e) => setConfig({ ...config, turingEnabled: e.target.checked })}
                />
                Activate <strong>Turing-agent</strong> plugin (Jira, Discussions &amp; Crawl4AI inspection)
              </label>

              {config.turingEnabled && (
                <div className="ro-field">
                  <label className="ro-label">Turing-agent Backend URL (optional)</label>
                  <input
                    type="url"
                    className="ro-input"
                    placeholder="https://turing-agent-backend.onrender.com"
                    value={config.turingBackendUrl}
                    onChange={(e) => setConfig({ ...config, turingBackendUrl: e.target.value })}
                  />
                </div>
              )}

              <div style={{ padding: 10, borderRadius: 6, background: '#f6f8fa', border: '1px solid #d0d7de', fontSize: 11 }}>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>Or install manually via CLI (no extension needed):</div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <code style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {config.turingEnabled ? CLI_CMD_TURING : CLI_CMD}
                  </code>
                  <button type="button" className="ro-btn ro-btn--secondary" style={{ padding: '2px 8px', fontSize: 11 }} onClick={handleCopyCmd}>
                    {copied ? 'Copied!' : 'Copy'}
                  </button>
                </div>
              </div>

              <div className="ro-modal-actions" style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="ro-btn ro-btn--primary"
                  onClick={handleAuthorizeAndSetup}
                  disabled={loading}
                >
                  {loading ? 'Setting up…' : selectedRepo ? 'Authorize & Set Up Repo' : 'Finish'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
