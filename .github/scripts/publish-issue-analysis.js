/**
 * RepoOwl Zero-DB Issue Analysis Publisher
 *
 * Bridges plugin outputs (plugins/action-genai-issue-dedup) and the
 * codebase-awareness skill (.github/scripts/codebase-awareness.js) into a single
 * canonical GitHub issue comment marked with <!-- repoowl-analysis -->.
 *
 * The RepoOwl Chrome extension reads this comment directly from GitHub —
 * zero external database required.
 *
 * If the upstream action-genai-issue-dedup plugin did not run (e.g. GitHub
 * Models unavailable), this script executes the same stateless 2-pass
 * algorithm (chunked batch screen -> 1-on-1 confirmation) using Groq with
 * multi-model fallback.
 */

import {
  analyzeCodebaseAwareness,
  callGroqWithFallback,
} from './codebase-awareness.js';

const MARKER = '<!-- repoowl-analysis -->';
const MAX_ISSUES = parseInt(process.env.MAX_ISSUES || '100', 10);
const MAX_DUPLICATES = parseInt(process.env.MAX_DUPLICATES || '3', 10);
const MAX_BATCH_CHARS = parseInt(process.env.MAX_BATCH_CHARS || '10000', 10);
const PER_ISSUE_CHARS = parseInt(process.env.PER_ISSUE_CHARS || '900', 10);
const TOP_CANDIDATES = parseInt(process.env.TOP_CANDIDATES || '10', 10);
const ISSUE_STATE = process.env.ISSUE_STATE || 'open';

const DEDUP_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'this', 'that', 'from', 'when', 'into', 'your',
  'have', 'has', 'had', 'are', 'was', 'were', 'not', 'but', 'can', 'will',
  'should', 'would', 'could', 'also', 'about', 'after', 'before', 'there',
  'their', 'they', 'them', 'then', 'than', 'what', 'which', 'while', 'where',
  'using', 'used', 'does', 'more', 'some', 'such', 'only', 'just', 'like',
  'issue', 'bug', 'error', 'feature', 'enhancement', 'request', 'page', 'pages',
  'user', 'users', 'work', 'works', 'working', 'make', 'need', 'needs', 'show',
  'imported', 'github', 'https', 'http', 'com', 'www', 'org', 'png', 'jpg',
]);

function tokenizeForRanking(text) {
  return (String(text || '').toLowerCase().match(/[a-z0-9][a-z0-9_-]{1,}/g) || [])
    .filter((t) => t.length >= 2 && !DEDUP_STOP_WORDS.has(t));
}

/**
 * Zero-token, zero-DB IDF-weighted lexical pre-ranker (BM25-lite).
 * Narrows up to 100 live issues down to the top N most relevant candidates
 * BEFORE spending any LLM tokens — staying comfortably inside Groq free-tier TPM.
 */
function rankCandidatesByRelevance(issue, candidates, topN = TOP_CANDIDATES) {
  if (candidates.length <= topN) return candidates;

  const queryTitleTokens = new Set(tokenizeForRanking(issue.title));
  const queryBodyTokens = new Set(tokenizeForRanking((issue.body || '').slice(0, 2000)));
  const allQueryTokens = new Set([...queryTitleTokens, ...queryBodyTokens]);
  if (allQueryTokens.size === 0) return candidates.slice(0, topN);

  // Compute document frequency across the live candidate window
  const df = new Map();
  const docs = candidates.map((c) => {
    const titleToks = new Set(tokenizeForRanking(c.title));
    const bodyToks = new Set(tokenizeForRanking((c.body || '').slice(0, 2500)));
    const union = new Set([...titleToks, ...bodyToks]);
    for (const tok of allQueryTokens) {
      if (union.has(tok)) df.set(tok, (df.get(tok) || 0) + 1);
    }
    return { candidate: c, titleToks, bodyToks };
  });

  const N = candidates.length;
  return docs
    .map(({ candidate, titleToks, bodyToks }) => {
      let score = 0;
      for (const tok of allQueryTokens) {
        const count = df.get(tok) || 0;
        if (count === 0) continue;
        const idf = Math.log(1 + (N - count + 0.5) / (count + 0.5));
        const qWeight = queryTitleTokens.has(tok) ? 2.0 : 1.0;
        if (titleToks.has(tok)) score += idf * qWeight * 2.5;
        else if (bodyToks.has(tok)) score += idf * qWeight * 1.0;
      }
      return { candidate, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, topN)
    .map((x) => x.candidate);
}

const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';
const GROQ_API_KEY = process.env.GROQ_API_KEY || '';
const REPOSITORY = process.env.REPOSITORY || '';
const ISSUE_NUMBER = process.env.ISSUE_NUMBER ? parseInt(process.env.ISSUE_NUMBER, 10) : null;
const PLUGIN_DEDUP_TEXT = process.env.PLUGIN_DEDUP_TEXT || '';
const PLUGIN_DEDUP_OK = process.env.PLUGIN_DEDUP_OK === 'true';

function ghHeaders() {
  const h = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
  };
  if (GITHUB_TOKEN) h.Authorization = `Bearer ${GITHUB_TOKEN}`;
  return h;
}

function getLabelColor(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  return (hash & 0x00ffffff).toString(16).toUpperCase().padStart(6, '0');
}

async function fetchIssue(repo, number) {
  const res = await fetch(`https://api.github.com/repos/${repo}/issues/${number}`, {
    headers: ghHeaders(),
  });
  if (!res.ok) throw new Error(`GitHub API error fetching #${number}: ${await res.text()}`);
  const issue = await res.json();
  if (issue.pull_request) throw new Error(`#${number} is a pull request, not an issue.`);
  return issue;
}

async function fetchRecentIssues(repo, excludeNumber, { state = 'open', limit = 100 } = {}) {
  const perPage = Math.min(100, limit);
  const url = `https://api.github.com/repos/${repo}/issues?state=${state}&sort=updated&direction=desc&per_page=${perPage}`;
  const res = await fetch(url, { headers: ghHeaders() });
  if (!res.ok) throw new Error(`GitHub API error listing issues: ${await res.text()}`);
  const items = await res.json();
  return items
    .filter((i) => !i.pull_request && i.number !== excludeNumber)
    .slice(0, limit);
}

/**
 * Parses duplicate issue numbers from action-genai-issue-dedup output text.
 * Example output: "The following issues might be duplicates:\n- #42\n- #17"
 */
function parsePluginDuplicates(text, excludeNumber) {
  if (!text) return [];
  const nums = new Set();
  for (const m of text.matchAll(/#(\d+)/g)) {
    const n = parseInt(m[1], 10);
    if (n && n !== excludeNumber) nums.add(n);
  }
  return Array.from(nums).slice(0, MAX_DUPLICATES);
}

/**
 * Fallback stateless 2-pass deduplication (mirrors pelikhan/action-genai-issue-dedup):
 *   Pass 1: Chunked batch screen (capped char budget, verified issue numbers).
 *   Pass 2: 1-on-1 confirmation with explicit cross-language & root-cause rules.
 */
async function runGroqFallbackDedup(repo, issue, candidates) {
  if (!GROQ_API_KEY || candidates.length === 0) {
    return { duplicateNumbers: [], relatedNumbers: [], reason: '', failedBatches: 0 };
  }

  // Stage 1 (0 LLM tokens): narrow 100 live issues -> top N most relevant via IDF-weighted ranking
  const pool = rankCandidatesByRelevance(issue, candidates, TOP_CANDIDATES);
  console.log(
    `[publish-issue-analysis] Pre-ranked ${candidates.length} -> top ${pool.length} candidate(s): ${pool.map((p) => `#${p.number}`).join(', ')}`
  );

  const batchSize = Math.max(1, Math.min(5, Math.floor(MAX_BATCH_CHARS / PER_ISSUE_CHARS)));
  const confirmedDuplicates = [];
  const related = new Set();
  const reasons = [];
  let failedBatches = 0;

  for (let i = 0; i < pool.length; i += batchSize) {
    const batch = pool.slice(i, i + batchSize);
    const validNumbers = new Set(batch.map((b) => b.number));

    const batchBlock = batch
      .map((c) => {
        const body = (c.body || '').slice(0, PER_ISSUE_CHARS);
        return `### Issue #${c.number}: ${c.title}\n${body}`;
      })
      .join('\n\n---\n\n');

    const screenSystem = [
      'You are a GitHub duplicate issue screener.',
      'Compare NEW_ISSUE against each issue in CANDIDATES across ANY human language or wording.',
      'Classify each candidate as:',
      '  - DUP: likely the same underlying bug or feature request (fixing it would resolve NEW_ISSUE)',
      '  - RELATED: same subsystem/area, but a different fix',
      '  - UNI: unrelated',
      'Respond ONLY with valid JSON matching:',
      '{ "matches": [{ "issue_number": number, "verdict": "DUP" | "RELATED" | "UNI", "reasoning": string }] }',
      'Only include items with verdict DUP or RELATED.',
    ].join('\n');

    const screenUser = [
      `NEW_ISSUE (#${issue.number}): ${issue.title}`,
      (issue.body || 'No description provided.').slice(0, PER_ISSUE_CHARS * 2),
      '',
      'CANDIDATES:',
      batchBlock,
    ].join('\n');

    let screenParsed = { matches: [] };
    try {
      const raw = await callGroqWithFallback({
        apiKey: GROQ_API_KEY,
        systemPrompt: screenSystem,
        userPrompt: screenUser,
        temperature: 0.1,
        jsonMode: true,
        maxTokens: 1200,
      });
      screenParsed = JSON.parse(raw);
    } catch (err) {
      failedBatches++;
      console.warn(`[publish-issue-analysis] Batch ${i / batchSize + 1} screening failed: ${err.message}`);
      continue;
    }

    const matches = Array.isArray(screenParsed.matches) ? screenParsed.matches : [];
    for (const m of matches) {
      const num = Number(m.issue_number);
      // Anti-hallucination guard: number MUST exist in the current batch
      if (!validNumbers.has(num)) continue;
      if (m.verdict === 'RELATED') {
        related.add(num);
        continue;
      }
      if (m.verdict !== 'DUP') continue;

      const candidate = batch.find((b) => b.number === num);
      if (!candidate) continue;

      // Pass 2: Strict 1-on-1 confirmation
      const confirmSystem = [
        'You are a senior repository maintainer verifying a potential duplicate issue.',
        'Compare intent and root cause across ANY language (do NOT require matching wording or language).',
        'Set is_duplicate=true ONLY if resolving CANDIDATE would directly resolve NEW_ISSUE.',
        'When uncertain, default to is_duplicate=false.',
        'Respond ONLY with valid JSON matching:',
        '{ "is_duplicate": boolean, "reasoning": string }',
      ].join('\n');

      const confirmUser = [
        `NEW_ISSUE (#${issue.number}): ${issue.title}\n${(issue.body || '').slice(0, 2200)}`,
        '',
        `CANDIDATE (#${candidate.number}): ${candidate.title}\n${(candidate.body || '').slice(0, 2200)}`,
      ].join('\n');

      try {
        const rawConfirm = await callGroqWithFallback({
          apiKey: GROQ_API_KEY,
          systemPrompt: confirmSystem,
          userPrompt: confirmUser,
          temperature: 0.0,
          jsonMode: true,
          maxTokens: 900,
        });
        const confirmParsed = JSON.parse(rawConfirm);
        if (confirmParsed.is_duplicate === true) {
          confirmedDuplicates.push(num);
          if (confirmParsed.reasoning) reasons.push(`Duplicate of #${num}: ${confirmParsed.reasoning}`);
        } else {
          related.add(num);
        }
      } catch (err) {
        console.warn(`[publish-issue-analysis] Confirmation for #${num} failed: ${err.message}`);
      }

      if (confirmedDuplicates.length >= MAX_DUPLICATES) break;
    }

    if (confirmedDuplicates.length >= MAX_DUPLICATES) break;
  }

  return {
    duplicateNumbers: confirmedDuplicates,
    relatedNumbers: Array.from(related).filter((n) => !confirmedDuplicates.includes(n)).slice(0, 5),
    reason: reasons.join(' '),
    failedBatches,
  };
}

async function applyLabels(repo, issueNumber, labels) {
  const unique = Array.from(new Set(labels.filter(Boolean)));
  if (unique.length === 0) return;

  for (const name of unique) {
    try {
      await fetch(`https://api.github.com/repos/${repo}/labels`, {
        method: 'POST',
        headers: ghHeaders(),
        body: JSON.stringify({ name, color: getLabelColor(name) }),
      });
    } catch {
      // label may already exist
    }
  }

  const res = await fetch(`https://api.github.com/repos/${repo}/issues/${issueNumber}/labels`, {
    method: 'POST',
    headers: ghHeaders(),
    body: JSON.stringify({ labels: unique }),
  });
  if (!res.ok) {
    console.warn(`[publish-issue-analysis] Failed applying labels: ${await res.text()}`);
  }
}

async function upsertAnalysisComment(repo, issueNumber, payload) {
  const listRes = await fetch(
    `https://api.github.com/repos/${repo}/issues/${issueNumber}/comments?per_page=100`,
    { headers: ghHeaders() }
  );
  let existingComment = null;
  if (listRes.ok) {
    const comments = await listRes.json();
    existingComment = comments.find((c) => (c.body || '').includes(MARKER)) || null;
  }

  const statusLine = payload.is_duplicate
    ? `⚠️ **Possible Duplicate** of ${payload.duplicate_of.map((n) => `#${n}`).join(', ')}`
    : '✅ **Unique Issue** — no confirmed duplicate found';

  const filesSection =
    payload.affected_files.length > 0
      ? `\n\n**Affected files (codebase-awareness skill):**\n${payload.affected_files.map((f) => `- \`${f}\``).join('\n')}`
      : '';

  const relatedSection =
    payload.related_issues.length > 0
      ? `\n\n**Related issues:** ${payload.related_issues.map((n) => `#${n}`).join(', ')}`
      : '';

  const labelsSection =
    payload.contextual_labels.length > 0
      ? `\n\n**Suggested labels:** ${payload.contextual_labels.map((l) => `\`${l}\``).join(' ')}`
      : '';

  const body = [
    MARKER,
    `<!-- repoowl-data ${JSON.stringify(payload)} -->`,
    `### 🦉 RepoOwl Analysis`,
    '',
    statusLine,
    '',
    payload.analysis_summary || '_No summary available._',
    relatedSection,
    filesSection,
    labelsSection,
    '',
    `<sub>Zero-DB plugin pipeline · Dedup: \`${payload.dedup_source}\` · Skill: \`codebase-awareness\`</sub>`,
  ]
    .filter((line) => line !== undefined)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');

  const url = existingComment
    ? `https://api.github.com/repos/${repo}/issues/comments/${existingComment.id}`
    : `https://api.github.com/repos/${repo}/issues/${issueNumber}/comments`;

  const res = await fetch(url, {
    method: existingComment ? 'PATCH' : 'POST',
    headers: ghHeaders(),
    body: JSON.stringify({ body }),
  });

  if (!res.ok) {
    throw new Error(`Failed posting comment on #${issueNumber}: ${await res.text()}`);
  }
  console.log(
    `[publish-issue-analysis] ${existingComment ? 'Updated' : 'Posted'} canonical comment on #${issueNumber} (is_duplicate=${payload.is_duplicate})`
  );
}

async function run() {
  if (!GITHUB_TOKEN || !REPOSITORY || !ISSUE_NUMBER) {
    console.warn('[publish-issue-analysis] Missing GITHUB_TOKEN, REPOSITORY, or ISSUE_NUMBER. Skipping.');
    process.exit(0);
  }

  console.log(`[publish-issue-analysis] Processing ${REPOSITORY}#${ISSUE_NUMBER}...`);
  const issue = await fetchIssue(REPOSITORY, ISSUE_NUMBER);

  // 1. Deduplication result: prefer upstream action-genai-issue-dedup plugin output
  let duplicateNumbers = [];
  let relatedNumbers = [];
  let dedupReason = '';
  let dedupSource = 'action-genai-issue-dedup';

  if (PLUGIN_DEDUP_OK) {
    duplicateNumbers = parsePluginDuplicates(PLUGIN_DEDUP_TEXT, ISSUE_NUMBER);
    if (duplicateNumbers.length > 0) {
      dedupReason = `Flagged as duplicate of ${duplicateNumbers.map((n) => `#${n}`).join(', ')} by action-genai-issue-dedup plugin.`;
    }
    console.log(`[publish-issue-analysis] Using plugin output: ${duplicateNumbers.length} duplicate(s).`);
  } else if (GROQ_API_KEY) {
    dedupSource = 'groq-2pass-fallback';
    console.log('[publish-issue-analysis] Plugin output unavailable — running stateless 2-pass Groq fallback...');
    const candidates = await fetchRecentIssues(REPOSITORY, ISSUE_NUMBER, {
      state: ISSUE_STATE,
      limit: MAX_ISSUES,
    });
    console.log(`[publish-issue-analysis] Fetched ${candidates.length} live candidate issues from GitHub API.`);
    const res = await runGroqFallbackDedup(REPOSITORY, issue, candidates);
    duplicateNumbers = res.duplicateNumbers;
    relatedNumbers = res.relatedNumbers;
    dedupReason = res.reason;
    if (res.failedBatches > 0 && duplicateNumbers.length === 0 && !dedupReason) {
      dedupSource = 'groq-rate-limited';
      dedupReason = `Duplicate screening partially hit LLM rate limits (${res.failedBatches} batch(es) failed); re-run this workflow to retry.`;
    }
  } else {
    dedupSource = 'skipped-no-llm-key';
    console.warn('[publish-issue-analysis] Neither plugin output nor GROQ_API_KEY available for dedup.');
  }

  // 2. Codebase-awareness skill (runs ONCE per issue, separate from batch dedup)
  let awareness = {
    affected_files: [],
    components: [],
    root_cause_hypothesis: '',
    contextual_labels: [],
  };
  if (GROQ_API_KEY) {
    console.log('[publish-issue-analysis] Invoking codebase-awareness skill...');
    awareness = await analyzeCodebaseAwareness({
      repo: REPOSITORY,
      issue,
      githubToken: GITHUB_TOKEN,
      groqApiKey: GROQ_API_KEY,
    });
  }

  const summaryParts = [];
  if (dedupReason) summaryParts.push(dedupReason);
  if (awareness.root_cause_hypothesis) summaryParts.push(awareness.root_cause_hypothesis);
  const analysisSummary =
    summaryParts.join(' ') ||
    (duplicateNumbers.length > 0
      ? `Possible duplicate of ${duplicateNumbers.map((n) => `#${n}`).join(', ')}.`
      : 'Unique issue triaged by RepoOwl.');

  const payload = {
    schema: '1.0',
    issue_number: ISSUE_NUMBER,
    is_duplicate: duplicateNumbers.length > 0,
    duplicate_of: duplicateNumbers,
    related_issues: relatedNumbers,
    analysis_summary: analysisSummary,
    affected_files: awareness.affected_files,
    components: awareness.components,
    contextual_labels: awareness.contextual_labels,
    dedup_source: dedupSource,
    analyzed_at: new Date().toISOString(),
  };

  // 3. Persist directly on GitHub (zero external DB)
  await upsertAnalysisComment(REPOSITORY, ISSUE_NUMBER, payload);

  const labelsToApply = awareness.contextual_labels.slice(0, 1);
  if (payload.is_duplicate) labelsToApply.push('duplicate');
  await applyLabels(REPOSITORY, ISSUE_NUMBER, labelsToApply);

  console.log('[publish-issue-analysis] Done.');
}

run().catch((err) => {
  console.error('[publish-issue-analysis] Failed:', err);
  process.exit(1);
});
