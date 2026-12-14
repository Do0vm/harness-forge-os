"""Privacy boundaries for models: what personal data and which documents a model may see, where it runs,
and how long the harness keeps what it saw.

  pii_to_model         off | mask | pseudonymize
                       mask:         emails, phone numbers, card numbers ... become [EMAIL] before the model sees them
                       pseudonymize: they become [EMAIL_1]; the harness swaps the real value back into tool inputs
                                     and the final answer, so tools still work but the model provider never sees it
  mask_pii_in_traces   traces and the audit log on disk get the same masking (the live view is unchanged)
  cloud_max_class      highest sensitivity label a CLOUD model, cloud embedder or external AI client may receive
  local_only           refuse to run when the model, embedder or a subagent model is not on this machine
  trace_retention_days traces older than this are deleted when a run starts (0 = keep)
"""
import glob, os, re, time
from urllib.parse import urlparse

DEFAULTS = dict(pii_to_model="off", pii_types=["email", "phone", "card", "iban", "national_id"],
                mask_pii_in_traces=False, cloud_max_class="internal", local_only=False, trace_retention_days=0)
PII_TYPES = {
    "email": "Email addresses",
    "phone": "Phone numbers",
    "card": "Payment card numbers (checksum-verified)",
    "iban": "Bank account numbers (IBAN)",
    "national_id": "ID numbers (SA ID with checksum, US SSN)",
}
CLOUD_PROVIDERS = {"anthropic"}
CLOUD_EMBEDDERS = {"voyage"}

EMAIL = re.compile(r"(?<![\w.+-])[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
SA_ID = re.compile(r"(?<![\d\w])\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{7}(?![\d\w])")
SSN = re.compile(r"(?<![\d\w-])\d{3}-\d{2}-\d{4}(?![\d\w-])")
CARD = re.compile(r"(?<![\d\w])(?:\d[ -]?){12,18}\d(?![\d\w])")
IBAN = re.compile(r"\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b")
PHONE = re.compile(r"(?<![\w-])(?!\d{4}-\d{2}-\d{2}(?!\d))\+?\(?\d[\d\s\-()]{7,}\d(?![\w-])")
TOKEN = re.compile(r"\[(EMAIL|PHONE|CARD|IBAN|NATIONAL_ID)_\d+\]")


def settings(cfg):
    s = dict(DEFAULTS)
    s.update((cfg or {}).get("privacy") or {})
    if s["pii_to_model"] not in ("off", "mask", "pseudonymize"):
        s["pii_to_model"] = "off"
    s["pii_types"] = [t for t in s.get("pii_types") or [] if t in PII_TYPES]
    return s


def _luhn(digits):
    total, alt = 0, False
    for ch in reversed(digits):
        d = int(ch)
        if alt:
            d = d * 2 - 9 if d > 4 else d * 2
        total += d
        alt = not alt
    return total % 10 == 0


def _iban_ok(v):
    s = v.replace(" ", "")
    if not 15 <= len(s) <= 34:
        return False
    s = s[4:] + s[:4]
    try:
        return int("".join(str(int(c, 36)) for c in s)) % 97 == 1
    except ValueError:
        return False


# (type, pattern, validator) - order matters: the most specific patterns run first
RULES = [
    ("email", EMAIL, None),
    ("national_id", SA_ID, lambda v: _luhn(v)),
    ("national_id", SSN, None),
    ("card", CARD, lambda v: 13 <= len(re.sub(r"\D", "", v)) <= 19 and _luhn(re.sub(r"\D", "", v))),
    ("iban", IBAN, _iban_ok),
    ("phone", PHONE, lambda v: 9 <= len(re.sub(r"\D", "", v)) <= 15),
]


def mask_text(text, types=None, token=None):
    """Replace personal data in text. token(kind, value) -> replacement; default '[KIND]'."""
    if not text or not isinstance(text, str):
        return text
    types = set(types if types is not None else PII_TYPES)
    token = token or (lambda kind, value: f"[{kind.upper()}]")
    for kind, pat, ok in RULES:
        if kind not in types:
            continue
        text = pat.sub(lambda m: token(kind, m.group(0)) if (ok is None or ok(m.group(0))) else m.group(0), text)
    return text


def mask_obj(obj, types=None):
    if isinstance(obj, str):
        return mask_text(obj, types)
    if isinstance(obj, dict):
        return {k: mask_obj(v, types) for k, v in obj.items()}
    if isinstance(obj, list):
        return [mask_obj(v, types) for v in obj]
    return obj


class Masker:
    """One per run (shared with subagents), so the same value always gets the same pseudonym."""

    def __init__(self, cfg):
        s = settings(cfg)
        self.mode, self.types = s["pii_to_model"], s["pii_types"]
        self.fwd, self.back, self.count = {}, {}, 0

    @property
    def on(self):
        return self.mode != "off" and bool(self.types)

    def _token(self, kind, value):
        self.count += 1
        if self.mode == "mask":
            return f"[{kind.upper()}]"
        if value not in self.fwd:
            n = sum(1 for t in self.back if t.startswith("[" + kind.upper() + "_")) + 1
            tok = f"[{kind.upper()}_{n}]"
            self.fwd[value], self.back[tok] = tok, value
        return self.fwd[value]

    def mask(self, text):
        return mask_text(text, self.types, self._token) if self.on else text

    def unmask(self, text):
        if self.mode != "pseudonymize" or not isinstance(text, str):
            return text
        return TOKEN.sub(lambda m: self.back.get(m.group(0), m.group(0)), text)

    def unmask_obj(self, obj):
        if isinstance(obj, str):
            return self.unmask(obj)
        if isinstance(obj, dict):
            return {k: self.unmask_obj(v) for k, v in obj.items()}
        if isinstance(obj, list):
            return [self.unmask_obj(v) for v in obj]
        return obj


# ------------------------------------------------------------------ where each model runs
def _host_local(url):
    h = (urlparse(url if "://" in url else "http://" + url).hostname or "").lower()
    return h in ("localhost", "::1", "0.0.0.0") or h.startswith("127.")


def location(provider):
    """local | cloud | remote (an Ollama server on another machine) | none"""
    if provider in CLOUD_PROVIDERS or provider in CLOUD_EMBEDDERS:
        return "cloud"
    if provider == "ollama":
        return "local" if _host_local(os.environ.get("OLLAMA_HOST", "http://localhost:11434")) else "remote"
    if provider in ("mock", "hash"):
        return "local"
    return "cloud"


def is_cloud_model(cfg):
    return location((cfg.get("model") or {}).get("provider", "")) != "local"


def is_cloud_embedder(cfg):
    return location((cfg.get("rag") or {}).get("embedder", "hash")) != "local"


def boundary_problems(cfg):
    """With local_only on: every component that would send data off this machine."""
    out = []
    m = cfg.get("model") or {}
    if location(m.get("provider", "")) != "local":
        out.append(f"model {m.get('provider')}/{m.get('id')} runs {location(m.get('provider', ''))}")
    e = (cfg.get("rag") or {}).get("embedder", "hash")
    if location(e) != "local":
        out.append(f"embedder '{e}' runs {location(e)}")
    for s in cfg.get("mcp_servers", []):
        if s.get("enabled") and s.get("transport") == "http" and not _host_local(s.get("url", "")):
            out.append(f"MCP server '{s['name']}' is remote ({s.get('url')})")
    return out


def models(cfg, rank, classes):
    """One row per model the harness talks to: where it runs, the most sensitive data it may receive, personal data
    handling, and which tools it can invoke. rank(label) -> int, classes = ordered label names."""
    s = settings(cfg)
    ceiling = rank((cfg.get("rag") or {}).get("max_class", "internal"))
    cloud_cap = min(ceiling, rank(s["cloud_max_class"]))
    tools = [t for t in cfg.get("tools", []) if t.get("permission") != "off"]
    cnt = lambda ts: {p: sum(1 for t in ts if t.get("permission") == p) for p in ("allow", "ask", "deny")}
    m = cfg.get("model") or {}
    loc = location(m.get("provider", ""))
    rows = [dict(kind="main", name="main agent", provider=m.get("provider"), model=m.get("id"), where=loc,
                 max_class=classes[ceiling if loc == "local" else cloud_cap], pii=s["pii_to_model"],
                 tools=[t["name"] for t in tools], perms=cnt(tools))]
    for sub in cfg.get("subagents", []):
        if not sub.get("enabled", True):
            continue
        st = [t for t in tools if t["name"] in set(sub.get("tools", []))]
        rows.append(dict(kind="subagent", name=sub["name"], provider=m.get("provider"), model=sub.get("model") or m.get("id"),
                         where=loc, max_class=classes[ceiling if loc == "local" else cloud_cap] if sub.get("retrieve", True) else "none (no retrieval)",
                         pii=s["pii_to_model"], tools=[t["name"] for t in st], perms=cnt(st)))
    e = (cfg.get("rag") or {}).get("embedder", "hash")
    el = location(e)
    rows.append(dict(kind="embedder", name="embedding model", provider=e, model=(cfg.get("rag") or {}).get("model") or e, where=el,
                     max_class=classes[ceiling if el == "local" else cloud_cap], pii="documents are embedded as written",
                     tools=[], perms=cnt([])))
    rows.append(dict(kind="external", name="external AI clients (MCP knowledge server)", provider="any", model="client's own",
                     where="cloud (assumed)", max_class=classes[cloud_cap], pii="as stored", tools=["search_knowledge", "get_catalog", "lookup_component"],
                     perms={"allow": 3, "ask": 0, "deny": 0}))
    for t in router_targets(cfg):  # models the model router may switch to: same tools, their own data boundary
        tl = location(t.get("provider") or m.get("provider", ""))
        skipped = s["local_only"] and tl != "local"
        rows.append(dict(kind="router", name=f"routed model · {t['role']}", provider=t.get("provider") or m.get("provider"),
                         model=t.get("id") or m.get("id"), where=tl + (" (skipped: local only)" if skipped else ""),
                         max_class="none (never used)" if skipped else classes[ceiling if tl == "local" else cloud_cap],
                         pii=s["pii_to_model"], tools=[x["name"] for x in tools], perms=cnt(tools)))
    return rows


def router_targets(cfg):
    try:
        from . import router
        return router.targets(cfg)
    except Exception:
        return []


def router_boundary(cfg):
    """Router models that would run off this machine (shown in the UI; with local_only on, the router skips them)."""
    base = (cfg.get("model") or {}).get("provider", "")
    out = []
    for t in router_targets(cfg):
        loc = location(t.get("provider") or base)
        if loc != "local":
            out.append(f"router {t['role']}: {t.get('provider') or base}/{t.get('id')} runs {loc}")
    return out


def prune_traces(project_dir, days):
    """Delete traces older than `days` (0 = keep). Returns how many were removed."""
    if not days or int(days) <= 0:
        return 0
    cut = time.time() - int(days) * 86400
    n = 0
    for p in glob.glob(os.path.join(project_dir, "traces", "*.jsonl")):
        try:
            if os.path.getmtime(p) < cut:
                os.remove(p)
                n += 1
        except OSError:
            pass
    return n
