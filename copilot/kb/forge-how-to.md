---
title: How to use HARNESS//FORGE OS
owner: forge-copilot
updated: 2026-12-14
tags: forge, how-to, cli, run.py, pages, files
---
# How to use HARNESS//FORGE OS

Local app at E:\agent-forge. Start it with START.bat, then open http://localhost:8820. Projects live in E:\agent-forge\projects\<name>\ and are plain Python you own.

## Pages
- HOME, TEMPLATES (13 starting points), BUILDER (all settings), RUN (live test with approvals), TRACES (replay runs), SHIP (readiness, zip, deploy), CODEX (glossary), COPILOT (this assistant).
- BUILDER groups: CONFIGURE (model, instructions, skills, tools, MCP, subagents, memory, hooks, env vars), SAFETY (model controls, permissions, security, guards), KNOWLEDGE (context, data practices, RAG, infra map), PROVE (evals, observe), PRODUCTION (architect, ALM, governance, architecture).
- Save with Ctrl+S. Saving regenerates the project files and re-seals them.

## Command line (inside a project folder)
```powershell
cd E:\agent-forge\projects\<name>
python run.py "your task"                 # run with approvals in the terminal
python run.py "task" --provider mock      # scripted dry run, no model
python run.py --evals                     # behaviour tests (exit 1 on failure)
python run.py --redteam                   # attack the config (exit 1 if any gets through)
python run.py --index                     # rebuild the search index
python run.py --search "query"            # compare keyword / vector / hybrid
python run.py --monitor                   # monitoring criteria (exit 1 on critical breach)
python run.py --controls                  # model controls summary
python run.py --architect                 # 11-module architect scorecard
python run.py --route "task"              # which model the router picks
python run.py --gate prod --approver dana # release gate check
python run.py --releases                  # releases + environments
python run.py --verify                    # compare files with the integrity seal
python run.py --verify-changes            # check the config change log chain
```

## Providers
- Mock: scripted, free, for testing the harness.
- Ollama: local and private (http://localhost:11434). Good tool-calling models here: qwen3:8b, gemma4:12b. nomic-embed-text is for embeddings only.
- Claude: needs the anthropic package (installed in E:\agent-forge\pylib for the Forge) and a credential: `ant auth login` or ANTHROPIC_API_KEY. For the copilot you can also put ANTHROPIC_API_KEY=... in E:\agent-forge\.env.

## Where things are
- projects\<name>\agent.json - the config; context\docs - company documents; traces\ - one JSONL per run; logs\audit.log - every tool call; releases\ - frozen versions; audit\changes.jsonl - change log.
- copilot\ - this assistant: kb (built-in knowledge), context\docs (indexed copies), logs (masked chat log), settings.json.
