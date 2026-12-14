"""MCP knowledge server (stdio, standard library only): the project's governed company knowledge as
MCP tools, so other assistants (Claude Code, Claude Desktop, another agent) use the SAME data with the
SAME rules - sensitivity labels, per-role access, stale/superseded documents withheld, quarantine.

Register it in a client, for example .mcp.json / claude_desktop_config.json:
  {"mcpServers": {"knowledge": {"command": "python", "args": ["mcp/knowledge_server.py"],
                                "env": {"KNOWLEDGE_ROLE": "viewer"}}}}

Tools: search_knowledge, get_catalog, lookup_component.  Read-only.
"""
import json, os, sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
from harness import data, infra, rag, security  # noqa: E402

ROLE = os.environ.get("KNOWLEDGE_ROLE", "viewer")
CFG = json.load(open(os.path.join(HERE, "agent.json"), encoding="utf-8"))

TOOLS = [
    {"name": "search_knowledge", "description": "Search the company's governed documents (and infrastructure map). Returns passages with source, owner, update date and whether the source is authoritative.",
     "inputSchema": {"type": "object", "properties": {"query": {"type": "string"}, "top_k": {"type": "integer", "minimum": 1, "maximum": 10}},
                     "required": ["query"], "additionalProperties": False}},
    {"name": "get_catalog", "description": "List the data sources behind this knowledge: owner, freshness, sensitivity label and how each is reached.",
     "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False}},
    {"name": "lookup_component", "description": "Look up a service, database or queue in the infrastructure map: owner, tier, runbook, dependencies.",
     "inputSchema": {"type": "object", "properties": {"name": {"type": "string"}}, "required": ["name"], "additionalProperties": False}},
]


def call(name, args):
    if name == "search_knowledge":
        q = security.clean(str(args.get("query", "")), CFG)[:500]
        hits = rag.search(HERE, CFG, q, top_k=max(1, min(int(args.get("top_k", 5)), 10)), role=ROLE, audience="cloud")
        if not hits:
            return "No matching documents you are allowed to see."
        return "\n\n".join(f"[{h['source']} | updated {h['updated'] or 'unknown'} | owner {h['owner'] or 'unknown'}"
                           f"{' | AUTHORITATIVE' if h['authoritative'] else ''} | label {h['cls']}]\n{h['text']}" for h in hits)
    if name == "get_catalog":
        c = data.catalog(HERE, CFG)
        lim = min(rag.role_limit(CFG, ROLE), rag.model_limit(CFG, "cloud"))
        rows = [f"{s['kind']:<9} {s['name']:<32} owner={s['owner'] or '-'}  {s['freshness']}  label={s['label']}"
                for s in c["sources"] if rag.class_rank(s.get("label", "internal")) <= lim]
        return "\n".join(rows) or "No sources."
    if name == "lookup_component":
        return json.dumps(infra.lookup(infra.load_graph(HERE), str(args.get("name", ""))), ensure_ascii=False)
    raise ValueError(f"unknown tool {name}")


def send(msg):
    sys.stdout.write(json.dumps(msg) + "\n")
    sys.stdout.flush()


for line in sys.stdin:
    try:
        req = json.loads(line)
    except ValueError:
        continue
    rid, method = req.get("id"), req.get("method")
    if rid is None:  # notification
        continue
    if method == "initialize":
        send({"jsonrpc": "2.0", "id": rid, "result": {
            "protocolVersion": req.get("params", {}).get("protocolVersion", "2025-06-18"),
            "capabilities": {"tools": {}}, "serverInfo": {"name": "knowledge", "version": "1.0.0"}}})
    elif method == "tools/list":
        send({"jsonrpc": "2.0", "id": rid, "result": {"tools": TOOLS}})
    elif method == "tools/call":
        p = req.get("params", {})
        try:
            text = security.redact_secrets(call(p.get("name"), p.get("arguments") or {}))
            send({"jsonrpc": "2.0", "id": rid, "result": {"content": [{"type": "text", "text": text}]}})
        except Exception as e:
            send({"jsonrpc": "2.0", "id": rid, "result": {"content": [{"type": "text", "text": f"{type(e).__name__}: {e}"}], "isError": True}})
    elif method == "ping":
        send({"jsonrpc": "2.0", "id": rid, "result": {}})
    else:
        send({"jsonrpc": "2.0", "id": rid, "error": {"code": -32601, "message": f"method not found: {method}"}})
