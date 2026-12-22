/**
 * Zero-DB Issue & PR Insights Reader
 *
 * Fetches RepoOwl plugin verdicts directly from GitHub issue comments marked with
 * <!-- repoowl-analysis --> and embedded <!-- repoowl-data {...} --> JSON.
 * No external database (Supabase) required.
 */

const ANALYSIS_MARKER = '<!-- repoowl-analysis -->';
const DATA_REGEX = /<!--\s*repoowl-data\s+(\{[\s\S]*?\})\s*-->/;

async function getGitHubToken() {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    const res = await new Promise((resolve) =>
      chrome.storage.local.get(['repoOwlConfig'], resolve)
    );
    return res?.repoOwlConfig?.githubToken || '';
  }
  return '';
}

function buildHeaders(token) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

/**
 * Parses a GitHub comment body produced by RepoOwl's plugin pipeline.
 */
export function parseAnalysisComment(body, issueNumber) {
  if (!body || !body.includes(ANALYSIS_MARKER)) return null;

  const match = body.match(DATA_REGEX);
  if (match && match[1]) {
    try {
      const parsed = JSON.parse(match[1]);
      return {
        id: issueNumber,
        issue_number: parsed.issue_number ?? issueNumber,
        is_duplicate: Boolean(parsed.is_duplicate),
        duplicate_of: Array.isArray(parsed.duplicate_of) ? parsed.duplicate_of : [],
        related_issues: Array.isArray(parsed.related_issues) ? parsed.related_issues : [],
        analysis_summary: parsed.analysis_summary || '',
        affected_files: Array.isArray(parsed.affected_files) ? parsed.affected_files : [],
        components: Array.isArray(parsed.components) ? parsed.components : [],
        contextual_labels: Array.isArray(parsed.contextual_labels) ? parsed.contextual_labels : [],
        dedup_source: parsed.dedup_source || 'plugin',
        analyzed_at: parsed.analyzed_at || null,
        is_processed: true,
      };
    } catch (err) {
      console.warn('[RepoOwl] Failed to parse repoowl-data JSON:', err);
    }
  }

  return null;
}

/**
 * Fetches rich issue insights for up to 50 recent issues in ONE GraphQL call
 * when a GitHub token is available. Falls back to REST label scanning when
 * unauthenticated (public repos).
 */
export async function fetchRepositoryInsights(repositoryFullName) {
  const [owner, repo] = repositoryFullName.split('/');
  if (!owner || !repo) {
    return { byNumber: new Map(), byId: new Map(), error: 'Invalid repository name.' };
  }

  const token = await getGitHubToken();
  const byNumber = new Map();
  const byId = new Map();

  // Fast path: single GraphQL request when authenticated
  if (token) {
    try {
      const query = `
        query($owner: String!, $repo: String!) {
          repository(owner: $owner, name: $repo) {
            issues(first: 50, orderBy: { field: UPDATED_AT, direction: DESC }) {
              nodes {
                number
                labels(first: 10) { nodes { name } }
                comments(last: 20) { nodes { body } }
              }
            }
          }
        }
      `;
      const res = await fetch('https://api.github.com/graphql', {
        method: 'POST',
        headers: {
          ...buildHeaders(token),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query, variables: { owner, repo } }),
      });

      if (res.ok) {
        const json = await res.json();
        const nodes = json?.data?.repository?.issues?.nodes || [];
        for (const node of nodes) {
          const comments = node.comments?.nodes || [];
          let parsed = null;
          for (let i = comments.length - 1; i >= 0; i--) {
            parsed = parseAnalysisComment(comments[i]?.body, node.number);
            if (parsed) break;
          }
          if (parsed) {
            byNumber.set(node.number, parsed);
            byId.set(node.number, parsed);
          } else {
            const labelNames = (node.labels?.nodes || []).map((l) => l.name.toLowerCase());
            if (labelNames.includes('duplicate')) {
              const row = {
                id: node.number,
                issue_number: node.number,
                is_duplicate: true,
                duplicate_of: [],
                related_issues: [],
                analysis_summary: 'Marked with the `duplicate` label on GitHub.',
                affected_files: [],
                is_processed: true,
              };
              byNumber.set(node.number, row);
              byId.set(node.number, row);
            }
          }
        }
        return { byNumber, byId, error: null };
      }
    } catch (err) {
      console.warn('[RepoOwl] GraphQL insights fetch failed, falling back to REST:', err);
    }
  }

  // Fallback path (works without token on public repos): inspect labels via REST
  try {
    const res = await fetch(
      `https://api.github.com/repos/${repositoryFullName}/issues?state=open&sort=updated&direction=desc&per_page=100`,
      { headers: buildHeaders(token) }
    );
    if (!res.ok) {
      return { byNumber, byId, error: `GitHub API returned ${res.status}` };
    }
    const items = await res.json();
    for (const item of items) {
      if (item.pull_request) continue;
      const labelNames = (item.labels || []).map((l) =>
        (typeof l === 'string' ? l : l.name || '').toLowerCase()
      );
      if (labelNames.includes('duplicate')) {
        const row = {
          id: item.number,
          issue_number: item.number,
          is_duplicate: true,
          duplicate_of: [],
          related_issues: [],
          analysis_summary: 'Marked as duplicate on GitHub. Open the overlay to load full plugin details.',
          affected_files: [],
          is_processed: true,
        };
        byNumber.set(item.number, row);
        byId.set(item.number, row);
      }
    }
    return { byNumber, byId, error: null };
  } catch (err) {
    console.warn('[RepoOwl] REST insights fetch failed:', err);
    return { byNumber, byId, error: err.message };
  }
}

/**
 * Fetches the canonical <!-- repoowl-analysis --> comment for a single issue.
 * Works on public repos even without a GitHub token.
 */
export async function fetchIssueInsight(repositoryFullName, issueNumber) {
  const token = await getGitHubToken();
  try {
    const res = await fetch(
      `https://api.github.com/repos/${repositoryFullName}/issues/${issueNumber}/comments?per_page=100`,
      { headers: buildHeaders(token) }
    );
    if (!res.ok) {
      return { data: null, error: `GitHub API returned ${res.status}` };
    }
    const comments = await res.json();
    for (let i = comments.length - 1; i >= 0; i--) {
      const parsed = parseAnalysisComment(comments[i]?.body, issueNumber);
      if (parsed) return { data: parsed, error: null };
    }

    // Legacy fallback: detect older YAML analysis comments
    for (let i = comments.length - 1; i >= 0; i--) {
      const body = comments[i]?.body || '';
      if (body.includes('**RepoOwl Issue Analysis**')) {
        const isDup = /is_duplicate:\s*true/i.test(body);
        const summaryMatch = body.match(/analysis_summary:\s*\|\s*\n([\s\S]*?)(?:\n[a-z_]+:|$)/i);
        return {
          data: {
            id: issueNumber,
            issue_number: issueNumber,
            is_duplicate: isDup,
            duplicate_of: [],
            related_issues: [],
            analysis_summary: summaryMatch ? summaryMatch[1].replace(/^ {2}/gm, '').trim() : '',
            affected_files: [],
            is_processed: true,
          },
          error: null,
        };
      }
    }

    return { data: null, error: null };
  } catch (err) {
    console.warn('[RepoOwl] Single issue fetch failed:', err);
    return { data: null, error: err.message };
  }
}

/**
 * Fetches analyzed pull requests directly via GitHub labels (zero DB).
 */
export async function fetchPullRequestInsights(repositoryFullName) {
  const token = await getGitHubToken();
  const byNumber = new Map();
  const byId = new Map();

  try {
    const res = await fetch(
      `https://api.github.com/repos/${repositoryFullName}/pulls?state=open&per_page=50`,
      { headers: buildHeaders(token) }
    );
    if (!res.ok) {
      return { byNumber, byId, error: `GitHub API returned ${res.status}` };
    }
    const prs = await res.json();
    for (const pr of prs) {
      const labelNames = (pr.labels || []).map((l) =>
        (typeof l === 'string' ? l : l.name || '').toLowerCase()
      );
      if (labelNames.includes('repoowl-analyzed')) {
        const row = {
          id: pr.number,
          pr_number: pr.number,
          recommended_labels: labelNames,
          is_processed: true,
          type: 'pr',
        };
        byNumber.set(pr.number, row);
        byId.set(pr.number, row);
      }
    }
    return { byNumber, byId, error: null };
  } catch (err) {
    return { byNumber, byId, error: err.message };
  }
}
