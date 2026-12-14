"""Model router: picks the model for each request instead of sending everything to one model.

Idea from the Microsoft Learn path "Architect AI solutions for business productivity", module
"Evaluate costs and benefits of AI solutions" (model router unit): route by task type and complexity,
send simple work to a small / cheap model and complex work to a strong one, add a fallback model for
failures and an optional canary share for trying a new model on a slice of traffic.

This router is part of the harness (no Microsoft service is involved). The task is classified with a
transparent heuristic (keywords + length), not a trained model: check the 'route' event in the trace,
or run `python run.py --route "some task"`, to see exactly why a model was picked.

Privacy wins over cost: with privacy.local_only on, a rule that points at a model running off this
machine is skipped. The context is built AFTER routing, so a cloud model only ever receives passages
up to privacy.cloud_max_class.
"""
import hashlib, re
from . import privacy

STRATEGIES = ("off", "cost", "performance", "accuracy", "hybrid")
TASK_TYPES = ("summarization", "classification", "extraction", "reasoning", "conversation")
COMPLEXITY = ("simple", "moderate", "complex")
DEFAULTS = dict(strategy="off", rules=[], fallback={}, canary={})

TYPE_WORDS = {
    "summarization": r"\b(summari[sz]e|summary|tl;?dr|recap|condense|key points|brief me|digest)\b",
    "classification": r"\b(classify|categori[sz]e|which (category|team|queue|department)|triage|label (this|it)|priority of|route this|is this (a|an))\b",
    "extraction": r"\b(extract|pull out|list (all|the|every)|find (all|the)|what is the (date|amount|number|total|email)|parse|fill in the fields)\b",
    "reasoning": r"\b(why|analy[sz]e|compare|trade-?offs?|plan|design|root cause|debug|investigate|evaluate|recommend|should (we|i)|what if|explain how|diagnose)\b",
}
_TYPE_RE = {k: re.compile(v, re.I) for k, v in TYPE_WORDS.items()}
_STEPS = re.compile(r"(\bthen\b|\bafter that\b|\bfinally\b|^\s*\d+[.)]\s|\band also\b)", re.I | re.M)


def settings(cfg):
    s = dict(DEFAULTS)
    s.update((cfg or {}).get("router") or {})
    if s.get("strategy") not in STRATEGIES:
        s["strategy"] = "off"
    s["rules"] = [r for r in s.get("rules") or [] if isinstance(r, dict) and (r.get("id") or r.get("provider"))]
    s["fallback"] = s.get("fallback") if isinstance(s.get("fallback"), dict) else {}
    s["canary"] = s.get("canary") if isinstance(s.get("canary"), dict) else {}
    return s


def classify(task):
    """-> {type, complexity, score, words, signals}. Heuristic: keyword families + length + steps + questions."""
    t = str(task or "")
    words = len(t.split())
    counts = {k: len(r.findall(t)) for k, r in _TYPE_RE.items()}
    best = max(counts, key=lambda k: (counts[k], -list(TASK_TYPES).index(k)))
    ttype = best if counts[best] else "conversation"
    reasons = counts["reasoning"]
    steps = len(_STEPS.findall(t))
    questions = max(0, t.count("?") - 1)
    score = words / 80 + reasons * 1.0 + steps * 0.5 + questions * 0.5
    complexity = "simple" if score < 1.0 else ("moderate" if score < 2.5 else "complex")
    signals = f"{words} words, {reasons} reasoning cue(s), {steps} step cue(s), {questions + (1 if '?' in t else 0)} question(s)"
    return dict(type=ttype, complexity=complexity, score=round(score, 2), words=words, signals=signals)


def _match(rule, feat, task):
    w = str(rule.get("when") or "any")
    if w == "any":
        return True
    k, _, v = w.partition(":")
    v = v.strip()
    if k == "complexity":
        return feat["complexity"] == v
    if k == "min_complexity":
        return v in COMPLEXITY and COMPLEXITY.index(feat["complexity"]) >= COMPLEXITY.index(v)
    if k == "type":
        return feat["type"] == v
    if k == "keyword":
        return bool(v) and v.lower() in str(task).lower()
    return False


def _model(base, pick):
    m = dict(base, provider=pick.get("provider") or base.get("provider"), id=pick.get("id") or base.get("id"))
    if pick.get("effort"):
        m["effort"] = pick["effort"]
    return m


def route(cfg, task, run_id=""):
    """-> (model dict to use, decision dict for the trace)."""
    s = settings(cfg)
    base = dict(cfg.get("model") or {})
    feat = classify(task)
    if s["strategy"] == "off":
        return base, dict(feat, strategy="off", rule=None, why="router off: the project model answers everything", changed=False)
    pick, why, rule = None, "no rule matched: project model", None
    for i, r in enumerate(s["rules"]):
        if _match(r, feat, task):
            pick, rule = r, i + 1
            why = f"rule {i + 1} ({r.get('when', 'any')})" + (f": {r['why']}" if r.get("why") else "")
            break
    c = s["canary"]
    try:
        pct = max(0, min(int(c.get("percent") or 0), 100))
    except (TypeError, ValueError):
        pct = 0
    if c.get("id") and pct:
        bucket = int(hashlib.sha256(str(run_id).encode()).hexdigest()[:6], 16) % 100  # same run id -> same answer
        if bucket < pct:
            pick, rule, why = c, "canary", f"canary: {pct}% of runs try {c.get('provider')}/{c.get('id')} (this run is in bucket {bucket})"
    if not pick:
        return base, dict(feat, strategy=s["strategy"], rule=None, why=why, changed=False)
    m = _model(base, pick)
    if privacy.settings(cfg)["local_only"] and privacy.location(m.get("provider", "")) != "local":
        return base, dict(feat, strategy=s["strategy"], rule=rule, why=why + " - SKIPPED: local-only privacy boundary", changed=False, blocked=True)
    return m, dict(feat, strategy=s["strategy"], rule=rule, why=why,
                   changed=(m.get("provider"), m.get("id")) != (base.get("provider"), base.get("id")))


def fallback_model(cfg):
    """The backup model used when the chosen one fails before answering (None if not set or not allowed)."""
    fb = settings(cfg)["fallback"]
    if not fb.get("id") and not fb.get("provider"):
        return None
    m = _model(dict(cfg.get("model") or {}), fb)
    if privacy.settings(cfg)["local_only"] and privacy.location(m.get("provider", "")) != "local":
        return None
    return m


def targets(cfg):
    """Every model the router may send a request to (for the privacy boundary and the model table)."""
    s = settings(cfg)
    out = []
    if s["strategy"] != "off":
        out += [dict(r, role=f"rule {i + 1} ({r.get('when', 'any')})") for i, r in enumerate(s["rules"])]
        if s["canary"].get("id"):
            out.append(dict(s["canary"], role=f"canary {s['canary'].get('percent', 0)}%"))
    if s["fallback"].get("id"):
        out.append(dict(s["fallback"], role="fallback on failure"))
    return out


PRESETS = {
    # strategy -> rules built from a small and a strong model (filled in by the builder)
    "cost": [dict(when="complexity:simple", tier="small", why="simple requests do not need the strong model"),
             dict(when="type:classification", tier="small", why="classification is cheap work"),
             dict(when="type:extraction", tier="small", why="extraction is cheap work")],
    "performance": [dict(when="complexity:simple", tier="small", why="fastest answer for short requests")],
    "accuracy": [dict(when="min_complexity:moderate", tier="strong", why="anything non-trivial gets the strongest model")],
    "hybrid": [dict(when="complexity:simple", tier="small", why="simple -> small model"),
               dict(when="complexity:complex", tier="strong", why="complex -> strongest model")],
}
