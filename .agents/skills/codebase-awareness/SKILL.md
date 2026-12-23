---
name: codebase-awareness
description: Maps a GitHub issue (or pair of issues) to the most likely affected repository files, architectural components, and a concise root-cause hypothesis using a filtered, token-capped file tree. Designed to run independently from batch duplicate screening so deduplication stays fast and under LLM token limits.
---

# Codebase Awareness Skill

## Purpose
Keep **duplicate detection** pure, fast, and stateless while still giving RepoOwl and connected plugins (`action-genai-issue-dedup`, `Turing-agent`) accurate code-level context when needed.

## When to Invoke
- **Post-dedup enrichment**: Once per incoming issue, after duplicate screening completes.
- **Root-cause disambiguation (optional)**: When two issues have different wording/symptoms and a reviewer or agent needs to check whether they hit the same code path.
- **Never** inside batch duplicate-screening loops over 30–100 issues.

## Inputs
- `repository`: `owner/repo`
- `issue`: `{ number, title, body }`
- `fileTree` (optional): pre-filtered blob paths (excluding `node_modules`, lockfiles, images, fonts, `dist`, `build`, `plugins/`), capped at 500 paths.

## Output Schema (strict JSON)
```json
{
  "affected_files": ["path/to/file.js"],
  "components": ["extension-ui", "github-actions"],
  "root_cause_hypothesis": "1-2 concise sentences describing the likely mechanism.",
  "contextual_labels": ["lowercase-hyphenated-label"]
}
```

## Rules
1. Return **only** paths that exist verbatim in the provided file tree (max 8).
2. Return exactly **1** `contextual_labels` entry (most relevant lowercase, hyphen-separated functional area—not generic words like `bug` or `issue`).
3. Keep `root_cause_hypothesis` grounded strictly in the issue text and file paths—do not invent code details you haven't seen.
4. Use a multi-model fallback chain with exponential backoff on HTTP `429`.

## Runner
Implemented in `.github/scripts/codebase-awareness.js` (zero-DB, pure Node.js ESM).
