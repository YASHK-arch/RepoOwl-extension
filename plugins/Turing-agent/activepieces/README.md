# Activepieces Workflow Manager (Turing-agent)

> **Recommended \$0/month, Zero-Laptop Setup:** You do **not** need to host Activepieces at all for GitHub Discussions or Jira webhooks.
> - **GitHub Events (all 4 branches):** runs 24/7 directly inside GitHub Actions via [`.github/workflows/turing-plugin.yml`](../../../.github/workflows/turing-plugin.yml) + [`.github/scripts/turing-orchestrator.js`](../../../.github/scripts/turing-orchestrator.js) (free & unlimited on public repos).
> - **Keep-Alive Ping:** runs 24/7 via [`.github/workflows/turing-keep-alive.yml`](../../../.github/workflows/turing-keep-alive.yml).
> - **Jira Webhooks:** point Jira directly to `https://<your-render-url>/jira/webhook` (implemented natively in `plugins/Turing-agent/main.py`).
> - Set repository variable `TURING_BACKEND_URL` (e.g. your Render Free URL) and optional secret `TURING_GITHUB_TOKEN` (if you want replies/PRs authored by `@Turing-agent`).
>
> Use the **Activepieces Docker stack below** only if you want a visual self-hosted flow builder (for example, on an Oracle Cloud Always Free VM or \$5/mo VPS) or want to wire extra third-party apps later.

Self-hosted **Activepieces Community Edition (`v0.95.0`)** replaces **n8n Cloud** as the workflow manager for `plugins/Turing-agent`, giving you **unlimited workflow executions** with no free-tier execution cap.

## Why Docker Compose instead of cloning the full `activepieces` monorepo?

The upstream [`activepieces/activepieces`](https://github.com/activepieces/activepieces) repository is a large monorepo (hundreds of MB across frontend, backend, engine, and hundreds of pieces). Vendoring it directly into `RepoOwl-extension` would bloat Git history and complicate upgrades.

Running the official Community Edition container image (`ghcr.io/activepieces/activepieces:0.95.0`) with Postgres (`pgvector/pgvector:0.8.0-pg14`) and Redis (`redis:7.0.7`) inside this directory keeps the entire workflow setup self-contained inside the repo while remaining easy to run, upgrade, and deploy anywhere (local machine, VPS, Railway, Fly.io, etc.).

## Directory Layout

- `docker-compose.yml` — Self-hosted Activepieces stack (`app`, `worker`, `postgres`, `redis`) with `replicas: 1` for lightweight local/dev usage.
- `.env.example` — Environment template (secrets are blank; never commit `.env`).
- `setup.ps1` / `setup.sh` — Generates random secrets into `.env` and launches the stack.
- `flows/` — Activepieces `schemaVersion: "29"` flow templates ported 1:1 from the legacy n8n workflows:
  - `turing-github-events.json` — 4-branch `EXECUTE_ALL_MATCH` router:
    1. **New Bug Report** (`discussion.created`): `EYES` reaction → `POST /triage-discussion` → validation comment → threaded RepoOwl context correlation reply.
    2. **Turing Chat** (`discussion_comment.created` mentioning `Turing`, non-bot, no `approved`): `EYES` reaction → `POST /chat-turing` → threaded reply.
    3. **Maintainer Approval** (`discussion_comment.created` matching `/approved/i` by `OWNER`/`MEMBER`/`COLLABORATOR`): `EYES` reaction → `POST /check-discussion-issue` → reuse existing issue OR `POST /consolidate-discussion` + create GitHub issue (`ready-for-work`) → `POST /resolve-issue` → open PR → update progress comment.
    4. **RW Command** (`discussion_comment.created` matching `\bRW\b` by `OWNER`/`MEMBER`/`COLLABORATOR`): `EYES` reaction → `POST /check-discussion-issue` → already-raised notice OR `POST /raise-issue-only`.
  - `turing-jira-events.json` — Webhook forwarding Jira payloads to `POST /jira/webhook`.
  - `turing-keep-alive.json` — 10-minute schedule pinging `GET {TURING_BACKEND_URL}/`.
  - `turing-accept-invite.json` — Sync webhook accepting pending GitHub collaborator invitations and returning JSON (`return_response`).

## Quick Start

### 1. Start Activepieces

**Windows PowerShell:**
```powershell
cd plugins\Turing-agent\activepieces
.\setup.ps1
```

**Linux / macOS:**
```bash
cd plugins/Turing-agent/activepieces
chmod +x setup.sh
./setup.sh
```

Open `http://localhost:8080` and create your admin account.

### 2. Configure `.env` (gitignored)

Edit `plugins/Turing-agent/activepieces/.env` and set:
- `TURING_BACKEND_URL` — your Turing FastAPI backend URL (default `https://turing-agent-backend.onrender.com`).
- `GITHUB_TOKEN` — PAT for the `Turing-agent` GitHub account (injected into flows during sync; **never** committed to Git).
- `ACTIVEPIECES_EMAIL` & `ACTIVEPIECES_PASSWORD` — the admin login you just created (or `ACTIVEPIECES_API_KEY` if configured).

### 3. Import & Publish All 4 Flows

```bash
python plugins/Turing-agent/scripts/sync_activepieces_flows.py
```

The script creates or updates all 4 flows via Activepieces' `IMPORT_FLOW` API, publishes them (`LOCK_AND_PUBLISH`), and prints each live webhook URL:
- **GitHub Events**: `<ACTIVEPIECES_URL>/api/v1/webhooks/<flowId>` (configure in GitHub repository webhooks for `discussion` + `discussion_comment`, or as `ACTIVEPIECES_GITHUB_WEBHOOK_URL` in RepoOwl workflows)
- **Jira Events**: `<ACTIVEPIECES_URL>/api/v1/webhooks/<flowId>`
- **Accept Invite (sync)**: `<ACTIVEPIECES_URL>/api/v1/webhooks/<flowId>/sync` (set as `TURING_INVITE_WEBHOOK`)

> Note: You can also import the JSON files manually from the Activepieces UI (**Flows → Import Flow**). Remember to fill `githubToken` in the `Code` / config step (and replace `YOUR_GITHUB_TOKEN`) before publishing.

## Exposing Webhooks Publicly

GitHub and Jira cannot reach `http://localhost:8080` directly. Expose port `8080` using one of:
- **Cloudflare Tunnel**: `cloudflared tunnel --url http://localhost:8080` (update `AP_FRONTEND_URL` in `.env` and restart)
- **ngrok**: `ngrok http 8080`
- **Dedicated VPS / Coolify / Railway / Dokploy**: run this exact `docker-compose.yml` behind HTTPS and set `AP_FRONTEND_URL=https://flows.your-domain.com`.

## Switching Backend URL

```bash
python plugins/Turing-agent/scripts/switch_backend_url.py https://your-backend.example.com
```
Updates all flow templates in `plugins/Turing-agent/activepieces/flows/` and syncs to Activepieces if credentials are set in `.env`.

## Legacy n8n Files

The original `turing-agent-workflow.json` and `accept-turing-invite-workflow.json` remain archived under `plugins/Turing-agent/` as reference until you verify Activepieces live end-to-end.
