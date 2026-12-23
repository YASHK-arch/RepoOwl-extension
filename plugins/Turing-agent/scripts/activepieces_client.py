"""
activepieces_client.py
======================
Minimal REST API client for self-hosted Activepieces Community Edition (v0.95.0).
Replaces scripts/n8n_mcp_client.py so Turing-agent workflows run with unlimited
executions against your local or self-hosted Activepieces instance.

Configuration (environment variables or plugins/Turing-agent/activepieces/.env):
  - ACTIVEPIECES_URL         (default: http://localhost:8080)
  - ACTIVEPIECES_API_KEY     (optional: service API key)
  - ACTIVEPIECES_EMAIL       (admin email, used if API key is unset)
  - ACTIVEPIECES_PASSWORD    (admin password, used if API key is unset)
  - ACTIVEPIECES_PROJECT_ID  (optional: auto-detected from sign-in JWT or /projects)
"""

from __future__ import annotations

import base64
import json
import os
from pathlib import Path
from typing import Any

import requests

PLUGIN_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_ENV_PATH = PLUGIN_ROOT / "activepieces" / ".env"


def load_dotenv_file(env_path: Path = DEFAULT_ENV_PATH) -> dict[str, str]:
    values: dict[str, str] = {}
    if not env_path.exists():
        return values
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        values[key] = val
    return values


def get_config(key: str, default: str = "", env_values: dict[str, str] | None = None) -> str:
    if os.environ.get(key):
        return os.environ[key]
    if env_values and env_values.get(key):
        return env_values[key]
    return default


def _decode_jwt_project_id(token: str) -> str | None:
    try:
        parts = token.split(".")
        if len(parts) < 2:
            return None
        padded = parts[1] + "=" * (-len(parts[1]) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
        return payload.get("projectId")
    except Exception:
        return None


class ActivepiecesClient:
    def __init__(
        self,
        base_url: str | None = None,
        api_key: str | None = None,
        email: str | None = None,
        password: str | None = None,
        project_id: str | None = None,
        env_path: Path = DEFAULT_ENV_PATH,
    ) -> None:
        file_env = load_dotenv_file(env_path)
        self.base_url = (base_url or get_config("ACTIVEPIECES_URL", "http://localhost:8080", file_env)).rstrip("/")
        self.api_key = api_key if api_key is not None else get_config("ACTIVEPIECES_API_KEY", "", file_env)
        self.email = email if email is not None else get_config("ACTIVEPIECES_EMAIL", "", file_env)
        self.password = password if password is not None else get_config("ACTIVEPIECES_PASSWORD", "", file_env)
        self.project_id = project_id if project_id is not None else get_config("ACTIVEPIECES_PROJECT_ID", "", file_env)
        self.file_env = file_env
        self._token: str | None = None

    def _headers(self) -> dict[str, str]:
        token = self._ensure_token()
        return {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        }

    def _ensure_token(self) -> str:
        if self._token:
            return self._token
        if self.api_key:
            self._token = self.api_key
            return self._token
        if not self.email or not self.password:
            raise RuntimeError(
                "Missing Activepieces credentials. Set ACTIVEPIECES_API_KEY or "
                "ACTIVEPIECES_EMAIL + ACTIVEPIECES_PASSWORD in plugins/Turing-agent/activepieces/.env"
            )
        resp = requests.post(
            f"{self.base_url}/api/v1/authentication/sign-in",
            json={"email": self.email, "password": self.password},
            timeout=30,
        )
        resp.raise_for_status()
        data = resp.json()
        token = data.get("token")
        if not token:
            raise RuntimeError("Activepieces sign-in response did not include a token.")
        self._token = token
        if not self.project_id:
            self.project_id = data.get("projectId") or _decode_jwt_project_id(token) or ""
        return self._token

    def resolve_project_id(self) -> str:
        self._ensure_token()
        if self.project_id:
            return self.project_id
        resp = requests.get(f"{self.base_url}/api/v1/projects", headers=self._headers(), timeout=30)
        resp.raise_for_status()
        data = resp.json()
        items = data.get("data", data) if isinstance(data, dict) else data
        if isinstance(items, list) and items:
            self.project_id = items[0]["id"]
            return self.project_id
        raise RuntimeError("Could not determine ACTIVEPIECES_PROJECT_ID; please set it explicitly in .env.")

    def list_flows(self, limit: int = 100) -> list[dict[str, Any]]:
        project_id = self.resolve_project_id()
        resp = requests.get(
            f"{self.base_url}/api/v1/flows",
            params={"projectId": project_id, "limit": limit},
            headers=self._headers(),
            timeout=30,
        )
        resp.raise_for_status()
        data = resp.json()
        return data.get("data", []) if isinstance(data, dict) else []

    def create_flow(self, display_name: str, external_id: str | None = None) -> dict[str, Any]:
        project_id = self.resolve_project_id()
        payload: dict[str, Any] = {
            "displayName": display_name,
            "projectId": project_id,
        }
        if external_id:
            payload["externalId"] = external_id
        resp = requests.post(
            f"{self.base_url}/api/v1/flows",
            json=payload,
            headers=self._headers(),
            timeout=30,
        )
        resp.raise_for_status()
        return resp.json()

    def apply_operation(self, flow_id: str, operation_type: str, request_body: dict[str, Any]) -> dict[str, Any]:
        resp = requests.post(
            f"{self.base_url}/api/v1/flows/{flow_id}",
            json={"type": operation_type, "request": request_body},
            headers=self._headers(),
            timeout=60,
        )
        resp.raise_for_status()
        return resp.json()

    def import_flow_version(self, flow_id: str, flow_version: dict[str, Any]) -> dict[str, Any]:
        return self.apply_operation(
            flow_id,
            "IMPORT_FLOW",
            {
                "displayName": flow_version["displayName"],
                "trigger": flow_version["trigger"],
                "schemaVersion": flow_version.get("schemaVersion", "29"),
                "notes": flow_version.get("notes") or [],
            },
        )

    def publish_flow(self, flow_id: str) -> dict[str, Any]:
        return self.apply_operation(flow_id, "LOCK_AND_PUBLISH", {"status": "ENABLED"})

    def webhook_url(self, flow_id: str, sync: bool = False) -> str:
        suffix = "/sync" if sync else ""
        return f"{self.base_url}/api/v1/webhooks/{flow_id}{suffix}"
