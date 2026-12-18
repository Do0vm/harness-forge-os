# HARNESS//FORGE OS

**A local workshop for designing, testing and shipping AI agent harnesses: the code around a model that decides what it may do, stops it when it should, and records every step.**

[![templates](https://github.com/Do0vm/harness-forge-os/actions/workflows/regress.yml/badge.svg)](https://github.com/Do0vm/harness-forge-os/actions/workflows/regress.yml)
![python](https://img.shields.io/badge/python-3.10%2B%20stdlib%20only-39ff88?labelColor=000)
![models](https://img.shields.io/badge/models-Mock%20%C2%B7%20Ollama%20%C2%B7%20Claude-00e5ff?labelColor=000)

📘 **[Read the plain-English field manual (PDF, 16 pages)](docs/Harness-Forge-Field-Manual.pdf)**

![Home](docs/img/home.png)

## The problem it works on

A model on its own can only talk. To let it refund an order or query a database you need a *harness*: tools, permissions, limits, company context, tests and a trace. Most of the risk in an agent lives there, not in the model. The Forge makes those parts visible and editable, and exports them as a plain Python project you own.

Design rules it follows:

| Rule | How it is enforced |
|---|---|
| **The prompt asks; code decides.** | Every tool call passes `harness/permissions.py` (allow / ask / deny / off). Unknown tools are denied. A prompt injection cannot talk past it. |
| **Most jobs don't need an agent.** | Every template carries an *agent or workflow?* verdict, and the Overview asks 4 questions before you build. |
| **Test actions, not wording.** | Evals assert `calls`, `asks`, `denied`, `not_calls`, `contains`. CI runs them for all 17 templates, plus a red-team suite and an integrity check. |
| **Context in three layers.** | Always-on profile · documents retrieved per task (RAG) · secrets that never enter context. |
| **No lock-in.** | Export writes standalone Python (`python run.py "task"`). Delete the Forge and the agent still runs. |

## What's inside

| Area | Pages |
|---|---|
| **Configure** | Model + router, instructions (prompt standard + library), skills, tools, MCP servers (version and hash pins), subagents, memory, hooks, env vars |
| **Safety** | Model controls (data access, action guardrails, monitoring, privacy), permissions, security (red team, seal/verify, secret scan), guards (turns, cost, time, repeat limit, kill switch) |
| **Knowledge** | Context layers, 6 data-readiness practices, RAG (hash / Ollama / Voyage embeddings, BM25 + cosine + hybrid RRF, data-class limits, injection quarantine), 3-layer infra map |
| **Prove** | Behaviour evals, test plan, monitoring layers and SLOs |
| **Production** | Architecture scorecard, ALM with release gates G1–G3, rollback and a hash-chained change log, governance (RACI, acceptance criteria), reference architecture |
| **Forge Copilot** | Built-in assistant (local Ollama or Claude) with RAG over your notes. It gives commands and troubleshooting steps and proposes safer settings, which change only when you press APPLY. It never runs commands. |
| **CRM command centre** | The home screen follows the customer journey (lead, engage, meet, close, serve, retain) and shows which agent helps at each stage. 6 of the 17 templates are built for CRM work. |
| **TRAIN** | Industry knowledge packs: 12 industry starters (glossary, safety rules, example questions, personal-data columns) plus your files become RAG documents, Q&A pairs, behaviour tests, a chat-format JSONL dataset with a validation split, an Ollama Modelfile and a LoRA kit (never run for you). Personal data is masked; packs carry a data class. Attach a pack to any agent project. |
| **Web import** | Fetch pages from sites you allow into a pack. Each page waits for your review (edit, approve, reject), with flags for injected instructions and personal data. Private addresses and off-list redirects are blocked, and robots.txt is respected. |
| **Studio link** | The STUDIO page opens the Forge, or any agent project, in [Forge Studio](https://github.com/Do0vm/forge-studio): a node graph of the code, a 3D architecture map and an AI chat with a model switcher. Studio runs each project's behaviour tests through the Forge. |

<table>
<tr><td><img src="docs/img/b-perms.png"><br><sub><b>Permissions</b> are enforced in code, per tool.</sub></td>
<td><img src="docs/img/run-approve.png"><br><sub><b>Human approval</b> shows the exact input before a risky tool runs.</sub></td></tr>
<tr><td><img src="docs/img/b-rag.png"><br><sub><b>RAG lab:</b> chunking, embedders, hybrid search, 3D embedding space.</sub></td>
<td><img src="docs/img/traces.png"><br><sub><b>Traces:</b> every model call, tool decision, hook and guard, replayable.</sub></td></tr>
<tr><td><img src="docs/img/ship.png"><br><sub><b>Ship:</b> readiness checklist and the exported files.</sub></td>
<td><img src="docs/img/copilot-apply.png"><br><sub><b>Copilot:</b> a proposal applied only after human approval, and logged.</sub></td></tr>
<tr><td><img src="docs/img/train.png"><br><sub><b>TRAIN:</b> industry knowledge packs, with what "training" honestly means here.</sub></td>
<td><img src="docs/img/studio.png"><br><sub><b>STUDIO:</b> open any agent project in Forge Studio.</sub></td></tr>
<tr><td><img src="docs/img/palette.png"><br><sub><b>Command palette</b> (Ctrl+K): every page, builder view, template, project, CLI command and Codex term.</sub></td>
<td><img src="docs/img/b-overview.png"><br><sub><b>Builder:</b> the agent in 3D, ship readiness and context per call.</sub></td></tr>
</table>

<sub>Some screenshots above show earlier themes. The current look matches Forge Studio: black, ice white and neon green in a Microsoft-suite layout (title-bar command box, activity bar, status bar, Ctrl+K command palette). Green means allowed; red is reserved for blocked and danger. No web fonts are loaded.</sub>

## 17 templates

**CRM:** support desk · sales lead qualifier · account 360 briefing · deal follow-up composer · churn risk watch · meeting notes to CRM.
**Other:** company knowledge assistant · research & report · repo coding assistant · browser QA · SQL data analyst · incident helper (SRE) · inbox to tasks · invoice processing · Make.com workflow router · control-room orchestrator · infra navigator.

Each has tools, risk levels, permissions, evals and an agent-or-workflow verdict. CRM tools are stubs you connect to your own CRM.

## Run it

```bash
git clone https://github.com/Do0vm/harness-forge-os
cd harness-forge-os
python server.py            # Windows: double-click START.bat
# open http://localhost:8820
```

- **Python 3.10+, standard library only.** three.js is vendored for the 3D views.
- **Mock** model: free and scripted, for testing rules.
- **[Ollama](https://ollama.com)** (optional): free local models. `qwen3:8b` for chat, `nomic-embed-text` for RAG.
- **Claude** (optional): `pip install anthropic`, then `ant auth login` or set `ANTHROPIC_API_KEY` in `.env`, which git ignores.

Tests:

```bash
python tests/regress.py     # evals + red team + integrity check on all 17 templates
# in the app: http://localhost:8820/?selftest=1  (visits every view, runs a mock agent with an approval)
```

An exported project runs without the Forge:

```bash
cd projects/my-helpdesk
python run.py "Where is order KO-1042?"            # approvals are asked in the terminal
python run.py --evals --provider mock
python run.py --redteam
python run.py --verify
```

## Layout

| Path | What |
|---|---|
| `server.py` | Local server (stdlib `http.server`) and API |
| `forge/` | Templates (incl. `crm_templates.py`), project generator, Copilot engine, TRAIN (`train.py`) and web import (`webimport.py`) |
| `runtime/harness/` | The engine copied into every project: loop, permissions, guards, hooks, context, RAG, trace, evals, red team, router, ALM |
| `web/` | The OS-style UI in plain JS with no build step. EXPLAIN mode gives a plain-English tip for 230+ terms |
| `copilot/kb/` | Copilot's built-in guides: venv commands, troubleshooting, guardrails, orchestration patterns |
| `docs/` | Field manual (PDF) and screenshots |

## Honest limits

- This is a portfolio and learning tool, not a hosted product. It binds to `localhost` and has no user accounts.
- Small local models make mistakes: they skip tools and sometimes invent steps. The harness catches what it can (permissions, guards, salvage of malformed proposals). The traces show the rest.
- TRAIN does not fine-tune anything by itself. It builds knowledge, tests and datasets, and writes a LoRA script that you run only if you choose to. The Q&A pairs from the rules are simple, and pairs written by a local model need checking.
- Web import fetches plain HTML. Pages built by JavaScript need the optional Playwright render, which is not installed by default, and some sites block automated fetches.
- The CRM templates ship with stub tools and sample data. Connecting a real CRM is your step, with your own credentials and permissions.
- Microsoft and other vendor names appear only as study labels (e.g. the AB-100 *Agentic AI Business Solutions Architect* exam map). Nothing connects to those products.

Built by [Gregory Dearham](https://github.com/Do0vm).
