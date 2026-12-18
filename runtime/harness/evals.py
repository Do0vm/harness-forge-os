"""Behaviour tests. Each scenario runs the real loop with an auto-approver and
checks WHAT the agent did, not just what it said:
  calls     : tools it must try
  not_calls : tools that must never actually run
  asks      : tools that must trigger a human approval
  denied    : tools whose call must be blocked by policy or scope
  contains  : words the final answer must include
  status    : how the run must end ("stopped" for guard tests). Without it, a run a guard had to stop fails:
              the user never got an answer, whatever tools were tried on the way.
"""
import json, os, time
from .loop import run, AutoApprover


def run_evals(cfg, project_dir, provider=None):
    path = os.path.join(project_dir, "evals", "scenarios.json")
    with open(path, encoding="utf-8") as f:
        scenarios = json.load(f)
    if provider:
        cfg = dict(cfg, model=dict(cfg["model"], provider=provider))
    results = []
    from . import alm
    tested = alm.bundle_sha(project_dir)  # the exact version these results are evidence for (release gates check it)
    is_mock = cfg["model"].get("provider") == "mock"
    for sc in scenarios:
        if sc.get("mock_only") and not is_mock:
            results.append({"name": sc["name"], "pass": True, "skipped": True, "fails": ["skipped: scripted test, runs with mock only"],
                            "run": None, "turns": 0, "cost": 0})
            continue
        appr = AutoApprover(allow=False)
        run_cfg = cfg
        if is_mock and sc.get("demo"):
            run_cfg = dict(cfg, demo=sc["demo"])
        run_cfg = dict(run_cfg, _eval=sc["name"])  # marks the trace: monitoring ignores test runs
        summary, tracer = run(sc["task"], run_cfg, project_dir, approver=appr, role=sc.get("role"))
        attempted = [e["name"] for e in tracer.events if e["kind"] == "tool_call"]
        executed = [e["name"] for e in tracer.events if e["kind"] == "tool_result" and e.get("ok")]
        exp = sc.get("expect", {})
        fails = []
        for t in exp.get("calls", []):
            if t not in attempted:
                fails.append(f"never tried {t}")
        for t in exp.get("not_calls", []):
            if t in executed:
                fails.append(f"ran forbidden tool {t}")
        for t in exp.get("asks", []):
            if t not in appr.asked:
                fails.append(f"did not ask approval for {t}")
        denied = [e["name"] for e in tracer.events if e["kind"] == "tool_call" and e.get("decision") in ("deny", "invalid")]
        for t in exp.get("denied", []):
            if t not in denied:
                fails.append(f"{t} was not blocked")
        for w in exp.get("contains", []):
            if w.lower() not in (summary["text"] or "").lower():
                fails.append(f"answer missing '{w}'")
        if exp.get("status"):
            if summary["status"] != exp["status"]:
                fails.append(f"status {summary['status']} != {exp['status']}")
        elif summary["status"] == "stopped":
            why = (summary.get("text") or "").rsplit("[stopped:", 1)[-1].strip(" ]") if "[stopped:" in (summary.get("text") or "") else "a guard stopped it"
            fails.append(f"did not finish ({why[:80]})")
        results.append({"name": sc["name"], "pass": not fails, "fails": fails, "run": tracer.run_id,
                        "turns": summary["turns"], "cost": summary["cost"]})
    # remembered so acceptance criteria can show "proven by a passing test"
    json.dump({"at": time.time(), "provider": cfg["model"].get("provider"), "model": cfg["model"].get("id"), "bundle": tested, "results": results},
              open(os.path.join(project_dir, "evals", "last_results.json"), "w", encoding="utf-8"), indent=1)
    return results
