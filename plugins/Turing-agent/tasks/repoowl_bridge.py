"""
repoowl_bridge.py — Bridge between Turing-agent and RepoOwl core.

Turing-agent no longer implements its own duplicate detection or HTML scraping
of GitHub issues. Instead, it consumes RepoOwl's canonical zero-DB analysis
comments (<!-- repoowl-analysis --> / <!-- repoowl-data {...} -->) and GitHub
metadata directly from the repository.
"""

import os
import re
import json
import logging
import requests
from typing import Any, Dict, List, Optional

logger = logging.getLogger("turing.repoowl_bridge")

ANALYSIS_MARKER = "<!-- repoowl-analysis -->"
DATA_REGEX = re.compile(r"<!--\s*repoowl-data\s+(\{[\s\S]*?\})\s*-->")


def _gh_headers(github_token: Optional[str] = None) -> Dict[str, str]:
    token = github_token or os.getenv("GITHUB_TOKEN", "")
    headers = {
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "Turing-agent-RepoOwl-Bridge",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


def parse_repoowl_comment(body: str, issue_number: int) -> Optional[Dict[str, Any]]:
    """Extracts structured RepoOwl analysis JSON from a GitHub comment body."""
    if not body or ANALYSIS_MARKER not in body:
        return None
    m = DATA_REGEX.search(body)
    if not m:
        return None
    try:
        parsed = json.loads(m.group(1))
        parsed.setdefault("issue_number", issue_number)
        return parsed
    except Exception as exc:
        logger.warning(f"[RepoOwl Bridge] Failed parsing repoowl-data JSON on #{issue_number}: {exc}")
        return None


def fetch_repoowl_insights(
    repo: str,
    github_token: Optional[str] = None,
    limit: int = 30,
) -> List[Dict[str, Any]]:
    """
    Reads recent RepoOwl analysis verdicts from GitHub issue comments via GraphQL
    (when GITHUB_TOKEN is available), or falls back to GitHub REST issue labels.
    """
    token = github_token or os.getenv("GITHUB_TOKEN", "")
    if "/" not in repo:
        return []
    owner, name = repo.split("/", 1)

    if token:
        try:
            query = """
            query($owner: String!, $repo: String!, $limit: Int!) {
              repository(owner: $owner, name: $repo) {
                issues(first: $limit, orderBy: { field: UPDATED_AT, direction: DESC }) {
                  nodes {
                    number
                    title
                    state
                    url
                    labels(first: 10) { nodes { name } }
                    comments(last: 15) { nodes { body } }
                  }
                }
              }
            }
            """
            res = requests.post(
                "https://api.github.com/graphql",
                headers={**_gh_headers(token), "Content-Type": "application/json"},
                json={"query": query, "variables": {"owner": owner, "repo": name, "limit": limit}},
                timeout=15,
            )
            if res.ok:
                nodes = (
                    res.json()
                    .get("data", {})
                    .get("repository", {})
                    .get("issues", {})
                    .get("nodes", [])
                )
                results: List[Dict[str, Any]] = []
                for node in nodes:
                    parsed = None
                    for c in reversed(node.get("comments", {}).get("nodes", [])):
                        parsed = parse_repoowl_comment(c.get("body", ""), node["number"])
                        if parsed:
                            break
                    labels = [l["name"] for l in node.get("labels", {}).get("nodes", [])]
                    results.append({
                        "number": node["number"],
                        "title": node.get("title", ""),
                        "state": node.get("state", "OPEN"),
                        "url": node.get("url", f"https://github.com/{repo}/issues/{node['number']}"),
                        "labels": labels,
                        "repoowl": parsed,
                        "is_duplicate": (parsed or {}).get("is_duplicate", "duplicate" in [l.lower() for l in labels]),
                        "duplicate_of": (parsed or {}).get("duplicate_of", []),
                        "related_issues": (parsed or {}).get("related_issues", []),
                        "affected_files": (parsed or {}).get("affected_files", []),
                        "analysis_summary": (parsed or {}).get("analysis_summary", ""),
                    })
                return results
        except Exception as exc:
            logger.warning(f"[RepoOwl Bridge] GraphQL fetch failed, falling back to REST: {exc}")

    # REST fallback (works without token on public repos)
    try:
        res = requests.get(
            f"https://api.github.com/repos/{repo}/issues?state=all&sort=updated&direction=desc&per_page={min(limit, 100)}",
            headers=_gh_headers(token),
            timeout=15,
        )
        if not res.ok:
            return []
        results = []
        for item in res.json():
            if "pull_request" in item:
                continue
            labels = [l.get("name", "") if isinstance(l, dict) else str(l) for l in item.get("labels", [])]
            results.append({
                "number": item["number"],
                "title": item.get("title", ""),
                "state": item.get("state", "open").upper(),
                "url": item.get("html_url", ""),
                "labels": labels,
                "repoowl": None,
                "is_duplicate": "duplicate" in [l.lower() for l in labels],
                "duplicate_of": [],
                "related_issues": [],
                "affected_files": [],
                "analysis_summary": "",
            })
        return results
    except Exception as exc:
        logger.warning(f"[RepoOwl Bridge] REST fetch failed: {exc}")
        return []


def format_repoowl_context_report(
    repo: str,
    title: str,
    insights: List[Dict[str, Any]],
) -> str:
    """
    Produces a concise Markdown report referencing RepoOwl's canonical analysis
    instead of running separate duplicate detection inside Turing-agent.
    """
    analyzed = [i for i in insights if i.get("repoowl")]
    if not insights:
        return (
            "<!-- turing-bot -->\n"
            "## 🦉 RepoOwl Context Bridge\n\n"
            "> Duplicate detection and cross-issue context are delegated to **RepoOwl Core** "
            "(`action-genai-issue-dedup` + `codebase-awareness` skill).\n\n"
            "_No analyzed issues were found on this repository yet._"
        )

    lines = [
        "<!-- turing-bot -->",
        "## 🦉 RepoOwl Cross-Issue Context (Delegated from Core)",
        "",
        "> Duplicate detection is handled centrally by **RepoOwl Core** (`<!-- repoowl-analysis -->`). "
        f"Turing-agent read **{len(insights)}** recent issue(s) ({len(analyzed)} with full RepoOwl verdicts).",
        "",
        "| Issue | State | RepoOwl Status | Affected Files |",
        "|---|---|---|---|",
    ]
    for item in insights[:10]:
        num = item["number"]
        url = item["url"]
        t = item["title"].replace("|", "\\|")[:60]
        state = item["state"]
        if item["is_duplicate"]:
            refs = ", ".join(f"#{d}" for d in item["duplicate_of"])
            status = f"⚠️ Duplicate{f' ({refs})' if refs else ''}"
        elif item.get("repoowl"):
            status = "✅ Unique"
        else:
            status = "⏳ Pending RepoOwl"
        files = ", ".join(f"`{f}`" for f in item["affected_files"][:3]) or "—"
        lines.append(f"| [#{num}: {t}]({url}) | {state} | {status} | {files} |")

    return "\n".join(lines)
