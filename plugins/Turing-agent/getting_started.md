# 🚀 Getting Started with Turing-Agent & TinyFish

**Turing-Agent** (powered by **TinyFish**) is an autonomous open-source QA engineer, live bug investigator, and code repair maintainer for GitHub repositories.

This guide walks you through:
1. Setting up the local backend & orchestration pipeline.
2. Initializing Turing on any new or existing open-source repository in seconds.
3. Interacting with Turing for autonomous triage, live screencast reproduction, and automated PR fixes.

---

## 📋 Prerequisites

Before getting started, ensure you have installed and authenticated:
- **Python 3.10+**
- **Git** & **GitHub CLI (`gh`)**: Authenticated via `gh auth login`
- **ngrok**: For exposing your local backend server to cloud webhooks
- **API Keys**:
  - [Groq API Key](https://console.groq.com/) (for high-speed LLM reasoning and intent parsing)
  - [TinyFish API Key](https://agent.tinyfish.ai/) (for live browser automation & web scraping)
  - GitHub Personal Access Token (PAT) for the `Turing-agent` account

---

## ⚙️ 1. Local Backend Setup

### 1.1. Clone & Install Dependencies
```bash
git clone https://github.com/Turing-agent/Turing-agent.git
cd Turing-agent

# Create and activate a virtual environment
python -m venv venv
# Windows:
.\venv\Scripts\activate
# Linux/macOS:
source venv/bin/activate

# Install required packages
pip install -r requirements.txt
```

### 1.2. Configure Environment Variables
Create a `.env` file in the project root:
```env
# Groq LLM Configuration
GROQ_API_KEY=gsk_your_groq_api_key_here
GROQ_MODEL=openai/gpt-oss-120b

# TinyFish Agent Configuration
TINYFISH_API_KEY=sk-tinyfish_your_key_here
TINYFISH_MOCK=false

# GitHub Integration
GITHUB_TOKEN=ghp_your_github_token_here

# Server
PORT=8000
```

### 1.3. Local Development (FastAPI Server & ngrok)
For rapid local testing and development with hot reloading:
```bash
uvicorn main:app --reload --port 8000
```

In a separate terminal, start your ngrok tunnel:
```bash
ngrok http --domain=pretended-extinct-antirust.ngrok-free.dev 8000
```

---

### 1.4. 🌐 24/7 Cloud Production Deployment (Zero Local Dependency)

To make Turing-Agent run 100% autonomously in the cloud without requiring your computer to stay on:

#### Deploy to Render (Recommended - Free / 1-Click):
1. Push this repository to GitHub.
2. Go to [Render Dashboard](https://dashboard.render.com/) -> **New** -> **Web Service**.
3. Select your repository `Turing-agent` (or use Blueprint with `render.yaml`).
4. Set Environment to **Docker** (it automatically uses the included `Dockerfile`).
5. Configure Environment Variables:
   - `GROQ_API_KEY`: Your Groq API key
   - `TINYFISH_API_KEY`: Your TinyFish API key
   - `GITHUB_TOKEN`: Your GitHub token
   - `TINYFISH_MOCK`: `false`
6. Copy your production URL (e.g., `https://turing-backend.onrender.com`).
7. Run self-hosted **Activepieces** (`activepieces/setup.ps1` or `activepieces/setup.sh`), set `TURING_BACKEND_URL` in `activepieces/.env`, and run `python scripts/sync_activepieces_flows.py` (or `python scripts/switch_backend_url.py https://your-render-url --sync`).

Now Turing functions 24/7 in the cloud across all repositories without any local machine running!

---

## ⚡ 2. Universal 1-Command Installation on Any Repository

Any open-source maintainer can install and fully initialize **Turing-Agent** on their repository using a single terminal command—**without needing to clone this codebase or download local scripts**.

The installer automatically:
1. Verifies your authenticated GitHub CLI (`gh`).
2. Detects your repository from your local git context (or accepts `owner/repo`).
3. Enables GitHub Discussions on the repository (if not already enabled).
4. Dispatches the collaborator invitation to `Turing-agent` as Admin.
5. Pings the cloud webhook to instantly accept the invitation.
6. Registers the repository webhook to stream discussion events to Turing.

---

### Option 1: Universal 1-Liner (`curl` / `irm` — No Node.js required)

Run this directly in your terminal inside your repository directory:

#### 🪟 Windows PowerShell:
```powershell
irm https://raw.githubusercontent.com/Turing-agent/Turing-agent/main/scripts/install.ps1 | iex
```

#### 🐧 Linux / 🍎 macOS (Bash / Zsh):
```bash
curl -fsSL https://raw.githubusercontent.com/Turing-agent/Turing-agent/main/scripts/install.sh | bash
```

> 💡 **Targeting a remote repo from anywhere?** You can pass the repository parameter:
> - **PowerShell**: `& ([scriptblock]::Create((irm https://raw.githubusercontent.com/Turing-agent/Turing-agent/main/scripts/install.ps1))) -Repo "owner/repo"`
> - **Bash**: `curl -fsSL https://raw.githubusercontent.com/Turing-agent/Turing-agent/main/scripts/install.sh | bash -s -- owner/repo`

---

### Option 2: Zero-Install NPX Command (Cross-Platform)

If you have Node.js / npm installed, run the universal interactive CLI:

```bash
# Inside your repository folder (auto-detects repo):
npx github:Turing-agent/Turing-agent

# Or specifying the target repository explicitly:
npx github:Turing-agent/Turing-agent owner/repo
```

---

### Option 3: Manual 3-Step Setup via GitHub CLI (`gh`)

If you prefer to run each step manually:

#### Step 1: Enable GitHub Discussions
```bash
gh repo edit OWNER/REPO --enable-discussions
```

#### Step 2: Invite `Turing-agent` & Trigger Auto-Accept
```bash
# 1. Dispatch collaborator invitation with Admin permissions
gh api --method PUT \
  -H "Accept: application/vnd.github+json" \
  "/repos/OWNER/REPO/collaborators/Turing-agent" \
  -f permission=admin

# 2. Trigger instant acceptance webhook (use the /sync URL printed by sync_activepieces_flows.py)
# Windows PowerShell:
Invoke-RestMethod -Uri "$env:ACTIVEPIECES_ACCEPT_INVITE_WEBHOOK_URL" -Method Post

# Bash / Linux / macOS:
curl -s -X POST "$ACTIVEPIECES_ACCEPT_INVITE_WEBHOOK_URL"
```

#### Step 3: Register the GitHub Webhook
```bash
gh api --method POST \
  -H "Accept: application/vnd.github+json" \
  "/repos/OWNER/REPO/hooks" \
  -f name="web" \
  -F "active=true" \
  -F "events[]=discussion" \
  -F "events[]=discussion_comment" \
  -F "config[url]=$ACTIVEPIECES_GITHUB_WEBHOOK_URL" \
  -F "config[content_type]=json"
```

---

Turing is now fully initialized on the target repository! 🎉

---

## 🔄 3. How Turing Operates (Autonomous Workflow)

### 3.1. Instant Bug Report Intake & Triage
- **Trigger**: Contributor opens a new bug report in GitHub Discussions.
- **Immediate Acknowledgment**: Turing reacts with `👀` (`EYES`) within 1 second.
- **Maintainer Validation**: Turing automatically posts a core maintainer review confirming the issue and initial root cause hypothesis.
- **TinyFish Cross-Issue Correlation**: Uses the **TinyFish Web Fetch API** to scrape open/closed issues and PRs across the repository, posting a threaded correlation report under the validation comment.
- **Single-Validation Guarantee**: This review runs **only once** on discussion creation; subsequent comments will never re-trigger canned templates.

### 3.2. Intent-Driven Live Q&A (`@Turing-agent` mentions)
Contributors can interact live with Turing by commenting in the discussion. The **LLM Intent Classifier** (`turing_qa.py`) parses the inquiry and executes serialized tasks:

| User Inquiry / Action | Intent Detected | What Turing & TinyFish Do |
| :--- | :---: | :--- |
| *"Can you reproduce this bug on the live site?"* | `REPRODUCE_BUG` | Dispatches **TinyFish Web Agent** to navigate the live deployment, interact with the element, capture step screenshots and screencast recordings, and apply the `reproducible` tag. |
| *"Is there any related issue or duplicate?"* | `FIND_RELATED_ISSUES` | Webscrapes repository issues, PRs, and discussions via **TinyFish Web Fetch**, identifies component collisions and active PRs, returning a status table with direct links. |
| *"Instead of modifying NavBar.jsx, why don't we use X?"* | `ANALYZE_PROPOSAL` | Evaluates the contributor's idea against codebase AST, analyzing architectural trade-offs, potential drawbacks, routing/security risks, and concrete code recommendations. |
| *"Which files did you inspect to find this bug?"* | `GENERAL_QA` | Answers conversationally with exact codebase context without boilerplate greetings. |

### 3.3. Maintainer Approval & Autonomous PR Fix
- **Trigger**: Repository maintainer comments `approved` on the discussion thread.
- **Workflow Execution**:
  1. Opens an official GitHub issue labeled `ready-for-work`.
  2. Posts a real-time progress checklist comment in the discussion (`[⏳] Analyzing codebase...`).
  3. Inspects codebase files in parallel (`ThreadPoolExecutor`) and scores relevance.
  4. Synthesizes surgical code modifications using Groq LLM (`openai/gpt-oss-120b`).
  5. Commits changes directly via the GitHub Git Data API to branch `issue-<number>` with co-author credit.
  6. Opens a Pull Request with AI fix summaries, live visual evidence, and closes the issue.
  7. Updates the discussion progress comment to `✅ Turing-agent Fix Completed!` linking the new PR.

---

## 🛠️ 4. Zero-Cost Cloud Orchestration (Recommended — GitHub Actions + Render Free)

To keep Turing-Agent running **24/7 with your laptop off at \$0/month**:
1. Deploy the FastAPI backend to **Render Free** using [`render.yaml`](render.yaml) (or keep your existing Render service).
2. In your GitHub repository **Settings → Secrets and variables → Actions**, add:
   - **Variable** `TURING_BACKEND_URL` = `https://your-service.onrender.com`
   - **Secret** `TURING_GITHUB_TOKEN` *(optional)* = PAT for `@Turing-agent` so comments/PRs post under the bot account (otherwise built-in `GITHUB_TOKEN` is used).
   - **Secret** `TURING_WEBHOOK_SECRET` *(optional)* = shared secret header `X-Turing-Secret`.
3. [`.github/workflows/turing-plugin.yml`](../../.github/workflows/turing-plugin.yml) runs all 4 branches natively via [`.github/scripts/turing-orchestrator.js`](../../.github/scripts/turing-orchestrator.js) (new discussion triage + correlation reply, `@Turing` chat, `approved` issue/PR resolution, and `RW` issue creation), with automatic cold-start retries.
4. [`.github/workflows/turing-keep-alive.yml`](../../.github/workflows/turing-keep-alive.yml) pings the backend on a 10-minute cron to reduce Render Free sleep.
5. For **Jira**, point Jira webhooks directly to `https://your-service.onrender.com/jira/webhook` (no middleware server needed).

### Optional: Self-Hosted Activepieces (Visual Flow Builder)

If you prefer a visual workflow editor (e.g. on an Oracle Always Free VM or \$5/mo VPS), self-hosted **Activepieces Community Edition (`v0.95.0`)** is configured inside [`activepieces/`](activepieces/README.md):
- [`activepieces/flows/turing-github-events.json`](activepieces/flows/turing-github-events.json): 4-branch `EXECUTE_ALL_MATCH` router handling discussion creation, `@Turing` chat, maintainer `approved` PR resolution, and `RW` issue creation.
- [`activepieces/flows/turing-jira-events.json`](activepieces/flows/turing-jira-events.json): Jira webhook bridge forwarding to `/jira/webhook`.
- [`activepieces/flows/turing-keep-alive.json`](activepieces/flows/turing-keep-alive.json): 10-minute keep-alive schedule pinging the backend.
- [`activepieces/flows/turing-accept-invite.json`](activepieces/flows/turing-accept-invite.json): Synchronous `/sync` webhook accepting pending GitHub collaborator invitations.

To start Activepieces and publish all 4 flows:
1. Run `.\setup.ps1` (Windows) or `./setup.sh` (Linux/macOS) in `plugins/Turing-agent/activepieces/`.
2. Open `http://localhost:8080`, create your admin account, and add `ACTIVEPIECES_EMAIL`, `ACTIVEPIECES_PASSWORD`, and `GITHUB_TOKEN` to `activepieces/.env`.
3. Run `python scripts/sync_activepieces_flows.py` to import, publish, and print all live webhook URLs.

*(Legacy n8n exports `turing-agent-workflow.json` and `accept-turing-invite-workflow.json` remain in the folder temporarily as reference.)*

---

## 📚 5. Additional Documentation
- [`project_context.md`](project_context.md): Deep-dive into technical architecture, Mermaid diagrams, API schemas, and data structures.
- [`main.py`](main.py): Primary FastAPI server implementation.
- [`turing_qa.py`](turing_qa.py): Intent parsing and serialized investigation handlers.
- [`tinyfish_correlator.py`](tinyfish_correlator.py): Web scraping and cross-issue correlation engine.
