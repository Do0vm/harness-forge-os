"""Harness Forge OS - local server. Python standard library only.
Run:  python server.py      then open http://localhost:8820
Binds to 127.0.0.1 only: nothing on your network can reach it."""
import glob, json, math, os, re, subprocess, sys, threading, time, urllib.request, uuid, webbrowser
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

ROOT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ROOT)
PYLIB = os.path.join(ROOT, "pylib")  # packages installed for the Forge on E: (the Claude SDK) - appended, so system packages win
if os.path.isdir(PYLIB):
    sys.path.append(PYLIB)
from forge import generator as gen          # noqa: E402
from forge.templates import TEMPLATES, CATEGORIES, BUILTINS, ARCH_INFO, RACI_ROLES, SECURITY, upgrade, data_cfg, clean_controls  # noqa: E402
from harness import rag, infra, security as hsec, tools as htools, docmeta, data as hdata, privacy as hpriv, monitor as hmon  # noqa: E402  (runtime, put on sys.path by the generator)
from harness import architect as harch, alm as halm, router as hrouter  # noqa: E402
from forge import copilot as cop  # noqa: E402
from forge import train as ftrain
from forge import webimport as fweb  # noqa: E402  (v6 TRAIN: industry knowledge packs + datasets)
LIBRARY = os.path.join(ROOT, "library", "prompts.json")  # the prompt library is shared by every project in this Forge
PULLS = {}

PORT = int(os.environ.get("FORGE_PORT", "8820"))
WEB = os.path.join(ROOT, "web")
SESSIONS = {}
MIME = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
        ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon"}


def ollama_status():
    host = os.environ.get("OLLAMA_HOST", "http://127.0.0.1:11434")
    if not host.startswith("http"):
        host = "http://" + host
    try:
        with urllib.request.urlopen(host.rstrip("/") + "/api/tags", timeout=1.5) as r:
            return True, [m["name"] for m in json.loads(r.read()).get("models", [])]
    except Exception:
        return False, []


def has_anthropic():
    try:
        import importlib.util
        return importlib.util.find_spec("anthropic") is not None
    except Exception:
        return False


def load_cfg(name):
    p = os.path.join(gen.project_dir(name), "agent.json")
    with open(p, encoding="utf-8") as f:
        return upgrade(json.load(f))


def env_status(d, cfg):
    """Which variables are set - booleans only, values never leave this function."""
    filled = set()
    p = os.path.join(d, ".env")
    if os.path.exists(p):
        for line in open(p, encoding="utf-8", errors="ignore"):
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                if v.strip():
                    filled.add(k.strip())
    return {e["name"]: bool(os.environ.get(e["name"])) or e["name"] in filled for e in cfg.get("env", [])}


def pca3(vecs):
    """Top-3 principal components via the small Gram matrix (n x n), pure Python."""
    n, dim = len(vecs), len(vecs[0])
    mean = [sum(c) / n for c in zip(*vecs)]
    X = [[a - m for a, m in zip(v, mean)] for v in vecs]
    G = [[0.0] * n for _ in range(n)]
    for i in range(n):
        for j in range(i, n):
            G[i][j] = G[j][i] = sum(a * b for a, b in zip(X[i], X[j]))
    total = sum(G[i][i] for i in range(n)) or 1.0
    comps, lams = [], []
    for k in range(min(3, n)):
        u = [1.0 / (i + 1 + k) for i in range(n)]
        lam = 0.0
        for _ in range(120):
            v = [sum(G[i][j] * u[j] for j in range(n)) for i in range(n)]
            for c in comps:
                d = sum(a * b for a, b in zip(v, c))
                v = [a - d * b for a, b in zip(v, c)]
            lam = math.sqrt(sum(a * a for a in v)) or 1e-12
            u = [a / lam for a in v]
        comps.append(u)
        lams.append(lam)
    W = [[sum(X[j][i] * u[j] for j in range(n)) / math.sqrt(l or 1e-12) for i in range(dim)] for u, l in zip(comps, lams)]
    while len(W) < 3:
        W.append([0.0] * dim)
        lams.append(0.0)
    coords = [[sum(a * b for a, b in zip(x, w)) for w in W] for x in X]
    scale = max((abs(c) for row in coords for c in row), default=1.0) or 1.0
    return mean, W, scale, [[c / scale for c in row] for row in coords], [l / total for l in lams]


def rag_points(d, cfg, query=None):
    idx = rag.load_index(d)
    if not idx or not idx["chunks"] or idx["meta"].get("embedder") != rag.embedder_key(cfg):
        return {"points": [], "note": "build the index first (with the current embedder)"}
    classes = rag.load_classes(d)
    ch = [dict(c, cls=classes.get(c["source"], "internal")) if c["source"] != "infra-map" else c for c in idx["chunks"]]
    lim = rag.class_rank(rag.settings(cfg)["max_class"])
    mean, W, scale, coords, var = pca3([c["v"] for c in ch])
    pts = [dict(id=c["id"], source=c["source"], cls=c["cls"], heading=c.get("heading", ""), text=c["text"][:220],
                inj=bool(hsec.injection(c["text"])), blocked=rag.class_rank(c["cls"]) > lim, x=p[0], y=p[1], z=p[2]) for c, p in zip(ch, coords)]
    out = {"points": pts, "explained": var, "dims": idx["meta"]["dims"], "embedder": idx["meta"]["embedder"]}
    if query:
        qv = rag.embed([query], cfg, "query")[0]
        out["query"] = [sum((a - m) * w for a, m, w in zip(qv, mean, row)) / scale for row in W]
        out["sims"] = {c["id"]: round(rag.cosine(qv, c["v"]), 4) for c in ch}
    return out


def tmpl_category(cfg):
    t = next((x for x in TEMPLATES if x["id"] == cfg.get("template")), None)
    return t["category"] if t else ""


def architect_view(name):
    d = gen.project_dir(name)
    cfg = load_cfg(name)
    r = harch.report(d, cfg, tmpl_category(cfg))
    envs = halm.environments(d)
    rels = halm.releases(d)
    ev = halm.evidence(d, cfg)
    gates = {"test": dict(subject="working copy", checks=halm.gate_checks(cfg, ev, "test", note="(written when you release)"))}
    for tgt in ("preprod", "prod"):
        src = halm.ENVS[halm.ENVS.index(tgt) - 1]
        if envs.get(src):
            m = halm.manifest(d, envs[src])
            rc = halm.release_cfg(d, m["version"], cfg)
            gates[tgt] = dict(subject=m["version"], checks=halm.gate_checks(rc, m["evidence"], tgt, rel=m, by="", has_prev=len(rels) > 1))
    for m in rels:
        m["verified"] = halm.verify_release(d, m["version"])[0]
        m.pop("files", None)
    r.update(releases=rels, gates=gates, evidence=ev, changes=halm.read_changes(d, 80)[::-1],
             next_versions={k: halm.next_version(d, k) for k in ("patch", "minor", "major")}, env_labels=halm.ENV_LABEL)
    return r


def load_library():
    try:
        return json.load(open(LIBRARY, encoding="utf-8"))
    except (OSError, ValueError):
        return []


def save_library(items):
    os.makedirs(os.path.dirname(LIBRARY), exist_ok=True)
    json.dump(items, open(LIBRARY, "w", encoding="utf-8"), indent=1, ensure_ascii=False)


def run_env(**extra):
    """Environment for project runs: the Forge's pylib (Claude SDK on E:) is added to PYTHONPATH."""
    env = dict(os.environ, PYTHONIOENCODING="utf-8", **extra)
    if os.path.isdir(PYLIB):
        env["PYTHONPATH"] = os.pathsep.join(x for x in (env.get("PYTHONPATH", ""), PYLIB) if x)
    return env


def save_existing(cfg, actor):
    """Same validation + generation + change log as POST /api/project for an existing project."""
    cfg["name"] = gen.slug(cfg.get("name", "agent"))
    cfg["data"] = data_cfg(cfg.get("data"))
    clean_controls(cfg)
    old_p = os.path.join(gen.project_dir(cfg["name"]), "agent.json")
    old = json.load(open(old_p, encoding="utf-8"))
    d = gen.write_project(cfg, {}, "", infra=None, classes=None)
    saved = json.load(open(os.path.join(d, "agent.json"), encoding="utf-8"))
    paths = halm.diff_paths(old, saved)
    if paths:
        halm.record_change(d, actor, "edit", paths=paths, before=halm.cfg_hash(old), after=halm.cfg_hash(saved))
    return d, paths


def run_tool(d, args, timeout=180):
    env = run_env()
    return subprocess.run([sys.executable, "run.py"] + args, cwd=d, capture_output=True, text=True, encoding="utf-8",
                          errors="replace", timeout=timeout, env=env)


def tagged(stdout, tag):
    for line in stdout.splitlines():
        if line.startswith(tag + " "):
            return json.loads(line[len(tag) + 1:])
    return None


def pull_model(model):
    host = os.environ.get("OLLAMA_HOST", "http://127.0.0.1:11434")
    host = (host if host.startswith("http") else "http://" + host).rstrip("/")
    PULLS[model] = "pulling"
    try:
        req = urllib.request.Request(host + "/api/pull", json.dumps({"model": model, "stream": False}).encode(),
                                     {"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=3600) as r:
            PULLS[model] = "done" if json.loads(r.read()).get("status") == "success" else "unknown"
    except Exception as e:
        PULLS[model] = f"error: {e}"


def studio_info():
    """Forge Studio (code graph + 3D architecture + model switcher) lives next to the Forge; this is how the two find each other."""
    d = os.environ.get("FORGE_STUDIO_DIR") or os.path.join(os.path.dirname(ROOT), "forge-studio")
    url = os.environ.get("FORGE_STUDIO_URL", "http://127.0.0.1:8830")
    up = False
    try:
        with urllib.request.urlopen(url + "/api/ping", timeout=1) as r:
            up = r.status == 200
    except Exception:
        pass
    return {"dir": d, "found": os.path.isfile(os.path.join(d, "launch.pyw")), "url": url, "running": up,
            "projects_dir": gen.PROJECTS, "forge_dir": ROOT}


def list_projects():
    out = []
    for p in sorted(glob.glob(os.path.join(gen.PROJECTS, "*", "agent.json")), key=os.path.getmtime, reverse=True):
        try:
            cfg = json.load(open(p, encoding="utf-8"))
        except ValueError:
            continue
        d = os.path.dirname(p)
        out.append({"name": cfg.get("name"), "slug": os.path.basename(d), "template": cfg.get("template"),
                    "provider": cfg.get("model", {}).get("provider"), "updated": os.path.getmtime(p),
                    "traces": len(glob.glob(os.path.join(d, "traces", "*.jsonl")))})
    return out


def read_trace(path):
    evs = []
    with open(path, encoding="utf-8") as f:
        for line in f:
            try:
                evs.append(json.loads(line))
            except ValueError:
                pass
    return evs


def list_traces():
    out = []
    for p in glob.glob(os.path.join(gen.PROJECTS, "*", "traces", "*.jsonl")):
        evs = read_trace(p)
        if not evs:
            continue
        end = next((e for e in reversed(evs) if e["kind"] == "run_end"), {})
        start = evs[0]
        out.append({"project": p.split(os.sep)[-3], "run": os.path.basename(p)[:-6], "ts": start.get("ts"),
                    "task": start.get("task", "")[:120], "provider": start.get("provider"), "model": start.get("model"),
                    "status": end.get("status", "incomplete"), "turns": end.get("turns"), "cost": end.get("cost"),
                    "events": len(evs)})
    out.sort(key=lambda x: x["ts"] or 0, reverse=True)
    return out[:300]


# ------------------------------------------------------------- live runs
class Session:
    def __init__(self, name, args):
        self.id = uuid.uuid4().hex[:10]
        self.dir = gen.project_dir(name)
        self.events, self.log, self.done = [], [], False
        self.evals = None
        self.last_poll = time.time()
        stop = os.path.join(self.dir, "STOP")
        if os.path.exists(stop):
            os.remove(stop)
        env = run_env(PYTHONUNBUFFERED="1")
        self.proc = subprocess.Popen([sys.executable, "run.py"] + args, cwd=self.dir, stdin=subprocess.PIPE,
                                     stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8",
                                     errors="replace", env=env, bufsize=1)
        threading.Thread(target=self._pump, daemon=True).start()

    def _pump(self):
        for line in self.proc.stdout:
            line = line.rstrip("\n")
            if line.startswith("@@EV "):
                try:
                    self.events.append(json.loads(line[5:]))
                except ValueError:
                    pass
            elif line.startswith("@@EVALS "):
                self.evals = json.loads(line[8:])
            elif line.strip():
                self.log.append(line[:2000])
        self.proc.wait()
        self.done = True

    def send(self, obj):
        try:
            self.proc.stdin.write(json.dumps(obj) + "\n")
            self.proc.stdin.flush()
        except OSError:
            pass


# ------------------------------------------------------------- HTTP
class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _json(self, obj, code=200):
        body = json.dumps(obj, default=str).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"{}") if n else {}

    def _local_only(self):
        host = (self.headers.get("Host") or "").split(":")[0]
        if host not in ("localhost", "127.0.0.1"):
            self._json({"error": "local only"}, 403)
            return False
        return True

    def do_GET(self):
        if not self._local_only():
            return
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            if u.path == "/api/status":
                ok, models = ollama_status()
                return self._json({"ollama": ok, "ollama_models": models, "anthropic_sdk": has_anthropic(),
                                   "api_key": bool(os.environ.get("ANTHROPIC_API_KEY")), "python": sys.version.split()[0],
                                   "projects_dir": gen.PROJECTS})
            if u.path == "/api/copilot/status":
                return self._json(cop.status())
            if u.path == "/api/copilot/events":
                return self._json(cop.poll(q["sid"], q.get("since", 0)))
            if u.path == "/api/copilot/search":
                return self._json({"hits": cop.search(q.get("q", ""), int(q.get("k", 5)))})
            if u.path == "/api/copilot/image":  # only files that are in a configured notes folder
                f = next((x for x in cop.scan_notes() if x["kind"] == "image" and x["name"] == q.get("name")), None)
                if not f:
                    return self._json({"error": "not found"}, 404)
                data = open(os.path.join(f["dir"], f["name"]), "rb").read()
                ext = os.path.splitext(f["name"])[1].lower()
                self.send_response(200)
                self.send_header("Content-Type", {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
                                                  ".webp": "image/webp", ".bmp": "image/bmp"}.get(ext, "image/png"))
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            if u.path == "/api/train/industries":
                return self._json({"industries": ftrain.INDUSTRIES})
            if u.path == "/api/train/packs":
                return self._json({"packs": ftrain.list_packs()})
            if u.path == "/api/train/pack":
                return self._json(ftrain.get(q["name"]))
            if u.path == "/api/train/job":
                return self._json(ftrain.job(q.get("id", "")))
            if u.path == "/api/train/search":
                return self._json(ftrain.search(q["name"], q.get("q", ""), int(q.get("k", 4))))
            if u.path == "/api/train/web/staged":
                return self._json({"staged": [{k: v for k, v in r.items() if k != "text"} | {"preview": r["text"][:1500]} for r in fweb.staged(q["name"])],
                                   "render_available": fweb.playwright_ok()})
            if u.path == "/api/train/file":  # read-only view of a built file, only inside that pack's folder
                d = ftrain.pdir(q["name"])
                fp = os.path.realpath(os.path.join(d, q.get("path", "")))
                if not fp.startswith(d + os.sep) or not os.path.isfile(fp):
                    return self._json({"error": "not found"}, 404)
                return self._json({"path": q.get("path"), "text": open(fp, encoding="utf-8", errors="replace").read()[:200000]})
            if u.path == "/api/templates":
                return self._json({"templates": TEMPLATES, "categories": CATEGORIES, "builtins": BUILTINS, "auto_tools": htools.AUTO,
                                   "arch_info": ARCH_INFO, "raci_roles": RACI_ROLES, "security_defaults": SECURITY})
            if u.path == "/api/projects":
                return self._json(list_projects())
            if u.path == "/api/studio":
                return self._json(studio_info())
            if u.path == "/api/project":
                d = gen.project_dir(q["name"])
                docs = {}
                for p in glob.glob(os.path.join(d, "context", "docs", "*")):
                    docs[os.path.basename(p)] = open(p, encoding="utf-8", errors="ignore").read()
                cfg = load_cfg(q["name"])
                return self._json({"config": cfg, "docs": docs, "env_status": env_status(d, cfg),
                                   "classes": rag.load_classes(d)})
            if u.path == "/api/rag/status":
                d = gen.project_dir(q["name"])
                return self._json(rag.status(d, load_cfg(q["name"])))
            if u.path == "/api/rag/chunks":
                d = gen.project_dir(q["name"])
                cfg = load_cfg(q["name"])
                lim = rag.class_rank(rag.settings(cfg)["max_class"])
                return self._json([dict(id=c["id"], source=c["source"], heading=c["heading"], cls=c["cls"], chars=len(c["text"]),
                                        text=c["text"], inj=hsec.injection(c["text"]), blocked=rag.class_rank(c["cls"]) > lim)
                                   for c in rag.chunk_docs(d, cfg)])
            if u.path == "/api/rag/points":
                d = gen.project_dir(q["name"])
                return self._json(rag_points(d, load_cfg(q["name"]), q.get("q")))
            if u.path == "/api/rag/search":
                d = gen.project_dir(q["name"])
                cfg = load_cfg(q["name"])
                t0 = time.time()
                res = rag.search(d, cfg, q["q"], top_k=int(q.get("k", 5)), all_modes=True, role=(q.get("role") or None))
                res["ms"] = int((time.time() - t0) * 1000)
                return self._json(res)
            if u.path == "/api/data":
                d = gen.project_dir(q["name"])
                cfg = load_cfg(q["name"])
                cat = hdata.catalog(d, cfg)
                roles = sorted({r for t in cfg.get("tools", []) for r in t.get("roles") or []} |
                               set((docmeta.data_settings(cfg).get("role_access") or {}).keys()))
                return self._json({"catalog": cat, "practices": hdata.practices(d, cfg, cat), "roles": roles,
                                   "grounding": harch.grounding_quality(cat, cfg),
                                   "keys": docmeta.KEYS, "defaults": docmeta.DATA_DEFAULTS, "classes": rag.CLASSES,
                                   "today": time.strftime("%Y-%m-%d")})
            if u.path == "/api/controls":
                d = gen.project_dir(q["name"])
                cfg = load_cfg(q["name"])
                return self._json({"models": hpriv.models(cfg, rag.class_rank, rag.CLASSES), "classes": rag.CLASSES,
                                   "pii_types": hpriv.PII_TYPES, "boundary": hpriv.boundary_problems(cfg),
                                   "privacy": hpriv.settings(cfg), "monitor": hmon.report(d, cfg),
                                   "index": rag.status(d, cfg), "ops": list(hmon.OPS)})
            if u.path == "/api/architect":
                return self._json(architect_view(q["name"]))
            if u.path == "/api/route":
                cfg = load_cfg(q["name"])
                m, dec = hrouter.route(cfg, q.get("q", ""), "preview")
                fb = hrouter.fallback_model(cfg)
                return self._json(dict(dec, provider=m.get("provider"), model=m.get("id"), where=hpriv.location(m.get("provider", "")),
                                       fallback=fb and f"{fb.get('provider')}/{fb.get('id')}"))
            if u.path == "/api/prompts":
                items = load_library()
                for it in items:
                    it["lint"] = harch.prompt_lint(it.get("text", ""), {})
                return self._json(items)
            if u.path == "/api/data/lineage":
                return self._json(hdata.lineage(gen.project_dir(q["name"])))
            if u.path == "/api/infra":
                d = gen.project_dir(q["name"])
                srcs = []
                for f in infra.source_files(d):
                    f["text"] = open(os.path.join(infra.infra_dir(d), f["file"]), encoding="utf-8", errors="ignore").read()
                    srcs.append(f)
                g = infra.load_graph(d) if srcs else {"nodes": {}, "edges": [], "sources": [], "quality": []}
                return self._json({"graph": g, "sources": srcs})
            if u.path == "/api/infra/blast":
                d = gen.project_dir(q["name"])
                return self._json(infra.blast_radius(infra.load_graph(d, rediscover=False), q["node"]))
            if u.path == "/api/security":
                d = gen.project_dir(q["name"])
                cfg = load_cfg(q["name"])
                ok, diff = hsec.verify(d)
                last = None
                try:
                    last = json.load(open(os.path.join(d, "security", "redteam_last.json"), encoding="utf-8"))
                except (OSError, ValueError):
                    pass
                st = hsec.settings(cfg)
                ev = {}
                try:
                    ev = {r["name"]: r for r in json.load(open(os.path.join(d, "evals", "last_results.json"), encoding="utf-8"))["results"]}
                except (OSError, ValueError, KeyError):
                    pass
                return self._json({"threats": [dict(name=n, ref=r, control=fn(cfg, st)) for n, r, fn in gen.THREATS],
                                   "verify": {"ok": ok, "diff": diff}, "redteam": last, "last_evals": ev,
                                   "evidence": gen.evidence(cfg), "egress": gen.egress(cfg),
                                   "data_practices": [dict(key=p["key"], title=p["title"], status=p["status"]) for p in hdata.practices(d, cfg)]})
            if u.path == "/api/memory":
                d = os.path.join(gen.project_dir(q["name"]), "memory")
                out = []
                for p in sorted(glob.glob(os.path.join(d, "*.json"))):
                    try:
                        out.append({"file": os.path.basename(p), "items": json.load(open(p, encoding="utf-8"))})
                    except ValueError:
                        pass
                return self._json(out)
            if u.path == "/api/ollama/pull":
                return self._json({"model": q["model"], "status": PULLS.get(q["model"], "idle")})
            if u.path == "/api/tree":
                return self._json(gen.tree(gen.project_dir(q["name"])))
            if u.path == "/api/file":
                d = os.path.realpath(gen.project_dir(q["name"]))
                p = os.path.realpath(os.path.join(d, q["path"]))
                if not p.startswith(d + os.sep) or os.path.basename(p) == ".env":
                    return self._json({"error": "not allowed"}, 403)
                return self._json({"text": open(p, encoding="utf-8", errors="replace").read(200000)})
            if u.path == "/api/zip":
                d = gen.project_dir(q["name"])
                data = gen.zip_bytes(d)
                self.send_response(200)
                self.send_header("Content-Type", "application/zip")
                self.send_header("Content-Disposition", f'attachment; filename="{os.path.basename(d)}.zip"')
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                return self.wfile.write(data)
            if u.path == "/api/traces":
                return self._json(list_traces())
            if u.path == "/api/trace":
                p = os.path.join(gen.project_dir(q["project"]), "traces", os.path.basename(q["run"]) + ".jsonl")
                return self._json(read_trace(p))
            if u.path == "/api/run/events":
                s = SESSIONS.get(q["sid"])
                if not s:
                    return self._json({"error": "no session"}, 404)
                s.last_poll = time.time()
                i = int(q.get("since", 0))
                return self._json({"events": s.events[i:], "log": s.log[-40:], "done": s.done, "evals": s.evals,
                                   "code": s.proc.returncode})
            return self._static(u.path)
        except Exception as e:
            return self._json({"error": f"{type(e).__name__}: {e}"}, 500)

    def _static(self, path):
        if path in ("/", ""):
            path = "/index.html"
        p = os.path.realpath(os.path.join(WEB, path.lstrip("/")))
        if not p.startswith(os.path.realpath(WEB)) or not os.path.isfile(p):
            self.send_response(404)
            self.end_headers()
            return
        data = open(p, "rb").read()
        self.send_response(200)
        self.send_header("Content-Type", MIME.get(os.path.splitext(p)[1], "application/octet-stream"))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if not self._local_only():
            return
        origin = self.headers.get("Origin")
        if origin and origin not in (f"http://127.0.0.1:{PORT}", f"http://localhost:{PORT}"):
            return self._json({"error": "cross-site request refused"}, 403)  # stops other web pages posting to the Forge
        u = urlparse(self.path)
        try:
            b = self._body()
            if u.path == "/api/studio/launch":
                st = studio_info()
                if not st["found"]:
                    raise ValueError("Forge Studio not found next to the Forge (set FORGE_STUDIO_DIR)")
                proj = b.get("project")
                target = gen.project_dir(proj) if proj else (ROOT if b.get("forge") else None)
                if target and not os.path.isdir(target):
                    raise ValueError("no such project")
                py = sys.executable.replace("python.exe", "pythonw.exe") if os.path.isfile(sys.executable.replace("python.exe", "pythonw.exe")) else sys.executable
                subprocess.Popen([py, os.path.join(st["dir"], "launch.pyw")] + ([target] if target else []), cwd=st["dir"],
                                 creationflags=0x08000000 | 0x00000008, close_fds=True)
                return self._json({"ok": True, "opened": target})
            if u.path == "/api/project":
                cfg = b["config"]
                cfg["name"] = gen.slug(cfg.get("name", "agent"))
                cfg["data"] = data_cfg(cfg.get("data"))  # data policy is validated server-side
                clean_controls(cfg)                        # so are guardrails, monitoring and privacy
                tmpl = next((t for t in TEMPLATES if t["id"] == cfg.get("template")), None)
                docs = dict(tmpl["docs"]) if (tmpl and b.get("new")) else {}
                if b.get("new") and os.path.exists(os.path.join(gen.project_dir(cfg["name"]), "agent.json")):
                    return self._json({"error": f"a project called '{cfg['name']}' already exists"}, 409)
                new = bool(tmpl and b.get("new"))
                old_p = os.path.join(gen.project_dir(cfg["name"]), "agent.json")
                old = None
                if os.path.exists(old_p):
                    try:
                        old = json.load(open(old_p, encoding="utf-8"))
                    except ValueError:
                        old = None
                actor = str(b.get("actor") or "forge-ui")[:60]
                d = gen.write_project(cfg, docs, tmpl["name"] if tmpl else "",
                                      infra=dict(tmpl.get("infra") or {}) if new else None,
                                      classes=dict(tmpl.get("classes") or {}) if new else None)
                saved = json.load(open(os.path.join(d, "agent.json"), encoding="utf-8"))
                paths = halm.diff_paths(old, saved) if old is not None else []
                if old is None or paths:  # who changed which setting, when: paths + hashes only, never the values
                    halm.record_change(d, actor, "create" if old is None else "edit", paths=paths,
                                       before=halm.cfg_hash(old) if old else "", after=halm.cfg_hash(saved))
                return self._json({"ok": True, "name": cfg["name"], "dir": d})
            if u.path == "/api/copilot/settings":
                return self._json({"ok": True, "settings": cop.save_settings(b)})
            if u.path == "/api/copilot/sync":
                return self._json(cop.sync(force=bool(b.get("force"))))
            if u.path == "/api/copilot/ask":
                return self._json({"sid": cop.ask(b.get("messages") or [], {k: b.get(k) for k in ("provider", "model", "effort", "project") if b.get(k)})})
            if u.path == "/api/copilot/stop":
                s = cop.SESS.get(b.get("sid"))
                if s:
                    s.stop = True
                return self._json({"ok": bool(s)})
            if u.path == "/api/copilot/caption":
                return self._json({"ok": True, "captions": cop.set_caption(b.get("name", ""), b.get("text", ""))})
            if u.path == "/api/copilot/apply":
                prop = cop.PROPOSALS.get(b.get("id"))
                if not prop:
                    return self._json({"error": "unknown proposal (the Forge was restarted?) - ask again"}, 404)
                if prop["status"] != "pending":
                    return self._json({"error": f"proposal already {prop['status']}"}, 409)
                if b.get("reject"):
                    prop["status"] = "rejected"
                    return self._json({"ok": True, "status": "rejected"})
                cfg = cop.apply_to(load_cfg(prop["project"]), prop)
                d, paths = save_existing(cfg, "forge-copilot (approved in UI)")
                prop["status"] = "applied"
                return self._json({"ok": True, "status": "applied", "project": prop["project"], "paths": paths})
            if u.path == "/api/train/create":
                return self._json(ftrain.create(b.get("industry", ""), b.get("name", "")))
            if u.path == "/api/train/update":
                return self._json(ftrain.update(b["name"], b))
            if u.path == "/api/train/upload":
                return self._json({"ok": True, "file": ftrain.add_file(b["name"], b.get("filename"), b.get("text"), b.get("b64"))})
            if u.path == "/api/train/file/delete":
                return self._json(ftrain.drop_file(b["name"], b.get("filename", "")))
            if u.path == "/api/train/build":
                return self._json({"job": ftrain.start_build(b["name"], {k: b.get(k) for k in ("llm_model", "llm_chunks", "reindex") if b.get(k)})})
            if u.path == "/api/train/web/fetch":
                return self._json(fweb.fetch(b["name"], b.get("url", ""), bool(b.get("render"))))
            if u.path == "/api/train/web/approve":
                return self._json({"ok": True, "file": fweb.approve(b["name"], b.get("id", ""), b.get("text"))})
            if u.path == "/api/train/web/reject":
                return self._json(fweb.reject(b["name"], b.get("id", "")))
            if u.path == "/api/train/stop":
                j = ftrain.JOBS.get(b.get("job"))
                if j:
                    j["stop"] = True
                return self._json({"ok": bool(j)})
            if u.path == "/api/train/delete":
                return self._json(ftrain.remove(b["name"]))
            if u.path == "/api/train/ollama":
                return self._json(ftrain.ollama_create(b["name"], b.get("model", "")))
            if u.path == "/api/train/apply":
                cfg, summary = ftrain.apply_to(load_cfg(b["project"]), gen.project_dir(b["project"]), b["name"])
                d, paths = save_existing(cfg, "train-pack " + ftrain.slug(b["name"]) + " (applied in UI)")
                try:
                    summary["index"] = rag.build(d, load_cfg(b["project"]))
                except Exception as e:
                    summary["index_error"] = f"{type(e).__name__}: {e}"
                return self._json(dict(summary, ok=True, project=b["project"], paths=paths))
            if u.path == "/api/rag/build":
                d = gen.project_dir(b["name"])
                return self._json(rag.build(d, load_cfg(b["name"]), force=bool(b.get("force"))))
            if u.path == "/api/rag/similarity":
                cfg = load_cfg(b["name"])
                texts = [str(t)[:2000] for t in b.get("texts", [])][:8]
                out = {"texts": texts}
                for label, c in (("embedder", cfg), ("hash", dict(cfg, rag=dict(cfg.get("rag", {}), embedder="hash")))):
                    v = rag.embed(texts, c)
                    out[label] = [[round(rag.cosine(a, b2), 4) for b2 in v] for a in v]
                out["embedder_key"] = rag.embedder_key(cfg)
                return self._json(out)
            if u.path == "/api/classify":
                d = gen.project_dir(b["name"])
                cl = rag.load_classes(d)
                cl[os.path.basename(b["filename"])] = b["cls"] if b["cls"] in rag.CLASSES else "internal"
                gen._w(os.path.join(d, "context", "classification.json"), json.dumps(cl, indent=1))
                gen.write_data(d, load_cfg(b["name"]))
                return self._json({"ok": True, "classes": cl})
            if u.path == "/api/infra/file":
                d = gen.project_dir(b["name"])
                p = os.path.join(infra.infra_dir(d), os.path.basename(b["filename"]))
                if b.get("delete"):
                    if os.path.exists(p):
                        os.remove(p)
                else:
                    gen._w(p, b.get("text", ""))
                return self._json({"ok": True})
            if u.path == "/api/infra/discover":
                return self._json(infra.discover(gen.project_dir(b["name"])))
            if u.path == "/api/infra/override":
                d = gen.project_dir(b["name"])
                fields = {k: v for k, v in (b.get("fields") or {}).items() if k in ("owner", "tier", "runbook", "kind", "note")}
                infra.save_override(d, b["node"], fields)
                return self._json(infra.discover(d))
            if u.path == "/api/redteam":
                d = gen.project_dir(b["name"])
                r = run_tool(d, ["--redteam", "--events"] + (["--role", b["role"]] if b.get("role") else []))
                out = tagged(r.stdout, "@@REDTEAM")
                if out is None:
                    return self._json({"error": (r.stderr or r.stdout)[-1500:]}, 500)
                cfg = load_cfg(b["name"])
                gen._w(os.path.join(d, "docs", "SECURITY.md"), gen.security_md(cfg, out))
                return self._json(out)
            if u.path == "/api/seal":
                d = gen.project_dir(b["name"])
                return self._json({"ok": True, "files": len(hsec.seal(d))})
            if u.path in ("/api/mcp/test", "/api/mcp/pin"):
                d = gen.project_dir(b["name"])
                r = run_tool(d, ["--mcp-list" if u.path.endswith("test") else "--pin-mcp", "--events"], timeout=240)
                out = tagged(r.stdout, "@@MCP")
                if out is None:
                    return self._json({"error": (r.stderr or r.stdout)[-1500:]}, 500)
                out["log"] = [l for l in r.stdout.splitlines() if not l.startswith("@@")][-30:]
                return self._json(out)
            if u.path == "/api/memory/clear":
                d = os.path.join(gen.project_dir(b["name"]), "memory")
                for p in glob.glob(os.path.join(d, "*.json")):
                    os.remove(p)
                return self._json({"ok": True})
            if u.path == "/api/ollama/pull":
                m = str(b.get("model", ""))
                if not m or any(ch in m for ch in " ;&|<>`$"):
                    return self._json({"error": "bad model name"}, 400)
                if PULLS.get(m) != "pulling":
                    threading.Thread(target=pull_model, args=(m,), daemon=True).start()
                return self._json({"model": m, "status": "pulling"})
            if u.path == "/api/privacy/test":
                cfg = load_cfg(b["name"])
                mk = hpriv.Masker(dict(cfg, privacy=dict(hpriv.settings(cfg), pii_to_model=b.get("mode") or "pseudonymize")))
                text = str(b.get("text", ""))[:4000]
                masked = mk.mask(text)
                return self._json({"masked": masked, "count": mk.count, "restored": mk.unmask(masked),
                                   "pseudonyms": [{"token": k, "kind": k.strip("[]").rsplit("_", 1)[0].lower()} for k in mk.back]})
            if u.path in ("/api/release", "/api/promote", "/api/rollback", "/api/restore"):
                d = gen.project_dir(b["name"])
                cfg = load_cfg(b["name"])
                try:
                    if u.path == "/api/release":
                        out = halm.create_release(d, cfg, str(b.get("version", "")).strip(), b.get("note", ""), b.get("maker", ""))
                    elif u.path == "/api/promote":
                        out = halm.promote(d, str(b.get("version", "")), str(b.get("target", "")), str(b.get("by", "")), current=cfg)
                    elif u.path == "/api/rollback":
                        out = halm.rollback(d, str(b.get("env", "")), str(b.get("version", "")), str(b.get("by", "")), str(b.get("reason", "")))
                    else:  # restore: the working copy (dev) becomes a copy of a release again
                        v = str(b.get("version", ""))
                        ok, bad = halm.verify_release(d, v)
                        if not ok:
                            raise ValueError("release files were changed after release: " + "; ".join(bad[:5]))
                        m = halm.manifest(d, v)
                        root = os.path.join(d, "releases", v, "bundle")
                        for rel in m["files"]:
                            if rel.startswith(("harness/", "run.py")):
                                continue  # the engine always comes from this Forge
                            dst = os.path.join(d, rel)
                            os.makedirs(os.path.dirname(dst), exist_ok=True)
                            with open(os.path.join(root, rel), "rb") as fsrc, open(dst, "wb") as fdst:
                                fdst.write(fsrc.read())
                        rc = upgrade(json.load(open(os.path.join(d, "agent.json"), encoding="utf-8")))
                        gen.write_project(rc, {}, rc.get("template", ""))
                        halm.record_change(d, str(b.get("by") or "forge-ui"), "restore", detail=f"working copy restored from {v}")
                        out = {"ok": True, "restored": v}
                except (ValueError, OSError) as e:
                    return self._json({"error": str(e)}, 400)
                try:  # keep the agent card's release list current
                    md, entry = gen.agent_card(load_cfg(b["name"]), d)
                    gen._w(os.path.join(d, "docs", "AGENT_CARD.md"), hsec.redact_secrets(md))
                    gen._w(os.path.join(d, "registry.json"), json.dumps(entry, indent=1, ensure_ascii=False))
                except Exception:
                    pass
                return self._json(out)
            if u.path == "/api/prompt/lint":
                cfg = load_cfg(b["name"]) if b.get("name") else {}
                if b.get("name") and isinstance(b.get("meta"), dict):  # unsaved metadata from the form
                    cfg.setdefault("architect", {})["prompt"] = b["meta"]
                n = len(halm.releases(gen.project_dir(b["name"]))) if b.get("name") else 0
                return self._json(harch.prompt_lint(str(b.get("text", ""))[:50000], cfg, releases_n=n))
            if u.path == "/api/prompts":
                items = load_library()
                act = b.get("action")
                e = b.get("entry") or {}
                one = lambda v, n=200: " ".join(str(v or "").split())[:n]
                if act == "save":
                    text = str(e.get("text", ""))[:20000]
                    if not text.strip() or not one(e.get("title")):
                        return self._json({"error": "a prompt needs a title and text"}, 400)
                    if hsec.redact_secrets(text) != text:
                        return self._json({"error": "the prompt contains something that looks like a secret - remove it first"}, 400)
                    pid = e.get("id") or uuid.uuid4().hex[:10]
                    old = next((x for x in items if x["id"] == pid), None)
                    entry = dict(id=pid, title=one(e.get("title"), 80), purpose=one(e.get("purpose"), 300), owner=one(e.get("owner"), 80),
                                 version=one(e.get("version") or "1.0.0", 20), updated=time.strftime("%Y-%m-%d"), risk=one(e.get("risk"), 20),
                                 grounding=one(e.get("grounding"), 200), systems=one(e.get("systems"), 200), text=text,
                                 status="draft", approved_by="", source=one(e.get("source"), 80))
                    if old and old.get("text") != text:  # a changed prompt is a new version and needs approval again
                        a, b2, c = (list(map(int, old.get("version", "1.0.0").split("."))) + [0, 0, 0])[:3] if all(p.isdigit() for p in old.get("version", "1.0.0").split(".")) else (1, 0, 0)
                        entry["version"] = e.get("version") if e.get("version") and e.get("version") != old.get("version") else f"{a}.{b2}.{c + 1}"
                    items = [x for x in items if x["id"] != pid] + [entry]
                elif act in ("approve", "retire", "delete"):
                    it = next((x for x in items if x["id"] == e.get("id")), None)
                    if not it:
                        return self._json({"error": "no such prompt"}, 404)
                    if act == "approve":
                        by = one(b.get("by"), 80)
                        if not by or by.lower() == (it.get("owner") or "").lower():
                            return self._json({"error": "approval needs a reviewer who is not the prompt's owner"}, 400)
                        it.update(status="approved", approved_by=by, approved_at=time.strftime("%Y-%m-%d"))
                    elif act == "retire":
                        it["status"] = "retired"
                    else:
                        items = [x for x in items if x["id"] != it["id"]]
                else:
                    return self._json({"error": "unknown action"}, 400)
                save_library(items)
                return self._json({"ok": True})
            if u.path == "/api/data/meta":
                d = gen.project_dir(b["name"])
                fn = os.path.basename(str(b.get("filename", "")))
                p = os.path.join(d, "context", "docs", fn)
                if not fn or not os.path.isfile(p):
                    return self._json({"error": "no such document"}, 404)
                try:
                    meta = docmeta.set_meta(p, b.get("fields") or {})
                except ValueError as e:
                    return self._json({"error": str(e)}, 400)
                gen.write_data(d, load_cfg(b["name"]))
                return self._json({"ok": True, "meta": meta, "text": open(p, encoding="utf-8").read()})
            if u.path == "/api/data/autofill":
                # documents without a header get title (first heading) and updated (the file's last-modified date).
                # Owner and tags are never guessed: a person has to say who is responsible.
                d = gen.project_dir(b["name"])
                done = []
                for p in docmeta.doc_paths(d):
                    raw = open(p, encoding="utf-8", errors="ignore").read()
                    meta, body = docmeta.split(raw)
                    f = {}
                    if not meta.get("updated"):
                        f["updated"] = time.strftime("%Y-%m-%d", time.localtime(os.path.getmtime(p)))
                    if not meta.get("title"):
                        h = next((l.lstrip("#").strip() for l in body.splitlines() if l.startswith("#")), "")
                        if h:
                            f["title"] = h
                    if f:
                        docmeta.set_meta(p, f)
                        done.append({"file": os.path.basename(p), "set": f})
                gen.write_data(d, load_cfg(b["name"]))
                return self._json({"ok": True, "changed": done})
            if u.path == "/api/doc":
                d = os.path.join(gen.project_dir(b["name"]), "context", "docs")
                os.makedirs(d, exist_ok=True)
                fn = os.path.basename(b["filename"]) or "doc.md"
                p = os.path.join(d, fn)
                if b.get("delete"):
                    if os.path.exists(p):
                        os.remove(p)
                else:
                    open(p, "w", encoding="utf-8").write(b.get("text", ""))
                gen.write_data(gen.project_dir(b["name"]), load_cfg(b["name"]))
                return self._json({"ok": True})
            if u.path == "/api/run":
                args = [b.get("task") or "hello", "--events"]
                if b.get("provider"):
                    args += ["--provider", b["provider"]]
                for k in ("user", "role"):
                    if b.get(k):
                        args += ["--" + k, str(b[k])[:60]]
                s = Session(b["name"], args)
                SESSIONS[s.id] = s
                return self._json({"sid": s.id})
            if u.path == "/api/evals":
                args = ["--evals", "--events"] + (["--provider", b["provider"]] if b.get("provider") else [])
                if b.get("model"):  # e.g. Forge Studio's bake-off: the same tests on another local model
                    if not re.fullmatch(r"[\w.\-/:]{2,160}", str(b["model"])):
                        return self._json({"error": "model name looks wrong"}, 400)
                    args += ["--model", str(b["model"])]
                s = Session(b["name"], args)
                SESSIONS[s.id] = s
                return self._json({"sid": s.id})
            if u.path == "/api/run/answer":
                s = SESSIONS[b["sid"]]
                s.send({"approved": bool(b.get("approved")), "answer": b.get("answer", "")})
                return self._json({"ok": True})
            if u.path == "/api/run/stop":
                s = SESSIONS[b["sid"]]
                open(os.path.join(s.dir, "STOP"), "w").write("stopped from Harness Forge\n")
                s.send({"approved": False, "answer": "stopped"})

                def later():
                    time.sleep(4)
                    if not s.done:
                        s.proc.terminate()
                threading.Thread(target=later, daemon=True).start()
                return self._json({"ok": True})
            if u.path == "/api/open":
                d = gen.project_dir(b["name"])
                if os.name == "nt":
                    os.startfile(d)
                return self._json({"ok": True, "dir": d})
            return self._json({"error": "unknown endpoint"}, 404)
        except Exception as e:
            return self._json({"error": f"{type(e).__name__}: {e}"}, 500)


def reaper():
    """A run waiting for an approval nobody will give (tab closed) is stopped after 10 minutes."""
    while True:
        time.sleep(30)
        for sid, s in list(SESSIONS.items()):
            if s.done and time.time() - s.last_poll > 600:
                SESSIONS.pop(sid, None)
            elif not s.done and time.time() - s.last_poll > 600:
                try:
                    open(os.path.join(s.dir, "STOP"), "w").write("abandoned: no one watching\n")
                    s.send({"approved": False, "answer": "abandoned"})
                    time.sleep(5)
                    if not s.done:
                        s.proc.terminate()
                except OSError:
                    pass


def main():
    os.makedirs(gen.PROJECTS, exist_ok=True)
    threading.Thread(target=reaper, daemon=True).start()

    def kb_warm():  # index the copilot knowledge in the background (embeddings are cached, so this is quick after the first time)
        try:
            st = cop.kb_status()["index"]
            if not st.get("built") or not st.get("fresh"):
                cop.sync()
        except Exception as e:
            print("copilot knowledge sync skipped:", e)
    threading.Thread(target=kb_warm, daemon=True).start()
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), H)
    url = f"http://localhost:{PORT}"
    print(f"Harness Forge OS running at {url}  (Ctrl+C to quit)")
    if "--no-browser" not in sys.argv:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
