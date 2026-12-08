"""Published-tree boundary.

Replaces the sentence "Never publish .env, config/config.local.yaml, queue
databases, logs, .pytest_cache/, __pycache__/, .DS_Store, or ai-reading/".
The sentence had been in AGENTS.md while dozens of such files were tracked.
"""
from __future__ import annotations

import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FORBIDDEN_EXACT = {".env", ".DS_Store", "config/config.local.yaml"}
FORBIDDEN_SUFFIXES = (".db", ".db-wal", ".db-shm", ".db-journal", ".sqlite", ".sqlite3", ".log", ".pyc")
FORBIDDEN_PREFIXES = (".pytest_cache/", "__pycache__/", "ai-reading/", ".codepilot-uploads/",
                      ".test-staging-", "pytest-of-", ".venv/")
IGNORE_LINES = (".env", "config/config.local.yaml", ".DS_Store", ".pytest_cache/", "__pycache__/", ".venv/",
               "ai-reading/", ".codepilot-uploads/", ".test-staging-*", "pytest-of-*/")
SECRETISH = re.compile(r"^\s*[A-Z0-9_]*(API_KEY|TOKEN|SECRET|PASSWORD)[A-Z0-9_]*\s*[:=]\s*\S+", re.M)


def _tracked() -> list[str]:
    out = subprocess.run(["git", "-c", "core.quotepath=false", "ls-files"], cwd=ROOT,
                         capture_output=True, text=True, check=True).stdout
    return [line for line in out.splitlines() if line.strip()]


def test_no_runtime_or_secret_file_is_tracked():
    offenders = [p for p in _tracked()
                 if p in FORBIDDEN_EXACT or p.endswith(FORBIDDEN_SUFFIXES) or p.startswith(FORBIDDEN_PREFIXES)]
    assert offenders == [], f"tracked files that must never be published: {offenders}"


def test_tracked_config_contains_no_assigned_secret():
    offenders = []
    for p in _tracked():
        if p.startswith("config/") and p.endswith((".yaml", ".yml", ".env", "")) or p.endswith(".env.example"):
            text = (ROOT / p).read_text(encoding="utf-8", errors="replace")
            for line in SECRETISH.findall(text) and [l for l in text.splitlines() if SECRETISH.match(l)]:
                value = line.split("=", 1)[-1].split(":", 1)[-1].strip().strip("\"'")
                if value and not value.startswith(("<", "${", "your-", "changeme", "xxx", "YOUR_")) and "example" not in value.lower():
                    offenders.append(f"{p}: {line.strip()[:60]}")
    assert offenders == [], f"secret-like assignment with a real-looking value: {offenders}"


def test_gitignore_states_the_boundary():
    ignore = (ROOT / ".gitignore").read_text(encoding="utf-8").splitlines()
    missing = [line for line in IGNORE_LINES if line not in ignore]
    assert missing == [], f".gitignore does not list: {missing}"


def test_safe_config_template_exists():
    assert (ROOT / "config" / "config.example.yaml").is_file()
