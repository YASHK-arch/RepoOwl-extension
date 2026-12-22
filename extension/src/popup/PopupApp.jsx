import { useEffect, useState, useCallback } from 'react';
import { ConfigurationModal } from '../settings/ConfigurationModal.jsx';
import './popup.css';

const REPO_URL = 'https://github.com/YASHK-arch/RepoOwl-extension';

function GitHubIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M7.429 1.525a6.593 6.593 0 0 1 1.142 0c.036.003.108.036.137.146l.289 1.105c.147.56.55.967.997 1.189.174.086.341.18.502.28.433.268.97.268 1.392.008l.938-.538c.098-.056.171-.06.207-.038a6.673 6.673 0 0 1 .57.498c.02.017.168.14.068.278l-.642.87a1.576 1.576 0 0 0-.173 1.463c.13.414.13.866 0 1.28a1.576 1.576 0 0 0 .173 1.463l.642.87c.1.138-.048.26-.068.278a6.662 6.662 0 0 1-.57.498.207.207 0 0 1-.207-.038l-.938-.538c-.422-.26-.959-.26-1.392.008a5.073 5.073 0 0 1-.502.28c-.447.222-.85.629-.997 1.189l-.289 1.105c-.029.11-.101.143-.137.146a6.593 6.593 0 0 1-1.142 0c-.036-.003-.108-.036-.137-.146l-.289-1.105c-.147-.56-.55-.967-.997-1.189a5.082 5.082 0 0 1-.502-.28c-.433-.268-.97-.268-1.392-.008l-.938.538a.207.207 0 0 1-.207.038 6.679 6.679 0 0 1-.57-.498c-.02-.018-.168-.14-.068-.278l.642-.87a1.576 1.576 0 0 0 .173-1.463 4.575 4.575 0 0 1 0-1.28 1.576 1.576 0 0 0-.173-1.463l-.642-.87c-.1-.138.048-.26.068-.278.185-.163.374-.315.57-.498a.207.207 0 0 1 .207.038l.938.538c.422.26.959.26 1.392-.008.161-.1.328-.194.502-.28.447-.222.85-.629.997-1.189l.289-1.105c.029-.11.101-.143.137-.146zM8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z" />
    </svg>
  );
}

function getIconUrl(name) {
  if (typeof chrome !== 'undefined' && chrome.runtime) {
    return chrome.runtime.getURL(`icons/${name}`);
  }
  return '';
}

async function fetchStatsFromGitHub(repo, githubToken) {
  if (!repo) return null;
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (githubToken) headers.Authorization = `Bearer ${githubToken}`;

  try {
    const [openRes, dupRes] = await Promise.all([
      fetch(`https://api.github.com/search/issues?q=${encodeURIComponent(`repo:${repo} is:issue is:open`)}&per_page=1`, { headers }),
      fetch(`https://api.github.com/search/issues?q=${encodeURIComponent(`repo:${repo} is:issue label:duplicate`)}&per_page=1`, { headers }),
    ]);
    if (!openRes.ok || !dupRes.ok) return null;
    const openData = await openRes.json();
    const dupData = await dupRes.json();
    return {
      open: openData.total_count ?? 0,
      duplicates: dupData.total_count ?? 0,
    };
  } catch {
    return null;
  }
}

export function PopupApp() {
  const [currentRepo, setCurrentRepo] = useState(null);
  const [stats, setStats] = useState(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [config, setConfig] = useState({});
  const [configLoaded, setConfigLoaded] = useState(false);

  useEffect(() => {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.get(['repoOwlConfig'], (result) => {
        const stored = result.repoOwlConfig || {};
        setConfig(stored);
        setConfigLoaded(true);

        // Resume any pending device-flow check in case the service worker restarted
        if (!stored.githubToken && chrome.runtime?.sendMessage) {
          chrome.runtime.sendMessage({ action: 'check_pending_github_device_flow' }, (res) => {
            if (res?.completed && res.config) {
              setConfig(res.config);
            }
          });
        }
      });

      const onChanged = (changes, area) => {
        if (area === 'local' && changes.repoOwlConfig?.newValue) {
          setConfig(changes.repoOwlConfig.newValue);
        }
      };
      chrome.storage.onChanged?.addListener(onChanged);
      return () => chrome.storage.onChanged?.removeListener(onChanged);
    } else {
      setConfigLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.tabs) return;
    const EXCLUDED_OWNERS = new Set(['settings', 'notifications', 'explore', 'topics', 'trending', 'marketplace', 'login', 'signup', 'dashboard', 'orgs', 'apps', 'features', 'pricing', 'issues', 'pulls', 'search', 'sponsors']);
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const url = tabs[0]?.url ?? '';
      const m = url.match(/https:\/\/github\.com\/([^/]+)\/([^/?#]+)/);
      if (m && !EXCLUDED_OWNERS.has(m[1].toLowerCase())) {
        setCurrentRepo(`${m[1]}/${m[2]}`);
      }
    });
  }, []);

  const loadStats = useCallback(async () => {
    if (!currentRepo) return;
    setLoadingStats(true);
    const result = await fetchStatsFromGitHub(currentRepo, config.githubToken);
    setStats(result);
    setLoadingStats(false);
  }, [currentRepo, config.githubToken]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  if (!configLoaded) {
    return <div style={{ padding: '16px', textAlign: 'center', color: '#57606a' }}>Loading…</div>;
  }

  if (showSetup) {
    return (
      <ConfigurationModal
        initialConfig={config}
        onClose={() => setShowSetup(false)}
        onComplete={(newConfig) => {
          setConfig(newConfig);
          setShowSetup(false);
        }}
      />
    );
  }

  function openSettings() {
    if (typeof chrome !== 'undefined' && chrome.runtime) {
      chrome.runtime.openOptionsPage();
    }
  }

  function openGitHub() {
    const url = currentRepo ? `https://github.com/${currentRepo}/issues` : REPO_URL;
    if (typeof chrome !== 'undefined' && chrome.tabs) {
      chrome.tabs.create({ url });
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }

  return (
    <div className="ro-card">
      <div className="ro-header">
        <div className="ro-icon">
          <img
            src={getIconUrl('logo48.png')}
            width={32}
            height={32}
            alt="RepoOwl"
            onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling.style.display = 'block'; }}
          />
          <span style={{ display: 'none', fontSize: 18 }}>🦉</span>
        </div>
        <div className="ro-title-group">
          <div className="ro-name-row">
            <span className="ro-name">RepoOwl</span>
            <span className="ro-badge ro-badge--configured">
              {config.githubToken ? (config.githubLogin ? `@${config.githubLogin}` : 'Connected') : 'Zero-DB'}
            </span>
          </div>
          <p className="ro-tagline">
            {currentRepo ? `Viewing ${currentRepo}` : 'Plugin-powered GitHub issue insights.'}
          </p>
        </div>
      </div>

      <div className="ro-divider" />

      <div className="ro-stats">
        {loadingStats ? (
          <div className="ro-stats-loading">Loading live GitHub stats…</div>
        ) : stats ? (
          <>
            <div className="ro-stat">
              <span className="ro-stat__num">{stats.open}</span>
              <span className="ro-stat__label">Open Issues</span>
            </div>
            <div className="ro-stat">
              <span className="ro-stat__num">{stats.duplicates}</span>
              <span className="ro-stat__label">Duplicates</span>
            </div>
          </>
        ) : (
          <div className="ro-stats-empty">
            {currentRepo ? 'Could not load stats (check rate limit or add a GitHub PAT).' : 'Visit a GitHub repo to see stats.'}
          </div>
        )}
      </div>

      <div className="ro-pills">
        <div className="ro-pill">
          <span className="ro-pill__label">Mode</span>
          <span className="ro-pill__value">Zero-DB</span>
        </div>
        <div className="ro-pill">
          <span className="ro-pill__label">Plugins</span>
          <span className="ro-pill__value">{config.turingEnabled ? 'dedup · turing' : 'dedup'}</span>
        </div>
      </div>

      <div className="ro-divider" />

      <div className="ro-actions">
        <div style={{ display: 'flex', gap: '8px', width: '100%' }}>
          {!config.githubToken && (
            <button
              type="button"
              className="ro-btn ro-btn--primary"
              style={{ flex: 1, justifyContent: 'center' }}
              onClick={() => setShowSetup(true)}
            >
              Connect GitHub
            </button>
          )}
          <button
            id="ro-btn-github"
            type="button"
            className={`ro-btn ${config.githubToken ? 'ro-btn--primary' : 'ro-btn--ghost'}`}
            style={{ flex: 1, justifyContent: 'center' }}
            onClick={openGitHub}
          >
            <GitHubIcon />
            {currentRepo ? 'Issues' : 'GitHub'}
          </button>
          <button
            id="ro-btn-settings"
            type="button"
            className="ro-btn ro-btn--ghost"
            style={{ flex: 1, justifyContent: 'center' }}
            onClick={openSettings}
          >
            <SettingsIcon />
            Settings
          </button>
        </div>
      </div>
    </div>
  );
}
