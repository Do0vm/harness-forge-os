"""Document metadata (front matter) and freshness.

Every company document can start with a small header, like docs-as-code sites use:

    ---
    title: Refund policy
    owner: team-support
    updated: 2026-11-02
    review_days: 90
    tags: [refunds, policy]
    authoritative: true
    system_of_record: Zendesk Guide > Policies
    ---

The header is metadata, not content: it is stripped before chunking and kept next to
every chunk, so retrieval can prefer authoritative, recent documents and the trace can
show where each fact came from (lineage). Sensitivity labels are NOT set here - they
live in context/classification.json and are owned by governance, not by the author.
"""
import datetime, glob, hashlib, os, re

KEYS = ["title", "owner", "updated", "review_days", "tags", "authoritative", "superseded_by", "system_of_record"]

# data-handling policy for the project (agent.json "data"); used by retrieval, the catalog and the quality rules
DATA_DEFAULTS = dict(
    platform="Local files (this project)", governance_tool="This project (labels + rules in the repo)",
    taxonomy=[],             # allowed tags: one shared vocabulary instead of everyone inventing their own
    role_access={},          # role -> highest sensitivity label that role may retrieve (can only tighten rag.max_class)
    review_days=180,         # a document is 'due for review' after this many days (a document can override it)
    max_age_days=365,        # older than this = stale
    stale_policy="exclude",  # exclude | warn | off  - stale documents are not given to the model
    prefer_authoritative=True,
    quality_gate="warn",     # off | warn | block - block: documents with a blocking quality issue are not retrievable
    enrich_embeddings=True,  # embed title + section + tags with each chunk (better semantic matches)
    rules=dict(require_owner=True, require_updated=True, require_tags=True, naming=True, min_chars=80,
               no_secrets=True, no_pii_in_public=True, duplicates=True, schema_documented=True),
)


def data_settings(cfg):
    d = dict(DATA_DEFAULTS)
    d.update({k: v for k, v in ((cfg or {}).get("data") or {}).items() if k != "rules"})
    d["rules"] = dict(DATA_DEFAULTS["rules"], **(((cfg or {}).get("data") or {}).get("rules") or {}))
    return d


FM = re.compile(r"\A﻿?---[ \t]*\r?\n(.*?)\r?\n---[ \t]*(?:\r?\n|\Z)", re.S)
DOC_EXT = (".md", ".txt", ".csv", ".json")


def _value(v):
    v = v.strip()
    if v.startswith("[") and v.endswith("]"):
        return [x.strip().strip("'\"") for x in v[1:-1].split(",") if x.strip()]
    if v.lower() in ("true", "yes"):
        return True
    if v.lower() in ("false", "no"):
        return False
    if re.fullmatch(r"-?\d+", v):
        return int(v)
    return v.strip("'\"")


def split(text):
    """-> (meta dict, body). Text without a header returns ({}, text)."""
    m = FM.match(text or "")
    if not m:
        return {}, text or ""
    meta = {}
    for line in m.group(1).splitlines():
        if ":" in line and not line.lstrip().startswith("#"):
            k, v = line.split(":", 1)
            meta[k.strip().lower()] = _value(v)
    return meta, text[m.end():]


def render(meta, body):
    """Write the header back in a fixed key order (unknown keys kept at the end)."""
    lines = []
    for k in KEYS + sorted(k for k in meta if k not in KEYS):
        v = meta.get(k)
        if v in (None, "", [], False) and k != "authoritative":
            continue
        if k == "authoritative" and not v:
            continue
        if isinstance(v, list):
            v = "[" + ", ".join(str(x) for x in v) + "]"
        elif isinstance(v, bool):
            v = "true" if v else "false"
        lines.append(f"{k}: {v}")
    body = (body or "").lstrip("\n")
    return ("---\n" + "\n".join(lines) + "\n---\n\n" + body) if lines else body


def parse_date(v):
    if isinstance(v, datetime.date):
        return v
    try:
        return datetime.date.fromisoformat(str(v).strip()[:10])
    except ValueError:
        return None


def freshness(meta, review_days=180, max_age_days=365, today=None):
    """fresh / due (review date passed) / stale (older than the maximum age) / unknown (no date) / superseded."""
    today = today or datetime.date.today()
    if meta.get("superseded_by"):
        return dict(status="superseded", age_days=None, review_by=None, note=f"replaced by {meta['superseded_by']}")
    d = parse_date(meta.get("updated")) if meta.get("updated") else None
    if not d:
        return dict(status="unknown", age_days=None, review_by=None,
                    note="no 'updated' date" if not meta.get("updated") else f"'updated: {meta['updated']}' is not a date (YYYY-MM-DD)")
    age = (today - d).days
    rd = int(meta.get("review_days") or review_days)
    review_by = (d + datetime.timedelta(days=rd)).isoformat()
    if age > int(max_age_days):
        return dict(status="stale", age_days=age, review_by=review_by, note=f"last updated {d.isoformat()} ({age} days ago)")
    if age > rd:
        return dict(status="due", age_days=age, review_by=review_by, note=f"review was due {review_by}")
    return dict(status="fresh", age_days=age, review_by=review_by, note=f"updated {d.isoformat()}")


def doc_paths(project_dir):
    return [p for p in sorted(glob.glob(os.path.join(project_dir, "context", "docs", "*")))
            if os.path.isfile(p) and p.lower().endswith(DOC_EXT)]


def read_docs(project_dir):
    """{filename: (meta, body, sha12)} for every company document."""
    out = {}
    for p in doc_paths(project_dir):
        raw = open(p, encoding="utf-8", errors="ignore").read()
        meta, body = split(raw)
        out[os.path.basename(p)] = (meta, body, hashlib.sha256(raw.encode("utf-8", "ignore")).hexdigest()[:12])
    return out


TAG = re.compile(r"[^a-z0-9 _\-]")


def _one_line(v, n=200):
    """Header values are single short lines: no newlines, no '---', no brackets (they could break the header)."""
    return re.sub(r"\s+", " ", str(v)).replace("---", "-").strip()[:n]


def clean_fields(fields):
    """Validate header values from a form. Raises ValueError on a bad date or number."""
    out = {}
    for k, v in (fields or {}).items():
        k = str(k).strip().lower()
        if k not in KEYS:
            continue
        if k == "tags":
            items = v.split(",") if isinstance(v, str) else list(v or [])
            v = list(dict.fromkeys(t for t in (TAG.sub("", _one_line(x, 40).lower()).strip() for x in items) if t))[:20]
        elif k == "review_days":
            v = "" if v in (None, "") else max(1, min(int(v), 3650))
        elif k == "authoritative":
            v = v is True or str(v).lower() in ("true", "yes", "1", "on")
        elif k == "updated":
            v = _one_line(v, 10)
            if v and not parse_date(v):
                raise ValueError(f"updated must be a date like 2026-12-01, not '{v}'")
        elif k == "superseded_by":
            v = os.path.basename(_one_line(v))
        else:
            v = _one_line(v).replace("[", "(").replace("]", ")")
        out[k] = v
    return out


def set_meta(path, fields):
    """Update header fields of one document in place; body untouched. Empty values remove a field."""
    raw = open(path, encoding="utf-8", errors="ignore").read()
    meta, body = split(raw)
    for k, v in clean_fields(fields).items():
        if v in (None, "", []):
            meta.pop(k, None)
        else:
            meta[k] = v
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(render(meta, body))
    return meta
