"""
DEPRECATED: Replaced by scripts/activepieces_client.py.

n8n Cloud hit its free-tier execution limit. Turing-agent now runs workflows on
self-hosted Activepieces Community Edition (unlimited executions).
See plugins/Turing-agent/activepieces/README.md.
"""

import sys

raise SystemExit(
    "n8n_mcp_client.py is deprecated. Use plugins/Turing-agent/scripts/activepieces_client.py "
    "and plugins/Turing-agent/scripts/sync_activepieces_flows.py instead."
)
