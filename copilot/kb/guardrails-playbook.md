---
title: Guardrail and permission playbook for Forge harness projects
owner: forge-copilot
updated: 2026-12-14
tags: guardrails, permissions, guards, privacy, security, settings, recommendations
---
# Guardrail and permission playbook

All of these are enforced in code by the project's `harness/` folder, not by the prompt. Settings paths are shown as the copilot proposes them.

## Tool permissions (tools.<name>.permission)
- allow: runs without asking. Only for read-only, low-risk tools (search_docs, lookups).
- ask: a human approves each call. For anything that changes something: refunds, emails, tickets, restarts, writes.
- deny: the model may see it exists but every call is blocked (useful while testing).
- off: the model never sees the tool.
Rule of thumb by risk: low -> allow, medium -> ask (or allow with tools.<name>.max_calls), high -> ask, never allow unattended.
Extra per-tool limits: tools.<name>.max_calls (calls per run), tools.<name>.dry_run (simulate instead of really running), and argument conditions on MODEL CONTROLS (e.g. amount > 200 -> deny).

## Guards (circuit breakers) - guards.*
| Setting | Chat assistant | Internal automation | Production with money / customers |
|---|---|---|---|
| max_turns | 8-12 | 15-25 | 10-15 |
| max_cost_usd | 0.25-0.50 | 1-2 | 0.50-1 |
| max_seconds | 120 | 300-600 | 180 |
| max_tool_calls | 10 | 40 | 15 |
| repeat_limit (same call) | 2-3 | 3 | 2 |
| unknown_tools | deny | deny | deny |
| dry_run | off | risky while testing | off after testing, risky in pre-prod |
| kill_switch | on | on | on |
Caps should sit 2-5x above a typical good run (see GUARDS headroom chart): high enough not to cut good runs, low enough to stop runaways.

## Privacy - privacy.*
- pii_to_model: mask for cloud models handling customer data; pseudonymize when tools need the real value; off only for local models or no personal data.
- local_only: true when data must not leave the machine (forces Ollama; router rules to cloud are skipped).
- mask_pii_in_traces: true. trace_retention_days: 30-90 (0 = keep forever, flagged by the production gate).
- cloud_max_class: highest sensitivity label a cloud model or outside AI client may receive (internal is a common default).

## Data access - rag.max_class and roles
Ceiling for what retrieval may return (public < internal < confidential < restricted). Tighten per role on the DATA page.

## Scopes
Keep scopes.workspace to one folder, scopes.domains to the exact hosts the agent needs, scopes.commands to an exact allowlist (prefix match) - never an empty or wildcard command list for run_command.

## Security
Keep quarantine of injected documents on, hidden-unicode stripping on, secrets out of prompts and docs (.env only), MCP servers pinned to exact versions, and run `python run.py --redteam` after every change.

## Monitoring
monitoring.enabled true with criteria in at least 4 of the 5 layers (health, performance, quality, usage/cost, risk); alert on injection_flags > 0 and redteam_failures > 0 as critical.

## How the copilot helps
Ask "review the guardrails of <project>". The copilot reads the real config (inspect_project), explains gaps, and can prepare a proposal. A proposal changes nothing until you press APPLY; applying saves through the normal validation and is recorded in the project's change log.
