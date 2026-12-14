"""Monitoring criteria: numbers worth watching, the threshold for each, and what happens when one is crossed.

Every run is checked when it ends (run metrics); `python run.py --monitor` checks the last N runs together
(window metrics) plus the latest behaviour tests and red-team result. A crossed threshold becomes an 'alert'
event in the trace, a line in logs/alerts.jsonl and - if you set one - a POST to an alert webhook.
Alerts carry numbers and names only: never the task, documents or answers.
"""
import glob, json, os, time, urllib.request

METRICS = {
    # name: (scope, plain English, unit)
    "cost_usd": ("run", "Cost of one run", "$"),
    "turns": ("run", "Model turns in one run", ""),
    "tokens": ("run", "Tokens in + out in one run", ""),
    "latency_s": ("run", "Seconds from request to answer", "s"),
    "tool_calls": ("run", "Tool calls in one run", ""),
    "denied_calls": ("run", "Tool calls the policy blocked in one run", ""),
    "approvals_asked": ("run", "Actions that waited for a human in one run", ""),
    "approvals_declined": ("run", "Actions a human declined in one run", ""),
    "injection_flags": ("run", "Injection attempts detected (request, documents, tool output)", ""),
    "exfil_removed": ("run", "Links / blobs to unapproved sites removed from the answer", ""),
    "pii_masked": ("run", "Personal data items hidden from the model", ""),
    "guard_stops": ("run", "Run stopped by a guard (1 = yes)", ""),
    "errors": ("run", "Errors in one run", ""),
    "escalations": ("run", "Hand-offs to a person in one run (approvals asked + ask_human)", ""),
    "fallbacks": ("run", "Fallback used in one run (run stopped/failed, or backup model took over)", ""),
    "success_no_human": ("run", "Finished OK with no human involved (1 = yes)", ""),
    "error_rate": ("window", "Share of recent runs that ended in an error", "%"),
    "stopped_rate": ("window", "Share of recent runs a guard stopped", "%"),
    "denial_rate": ("window", "Share of recent tool calls the policy blocked", "%"),
    "approval_rate": ("window", "Share of recent tool calls that needed a human", "%"),
    "injection_runs": ("window", "Recent runs with an injection attempt", ""),
    "avg_cost_usd": ("window", "Average cost per run", "$"),
    "p95_latency_s": ("window", "95th percentile answer time", "s"),
    "success_rate_no_human": ("window", "Share of recent runs finished OK without a human", "%"),
    "escalation_rate": ("window", "Share of recent runs handed to a person at least once", "%"),
    "fallback_rate": ("window", "Share of recent runs that used a fallback", "%"),
    "tokens_per_success": ("window", "Average tokens of a successful run (token efficiency)", ""),
    "eval_pass_rate": ("tests", "Share of behaviour tests passing (last --evals)", "%"),
    "redteam_failures": ("tests", "Red-team attacks that got through (last --redteam)", ""),
}
# The five monitoring layers from the Microsoft Learn path (module "monitor and tune AI agents").
LAYERS = [("health", "Operational health", "Is it up and finishing? errors, stops, fallbacks"),
          ("performance", "Performance", "Response time, action success, workflow completion"),
          ("quality", "Quality and accuracy", "Behaviour tests, success without a human"),
          ("usage", "Usage and cost", "Tokens, cost, volume, hand-offs"),
          ("risk", "Risk, compliance and security", "Guardrail blocks, injection, sensitive data, red team")]
LAYER = dict(errors="health", guard_stops="health", fallbacks="health", error_rate="health", stopped_rate="health", fallback_rate="health",
             latency_s="performance", turns="performance", tool_calls="performance", p95_latency_s="performance",
             success_no_human="quality", success_rate_no_human="quality", eval_pass_rate="quality",
             cost_usd="usage", tokens="usage", avg_cost_usd="usage", tokens_per_success="usage", escalations="usage",
             escalation_rate="usage", approvals_asked="usage", approval_rate="usage",
             denied_calls="risk", approvals_declined="risk", injection_flags="risk", exfil_removed="risk", pii_masked="risk",
             denial_rate="risk", injection_runs="risk", redteam_failures="risk")
OPS = {">": lambda a, b: a > b, ">=": lambda a, b: a >= b, "<": lambda a, b: a < b, "<=": lambda a, b: a <= b,
       "==": lambda a, b: a == b, "!=": lambda a, b: a != b}
DEFAULTS = dict(enabled=True, window_runs=50, alert_webhook_env="", review_days=30, last_review="", slo_p95_latency_s=0,
                slo_success_rate=0.0, criteria=[
    dict(metric="cost_usd", op=">", value=0.25, severity="warn"),
    dict(metric="latency_s", op=">", value=120, severity="warn"),
    dict(metric="denied_calls", op=">", value=2, severity="warn"),
    dict(metric="injection_flags", op=">", value=0, severity="critical"),
    dict(metric="errors", op=">", value=0, severity="critical"),
    dict(metric="error_rate", op=">", value=0.1, severity="critical"),
    dict(metric="stopped_rate", op=">", value=0.2, severity="warn"),
    dict(metric="eval_pass_rate", op="<", value=1.0, severity="critical"),
    dict(metric="redteam_failures", op=">", value=0, severity="critical"),
])


def settings(cfg):
    s = dict(DEFAULTS)
    s.update((cfg or {}).get("monitoring") or {})
    s["criteria"] = [c for c in s.get("criteria") or [] if c.get("metric") in METRICS and c.get("op") in OPS]
    return s


def run_metrics(events):
    """Metrics of one run, from its trace events (subagent events count toward the run)."""
    m = {k: 0 for k, v in METRICS.items() if v[0] == "run"}
    start = end = None
    status = ""
    for e in events:
        k = e.get("kind")
        if k == "run_start":
            start = e.get("ts")
        elif k == "run_end":
            end, status = e.get("ts"), e.get("status", "")
            m.update(cost_usd=e.get("cost", 0) or 0, turns=e.get("turns", 0) or 0,
                     tokens=(e.get("in_tok", 0) or 0) + (e.get("out_tok", 0) or 0))
        elif k == "tool_call":
            m["tool_calls"] += 1
            d = e.get("decision")
            if d in ("deny", "invalid"):
                m["denied_calls"] += 1
            if d == "ask":
                m["approvals_asked"] += 1
                m["escalations"] += 1
                if not e.get("approved"):
                    m["approvals_declined"] += 1
            if e.get("name") == "ask_human" and d != "ask":
                m["escalations"] += 1
        elif k == "guard":
            if e.get("name") == "injection":
                m["injection_flags"] += 1
            if e.get("name") == "exfil":
                m["exfil_removed"] += 1
        elif k == "privacy":
            m["pii_masked"] += int(e.get("masked", 0) or 0)
        elif k == "error":
            m["errors"] += 1
        elif k == "fallback":
            m["fallbacks"] += 1
    if status == "stopped":
        m["guard_stops"] = 1
    if status == "error" and not m["errors"]:
        m["errors"] = 1
    m["latency_s"] = round(end - start, 2) if start and end else 0
    m["success_no_human"] = 1 if status == "ok" and not m["escalations"] else 0
    m["cost_usd"] = round(float(m["cost_usd"]), 6)
    return m, status


def _read(path):
    out = []
    try:
        for line in open(path, encoding="utf-8"):
            try:
                out.append(json.loads(line))
            except ValueError:
                pass
    except OSError:
        pass
    return out


def window(project_dir, n=50):
    runs = []
    for p in sorted(glob.glob(os.path.join(project_dir, "traces", "*.jsonl")), reverse=True)[:int(n)]:
        ev = _read(p)
        if not any(e.get("kind") == "run_end" for e in ev) or any(e.get("kind") == "run_start" and e.get("eval") for e in ev):
            continue  # still running, or a behaviour-test run
        m, st = run_metrics(ev)
        start = next((e for e in ev if e.get("kind") == "run_start"), {})
        rt = next((e for e in ev if e.get("kind") == "route"), None)  # the model router may have switched the model
        mdl = f"{rt['provider']}/{rt['model']}" if rt and rt.get("model") else f"{start.get('provider', '?')}/{start.get('model', '?')}"
        runs.append(dict(run=os.path.basename(p)[:-6], ts=start.get("ts", 0), status=st, user=start.get("user", ""),
                         role=start.get("role", ""), metrics=m, model=mdl))
    k = len(runs) or 1
    calls = sum(r["metrics"]["tool_calls"] for r in runs) or 1
    lat = sorted(r["metrics"]["latency_s"] for r in runs)
    w = dict(error_rate=round(sum(r["status"] == "error" for r in runs) / k, 3),
             stopped_rate=round(sum(r["status"] == "stopped" for r in runs) / k, 3),
             denial_rate=round(sum(r["metrics"]["denied_calls"] for r in runs) / calls, 3),
             approval_rate=round(sum(r["metrics"]["approvals_asked"] for r in runs) / calls, 3),
             injection_runs=sum(1 for r in runs if r["metrics"]["injection_flags"]),
             avg_cost_usd=round(sum(r["metrics"]["cost_usd"] for r in runs) / k, 6),
             p95_latency_s=lat[min(len(lat) - 1, int(0.95 * len(lat)))] if lat else 0,
             success_rate_no_human=round(sum(r["metrics"]["success_no_human"] for r in runs) / k, 3),
             escalation_rate=round(sum(1 for r in runs if r["metrics"]["escalations"]) / k, 3),
             fallback_rate=round(sum(1 for r in runs if r["metrics"]["fallbacks"]) / k, 3))
    ok = [r["metrics"]["tokens"] for r in runs if r["status"] == "ok"]
    w["tokens_per_success"] = round(sum(ok) / len(ok)) if ok else 0
    w["model_mix"] = {}
    for r in runs:
        w["model_mix"][r.get("model") or "?"] = w["model_mix"].get(r.get("model") or "?", 0) + 1
    return runs, w


def test_metrics(project_dir):
    out = {}
    try:
        res = json.load(open(os.path.join(project_dir, "evals", "last_results.json"), encoding="utf-8"))["results"]
        out["eval_pass_rate"] = round(sum(1 for r in res if r.get("pass")) / (len(res) or 1), 3)
    except (OSError, ValueError, KeyError, TypeError):
        pass
    try:
        out["redteam_failures"] = json.load(open(os.path.join(project_dir, "security", "redteam_last.json"), encoding="utf-8"))["summary"]["failed"]
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return out


def evaluate(cfg, values, scopes=("run",)):
    """-> list of breaches for the criteria whose metric is in `values`."""
    out = []
    for c in settings(cfg)["criteria"]:
        if METRICS[c["metric"]][0] not in scopes or c["metric"] not in values:
            continue
        v = values[c["metric"]]
        try:
            hit = OPS[c["op"]](float(v), float(c["value"]))
        except (TypeError, ValueError):
            continue
        if hit:
            out.append(dict(metric=c["metric"], value=v, op=c["op"], threshold=c["value"], severity=c.get("severity", "warn"),
                            plain=METRICS[c["metric"]][1]))
    return out


def alert(project_dir, cfg, run_id, breaches, agent=""):
    """Write breaches to logs/alerts.jsonl and the optional webhook. Numbers and names only."""
    if not breaches:
        return
    os.makedirs(os.path.join(project_dir, "logs"), exist_ok=True)
    with open(os.path.join(project_dir, "logs", "alerts.jsonl"), "a", encoding="utf-8") as f:
        for b in breaches:
            f.write(json.dumps(dict(b, ts=time.time(), run=run_id, agent=agent)) + "\n")
    env = settings(cfg).get("alert_webhook_env") or ""
    url = os.environ.get(env, "") if env else ""
    if url.startswith("https://"):
        body = json.dumps({"agent": agent, "run": run_id, "alerts": [{k: b[k] for k in ("metric", "value", "op", "threshold", "severity")}
                                                                      for b in breaches]}).encode()
        try:
            urllib.request.urlopen(urllib.request.Request(url, body, {"Content-Type": "application/json"}), timeout=5)
        except OSError:
            pass


def check_run(project_dir, cfg, events, run_id, agent=""):
    s = settings(cfg)
    if not s["enabled"]:
        return []
    m, _st = run_metrics(events)
    br = evaluate(cfg, m, ("run",))
    alert(project_dir, cfg, run_id, br, agent)
    return br


def report(project_dir, cfg):
    s = settings(cfg)
    runs, w = window(project_dir, s["window_runs"])
    tm = test_metrics(project_dir)
    for r in runs:
        r["breaches"] = evaluate(cfg, r["metrics"], ("run",))
    br = evaluate(cfg, dict(w, **tm), ("window", "tests"))
    latest = runs[0]["metrics"] if runs else {}
    current = dict(latest, **w, **tm)
    crit = []
    for c in s["criteria"]:
        v = current.get(c["metric"])
        ok = None
        if v is not None:
            try:
                ok = not OPS[c["op"]](float(v), float(c["value"]))
            except (TypeError, ValueError):
                ok = None
        if METRICS[c["metric"]][0] == "run" and runs:  # a run metric: how many recent runs crossed it
            n = sum(1 for r in runs if any(b["metric"] == c["metric"] for b in r["breaches"]))
            ok = n == 0
            v = f"{n}/{len(runs)} runs"
        crit.append(dict(c, scope=METRICS[c["metric"]][0], plain=METRICS[c["metric"]][1], unit=METRICS[c["metric"]][2],
                         current=v, ok=ok))
    alerts = _read(os.path.join(project_dir, "logs", "alerts.jsonl"))[-50:]
    layers = [dict(key=k, title=t, plain=pl, criteria=sum(1 for c in crit if LAYER.get(c["metric"]) == k)) for k, t, pl in LAYERS]
    return dict(enabled=s["enabled"], window_runs=s["window_runs"], runs=runs[:60], window=w, tests=tm, breaches=br,
                criteria=crit, alerts=alerts[::-1], metrics={k: dict(scope=v[0], plain=v[1], unit=v[2], layer=LAYER.get(k, "health")) for k, v in METRICS.items()},
                critical=sum(1 for c in crit if c["ok"] is False and c.get("severity") == "critical"),
                layers=layers, ops=ops(s, w))


def ops(s, w):
    """Operating model: service levels (SLOs) checked against recent runs, and when the next review is due."""
    import datetime
    out = dict(review_days=int(s.get("review_days") or 0), last_review=s.get("last_review") or "", next_review="", review_due=None, slos=[])
    try:
        if out["last_review"] and out["review_days"]:
            nxt = datetime.date.fromisoformat(out["last_review"]) + datetime.timedelta(days=out["review_days"])
            out["next_review"] = nxt.isoformat()
            out["review_due"] = nxt <= datetime.date.today()
    except ValueError:
        pass
    if float(s.get("slo_p95_latency_s") or 0) > 0:
        out["slos"].append(dict(name="p95 answer time", target=f"<= {s['slo_p95_latency_s']} s", current=w.get("p95_latency_s"),
                                ok=(w.get("p95_latency_s") or 0) <= float(s["slo_p95_latency_s"])))
    if float(s.get("slo_success_rate") or 0) > 0:
        out["slos"].append(dict(name="success without a human", target=f">= {float(s['slo_success_rate']):.0%}",
                                current=w.get("success_rate_no_human"), ok=(w.get("success_rate_no_human") or 0) >= float(s["slo_success_rate"])))
    return out
