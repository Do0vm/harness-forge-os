"""A tiny MCP server (stdio, standard library only) so you can test MCP end to end.

Run by the harness when agent.json has:
  {"name": "hello", "enabled": true, "transport": "stdio", "command": "python", "args": ["mcp/hello_server.py"]}

Tools: utc_time, word_count, office_hours.  Replace with your own, or point the
harness at any real MCP server (npx/uvx/docker) - pin its version.
"""
import json, sys, time

TOOLS = [
    {"name": "utc_time", "description": "Current UTC date and time.",
     "inputSchema": {"type": "object", "properties": {}}},
    {"name": "word_count", "description": "Count the words and characters in a piece of text.",
     "inputSchema": {"type": "object", "properties": {"text": {"type": "string"}}, "required": ["text"]}},
    {"name": "office_hours", "description": "Opening hours of the support office for a weekday.",
     "inputSchema": {"type": "object", "properties": {"day": {"type": "string", "enum": [
         "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]}}, "required": ["day"]}},
]


def call(name, args):
    if name == "utc_time":
        return time.strftime("%Y-%m-%d %H:%M:%S UTC", time.gmtime())
    if name == "word_count":
        t = str(args.get("text", ""))
        return f"{len(t.split())} words, {len(t)} characters"
    if name == "office_hours":
        d = str(args.get("day", "")).lower()
        return "closed" if d in ("saturday", "sunday") else "08:00-17:00 SAST"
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
            "capabilities": {"tools": {}}, "serverInfo": {"name": "hello", "version": "1.0.0"}}})
    elif method == "tools/list":
        send({"jsonrpc": "2.0", "id": rid, "result": {"tools": TOOLS}})
    elif method == "tools/call":
        p = req.get("params", {})
        try:
            send({"jsonrpc": "2.0", "id": rid, "result": {"content": [{"type": "text", "text": call(p.get("name"), p.get("arguments") or {})}]}})
        except Exception as e:
            send({"jsonrpc": "2.0", "id": rid, "result": {"content": [{"type": "text", "text": str(e)}], "isError": True}})
    elif method == "ping":
        send({"jsonrpc": "2.0", "id": rid, "result": {}})
    else:
        send({"jsonrpc": "2.0", "id": rid, "error": {"code": -32601, "message": f"method not found: {method}"}})
