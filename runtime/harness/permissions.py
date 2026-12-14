"""Permissions are enforced HERE, in code, at the tool boundary.
The prompt can ask the model to behave; only this file can stop it.

Every tool call gets one decision:
  allow   : runs straight away
  ask     : a human must approve first
  deny    : never runs, the model is told why
  invalid : the input does not match the tool's schema - the model may fix it and retry
Checks, in order: registered? -> policy -> caller's role -> input schema -> scope & attack checks -> conditions.
Conditions look at the arguments (for example amount > 200 -> deny) and can only make a tool stricter.
"""
import fnmatch, json, os, re, shlex
from urllib.parse import urlparse
from . import security

EGRESS = {"http_get", "webhook_post"}          # tools that send data out of the building
READ_DENY = [".env", ".env.*", "*.pem", "*.key", "*.pfx", "*.p12", "id_rsa*", "id_ed25519*", "*.kdbx", "credentials*", "secrets*"]


def decide(cfg, project_dir, name, args, role=None):
    tools = {t["name"]: t for t in cfg.get("tools", [])}
    g = cfg.get("guards", {})
    if name not in tools or tools[name].get("permission") == "off":
        mode = g.get("unknown_tools", "deny")
        return (mode if mode in ("ask", "deny") else "deny"), f"'{name}' is not a registered tool"
    t = tools[name]
    level = t.get("permission", "ask")
    if level == "deny":
        return "deny", "policy says this tool is never allowed"
    roles = [r.strip() for r in t.get("roles") or [] if r.strip()]
    if roles and role not in roles:  # per-user-role permissions: the caller's identity matters
        return "deny", f"role '{role}' may not use this tool (allowed: {', '.join(roles)})"
    err = security.validate(t.get("schema"), args, cfg)
    if err:
        return "invalid", err
    reason = scope_violation(cfg, project_dir, t, args or {})
    if reason:
        return "deny", reason
    lvl, why = condition_level(t, args or {})
    if lvl and RANK[lvl] > RANK.get(level, 1):
        return lvl, why
    return level, ""


RANK = {"allow": 0, "ask": 1, "deny": 2}
COND_OPS = (">", ">=", "<", "<=", "==", "!=", "contains", "matches")


def _arg(args, path):
    cur = args
    for part in str(path or "").split("."):
        if isinstance(cur, dict) and part in cur:
            cur = cur[part]
        else:
            return None
    return cur


def condition_hit(c, args):
    v = _arg(args, c.get("field"))
    if v is None:
        return False
    op, want = c.get("op", ">"), c.get("value")
    if op in (">", ">=", "<", "<="):
        try:
            a, b = float(v), float(want)
        except (TypeError, ValueError):
            return False
        return {">": a > b, ">=": a >= b, "<": a < b, "<=": a <= b}[op]
    a, b = str(v).lower(), str(want).lower()
    if op == "==":
        return a == b
    if op == "!=":
        return a != b
    if op == "contains":
        return b in a
    if op == "matches":
        try:
            return bool(re.search(str(want), str(v), re.I))
        except re.error:
            return False
    return False


def condition_level(tool, args):
    """The strictest matching condition: -> (level, reason) or (None, '')."""
    best, why = None, ""
    for c in tool.get("conditions") or []:
        then = c.get("then", "ask")
        if then in RANK and c.get("op") in COND_OPS and condition_hit(c, args) and (best is None or RANK[then] > RANK[best]):
            best = then
            why = c.get("why") or f"condition: {c.get('field')} {c.get('op')} {c.get('value')}"
    return best, why


def _inside(base, path):
    base = os.path.realpath(base)
    target = os.path.realpath(os.path.join(base, path))
    return target == base or target.startswith(base + os.sep)


def _outbound_secret(args):
    blob = json.dumps(args, default=str)
    return bool(security.SECRET.search(blob)) or any(v in blob for v in security.secret_values())


def scope_violation(cfg, project_dir, tool, args):
    s = cfg.get("scopes", {})
    sec = security.settings(cfg)
    kind = tool.get("builtin") or tool["name"]
    if kind in ("read_file", "write_file", "list_dir"):
        ws = os.path.join(project_dir, s.get("workspace", "workspace"))
        p = str(args.get("path", "."))
        if "\x00" in p:
            return "null byte in path"
        if not _inside(ws, p):
            return f"path '{p}' is outside the workspace folder"
        base = os.path.basename(p.replace("\\", "/")).lower()
        if kind != "list_dir" and any(fnmatch.fnmatch(base, pat) for pat in READ_DENY):
            return f"'{base}' looks like a secrets / key file - blocked"
        if kind == "write_file":
            full = os.path.join(ws, p)
            err = security.write_check(p, args.get("content", ""), os.path.exists(full), cfg)
            if err:
                return err
    if kind == "http_get":
        url = str(args.get("url", ""))
        err = security.url_check(url, cfg)
        if err:
            return err
        if len(urlparse(url).query) > 512:
            return "very long query string - looks like data being smuggled out in a URL"
    if kind in EGRESS or tool.get("source") == "mcp":
        if sec["exfil_guard"] and _outbound_secret(args):
            return "outgoing data contains something that looks like a secret - blocked"
    if kind == "run_command":
        cmd = str(args.get("command", "")).strip()
        err = security.command_check(cmd, cfg)
        if err:
            return err
        allowed = s.get("commands", [])
        if not any(cmd == a or cmd.startswith(a + " ") for a in allowed):
            return f"command '{cmd[:40]}' is not on the allow-list"
        try:
            shlex.split(cmd)
        except ValueError:
            return "command could not be parsed"
    if kind == "sql_query":
        err = security.sql_check(str(args.get("sql", "")), cfg)
        if err:
            return err
    return ""
