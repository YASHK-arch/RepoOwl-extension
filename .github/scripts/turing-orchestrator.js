'use strict';

/**
 * Zero-cost native GitHub Actions orchestrator for plugins/Turing-agent.
 *
 * Replaces n8n Cloud and eliminates the need to host a separate Activepieces
 * server for GitHub Discussion workflows. Runs directly on GitHub Actions
 * (free & unlimited on public repos) and talks to the Turing FastAPI backend
 * (e.g. Render Free via plugins/Turing-agent/render.yaml).
 *
 * Handles all 4 branches:
 *   1. New Bug Report      (discussion.created)
 *   2. Turing Chat         (discussion_comment.created mentioning "Turing")
 *   3. Maintainer Approval (discussion_comment.created matching /approved/i)
 *   4. RW Command          (discussion_comment.created matching /\bRW\b/)
 */

const fs = require('node:fs');

const BACKEND_URL = String(process.env.TURING_BACKEND_URL || '').trim().replace(/\/+$/, '');
const WEBHOOK_SECRET = String(process.env.TURING_WEBHOOK_SECRET || '');
const GITHUB_TOKEN = String(process.env.TURING_GITHUB_TOKEN || process.env.GITHUB_TOKEN || '').trim();
const EVENT_NAME = String(process.env.GITHUB_EVENT_NAME || '').trim().toLowerCase();
const EVENT_PATH = process.env.GITHUB_EVENT_PATH || '';
const DISPATCH_EVENT_TYPE = String(process.env.DISPATCH_EVENT_TYPE || 'health').trim();

const MAINTAINER_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function backendHeaders() {
  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'Turing-agent-gha',
  };
  if (WEBHOOK_SECRET) headers['X-Turing-Secret'] = WEBHOOK_SECRET;
  return headers;
}

function githubHeaders() {
  return {
    Authorization: `Bearer ${GITHUB_TOKEN}`,
    'Content-Type': 'application/json',
    'User-Agent': 'Turing-agent',
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

/**
 * Calls the Turing FastAPI backend with a single retry on Render Free cold-start
 * responses (502/503/504 or transient fetch failures).
 */
async function callBackend(path, { method = 'POST', body = undefined, timeoutMs = 120000 } = {}) {
  const url = `${BACKEND_URL}${path}`;
  const attempts = 2;

  for (let i = 1; i <= attempts; i++) {
    try {
      const resp = await fetch(url, {
        method,
        headers: backendHeaders(),
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });

      if ((resp.status === 502 || resp.status === 503 || resp.status === 504) && i < attempts) {
        console.log(`Backend returned ${resp.status} (possible cold start); retrying in 10s...`);
        await sleep(10000);
        continue;
      }

      const text = await resp.text();
      if (!resp.ok) {
        throw new Error(`${method} ${path} failed (${resp.status}): ${text.slice(0, 600)}`);
      }
      try {
        return JSON.parse(text);
      } catch {
        return { raw: text };
      }
    } catch (err) {
      if (i < attempts && /timeout|abort|fetch failed|ECONNRESET|ETIMEDOUT/i.test(String(err))) {
        console.log(`Transient error calling ${path} (${err.message}); retrying in 10s...`);
        await sleep(10000);
        continue;
      }
      throw err;
    }
  }
}

async function githubGraphql(query, variables) {
  const resp = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: githubHeaders(),
    body: JSON.stringify({ query, variables }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data.errors) {
    console.warn('GitHub GraphQL warning:', resp.status, JSON.stringify(data.errors || data).slice(0, 400));
  }
  return data;
}

async function githubRest(url, { method = 'GET', body = undefined } = {}) {
  const resp = await fetch(url, {
    method,
    headers: githubHeaders(),
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(`GitHub REST ${method} ${url} failed (${resp.status}): ${JSON.stringify(data).slice(0, 500)}`);
  }
  return data;
}

async function addEyesReaction(subjectId) {
  if (!subjectId) return;
  await githubGraphql(
    'mutation($id: ID!) { addReaction(input: {subjectId: $id, content: EYES}) { reaction { content } } }',
    { id: subjectId }
  );
}

async function addDiscussionComment(discussionId, body, replyToId = null) {
  const text = String(body || '').trim();
  if (!discussionId || !text) return { commentId: null, url: null };
  const variables = replyToId
    ? { id: discussionId, body: text, replyTo: replyToId }
    : { id: discussionId, body: text };
  const query = replyToId
    ? 'mutation($id: ID!, $body: String!, $replyTo: ID) { addDiscussionComment(input: {discussionId: $id, body: $body, replyToId: $replyTo}) { comment { id url } } }'
    : 'mutation($id: ID!, $body: String!) { addDiscussionComment(input: {discussionId: $id, body: $body}) { comment { id url } } }';
  const data = await githubGraphql(query, variables);
  const comment = data?.data?.addDiscussionComment?.comment || {};
  return { commentId: comment.id || null, url: comment.url || null };
}

async function updateDiscussionComment(commentId, body) {
  if (!commentId) return;
  await githubGraphql(
    'mutation($input: UpdateDiscussionCommentInput!) { updateDiscussionComment(input: $input) { comment { id url } } }',
    { input: { commentId, body } }
  );
}

function classifyEvent(eventName, payload) {
  const action = String(payload.action || '').toLowerCase();
  const discussion = payload.discussion || {};
  const comment = payload.comment || {};
  const repository = payload.repository || {};
  const commentBody = String(comment.body || '');
  const commentUser = comment.user || {};
  const association = String(comment.author_association || '').toUpperCase();
  const isMaintainer = MAINTAINER_ASSOCIATIONS.has(association);
  const isBot =
    commentUser.type === 'Bot' ||
    commentUser.login === 'Turing-agent' ||
    commentBody.includes('<!-- turing-bot');

  const isDiscussionCreated = eventName === 'discussion' && action === 'created';
  const isCommentCreated = eventName === 'discussion_comment' && action === 'created';

  return {
    cfg: {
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
    },
    isNewBugReport: isDiscussionCreated,
    isTuringChat: isCommentCreated && !isBot && /turing/i.test(commentBody) && !/approved/i.test(commentBody),
    isMaintainerApproved: isCommentCreated && !isBot && isMaintainer && /approved/i.test(commentBody),
    isRwCommand: isCommentCreated && !isBot && isMaintainer && /\bRW\b/.test(commentBody),
  };
}

function buildPullRequestBody(cfg, issue, resolveResult) {
  const discBody = String(cfg.discussionBody || '');
  const issueNum = issue.number;
  const author = cfg.discussionAuthor || '';
  const allUrls = discBody.match(/https?:\/\/[^\s)\\"<>]+/g) || [];
  const mediaUrls = allUrls.filter((u) =>
    /user-attachments|githubusercontent|\.(png|jpe?g|gif|webp|svg|mp4|mov|webm)(\?|$)/i.test(u)
  );

  const codeBlocks = [];
  const codeRe = /```([\w-]*)\r?\n([\s\S]*?)```/g;
  let match;
  while ((match = codeRe.exec(discBody)) !== null) {
    const lang = match[1].trim();
    const blockCode = match[2].trim();
    if (
      !lang ||
      /^(text|log|sh|bash|shell|json|yaml|yml|txt)$/i.test(lang) ||
      /error|exception|traceback|stack|fatal|warn|429|quota/i.test(blockCode)
    ) {
      codeBlocks.push({ lang: lang || 'text', code: blockCode });
    }
  }

  let body = '## 🤖 Automated Fix — Turing-agent (powered by TinyFish)\n\n';
  body += `> This PR was **automatically generated, coded, and verified** by [Turing-agent](https://github.com/Turing-agent) `;
  body += `to resolve Discussion [#${cfg.discussionNumber}](${cfg.discussionUrl}).\n\n`;
  body += `**Closes** #${issueNum}  \n`;
  body += `**Discussion**: [#${cfg.discussionNumber} — ${cfg.discussionTitle}](${cfg.discussionUrl})  \n`;
  body += `**Branch**: \`${resolveResult.branch_name || `issue-${issueNum}`}\`  \n\n`;

  if (resolveResult.tinyfish_summary || (resolveResult.tinyfish_screenshots && resolveResult.tinyfish_screenshots.length > 0)) {
    body += '---\n\n## 🐟 TinyFish Web Agent Live Verification\n\n';
    if (resolveResult.live_url) body += `**Target Website**: ${resolveResult.live_url}\n\n`;
    if (resolveResult.tinyfish_summary) body += `> ${resolveResult.tinyfish_summary}\n\n`;
    (resolveResult.tinyfish_screenshots || []).forEach((img, i) => {
      body += `**Screenshot ${i + 1}**: [View Live Screenshot](${img})\n\n![TinyFish Verification Step ${i + 1}](${img})\n\n`;
    });
  }

  const filesChanged = resolveResult.files_changed || (resolveResult.changed_paths || []).length;
  if (filesChanged > 0) {
    body += '---\n\n## 🧠 AI-Generated Fix\n\n';
    if (resolveResult.summary) body += `> ${resolveResult.summary}\n\n`;
    body += `**Files changed (${filesChanged}):**\n\n`;
    (resolveResult.changed_paths || []).forEach((p) => {
      body += `- \`${p}\`\n`;
    });
    body += '\n';
  }

  body += '---\n\n## 📋 Problem Description\n\n';
  body += (discBody.length > 2000 ? `${discBody.slice(0, 2000)}\n\n_...full details in the linked discussion_` : discBody) + '\n\n';

  if (mediaUrls.length > 0) {
    body += '---\n\n## 🎨 Visual Evidence\n\n';
    mediaUrls.forEach((url, i) => {
      if (/\.(mp4|mov|webm)(\?|$)/i.test(url)) {
        body += `**🎬 Recording ${i + 1}:** [View video](${url})\n\n`;
      } else {
        body += `**📸 Screenshot ${i + 1}:**\n\n![Visual evidence from discussion #${cfg.discussionNumber}](${url})\n\n`;
      }
    });
  }

  if (codeBlocks.length > 0) {
    body += '---\n\n## 📄 Relevant Logs & Errors\n\n';
    codeBlocks.slice(0, 4).forEach((block, i) => {
      const snippet = block.code.length > 1000 ? `${block.code.slice(0, 1000)}\n# ...(truncated)` : block.code;
      body += `<details>\n<summary>Log block ${i + 1}</summary>\n\n\`\`\`${block.lang}\n${snippet}\n\`\`\`\n\n</details>\n\n`;
    });
  }

  body += '---\n\n## 🔗 References\n\n';
  body += `- 📌 **Discussion**: [#${cfg.discussionNumber} — ${cfg.discussionTitle}](${cfg.discussionUrl})\n`;
  body += `- 🔗 **Issue**: #${issueNum} — ${issue.html_url}\n`;
  body += `- 👤 **Discussion Author / Co-author**: @${author}\n`;
  body += `- 🏠 **Repository**: [${cfg.repoFullName}](${cfg.repoHtmlUrl})\n\n`;
  body += '---\n\n';
  body += '_This PR contains AI-generated code changes by [Turing-agent](https://github.com/Turing-agent) powered by [TinyFish](https://tinyfish.ai). Please review carefully before merging._\n\n';
  body += `Co-authored-by: ${author} <${author}@users.noreply.github.com>`;

  return body;
}

async function handleNewBugReport(cfg) {
  console.log(`[Branch 1] New bug report in discussion #${cfg.discussionNumber}`);
  await addEyesReaction(cfg.discussionNodeId);

  const triage = await callBackend('/triage-discussion', {
    timeoutMs: 300000,
    body: {
      discussion_title: cfg.discussionTitle,
      discussion_body: cfg.discussionBody,
      discussion_number: cfg.discussionNumber,
      discussion_url: cfg.discussionUrl,
      author: cfg.discussionAuthor,
      repository: cfg.repoFullName,
    },
  });

  let validationCommentId = null;
  if (triage.validation_comment) {
    const posted = await addDiscussionComment(
      cfg.discussionNodeId,
      `<!-- turing-bot -->\n\n${triage.validation_comment}`
    );
    validationCommentId = posted.commentId;
    console.log(`Posted validation comment: ${posted.url || posted.commentId || 'ok'}`);
  }

  if (triage.tinyfish_correlation_comment) {
    const reply = await addDiscussionComment(
      cfg.discussionNodeId,
      triage.tinyfish_correlation_comment,
      validationCommentId
    );
    console.log(`Posted correlation reply: ${reply.url || reply.commentId || 'ok'}`);
  }
}

async function handleTuringChat(cfg) {
  console.log(`[Branch 2] Turing chat from @${cfg.commentAuthor} in discussion #${cfg.discussionNumber}`);
  await addEyesReaction(cfg.commentNodeId);

  const res = await callBackend('/chat-turing', {
    timeoutMs: 120000,
    body: {
      discussion_title: cfg.discussionTitle,
      discussion_body: cfg.discussionBody,
      discussion_number: cfg.discussionNumber,
      discussion_url: cfg.discussionUrl,
      discussion_id: cfg.discussionNodeId,
      comment_id: cfg.commentNodeId,
      comment_body: cfg.commentBody,
      comment_author: cfg.commentAuthor,
      repository: cfg.repoFullName,
    },
  });

  const text = String(res.reply || res.output || '').trim();
  if (text) {
    const replyTo = cfg.commentParentId ? null : (cfg.commentNodeId || null);
    const posted = await addDiscussionComment(cfg.discussionNodeId, `<!-- turing-bot -->\n\n${text}`, replyTo);
    console.log(`Posted AI reply: ${posted.url || posted.commentId || 'ok'}`);
  }
}

async function handleMaintainerApproval(cfg) {
  console.log(`[Branch 3] Maintainer approval by @${cfg.commentAuthor} in discussion #${cfg.discussionNumber}`);
  await addEyesReaction(cfg.commentNodeId);

  const check = await callBackend('/check-discussion-issue', {
    timeoutMs: 60000,
    body: {
      repository: cfg.repoFullName,
      discussion_node_id: cfg.discussionNodeId,
    },
  });

  let issue;
  let filesToModify = [];
  let progressCommentId = null;

  if (check.exists) {
    issue = {
      number: check.issue_number,
      html_url: check.issue_url,
      title: check.issue_title || `Issue #${check.issue_number}`,
      body: check.issue_body || '',
    };
    const posted = await addDiscussionComment(
      cfg.discussionNodeId,
      [
        '<!-- turing-bot-progress -->',
        '',
        '### ⚡ Turing-agent Fix in Progress...',
        `- [x] Issue [#${issue.number}](${issue.html_url}) was already raised from this discussion.`,
        `- [x] Maintainer approval verified (@${cfg.commentAuthor})`,
        '- [⏳] Initializing codebase analysis & ephemeral environment...',
        '- [ ] Synthesizing solution & patch with Groq AI',
        '- [ ] Committing file changes to branch',
        '- [ ] Opening Pull Request',
      ].join('\n')
    );
    progressCommentId = posted.commentId;
  } else {
    const consolidated = await callBackend('/consolidate-discussion', {
      timeoutMs: 120000,
      body: {
        repo_full_name: cfg.repoFullName,
        discussion_number: cfg.discussionNumber,
        discussion_title: cfg.discussionTitle,
        discussion_body: cfg.discussionBody,
        maintainer_login: cfg.commentAuthor,
      },
    });
    filesToModify = consolidated.files_to_modify || [];

    issue = await githubRest(`https://api.github.com/repos/${cfg.repoOwner}/${cfg.repoName}/issues`, {
      method: 'POST',
      body: {
        title: consolidated.title,
        body: consolidated.body,
        labels: ['ready-for-work'],
      },
    });
    console.log(`Created issue #${issue.number}: ${issue.html_url}`);

    const posted = await addDiscussionComment(
      cfg.discussionNodeId,
      [
        '<!-- turing-bot-progress -->',
        '### ⚡ Turing-agent Fix in Progress...',
        `- [x] Maintainer approval verified (@${cfg.commentAuthor})`,
        `- [x] Created & linked Issue [#${issue.number}](${issue.html_url})`,
        '- [⏳] Initializing codebase analysis & ephemeral environment...',
        '- [ ] Synthesizing solution & patch with Groq AI',
        `- [ ] Committing file changes to branch \`issue-${issue.number}\``,
        '- [ ] Opening Pull Request',
      ].join('\n')
    );
    progressCommentId = posted.commentId;
  }

  const refData = await githubRest(`https://api.github.com/repos/${cfg.repoFullName}/git/ref/heads/${cfg.defaultBranch}`);
  const baseCommit = await githubRest(`https://api.github.com/repos/${cfg.repoFullName}/git/commits/${refData.object.sha}`);

  const resolveResult = await callBackend('/resolve-issue', {
    timeoutMs: 300000,
    body: {
      issue_title: issue.title,
      issue_body: issue.body || '',
      issue_number: issue.number,
      repo_full_name: cfg.repoFullName,
      base_tree_sha: baseCommit.tree.sha,
      base_commit_sha: baseCommit.sha,
      discussion_url: cfg.discussionUrl,
      author: cfg.discussionAuthor,
      issue_url: issue.html_url,
      progress_comment_id: progressCommentId,
      files_to_modify: filesToModify,
    },
  });

  const pr = await githubRest(`https://api.github.com/repos/${cfg.repoFullName}/pulls`, {
    method: 'POST',
    body: {
      title: `Fix #${issue.number}: ${issue.title}`,
      head: resolveResult.branch_name || `issue-${issue.number}`,
      base: cfg.defaultBranch,
      body: buildPullRequestBody(cfg, issue, resolveResult),
    },
  });
  console.log(`Opened PR #${pr.number}: ${pr.html_url}`);

  if (progressCommentId) {
    let progressBody = '<!-- turing-bot-progress -->\n### ✅ Turing-agent Fix Completed!\n';
    progressBody += `- [x] Maintainer approval verified (@${cfg.commentAuthor})\n`;
    progressBody += `- [x] Created & linked Issue [#${issue.number}](${issue.html_url})\n`;
    progressBody += `- [x] Codebase files inspected (${resolveResult.files_analyzed || 0} files analyzed)\n`;
    progressBody += `- [x] Solution synthesized by Groq AI (${resolveResult.files_changed || 0} file(s) modified)\n`;
    progressBody += `- [x] Changes committed & pushed to branch \`${resolveResult.branch_name}\` (\`${resolveResult.commit_sha ? resolveResult.commit_sha.slice(0, 7) : ''}\`)\n`;
    progressBody += `- [x] **Pull Request Opened**: [#${pr.number}](${pr.html_url}) 🎉\n\n`;
    if (resolveResult.changed_paths && resolveResult.changed_paths.length > 0) {
      progressBody += '**Modified Files:**\n';
      resolveResult.changed_paths.forEach((p) => {
        progressBody += `- \`${p}\`\n`;
      });
      progressBody += '\n';
    }
    if (resolveResult.summary) progressBody += `> **Summary**: ${resolveResult.summary}\n\n`;
    progressBody += `_Co-authored with @${cfg.discussionAuthor}._`;
    await updateDiscussionComment(progressCommentId, progressBody);
  }
}

async function handleRwCommand(cfg) {
  console.log(`[Branch 4] RW command by @${cfg.commentAuthor} in discussion #${cfg.discussionNumber}`);
  await addEyesReaction(cfg.commentNodeId);

  const check = await callBackend('/check-discussion-issue', {
    timeoutMs: 60000,
    body: {
      repository: cfg.repoFullName,
      discussion_node_id: cfg.discussionNodeId,
    },
  });

  if (check.exists) {
    await addDiscussionComment(
      cfg.discussionNodeId,
      `<!-- turing-bot -->\n\n⚠️ **Issue already raised.** Issue [#${check.issue_number}](${check.issue_url}) was previously created from this discussion. To trigger an automated PR, comment \`approved\`.`
    );
    return;
  }

  const res = await callBackend('/raise-issue-only', {
    timeoutMs: 120000,
    body: {
      repository: cfg.repoFullName,
      discussion_number: cfg.discussionNumber,
      discussion_title: cfg.discussionTitle,
      discussion_body: cfg.discussionBody,
      discussion_node_id: cfg.discussionNodeId,
      discussion_url: cfg.discussionUrl,
      requester: cfg.commentAuthor,
    },
  });
  console.log('raise-issue-only result:', JSON.stringify(res).slice(0, 300));
}

async function run() {
  if (!BACKEND_URL) {
    console.log('TURING_BACKEND_URL is not set — Turing-agent orchestrator skipped.');
    return;
  }

  if (EVENT_NAME === 'workflow_dispatch') {
    console.log(`Running manual dispatch (${DISPATCH_EVENT_TYPE}) against ${BACKEND_URL}...`);
    const health = await callBackend('/', { method: 'GET', timeoutMs: 30000 });
    console.log('Backend health:', JSON.stringify(health).slice(0, 300));
    return;
  }

  if (!GITHUB_TOKEN) {
    throw new Error('Missing GITHUB_TOKEN (or TURING_GITHUB_TOKEN) for GitHub API calls.');
  }
  if (!EVENT_PATH || !fs.existsSync(EVENT_PATH)) {
    throw new Error(`GITHUB_EVENT_PATH not found: ${EVENT_PATH}`);
  }

  const payload = JSON.parse(fs.readFileSync(EVENT_PATH, 'utf8'));
  const route = classifyEvent(EVENT_NAME, payload);
  console.log(
    `Classified ${EVENT_NAME}: newBug=${route.isNewBugReport}, chat=${route.isTuringChat}, approved=${route.isMaintainerApproved}, rw=${route.isRwCommand}`
  );

  if (route.isNewBugReport) await handleNewBugReport(route.cfg);
  if (route.isTuringChat) await handleTuringChat(route.cfg);
  if (route.isMaintainerApproved) await handleMaintainerApproval(route.cfg);
  if (route.isRwCommand) await handleRwCommand(route.cfg);

  if (!route.isNewBugReport && !route.isTuringChat && !route.isMaintainerApproved && !route.isRwCommand) {
    console.log('No Turing-agent branch matched this event.');
  }
}

if (require.main === module) {
  run().catch((err) => {
    console.error('Turing orchestrator failed:', err);
    process.exit(1);
  });
}

module.exports = { classifyEvent, buildPullRequestBody, run };
