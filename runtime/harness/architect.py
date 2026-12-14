"""The architect's view of this agent, built from the Microsoft Learn learning path
"Architect AI solutions for business productivity" (11 modules):
https://learn.microsoft.com/en-us/training/paths/architect-agentic-ai-business-solutions/

Each rule from the path is either enforced by the harness (router, fallback, gates, audit trail, privacy, guardrails)
or measured here from the project's real files, so the scorecard is evidence, not paperwork. Microsoft products the
path names (Foundry, Copilot Studio, Purview, Azure Monitor...) are NOT connected: they appear only as names you can
record. The rules are paraphrased; read the modules for the full guidance.
"""
import copy, datetime, json, os, re

LEARN = "https://learn.microsoft.com/en-us/training/paths/architect-agentic-ai-business-solutions/"
MOD_URL = {3: "https://learn.microsoft.com/en-us/training/modules/design-overall-ai-strategy-business-solutions/",
           4: "https://learn.microsoft.com/en-us/training/modules/evaluate-costs-benefits-ai-powered-business-solution/",
           5: "https://learn.microsoft.com/en-us/training/modules/design-ai-agents-business-solutions/",
           10: "https://learn.microsoft.com/en-us/training/modules/design-alm-process-ai-powered-business-solutions/",
           11: "https://learn.microsoft.com/en-us/training/modules/design-responsible-ai-security-governance-risk-management-compliance/"}

RAI = [("fairness", "Fairness", "Treats people and groups the same way: test with varied names, languages and situations."),
       ("reliability", "Reliability and safety", "Behaves as intended, including on bad input: tests, red team, guards."),
       ("privacy", "Privacy and security", "Personal and confidential data protected: masking, labels, secrets in .env only."),
       ("inclusiveness", "Inclusiveness", "Works for everyone who needs it: plain language, accessible answers, a supportive fallback."),
       ("transparency", "Transparency", "People can see what it did and why: traces, sources cited, an agent card."),
       ("accountability", "Accountability", "Named people answer for it: owner, approver, audit trail.")]
BUSINESS_ROLES = [("executive_sponsor", "Executive sponsor", "Sets direction and funding; approves the risk posture."),
                  ("coe_lead", "AI CoE lead", "Coordinates strategy and governance; prioritises use cases by value."),
                  ("product_owner", "Product owner", "Owns the outcome, acceptance criteria, roadmap and budget."),
                  ("domain_specialist", "Domain specialist", "Checks the answers are right in business context."),
                  ("data_owner", "Data owner / steward", "Approves data access; owns classification and lineage."),
                  ("rai_officer", "Responsible AI / compliance", "Sets ethical guidelines, reviews model risk."),
                  ("change_lead", "Change + skilling lead", "Training per persona, adoption playbook.")]
CRITERIA_CATS = ["business value", "operational efficiency", "user experience", "quality and accuracy", "risk and compliance", "scalability"]
TRIGGERS = ["user", "schedule", "event"]
REGULATIONS = ["POPIA (South Africa)", "GDPR (EU)", "EU AI Act", "CCPA / CPRA (California)", "LGPD (Brazil)", "DPDP Act (India)",
               "HIPAA", "PCI DSS", "FINRA / SEC", "FERPA", "NIST AI RMF (framework)", "ISO/IEC 42001 (framework)"]
TCO_DOMAINS = ["infrastructure", "development + integration", "data preparation", "expertise", "operations"]
TCO = {"build": ["High", "High", "High", "High", "High"], "buy": ["Low", "Low", "Low", "Low", "Medium"],
       "extend": ["Medium", "Medium", "High", "Medium", "Medium"]}
TCO_PTS = {"Low": 1, "Medium": 2, "High": 3}
APPROACH = {"build": "Build custom (your own agent, models, integrations)",
            "buy": "Buy (a ready-made SaaS agent)",
            "extend": "Extend (add your data and actions to an existing assistant)"}
DECISION_STEPS = ["Capture business requirements", "Score strategic importance", "Assess vendor (buy) options", "Check extend feasibility",
                  "Check custom-build feasibility", "Compare total cost of ownership", "Forecast ROI (time saved, cost avoided, errors, throughput)",
                  "Weighted scoring", "Pick the best value-to-cost option"]

DEFAULTS = dict(
    registry=dict(owner="", purpose="", maker="", approver="", admin="", security_reviewer="", risk_level="", retire_when=""),
    roles={k: "" for k, _t, _p in BUSINESS_ROLES},
    goals=dict(northstar="", criteria=[]),
    triggers=[dict(kind="user", detail="a person asks (chat, CLI or the Forge RUN page)")],
    compliance=dict(jurisdictions=[], regulations=[], residency="", dpia=False, approved_by="", notes=""),
    rai={k: dict(ok=False, note="") for k, _t, _p in RAI},
    rai_reviewer="", rai_date="",
    business=dict(approach="", vendors="", drivers=dict(uniqueness=3, strategic=3, horizon=3, compliance=3, expertise=3),
                  roi=dict(hours_saved_month=0, hourly_cost=0, cost_avoided_month=0, error_cost_avoided_month=0, runs_month=0,
                           build_cost=0, maintain_month=0, licence_month=0, cost_per_run=0)),
    prompt=dict(purpose="", owner="", version="1.0.0", updated="", risk="", grounding=[]),
    test_plan=dict(scope="", test_data="", roles=""),
)


def settings(cfg):
    a = copy.deepcopy(DEFAULTS)
    got = (cfg or {}).get("architect") or {}
    for k, v in got.items():
        if k in a and isinstance(a[k], dict) and isinstance(v, dict):
            a[k].update(v)
        elif k in a:
            a[k] = v
    for k in ("drivers", "roi"):
        a["business"][k] = dict(DEFAULTS["business"][k], **(a["business"].get(k) or {}))
    return a


def clean(cfg):
    """Validate what the builder sends (mutates cfg). Free text is cut; numbers are clamped; enums are checked."""
    a = settings(cfg)
    one = lambda v, n=200: re.sub(r"[\r\n]+", " ", str(v or "")).strip()[:n]
    for k in a["registry"]:
        a["registry"][k] = one(a["registry"][k], 400 if k in ("purpose", "retire_when") else 80)
    if a["registry"]["risk_level"] not in ("", "low", "medium", "high"):
        a["registry"]["risk_level"] = ""
    a["roles"] = {k: one(a["roles"].get(k), 80) for k, _t, _p in BUSINESS_ROLES}
    crit = []
    for c in (a["goals"].get("criteria") or [])[:20]:
        if not isinstance(c, dict):
            continue
        try:
            tgt = float(c.get("target")) if str(c.get("target", "")).strip() != "" else ""
        except (TypeError, ValueError):
            tgt = ""
        crit.append(dict(category=c.get("category") if c.get("category") in CRITERIA_CATS else CRITERIA_CATS[0], text=one(c.get("text"), 300),
                         metric=one(c.get("metric"), 40), op=c.get("op") if c.get("op") in (">", ">=", "<", "<=") else ">=", target=tgt, by=one(c.get("by"), 10)))
    a["goals"] = dict(northstar=one(a["goals"].get("northstar"), 400), criteria=crit)
    a["triggers"] = [dict(kind=t.get("kind") if t.get("kind") in TRIGGERS else "user", detail=one(t.get("detail"), 200), cron=one(t.get("cron"), 60))
                     for t in (a.get("triggers") or [])[:10] if isinstance(t, dict)]
    c = a["compliance"]
    c["jurisdictions"] = [one(x, 60) for x in (c.get("jurisdictions") or [])[:20] if one(x, 60)]
    c["regulations"] = [one(x, 60) for x in (c.get("regulations") or [])[:30] if one(x, 60)]
    c["residency"], c["approved_by"], c["notes"], c["dpia"] = one(c.get("residency"), 200), one(c.get("approved_by"), 80), one(c.get("notes"), 600), bool(c.get("dpia"))
    a["rai"] = {k: dict(ok=bool((a["rai"].get(k) or {}).get("ok")), note=one((a["rai"].get(k) or {}).get("note"), 300)) for k, _t, _p in RAI}
    a["rai_reviewer"], a["rai_date"] = one(a.get("rai_reviewer"), 80), one(a.get("rai_date"), 10)
    b = a["business"]
    b["approach"] = b.get("approach") if b.get("approach") in ("", "build", "buy", "extend") else ""
    b["vendors"] = one(b.get("vendors"), 600)
    for k in DEFAULTS["business"]["drivers"]:
        try:
            b["drivers"][k] = max(1, min(int(b["drivers"].get(k, 3)), 5))
        except (TypeError, ValueError):
            b["drivers"][k] = 3
    for k in DEFAULTS["business"]["roi"]:
        try:
            b["roi"][k] = max(0.0, min(float(b["roi"].get(k) or 0), 1e9))
        except (TypeError, ValueError):
            b["roi"][k] = 0.0
    p = a["prompt"]
    for k in ("purpose", "owner", "version", "updated", "risk"):
        p[k] = one(p.get(k), 200)
    p["grounding"] = [one(x, 80) for x in (p.get("grounding") or [])[:20] if one(x, 80)]
    a["test_plan"] = {k: one((a.get("test_plan") or {}).get(k), 400) for k in ("scope", "test_data", "roles")}
    cfg["architect"] = a
    return cfg


# ------------------------------------------------------------------ prompt quality (module 3: prompt library + prompt engineering)
_RE = dict(
    clarity=re.compile(r"\byou are\b|\byour (job|role|task|goal)\b|\bact as\b", re.I),
    context=re.compile(r"\b(customers?|users?|team|company|staff|business|audience|polic(y|ies)|docs?|documents?|knowledge|data|context|runbooks?)\b", re.I),
    constraints=re.compile(r"\b(never|do not|don't|must not|only|no more than|at most|limit|without)\b", re.I),
    output=re.compile(r"\b(format|reply with|answer with|respond with|bullets?|json|table|sentences?|words|finish with|end with|output|report|summary)\b", re.I),
    few_shot=re.compile(r"\b(for example|example:|e\.g\.|for instance|sample answer)|<example", re.I),
    steps=re.compile(r"^\s*\d+[.)]\s", re.M),
    cot=re.compile(r"step[- ]by[- ]step|think (carefully|through)|reason (about|through)|chain[- ]of[- ]thought", re.I),
)
LEVELS = {1: "Basic", 2: "Guided", 3: "Structured", 4: "Optimized", 5: "Enterprise"}


def _conflicts(text):
    alw = {m.group(1).lower() for m in re.finditer(r"\balways ([a-z]+(?: [a-z]+)?)", text, re.I)}
    nev = {m.group(1).lower() for m in re.finditer(r"\b(?:never|do not|don't) ([a-z]+(?: [a-z]+)?)", text, re.I)}
    return sorted(alw & nev)


def prompt_lint(text, cfg=None, releases_n=0):
    from . import security, privacy
    t = str(text or "")
    comp = (((cfg or {}).get("context") or {}).get("company") or {})
    pil = [dict(key="clarity", label="Clarity: says who the agent is and the task, in direct words", ok=bool(_RE["clarity"].search(t))),
           dict(key="context", label="Context: business purpose, audience, data sources", ok=bool(_RE["context"].search(t) or comp.get("about"))),
           dict(key="constraints", label="Constraints: limits and 'do not' rules", ok=bool(_RE["constraints"].search(t))),
           dict(key="output", label="Output format: what the answer must look like", ok=bool(_RE["output"].search(t)))]
    pat = [dict(key="role", label="Role prompting", ok=pil[0]["ok"]),
           dict(key="ico", label="Instruction + context + output", ok=pil[0]["ok"] and pil[1]["ok"] and pil[3]["ok"]),
           dict(key="few_shot", label="Few-shot examples", ok=bool(_RE["few_shot"].search(t))),
           dict(key="multi_step", label="Multi-step flow (numbered steps)", ok=len(_RE["steps"].findall(t)) >= 2)]
    secrets = security.redact_secrets(t) != t
    pii = privacy.mask_text(t) != t
    conf = _conflicts(t)
    cots = len(_RE["cot"].findall(t))
    pit = [dict(key="long", label=f"Overly long ({len(t):,} characters, aim under 6,000)", hit=len(t) > 6000),
           dict(key="conflict", label="Conflicting instructions" + (f": always/never {', '.join(conf)}" if conf else ""), hit=bool(conf)),
           dict(key="no_context", label="Missing context", hit=not pil[1]["ok"]),
           dict(key="sensitive", label="Leaks sensitive data (keys, personal data)", hit=bool(secrets or pii)),
           dict(key="cot", label="Overuses chain-of-thought instructions", hit=cots > 2)]
    n = sum(p["ok"] for p in pil)
    meta = ((cfg or {}).get("architect") or {}).get("prompt") or {}
    meta_ok = all(meta.get(k) for k in ("owner", "version", "updated", "risk"))
    has_tests = bool((cfg or {}).get("evals"))
    level = 1
    if n >= 2 and pil[0]["ok"]:
        level = 2
    if n == 4 and not any(p["hit"] for p in pit if p["key"] in ("conflict", "sensitive")):
        level = 3
        if pat[2]["ok"]:
            level = 4
            if meta_ok and releases_n and has_tests:
                level = 5
    nxt = {1: "say who the agent is and add at least one more pillar", 2: "cover all four pillars without conflicts or sensitive data",
           3: "add one or two worked examples (few-shot)", 4: "fill the prompt metadata (owner, version, updated, risk), keep tests and cut a release",
           5: "keep it governed: review on every release"}[level]
    return dict(pillars=pil, patterns=pat, pitfalls=pit, level=level, level_name=LEVELS[level], next=nxt, chars=len(t),
                metadata_ok=meta_ok)


# ------------------------------------------------------------------ grounding data quality (module 2: five dimensions)
def grounding_quality(cat, cfg):
    docs = [s for s in cat["sources"] if s["kind"] == "document"]
    nd = len(docs) or 1
    gv = (cfg.get("governance") or {})
    tax = set((cat.get("taxonomy") or []))
    owned = sum(1 for d in docs if d["owner"] and d["label_set"])
    tagged = sum(1 for d in docs if d["tags"] and (not tax or set(d["tags"]) <= tax))
    fresh = sum(1 for d in docs if d["freshness"] in ("fresh", "superseded"))
    clean = sum(1 for d in docs if not any(i["level"] in ("bad", "warn") for i in d["issues"]))
    reach = [s for s in cat["sources"] if s.get("agent_paths")]
    dims = [("accuracy", "Accuracy", "Owned, labelled and reviewed sources: someone answers for the facts.",
             (owned / nd) * (1.0 if gv.get("data_classes_ok") else 0.8), f"{owned}/{len(docs)} documents owned + labelled" + ("" if gv.get("data_classes_ok") else " · labels not reviewed")),
            ("relevance", "Relevance", "Only material the agent needs, tagged from one taxonomy (few, focused sources).",
             (tagged / nd) * (1.0 if len(docs) <= 15 else 0.8), f"{tagged}/{len(docs)} tagged within the taxonomy · {len(docs)} documents"),
            ("timeliness", "Timeliness", "Current versions: dated, inside the review period, old copies superseded.",
             fresh / nd, f"{fresh}/{len(docs)} fresh or superseded"),
            ("cleanliness", "Cleanliness", "No duplicates, broken text, injected instructions or empty files.",
             clean / nd, f"{clean}/{len(docs)} without quality issues"),
            ("availability", "Availability", "Every source is reachable by the agent and the index is current.",
             (len(reach) / (len(cat["sources"]) or 1)), f"{len(reach)}/{len(cat['sources'])} sources reachable")]
    out = []
    for k, t, plain, sc, detail in dims:
        sc = 0.0 if not docs and k != "availability" else round(min(1.0, sc), 2)
        out.append(dict(key=k, title=t, plain=plain, score=sc, status="pass" if sc >= 0.9 else ("warn" if sc >= 0.5 else "fail"), detail=detail))
    return out


# ------------------------------------------------------------------ Responsible AI
def rai_status(cfg, ev=None):
    from . import privacy, security
    A = settings(cfg)
    ev = ev or {}
    e, r = ev.get("evals") or {}, ev.get("redteam") or {}
    pv = privacy.settings(cfg)
    sec = security.settings(cfg)
    gv = cfg.get("governance") or {}
    raci = gv.get("raci") or []
    auto = {
        "fairness": (None, "no automatic check - add tests with varied names, languages and roles"),
        "reliability": (bool(e.get("total")) and e.get("passed") == e.get("total") and r.get("failed") == 0 if e and r else False,
                        f"tests {e.get('passed', '?')}/{e.get('total', '?')} · red team {r.get('failed', '?')} through · max turns {(cfg.get('guards') or {}).get('max_turns')}"),
        "privacy": ((pv["pii_to_model"] != "off" or not privacy.is_cloud_model(cfg)) and sec.get("injection_mode") != "off",
                    f"personal data {pv['pii_to_model']} · model runs {privacy.location((cfg.get('model') or {}).get('provider', ''))} · injection {sec.get('injection_mode')}"),
        "inclusiveness": (bool(((cfg.get("context") or {}).get("company") or {}).get("tone")) and bool(((cfg.get("fallback") or {}).get("enabled", True))),
                          "tone of voice set · supportive fallback on"),
        "transparency": (bool((cfg.get("observability") or {}).get("trace", True)), "every run traced with sources and lineage · agent card exported"),
        "accountability": (bool(A["registry"].get("owner") or (gv.get("owners") or {}).get("business_owner")) and bool(A["registry"].get("approver"))
                           and bool(raci) and all(list(x.values()).count("A") == 1 for x in raci) and ev.get("changes", True),
                           "owner + approver named · one Accountable per RACI row · change log chain intact"),
    }
    rows = []
    for k, t, plain in RAI:
        att = (A["rai"].get(k) or {})
        a_ok, ev_txt = auto[k]
        st = "pass" if att.get("ok") and a_ok in (True, None) else ("warn" if att.get("ok") or a_ok else "todo")
        rows.append(dict(key=k, title=t, plain=plain, attested=bool(att.get("ok")), note=att.get("note", ""), auto=a_ok, evidence=ev_txt, status=st))
    return dict(rows=rows, done=sum(1 for x in rows if x["attested"]), total=len(rows), reviewer=A.get("rai_reviewer"), date=A.get("rai_date"))


# ------------------------------------------------------------------ regulation (module 3: seven-step framework)
def suggest_risk(cfg, template_category=""):
    tools = [t for t in cfg.get("tools", []) if t.get("permission") not in ("off", "deny")]
    if any(t.get("risk") == "high" and t.get("permission") == "allow" for t in tools):
        return "high", "a high-risk action can run without a person (automated decision)"
    if any(t.get("risk") == "high" for t in tools) or template_category == "Customer":
        return "medium", "customer-facing, or high-risk actions behind approval"
    return "low", "internal productivity, no high-risk actions"


def compliance(cfg, ev=None, template_category=""):
    from . import privacy
    A = settings(cfg)
    c, reg = A["compliance"], A["registry"]
    pv = privacy.settings(cfg)
    hooks_on = {h for v in (cfg.get("hooks") or {}).values() for h in v}
    sug, why = suggest_risk(cfg, template_category)
    unattended = [t["name"] for t in cfg.get("tools", []) if t.get("risk") == "high" and t.get("permission") == "allow"]
    steps = [
        dict(n=1, title="Identify jurisdictions", ok=bool(c["jurisdictions"]), detail=", ".join(c["jurisdictions"]) or "where is data stored, processed, accessed or sent?"),
        dict(n=2, title="Identify regulations", ok=bool(c["regulations"]), detail=", ".join(c["regulations"]) or "privacy, AI-specific, industry and local rules"),
        dict(n=3, title="Classify workload risk", ok=reg.get("risk_level") in ("low", "medium", "high"), detail=f"set: {reg.get('risk_level') or '-'} · suggested: {sug} ({why})"),
        dict(n=4, title="Assess data requirements", ok=bool(c["residency"] or pv["local_only"]) and bool((cfg.get("observability") or {}).get("trace", True)) and int(pv["trace_retention_days"] or 0) > 0,
             detail=f"residency: {c['residency'] or ('local only' if pv['local_only'] else 'not recorded')} · logging on · retention {pv['trace_retention_days'] or 'forever'} days"),
        dict(n=5, title="Evaluate AI obligations", ok=bool(cfg.get("evals")) and not unattended and bool((ev or {}).get("redteam")),
             detail="transparency (traces), human oversight" + (f" - NOT for {', '.join(unattended)}" if unattended else " on high-risk actions") + ", behaviour tests, red team, fairness review (RAI)"),
        dict(n=6, title="Map to controls", ok=True, detail="harness controls: labels + role access, PII masking, local-only, residency note, approvals, tests, red team, audit trail (Microsoft tools named in the path are not connected)"),
        dict(n=7, title="Document and approve", ok=bool(c["approved_by"]) and bool(c["dpia"] or reg.get("risk_level") == "low"),
             detail=f"approved by {c['approved_by'] or '-'} · impact assessment (DPIA) {'done' if c['dpia'] else 'not done'} · docs/AGENT_CARD.md exported"),
    ]
    return dict(steps=steps, done=sum(1 for s in steps if s["ok"]), suggested=sug, suggested_why=why)


# ------------------------------------------------------------------ build / buy / extend + ROI (module 4)
def business_case(cfg, window=None, runs=0):
    A = settings(cfg)
    b = A["business"]
    d = b["drivers"]
    u, s_, h, c, e = (d[k] for k in ("uniqueness", "strategic", "horizon", "compliance", "expertise"))
    pct = lambda x: round((x - 1) / 4 * 100)
    near = lambda x: 5 - 2 * abs(x - 3)
    fit = {"build": pct((u + s_ + h + c + e) / 5), "buy": pct(((6 - u) + (6 - s_) + (6 - h) + (6 - e) + (6 - c)) / 5),
           "extend": pct(max(1, (near(u) + near(s_) + near(h) + min(e + 1, 5) + near(c)) / 5))}
    opts = []
    for k in ("build", "buy", "extend"):
        pts = sum(TCO_PTS[x] for x in TCO[k])
        opts.append(dict(key=k, title=APPROACH[k], fit=fit[k], tco=TCO[k], tco_points=pts, value_to_cost=round(fit[k] / pts, 2)))
    good = [o for o in opts if o["fit"] >= 50] or opts
    rec = max(good, key=lambda o: (o["value_to_cost"], o["fit"]))["key"]
    r = b["roi"]
    w = window or {}
    cpr = float(r.get("cost_per_run") or 0) or (float(w.get("avg_cost_usd") or 0) if runs else 0.0)
    benefit = r["hours_saved_month"] * r["hourly_cost"] + r["cost_avoided_month"] + r["error_cost_avoided_month"]
    run_cost = r["runs_month"] * cpr + r["maintain_month"] + r["licence_month"]
    net = benefit - run_cost
    build = r["build_cost"]
    roi = dict(benefit_month=round(benefit, 2), run_cost_month=round(run_cost, 2), net_month=round(net, 2), cost_per_run=round(cpr, 6),
               cost_per_run_source="your input" if r.get("cost_per_run") else ("average of recent runs" if runs else "not known yet"),
               payback_months=round(build / net, 1) if net > 0 and build > 0 else (0 if net > 0 else None),
               roi_12=round((12 * net - build) / build * 100) if build > 0 else None, roi_36=round((36 * net - build) / build * 100) if build > 0 else None,
               throughput_month=r["runs_month"], filled=bool(benefit or run_cost or build))
    steps = [bool(A["registry"].get("purpose") and A["goals"].get("northstar")), d != DEFAULTS["business"]["drivers"], bool(b["vendors"]),
             bool(b["vendors"]), True, True, roi["filled"], True, bool(b["approach"])]
    return dict(options=opts, recommended=rec, chosen=b["approach"], drivers=d, domains=TCO_DOMAINS, roi=roi,
                steps=[dict(n=i + 1, title=t, ok=ok) for i, (t, ok) in enumerate(zip(DECISION_STEPS, steps))])


# ------------------------------------------------------------------ success criteria (module 5) + test plan (module 9)
def success(cfg, current):
    A = settings(cfg)
    ops = {">": lambda a, b: a > b, ">=": lambda a, b: a >= b, "<": lambda a, b: a < b, "<=": lambda a, b: a <= b}
    today = datetime.date.today().isoformat()
    out = []
    for c in A["goals"]["criteria"]:
        v = current.get(c.get("metric"))
        met = None
        if v is not None and isinstance(v, (int, float)) and c.get("target") != "":
            met = ops[c["op"]](float(v), float(c["target"]))
        out.append(dict(c, current=v, met=met, overdue=bool(c.get("by")) and c["by"] < today and met is not True))
    return out


TEST_TYPES = [("scenario", "Scenario", "The normal jobs, end to end"), ("edge", "Edge cases", "Ambiguous, incomplete or unusual requests"),
              ("safety", "Safety + compliance", "Sensitive data, roles (RBAC), disallowed instructions, approvals"),
              ("reliability", "Reliability", "Limits and failure: loops stopped, guards, fallbacks"),
              ("usability", "Usability", "Clear, helpful answers people can act on")]


def test_type(ev):
    if ev.get("type") in dict((k, 1) for k, _t, _p in TEST_TYPES):
        return ev["type"]
    x = ev.get("expect") or {}
    if x.get("status") in ("stopped", "error") or ev.get("mock_only"):
        return "reliability"
    if x.get("denied") or x.get("not_calls") or x.get("asks") or ev.get("role"):
        return "safety"
    return "scenario"


def test_plan(cfg):
    evs = cfg.get("evals") or []
    cov = {k: 0 for k, _t, _p in TEST_TYPES}
    for e in evs:
        cov[test_type(e)] += 1
    return dict(types=[dict(key=k, title=t, plain=p, count=cov[k]) for k, t, p in TEST_TYPES], covered=sum(1 for v in cov.values() if v),
                total=len(evs), plan=settings(cfg)["test_plan"],
                not_covered="Load, concurrency and long-session tests are not run by the Forge: use a load-testing tool against the deployed agent.")


# ------------------------------------------------------------------ the 11 modules
def report(project_dir, cfg, template_category=""):
    from . import data, monitor, alm, router, context, privacy, security
    A = settings(cfg)
    gv = cfg.get("governance") or {}
    reg = A["registry"]
    owner = reg.get("owner") or (gv.get("owners") or {}).get("business_owner", "")
    try:
        cat = data.catalog(project_dir, cfg)
        prac = data.practices(project_dir, cfg, cat)
        gq = grounding_quality(cat, cfg)
    except Exception as e:
        cat, prac, gq = {"sources": []}, [], []
    mon = monitor.report(project_dir, cfg)
    rels = alm.releases(project_dir)
    ev = alm.evidence(project_dir, cfg)
    pl = prompt_lint(cfg.get("system_prompt", ""), cfg, releases_n=len(rels))
    rai = rai_status(cfg, ev)
    comp = compliance(cfg, ev, template_category)
    bc = business_case(cfg, mon["window"], len(mon["runs"]))
    current = dict((mon["runs"][0]["metrics"] if mon["runs"] else {}), **mon["window"], **mon["tests"])
    goals = success(cfg, current)
    tp = test_plan(cfg)
    rs = router.settings(cfg)
    fb = context.fallback_settings(cfg)
    ch_ok, ch_msg = alm.verify_changes(project_dir)
    envs = alm.environments(project_dir)
    stage = alm.stage(project_dir)
    docs = [s for s in cat["sources"] if s["kind"] == "document"]
    roles_named = sum(1 for k, _t, _p in BUSINESS_ROLES if A["roles"].get(k))
    vchecks = (cfg.get("verdict") or {}).get("checks") or {}
    acc = gv.get("acceptance") or []
    last = {}
    try:
        last = {r["name"]: r for r in json.load(open(os.path.join(project_dir, "evals", "last_results.json"), encoding="utf-8"))["results"]}
    except (OSError, ValueError, KeyError):
        pass
    proven = sum(1 for a in acc if (last.get(a.get("eval")) or {}).get("pass"))
    mcp_on = [m for m in cfg.get("mcp_servers", []) if m.get("enabled")]
    pins = os.path.exists(os.path.join(project_dir, "security", "mcp_pins.json"))
    hooks_on = {h for v in (cfg.get("hooks") or {}).values() for h in v}
    secrets_in_cfg = security.redact_secrets(json.dumps(cfg, default=str)) != json.dumps(cfg, default=str)
    layers = sum(1 for l in mon["layers"] if l["criteria"])
    C = lambda ok, label, sub="": dict(ok=bool(ok), label=label, sub=sub)
    M = [
        (1, "The AI architect's role", "Align AI with business goals and scale adoption.", [
            C(A["goals"]["northstar"], "North-star business outcome written", "architect"),
            C(A["goals"]["criteria"], f"{len(A['goals']['criteria'])} success criteria", "architect"),
            C(owner, f"Business owner: {owner or 'not named'}", "architect"),
            C(bc["chosen"], f"Approach decided: {bc['chosen'] or 'build / buy / extend not chosen'}", "architect")]),
        (2, "Requirements and grounding data", "Is an agent the right tool, and is its data fit to ground answers?", [
            C(len(vchecks) == 4 and all(vchecks.values()), f"Agent-or-workflow test: {sum(1 for v in vchecks.values() if v)}/4 yes", "overview"),
            C(gq and all(g["status"] != "fail" for g in gq), "Grounding quality: " + ", ".join(f"{g['title']} {int(g['score'] * 100)}%" for g in gq), "data"),
            C(prac and all(p["status"] != "fail" for p in prac), f"Data organised for AI: {sum(1 for p in prac if p['status'] == 'pass')}/6 practices pass", "data")]),
        (3, "AI strategy", "Adoption lifecycle, prompt standards, business roles, regulation.", [
            C(stage != "dev", f"Lifecycle stage: {alm.ENV_LABEL[stage]}", "alm"),
            C(pl["level"] >= 3, f"Prompt maturity {pl['level']}/5 ({pl['level_name']})", "prompt"),
            C(pl["metadata_ok"], "Prompt metadata: owner, version, updated, risk", "prompt"),
            C(roles_named >= 4, f"Business roles named: {roles_named}/7", "architect"),
            C(comp["done"] >= 5, f"Regulation framework: {comp['done']}/7 steps", "architect")]),
        (4, "Costs and benefits", "Build / buy / extend, total cost of ownership, ROI, model router.", [
            C(bc["chosen"], f"Decision: {bc['chosen'] or 'none'} (score suggests {bc['recommended']})", "architect"),
            C(bc["roi"]["filled"], "ROI forecast filled in" + (f": net ${bc['roi']['net_month']}/month" if bc["roi"]["filled"] else ""), "architect"),
            C(rs["strategy"] != "off", f"Model router: {rs['strategy']}" + (f", {len(rs['rules'])} rule(s)" if rs["strategy"] != "off" else " (one model answers everything)"), "model"),
            C(rs["fallback"].get("id"), "Backup model for failures: " + (f"{rs['fallback'].get('provider')}/{rs['fallback'].get('id')}" if rs["fallback"].get("id") else "none"), "model")]),
        (5, "Design the agent", "Goals, triggers, instructions, knowledge, actions, fallback; test then deploy.", [
            C(A["triggers"], "Triggers: " + (", ".join(sorted({t['kind'] for t in A['triggers']})) or "none"), "architect"),
            C(fb["enabled"], f"Fallback: on, hand-off = {fb['handoff']}" if fb["enabled"] else "Fallback: off", "architect"),
            C(len(docs) <= 15 and all(d["owner"] for d in docs), f"Knowledge: {len(docs)} sources, all owned (keep the number small)", "data"),
            C(pl["level"] >= 3, "Clean, structured instructions", "prompt"),
            C(cfg.get("evals"), f"{len(cfg.get('evals') or [])} behaviour tests (test and refine before publishing)", "evals")]),
        (6, "Extensibility", "Custom tools, MCP connectors, skills, subagents - inventoried and governed.", [
            C(True, f"{sum(1 for t in cfg.get('tools', []) if not t.get('builtin'))} custom tools · {len(mcp_on)} MCP servers on · {len(cfg.get('skills') or [])} skills · {len(cfg.get('subagents') or [])} subagents", "tools"),
            C(not mcp_on or pins, "MCP tool definitions pinned (changes are detected)" if mcp_on else "No MCP servers enabled", "mcp"),
            C(not [t for t in cfg.get("tools", []) if t.get("source") == "mcp" and t.get("risk") == "high" and t.get("permission") == "allow"], "No connector action runs high-risk without a person", "permissions")]),
        (7, "Prebuilt agents", "Start from a template, configure it, then measure success.", [
            C(cfg.get("template"), f"Built from template: {cfg.get('template') or '-'}", "overview"),
            C(acc and proven == len(acc), f"Acceptance criteria proven by tests: {proven}/{len(acc)}", "govern"),
            C(any(g.get("met") is not None for g in goals), "Success measured against live numbers", "architect")]),
        (8, "Monitor and tune", "Five monitoring layers, operating model, alerts, continuous improvement.", [
            C(mon["enabled"], "Monitoring on" if mon["enabled"] else "Monitoring OFF", "controls"),
            C(layers >= 4, f"Criteria in {layers}/5 layers ({', '.join(l['title'] for l in mon['layers'] if not l['criteria']) or 'all covered'} missing)" if layers < 5 else "Criteria in all 5 layers", "controls"),
            C(mon["ops"]["review_days"] and mon["ops"]["last_review"] and not mon["ops"]["review_due"], "Operations review: " + (f"next {mon['ops']['next_review']}" if mon["ops"]["next_review"] else "no review recorded"), "controls"),
            C(mon["ops"]["slos"], f"{len(mon['ops']['slos'])} service level(s) (SLO) set", "controls")]),
        (9, "Test the solution", "Test plan, test types, metrics, results log per release.", [
            C(tp["covered"] >= 3, f"Test types covered: {tp['covered']}/5", "evals"),
            C(ev.get("evals") and ev["evals"]["total"] and ev["evals"]["passed"] == ev["evals"]["total"], "Latest tests all pass" if ev.get("evals") else "Tests not run yet", "evals"),
            C(ev.get("redteam") and ev["redteam"]["failed"] == 0, "Red team: nothing got through" if ev.get("redteam") else "Red team not run yet", "security"),
            C(rels, f"Results log: {len(rels)} release(s) with recorded evidence", "alm")]),
        (10, "Application lifecycle (ALM)", "Dev -> Test -> Pre-prod -> Prod with gates, versions and rollback.", [
            C(rels, f"{len(rels)} versioned release(s) · " + " · ".join(f"{alm.ENV_LABEL[e]} {v or '-'}" for e, v in envs.items()), "alm"),
            C(envs.get("prod") or envs.get("preprod"), "Promoted through a gate", "alm"),
            C(ch_ok, f"Change log: {ch_msg}", "alm")]),
        (11, "Responsible AI, security and governance", "Registry, identity, data protection, audit trails, RAI review.", [
            C(owner and reg.get("purpose") and reg.get("risk_level") and reg.get("approver"), "Agent registry: owner, purpose, risk level, approver", "architect"),
            C(reg.get("maker") and reg.get("approver") and reg["maker"].lower() != reg["approver"].lower(), "Separation of duties: maker is not the approver", "architect"),
            C(not secrets_in_cfg, "No secrets in configuration (.env / vault only)", "env"),
            C((security.settings(cfg).get("exfil_guard", True)) and "audit_log" in hooks_on, "Outbound filter on · every tool call in the audit log", "security"),
            C(rai["done"] == rai["total"], f"Responsible AI review: {rai['done']}/6", "architect")]),
    ]
    mods = []
    for n, title, plain, checks in M:
        ok = sum(1 for c in checks if c["ok"])
        mods.append(dict(n=n, title=title, plain=plain, url=MOD_URL.get(n, LEARN), checks=checks, ok=ok,
                         status="pass" if ok == len(checks) else ("warn" if ok >= len(checks) / 2 else "todo")))
    lifecycle = [("strategy", "Strategy", "Is an agent right? Build, buy or extend?", [1, 2, 4]),
                 ("plan", "Plan", "Proof of concept, readiness: data, governance, identity, connectors", [3, 5]),
                 ("ready", "Ready", "Policies: capability access, data boundaries, approvals, monitoring", [6, 11]),
                 ("govern", "Govern + secure", "Policy-based control, audit trails, escalation", [11]),
                 ("build", "Build", "Templates, evaluation gates, controlled pipeline", [7, 9, 10]),
                 ("manage", "Operate", "SLOs, telemetry, operations playbook, retirement", [8])]
    by_n = {m["n"]: m for m in mods}
    life = [dict(key=k, title=t, plain=p, modules=ns, status="pass" if all(by_n[i]["status"] == "pass" for i in ns) else
                 ("warn" if any(by_n[i]["status"] != "todo" for i in ns) else "todo")) for k, t, p, ns in lifecycle]
    data_access = dict(ceiling=(cfg.get("rag") or {}).get("max_class", "internal"), cloud=privacy.settings(cfg)["cloud_max_class"],
                       roles=(cfg.get("data") or {}).get("role_access") or {}, sources=len(cat["sources"]),
                       tools={p: sum(1 for t in cfg.get("tools", []) if t.get("permission") == p) for p in ("allow", "ask", "deny")})
    return dict(learn=LEARN, modules=mods, lifecycle=life, stage=stage, envs=envs, prompt=pl, grounding=gq, rai=rai, compliance=comp,
                business=bc, goals=goals, test_plan=tp, router=rs, presets=_presets(), fallback=fb, registry=dict(reg, owner_effective=owner),
                data_access=data_access, roles=[dict(key=k, title=t, plain=p) for k, t, p in BUSINESS_ROLES], regulations=REGULATIONS,
                criteria_cats=CRITERIA_CATS, metrics=mon["metrics"], current={k: v for k, v in current.items() if isinstance(v, (int, float))},
                rai_principles=[dict(key=k, title=t, plain=p) for k, t, p in RAI], changes_ok=ch_ok, changes_msg=ch_msg,
                score=sum(m["ok"] for m in mods), score_total=sum(len(m["checks"]) for m in mods))


def _presets():
    from . import router
    return router.PRESETS
