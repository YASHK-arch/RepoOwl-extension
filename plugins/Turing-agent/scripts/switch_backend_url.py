"""
switch_backend_url.py
=====================
Switches the Turing-agent FastAPI backend URL across all Activepieces flow
templates in plugins/Turing-agent/activepieces/flows/ (and optionally syncs
and republishes them to your self-hosted Activepieces instance).

Usage:
    python plugins/Turing-agent/scripts/switch_backend_url.py https://turing-agent-backend.onrender.com
    python plugins/Turing-agent/scripts/switch_backend_url.py https://my-backend.example.com --sync
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")

SCRIPT_DIR = Path(__file__).resolve().parent
PLUGIN_ROOT = SCRIPT_DIR.parent
sys.path.insert(0, str(PLUGIN_ROOT))

FLOWS_DIR = PLUGIN_ROOT / "activepieces" / "flows"
BACKEND_URL_RE = re.compile(
    r"https?://(?:turing-agent-backend\.onrender\.com|[^\s/'\"`]+\.ngrok-free\.dev)"
)


def _replace_urls(obj, new_url: str, old_url: str | None) -> tuple[object, int]:
    count = 0
    if isinstance(obj, str):
        updated = obj
        if old_url and old_url in updated:
            count += updated.count(old_url)
            updated = updated.replace(old_url, new_url)
        else:
            matches = BACKEND_URL_RE.findall(updated)
            if matches:
                updated = BACKEND_URL_RE.sub(new_url, updated)
                count += len(matches)
        return updated, count
    if isinstance(obj, list):
        items = []
        for item in obj:
            u, c = _replace_urls(item, new_url, old_url)
            items.append(u)
            count += c
        return items, count
    if isinstance(obj, dict):
        result = {}
        for k, v in obj.items():
            u, c = _replace_urls(v, new_url, old_url)
            result[k] = u
            count += c
        return result, count
    return obj, 0


def switch_url(new_url: str, old_url: str | None = None, sync: bool = False) -> None:
    new_url = new_url.rstrip("/")
    old_clean = old_url.rstrip("/") if old_url else None

    if not FLOWS_DIR.exists():
        print("Flows directory not found. Generating Activepieces flows first...")
        from scripts.build_activepieces_flows import build_all
        build_all(new_url)
        return

    print(f"Switching Turing-agent backend URL in Activepieces flows to {new_url}...")
    total_updates = 0
    for flow_path in sorted(FLOWS_DIR.glob("*.json")):
        data = json.loads(flow_path.read_text(encoding="utf-8"))
        updated, count = _replace_urls(data, new_url, old_clean)
        if count > 0:
            flow_path.write_text(json.dumps(updated, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            print(f"  ✓ {flow_path.name}: updated {count} reference(s)")
            total_updates += count
        else:
            print(f"  - {flow_path.name}: no changes needed")

    print(f"\nUpdated {total_updates} backend URL reference(s) across Activepieces templates.")

    if sync:
        import os
        os.environ["TURING_BACKEND_URL"] = new_url
        from scripts.sync_activepieces_flows import sync_all
        print("\nSyncing updated flows to self-hosted Activepieces...")
        sync_all(publish=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Switch Turing-agent backend URL in Activepieces flows.")
    parser.add_argument("new_url", help="New FastAPI backend base URL.")
    parser.add_argument("--old-url", default=None, help="Explicit previous URL to replace.")
    parser.add_argument("--sync", action="store_true", help="Also push and publish updated flows to Activepieces.")
    args = parser.parse_args()
    switch_url(args.new_url, old_url=args.old_url, sync=args.sync)


if __name__ == "__main__":
    main()
