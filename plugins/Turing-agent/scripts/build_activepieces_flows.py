"""
build_activepieces_flows.py
===========================
Generates Activepieces v0.95.0 (schemaVersion "29") SharedTemplate JSON flows
inside plugins/Turing-agent/activepieces/flows/, reproducing every workflow and
branch from the legacy n8n workflows:

  1. turing-github-events.json   (4-branch EXECUTE_ALL_MATCH router)
  2. turing-jira-events.json     (Jira webhook -> POST /jira/webhook)
  3. turing-keep-alive.json      (Every 10 min -> GET {backend}/)
  4. turing-accept-invite.json   (Sync webhook -> accept pending GitHub invites)

All generated templates contain placeholders (YOUR_GITHUB_TOKEN) and NEVER real
secrets. Run sync_activepieces_flows.py to inject GITHUB_TOKEN and
TURING_BACKEND_URL from plugins/Turing-agent/activepieces/.env during upload.

Usage:
    python plugins/Turing-agent/scripts/build_activepieces_flows.py
    python plugins/Turing-agent/scripts/build_activepieces_flows.py --backend-url https://...
"""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

SCHEMA_VERSION = "29"
DEFAULT_BACKEND_URL = "https://turing-agent-backend.onrender.com"
TOKEN_PLACEHOLDER = "YOUR_GITHUB_TOKEN"
TIMESTAMP = datetime(2026, 12, 23, 0, 0, 0, tzinfo=timezone.utc).isoformat().replace("+00:00", "Z")

WEBHOOK_PIECE = "@activepieces/piece-webhook"
WEBHOOK_VERSION = "0.3.1"
HTTP_PIECE = "@activepieces/piece-http"
HTTP_VERSION = "0.13.8"
SCHEDULE_PIECE = "@activepieces/piece-schedule"
SCHEDULE_VERSION = "0.1.30"

SCRIPT_DIR = Path(__file__).resolve().parent
PLUGIN_ROOT = SCRIPT_DIR.parent
FLOWS_DIR = PLUGIN_ROOT / "activepieces" / "flows"


def prop_settings(keys: list[str], dynamic_keys: set[str] | None = None) -> dict:
    dyn = dynamic_keys or set()
    return {
        k: {"type": "DYNAMIC" if k in dyn else "MANUAL"}
        for k in keys
    }


def code_step(
    name: str,
    display_name: str,
    code: str,
    inputs: dict | None = None,
    next_action: dict | None = None,
    continue_on_failure: bool = False,
) -> dict:
    step = {
        "name": name,
        "displayName": display_name,
        "type": "CODE",
        "valid": True,
        "lastUpdatedDate": TIMESTAMP,
        "settings": {
            "sourceCode": {
                "packageJson": "{}",
                "code": code.strip() + "\n",
            },
            "input": inputs or {},
            "errorHandlingOptions": {
                "continueOnFailure": {"value": continue_on_failure},
                "retryOnFailure": {"value": False},
            },
        },
    }
    if next_action is not None:
        step["nextAction"] = next_action
    return step


def http_step(
    name: str,
    display_name: str,
    method: str,
    url: str,
    headers: dict | None = None,
    body_json: dict | str | None = None,
    timeout_sec: int = 60,
    failure_mode: str = "continue_none",
    next_action: dict | None = None,
) -> dict:
    has_body = body_json is not None and method.upper() not in ("GET", "HEAD")
    input_data = {
        "method": method.upper(),
        "url": url,
        "headers": headers or {},
        "queryParams": {},
        "authType": "NONE",
        "authFields": {},
        "body_type": "json" if has_body else "none",
        "body": {"data": body_json} if has_body else {},
        "response_is_binary": False,
        "use_proxy": False,
        "proxy_settings": {},
        "timeout": timeout_sec,
        "followRedirects": False,
        "failureMode": failure_mode,
    }
    step = {
        "name": name,
        "displayName": display_name,
        "type": "PIECE",
        "valid": True,
        "lastUpdatedDate": TIMESTAMP,
        "settings": {
            "pieceName": HTTP_PIECE,
            "pieceVersion": HTTP_VERSION,
            "actionName": "send_request",
            "propertySettings": prop_settings(list(input_data.keys())),
            "input": input_data,
            "errorHandlingOptions": {
                "continueOnFailure": {"value": False},
                "retryOnFailure": {"value": False},
            },
        },
    }
    if next_action is not None:
        step["nextAction"] = next_action
    return step


def webhook_trigger(display_name: str, next_action: dict | None = None) -> dict:
    input_data = {
        "authType": "none",
        "authFields": {},
    }
    trig = {
        "name": "trigger",
        "displayName": display_name,
        "type": "PIECE_TRIGGER",
        "valid": True,
        "lastUpdatedDate": TIMESTAMP,
        "settings": {
            "pieceName": WEBHOOK_PIECE,
            "pieceVersion": WEBHOOK_VERSION,
            "triggerName": "catch_webhook",
            "propertySettings": prop_settings(list(input_data.keys())),
            "input": input_data,
        },
    }
    if next_action is not None:
        trig["nextAction"] = next_action
    return trig


def schedule_trigger(display_name: str, minutes: int, next_action: dict | None = None) -> dict:
    input_data = {"minutes": minutes}
    trig = {
        "name": "trigger",
        "displayName": display_name,
        "type": "PIECE_TRIGGER",
        "valid": True,
        "lastUpdatedDate": TIMESTAMP,
        "settings": {
            "pieceName": SCHEDULE_PIECE,
            "pieceVersion": SCHEDULE_VERSION,
            "triggerName": "every_x_minutes",
            "propertySettings": prop_settings(list(input_data.keys())),
            "input": input_data,
        },
    }
    if next_action is not None:
        trig["nextAction"] = next_action
    return trig


def return_response_step(name: str, display_name: str, json_body: str, status: int = 200) -> dict:
    input_data = {
        "responseType": "json",
        "fields": {
            "status": status,
            "headers": {},
            "body": json_body,
        },
        "respond": "stop",
    }
    return {
        "name": name,
        "displayName": display_name,
        "type": "PIECE",
        "valid": True,
        "lastUpdatedDate": TIMESTAMP,
        "settings": {
            "pieceName": WEBHOOK_PIECE,
            "pieceVersion": WEBHOOK_VERSION,
            "actionName": "return_response",
            "propertySettings": prop_settings(list(input_data.keys())),
            "input": input_data,
            "errorHandlingOptions": {
                "continueOnFailure": {"value": False},
                "retryOnFailure": {"value": False},
            },
        },
    }


def router_step(
    name: str,
    display_name: str,
    execution_type: str,
    branches: list[dict],
    children: list[dict | None],
    next_action: dict | None = None,
) -> dict:
    step = {
        "name": name,
        "displayName": display_name,
        "type": "ROUTER",
        "valid": True,
        "lastUpdatedDate": TIMESTAMP,
        "settings": {
            "executionType": execution_type,
            "branches": branches,
        },
        "children": children,
    }
    if next_action is not None:
        step["nextAction"] = next_action
    return step


def wrap_template(
    display_name: str,
    external_id: str,
    summary: str,
    description: str,
    pieces: list[str],
    trigger: dict,
) -> dict:
    return {
        "name": display_name,
        "summary": summary,
        "description": description,
        "pieces": pieces,
        "flows": [
            {
                "displayName": display_name,
                "trigger": trigger,
                "valid": True,
                "schemaVersion": SCHEMA_VERSION,
                "notes": [],
            }
        ],
        "tags": [],
        "blogUrl": "",
        "metadata": {
            "externalId": external_id,
            "managedBy": "plugins/Turing-agent/activepieces",
        },
        "author": "Turing-agent",
        "categories": [],
        "type": "SHARED",
        "status": "PUBLISHED",
    }


def build_github_events_flow(backend_url: str) -> dict:
    config_code = """
export const code = async (inputs) => {
  const rawHeaders = inputs.headers || {};
  const headers = {};
  for (const [k, v] of Object.entries(rawHeaders)) {
    headers[String(k).toLowerCase()] = Array.isArray(v) ? String(v[0]) : String(v ?? '');
  }

  const body = inputs.body && typeof inputs.body === 'object' ? inputs.body : {};
  const event = String(headers['x-github-event'] || '').toLowerCase();
  const action = String(body.action || '').toLowerCase();
  const discussion = body.discussion || {};
  const comment = body.comment || {};
  const repository = body.repository || {};
  const commentBody = String(comment.body || '');
  const commentUser = comment.user || {};
  const association = String(comment.author_association || '').toUpperCase();
  const isMaintainer = ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(association);
  const isBot =
    commentUser.type === 'Bot' ||
    commentUser.login === 'Turing-agent' ||
    commentBody.includes('<!-- turing-bot');

  const isDiscussionCreated = event === 'discussion' && action === 'created';
  const isCommentCreated = event === 'discussion_comment' && action === 'created';

  const isTuringChat =
    isCommentCreated &&
    !isBot &&
    /turing/i.test(commentBody) &&
    !/approved/i.test(commentBody);

  const isMaintainerApproved =
    isCommentCreated &&
    !isBot &&
    isMaintainer &&
    /approved/i.test(commentBody);

  const isRwCommand =
    isCommentCreated &&
    !isBot &&
    isMaintainer &&
    /\\bRW\\b/.test(commentBody);

  const envBackend =
    (typeof process !== 'undefined' && process.env && process.env.TURING_BACKEND_URL) || '';
  const envToken =
    (typeof process !== 'undefined' && process.env && process.env.GITHUB_TOKEN) || '';

  const backendUrl = String(inputs.backendUrl || envBackend || '').replace(/\\/+$/, '');
  const githubToken = String(inputs.githubToken || envToken || '');

  return {
    event,
    action,
    backendUrl,
    githubToken,
    repoFullName: repository.full_name || '',
    repoOwner: (repository.owner && repository.owner.login) || '',
    repoName: repository.name || '',
    repoHtmlUrl: repository.html_url || '',
    defaultBranch: repository.default_branch || 'main',
    discussionNodeId: discussion.node_id || '',
    discussionNumber: discussion.number || 0,
    discussionTitle: discussion.title || '',
    discussionBody: discussion.body || '',
    discussionUrl: discussion.html_url || '',
    discussionAuthor: (discussion.user && discussion.user.login) || '',
    commentNodeId: comment.node_id || '',
    commentParentId: comment.parent_id || '',
    commentBody,
    commentAuthor: commentUser.login || '',
    is_new_bug_report: isDiscussionCreated,
    is_turing_chat: isTuringChat,
    is_maintainer_approved: isMaintainerApproved,
    is_rw_command: isRwCommand,
  };
};
"""

    eyes_code = """
export const code = async (inputs) => {
  const token = String(inputs.githubToken || '').trim();
  const subjectId = String(inputs.subjectId || '').trim();
  if (!token || token === 'YOUR_GITHUB_TOKEN' || !subjectId) {
    return { skipped: true, reason: 'Missing GITHUB_TOKEN or subjectId' };
  }
  const resp = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'Turing-agent',
    },
    body: JSON.stringify({
      query: 'mutation($id: ID!) { addReaction(input: {subjectId: $id, content: EYES}) { reaction { content } } }',
      variables: { id: subjectId },
    }),
  });
  return { status: resp.status, data: await resp.json().catch(() => ({})) };
};
"""

    graphql_comment_code = """
export const code = async (inputs) => {
  const token = String(inputs.githubToken || '').trim();
  const discussionId = String(inputs.discussionId || '').trim();
  const prefix = String(inputs.prefix || '');
  const rawBody = String(inputs.body || '').trim();
  const replyToId = String(inputs.replyToId || '').trim();

  if (!token || token === 'YOUR_GITHUB_TOKEN' || !discussionId || !rawBody) {
    return { skipped: true, commentId: null };
  }

  const finalBody = prefix ? `${prefix}${rawBody}` : rawBody;
  const variables = replyToId
    ? { id: discussionId, body: finalBody, replyTo: replyToId }
    : { id: discussionId, body: finalBody };
  const query = replyToId
    ? 'mutation($id: ID!, $body: String!, $replyTo: ID) { addDiscussionComment(input: {discussionId: $id, body: $body, replyToId: $replyTo}) { comment { id url } } }'
    : 'mutation($id: ID!, $body: String!) { addDiscussionComment(input: {discussionId: $id, body: $body}) { comment { id url } } }';

  const resp = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'Turing-agent',
    },
    body: JSON.stringify({ query, variables }),
  });
  const data = await resp.json().catch(() => ({}));
  const comment = data?.data?.addDiscussionComment?.comment || {};
  return { status: resp.status, commentId: comment.id || null, url: comment.url || null, data };
};
"""

    prepare_approved_issue_code = """
export const code = async (inputs) => {
  const cfg = inputs.cfg || {};
  const check = inputs.checkResult || {};
  const token = String(cfg.githubToken || '').trim();
  const backendUrl = String(cfg.backendUrl || '').replace(/\\/+$/, '');

  if (!token || token === 'YOUR_GITHUB_TOKEN') {
    throw new Error('GITHUB_TOKEN is not configured in Activepieces flow config.');
  }

  const ghHeaders = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'User-Agent': 'Turing-agent',
    Accept: 'application/vnd.github+json',
  };

  async function postProgressComment(markdown) {
    const resp = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: ghHeaders,
      body: JSON.stringify({
        query: 'mutation($id: ID!, $body: String!) { addDiscussionComment(input: {discussionId: $id, body: $body}) { comment { id url } } }',
        variables: { id: cfg.discussionNodeId, body: markdown },
      }),
    });
    const data = await resp.json().catch(() => ({}));
    return data?.data?.addDiscussionComment?.comment?.id || null;
  }

  if (check.exists) {
    const issueNum = check.issue_number;
    const issueUrl = check.issue_url;
    const progress = [
      '<!-- turing-bot-progress -->',
      '',
      '### ⚡ Turing-agent Fix in Progress...',
      `- [x] Issue [#${issueNum}](${issueUrl}) was already raised from this discussion.`,
      `- [x] Maintainer approval verified (@${cfg.commentAuthor})`,
      '- [⏳] Initializing codebase analysis & ephemeral environment...',
      '- [ ] Synthesizing solution & patch with Groq AI',
      '- [ ] Committing file changes to branch',
      '- [ ] Opening Pull Request',
    ].join('\\n');
    const progressCommentId = await postProgressComment(progress);
    return {
      reusedExisting: true,
      number: issueNum,
      html_url: issueUrl,
      title: check.issue_title || `Issue #${issueNum}`,
      body: check.issue_body || '',
      filesToModify: [],
      progressCommentId,
    };
  }

  const consResp = await fetch(`${backendUrl}/consolidate-discussion`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'ngrok-skip-browser-warning': 'true',
      'User-Agent': 'Turing-agent',
    },
    body: JSON.stringify({
      repo_full_name: cfg.repoFullName,
      discussion_number: cfg.discussionNumber,
      discussion_title: cfg.discussionTitle,
      discussion_body: cfg.discussionBody,
      maintainer_login: cfg.commentAuthor,
    }),
    signal: AbortSignal.timeout(120000),
  });
  if (!consResp.ok) {
    throw new Error(`consolidate-discussion failed (${consResp.status}): ${await consResp.text()}`);
  }
  const consolidated = await consResp.json();

  const issueResp = await fetch(`https://api.github.com/repos/${cfg.repoOwner}/${cfg.repoName}/issues`, {
    method: 'POST',
    headers: ghHeaders,
    body: JSON.stringify({
      title: consolidated.title,
      body: consolidated.body,
      labels: ['ready-for-work'],
    }),
  });
  if (!issueResp.ok) {
    throw new Error(`Create GitHub issue failed (${issueResp.status}): ${await issueResp.text()}`);
  }
  const issue = await issueResp.json();

  const progress = [
    '<!-- turing-bot-progress -->',
    '### ⚡ Turing-agent Fix in Progress...',
    `- [x] Maintainer approval verified (@${cfg.commentAuthor})`,
    `- [x] Created & linked Issue [#${issue.number}](${issue.html_url})`,
    '- [⏳] Initializing codebase analysis & ephemeral environment...',
    '- [ ] Synthesizing solution & patch with Groq AI',
    `- [ ] Committing file changes to branch \\`issue-${issue.number}\\``,
    '- [ ] Opening Pull Request',
  ].join('\\n');
  const progressCommentId = await postProgressComment(progress);

  return {
    reusedExisting: false,
    number: issue.number,
    html_url: issue.html_url,
    title: issue.title,
    body: issue.body || '',
    filesToModify: consolidated.files_to_modify || [],
    progressCommentId,
  };
};
"""

    resolve_and_pr_code = """
export const code = async (inputs) => {
  const cfg = inputs.cfg || {};
  const issue = inputs.issue || {};
  const token = String(cfg.githubToken || '').trim();
  const backendUrl = String(cfg.backendUrl || '').replace(/\\/+$/, '');

  const ghHeaders = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'User-Agent': 'Turing-agent',
    Accept: 'application/vnd.github+json',
  };

  // 1. Get default branch ref and base commit
  const refResp = await fetch(
    `https://api.github.com/repos/${cfg.repoFullName}/git/ref/heads/${cfg.defaultBranch}`,
    { headers: ghHeaders }
  );
  if (!refResp.ok) {
    throw new Error(`Failed to fetch branch ref (${refResp.status}): ${await refResp.text()}`);
  }
  const refData = await refResp.json();

  const commitResp = await fetch(
    `https://api.github.com/repos/${cfg.repoFullName}/git/commits/${refData.object.sha}`,
    { headers: ghHeaders }
  );
  if (!commitResp.ok) {
    throw new Error(`Failed to fetch base commit (${commitResp.status}): ${await commitResp.text()}`);
  }
  const baseCommit = await commitResp.json();

  // 2. Call Turing backend /resolve-issue (up to 300s)
  const resolveResp = await fetch(`${backendUrl}/resolve-issue`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'ngrok-skip-browser-warning': 'true',
      'User-Agent': 'Turing-agent',
    },
    body: JSON.stringify({
      issue_title: issue.title,
      issue_body: issue.body,
      issue_number: issue.number,
      repo_full_name: cfg.repoFullName,
      base_tree_sha: baseCommit.tree.sha,
      base_commit_sha: baseCommit.sha,
      discussion_url: cfg.discussionUrl,
      author: cfg.discussionAuthor,
      issue_url: issue.html_url,
      progress_comment_id: issue.progressCommentId || null,
      files_to_modify: issue.filesToModify || [],
    }),
    signal: AbortSignal.timeout(300000),
  });
  if (!resolveResp.ok) {
    throw new Error(`resolve-issue failed (${resolveResp.status}): ${await resolveResp.text()}`);
  }
  const resolveResult = await resolveResp.json();

  // 3. Build Pull Request body (clean UTF-8)
  const discBody = String(cfg.discussionBody || '');
  const issueNum = issue.number;
  const author = cfg.discussionAuthor || '';
  const allUrls = discBody.match(/https?:\\/\\/[^\\s)\\\\"<>]+/g) || [];
  const mediaUrls = allUrls.filter((u) =>
    /user-attachments|githubusercontent|\\.(png|jpe?g|gif|webp|svg|mp4|mov|webm)(\\?|$)/i.test(u)
  );

  const codeBlocks = [];
  const codeRe = /```([\\w-]*)\\r?\\n([\\s\\S]*?)```/g;
  let m;
  while ((m = codeRe.exec(discBody)) !== null) {
    const lang = m[1].trim();
    const blockCode = m[2].trim();
    if (
      !lang ||
      /^(text|log|sh|bash|shell|json|yaml|yml|txt)$/i.test(lang) ||
      /error|exception|traceback|stack|fatal|warn|429|quota/i.test(blockCode)
    ) {
      codeBlocks.push({ lang: lang || 'text', code: blockCode });
    }
  }

  let body = '## 🤖 Automated Fix — Turing-agent (powered by TinyFish)\\n\\n';
  body += `> This PR was **automatically generated, coded, and verified** by [Turing-agent](https://github.com/Turing-agent) `;
  body += `to resolve Discussion [#${cfg.discussionNumber}](${cfg.discussionUrl}).\\n\\n`;
  body += `**Closes** #${issueNum}  \\n`;
  body += `**Discussion**: [#${cfg.discussionNumber} — ${cfg.discussionTitle}](${cfg.discussionUrl})  \\n`;
  body += `**Branch**: \\`${resolveResult.branch_name || 'issue-' + issueNum}\\`  \\n\\n`;

  if (resolveResult.tinyfish_summary || (resolveResult.tinyfish_screenshots && resolveResult.tinyfish_screenshots.length > 0)) {
    body += '---\\n\\n## 🐟 TinyFish Web Agent Live Verification\\n\\n';
    if (resolveResult.live_url) {
      body += `**Target Website**: ${resolveResult.live_url}\\n\\n`;
    }
    if (resolveResult.tinyfish_summary) {
      body += `> ${resolveResult.tinyfish_summary}\\n\\n`;
    }
    (resolveResult.tinyfish_screenshots || []).forEach((img, i) => {
      body += `**Screenshot ${i + 1}**: [View Live Screenshot](${img})\\n\\n![TinyFish Verification Step ${i + 1}](${img})\\n\\n`;
    });
  }

  const filesChanged = resolveResult.files_changed || (resolveResult.changed_paths || []).length;
  if (filesChanged > 0) {
    body += '---\\n\\n## 🧠 AI-Generated Fix\\n\\n';
    if (resolveResult.summary) {
      body += `> ${resolveResult.summary}\\n\\n`;
    }
    body += `**Files changed (${filesChanged}):**\\n\\n`;
    (resolveResult.changed_paths || []).forEach((p) => {
      body += `- \\`${p}\\`\\n`;
    });
    body += '\\n';
  }

  body += '---\\n\\n## 📋 Problem Description\\n\\n';
  const descPreview = discBody.length > 2000
    ? discBody.substring(0, 2000) + '\\n\\n_...full details in the linked discussion_'
    : discBody;
  body += descPreview + '\\n\\n';

  if (mediaUrls.length > 0) {
    body += '---\\n\\n## 🎨 Visual Evidence\\n\\n';
    mediaUrls.forEach((url, i) => {
      const isVideo = /\\.(mp4|mov|webm)(\\?|$)/i.test(url);
      if (isVideo) {
        body += `**🎬 Recording ${i + 1}:** [View video](${url})\\n\\n`;
      } else {
        body += `**📸 Screenshot ${i + 1}:**\\n\\n![Visual evidence from discussion #${cfg.discussionNumber}](${url})\\n\\n`;
      }
    });
  }

  if (codeBlocks.length > 0) {
    body += '---\\n\\n## 📄 Relevant Logs & Errors\\n\\n';
    codeBlocks.slice(0, 4).forEach((block, i) => {
      const snippet = block.code.length > 1000
        ? block.code.substring(0, 1000) + '\\n# ...(truncated)'
        : block.code;
      body += `<details>\\n<summary>Log block ${i + 1}</summary>\\n\\n\\`\\`\\`${block.lang}\\n${snippet}\\n\\`\\`\\`\\n\\n</details>\\n\\n`;
    });
  }

  body += '---\\n\\n## 🔗 References\\n\\n';
  body += `- 📌 **Discussion**: [#${cfg.discussionNumber} — ${cfg.discussionTitle}](${cfg.discussionUrl})\\n`;
  body += `- 🔗 **Issue**: #${issueNum} — ${issue.html_url}\\n`;
  body += `- 👤 **Discussion Author / Co-author**: @${author}\\n`;
  body += `- 🏠 **Repository**: [${cfg.repoFullName}](${cfg.repoHtmlUrl})\\n\\n`;
  body += '---\\n\\n';
  body += '_This PR contains AI-generated code changes by [Turing-agent](https://github.com/Turing-agent) powered by [TinyFish](https://tinyfish.ai). Please review carefully before merging._\\n\\n';
  body += `Co-authored-by: ${author} <${author}@users.noreply.github.com>`;

  const prResp = await fetch(`https://api.github.com/repos/${cfg.repoFullName}/pulls`, {
    method: 'POST',
    headers: ghHeaders,
    body: JSON.stringify({
      title: `Fix #${issueNum}: ${issue.title}`,
      head: resolveResult.branch_name || `issue-${issueNum}`,
      base: cfg.defaultBranch,
      body,
    }),
  });
  if (!prResp.ok) {
    throw new Error(`Open Pull Request failed (${prResp.status}): ${await prResp.text()}`);
  }
  const pr = await prResp.json();

  // 4. Update progress comment in discussion
  if (issue.progressCommentId) {
    let progressBody = '<!-- turing-bot-progress -->\\n### ✅ Turing-agent Fix Completed!\\n';
    progressBody += `- [x] Maintainer approval verified (@${cfg.commentAuthor || author})\\n`;
    progressBody += `- [x] Created & linked Issue [#${issue.number}](${issue.html_url})\\n`;
    progressBody += `- [x] Codebase files inspected (${resolveResult.files_analyzed || 0} files analyzed)\\n`;
    progressBody += `- [x] Solution synthesized by Groq AI (${resolveResult.files_changed || 0} file(s) modified)\\n`;
    progressBody += `- [x] Changes committed & pushed to branch \\`${resolveResult.branch_name}\\` (\\`${resolveResult.commit_sha ? resolveResult.commit_sha.substring(0, 7) : ''}\\`)\\n`;
    progressBody += `- [x] **Pull Request Opened**: [#${pr.number}](${pr.html_url}) 🎉\\n\\n`;

    if (resolveResult.changed_paths && resolveResult.changed_paths.length > 0) {
      progressBody += '**Modified Files:**\\n';
      resolveResult.changed_paths.forEach((p) => {
        progressBody += `- \\`${p}\\`\\n`;
      });
      progressBody += '\\n';
    }
    if (resolveResult.summary) {
      progressBody += `> **Summary**: ${resolveResult.summary}\\n\\n`;
    }
    progressBody += `_Co-authored with @${author}._`;

    await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: ghHeaders,
      body: JSON.stringify({
        query: 'mutation($input: UpdateDiscussionCommentInput!) { updateDiscussionComment(input: $input) { comment { id url } } }',
        variables: {
          input: {
            commentId: issue.progressCommentId,
            body: progressBody,
          },
        },
      }),
    });
  }

  return {
    prNumber: pr.number,
    prUrl: pr.html_url,
    branch: resolveResult.branch_name || `issue-${issueNum}`,
  };
};
"""

    rw_reply_code = """
export const code = async (inputs) => {
  const token = String(inputs.githubToken || '').trim();
  const discussionId = String(inputs.discussionId || '').trim();
  const check = inputs.checkResult || {};
  if (!token || token === 'YOUR_GITHUB_TOKEN' || !discussionId) {
    return { skipped: true };
  }
  const body = `<!-- turing-bot -->\\n\\n⚠️ **Issue already raised.** Issue [#${check.issue_number}](${check.issue_url}) was previously created from this discussion. To trigger an automated PR, comment \\`approved\\`.`;
  const resp = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'Turing-agent',
    },
    body: JSON.stringify({
      query: 'mutation($id: ID!, $body: String!) { addDiscussionComment(input: {discussionId: $id, body: $body}) { comment { id url } } }',
      variables: { id: discussionId, body },
    }),
  });
  return { status: resp.status, data: await resp.json().catch(() => ({})) };
};
"""

    turing_headers = {
        "Content-Type": "application/json",
        "ngrok-skip-browser-warning": "true",
        "User-Agent": "Turing-agent",
    }

    # Branch 1: New Bug Report (discussion.created)
    branch_new_bug = code_step(
        "step_eyes_discussion",
        "Acknowledge Discussion with Eyes",
        eyes_code,
        inputs={
            "githubToken": "{{step_config['githubToken']}}",
            "subjectId": "{{step_config['discussionNodeId']}}",
        },
        continue_on_failure=True,
        next_action=http_step(
            "step_triage_discussion",
            "Triage Discussion with Turing Backend",
            "POST",
            "{{step_config['backendUrl']}}/triage-discussion",
            headers=turing_headers,
            body_json={
                "discussion_title": "{{step_config['discussionTitle']}}",
                "discussion_body": "{{step_config['discussionBody']}}",
                "discussion_number": "{{step_config['discussionNumber']}}",
                "discussion_url": "{{step_config['discussionUrl']}}",
                "author": "{{step_config['discussionAuthor']}}",
                "repository": "{{step_config['repoFullName']}}",
            },
            timeout_sec=300,
            next_action=code_step(
                "step_post_validation_comment",
                "Post Turing Validation Comment",
                graphql_comment_code,
                inputs={
                    "githubToken": "{{step_config['githubToken']}}",
                    "discussionId": "{{step_config['discussionNodeId']}}",
                    "prefix": "<!-- turing-bot -->\n\n",
                    "body": "{{step_triage_discussion['body']['validation_comment']}}",
                    "replyToId": "",
                },
                next_action=code_step(
                    "step_post_correlation_reply",
                    "Post RepoOwl Context Correlation Reply",
                    graphql_comment_code,
                    inputs={
                        "githubToken": "{{step_config['githubToken']}}",
                        "discussionId": "{{step_config['discussionNodeId']}}",
                        "prefix": "",
                        "body": "{{step_triage_discussion['body']['tinyfish_correlation_comment']}}",
                        "replyToId": "{{step_post_validation_comment['commentId']}}",
                    },
                    continue_on_failure=True,
                ),
            ),
        ),
    )

    # Branch 2: Turing Chat (discussion_comment.created mentioning Turing)
    chat_reply_code = """
export const code = async (inputs) => {
  const token = String(inputs.githubToken || '').trim();
  const discussionId = String(inputs.discussionId || '').trim();
  const commentNodeId = String(inputs.commentNodeId || '').trim();
  const commentParentId = String(inputs.commentParentId || '').trim();
  const apiBody = inputs.apiBody || {};
  const text = String(apiBody.reply || apiBody.output || '').trim();

  if (!token || token === 'YOUR_GITHUB_TOKEN' || !discussionId || !text) {
    return { skipped: true };
  }
  const replyTo = commentParentId ? null : (commentNodeId || null);
  const resp = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'Turing-agent',
    },
    body: JSON.stringify({
      query: 'mutation($id: ID!, $body: String!, $replyTo: ID) { addDiscussionComment(input: {discussionId: $id, body: $body, replyToId: $replyTo}) { comment { url } } }',
      variables: {
        id: discussionId,
        replyTo,
        body: `<!-- turing-bot -->\\n\\n${text}`,
      },
    }),
  });
  return { status: resp.status, data: await resp.json().catch(() => ({})) };
};
"""
    branch_chat = code_step(
        "step_eyes_chat",
        "Acknowledge Chat with Eyes",
        eyes_code,
        inputs={
            "githubToken": "{{step_config['githubToken']}}",
            "subjectId": "{{step_config['commentNodeId']}}",
        },
        continue_on_failure=True,
        next_action=http_step(
            "step_call_chat_turing",
            "Call Turing Chat API",
            "POST",
            "{{step_config['backendUrl']}}/chat-turing",
            headers=turing_headers,
            body_json={
                "discussion_title": "{{step_config['discussionTitle']}}",
                "discussion_body": "{{step_config['discussionBody']}}",
                "discussion_number": "{{step_config['discussionNumber']}}",
                "discussion_url": "{{step_config['discussionUrl']}}",
                "discussion_id": "{{step_config['discussionNodeId']}}",
                "comment_id": "{{step_config['commentNodeId']}}",
                "comment_body": "{{step_config['commentBody']}}",
                "comment_author": "{{step_config['commentAuthor']}}",
                "repository": "{{step_config['repoFullName']}}",
            },
            timeout_sec=120,
            next_action=code_step(
                "step_post_chat_reply",
                "Post AI Reply to Discussion",
                chat_reply_code,
                inputs={
                    "githubToken": "{{step_config['githubToken']}}",
                    "discussionId": "{{step_config['discussionNodeId']}}",
                    "commentNodeId": "{{step_config['commentNodeId']}}",
                    "commentParentId": "{{step_config['commentParentId']}}",
                    "apiBody": "{{step_call_chat_turing['body']}}",
                },
            ),
        ),
    )

    # Branch 3: Maintainer Approval ('approved')
    branch_approved = code_step(
        "step_eyes_approved",
        "Acknowledge Approval with Eyes",
        eyes_code,
        inputs={
            "githubToken": "{{step_config['githubToken']}}",
            "subjectId": "{{step_config['commentNodeId']}}",
        },
        continue_on_failure=True,
        next_action=http_step(
            "step_check_issue_approved",
            "Check Existing Issue (Approved)",
            "POST",
            "{{step_config['backendUrl']}}/check-discussion-issue",
            headers=turing_headers,
            body_json={
                "repository": "{{step_config['repoFullName']}}",
                "discussion_node_id": "{{step_config['discussionNodeId']}}",
            },
            timeout_sec=60,
            next_action=code_step(
                "step_prepare_approved_issue",
                "Reuse or Consolidate & Create Issue",
                prepare_approved_issue_code,
                inputs={
                    "cfg": "{{step_config}}",
                    "checkResult": "{{step_check_issue_approved['body']}}",
                },
                next_action=code_step(
                    "step_resolve_and_pr",
                    "Resolve Issue, Open PR & Update Progress",
                    resolve_and_pr_code,
                    inputs={
                        "cfg": "{{step_config}}",
                        "issue": "{{step_prepare_approved_issue}}",
                    },
                ),
            ),
        ),
    )

    # Branch 4: RW Command ('\bRW\b')
    rw_router = router_step(
        "step_rw_router",
        "Issue Already Raised? (RW)",
        "EXECUTE_FIRST_MATCH",
        branches=[
            {
                "branchType": "CONDITION",
                "branchName": "Already Raised",
                "conditions": [
                    [
                        {
                            "firstValue": "{{step_check_issue_rw['body']['exists']}}",
                            "operator": "BOOLEAN_IS_TRUE",
                        }
                    ]
                ],
            },
            {
                "branchType": "FALLBACK",
                "branchName": "Raise New Issue",
            },
        ],
        children=[
            code_step(
                "step_post_rw_already_raised",
                "Post RW Already Raised Comment",
                rw_reply_code,
                inputs={
                    "githubToken": "{{step_config['githubToken']}}",
                    "discussionId": "{{step_config['discussionNodeId']}}",
                    "checkResult": "{{step_check_issue_rw['body']}}",
                },
                continue_on_failure=True,
            ),
            http_step(
                "step_call_raise_issue_only",
                "Call Raise Issue Only API",
                "POST",
                "{{step_config['backendUrl']}}/raise-issue-only",
                headers=turing_headers,
                body_json={
                    "repository": "{{step_config['repoFullName']}}",
                    "discussion_number": "{{step_config['discussionNumber']}}",
                    "discussion_title": "{{step_config['discussionTitle']}}",
                    "discussion_body": "{{step_config['discussionBody']}}",
                    "discussion_node_id": "{{step_config['discussionNodeId']}}",
                    "discussion_url": "{{step_config['discussionUrl']}}",
                    "requester": "{{step_config['commentAuthor']}}",
                },
                timeout_sec=120,
            ),
        ],
    )

    branch_rw = code_step(
        "step_eyes_rw",
        "Acknowledge RW Command with Eyes",
        eyes_code,
        inputs={
            "githubToken": "{{step_config['githubToken']}}",
            "subjectId": "{{step_config['commentNodeId']}}",
        },
        continue_on_failure=True,
        next_action=http_step(
            "step_check_issue_rw",
            "Check Existing Issue (RW)",
            "POST",
            "{{step_config['backendUrl']}}/check-discussion-issue",
            headers=turing_headers,
            body_json={
                "repository": "{{step_config['repoFullName']}}",
                "discussion_node_id": "{{step_config['discussionNodeId']}}",
            },
            timeout_sec=60,
            next_action=rw_router,
        ),
    )

    main_router = router_step(
        "step_route_by_event",
        "Route by GitHub Event",
        "EXECUTE_ALL_MATCH",
        branches=[
            {
                "branchType": "CONDITION",
                "branchName": "New Bug Report",
                "conditions": [[{"firstValue": "{{step_config['is_new_bug_report']}}", "operator": "BOOLEAN_IS_TRUE"}]],
            },
            {
                "branchType": "CONDITION",
                "branchName": "Turing Chat",
                "conditions": [[{"firstValue": "{{step_config['is_turing_chat']}}", "operator": "BOOLEAN_IS_TRUE"}]],
            },
            {
                "branchType": "CONDITION",
                "branchName": "Maintainer Approval",
                "conditions": [[{"firstValue": "{{step_config['is_maintainer_approved']}}", "operator": "BOOLEAN_IS_TRUE"}]],
            },
            {
                "branchType": "CONDITION",
                "branchName": "RW Command",
                "conditions": [[{"firstValue": "{{step_config['is_rw_command']}}", "operator": "BOOLEAN_IS_TRUE"}]],
            },
        ],
        children=[branch_new_bug, branch_chat, branch_approved, branch_rw],
    )

    config_step = code_step(
        "step_config",
        "Normalize Event & Runtime Config",
        config_code,
        inputs={
            "headers": "{{trigger['headers']}}",
            "body": "{{trigger['body']}}",
            "backendUrl": backend_url,
            "githubToken": TOKEN_PLACEHOLDER,
        },
        next_action=main_router,
    )

    trigger = webhook_trigger("GitHub Events Webhook", next_action=config_step)

    return wrap_template(
        display_name="Turing-Agent: GitHub Events",
        external_id="turing-github-events",
        summary="Handles GitHub discussion creation, @Turing chat, maintainer approval PR flow, and RW issue creation.",
        description="Activepieces port of turing-agent-workflow.json (GitHub Events 4-branch router).",
        pieces=[WEBHOOK_PIECE, HTTP_PIECE],
        trigger=trigger,
    )


def build_jira_events_flow(backend_url: str) -> dict:
    forward_step = http_step(
        "step_forward_jira",
        "Forward to Jira Backend Webhook",
        "POST",
        f"{backend_url.rstrip('/')}/jira/webhook",
        headers={
            "Content-Type": "application/json",
            "User-Agent": "Turing-activepieces-bridge",
        },
        body_json="{{trigger['body']}}",
        timeout_sec=60,
    )
    trigger = webhook_trigger("Jira Events Webhook", next_action=forward_step)
    return wrap_template(
        display_name="Turing-Agent: Jira Events Bridge",
        external_id="turing-jira-events",
        summary="Forwards Jira webhook events directly to Turing-agent /jira/webhook.",
        description="Activepieces port of the Jira Webhook branch from turing-agent-workflow.json.",
        pieces=[WEBHOOK_PIECE, HTTP_PIECE],
        trigger=trigger,
    )


def build_keep_alive_flow(backend_url: str) -> dict:
    ping_step = http_step(
        "step_ping_backend",
        "Ping Turing Backend",
        "GET",
        f"{backend_url.rstrip('/')}/",
        timeout_sec=15,
        failure_mode="continue_all",
    )
    trigger = schedule_trigger("Every 10 Minutes (Keep Alive)", minutes=10, next_action=ping_step)
    return wrap_template(
        display_name="Turing-Agent: Backend Keep-Alive",
        external_id="turing-keep-alive",
        summary="Pings the Turing-agent FastAPI backend every 10 minutes to prevent free-tier sleep.",
        description="Activepieces port of the Schedule Trigger (Keep Alive) branch from turing-agent-workflow.json.",
        pieces=[SCHEDULE_PIECE, HTTP_PIECE],
        trigger=trigger,
    )


def build_accept_invite_flow() -> dict:
    accept_code = """
export const code = async (inputs) => {
  const envToken =
    (typeof process !== 'undefined' && process.env && process.env.GITHUB_TOKEN) || '';
  const token = String(inputs.githubToken || envToken || '').trim();
  if (!token || token === 'YOUR_GITHUB_TOKEN') {
    return {
      status: 'error',
      acceptedCount: 0,
      message: 'GITHUB_TOKEN is not configured in Activepieces flow config.',
    };
  }

  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Turing-agent',
  };

  const listResp = await fetch('https://api.github.com/user/repository_invitations', { headers });
  if (!listResp.ok) {
    return {
      status: 'error',
      acceptedCount: 0,
      httpStatus: listResp.status,
      message: `Failed to fetch invitations (${listResp.status}).`,
    };
  }

  const invites = await listResp.json();
  if (!Array.isArray(invites) || invites.length === 0) {
    return {
      status: 'idle',
      acceptedCount: 0,
      message: 'No pending collaborator invitations found for Turing-agent.',
    };
  }

  const accepted = [];
  const failed = [];
  for (const inv of invites) {
    if (!inv || !inv.id) continue;
    const patchResp = await fetch(`https://api.github.com/user/repository_invitations/${inv.id}`, {
      method: 'PATCH',
      headers,
    });
    if (patchResp.ok || patchResp.status === 204) {
      accepted.push({
        id: inv.id,
        repository: inv.repository && inv.repository.full_name,
      });
    } else {
      failed.push({
        id: inv.id,
        repository: inv.repository && inv.repository.full_name,
        httpStatus: patchResp.status,
      });
    }
  }

  if (accepted.length === 0 && failed.length > 0) {
    return {
      status: 'error',
      acceptedCount: 0,
      failed,
      message: 'Failed to accept pending invitations.',
    };
  }

  return {
    status: 'success',
    acceptedCount: accepted.length,
    invitationId: accepted[0] ? accepted[0].id : null,
    accepted,
    failed,
    message: `Turing-agent accepted ${accepted.length} pending repository invitation(s)!`,
  };
};
"""
    accept_step = code_step(
        "step_accept_invites",
        "Fetch & Accept Pending Invitations",
        accept_code,
        inputs={"githubToken": TOKEN_PLACEHOLDER},
        next_action=return_response_step(
            "step_return_response",
            "Return JSON Response",
            "{{step_accept_invites}}",
            status=200,
        ),
    )
    trigger = webhook_trigger("Accept Turing Invite Webhook (/sync)", next_action=accept_step)
    return wrap_template(
        display_name="Turing-Agent: Accept Collaborator Invites",
        external_id="turing-accept-invite",
        summary="Checks pending GitHub collaborator invitations and accepts them (call via /sync URL).",
        description="Activepieces port of accept-turing-invite-workflow.json.",
        pieces=[WEBHOOK_PIECE],
        trigger=trigger,
    )


def build_all(backend_url: str) -> list[Path]:
    FLOWS_DIR.mkdir(parents=True, exist_ok=True)
    outputs = {
        "turing-github-events.json": build_github_events_flow(backend_url),
        "turing-jira-events.json": build_jira_events_flow(backend_url),
        "turing-keep-alive.json": build_keep_alive_flow(backend_url),
        "turing-accept-invite.json": build_accept_invite_flow(),
    }
    paths = []
    for filename, template in outputs.items():
        path = FLOWS_DIR / filename
        path.write_text(json.dumps(template, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        paths.append(path)
    return paths


def main() -> None:
    parser = argparse.ArgumentParser(description="Build Activepieces flow JSON templates for Turing-agent.")
    parser.add_argument("--backend-url", default=DEFAULT_BACKEND_URL, help="Default FastAPI backend base URL.")
    args = parser.parse_args()
    paths = build_all(args.backend_url.rstrip("/"))
    for p in paths:
        print(f"Generated {p}")


if __name__ == "__main__":
    main()
