import { useState, useEffect } from 'react';

const STORAGE_KEY = 'repoOwlConfig';
const TRACKED_KEY = 'trackedRepositories';
const CLI_CMD = 'npm run setup:repo';
const CLI_CMD_TURING = 'npm run setup:repo -- --with-turing';

export function PluginsPanel() {
  const [config, setConfig] = useState({
    githubToken: '',
    groqApiKey: '',
    turingEnabled: false,
    turingBackendUrl: '',
  });
  const [repos, setRepos] = useState([]);
  const [status, setStatus] = useState({ type: '', message: '' });
  const [installing, setInstalling] = useState(null);
  const [copiedKey, setCopiedKey] = useState('');

  useEffect(() => {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.get([STORAGE_KEY, TRACKED_KEY], (res) => {
        if (res[STORAGE_KEY]) setConfig((prev) => ({ ...prev, ...res[STORAGE_KEY] }));
        if (Array.isArray(res[TRACKED_KEY])) setRepos(res[TRACKED_KEY]);
      });
    }
  }, []);

  const persist = async (next) => {
    setConfig(next);
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [STORAGE_KEY]: next });
    }
  };

  const handleToggleTuring = async () => {
    const next = { ...config, turingEnabled: !config.turingEnabled };
    await persist(next);
    setStatus({
      type: 'success',
      message: next.turingEnabled
        ? 'Turing-agent plugin enabled. Push workflows to apply it to a repository.'
        : 'Turing-agent plugin disabled.',
    });
  };

  const handleSaveBackendUrl = async () => {
    await persist(config);
    setStatus({ type: 'success', message: 'Saved Turing-agent backend URL.' });
  };

  const handleApplyToRepo = (repo) => {
    if (!config.githubToken) {
      setStatus({ type: 'error', message: 'Connect GitHub first (Model Config) to install plugin workflows.' });
      return;
    }
    setInstalling(repo);
    setStatus({ type: '', message: '' });
    chrome.runtime.sendMessage(
      {
        action: 'initialize_repoowl_pr',
        repoName: repo,
        githubPat: config.githubToken,
        groqApiKey: config.groqApiKey || '',
        turingEnabled: Boolean(config.turingEnabled),
        turingBackendUrl: config.turingBackendUrl || '',
      },
      (response) => {
        setInstalling(null);
        if (chrome.runtime.lastError) {
          setStatus({ type: 'error', message: chrome.runtime.lastError.message });
          return;
        }
        if (response?.success) {
          setStatus({ type: 'success', message: `Applied active plugins & skills to ${repo}.` });
        } else {
          setStatus({ type: 'error', message: response?.error || 'Install failed.' });
        }
      }
    );
  };

  const copyCmd = async (key, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <>
      <div className="ro-panel-badge">Plugins &amp; Skills</div>
      <h1 className="ro-panel-title">Modular Plugins</h1>
      <p className="ro-panel-desc">
        Activate independent plugins and skills for your organization repositories. All duplicate
        detection and cross-issue context stay centralized in RepoOwl Core (zero-DB).
      </p>

      {status.message && (
        <div className={`ro-status ro-status--${status.type}`} style={{ marginBottom: 16 }}>
          {status.message}
        </div>
      )}

      {/* Core Dedup Plugin */}
      <div className="ro-section">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2 className="ro-section-title" style={{ marginBottom: 4 }}>action-genai-issue-dedup</h2>
            <p className="ro-section-desc" style={{ marginBottom: 0 }}>
              Zero-DB duplicate detection (label pre-filter, chunked token budget, small→large confirmation).
            </p>
          </div>
          <span style={{ fontSize: 12, fontWeight: 600, color: '#1a7f37', background: '#dafbe1', border: '1px solid #82e298', padding: '4px 10px', borderRadius: 999 }}>
            Core · Active
          </span>
        </div>
      </div>

      {/* Codebase Awareness Skill */}
      <div className="ro-section">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2 className="ro-section-title" style={{ marginBottom: 4 }}>codebase-awareness (Skill)</h2>
            <p className="ro-section-desc" style={{ marginBottom: 0 }}>
              Maps issue symptoms to affected files &amp; root-cause hypotheses outside batch dedup loops.
            </p>
          </div>
          <span style={{ fontSize: 12, fontWeight: 600, color: '#0969da', background: '#ddf4ff', border: '1px solid #54aeff', padding: '4px 10px', borderRadius: 999 }}>
            Skill · Active
          </span>
        </div>
      </div>

      {/* Turing-agent Optional Plugin */}
      <div className="ro-section">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div>
            <h2 className="ro-section-title" style={{ marginBottom: 4 }}>Turing-agent (Standalone Plugin)</h2>
            <p className="ro-section-desc" style={{ marginBottom: 0 }}>
              Jira ticket intake, GitHub Discussions triage &amp; self-hosted Crawl4AI live page inspection.
              Delegates duplicate detection &amp; cross-issue context to RepoOwl Core.
            </p>
          </div>
          <button
            type="button"
            className={`ro-btn ${config.turingEnabled ? 'ro-btn--primary' : 'ro-btn--secondary'}`}
            onClick={handleToggleTuring}
          >
            {config.turingEnabled ? 'Enabled ✓' : 'Enable Plugin'}
          </button>
        </div>

        {config.turingEnabled && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="ro-field" style={{ display: 'flex', gap: 8 }}>
              <input
                type="url"
                className="ro-input"
                placeholder="https://turing-agent-backend.onrender.com"
                value={config.turingBackendUrl}
                onChange={(e) => setConfig({ ...config, turingBackendUrl: e.target.value })}
              />
              <button type="button" className="ro-btn ro-btn--secondary" onClick={handleSaveBackendUrl}>
                Save URL
              </button>
            </div>
            {repos.length > 0 && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {repos.map((r) => (
                  <button
                    key={r}
                    type="button"
                    className="ro-btn ro-btn--secondary"
                    disabled={installing === r}
                    onClick={() => handleApplyToRepo(r)}
                  >
                    {installing === r ? `Installing on ${r}…` : `Activate on ${r}`}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Manual CLI Setup */}
      <div className="ro-section">
        <h2 className="ro-section-title">Manual CLI Setup (Without Extension)</h2>
        <p className="ro-section-desc">
          Install RepoOwl workflows and the <code>codebase-awareness</code> skill into any repository from your terminal:
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {[
            { key: 'core', label: 'Core dedup + skill', cmd: CLI_CMD },
            { key: 'turing', label: 'Core + Turing-agent bridge', cmd: CLI_CMD_TURING },
          ].map(({ key, label, cmd }) => (
            <div key={key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', background: '#f6f8fa', border: '1px solid #d0d7de', borderRadius: 6, gap: 10 }}>
              <div style={{ fontSize: 12 }}>
                <span style={{ color: '#57606a', marginRight: 8 }}>{label}:</span>
                <code>{cmd}</code>
              </div>
              <button type="button" className="ro-btn ro-btn--secondary" style={{ fontSize: 11, padding: '3px 10px' }} onClick={() => copyCmd(key, cmd)}>
                {copiedKey === key ? 'Copied!' : 'Copy'}
              </button>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
