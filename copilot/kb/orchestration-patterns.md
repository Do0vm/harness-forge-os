---
title: Multi-agent orchestration patterns
owner: forge-copilot
updated: 2026-12-14
tags: orchestration, multi-agent, sequential, concurrent, group chat, handoff, magentic, ab-100
---
# Multi-agent orchestration patterns

Microsoft's agent orchestration guidance (Semantic Kernel / Microsoft Agent Framework, and the AB-100 learning material) names these patterns. The user's diagrams in Desktop\AI show four of them.

## Sequential (pipeline) - diagram "input-flow-chart"
Input -> Agent 1 (e.g. summarizer) -> Agent 2 (e.g. translator) -> Agent 3 (e.g. QA) -> result. Each agent's output is the next one's input.
Use when: steps have a fixed order and each depends on the previous one. Risk: an early mistake flows through; add checks between steps.

## Concurrent (fan-out / fan-in) - diagram "concurrent-orchestration"
A distributor sends the same task to several agents at once (Agent A, B, C); a final agent (Agent 3) combines their answers.
Use when: independent viewpoints or sub-tasks can run in parallel (e.g. legal, finance and tech review of one contract). Risk: cost multiplies; the aggregator must resolve conflicts.

## Group chat (orchestrator / manager) - diagram "group-chat-orchestration"
A central orchestrator (chat manager) decides who speaks next; agents talk only through it.
Use when: a discussion or review benefits from several specialists and a moderator, including a human in the loop. Risk: long, expensive conversations; set a turn limit and a termination rule.

## Handoff (dynamic delegation) - diagram "handoff-orchestration"
Agents pass control to each other directly (the mesh of dashed arrows): whoever is best placed takes over, e.g. triage -> billing -> refunds.
Use when: the right specialist is only known during the conversation. Risk: loops between agents; cap handoffs and log every transfer.

## Magentic (planner-led)
A manager agent builds and updates a plan (task ledger) and assigns steps to specialist agents. Use for open-ended, complex tasks; costs the most.

## Choosing
- Fixed steps -> sequential. Independent parallel work -> concurrent. Debate/review -> group chat. Unknown specialist -> handoff. Open-ended research -> magentic.
- Start with ONE agent with good tools. Add agents only when one agent's instructions or tool list get too big or need different permissions.

## In the Forge
- Subagents (SUBAGENTS page, `delegate` tool, depth 1) = an orchestrator calling specialists, each with its own tools and permissions.
- The make_router template routes requests to different scenarios (a handoff/routing shape).
- Every delegated call is traced and permission-checked like a tool call; guards (max turns, max tool calls, max cost) cap runaway multi-agent loops.
