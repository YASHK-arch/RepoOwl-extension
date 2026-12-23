"""
sync_activepieces_flows.py
==========================
Creates or updates all 4 Turing-agent flows in your self-hosted Activepieces
instance (unlimited executions), injects runtime GITHUB_TOKEN and
TURING_BACKEND_URL from plugins/Turing-agent/activepieces/.env (or environment),
publishes every flow, and prints their live webhook URLs.

Usage:
    python plugins/Turing-agent/scripts/sync_activepieces_flows.py
    python plugins/Turing-agent/scripts/sync_activepieces_flows.py --no-publish
"""

from __future__ import annotations

import argparse
import copy
import json
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")

SCRIPT_DIR = Path(__file__).resolve().parent
PLUGIN_ROOT = SCRIPT_DIR.parent
sys.path.insert(0, str(PLUGIN_ROOT))

from scripts.activepieces_client import ActivepiecesClient, get_config

DEFAULT_BACKEND_URL = "https://turing-agent-backend.onrender.com"
TOKEN_PLACEHOLDER = "YOUR_GITHUB_TOKEN"
FLOWS_DIR = PLUGIN_ROOT / "activepieces" / "flows"

FLOW_FILES = [
    ("turing-github-events.json", False),
    ("turing-jira-events.json", False),
    ("turing-keep-alive.json", False),
    ("turing-accept-invite.json", True),
]


def _replace_runtime_values(obj, github_token: str, backend_url: str):
    if isinstance(obj, str):
        out = obj.replace(DEFAULT_BACKEND_URL, backend_url)
        if github_token:
            out = out.replace(TOKEN_PLACEHOLDER, github_token)
        return out
    if isinstance(obj, list):
        return [_replace_runtime_values(item, github_token, backend_url) for item in obj]
    if isinstance(obj, dict):
        return {k: _replace_runtime_values(v, github_token, backend_url) for k, v in obj.items()}
    return obj


def sync_all(publish: bool = True) -> None:
    client = ActivepiecesClient()
    github_token = get_config("GITHUB_TOKEN", "", client.file_env)
    backend_url = get_config("TURING_BACKEND_URL", DEFAULT_BACKEND_URL, client.file_env).rstrip("/")

    if not github_token:
        print(
            "⚠️  Warning: GITHUB_TOKEN is not set in .env or environment. "
            "GitHub comment/PR/invite steps will keep placeholder YOUR_GITHUB_TOKEN."
        )

    existing_flows = client.list_flows()
    by_external_id = {f.get("externalId"): f for f in existing_flows if f.get("externalId")}
    by_display_name = {
        f.get("version", {}).get("displayName"): f
        for f in existing_flows
        if f.get("version", {}).get("displayName")
    }

    print(f"Syncing {len(FLOW_FILES)} Turing-agent flows to {client.base_url} (backend: {backend_url})...\n")
    webhook_summary = []

    for filename, is_sync in FLOW_FILES:
        path = FLOWS_DIR / filename
        if not path.exists():
            raise FileNotFoundError(f"Flow template missing: {path}. Run build_activepieces_flows.py first.")

        template = json.loads(path.read_text(encoding="utf-8"))
        external_id = template.get("metadata", {}).get("externalId") or path.stem
        flow_version = _replace_runtime_values(copy.deepcopy(template["flows"][0]), github_token, backend_url)
        display_name = flow_version["displayName"]

        target = by_external_id.get(external_id) or by_display_name.get(display_name)
        if target:
            flow_id = target["id"]
            print(f"  Updating existing flow '{display_name}' ({flow_id})...")
        else:
            created = client.create_flow(display_name, external_id=external_id)
            flow_id = created["id"]
            print(f"  Created new flow '{display_name}' ({flow_id})...")

        client.import_flow_version(flow_id, flow_version)

        if publish:
            client.publish_flow(flow_id)
            print(f"    ✓ Imported & published ({display_name})")
        else:
            print(f"    ✓ Imported draft ({display_name})")

        trigger_piece = flow_version["trigger"]["settings"].get("pieceName", "")
        if "webhook" in trigger_piece:
            url = client.webhook_url(flow_id, sync=is_sync)
            webhook_summary.append((display_name, url))

    print("\nLive Activepieces Webhook URLs:")
    for name, url in webhook_summary:
        print(f"  - {name}: {url}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Sync Turing-agent flows to self-hosted Activepieces.")
    parser.add_argument("--no-publish", action="store_true", help="Import as draft without enabling.")
    args = parser.parse_args()
    sync_all(publish=not args.no_publish)


if __name__ == "__main__":
    main()
