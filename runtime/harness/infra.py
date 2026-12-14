"""Infrastructure understanding in three layers.

  1. DISCOVERY (inventory) : read what really exists - service catalog, Terraform,
                             docker-compose, Kubernetes manifests in ./infra
  2. MEANING               : merge it into one knowledge graph (who depends on whom,
                             owner, tier, runbook) + index it with the docs for RAG
  3. ACTION                : scoped, read-only lookup tools (lookup, deps, blast radius);
                             anything that changes production is a separate, gated tool

An agent "understands" infrastructure only as well as this map is accurate, so
every node records where it was seen, when, and what is missing.
"""
import difflib, glob, json, os, re, time

KIND_RULES = [  # (regex on type/image/name, kind)
    (r"rds|db_instance|postgres|mysql|mongo|sql|dynamodb|aurora|cosmos|spanner", "datastore"),
    (r"redis|elasticache|memcache", "cache"),
    (r"sqs|sns|queue|kafka|rabbit|pubsub|eventbridge|kinesis", "queue"),
    (r"s3|bucket|blob|storage", "bucket"),
    (r"lb\b|_lb|alb|elb|load_balancer|ingress|gateway|nginx|traefik|cdn|cloudfront|dns|route53", "network"),
]
GROUP = {"service": "service", "datastore": "data", "cache": "data", "queue": "data", "bucket": "data",
         "network": "network", "external": "external", "unknown": "external"}
SKIP_TF = re.compile(r"iam_|security_group|subnet|vpc|route_table|policy|_attachment|_association|cloudwatch|log_group")


def norm(name):
    n = re.sub(r"^(aws|google|azurerm|kubernetes)_[a-z_]+\.", "", str(name).strip().lower())
    return re.sub(r"[_\s]+", "-", n).strip("-")


def guess_kind(*hints):
    h = " ".join(str(x).lower() for x in hints if x)
    for rx, k in KIND_RULES:
        if re.search(rx, h):
            return k
    return "service"


# ------------------------------------------------------------------ parsers
def parse_catalog(text, src):
    data = json.loads(text)
    nodes, edges = [], []
    for s in data.get("services", data if isinstance(data, list) else []):
        n = dict(id=norm(s["name"]), name=s["name"], kind=s.get("kind") or guess_kind(s.get("type"), s["name"]))
        for k in ("owner", "tier", "runbook", "description", "repo", "on_call", "env"):
            if s.get(k) not in (None, ""):
                n[k] = s[k]
        nodes.append(n)
        for d in s.get("depends_on", []):
            edges.append(dict(src=n["id"], dst=norm(d), kind="depends_on"))
    return nodes, edges


def _tf_blocks(text):
    for m in re.finditer(r'resource\s+"([\w-]+)"\s+"([\w-]+)"\s*\{', text):
        depth, i = 1, m.end()
        while i < len(text) and depth:
            depth += {"{": 1, "}": -1}.get(text[i], 0)
            i += 1
        yield m.group(1), m.group(2), text[m.end():i]


def parse_terraform(text, src):
    nodes, edges = [], []
    for typ, name, body in _tf_blocks(text):
        if SKIP_TF.search(typ):
            continue
        tag = re.search(r'Name\s*=\s*"([^"]+)"', body)
        nid = norm(tag.group(1) if tag else name)
        nodes.append(dict(id=nid, name=tag.group(1) if tag else name, kind=guess_kind(typ), tf_type=typ))
        for rt, rn in set(re.findall(r"\b((?:aws|google|azurerm|kubernetes)_[a-z_]+)\.([\w-]+)\b", body)):
            if not SKIP_TF.search(rt):
                edges.append(dict(src=nid, dst=norm(rn), kind="references"))
    return nodes, edges


def parse_compose(text, src):
    nodes, edges = [], []
    lines = text.splitlines()
    in_services, cur, in_dep, in_env = False, None, False, False
    for raw in lines:
        if not raw.strip() or raw.strip().startswith("#"):
            continue
        ind = len(raw) - len(raw.lstrip())
        line = raw.strip()
        if ind == 0:
            in_services = line.startswith("services:")
            cur = None
            continue
        if not in_services:
            continue
        if ind == 2 and line.endswith(":"):
            cur = dict(id=norm(line[:-1]), name=line[:-1], kind="service")
            nodes.append(cur)
            in_dep = in_env = False
            continue
        if cur is None:
            continue
        if ind == 4:
            in_dep = line.startswith("depends_on")
            in_env = line.startswith("environment")
            if line.startswith("image:"):
                img = line.split(":", 1)[1].strip()
                cur["image"] = img
                cur["kind"] = guess_kind(img, cur["name"])
            continue
        if in_dep:
            d = line.lstrip("- ").rstrip(":").strip()
            if d and ":" not in d:
                edges.append(dict(src=cur["id"], dst=norm(d), kind="depends_on"))
        if in_env:
            for host in re.findall(r"(?:HOST|URL|ADDR)[\w]*\s*[=:]\s*[\"']?(?:\w+://)?([\w-]+)", line, re.I):
                edges.append(dict(src=cur["id"], dst=norm(host), kind="connects_to", weak=True))
    return nodes, edges


def parse_k8s(text, src):
    nodes, edges = [], []
    for doc in re.split(r"^---\s*$", text, flags=re.M):
        k = re.search(r"^kind:\s*(\w+)", doc, re.M)
        nm = re.search(r"^metadata:\s*\n(?:\s+.*\n)*?\s+name:\s*([\w.-]+)", doc, re.M)
        if not k or not nm:
            continue
        kind, name = k.group(1), nm.group(1)
        ns = re.search(r"^\s+namespace:\s*([\w-]+)", doc, re.M)
        if kind in ("Deployment", "StatefulSet", "DaemonSet", "CronJob"):
            img = re.search(r"image:\s*([^\s]+)", doc)
            n = dict(id=norm(name), name=name, kind=guess_kind(img.group(1) if img else "", name if kind == "StatefulSet" else ""),
                     k8s_kind=kind, namespace=ns.group(1) if ns else "default")
            if img:
                n["image"] = img.group(1)
            nodes.append(n)
            for v in re.findall(r"value:\s*[\"']?(?:\w+://)?([\w-]+)", doc):
                edges.append(dict(src=n["id"], dst=norm(v), kind="connects_to", weak=True))
        elif kind == "Ingress":
            n = dict(id=norm(name), name=name, kind="network", k8s_kind=kind)
            nodes.append(n)
            for svc in re.findall(r"service:\s*\n\s+name:\s*([\w-]+)", doc):
                edges.append(dict(src=n["id"], dst=norm(svc), kind="routes_to"))
    return nodes, edges


PARSERS = [(re.compile(r"catalog.*\.json$|services.*\.json$"), "catalog", parse_catalog),
           (re.compile(r"\.tf$"), "terraform", parse_terraform),
           (re.compile(r"compose.*\.ya?ml$"), "compose", parse_compose),
           (re.compile(r"\.ya?ml$"), "kubernetes", parse_k8s)]


def infra_dir(project_dir):
    return os.path.join(project_dir, "infra")


def source_files(project_dir):
    out = []
    for p in sorted(glob.glob(os.path.join(infra_dir(project_dir), "*"))):
        fn = os.path.basename(p)
        if fn in ("graph.json", "overrides.json") or os.path.isdir(p):
            continue
        kind = next((k for rx, k, _ in PARSERS if rx.search(fn.lower())), None)
        out.append(dict(file=fn, kind=kind or "unsupported", mtime=os.path.getmtime(p)))
    return out


# ------------------------------------------------------------------ discovery + merge
def discover(project_dir):
    now = time.time()
    nodes, edges, report = {}, [], []
    for f in source_files(project_dir):
        parser = next((fn for rx, k, fn in PARSERS if rx.search(f["file"].lower())), None)
        rep = dict(file=f["file"], kind=f["kind"], nodes=0, edges=0, error="")
        if parser:
            try:
                ns, es = parser(open(os.path.join(infra_dir(project_dir), f["file"]), encoding="utf-8", errors="ignore").read(), f["file"])
                for n in ns:
                    cur = nodes.setdefault(n["id"], dict(id=n["id"], name=n["name"], kind=n["kind"], sources=[]))
                    for k, v in n.items():
                        if k not in ("id", "sources") and (k not in cur or (k == "kind" and cur[k] == "service" and v != "service")):
                            cur[k] = v
                    if f["file"] not in cur["sources"]:
                        cur["sources"].append(f["file"])
                    cur["seen_at"] = now
                for e in es:
                    e["source"] = f["file"]
                edges += es
                rep.update(nodes=len(ns), edges=len(es))
            except Exception as ex:
                rep["error"] = f"{type(ex).__name__}: {ex}"
        report.append(rep)
    # weak edges (guessed from env vars) only count when the target exists
    edges = [e for e in edges if not e.get("weak") or e["dst"] in nodes]
    for e in edges:
        if e["dst"] not in nodes:
            nodes[e["dst"]] = dict(id=e["dst"], name=e["dst"], kind="unknown", sources=[], seen_at=now,
                                   note=f"referenced by {e['src']} in {e['source']} but not defined anywhere")
    seen, uniq = set(), []
    for e in edges:
        k = (e["src"], e["dst"])
        if k not in seen and e["src"] != e["dst"]:
            seen.add(k)
            uniq.append({k2: v for k2, v in e.items() if k2 != "weak"})
    g = dict(nodes=nodes, edges=uniq, sources=report, discovered_at=now)
    apply_overrides(project_dir, g)
    g["quality"] = quality(g)
    json.dump(g, open(os.path.join(infra_dir(project_dir), "graph.json"), "w", encoding="utf-8"), indent=1)
    return g


def overrides_path(project_dir):
    return os.path.join(infra_dir(project_dir), "overrides.json")


def apply_overrides(project_dir, g):
    try:
        ov = json.load(open(overrides_path(project_dir), encoding="utf-8"))
    except (OSError, ValueError):
        return
    for nid, fields in ov.get("nodes", {}).items():
        n = g["nodes"].setdefault(nid, dict(id=nid, name=nid, kind="service", sources=[]))
        n.update({k: v for k, v in fields.items() if v not in (None, "")})
        n["manual"] = True
    for e in ov.get("edges", []):
        if (e["src"], e["dst"]) not in {(x["src"], x["dst"]) for x in g["edges"]}:
            g["edges"].append(dict(e, source="manual"))


def save_override(project_dir, nid, fields):
    p = overrides_path(project_dir)
    try:
        ov = json.load(open(p, encoding="utf-8"))
    except (OSError, ValueError):
        ov = {"nodes": {}, "edges": []}
    ov.setdefault("nodes", {}).setdefault(nid, {}).update(fields)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    json.dump(ov, open(p, "w", encoding="utf-8"), indent=1)


def quality(g):
    issues = []
    for n in g["nodes"].values():
        if n["kind"] == "unknown":
            issues.append(dict(node=n["id"], level="bad", text="referenced but not defined anywhere (unknown)"))
            continue
        if n["kind"] == "external":
            continue
        if not n.get("owner"):
            issues.append(dict(node=n["id"], level="bad", text="no owner"))
        if n["kind"] in ("service", "datastore") and not n.get("runbook"):
            issues.append(dict(node=n["id"], level="warn", text="no runbook"))
        if not n.get("tier"):
            issues.append(dict(node=n["id"], level="warn", text="no tier (criticality)"))
        if len(n.get("sources", [])) == 1 and not n.get("manual"):
            issues.append(dict(node=n["id"], level="info", text=f"seen in one source only ({n['sources'][0]})"))
    real = [n for n in g["nodes"].values() if n["kind"] not in ("external",)]
    bad = {i["node"] for i in issues if i["level"] == "bad"}
    score = round(100 * (1 - len(bad) / max(1, len(real))))
    return dict(score=score, issues=issues, nodes=len(g["nodes"]), edges=len(g["edges"]))


def load_graph(project_dir, rediscover=True):
    p = os.path.join(infra_dir(project_dir), "graph.json")
    srcs = source_files(project_dir)
    if not srcs:
        return {"nodes": {}, "edges": [], "sources": [], "quality": {"score": 0, "issues": [], "nodes": 0, "edges": 0}}
    if os.path.exists(p):
        g = json.load(open(p, encoding="utf-8"))
        newest = max([s["mtime"] for s in srcs] + [os.path.getmtime(overrides_path(project_dir)) if os.path.exists(overrides_path(project_dir)) else 0])
        if not rediscover or g.get("discovered_at", 0) >= newest:
            return g
    return discover(project_dir)


# ------------------------------------------------------------------ queries (the read-only ACTION layer)
def find(g, name):
    q = norm(name)
    if q in g["nodes"]:
        return g["nodes"][q]
    hits = [n for n in g["nodes"].values() if q in n["id"] or q in str(n.get("name", "")).lower()]
    if hits:
        return hits[0]
    close = difflib.get_close_matches(q, list(g["nodes"]), n=1, cutoff=0.6)
    return g["nodes"][close[0]] if close else None


def _walk(g, start, direction, depth):
    nxt = {}
    for e in g["edges"]:
        a, b = (e["src"], e["dst"]) if direction == "down" else (e["dst"], e["src"])
        nxt.setdefault(a, []).append(b)
    seen, frontier, out = {start}, [start], []
    for d in range(1, depth + 1):
        new = []
        for x in frontier:
            for y in nxt.get(x, []):
                if y not in seen:
                    seen.add(y)
                    new.append(y)
                    out.append((y, d))
        frontier = new
    return out


def lookup(g, name):
    n = find(g, name)
    if not n:
        return {"found": False, "message": f"'{name}' is not in the infrastructure map. Do not guess - ask the owner or re-run discovery.",
                "known": sorted(g["nodes"])[:40]}
    up = [e["src"] for e in g["edges"] if e["dst"] == n["id"]]
    down = [e["dst"] for e in g["edges"] if e["src"] == n["id"]]
    age_h = round((time.time() - n.get("seen_at", 0)) / 3600, 1) if n.get("seen_at") else None
    return {"found": True, "node": {k: v for k, v in n.items() if k != "seen_at"}, "depends_on": down, "used_by": up,
            "map_age_hours": age_h, "issues": [i["text"] for i in g.get("quality", {}).get("issues", []) if i["node"] == n["id"]]}


def deps(g, name, direction="down", depth=3):
    n = find(g, name)
    if not n:
        return {"found": False, "message": f"'{name}' is not in the map"}
    return {"found": True, "node": n["id"], "direction": "what it needs" if direction == "down" else "what needs it",
            "items": [dict(id=i, depth=d, kind=g["nodes"][i]["kind"], tier=g["nodes"][i].get("tier"), owner=g["nodes"][i].get("owner"))
                      for i, d in _walk(g, n["id"], direction, int(depth))]}


def blast_radius(g, name):
    n = find(g, name)
    if not n:
        return {"found": False, "message": f"'{name}' is not in the map"}
    hit = _walk(g, n["id"], "up", 6)
    items = [dict(id=i, depth=d, tier=g["nodes"][i].get("tier"), owner=g["nodes"][i].get("owner"), kind=g["nodes"][i]["kind"]) for i, d in hit]
    tiers = {}
    for it in items:
        tiers[str(it["tier"] or "?")] = tiers.get(str(it["tier"] or "?"), 0) + 1
    owners = sorted({it["owner"] for it in items if it["owner"]} | ({n.get("owner")} if n.get("owner") else set()))
    t1 = [it["id"] for it in items if str(it["tier"]) == "1"]
    return {"found": True, "node": n["id"], "impacted": items, "count": len(items), "by_tier": tiers,
            "tier1_impacted": t1, "notify_owners": owners,
            "advice": ("HIGH: tier-1 services depend on this - get approval and notify owners first." if t1 or str(n.get("tier")) == "1"
                       else "Contained: no tier-1 dependents found in the map.")}


def node_docs(g):
    out = []
    for n in g.get("nodes", {}).values():
        up = [e["src"] for e in g["edges"] if e["dst"] == n["id"]]
        down = [e["dst"] for e in g["edges"] if e["src"] == n["id"]]
        txt = (f"{n.get('name', n['id'])} is a {n['kind']}" + (f", tier {n['tier']}" if n.get("tier") else "") +
               (f", owned by {n['owner']}" if n.get("owner") else ", owner unknown") + ". " +
               (n.get("description", "") + " ") +
               (f"It depends on {', '.join(down)}. " if down else "") + (f"It is used by {', '.join(up)}. " if up else "") +
               (f"Runbook: {n['runbook']}. " if n.get("runbook") else "") + (f"On-call: {n['on_call']}." if n.get("on_call") else ""))
        out.append((n["id"], txt.strip()))
    return out
