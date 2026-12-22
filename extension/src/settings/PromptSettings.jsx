import { useState, useEffect } from 'react';
import { DEFAULT_PROMPT_TEMPLATE } from '@repoowl/shared';

const STORAGE_KEY = 'repoOwlCustomPrompt';

export function PromptSettings() {
  const [promptText, setPromptText] = useState(DEFAULT_PROMPT_TEMPLATE);
  const [status, setStatus] = useState({ type: '', message: '' });

  useEffect(() => {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.get([STORAGE_KEY], (res) => {
        if (res[STORAGE_KEY]) setPromptText(res[STORAGE_KEY]);
      });
    }
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [STORAGE_KEY]: promptText });
    }
    setStatus({ type: 'success', message: 'Saved locally (used as reference for plugin prompts).' });
    setTimeout(() => setStatus({ type: '', message: '' }), 3000);
  };

  const handleReset = () => {
    setPromptText(DEFAULT_PROMPT_TEMPLATE);
    setStatus({ type: 'success', message: 'Reset to default template.' });
  };

  return (
    <>
      <div className="ro-panel-badge">Prompt Template</div>
      <h1 className="ro-panel-title">Summary Preferences</h1>
      <p className="ro-panel-desc">
        Reference template stored locally in your browser (zero-DB mode). Server-side prompts
        live directly in the plugin scripts (<code>.github/scripts/</code>).
      </p>

      <form onSubmit={handleSave} className="ro-section">
        <div className="ro-field">
          <label className="ro-label">Prompt Template</label>
          <textarea
            className="ro-input"
            rows={14}
            value={promptText}
            onChange={(e) => setPromptText(e.target.value)}
            style={{ fontFamily: 'monospace', fontSize: 12 }}
          />
        </div>
        <div className="ro-actions" style={{ display: 'flex', gap: 8 }}>
          <button type="submit" className="ro-btn ro-btn--primary">Save Template</button>
          <button type="button" className="ro-btn ro-btn--secondary" onClick={handleReset}>Reset Default</button>
        </div>
        {status.message && (
          <p className={`ro-status ro-status--${status.type}`} style={{ marginTop: 12 }}>
            {status.message}
          </p>
        )}
      </form>
    </>
  );
}
