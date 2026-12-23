<#
.SYNOPSIS
    Turing-Agent Instant Collaborator Invite & Auto-Accept for PowerShell

.DESCRIPTION
    Invites 'Turing-agent' as Admin to the current GitHub repository using the GitHub CLI (gh),
    then immediately invokes the Activepieces sync webhook to automatically accept the invitation.

.EXAMPLE
    # In PowerShell:
    $env:ACTIVEPIECES_ACCEPT_INVITE_WEBHOOK_URL = "http://localhost:8080/api/v1/webhooks/<flowId>/sync"
    . .\scripts\invite_turing.ps1
    Invite-Turing
#>

function Invite-Turing {
    param (
        [string]$WebhookUrl = $(if ($env:ACTIVEPIECES_ACCEPT_INVITE_WEBHOOK_URL) { $env:ACTIVEPIECES_ACCEPT_INVITE_WEBHOOK_URL } else { $env:TURING_INVITE_WEBHOOK })
    )

    # 1. Check gh CLI
    if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
        Write-Error "GitHub CLI ('gh') is not installed or not found in PATH. Install from https://cli.github.com/"
        return
    }

    # 2. Get repository nameWithOwner
    $repo = gh repo view --json nameWithOwner -q .nameWithOwner 2>$null
    if (-not $repo) {
        Write-Error "Not inside a valid GitHub repository or unable to fetch repository details."
        return
    }

    Write-Host "🐟 [Turing-Agent] Inviting 'Turing-agent' to $repo..." -ForegroundColor Cyan

    # 3. Check if already collaborator or send invitation
    $isCollab = gh api "/repos/$repo/collaborators/Turing-agent" 2>$null
    if ($LASTEXITCODE -eq 0 -and $isCollab) {
        Write-Host "✓ [Turing-Agent] Turing-agent is already a collaborator on $repo." -ForegroundColor Green
    } else {
        # First try admin (for Organization repos), then fallback to push/write (for personal user repos)
        gh api --method PUT `
            -H "Accept: application/vnd.github+json" `
            -H "X-GitHub-Api-Version: 2022-11-28" `
            "/repos/$repo/collaborators/Turing-agent" `
            -f permission=admin 2>$null | Out-Null

        if ($LASTEXITCODE -ne 0) {
            gh api --method PUT `
                -H "Accept: application/vnd.github+json" `
                -H "X-GitHub-Api-Version: 2022-11-28" `
                "/repos/$repo/collaborators/Turing-agent" `
                -f permission=push | Out-Null
        }

        if ($LASTEXITCODE -ne 0) {
            Write-Error "Failed to send collaborator invite to Turing-agent for $repo."
            return
        }

        Write-Host "⚡ [Turing-Agent] Invitation dispatched. Triggering instant auto-accept..." -ForegroundColor Yellow
    }

    # 4. Trigger Activepieces sync webhook
    if ($WebhookUrl) {
        try {
            Invoke-RestMethod -Uri $WebhookUrl -Method Post -TimeoutSec 30 | Out-Null
            Write-Host "✅ [Turing-Agent] Auto-accept webhook triggered for $repo." -ForegroundColor Green
        } catch {
            Write-Warning "Could not reach Activepieces webhook URL ($WebhookUrl): $_"
        }
    } else {
        Write-Warning "ACTIVEPIECES_ACCEPT_INVITE_WEBHOOK_URL (or TURING_INVITE_WEBHOOK) is not set. Run sync_activepieces_flows.py and export the printed /sync webhook URL."
    }
}

# Alias for ease of use
Set-Alias -Name invite_turing -Value Invite-Turing
