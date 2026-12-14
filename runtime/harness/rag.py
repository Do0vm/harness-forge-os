"""RAG: chunk -> embed -> index -> retrieve.

Three embedders:
  hash   : built in, zero setup. Feature-hashed words + word pairs + character
           n-grams. Captures WORD OVERLAP, not meaning - good for learning the
           mechanics and as a fallback.
  ollama : local semantic embeddings (default model nomic-embed-text). Free, private.
  voyage : Voyage AI API (VOYAGE_API_KEY), Anthropic's recommended embedding partner.

Three retrieval modes:
  keyword : BM25 - exact words, great for IDs, error codes, names
  vector  : cosine similarity of embeddings - finds meaning ("money back" ~ "refund")
  hybrid  : both, fused with Reciprocal Rank Fusion (RRF) - the usual production default

Data classification is enforced here: chunks above the allowed class never
reach the model.

Data practices enforced at query time (see docmeta.py / data.py):
  - per-role access: a role can be limited to a lower sensitivity label
  - superseded documents are never retrieved; stale ones are withheld or flagged
  - authoritative, recent documents rank higher than old copies
  - chunks holding secrets or injected instructions are withheld
  - every hit carries lineage: source file, its content hash, owner and update date
"""
import glob, hashlib, json, math, os, re, time, urllib.request, zlib
from collections import Counter
from . import docmeta, privacy, security

CLASSES = ["public", "internal", "confidential", "restricted"]
DEFAULTS = dict(embedder="hash", model="", chunk_size=700, overlap=120, mode="hybrid", top_k=3,
                min_score=0.0, max_class="internal")
WORD = re.compile(r"[a-z0-9][a-z0-9_\-]*")
STOP = set("a an the and or of to in on for is are was were be been it this that with as at by from "
           "we you your our they their i me my he she his her its not no do does did can will".split())


def settings(cfg):
    s = dict(DEFAULTS)
    s.update(cfg.get("rag") or {})
    return s


def class_rank(c):
    return CLASSES.index(c) if c in CLASSES else 1


def load_classes(project_dir):
    p = os.path.join(project_dir, "context", "classification.json")
    try:
        return json.load(open(p, encoding="utf-8"))
    except (OSError, ValueError):
        return {}


# ------------------------------------------------------------------ chunking
def chunk_text(text, size=700, overlap=120):
    """Split on blank lines / headings, pack paragraphs up to `size` chars,
    and start each new chunk `overlap` chars before the previous one ended."""
    paras, pos = [], 0
    for m in re.finditer(r"\n\s*\n|\n(?=#)", text):
        if m.start() > pos:
            paras.append((pos, m.start()))
        pos = m.end()
    if pos < len(text):
        paras.append((pos, len(text)))
    out, start, end = [], None, None
    for a, b in paras:
        if start is None:
            start, end = a, b
        elif b - start <= size:
            end = b
        else:
            out.append((start, end))
            ov = max(start, end - overlap)
            while ov > start and not text[ov - 1].isspace():  # back off to a word boundary
                ov -= 1
            start, end = (ov if overlap else a), b
        while end - start > size * 1.6:  # one huge paragraph: hard split
            cut = start + size
            out.append((start, cut))
            start = max(start, cut - overlap)
    if start is not None and text[start:end].strip():
        out.append((start, end))
    return out


def _heading(text, upto):
    hs = [m.group(1) for m in re.finditer(r"^#+\s*(.+)$", text[:upto + 1], re.M)]
    return hs[-1].strip() if hs else ""


META_KEYS = ("title", "owner", "updated", "tags", "authoritative", "superseded_by", "review_days", "system_of_record")


def chunk_meta(meta):
    return {k: meta[k] for k in META_KEYS if k in meta}


def chunk_docs(project_dir, cfg):
    s = settings(cfg)
    classes = load_classes(project_dir)
    chunks = []
    for path in docmeta.doc_paths(project_dir):
        fn = os.path.basename(path)
        raw = open(path, encoding="utf-8", errors="ignore").read()
        sha = hashlib.sha256(raw.encode("utf-8", "ignore")).hexdigest()[:12]
        meta, text = docmeta.split(security.clean(raw, cfg))  # strip hidden characters, then the metadata header
        cm = chunk_meta(meta)
        for i, (a, b) in enumerate(chunk_text(text, int(s["chunk_size"]), int(s["overlap"]))):
            chunks.append(dict(id=f"{fn}#{i}", source=fn, start=a, end=b, heading=_heading(text, a) or str(meta.get("title", "")),
                               text=text[a:b].strip(), cls=classes.get(fn, "internal"), meta=cm, doc_sha=sha))
    # the infrastructure map is part of the 'meaning' layer: index one passage per node
    try:
        from . import infra
        g = infra.load_graph(project_dir, rediscover=False)
        for nid, txt in infra.node_docs(g):
            chunks.append(dict(id=f"infra:{nid}", source="infra-map", start=0, end=len(txt), heading=nid,
                               text=txt, cls="internal", meta={"title": "infrastructure map", "owner": (g["nodes"][nid].get("owner") or "")},
                               doc_sha=""))
    except Exception:
        pass
    return chunks


# ------------------------------------------------------------------ embedders
def _tokens(t):
    return [w for w in WORD.findall(t.lower()) if w not in STOP]


def _stem(w):
    for suf in ("ing", "ed", "es", "s"):
        if len(w) > len(suf) + 2 and w.endswith(suf):
            return w[: -len(suf)]
    return w


def hash_embed(text, dims=512):
    v = [0.0] * dims
    toks = [_stem(w) for w in _tokens(text)]
    feats = [(w, 1.0) for w in toks] + [(a + "_" + b, 0.6) for a, b in zip(toks, toks[1:])]
    for w in toks:
        p = f"#{w}#"
        feats += [(p[i:i + 4], 0.25) for i in range(max(1, len(p) - 3))]
    for f, wt in feats:
        h = zlib.crc32(f.encode())
        v[h % dims] += wt if (h >> 16) & 1 else -wt
    n = math.sqrt(sum(x * x for x in v)) or 1.0
    return [x / n for x in v]


def _post(url, body, headers, timeout=120):
    req = urllib.request.Request(url, json.dumps(body).encode(), dict({"Content-Type": "application/json"}, **headers))
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def embedder_key(cfg):
    s = settings(cfg)
    return f"{s['embedder']}:{s['model'] or default_model(s['embedder'])}"


def default_model(kind):
    return {"ollama": "nomic-embed-text", "voyage": "voyage-3.5", "hash": "hash-512"}.get(kind, "")


def embed(texts, cfg, kind="document"):
    s = settings(cfg)
    e, m = s["embedder"], s["model"] or default_model(s["embedder"])
    if e == "ollama":
        host = os.environ.get("OLLAMA_HOST", "http://127.0.0.1:11434").rstrip("/")
        host = host if host.startswith("http") else "http://" + host
        if m.startswith("nomic"):  # nomic models are trained with task prefixes
            texts = [("search_query: " if kind == "query" else "search_document: ") + t for t in texts]
        out = []
        for i in range(0, len(texts), 32):
            out += _post(host + "/api/embed", {"model": m, "input": texts[i:i + 32]}, {})["embeddings"]
        return [_norm(v) for v in out]
    if e == "voyage":
        key = os.environ.get("VOYAGE_API_KEY")
        if not key:
            raise RuntimeError("VOYAGE_API_KEY is not set")
        out = []
        for i in range(0, len(texts), 64):
            r = _post("https://api.voyageai.com/v1/embeddings", {"input": texts[i:i + 64], "model": m,
                      "input_type": "query" if kind == "query" else "document"}, {"Authorization": "Bearer " + key})
            out += [d["embedding"] for d in r["data"]]
        return [_norm(v) for v in out]
    return [hash_embed(t) for t in texts]


def embed_text(c, cfg):
    """What actually gets embedded. With enrich_embeddings the title, section and tags ride along with the
    passage, so a chunk that never repeats its subject ("Customers can return items within 30 days") still
    matches a question about refunds."""
    if not docmeta.data_settings(cfg)["enrich_embeddings"]:
        return c["text"]
    m = c.get("meta") or {}
    title = m.get("title") or os.path.splitext(c.get("source", ""))[0].replace("_", " ").replace("-", " ")
    tags = m.get("tags") or []
    head = " | ".join(x for x in (str(title), c.get("heading", ""), ("tags: " + ", ".join(map(str, tags))) if tags else "") if x)
    return head + "\n" + c["text"]


def _norm(v):
    n = math.sqrt(sum(x * x for x in v)) or 1.0
    return [x / n for x in v]


def cosine(a, b):
    return sum(x * y for x, y in zip(a, b))  # vectors are unit length


# ------------------------------------------------------------------ index
def _index_path(project_dir):
    return os.path.join(project_dir, "index", "index.json")


def load_index(project_dir):
    try:
        return json.load(open(_index_path(project_dir), encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _fingerprint(chunks, cfg):
    s = settings(cfg)
    h = hashlib.sha256(embedder_key(cfg).encode() + f"{s['chunk_size']}/{s['overlap']}".encode())
    for c in chunks:
        h.update((c["id"] + embed_text(c, cfg)).encode())
    return h.hexdigest()[:16]


def index_chunks(project_dir, cfg):
    """What goes into the embedding index. Privacy boundary: a CLOUD embedder never receives documents above
    privacy.cloud_max_class - those passages stay out of the index (use a local embedder to include them)."""
    chunks = chunk_docs(project_dir, cfg)
    if privacy.is_cloud_embedder(cfg):
        cap = class_rank(privacy.settings(cfg)["cloud_max_class"])
        chunks = [c for c in chunks if class_rank(c["cls"]) <= cap]
    return chunks


def status(project_dir, cfg):
    every = chunk_docs(project_dir, cfg)
    chunks = index_chunks(project_dir, cfg) if privacy.is_cloud_embedder(cfg) else every
    idx = load_index(project_dir)
    fp = _fingerprint(chunks, cfg)
    st = dict(chunks_now=len(chunks), built=bool(idx), embedder=embedder_key(cfg), kept_from_cloud=len(every) - len(chunks))
    if idx:
        m = idx["meta"]
        st.update(chunks=len(idx["chunks"]), dims=m["dims"], built_at=m["built_at"], index_embedder=m["embedder"],
                  fresh=m["fingerprint"] == fp, ms=m.get("ms"))
    else:
        st["fresh"] = False
    return st


def build(project_dir, cfg, force=False):
    t0 = time.time()
    chunks = index_chunks(project_dir, cfg)
    old = load_index(project_dir) or {"meta": {}, "chunks": []}
    key = embedder_key(cfg)
    cache = {}
    key_of = lambda c: hashlib.sha1(embed_text(c, cfg).encode()).hexdigest()
    if old["meta"].get("embedder") == key and not force:
        cache = {c["ek"]: c["v"] for c in old["chunks"] if "ek" in c}
    todo = [c for c in chunks if key_of(c) not in cache]
    vecs = embed([embed_text(c, cfg) for c in todo], cfg) if todo else []
    for c, v in zip(todo, vecs):
        cache[key_of(c)] = [round(x, 5) for x in v]
    for c in chunks:
        c["ek"] = key_of(c)
        c["v"] = cache[c["ek"]]
    meta = dict(embedder=key, dims=len(chunks[0]["v"]) if chunks else 0, built_at=time.time(),
                fingerprint=_fingerprint(chunks, cfg), embedded_now=len(todo), reused=len(chunks) - len(todo),
                ms=int((time.time() - t0) * 1000))
    os.makedirs(os.path.dirname(_index_path(project_dir)), exist_ok=True)
    json.dump({"meta": meta, "chunks": chunks}, open(_index_path(project_dir), "w", encoding="utf-8"))
    return meta


def ensure_fresh(project_dir, cfg):
    """Rebuild if docs, chunk settings or embedder changed. Returns meta if rebuilt."""
    s = settings(cfg)
    if s["mode"] == "keyword":
        return None
    st = status(project_dir, cfg)
    if st["chunks_now"] and not st["fresh"]:
        return build(project_dir, cfg)
    return None


# ------------------------------------------------------------------ retrieval
def bm25(chunks, query, k1=1.5, b=0.75):
    docs = [Counter(_stem(w) for w in _tokens(c["text"] + " " + c.get("heading", ""))) for c in chunks]
    n = len(docs) or 1
    avg = sum(sum(d.values()) for d in docs) / n or 1
    df = Counter(w for d in docs for w in d)
    q = [_stem(w) for w in _tokens(query)]
    out = []
    for d in docs:
        L = sum(d.values()) or 1
        s = 0.0
        for w in q:
            if d[w]:
                idf = math.log(1 + (n - df[w] + 0.5) / (df[w] + 0.5))
                s += idf * d[w] * (k1 + 1) / (d[w] + k1 * (1 - b + b * L / avg))
        out.append(s)
    return out


WEIGHT = {"fresh": 1.0, "due": 0.92, "unknown": 0.9, "stale": 0.75, "map": 1.0}


def role_limit(cfg, role):
    """Highest label this role may retrieve: the project ceiling (rag.max_class), tightened per role."""
    lim = class_rank(settings(cfg)["max_class"])
    ra = docmeta.data_settings(cfg)["role_access"] or {}
    if role and role in ra:
        lim = min(lim, class_rank(ra[role]))
    return lim


def annotate(project_dir, cfg, chunks):
    """Re-apply the CURRENT labels and document headers at query time, so a relabel, a new owner or a
    'superseded_by' takes effect immediately - even before the index is rebuilt."""
    ds = docmeta.data_settings(cfg)
    classes = load_classes(project_dir)
    cur = {fn: (m, sha) for fn, (m, _body, sha) in docmeta.read_docs(project_dir).items()}
    out = []
    for c in chunks:
        if c["source"] == "infra-map":
            out.append(dict(c, fresh={"status": "map", "note": "infrastructure map (rediscovered from sources)"}))
            continue
        m, sha = cur.get(c["source"], (c.get("meta") or {}, c.get("doc_sha", "")))
        out.append(dict(c, cls=classes.get(c["source"], "internal"), meta=chunk_meta(m), doc_sha=sha,
                        fresh=docmeta.freshness(m, ds["review_days"], ds["max_age_days"])))
    return out


def model_limit(cfg, audience="model"):
    """Privacy boundary for models: a cloud model - or an outside AI client (audience 'cloud') - receives at most
    privacy.cloud_max_class. A local model gets the project ceiling. audience 'api' = the read-only data API."""
    lim = class_rank(settings(cfg)["max_class"])
    if audience == "api":
        return lim
    if audience == "cloud" or privacy.is_cloud_model(cfg):
        lim = min(lim, class_rank(privacy.settings(cfg)["cloud_max_class"]))
    return lim


def search(project_dir, cfg, query, mode=None, top_k=None, all_modes=False, role=None, audience="model"):
    s = settings(cfg)
    ds = docmeta.data_settings(cfg)
    mode = mode or s["mode"]
    top_k = int(top_k or s["top_k"])
    allowed = min(role_limit(cfg, role), model_limit(cfg, audience))
    idx = load_index(project_dir)
    note = ""
    if idx and idx["meta"].get("embedder") == embedder_key(cfg):
        chunks = idx["chunks"]
    else:
        chunks = chunk_docs(project_dir, cfg)
        if mode != "keyword":
            note = "index missing or built with another embedder - vector search unavailable until you build it"
    chunks = annotate(project_dir, cfg, chunks)
    blocked = sum(1 for c in chunks if class_rank(c["cls"]) > allowed)  # access policy: label above what this role may see
    chunks = [c for c in chunks if class_rank(c["cls"]) <= allowed]
    gate = set()
    if ds["quality_gate"] == "block":
        from . import data  # imported here: data.py imports this module
        gate = data.blocking_docs(project_dir, cfg)
    quarantine = security.settings(cfg)["quarantine_injected_docs"]
    keep, withheld, quarantined = [], [], []
    for c in chunks:
        st, why = c["fresh"]["status"], None
        if quarantine and security.injection(c["text"]):  # poisoned passages never reach the model
            quarantined.append(c["id"])
            continue
        if st == "superseded":
            why = c["fresh"]["note"]
        elif st == "stale" and ds["stale_policy"] == "exclude":
            why = "stale - " + c["fresh"]["note"]
        elif c["source"] in gate:
            why = "quality gate - the document has a blocking quality issue"
        elif ds["rules"]["no_secrets"] and security.SECRET.search(c["text"]):
            why = "contains a secret"
        if why:
            withheld.append({"id": c["id"], "why": why})
        else:
            keep.append(c)
    chunks = keep
    extra = {"note": note, "blocked": blocked, "quarantined": quarantined, "withheld": withheld,
             "role": role or "", "limit": CLASSES[allowed]}
    if not chunks:
        return dict({"keyword": [], "vector": [], "hybrid": []}, **extra) if all_modes else []
    kw = bm25(chunks, query)
    has_v = all("v" in c for c in chunks)
    vs = [0.0] * len(chunks)
    if has_v:
        qv = embed([query], cfg, "query")[0]
        vs = [cosine(qv, c["v"]) for c in chunks]
    # authoritative + recent sources win ties and close calls
    pref = ds["prefer_authoritative"]
    w = [((1.2 if (c.get("meta") or {}).get("authoritative") else 1.0) * WEIGHT.get(c["fresh"]["status"], 1.0)) if pref else 1.0
         for c in chunks]
    kw_rank = {i: r for r, i in enumerate(sorted(range(len(chunks)), key=lambda i: -kw[i] * w[i]))}
    v_rank = {i: r for r, i in enumerate(sorted(range(len(chunks)), key=lambda i: -vs[i] * w[i]))}
    rrf = [((1 / (60 + kw_rank[i]) if kw[i] > 0 else 0) + (1 / (60 + v_rank[i]) if has_v else 0)) * w[i] for i in range(len(chunks))]

    def pack(order, score_of, m):
        res = []
        for i in order:
            sc = score_of(i)
            if m == "keyword" and sc <= 0:
                continue
            if m == "vector" and sc < float(s["min_score"]):
                continue
            c = chunks[i]
            meta = c.get("meta") or {}
            res.append(dict(id=c["id"], source=c["source"], heading=c.get("heading", ""), text=c["text"], cls=c["cls"],
                            score=round(sc, 4), bm25=round(kw[i], 3), cosine=round(vs[i], 4),
                            kw_rank=kw_rank[i] + 1, vec_rank=v_rank[i] + 1 if has_v else None, boost=round(w[i], 2),
                            owner=meta.get("owner", ""), updated=str(meta.get("updated", "")), authoritative=bool(meta.get("authoritative")),
                            title=meta.get("title", ""), fresh=c["fresh"]["status"], fresh_note=c["fresh"].get("note", ""),
                            doc_sha=c.get("doc_sha", "")))
            if len(res) >= top_k:
                break
        return res

    k_res = pack(sorted(range(len(chunks)), key=lambda i: -kw[i] * w[i]), lambda i: kw[i], "keyword")
    v_res = pack(sorted(range(len(chunks)), key=lambda i: -vs[i] * w[i]), lambda i: vs[i], "vector") if has_v else []
    h_res = pack(sorted(range(len(chunks)), key=lambda i: -rrf[i]), lambda i: rrf[i], "hybrid") if has_v else k_res
    if all_modes:
        return dict({"keyword": k_res, "vector": v_res, "hybrid": h_res}, **extra)
    return {"keyword": k_res, "vector": v_res or k_res, "hybrid": h_res}[mode]
