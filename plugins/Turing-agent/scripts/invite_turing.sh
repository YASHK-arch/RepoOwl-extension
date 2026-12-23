#!/usr/bin/env bash
# ==============================================================================
# Turing-Agent Instant Collaborator Invite & Auto-Accept Script
# ==============================================================================
# Usage:
#   1. Add to your ~/.bashrc or ~/.zshrc:
#        source /path/to/scripts/invite_turing.sh
#      OR copy the function into your shell profile.
#   2. In any repository folder, run:
#        invite_turing
# ==============================================================================

# Configure your Activepieces Accept-Invite sync Webhook URL via environment variable:
#   http://localhost:8080/api/v1/webhooks/<flowId>/sync
TURING_INVITE_WEBHOOK="${ACTIVEPIECES_ACCEPT_INVITE_WEBHOOK_URL:-${TURING_INVITE_WEBHOOK:-}}"

invite_turing() {
  local webhook_url="${1:-$TURING_INVITE_WEBHOOK}"

  # 1. Verify GitHub CLI (gh) availability
  if ! command -v gh &> /dev/null; then
    echo "❌ Error: GitHub CLI ('gh') is not installed or not in PATH."
    echo "   Install it from: https://cli.github.com/"
    return 1
  fi

  # 2. Get current repository from local git context
  local repo
  repo=$(gh repo view --json nameWithOwner -q .nameWithOwner 2>/dev/null)
  if [ -z "$repo" ]; then
    echo "❌ Error: Not inside a valid GitHub repository or unable to fetch repository details."
    return 1
  fi

  echo "🐟 [Turing-Agent] Inviting 'Turing-agent' to $repo..."

  # 3. Check if already collaborator or send invite
  if gh api "/repos/$repo/collaborators/Turing-agent" &>/dev/null; then
    echo "✓ [Turing-Agent] Turing-agent is already a collaborator on $repo."
  else
    # First try admin (for Organization repos), then fallback to push/write (for personal user repos)
    if ! gh api --method PUT \
      -H "Accept: application/vnd.github+json" \
      -H "X-GitHub-Api-Version: 2022-11-28" \
      "/repos/$repo/collaborators/Turing-agent" \
      -f permission=admin > /dev/null 2>&1; then
      if ! gh api --method PUT \
        -H "Accept: application/vnd.github+json" \
        -H "X-GitHub-Api-Version: 2022-11-28" \
        "/repos/$repo/collaborators/Turing-agent" \
        -f permission=push > /dev/null; then
        echo "❌ Error: Failed to send collaborator invite to Turing-agent for $repo."
        return 1
      fi
    fi
    echo "⚡ [Turing-Agent] Collaborator invitation dispatched. Triggering instant auto-accept..."
  fi

  # 4. Ping your Activepieces /sync webhook to force instant acceptance
  if [ -n "$webhook_url" ]; then
    curl -sfS -X POST -m 30 "$webhook_url" > /dev/null
    echo "✅ [Turing-Agent] Auto-accept webhook triggered for $repo."
  else
    echo "⚠️ Note: ACTIVEPIECES_ACCEPT_INVITE_WEBHOOK_URL (or TURING_INVITE_WEBHOOK) is not set."
    echo "   Run python3 plugins/Turing-agent/scripts/sync_activepieces_flows.py and export the printed /sync webhook URL."
  fi
}

# If executed directly as a script (instead of sourced)
if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
  invite_turing "$@"
fi
