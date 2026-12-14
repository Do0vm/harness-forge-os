---
title: AB-100 Agentic AI Business Solutions Architect - study map
owner: forge-copilot
updated: 2026-12-14
tags: ab-100, exam, microsoft, certification, study, learning path
---
# AB-100 study map

AB-100 is Microsoft's exam "Agentic AI Business Solutions Architect". The Microsoft Learn path "Architect agentic AI business solutions" (11 modules) prepares for it. This copilot is not affiliated with Microsoft; the official study guide is the source of truth and its skill weights can change.

Official pages (check before you book):
- Study guide: https://learn.microsoft.com/en-us/credentials/certifications/resources/study-guides/ab-100
- Exam page: https://learn.microsoft.com/en-us/credentials/certifications/exams/ab-100/
- Learning path: https://learn.microsoft.com/en-us/training/paths/architect-agentic-ai-business-solutions/
- Instructor-led course: https://learn.microsoft.com/en-us/training/courses/ab-100t00

What public sources said on 2026-12-14 (verify): the exam page lists skill areas such as Design AI-powered business solutions (25-30%) and Deploy AI-powered business solutions (40-45%); a third-party listing shows a "Plan" area too. The study guide's themes: multi-agent orchestrated solutions, secure and scalable cross-platform AI solutions, and a roadmap for agentic-first business processes. The exam launched as a beta in October 2025.

## The 11 learning-path modules and where to practise them in the Forge
| Module | Topic | Practise on |
|---|---|---|
| M1 | The AI architect's role: goals, owners, adoption | ARCHITECT -> Goals, Registry |
| M2 | Requirements and grounding data (accuracy, relevance, timeliness, cleanliness, availability) | DATA (grounding quality), RAG |
| M3 | AI strategy: lifecycle, prompt standards, business roles, regulation | INSTRUCTIONS (prompt standard + library), ARCHITECT -> Registry, Regulation |
| M4 | Costs and benefits: build / buy / extend, TCO, ROI, model router | ARCHITECT -> Build-buy-extend, MODEL -> router |
| M5 | Design the agent: goals, triggers, instructions, knowledge, actions, fallback | ARCHITECT -> Goals + triggers, TOOLS, PERMISSIONS |
| M6 | Extensibility: custom tools, MCP connectors, skills, subagents | TOOLS, MCP SERVERS, SKILLS, SUBAGENTS |
| M7 | Prebuilt agents: start from a template, configure, measure | TEMPLATES |
| M8 | Monitor and tune: 5 monitoring layers, SLOs, ops review | MODEL CONTROLS -> monitoring |
| M9 | Test the solution: test plan, test types, results log | EVALS, SECURITY -> red team |
| M10 | ALM: Dev -> Test -> Pre-prod -> Prod, gates, rollback | ALM - RELEASES |
| M11 | Responsible AI, security, governance: registry, identity, audit, RAI review | ARCHITECT -> Regulation + RAI, GOVERNANCE, SECURITY |

## Recurring exam-style decisions (from the user's notes)
- Extend Copilot for simple retrieval/summarization and productivity-only context; build a custom agent for complex multi-step workflows and high-volume automation.
- Architects enforce and document: data access controls, guardrails for actions and tool invocation, monitoring criteria, privacy boundaries. Built-in responsible AI capabilities in Copilot Studio and Dynamics 365 copilots reduce the need for custom safeguards.
- Prompt library: four pillars (clarity, context, constraints, output format) and four patterns (instruction+context+output, few-shot, role prompting, multi-step).
- Data for AI: centralize, normalize, semantic indexing, multiple access paths, governance early (Purview: access policies, sensitivity labels, lineage, quality rules), keep data authoritative and current.
- Orchestration patterns: sequential, concurrent, group chat, handoff, magentic.

## Study method that works
1. Read one module. 2. Do the matching Forge page on a test project until its checks pass. 3. Explain it back in one paragraph to the copilot and ask it to find gaps. 4. Practice questions from Microsoft's official practice assessment if one is offered for AB-100.
