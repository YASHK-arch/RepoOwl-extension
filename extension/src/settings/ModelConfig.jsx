import { useState, useEffect } from 'react';

const STORAGE_KEY = 'repoOwlConfig';

export function ModelConfig() {
  const [config, setConfig] = useState({
    githubToken: '',
    groqApiKey: '',
    turingBackendUrl: '',
  });
  const [showKey, setShowKey] = useState(false);
  const [status, setStatus] = useState({ type: '', message: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.get([STORAGE_KEY], (result) => {
        if (result[STORAGE_KEY]) {
          setConfig((prev) => ({ ...prev, ...result[STORAGE_KEY] }));
        }
      });
    }
  }, []);

  const handleChange = (e) => {
    setConfig((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setStatus({ type: '', message: 'Saving…' });
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        await chrome.storage.local.set({ [STORAGE_KEY]: config });
      }
      setStatus({ type: 'success', message: '✅ Configuration saved.' });
      setTimeout(() => setStatus({ type: '', message: '' }), 3000);
    } catch (err) {
      setStatus({ type: 'error', message: `Save failed: ${err.message}` });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="ro-panel-badge">Org Config</div>
      <h1 className="ro-panel-title">Extension &amp; Plugin Configuration</h1>
      <p className="ro-panel-desc">
        RepoOwl is zero-DB: issue verdicts are stored directly in GitHub comments by org-owned
        GitHub Actions plugins. Credentials below are stored locally and used only to query
        GitHub (higher rate limits / private repos) or install plugin workflows.
      </p>

      {status.message && (
        <div className={`ro-status ro-status--${status.type}`} style={{ margin: '0 0 20px 0' }}>
          {status.message}
        </div>
      )}

      <form onSubmit={handleSave}>
        <div className="ro-section">
          <h2 className="ro-section-title">GitHub Personal Access Token</h2>
          <p className="ro-section-desc">
            Optional for reading public repos; recommended for GraphQL batch fetches (50 issues
            per request) and required to install workflows (<code>repo</code>, <code>workflow</code> scopes).
          </p>
          <div className="ro-field">
            <div className="ro-input-row">
              <input
                name="githubToken"
                className="ro-input"
                type={showKey ? 'text' : 'password'}
                placeholder="ghp_..."
                value={config.githubToken}
                onChange={handleChange}
                spellCheck={false}
              />
              <button
                type="button"
                className="ro-btn ro-btn--secondary ro-btn--icon"
                onClick={() => setShowKey((v) => !v)}
              >
                {showKey ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>
        </div>

        <div className="ro-section">
          <h2 className="ro-section-title">Groq API Key (workflow installer secret)</h2>
          <p className="ro-section-desc">
            Never called from the browser. Only uploaded as a GitHub Actions secret for the
            <code>codebase-awareness</code> skill, PR analyzer, and dedup fallback.
          </p>
          <div className="ro-field">
            <input
              name="groqApiKey"
              id="ro-groq-key"
              className="ro-input"
              type={showKey ? 'text' : 'password'}
              placeholder="gsk_..."
              value={config.groqApiKey}
              onChange={handleChange}
              spellCheck={false}
            />
          </div>
        </div>

        <div className="ro-section">
          <h2 className="ro-section-title">Turing-Agent Plugin Backend URL (optional)</h2>
          <p className="ro-section-desc">
            Base URL for your independent <code>plugins/Turing-agent</code> deployment (used for
            Jira, Discussions triage, and self-hosted Crawl4AI live page inspection).
          </p>
          <div className="ro-field">
            <input
              name="turingBackendUrl"
              className="ro-input"
              type="url"
              placeholder="https://turing-agent-backend.onrender.com"
              value={config.turingBackendUrl}
              onChange={handleChange}
              spellCheck={false}
            />
          </div>
        </div>

        <div className="ro-actions">
          <button id="ro-save-config" type="submit" className="ro-btn ro-btn--primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save Configuration'}
          </button>
        </div>
      </form>
    </>
  );
}
