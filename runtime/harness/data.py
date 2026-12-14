"""Business data for AI: catalog, quality rules, the six practices, lineage, and a read-only data API.

The six practices this module checks (and the harness enforces where it can):
  1. Centralize      - every source the agent can reach is in ONE catalog (data/catalog.json) with an owner
  2. Normalize       - documents carry the same metadata (owner, updated, tags from one taxonomy); tables are described
  3. Semantic index  - a real embedding model, a fresh index, metadata embedded with each passage
  4. Access paths    - RAG, keyword index, SQL, APIs, graph, MCP connectors - plus a read-only data API and an
                       MCP knowledge server so other tools reach the same governed data
  5. Governance      - sensitivity labels, per-role access, lineage in every trace, quality rules
  6. Authoritative   - dated documents, stale/superseded ones withheld, the authoritative copy preferred
"""
import datetime, glob, hmac, json, os, re, sqlite3, time
from collections import defaultdict
from . import docmeta, rag, security

NAME_OK = re.compile(r"^[a-z0-9][a-z0-9_\-]*\.(md|txt|csv|json)$")
EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")
PHONE = re.compile(r"(?<![\w-])(?!\d{4}-\d{2}-\d{2}(?!\d))\+?\d[\d\s\-]{8,}\d(?![\w-])")
LEVELS = {"bad": 0, "warn": 1, "info": 2}


def _tool_on(cfg, builtin):
    return any((t.get("builtin") or t.get("name")) == builtin and t.get("permission") not in ("off", "deny") for t in cfg.get("tools", []))


def _paragraphs(body):
    for p in re.split(r"\n\s*\n", body):
        n = re.sub(r"\s+", " ", p.strip().lower())
        if len(n) >= 60 and not n.startswith("#"):
            yield n


# ------------------------------------------------------------------ quality rules (documents)
def doc_issues(project_dir, cfg):
    """{filename: [issue]} where issue = {level: bad|warn|info, rule, text}."""
    ds = docmeta.data_settings(cfg)
    R, tax = ds["rules"], {str(t).lower() for t in ds["taxonomy"] or []}
    classes = rag.load_classes(project_dir)
    docs = docmeta.read_docs(project_dir)
    out = {fn: [] for fn in docs}
    seen = defaultdict(set)
    for fn, (meta, body, _sha) in docs.items():
        add = lambda level, rule, text: out[fn].append({"level": level, "rule": rule, "text": text})
        fr = docmeta.freshness(meta, ds["review_days"], ds["max_age_days"])
        if R["require_owner"] and not meta.get("owner"):
            add("bad", "require_owner", "no owner - nobody is responsible for keeping it correct")
        if R["require_updated"]:
            if not meta.get("updated"):
                add("warn", "require_updated", "no 'updated' date - the agent cannot tell how current it is")
            elif fr["status"] == "unknown":
                add("warn", "require_updated", fr["note"])
        if fr["status"] == "stale":
            add("warn", "freshness", f"stale - {fr['note']}" + (" (withheld from the model)" if ds["stale_policy"] == "exclude" else ""))
        elif fr["status"] == "due":
            add("info", "freshness", fr["note"])
        if meta.get("superseded_by"):
            if meta["superseded_by"] not in docs:
                add("bad", "superseded", f"superseded_by points to '{meta['superseded_by']}', which does not exist")
            else:
                add("info", "superseded", f"superseded by {meta['superseded_by']} - never retrieved")
        tags = [str(t).lower() for t in (meta.get("tags") or [])]
        if R["require_tags"] and not tags:
            add("warn", "require_tags", "no tags - add topics from the taxonomy")
        if tax:
            for t in tags:
                if t not in tax:
                    add("warn", "taxonomy", f"tag '{t}' is not in the taxonomy")
        if R["naming"] and not NAME_OK.match(fn):
            add("info", "naming", "file name: use lowercase letters, digits, - or _ (for example refund-policy.md)")
        if R["min_chars"] and len(body.strip()) < int(R["min_chars"]):
            add("warn", "min_chars", f"very short ({len(body.strip())} characters) - probably not useful on its own")
        if R["no_secrets"] and security.SECRET.search(body):
            add("bad", "no_secrets", "contains something that looks like a secret - move it to a vault (passages are withheld)")
        inj = security.injection(body)
        if inj:
            add("bad", "injection", f"contains instruction-like text ('{inj}') - quarantined")
        if fn not in classes:
            add("info", "label", "no sensitivity label set - treated as internal")
        if R["no_pii_in_public"] and classes.get(fn) == "public" and (EMAIL.search(body) or PHONE.search(body)):
            add("warn", "no_pii_in_public", "personal data (email or phone number) in a PUBLIC document")
        if "sensitivity" in meta or "classification" in meta:
            add("info", "label", "labels are set on the Data page (context/classification.json), not in the header")
        for p in _paragraphs(body) if R["duplicates"] else []:
            seen[p].add(fn)
    if R["duplicates"]:
        pairs = set()
        for p, fns in seen.items():
            if len(fns) > 1:
                pairs.add(tuple(sorted(fns)))
        for a, b in pairs:
            ma, mb = docs[a][0], docs[b][0]
            resolved = ma.get("authoritative") or mb.get("authoritative") or ma.get("superseded_by") or mb.get("superseded_by")
            for x, y in ((a, b), (b, a)):
                out[x].append({"level": "info" if resolved else "warn", "rule": "duplicates",
                               "text": f"repeats text from {y}" + ("" if resolved else " - mark one authoritative or superseded")})
    for fn in out:
        out[fn].sort(key=lambda i: LEVELS[i["level"]])
    return out


def blocking_docs(project_dir, cfg):
    """Documents with a blocking issue - not retrievable when data.quality_gate = block."""
    return {fn for fn, iss in doc_issues(project_dir, cfg).items() if any(i["level"] == "bad" for i in iss)}


# ------------------------------------------------------------------ structured data
def sql_tables(project_dir, cfg, doc_bodies=""):
    rel = cfg.get("scopes", {}).get("sql_db", "data/app.db")
    p = os.path.join(project_dir, rel)
    if not os.path.exists(p):
        return rel, []
    out = []
    try:
        con = sqlite3.connect(f"file:{p}?mode=ro", uri=True)
        for (name,) in con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"):
            cols = [r[1] for r in con.execute(f'PRAGMA table_info("{name}")')]
            rows = con.execute(f'SELECT COUNT(*) FROM "{name}"').fetchone()[0]
            out.append(dict(name=name, columns=cols, rows=rows,
                            documented=bool(re.search(r"\b" + re.escape(name) + r"\b", doc_bodies, re.I))))
        con.close()
    except sqlite3.Error as e:
        out.append(dict(name="(error)", columns=[], rows=0, documented=False, error=str(e)))
    return rel, out


# ------------------------------------------------------------------ catalog
def catalog(project_dir, cfg):
    ds = docmeta.data_settings(cfg)
    classes = rag.load_classes(project_dir)
    docs = docmeta.read_docs(project_dir)
    issues = doc_issues(project_dir, cfg)
    try:
        chunks = rag.chunk_docs(project_dir, cfg)
    except Exception:
        chunks = []
    per_doc = defaultdict(int)
    for c in chunks:
        per_doc[c["source"]] += 1
    auto = cfg.get("context", {}).get("auto_retrieve", True)
    doc_paths = (["RAG (auto)"] if auto else []) + (["search_docs"] if _tool_on(cfg, "search_docs") else [])
    sources = []
    for fn, (meta, body, sha) in docs.items():
        fr = docmeta.freshness(meta, ds["review_days"], ds["max_age_days"])
        sources.append(dict(id="doc:" + fn, kind="document", name=fn, title=meta.get("title") or fn,
                            location="context/docs/" + fn, owner=meta.get("owner", ""), updated=str(meta.get("updated", "")),
                            freshness=fr["status"], freshness_note=fr["note"], review_by=fr["review_by"], review_days=meta.get("review_days", ""),
                            label=classes.get(fn, "internal"), label_set=fn in classes, tags=meta.get("tags") or [],
                            authoritative=bool(meta.get("authoritative")), superseded_by=meta.get("superseded_by", ""),
                            system_of_record=meta.get("system_of_record", ""), chars=len(body), chunks=per_doc.get(fn, 0),
                            doc_sha=sha, agent_paths=list(doc_paths), issues=issues.get(fn, [])))
    # the infrastructure map (graph)
    try:
        from . import infra
        g = infra.load_graph(project_dir, rediscover=False)
        nodes = [n for n in g["nodes"].values() if n["kind"] != "external"]
        if g["nodes"]:
            owned = sum(1 for n in nodes if n.get("owner"))
            age = round((time.time() - g.get("discovered_at", time.time())) / 3600, 1)
            gp = [t for t in ("infra_lookup", "infra_deps", "blast_radius") if _tool_on(cfg, t)] + (["RAG (map passages)"] if doc_paths else [])
            sources.append(dict(id="graph:infra", kind="graph", name="infrastructure map", title="Knowledge graph of components",
                                location="infra/ (" + ", ".join(s["file"] for s in g.get("sources", [])) + ")",
                                owner=f"{owned}/{len(nodes)} components have an owner", updated=time.strftime("%Y-%m-%d", time.localtime(g.get("discovered_at", time.time()))),
                                freshness="fresh" if age < 24 * 7 else "due", freshness_note=f"rediscovered {age} h ago",
                                label="internal", label_set=True, tags=[], authoritative=True, nodes=len(g["nodes"]), edges=len(g["edges"]),
                                owned=owned, total=len(nodes),
                                agent_paths=gp, issues=[{"level": i["level"] if i["level"] != "info" else "info", "rule": "graph", "text": f"{i['node']}: {i['text']}"}
                                                        for i in g.get("quality", {}).get("issues", []) if i["level"] != "info"]))
    except Exception:
        pass
    # structured data (SQL)
    bodies = "\n".join(b for (_m, b, _s) in docs.values())
    rel, tables = sql_tables(project_dir, cfg, bodies)
    if tables:
        undoc = [t["name"] for t in tables if not t["documented"]]
        sources.append(dict(id="sql:" + rel, kind="sql", name=rel, title="SQL database (read-only for the agent)", location=rel,
                            owner=(cfg.get("governance", {}).get("owners", {}) or {}).get("tech_owner", ""),
                            updated="", freshness="live", freshness_note="queried live", label="internal", label_set=False, tags=[],
                            tables=tables, agent_paths=["sql_query"] if _tool_on(cfg, "sql_query") else [],
                            issues=[{"level": "warn", "rule": "schema_documented", "text": f"table '{t}' is not described in any company document"}
                                    for t in undoc] if ds["rules"]["schema_documented"] else []))
    # APIs: allow-listed web domains, the webhook, and the company-system tools
    sc = cfg.get("scopes", {})
    if _tool_on(cfg, "http_get") and sc.get("domains"):
        sources.append(dict(id="api:web", kind="api", name="web / HTTP APIs", title="Allow-listed domains",
                            location=", ".join(sc["domains"]), owner="", updated="", freshness="live", freshness_note="fetched live",
                            label="public", label_set=True, tags=[], agent_paths=["http_get"], issues=[]))
    if _tool_on(cfg, "webhook_post"):
        sources.append(dict(id="api:webhook", kind="api", name="webhook", title="Outgoing webhook (write path)",
                            location="$" + sc.get("webhook_env", "MAKE_WEBHOOK_URL"), owner="", updated="", freshness="live",
                            freshness_note="", label="internal", label_set=False, tags=[], agent_paths=["webhook_post"], issues=[]))
    for t in cfg.get("tools", []):
        if not t.get("builtin") and t.get("source") != "mcp" and t.get("permission") not in ("off",):
            sources.append(dict(id="tool:" + t["name"], kind="api", name=t["name"], title=t.get("description", "")[:120],
                                location="tools_custom.py", owner="", updated="", freshness="live", freshness_note="company system, live",
                                label="internal", label_set=False, tags=[], agent_paths=[t["name"] + f" ({t.get('permission')})"], issues=[]))
    # connectors
    for m in cfg.get("mcp_servers", []):
        if m.get("enabled"):
            sources.append(dict(id="mcp:" + m["name"], kind="connector", name=m["name"], title=m.get("note", "")[:120] or "MCP server",
                                location=m.get("url") or (m.get("command", "") + " " + " ".join(m.get("args", []))).strip(),
                                owner="", updated="", freshness="live", freshness_note="", label="internal", label_set=False, tags=[],
                                agent_paths=["mcp__" + m["name"] + "__*"], issues=[]))
    mem = cfg.get("memory") or {}
    if mem.get("enabled"):
        sources.append(dict(id="memory", kind="memory", name="long-term memory", title=f"facts per {mem.get('scope', 'user')}",
                            location="memory/", owner="", updated="", freshness="fresh", freshness_note=f"expires after {mem.get('ttl_days', 30)} days",
                            label="internal", label_set=False, tags=[], agent_paths=["remember", "recall"], issues=[]))
    return {"project": cfg.get("name"), "generated_at": datetime.datetime.now().isoformat(timespec="seconds"),
            "platform": ds["platform"], "governance_tool": ds["governance_tool"], "taxonomy": ds["taxonomy"],
            "policy": {k: ds[k] for k in ("role_access", "review_days", "max_age_days", "stale_policy", "prefer_authoritative",
                                           "quality_gate", "enrich_embeddings")},
            "label_ceiling": rag.settings(cfg)["max_class"],
            "external_paths": ["keyword + vector index (index/index.json)", "read-only data API (python run.py --data-api)",
                               "MCP knowledge server (mcp/knowledge_server.py)"],
            "sources": sources}


# ------------------------------------------------------------------ the six practices
def practices(project_dir, cfg, cat=None):
    cat = cat or catalog(project_dir, cfg)
    ds = docmeta.data_settings(cfg)
    S = cat["sources"]
    docs = [s for s in S if s["kind"] == "document"]
    nd = len(docs)
    out = []

    def item(key, title, plain, checks, fix, evidence):
        ok = sum(1 for c in checks if c["ok"])
        status = "pass" if ok == len(checks) else ("warn" if ok >= max(1, len(checks) / 2) else "fail")
        out.append(dict(key=key, n=len(out) + 1, title=title, plain=plain, status=status, checks=checks, fix=fix, evidence=evidence))

    C = lambda ok, label: {"ok": bool(ok), "label": label}
    owned = sum(1 for d in docs if d["owner"])
    g = next((s for s in S if s["kind"] == "graph"), None)
    item("centralize", "Centralize your data", "One catalog of every source the agent can reach, each with an owner, instead of scattered silos.",
         [C(S, f"{len(S)} sources registered in one catalog (data/catalog.json)"),
          C(nd and owned == nd, f"{owned}/{nd} documents have an owner"),
          C(not g or g["owned"] == g["total"], f"infrastructure map: {g['owner'] if g else 'not used'}"),
          C(ds["platform"], f"platform: {ds['platform'] or 'not chosen'}")], "data",
         f"{len(S)} sources · platform {ds['platform']}")
    complete = sum(1 for d in docs if d["owner"] and d["freshness"] not in ("unknown",) and d["tags"])
    unknown_tags = sum(1 for d in docs for i in d["issues"] if i["rule"] == "taxonomy")
    sql = next((s for s in S if s["kind"] == "sql"), None)
    undoc = [t["name"] for t in (sql or {}).get("tables", []) if not t["documented"]]
    naming = sum(1 for d in docs for i in d["issues"] if i["rule"] == "naming")
    item("normalize", "Normalize and structure", "Same metadata on every document (owner, date, tags from one taxonomy), consistent names, described tables.",
         [C(nd and complete == nd, f"{complete}/{nd} documents have owner + date + tags"),
          C(ds["taxonomy"], f"taxonomy: {len(ds['taxonomy'] or [])} agreed tags"),
          C(unknown_tags == 0, f"{unknown_tags} tag(s) outside the taxonomy"),
          C(naming == 0, f"{naming} file name(s) break the naming convention"),
          C(not undoc, ("every SQL table is described" if sql else "no SQL tables") if not undoc else f"undescribed tables: {', '.join(undoc)}")],
         "data", f"{complete}/{nd} documents fully described")
    st = rag.status(project_dir, cfg)
    semantic = rag.settings(cfg)["embedder"] != "hash"
    item("semantic", "Use semantic indexing", "Ground answers with meaning-based search over an up-to-date index, not just keyword matching.",
         [C(semantic, f"embedder {rag.embedder_key(cfg)}" + ("" if semantic else " (word overlap only - switch to ollama or voyage)")),
          C(st.get("built"), "index built" if st.get("built") else "no index yet"),
          C(st.get("fresh"), "index matches the current documents" if st.get("fresh") else "index is out of date (rebuilds at the next run)"),
          C(ds["enrich_embeddings"], "title, section and tags embedded with each passage" if ds["enrich_embeddings"] else "metadata not embedded")],
         "rag", f"{st.get('chunks', st.get('chunks_now', 0))} passages · {rag.embedder_key(cfg)}")
    agent_paths = sorted({p.split(" (")[0] for s in S for p in s.get("agent_paths", [])})
    unreachable = [s["name"] for s in S if not s.get("agent_paths")]
    item("access", "Provide multiple access paths", "The same governed data through RAG, a search index, SQL, APIs, a graph and connectors.",
         [C(len(agent_paths) >= 2, f"{len(agent_paths)} paths the agent uses: {', '.join(agent_paths) or 'none'}"),
          C(not unreachable, "every source is reachable" if not unreachable else f"not reachable by the agent: {', '.join(unreachable)}"),
          C(True, "exported for other systems: read-only data API, MCP knowledge server, search index")],
         "data", f"{len(agent_paths)} agent paths + 3 exported")
    labelled = sum(1 for d in docs if d["label_set"])
    bad = sum(1 for s in S for i in s["issues"] if i["level"] == "bad")
    item("governance", "Implement governance early", "Sensitivity labels, per-role access, lineage and data-quality rules - before go-live, not after.",
         [C(nd and labelled == nd, f"{labelled}/{nd} documents have a sensitivity label"),
          C(ds["role_access"], "per-role access policy: " + (", ".join(f"{r} ≤ {c}" for r, c in ds["role_access"].items()) or "none (every role sees up to the ceiling)")),
          C(cfg.get("observability", {}).get("trace", True), "lineage recorded in every trace (source, version hash, date)"),
          C(bad == 0, f"{bad} blocking quality issue(s)"),
          C(cfg.get("governance", {}).get("data_classes_ok"), "labels reviewed with the data owner")],
         "data", f"labels {labelled}/{nd} · {bad} blocking issues")
    dated = sum(1 for d in docs if d["freshness"] not in ("unknown",))
    stale = [d["name"] for d in docs if d["freshness"] == "stale"]
    conflicts = sum(1 for d in docs for i in d["issues"] if i["rule"] == "duplicates" and i["level"] == "warn") // 2
    item("authoritative", "Keep data authoritative and updated", "The agent must use the latest, official version - and say how current it is.",
         [C(nd and dated == nd, f"{dated}/{nd} documents dated"),
          C(not stale or ds["stale_policy"] == "exclude", f"{len(stale)} stale document(s)" + (" - withheld from the model" if stale and ds["stale_policy"] == "exclude" else "")),
          C(conflicts == 0, f"{conflicts} unresolved duplicate(s) (mark one copy authoritative or superseded)"),
          C(ds["prefer_authoritative"], "authoritative and recent sources ranked first"),
          C(st.get("fresh") or not nd, "search index up to date")],
         "data", f"{dated}/{nd} dated · {len(stale)} stale")
    return out


# ------------------------------------------------------------------ lineage
def lineage(project_dir, max_runs=200):
    """Which runs used which document version. Flags answers built on an older version of a document."""
    current = {fn: sha for fn, (_m, _b, sha) in docmeta.read_docs(project_dir).items()}
    files = sorted(glob.glob(os.path.join(project_dir, "traces", "*.jsonl")), reverse=True)[:max_runs]
    runs, per = [], defaultdict(lambda: {"runs": 0, "last_ts": 0, "versions": set(), "old_version_runs": 0})
    for f in files:
        r = {"run": os.path.basename(f)[:-6], "ts": 0, "task": "", "user": "", "role": "", "status": "", "sources": []}
        try:
            for line in open(f, encoding="utf-8"):
                try:
                    e = json.loads(line)
                except ValueError:
                    continue
                k = e.get("kind")
                if k == "run_start":
                    r.update(ts=e.get("ts", 0), task=str(e.get("task", ""))[:140], user=e.get("user", ""), role=e.get("role", ""))
                elif k in ("context", "tool_result") and e.get("lineage"):
                    r["sources"] += [dict(x, via="auto" if k == "context" else e.get("name", "tool")) for x in e["lineage"]]
                elif k == "run_end":
                    r["status"] = e.get("status", "")
        except OSError:
            continue
        if not r["sources"]:
            continue
        seen = set()
        for s in r["sources"]:
            src = s.get("source")
            if src == "infra-map" or (src, s.get("doc_sha")) in seen:
                continue
            seen.add((src, s.get("doc_sha")))
            p = per[src]
            p["runs"] += 1
            p["last_ts"] = max(p["last_ts"], r["ts"])
            p["versions"].add(s.get("doc_sha", ""))
            s["old_version"] = bool(current.get(src) and s.get("doc_sha") and s["doc_sha"] != current[src])
            if s["old_version"]:
                p["old_version_runs"] += 1
        runs.append(r)
    by_source = {k: dict(v, versions=sorted(x for x in v["versions"] if x), current=current.get(k, ""), exists=k in current)
                 for k, v in per.items()}
    return {"runs": runs[:60], "sources": by_source, "scanned": len(files)}


# ------------------------------------------------------------------ read-only data API (an access path for other systems)
def serve(project_dir, cfg, port=8830, role="viewer"):
    """python run.py --data-api [--port 8830] [--role viewer]
    Read-only, bound to 127.0.0.1. Set DATA_API_TOKEN to require 'Authorization: Bearer <token>'.
    Every response is filtered exactly like the agent's own retrieval (labels, role, stale, quarantine)."""
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    from urllib.parse import urlparse, parse_qs
    from . import infra
    token = os.environ.get("DATA_API_TOKEN", "")
    log = os.path.join(project_dir, "logs", "data_api.log")
    os.makedirs(os.path.dirname(log), exist_ok=True)

    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _send(self, code, obj):
            body = json.dumps(obj, ensure_ascii=False, default=str).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(body)
            with open(log, "a", encoding="utf-8") as f:
                f.write(json.dumps({"ts": time.time(), "path": urlparse(self.path).path, "status": code, "role": role}) + "\n")

        def do_GET(self):
            if token and not hmac.compare_digest(self.headers.get("Authorization", ""), "Bearer " + token):
                return self._send(401, {"error": "missing or wrong bearer token"})
            u = urlparse(self.path)
            q = {k: v[0] for k, v in parse_qs(u.query).items()}
            try:
                if u.path == "/catalog":
                    c = catalog(project_dir, cfg)
                    lim = rag.role_limit(cfg, role)
                    c["sources"] = [s for s in c["sources"] if rag.class_rank(s.get("label", "internal")) <= lim]
                    return self._send(200, c)
                if u.path == "/practices":
                    return self._send(200, practices(project_dir, cfg))
                if u.path == "/search":
                    query = security.clean(q.get("q", ""), cfg)[:500]
                    if not query:
                        return self._send(400, {"error": "q is required"})
                    hits = rag.search(project_dir, cfg, query, top_k=max(1, min(int(q.get("k", 5)), 10)), role=role, audience="api")
                    return self._send(200, {"role": role, "hits": [{k: h[k] for k in ("id", "source", "heading", "text", "cls", "score",
                                                                                        "owner", "updated", "authoritative", "fresh", "doc_sha")} for h in hits]})
                if u.path.startswith("/graph/"):
                    if rag.role_limit(cfg, role) < rag.class_rank("internal"):
                        return self._send(403, {"error": f"role '{role}' may not read the infrastructure map (internal)"})
                    return self._send(200, infra.lookup(infra.load_graph(project_dir), u.path[len("/graph/"):]))
                if u.path == "/lineage":  # which runs used which versions - without the requests themselves
                    lim = rag.role_limit(cfg, role)
                    classes = rag.load_classes(project_dir)
                    ok = lambda src: rag.class_rank(classes.get(src, "internal")) <= lim
                    lg = lineage(project_dir)
                    lg["sources"] = {k: v for k, v in lg["sources"].items() if ok(k)}
                    lg["runs"] = [x for x in (dict({k: r[k] for k in ("run", "ts", "status")}, sources=[s for s in r["sources"] if ok(s.get("source"))])
                                              for r in lg["runs"]) if x["sources"]]
                    return self._send(200, lg)
                return self._send(404, {"error": "unknown path", "paths": ["/catalog", "/practices", "/search?q=", "/graph/<component>", "/lineage"]})
            except Exception as e:
                return self._send(500, {"error": f"{type(e).__name__}: {e}"})

        def do_POST(self):
            self._send(405, {"error": "read-only API"})
        do_PUT = do_DELETE = do_PATCH = do_POST

    srv = ThreadingHTTPServer(("127.0.0.1", int(port)), H)
    print(f"read-only data API on http://127.0.0.1:{port}  role={role}  auth={'bearer token' if token else 'none (set DATA_API_TOKEN)'}")
    print("paths: /catalog  /practices  /search?q=...  /graph/<component>  /lineage   (Ctrl+C to stop)")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
