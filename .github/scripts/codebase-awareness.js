/**
 * Codebase Awareness Skill Runner
 * Maps a GitHub issue to affected repository files, components, contextual labels,
 * and a concise root-cause hypothesis using a filtered, capped file tree.
 *
 * Designed to run separately from batch duplicate detection so deduplication stays
 * lean and under LLM token limits.
 */

const EXCLUDE_PATH_PATTERN =
  /(^|\/)(node_modules|dist|build|coverage|\.git|__pycache__|plugins)\/|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|\.(png|jpe?g|gif|webp|svg|ico|woff2?|ttf|eot|pdf|zip|mp4|mov|webm|pyc)$/i;

const MAX_TREE_PATHS = 500;

export const DEFAULT_GROQ_MODELS = [
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b',
  'qwen/qwen3.6-27b',
  'openai/gpt-oss-20b',
];

function stripCodeFences(raw) {
  const m = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (m) return m[1].trim();
  const obj = raw.match(/\{[\s\S]*\}/);
  return obj ? obj[0].trim() : raw.trim();
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

export function filterFileTree(paths, maxPaths = MAX_TREE_PATHS) {
  if (!Array.isArray(paths)) return [];
  return paths
    .filter((p) => typeof p === 'string' && !EXCLUDE_PATH_PATTERN.test(p))
    .slice(0, maxPaths);
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'this', 'that', 'from', 'when', 'into', 'your',
  'have', 'has', 'are', 'was', 'were', 'not', 'but', 'can', 'will', 'should',
  'would', 'could', 'feat', 'fix', 'bug', 'issue', 'feature', 'enhancement',
  'display', 'show', 'make', 'need', 'needs', 'using', 'used', 'does', 'also',
  'about', 'page', 'repo', 'sup', 'jira', 'source', 'ready', 'work', 'none',
]);

export function extractIssueKeywords(issue) {
  const text = `${issue?.title || ''} ${(issue?.body || '').slice(0, 1500)}`.toLowerCase();
  const tokens = text.match(/[a-z][a-z0-9_]{2,}/g) || [];
  const freq = new Map();
  for (const raw of tokens) {
    for (const part of raw.split('_')) {
      if (part.length < 3 || STOP_WORDS.has(part)) continue;
      freq.set(part, (freq.get(part) || 0) + 1);
    }
  }
  return Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([word]) => word);
}

export function rankFileTree(paths, issue, maxPaths = MAX_TREE_PATHS) {
  const filtered = filterFileTree(paths, Infinity);
  const keywords = extractIssueKeywords(issue);
  if (keywords.length === 0 || filtered.length <= maxPaths) {
    return filtered.slice(0, maxPaths);
  }

  return filtered
    .map((p) => {
      const lower = p.toLowerCase();
      const base = lower.split('/').pop() || lower;
      let score = 0;
      for (const kw of keywords) {
        if (base.includes(kw)) score += 3;
        else if (lower.includes(kw)) score += 1;
      }
      return { path: p, score };
    })
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
    .slice(0, maxPaths)
    .map((item) => item.path);
}

export async function fetchFilteredRepoFileTree(repo, githubToken, issue = null) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (githubToken) headers.Authorization = `Bearer ${githubToken}`;

  for (const ref of ['HEAD', 'main', 'master']) {
    try {
      const res = await fetch(
        `https://api.github.com/repos/${repo}/git/trees/${ref}?recursive=1`,
        { headers }
      );
      if (!res.ok) continue;
      const data = await res.json();
      const blobs = (data.tree || [])
        .filter((item) => item.type === 'blob')
        .map((item) => item.path);
      return issue ? rankFileTree(blobs, issue) : filterFileTree(blobs);
    } catch {
      // try next ref
    }
  }
  return [];
}

/**
 * Calls Groq with a multi-model fallback chain and exponential backoff on 429s.
 */
export async function callGroqWithFallback({
  apiKey,
  systemPrompt,
  userPrompt,
  models = DEFAULT_GROQ_MODELS,
  temperature = 0.1,
  jsonMode = true,
  maxTokens = 1200,
}) {
  if (!apiKey) throw new Error('GROQ_API_KEY is not set.');
  const modelList = [process.env.GROQ_MODEL, ...models].filter(Boolean);
  let lastError = null;

  for (const model of modelList) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const body = {
          model,
          temperature,
          max_tokens: maxTokens,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        };
        if (jsonMode) body.response_format = { type: 'json_object' };

        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        });

        if (res.status === 429) {
          const errText = await res.text();
          const waitMatch = errText.match(/try again in ([\d.]+)s/i);
          const waitMs = waitMatch
            ? Math.ceil(parseFloat(waitMatch[1]) * 1000) + 500
            : 2 ** attempt * 2000;
          lastError = new Error(`429 on ${model}: ${errText}`);
          // Fail over immediately to the next model bucket if retry-after is > 8s
          if (waitMs > 8000) {
            console.warn(
              `[codebase-awareness] 429 on ${model} (retry-after ${waitMs}ms > 8000ms). Failing over immediately to next model...`
            );
            break;
          }
          console.warn(
            `[codebase-awareness] 429 on ${model} (attempt ${attempt + 1}/3). Waiting ${waitMs}ms...`
          );
          await delay(waitMs);
          continue;
        }

        if (res.status === 400 && jsonMode) {
          const errText = await res.text();
          if (errText.includes('json_validate_failed')) {
            console.warn(
              `[codebase-awareness] json_validate_failed on ${model} — retrying without strict json_object mode...`
            );
            const fallbackBody = { ...body };
            delete fallbackBody.response_format;
            const retryRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${apiKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(fallbackBody),
            });
            if (retryRes.ok) {
              const retryData = await retryRes.json();
              const retryRaw = (retryData.choices?.[0]?.message?.content || '')
                .replace(/<think>[\s\S]*?<\/think>/gi, '')
                .trim();
              if (retryRaw) return stripCodeFences(retryRaw);
            }
          }
          lastError = new Error(`Groq 400 on ${model}: ${errText}`);
          console.warn(`[codebase-awareness] ${lastError.message}`);
          break;
        }

        if (!res.ok) {
          const errText = await res.text();
          lastError = new Error(`Groq ${res.status} on ${model}: ${errText}`);
          console.warn(`[codebase-awareness] ${lastError.message}`);
          break; // try next model
        }

        const data = await res.json();
        const raw = (data.choices?.[0]?.message?.content || '')
          .replace(/<think>[\s\S]*?<\/think>/gi, '')
          .trim();
        if (!raw) {
          lastError = new Error(`Empty response from ${model}`);
          break;
        }
        return jsonMode ? stripCodeFences(raw) : raw;
      } catch (err) {
        lastError = err;
        console.warn(`[codebase-awareness] Error on ${model}: ${err.message}`);
        break;
      }
    }
  }

  throw lastError || new Error('All Groq models failed.');
}

/**
 * Runs the codebase-awareness skill for a single issue.
 */
export async function analyzeCodebaseAwareness({
  repo,
  issue,
  githubToken,
  groqApiKey,
  fileTree = null,
}) {
  const paths = fileTree ?? (await fetchFilteredRepoFileTree(repo, githubToken, issue));
  const pathSet = new Set(paths);

  const systemPrompt = [
    'You are the Codebase Awareness Skill for RepoOwl.',
    'Given a GitHub issue and a filtered repository file tree, identify:',
    '1. Up to 8 exact file paths from the tree most likely to be affected.',
    '2. Up to 4 concise functional component names.',
    '3. A 1-2 sentence root-cause hypothesis grounded strictly in the issue and paths.',
    '4. Up to 3 meaningful contextual labels (lowercase, hyphen-separated, 1-3 words; avoid generic words like "bug", "issue", "error").',
    'Respond ONLY with valid JSON matching:',
    '{ "affected_files": string[], "components": string[], "root_cause_hypothesis": string, "contextual_labels": string[] }',
  ].join('\n');

  const userPrompt = [
    `Repository: ${repo}`,
    `Issue #${issue.number}: ${issue.title}`,
    `Body:\n${(issue.body || 'No description provided.').slice(0, 4000)}`,
    '',
    `Filtered File Tree (${paths.length} paths):`,
    paths.length > 0 ? paths.join('\n') : 'Unavailable.',
  ].join('\n');

  try {
    const raw = await callGroqWithFallback({
      apiKey: groqApiKey,
      systemPrompt,
      userPrompt,
      temperature: 0.1,
      jsonMode: true,
      maxTokens: 1800,
    });
    const parsed = JSON.parse(raw);

    // Anti-hallucination guard: keep only paths that actually exist in the tree
    const validFiles = Array.isArray(parsed.affected_files)
      ? parsed.affected_files.filter((p) => pathSet.size === 0 || pathSet.has(p)).slice(0, 8)
      : [];

    const components = Array.isArray(parsed.components)
      ? parsed.components.map(String).slice(0, 4)
      : [];

    const contextualLabels = Array.isArray(parsed.contextual_labels)
      ? parsed.contextual_labels
          .map((l) => String(l).trim().toLowerCase().replace(/\s+/g, '-'))
          .filter(Boolean)
          .slice(0, 3)
      : [];

    return {
      affected_files: validFiles,
      components,
      root_cause_hypothesis: String(parsed.root_cause_hypothesis || '').trim(),
      contextual_labels: contextualLabels,
    };
  } catch (err) {
    console.warn(`[codebase-awareness] Falling back to empty result: ${err.message}`);
    return {
      affected_files: [],
      components: [],
      root_cause_hypothesis: '',
      contextual_labels: [],
    };
  }
}
