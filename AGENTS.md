# Agent Handoff

This repository is the V3 implementation of the 100X knowledge extraction system. Treat it as the active product workspace; do not assume local-only secrets or runtime files are publishable. Current branch / PR / test-count state lives in git and CI, not in this file.

## Safety Rules

- The published tree is bounded by `tests/test_publication_boundary.py` (CI-enforced): never track `.env`, `config/config.local.yaml`, queue databases, logs, `.pytest_cache/`, `__pycache__/`, `.DS_Store`, or `ai-reading/`.
- Never point V3 at `.100x_v2`, `knowledge-extractor/v2`, V2 queues, or V2 config secrets.
- `RuntimeGuard` must reject V2 paths, shadow HOME paths, queue DBs outside `STATE_ROOT`, and incompatible queue schemas; it must not require the checkout directory to be named `v3`.
- Prefer `scripts/control.sh` for production control and `scripts/run-v3.sh` for low-level role commands.

## Verification Commands

```bash
python -m compileall -q src tests scripts/v2_compare.py scripts/test_rss_fetch.py
bash -n scripts/*.sh
python -m pytest -q
python scripts/test_rss_fetch.py --all --timeout 8 --target-rate 95
```

The offline suite must pass before publishing. The RSS live fetch is the remaining live-source-health gate and runs only on operator approval.

## Runtime And Config

- Default state root: `~/.100x_v3`
- Default queue DB: `~/.100x_v3/queue.db`
- Default log path: `~/100x-v3-daemon.log`
- Safe template: `config/config.example.yaml`
- Local secrets/config: `config/config.local.yaml` and `.env` only
- External RSS source registry: `config/sources.yaml`; `ConfigLoader` auto-loads it when no explicit `sources_files` is configured.
- Daily report CLI: `100x-v3-us-ai-daily` or `python -m knowledge_extractor_v3.daily_reports.runner`

## GitHub Tooling Note

Claude Code uses `@iflow-mcp/server-github`. That package reads `GITHUB_PERSONAL_ACCESS_TOKEN`, while older local docs/config used only `GITHUB_TOKEN`. Keep both env vars in `~/.mcp.json` and `~/.claude.json` for compatibility.
