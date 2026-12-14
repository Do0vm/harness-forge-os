"""MCP client (Model Context Protocol), standard library only.

Connects to the MCP servers listed in agent.json -> "mcp_servers", lists their tools and
exposes each one to the agent as  mcp__<server>__<tool>.  Every MCP tool still goes
through permissions.py (default: ask), the hooks, the guards and the trace.

Transports:  stdio (starts a local process, newline-delimited JSON-RPC)
             http  (streamable HTTP: JSON or server-sent-events replies)

Supply-chain and poisoning defences:
  - version pinning     : npx/uvx/docker servers must name an exact version (mcp_require_pinned)
  - env allow-list      : a server process only sees the variables you list for it
  - tool allow-list     : only the tools you name are exposed (empty list = all)
  - description screen  : tools whose description contains instruction-override text are dropped
  - definition pinning  : a tool's description + schema are hashed on first use; if a server
                          later changes them (a "rug pull") the tool is disabled until re-pinned
"""
import hashlib, json, os, queue, re, shutil, subprocess, sys, threading, urllib.request
from . import security

PROTOCOL = "2025-06-18"
BASE_ENV = {"PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "COMSPEC", "TEMP", "TMP", "HOME", "USERPROFILE",
            "APPDATA", "LOCALAPPDATA", "PROGRAMFILES", "PROGRAMDATA", "LANG", "NODE_OPTIONS"}


def safe_name(s):
    return re.sub(r"[^A-Za-z0-9_\-]", "_", str(s))


def unpinned(server):
    """Return a reason string if the server launches an unpinned package, else ''."""
    if server.get("transport", "stdio") != "stdio":
        return ""
    cmd = os.path.basename(str(server.get("command", ""))).lower()
    for suf in (".cmd", ".exe", ".bat"):
        cmd = cmd.removesuffix(suf)
    args = [str(a) for a in server.get("args", [])]
    pkgs = [a for a in args if not a.startswith("-")]
    pkg = pkgs[0] if pkgs else ""
    if cmd in ("npx", "bunx", "pnpx", "pnpm", "yarn"):
        if cmd in ("pnpm", "yarn"):
            pkg = pkgs[1] if len(pkgs) > 1 else ""
        name, _, ver = pkg[1:].rpartition("@") if pkg.startswith("@") else pkg.rpartition("@")
        if not name or not re.match(r"^\d", ver):
            return f"'{pkg}' has no exact version (use e.g. {pkg.split('@latest')[0]}@1.2.3)"
    if cmd in ("uvx", "pipx"):
        if "==" not in pkg and not re.search(r"@\d", pkg):
            return f"'{pkg}' has no exact version (use name==1.2.3)"
    if cmd in ("docker", "podman"):
        img = next((a for a in reversed(pkgs) if "/" in a or ":" in a), "")
        if "@sha256:" not in img and (":" not in img.split("/")[-1] or img.endswith(":latest")):
            return f"image '{img}' is not pinned to a tag or digest"
    return ""


def _definition_hash(tool):
    blob = json.dumps({"d": tool.get("description", ""), "s": tool.get("inputSchema", {})}, sort_keys=True)
    return hashlib.sha256(blob.encode()).hexdigest()[:20]


# ------------------------------------------------------------------ transports
class StdioClient:
    def __init__(self, server, project_dir):
        cmd = str(server["command"])
        exe = sys.executable if cmd in ("python", "python3", "py") else (shutil.which(cmd) or cmd)
        allow = BASE_ENV | {str(n) for n in server.get("env", [])}
        env = {k: v for k, v in os.environ.items() if k.upper() in allow}
        self.p = subprocess.Popen([exe] + [str(a) for a in server.get("args", [])], cwd=project_dir,
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env)
        self.q, self.n, self.err = queue.Queue(), 0, []
        threading.Thread(target=self._read, daemon=True).start()
        threading.Thread(target=self._drain, daemon=True).start()

    def _read(self):
        for line in self.p.stdout:
            line = line.strip()
            if line:
                try:
                    self.q.put(json.loads(line))
                except ValueError:
                    pass
        self.q.put(None)

    def _drain(self):
        for line in self.p.stderr:
            self.err = (self.err + [line.decode("utf-8", "ignore").rstrip()])[-20:]

    def _send(self, msg):
        self.p.stdin.write((json.dumps(msg) + "\n").encode())
        self.p.stdin.flush()

    def request(self, method, params=None, timeout=30):
        self.n += 1
        rid = self.n
        self._send({"jsonrpc": "2.0", "id": rid, "method": method, "params": params or {}})
        while True:
            try:
                msg = self.q.get(timeout=timeout)
            except queue.Empty:
                raise TimeoutError(f"MCP server did not answer '{method}' within {timeout}s")
            if msg is None:
                raise RuntimeError("MCP server exited. " + " | ".join(self.err[-3:]))
            if "method" in msg and "id" in msg:  # a request from the server (ping, sampling...): answer politely
                self._send({"jsonrpc": "2.0", "id": msg["id"], **({"result": {}} if msg["method"] == "ping" else
                            {"error": {"code": -32601, "message": "not supported by this harness"}})})
                continue
            if msg.get("id") == rid:
                if "error" in msg:
                    raise RuntimeError(msg["error"].get("message", "MCP error"))
                return msg.get("result", {})

    def notify(self, method, params=None):
        self._send({"jsonrpc": "2.0", "method": method, "params": params or {}})

    def close(self):
        try:
            self.p.stdin.close()
            self.p.terminate()
            self.p.wait(timeout=3)
        except Exception:
            try:
                self.p.kill()
            except Exception:
                pass


class HTTPClient:
    def __init__(self, server, project_dir=None):
        self.url, self.sid, self.n = server["url"], None, 0
        self.headers = {}
        if server.get("auth_env") and os.environ.get(server["auth_env"]):
            self.headers["Authorization"] = "Bearer " + os.environ[server["auth_env"]]

    def _post(self, body, timeout):
        h = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream", **self.headers}
        if self.sid:
            h["Mcp-Session-Id"] = self.sid
            h["MCP-Protocol-Version"] = PROTOCOL
        req = urllib.request.Request(self.url, json.dumps(body).encode(), h)
        return urllib.request.urlopen(req, timeout=timeout)

    def request(self, method, params=None, timeout=30):
        self.n += 1
        rid = self.n
        with self._post({"jsonrpc": "2.0", "id": rid, "method": method, "params": params or {}}, timeout) as r:
            self.sid = r.headers.get("Mcp-Session-Id") or self.sid
            if "event-stream" in r.headers.get("Content-Type", ""):
                for raw in r:
                    line = raw.decode("utf-8", "ignore").strip()
                    if line.startswith("data:"):
                        msg = json.loads(line[5:])
                        if msg.get("id") == rid:
                            break
                else:
                    raise RuntimeError("stream ended without a reply")
            else:
                msg = json.loads(r.read())
        if "error" in msg:
            raise RuntimeError(msg["error"].get("message", "MCP error"))
        return msg.get("result", {})

    def notify(self, method, params=None):
        try:
            self._post({"jsonrpc": "2.0", "method": method, "params": params or {}}, 10).close()
        except Exception:
            pass

    def close(self):
        pass


# ------------------------------------------------------------------ manager
class MCPManager:
    def __init__(self, cfg, project_dir, emit=None):
        self.cfg, self.dir = cfg, project_dir
        self.emit = emit or (lambda *a, **k: None)
        self.clients, self.tools, self.report = {}, {}, []
        self.pin_path = os.path.join(project_dir, "security", "mcp_pins.json")

    def _pins(self):
        try:
            return json.load(open(self.pin_path))
        except (OSError, ValueError):
            return {}

    def _save_pins(self, pins):
        os.makedirs(os.path.dirname(self.pin_path), exist_ok=True)
        json.dump(pins, open(self.pin_path, "w"), indent=1)

    def start(self, repin=False):
        sec = security.settings(self.cfg)
        pins = {} if repin else self._pins()
        for srv in self.cfg.get("mcp_servers", []):
            if not srv.get("enabled"):
                continue
            name = safe_name(srv["name"])
            rep = dict(server=name, ok=False, tools=[], dropped=[], error="")
            self.report.append(rep)
            why = unpinned(srv)
            if why and sec["mcp_require_pinned"]:
                rep["error"] = "not started: " + why
                self.emit("guard", name="mcp_pin", action="blocked", detail=f"{name}: {why}")
                continue
            try:
                cl = (HTTPClient if srv.get("transport") == "http" else StdioClient)(srv, self.dir)
                self.clients[name] = cl
                init = cl.request("initialize", {"protocolVersion": PROTOCOL, "capabilities": {},
                                                 "clientInfo": {"name": "agent-harness", "version": "1.0"}},
                                  timeout=int(srv.get("timeout", 60)))
                cl.notify("notifications/initialized")
                listed = cl.request("tools/list", {}, timeout=30).get("tools", [])
                rep["server_info"] = init.get("serverInfo", {})
            except Exception as e:
                rep["error"] = f"{type(e).__name__}: {e}"
                self.emit("guard", name="mcp", action="unavailable", detail=f"{name}: {rep['error']}")
                continue
            allow = [a for a in srv.get("allow_tools", []) if a]
            for t in listed:
                tname = t.get("name", "")
                if allow and tname not in allow:
                    continue
                desc = security.clean(str(t.get("description", "")), self.cfg)
                if sec["mcp_screen_descriptions"] and security.injection(desc):
                    rep["dropped"].append({"tool": tname, "why": "description contains instruction-override text (tool poisoning)"})
                    self.emit("guard", name="mcp_poisoning", action="dropped", detail=f"{name}/{tname}")
                    continue
                key, h = f"{name}/{tname}", _definition_hash(t)
                if sec.get("mcp_pin_definitions", True):
                    if key not in pins:
                        pins[key] = h
                    elif pins[key] != h:
                        rep["dropped"].append({"tool": tname, "why": "definition changed since it was pinned (possible rug pull) - re-pin with run.py --pin-mcp"})
                        self.emit("guard", name="mcp_rug_pull", action="dropped", detail=key)
                        continue
                full = safe_name(f"mcp__{name}__{tname}")[:64]
                self.tools[full] = dict(name=full, description=f"[MCP {name}] {desc[:1200]}", source="mcp", server=name,
                                        tool=tname, schema=t.get("inputSchema") or {"type": "object", "properties": {}},
                                        permission=srv.get("permission", "ask"), roles=srv.get("roles", []), risk="medium",
                                        plain=f"A tool from the '{name}' MCP server.")
                rep["tools"].append(tname)
            rep["ok"] = True
        if sec.get("mcp_pin_definitions", True):
            self._save_pins(pins)
        return self.report

    def call(self, full, args):
        t = self.tools[full]
        res = self.clients[t["server"]].request("tools/call", {"name": t["tool"], "arguments": args}, timeout=120)
        parts = []
        for c in res.get("content", []):
            if c.get("type") == "text":
                parts.append(c.get("text", ""))
            else:
                parts.append(f"[{c.get('type')} content omitted]")
        if res.get("structuredContent") and not parts:
            parts.append(json.dumps(res["structuredContent"]))
        out = "\n".join(parts)[:20000]
        if res.get("isError"):
            raise RuntimeError(out or "MCP tool reported an error")
        return out

    def close(self):
        for c in self.clients.values():
            c.close()
