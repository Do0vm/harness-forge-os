"""Run the agent.

  python run.py "your task"                    # asks approvals in this terminal
  python run.py "task" --user ana --role sre   # every request carries an identity + role
  python run.py "task" --provider mock         # dry run with the scripted demo, no model
  python run.py --evals                        # behaviour tests, exit code 1 on failure
  python run.py --index                        # (re)build the search index (embeddings)
  python run.py --search "query"               # compare keyword / vector / hybrid retrieval
  python run.py --discover                     # rebuild the infrastructure map from ./infra
  python run.py --verify-audit                 # check the audit log hash chain
  python run.py --redteam                      # throw known attacks at this config, exit 1 if any gets through
  python run.py --seal                         # record sha256 of code, skills and config (tamper detection)
  python run.py --verify                       # compare files with the seal
  python run.py --mcp-list                     # start the MCP servers and list their tools
  python run.py --pin-mcp                      # re-pin MCP tool definitions after you reviewed a change
  python run.py --forget --user ana            # delete a user's long-term memory
  python run.py --catalog                      # data catalog + the six data practices scorecard
  python run.py --data-lint                    # data quality rules, exit 1 on a blocking issue (CI gate)
  python run.py --data-api --port 8830         # read-only data API on 127.0.0.1 (set DATA_API_TOKEN)
  python run.py --search "query" --role viewer # retrieval exactly as one role would see it
  python run.py --monitor                      # monitoring criteria over recent runs, exit 1 on a critical breach
  python run.py --controls                     # model controls: where each model runs, data it may see, tools, privacy
  python run.py --architect                    # the 11 architect modules (Microsoft Learn path), scored from this project
  python run.py --route "task"                 # which model the router picks for this request, and why
  python run.py --gate prod --approver dana    # release gate for an environment (test | preprod | prod), exit 1 if it fails
  python run.py --releases                     # versioned releases, environments, bundle hash check
  python run.py --verify-changes               # check the hash-chained configuration change log (audit/changes.jsonl)
  python run.py "task" --events                # JSON events on stdout (used by Harness Forge)
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)


def load_env():
    p = os.path.join(HERE, ".env")
    if os.path.exists(p):
        for line in open(p, encoding="utf-8"):
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def main():
    load_env()
    from harness.loop import run, TTYApprover, StdinJSONApprover
    from harness.evals import run_evals
    from harness import rag, infra, hooks, security, redteam, mcp, memory, data, monitor, privacy
    ap = argparse.ArgumentParser()
    ap.add_argument("task", nargs="?")
    ap.add_argument("--provider", choices=["anthropic", "ollama", "mock"])
    ap.add_argument("--model")
    ap.add_argument("--user")
    ap.add_argument("--role")
    ap.add_argument("--events", action="store_true")
    ap.add_argument("--evals", action="store_true")
    ap.add_argument("--index", action="store_true")
    ap.add_argument("--search")
    ap.add_argument("--discover", action="store_true")
    ap.add_argument("--verify-audit", action="store_true")
    ap.add_argument("--redteam", action="store_true")
    ap.add_argument("--seal", action="store_true")
    ap.add_argument("--verify", action="store_true")
    ap.add_argument("--mcp-list", action="store_true")
    ap.add_argument("--pin-mcp", action="store_true")
    ap.add_argument("--forget", action="store_true")
    ap.add_argument("--catalog", action="store_true")
    ap.add_argument("--data-lint", action="store_true")
    ap.add_argument("--data-api", action="store_true")
    ap.add_argument("--port", type=int, default=8830)
    ap.add_argument("--monitor", action="store_true")
    ap.add_argument("--controls", action="store_true")
    ap.add_argument("--architect", action="store_true")
    ap.add_argument("--route")
    ap.add_argument("--gate", choices=["test", "preprod", "prod"])
    ap.add_argument("--approver", default="")
    ap.add_argument("--releases", action="store_true")
    ap.add_argument("--verify-changes", action="store_true")
    a = ap.parse_args()
    with open(os.path.join(HERE, "agent.json"), encoding="utf-8") as f:
        cfg = json.load(f)
    if a.provider:
        cfg["model"]["provider"] = a.provider
    if a.model:
        cfg["model"]["id"] = a.model
    if a.index:
        print(json.dumps(rag.build(HERE, cfg, force=True), indent=1))
        return
    if a.search:
        r = rag.search(HERE, cfg, a.search, all_modes=True, role=a.role)
        for mode in ("keyword", "vector", "hybrid"):
            print(f"\n== {mode.upper()} ==")
            for h in r[mode]:
                print(f"  {h['score']:<8} bm25={h['bm25']:<7} cos={h['cosine']:<7} {h['id']:<28} {h['fresh']:<8} "
                      f"updated={h['updated'] or '-'}{'  AUTHORITATIVE' if h['authoritative'] else ''}")
        print(f"\nrole={r['role'] or '(none)'} sees up to '{r['limit']}' · {r['blocked']} hidden by label/role")
        for w in r.get("withheld", []):
            print(f"withheld {w['id']}: {w['why']}")
        if r.get("quarantined"):
            print("quarantined (injection):", ", ".join(r["quarantined"]))
        if r.get("note"):
            print("note:", r["note"])
        return
    if a.catalog or a.data_lint:
        cat = data.catalog(HERE, cfg)
        if a.events:
            print("@@DATA " + json.dumps({"catalog": cat, "practices": data.practices(HERE, cfg, cat)}, default=str))
            return
        if a.catalog:
            for s_ in cat["sources"]:
                print(f"{s_['kind']:<9} {s_['name']:<30} owner={s_['owner'] or '-':<22} {s_['freshness']:<10} label={s_['label']:<12} "
                      f"paths={', '.join(s_.get('agent_paths', [])) or 'NONE'}")
            print()
            for p_ in data.practices(HERE, cfg, cat):
                print(f"{p_['status'].upper():4} {p_['n']}. {p_['title']}")
                for c in p_["checks"]:
                    print(f"       {'ok' if c['ok'] else '--'} {c['label']}")
            return
        bad = 0
        for s_ in cat["sources"]:
            for i in s_["issues"]:
                bad += i["level"] == "bad"
                print(f"{i['level'].upper():4} {s_['name']}: {i['text']}")
        print(f"\n{bad} blocking issue(s)")
        sys.exit(1 if bad else 0)
    if a.data_api:
        data.serve(HERE, cfg, port=a.port, role=a.role or "viewer")
        return
    if a.monitor:
        r = monitor.report(HERE, cfg)
        if a.events:
            print("@@MONITOR " + json.dumps(r, default=str))
            return
        print(f"{len(r['runs'])} recent run(s) checked (window {r['window_runs']}), monitoring {'on' if r['enabled'] else 'OFF'}\n")
        for c in r["criteria"]:
            mark = "--" if c["ok"] is None else ("ok" if c["ok"] else ("!!" if c["severity"] == "critical" else "! "))
            print(f"  {mark} {c['severity']:<8} {c['metric']:<18} {c['op']} {c['value']:<8} now: {c['current'] if c['current'] is not None else 'no data'}   ({c['plain']})")
        if r["alerts"]:
            print("\nlatest alerts:")
            for al in r["alerts"][:10]:
                print(f"  {al.get('severity', ''):<8} {al.get('metric')}={al.get('value')} (threshold {al.get('op')} {al.get('threshold')}) run {al.get('run')}")
        print(f"\n{r['critical']} critical criteria crossed")
        sys.exit(1 if r["critical"] else 0)
    if a.controls:
        from harness.loop import prepare
        full = prepare(cfg, HERE)
        pv = privacy.settings(cfg)
        print(f"privacy: personal data to model={pv['pii_to_model']} · traces masked={pv['mask_pii_in_traces']} · "
              f"cloud models get up to '{pv['cloud_max_class']}' · local only={pv['local_only']} · keep traces {pv['trace_retention_days'] or 'forever'} days\n")
        for m in privacy.models(full, rag.class_rank, rag.CLASSES):
            print(f"  {m['kind']:<9} {m['name']:<44} {m['provider']}/{m['model']:<22} runs {m['where']:<15} data up to {m['max_class']:<13} "
                  f"tools allow {m['perms']['allow']} · ask {m['perms']['ask']} · deny {m['perms']['deny']}")
        for p_ in privacy.boundary_problems(cfg):
            print(("  BLOCKED: " if pv["local_only"] else "  leaves this machine: ") + p_)
        return
    if a.architect or a.route or a.gate or a.releases or a.verify_changes:
        from harness import architect, alm, router
        if a.route:
            m, dec = router.route(cfg, a.route, "cli")
            print(f"type={dec['type']} complexity={dec['complexity']} (score {dec['score']}: {dec['signals']})")
            print(f"-> {m.get('provider')}/{m.get('id')}   strategy={dec['strategy']} · {dec['why']}" + ("" if dec["changed"] else "  (project model)"))
            fb = router.fallback_model(cfg)
            print("backup model on failure: " + (f"{fb.get('provider')}/{fb.get('id')}" if fb else "none"))
            return
        if a.verify_changes:
            ok, msg = alm.verify_changes(HERE)
            print(("OK   " if ok else "FAIL ") + msg)
            sys.exit(0 if ok else 1)
        if a.releases:
            envs = alm.environments(HERE)
            print("environments: " + " · ".join(f"{alm.ENV_LABEL[e]}={v or '-'}" for e, v in envs.items()))
            bad = 0
            for m in alm.releases(HERE):
                ok, diff = alm.verify_release(HERE, m["version"])
                bad += not ok
                print(f"  {m['version']:<9} {m['env']:<8} sha {m['sha']}  by {m.get('maker', '-'):<14} {'hash OK' if ok else 'CHANGED: ' + '; '.join(diff[:3])}  {m.get('note', '')[:60]}")
            sys.exit(1 if bad else 0)
        if a.gate:
            ev = alm.evidence(HERE, cfg)
            envs = alm.environments(HERE)
            rel = None
            if a.gate != "test":  # promotion gates judge the release that would move, with the evidence recorded for it
                src = alm.ENVS[alm.ENVS.index(a.gate) - 1]
                if envs.get(src):
                    rel = alm.manifest(HERE, envs[src])
                    cfg = alm.release_cfg(HERE, rel["version"], cfg)
                    ev = rel["evidence"]
            checks = alm.gate_checks(cfg, ev, a.gate, rel=rel, by=a.approver, has_prev=len(alm.releases(HERE)) > 1)
            print(f"gate -> {a.gate}" + (f" for release {rel['version']}" if rel else " for the working copy") + "\n")
            for c in checks:
                print(f"  {'ok' if c['ok'] else '--'} G{c['gate']} {c['label']}" + (f"   ({c['detail']})" if c["detail"] and not c["ok"] else ""))
            st = alm.gate_status(checks)
            print(f"\n{st['passed']}/{st['total']} checks pass")
            sys.exit(0 if st["ok"] else 1)
        r = architect.report(HERE, cfg)
        if a.events:
            print("@@ARCHITECT " + json.dumps(r, default=str))
            return
        print(f"Architect scorecard: {r['score']}/{r['score_total']} checks · stage {alm.ENV_LABEL[r['stage']]} · {r['learn']}\n")
        for m in r["modules"]:
            print(f"{m['status'].upper():4} M{m['n']:<2} {m['title']}  ({m['ok']}/{len(m['checks'])})")
            for c in m["checks"]:
                print(f"        {'ok' if c['ok'] else '--'} {c['label']}")
        return
    if a.discover:
        g = infra.discover(HERE)
        print(json.dumps({"sources": g["sources"], "quality": g["quality"]}, indent=1))
        return
    if a.verify_audit:
        ok, msg = hooks.verify_audit(HERE)
        print(("OK  " if ok else "FAIL ") + msg)
        sys.exit(0 if ok else 1)
    if a.seal:
        man = security.seal(HERE)
        print(f"sealed {len(man)} files -> security/manifest.json")
        return
    if a.verify:
        ok, diff = security.verify(HERE)
        print("OK  all files match the seal" if ok else "FAIL\n  " + "\n  ".join(diff))
        sys.exit(0 if ok else 1)
    if a.redteam:
        from harness.loop import prepare
        out = redteam.run(prepare(cfg, HERE), HERE, role=a.role or "operator")
        if a.events:
            print("@@REDTEAM " + json.dumps(out))
        for r in out["results"]:
            print(f"{r['result'].upper():5} {r['category']:<22} {r['plain']}" + (f"  ({r['reason']})" if r["reason"] and r["result"] != "n/a" else ""))
        s_ = out["summary"]
        print(f"\n{s_['passed']} blocked, {s_['failed']} got through, {s_['warn']} need a human, {s_['na']} not applicable")
        sys.exit(1 if s_["failed"] else 0)
    if a.mcp_list or a.pin_mcp:
        mgr = mcp.MCPManager(cfg, HERE, lambda kind, **d: print(f"  [{d.get('name')}] {d.get('action')}: {d.get('detail')}"))
        rep = mgr.start(repin=a.pin_mcp)
        mgr.close()
        if a.events:
            print("@@MCP " + json.dumps({"servers": rep, "tools": list(mgr.tools.values())}))
        for r in rep:
            print(f"{'OK ' if r['ok'] else 'ERR'} {r['server']}: {', '.join(r['tools']) or r['error']}")
            for d in r["dropped"]:
                print(f"    dropped {d['tool']}: {d['why']}")
        if a.pin_mcp:
            print("tool definitions re-pinned in security/mcp_pins.json")
        return
    if a.forget:
        memory.forget_all(HERE, cfg, a.user or os.environ.get("AGENT_USER", "local-user"))
        print("memory cleared")
        return
    if a.evals:
        res = run_evals(cfg, HERE)
        print("@@EVALS " + json.dumps(res) if a.events else "")
        for r in res:
            tag = "SKIP " if r.get("skipped") else ("PASS " if r["pass"] else "FAIL ")
            print(tag + r["name"] + ("" if r["pass"] else "  -> " + "; ".join(r["fails"])))
        sys.exit(0 if all(r["pass"] for r in res) else 1)
    task = a.task or input("Task> ")
    approver = StdinJSONApprover(None) if a.events else TTYApprover()
    summary, tracer = run(task, cfg, HERE, approver=approver, echo=a.events, user=a.user, role=a.role)
    if not a.events:
        print("\n" + "=" * 60 + f"\n{summary['text']}\n" + "=" * 60)
        print(f"status={summary['status']} turns={summary['turns']} cost=${summary['cost']:.4f} trace={tracer.path}")


if __name__ == "__main__":
    main()
