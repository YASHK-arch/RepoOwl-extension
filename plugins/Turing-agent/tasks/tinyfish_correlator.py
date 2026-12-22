"""
Turing Maintainer Validation Module (tinyfish_correlator.py)

NOTE: Independent duplicate detection and GitHub HTML issue scraping have been
removed from Turing-agent. Cross-issue duplicate detection and codebase context
are now delegated to RepoOwl Core via tasks/repoowl_bridge.py.

This module retains Turing's friendly maintainer validation generator for
Jira tickets and GitHub Discussions.
"""

import os
import time
import logging
from groq import Groq

logger = logging.getLogger("tinyfish.correlator")
logging.basicConfig(level=logging.INFO)


def _get_groq_client() -> Groq:
    api_key = os.getenv("GROQ_API_KEY")
    if not api_key:
        raise RuntimeError("GROQ_API_KEY is not set.")
    return Groq(api_key=api_key)


def _call_groq_chat(system_prompt: str, user_prompt: str, max_tokens: int = 2500) -> str:
    client = _get_groq_client()
    models = [
        os.getenv("GROQ_MODEL"),
        "openai/gpt-oss-120b",
        "llama-3.3-70b-versatile",
        "openai/gpt-oss-20b",
    ]
    models = [m for m in models if m]

    for model_name in models:
        for attempt in range(3):
            try:
                logger.info(f"[Turing Validator] Calling Groq ({model_name}) attempt {attempt + 1}...")
                res = client.chat.completions.create(
                    model=model_name,
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    temperature=0.2,
                    max_tokens=max_tokens,
                )
                return res.choices[0].message.content.strip()
            except Exception as e:
                err_str = str(e).lower()
                if "rate limit" in err_str or "429" in err_str or "too many requests" in err_str:
                    backoff = (2 ** attempt) * 2
                    logger.warning(f"[Turing Validator] Rate limit on {model_name}. Backing off {backoff}s... ({e})")
                    time.sleep(backoff)
                else:
                    logger.warning(f"[Turing Validator] Model {model_name} failed: {e}")
                    break

    raise RuntimeError("All Groq models failed after rate-limit backoff retries.")


def generate_turing_validation(
    discussion_title: str,
    discussion_body: str,
    author: str,
    repo: str,
) -> str:
    """
    Generates Turing's immediate maintainer review and validation comment for a new
    discussion or Jira ticket.
    """
    system_prompt = (
        "You are Turing, the experienced and friendly core maintainer and QA engineer for this GitHub repository.\n"
        "A user just opened a new discussion or support ticket. Your job is to immediately validate the report with a warm, "
        "professional, and authoritative maintainer response.\n\n"
        "Guidelines:\n"
        "1. Start with a direct, appreciative verdict acknowledging the author.\n"
        "2. Break down the core issue simply in 1-2 focused bullet points (root cause hypothesis, affected component).\n"
        "3. If relevant code or pattern is mentioned, highlight the affected mechanism.\n"
        "4. Conclude by noting that RepoOwl Core handles duplicate detection and codebase-awareness context for the issue.\n"
        "5. Keep it clean, friendly, and formatted in standard GitHub markdown. Do NOT use dry robotic templates."
    )

    user_prompt = (
        f"**Repository**: `{repo}`\n"
        f"**Author**: @{author}\n"
        f"**Title**: {discussion_title}\n\n"
        f"**Description**:\n{discussion_body}\n\n"
        "Generate your maintainer validation comment now."
    )

    return _call_groq_chat(system_prompt, user_prompt, max_tokens=1500)
