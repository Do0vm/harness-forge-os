"""Application lifecycle management (ALM) for this agent: versioned releases, promotion gates, rollback and an
append-only change log. Built from the Microsoft Learn module "Design ALM process for AI-powered business solutions"
and the governance unit of the Responsible AI module (audit trails for changes to models and data).

  dev      the working copy you edit in Harness Forge (unmanaged)
  test     a frozen, versioned release bundle; entering test needs Gate 1
  preprod  the same bundle, promoted after Gate 2 (regression, policy, cost)
  prod     the same bundle, promoted after Gate 3 (human sign-off by someone other than the maker, compliance, RAI)

A release is never edited: releases/<version>/bundle/ holds copies of every behaviour-relevant file and
manifest.json their sha256 hashes, so `python run.py --releases` detects any change. Gates read evidence
that was recorded against the exact bundle hash (tests and red team that ran on another version do not count).

Names (maker, approver) are typed, not authenticated: this is a local tool. In production, take them from your
identity provider and run the gates in your pipeline (`python run.py --gate prod` exits 1 when a gate fails).
"""
import datetime, glob, hashlib, json, os, re, shutil, time

ENVS = ["dev", "test", "preprod", "prod"]
ENV_LABEL = {"dev": "Dev (working copy)", "test": "Test", "preprod": "Pre-prod", "prod": "Prod"}
BUNDLE_GLOBS = ["agent.json", "context/company.md", "context/classification.json", "context/docs/*", "skills/*/SKILL.md",
                "tools_custom.py", "hooks_custom.py", "mcp/*.py", "evals/scenarios.json", "infra/*", "harness/*.py", "run.py"]
DOC_KEYS = ("governance", "architecture", "architect", "verdict", "description")  # paperwork: does not change behaviour
SEMVER = re.compile(r"^\d+\.\d+\.\d+$")


def _sha(b):
    return hashlib.sha256(b).hexdigest()


def _rel(project_dir, p):
    return os.path.relpath(p, project_dir).replace("\\", "/")


def bundle_files(project_dir):
    out = []
    for g in BUNDLE_GLOBS:
        out += [p for p in sorted(glob.glob(os.path.join(project_dir, g))) if os.path.isfile(p)]
    return out


def _file_sha(project_dir, p):
    if os.path.basename(p) == "agent.json":  # hash behaviour only, not owners / notes / business case
        try:
            cfg = json.load(open(p, encoding="utf-8"))
            return _sha(json.dumps({k: v for k, v in cfg.items() if k not in DOC_KEYS}, sort_keys=True).encode())
        except (OSError, ValueError):
            pass
    return _sha(open(p, "rb").read())


def bundle(project_dir):
    """-> {"sha", "files": {path: sha}}: the identity of this exact version of the agent."""
    files = {_rel(project_dir, p): _file_sha(project_dir, p) for p in bundle_files(project_dir)}
    return {"sha": _sha(json.dumps(files, sort_keys=True).encode())[:16], "files": files}


def bundle_sha(project_dir):
    return bundle(project_dir)["sha"]


# ------------------------------------------------------------------ change log (who changed what, when)
def _changes_path(project_dir):
    return os.path.join(project_dir, "audit", "changes.jsonl")


def record_change(project_dir, actor, action, paths=None, before="", after="", detail=""):
    """Append-only and hash-chained like the tool audit log. Paths and hashes only - never the values."""
    p = _changes_path(project_dir)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    prev = "genesis"
    if os.path.exists(p):
        lines = open(p, "rb").read().splitlines()
        if lines:
            prev = _sha(lines[-1])[:24]
    entry = dict(ts=time.time(), at=datetime.datetime.now().isoformat(timespec="seconds"), actor=str(actor or "unknown")[:60],
                 action=str(action)[:40], paths=list(paths or [])[:60], before=before, after=after, detail=str(detail)[:300], prev=prev)
    with open(p, "a", encoding="utf-8") as f:
        f.write(json.dumps(entry, ensure_ascii=False) + "\n")
    return entry


def read_changes(project_dir, n=200):
    p = _changes_path(project_dir)
    out = []
    if os.path.exists(p):
        for line in open(p, encoding="utf-8"):
            try:
                out.append(json.loads(line))
            except ValueError:
                pass
    return out[-n:]


def verify_changes(project_dir):
    p = _changes_path(project_dir)
    if not os.path.exists(p):
        return True, "no changes recorded yet"
    prev = "genesis"
    lines = open(p, "rb").read().splitlines()
    for i, line in enumerate(lines):
        try:
            e = json.loads(line)
        except ValueError:
            return False, f"line {i + 1} is not valid JSON"
        if e.get("prev") != prev:
            return False, f"chain broken at line {i + 1}: an entry was edited or removed"
        prev = _sha(line)[:24]
    return True, f"{len(lines)} entries, chain intact"


def diff_paths(a, b, base="", out=None, limit=60):
    """Dotted key paths that differ between two configs (values are not returned)."""
    out = [] if out is None else out
    if len(out) >= limit:
        return out
    if isinstance(a, dict) and isinstance(b, dict):
        for k in sorted(set(a) | set(b)):
            if k.startswith("_"):
                continue
            diff_paths(a.get(k), b.get(k), f"{base}.{k}" if base else k, out, limit)
    elif isinstance(a, list) and isinstance(b, list) and len(a) == len(b) and len(a) <= 200:
        for i, (x, y) in enumerate(zip(a, b)):
            diff_paths(x, y, f"{base}.{i}", out, limit)
    elif a != b:
        out.append(base + (f" (list {len(a)}->{len(b)})" if isinstance(a, list) and isinstance(b, list) else ""))
    return out


def cfg_hash(cfg):
    return _sha(json.dumps(cfg or {}, sort_keys=True, default=str).encode())[:12]


# ------------------------------------------------------------------ releases + environments
def _rel_dir(project_dir, version=""):
    return os.path.join(project_dir, "releases", version) if version else os.path.join(project_dir, "releases")


def _envs_path(project_dir):
    return os.path.join(project_dir, "releases", "environments.json")


def environments(project_dir):
    try:
        e = json.load(open(_envs_path(project_dir), encoding="utf-8"))
    except (OSError, ValueError):
        e = {}
    return {k: e.get(k) for k in ENVS[1:]}


def _save_envs(project_dir, envs):
    os.makedirs(_rel_dir(project_dir), exist_ok=True)
    json.dump(envs, open(_envs_path(project_dir), "w", encoding="utf-8"), indent=1)


def releases(project_dir):
    out = []
    for p in glob.glob(os.path.join(_rel_dir(project_dir), "*", "manifest.json")):
        try:
            out.append(json.load(open(p, encoding="utf-8")))
        except (OSError, ValueError):
            pass
    key = lambda m: tuple(int(x) for x in m["version"].split(".")) if SEMVER.match(m.get("version", "")) else (0, 0, 0)
    return sorted(out, key=key, reverse=True)


def manifest(project_dir, version):
    return json.load(open(os.path.join(_rel_dir(project_dir, version), "manifest.json"), encoding="utf-8"))


def _write_manifest(project_dir, m):
    json.dump(m, open(os.path.join(_rel_dir(project_dir, m["version"]), "manifest.json"), "w", encoding="utf-8"), indent=1)


def release_cfg(project_dir, version, current=None):
    """The configuration a promotion gate judges: behaviour from the frozen release, paperwork (owners, reviews,
    sign-offs, business case - the keys that do not change behaviour) from the current project, because reviews
    and approvals happen while a release waits in Test or Pre-prod."""
    rc = json.load(open(os.path.join(_rel_dir(project_dir, version), "bundle", "agent.json"), encoding="utf-8"))
    for k in DOC_KEYS:
        if current is not None and k in current:
            rc[k] = current[k]
    return rc


def verify_release(project_dir, version):
    m = manifest(project_dir, version)
    root = os.path.join(_rel_dir(project_dir, version), "bundle")
    bad = []
    for rel, sha in m["files"].items():
        p = os.path.join(root, rel)
        if not os.path.exists(p):
            bad.append(f"missing: {rel}")
        elif _file_sha(root, p) != sha:
            bad.append(f"changed: {rel}")
    return not bad, bad


def next_version(project_dir, part="minor"):
    rs = [m["version"] for m in releases(project_dir) if SEMVER.match(m.get("version", ""))]
    if not rs:
        return "1.0.0"
    a, b, c = (int(x) for x in rs[0].split("."))
    return {"major": f"{a + 1}.0.0", "minor": f"{a}.{b + 1}.0", "patch": f"{a}.{b}.{c + 1}"}.get(part, f"{a}.{b + 1}.0")


# ------------------------------------------------------------------ evidence + gates
def evidence(project_dir, cfg):
    """Everything the gates look at, measured now on the working copy and tied to its bundle hash."""
    from . import data, security, monitor, architect
    b = bundle(project_dir)
    ev = dict(bundle=b["sha"], at=time.time())
    try:
        r = json.load(open(os.path.join(project_dir, "evals", "last_results.json"), encoding="utf-8"))
        res = [x for x in r.get("results", []) if not x.get("skipped")]
        ev["evals"] = dict(passed=sum(1 for x in res if x.get("pass")), total=len(res), bundle=r.get("bundle", ""),
                           provider=r.get("provider"), at=r.get("at"))
    except (OSError, ValueError):
        ev["evals"] = None
    try:
        r = json.load(open(os.path.join(project_dir, "security", "redteam_last.json"), encoding="utf-8"))
        ev["redteam"] = dict(failed=r["summary"]["failed"], passed=r["summary"]["passed"], bundle=r.get("bundle", ""), at=r["summary"].get("at"))
    except (OSError, ValueError, KeyError):
        ev["redteam"] = None
    try:
        pr = data.practices(project_dir, cfg)
        ev["data"] = {p["key"]: p["status"] for p in pr}
    except Exception as e:
        ev["data"] = {"error": str(e)[:120]}
    ok, diff = security.verify(project_dir)
    ev["seal"] = dict(ok=ok, diff=diff[:5])
    try:
        rep = monitor.report(project_dir, cfg)
        w = rep["window"]
        ev["monitor"] = dict(runs=len(rep["runs"]), avg_cost_usd=w.get("avg_cost_usd"), p95_latency_s=w.get("p95_latency_s"),
                             success_rate_no_human=w.get("success_rate_no_human"), error_rate=w.get("error_rate"),
                             layers=sum(1 for l in rep["layers"] if l["criteria"]))
    except Exception:
        ev["monitor"] = None
    pl = architect.prompt_lint(cfg.get("system_prompt", ""), cfg, releases_n=len(releases(project_dir)))
    ev["prompt"] = dict(level=pl["level"], name=pl["level_name"])
    ev["changes"] = verify_changes(project_dir)[0]
    return ev


def _C(gate, cid, ok, label, detail="", fix=""):
    return dict(gate=gate, id=cid, ok=bool(ok), label=label, detail=detail, fix=fix)


def gate_checks(cfg, ev, target, rel=None, by="", note=None, has_prev=False):
    """Cumulative: target 'test' = Gate 1, 'preprod' = Gates 1+2, 'prod' = Gates 1+2+3."""
    from . import architect, privacy, router
    A = architect.settings(cfg)
    reg, gv = A["registry"], cfg.get("governance") or {}
    out = []
    # ---- Gate 1: Dev -> Test (functional validation + first safety checks)
    e = ev.get("evals")
    same = bool(e and e.get("bundle") == ev["bundle"])
    out.append(_C(1, "evals", e and e["total"] and e["passed"] == e["total"] and same,
                  f"Behaviour tests pass on this exact version ({e['passed']}/{e['total']})" if e else "Behaviour tests have been run",
                  "" if not e else ("the last test run was on another version - run the tests again" if not same else
                                    (f"{e['total'] - e['passed']} test(s) failing" if e["passed"] != e["total"] else "")), "evals"))
    r = ev.get("redteam")
    rsame = bool(r and r.get("bundle") == ev["bundle"])
    out.append(_C(1, "redteam", r and r["failed"] == 0 and rsame, f"Red team on this version: {r['failed']} attack(s) got through" if r else "Red team has been run",
                  "" if not r or rsame else "the last red-team run was on another version - run it again", "security"))
    d = ev.get("data") or {}
    out.append(_C(1, "data", d and "error" not in d and all(v != "fail" for v in d.values()),
                  "Data-source mapping: no data practice failing", ", ".join(f"{k}: {v}" for k, v in d.items() if v != "pass"), "data"))
    risky = [t["name"] for t in cfg.get("tools", []) if t.get("risk") == "high" and t.get("permission") == "allow"
             and not t.get("dry_run") and not any(c.get("then") in ("ask", "deny") for c in t.get("conditions") or [])]
    unrated = [t["name"] for t in cfg.get("tools", []) if t.get("permission") != "off" and t.get("risk") not in ("low", "medium", "high")]
    out.append(_C(1, "tools", not risky and not unrated, "Actions reviewed: every tool rated, no high-risk tool runs without a human",
                  "; ".join(([f"high risk on allow: {', '.join(risky)}"] if risky else []) + ([f"no risk level: {', '.join(unrated)}"] if unrated else [])), "permissions"))
    pr = ev.get("prompt") or {}
    out.append(_C(1, "prompt", (pr.get("level") or 0) >= 3, f"Instructions structured (prompt maturity {pr.get('level', '?')}: {pr.get('name', '')})",
                  "needs clarity, context, constraints and output format", "prompt"))
    owner = reg.get("owner") or (gv.get("owners") or {}).get("business_owner")
    out.append(_C(1, "registry", owner and reg.get("purpose"), "Agent registry: owner and purpose recorded", "", "architect"))
    if target == "test":
        return out
    # ---- Gate 2: Test -> Pre-prod (regression, data policy, cost, rollback)
    out.append(_C(2, "seal", (ev.get("seal") or {}).get("ok"), "Files match the integrity seal", "; ".join((ev.get("seal") or {}).get("diff", [])), "security"))
    out.append(_C(2, "classes", gv.get("data_classes_ok"), "Data access approved: sensitivity labels reviewed with the data owner", "", "govern"))
    mon = cfg.get("monitoring") or {}
    layers = (ev.get("monitor") or {}).get("layers", 0)
    out.append(_C(2, "monitoring", mon.get("enabled", True) and layers >= 4, f"Monitoring on, criteria in {layers}/5 layers", "", "controls"))
    g = cfg.get("guards") or {}
    m = ev.get("monitor") or {}
    over = m.get("runs") and float(g.get("max_cost_usd") or 0) and (m.get("avg_cost_usd") or 0) > float(g["max_cost_usd"])
    out.append(_C(2, "budget", float(g.get("max_cost_usd") or 0) > 0 and int(g.get("max_seconds") or 0) > 0 and not over,
                  "Cost and time budget set" + (f" (recent average ${m.get('avg_cost_usd')} per run)" if m.get("runs") else ""),
                  "average cost is above the per-run cap" if over else "", "guards"))
    pv = privacy.settings(cfg)
    cloud = privacy.is_cloud_model(cfg) or bool(privacy.router_boundary(cfg))
    out.append(_C(2, "privacy", (not cloud or pv["pii_to_model"] != "off" or pv["local_only"]) and int(pv["trace_retention_days"] or 0) > 0,
                  "Privacy: personal data masked for cloud models, trace retention set", "", "controls"))
    nt = note if note is not None else (rel or {}).get("note", "")
    out.append(_C(2, "changelog", str(nt or "").strip(), "Change log written for this release", "", "alm"))
    out.append(_C(2, "rollback", True, "Rollback plan: " + ("an earlier release can be restored" if has_prev else "first release - rollback = switch the agent off (kill switch)"), "", "alm"))
    if target == "preprod":
        return out
    # ---- Gate 3: Pre-prod -> Prod (human validation, compliance, Responsible AI)
    maker = (rel or {}).get("maker", "")
    out.append(_C(3, "signoff", by and by.strip().lower() != str(maker).strip().lower(),
                  f"Human sign-off by someone other than the maker ({maker or 'maker unknown'})", "separation of duties: maker and approver must differ", "alm"))
    rai = architect.rai_status(cfg, ev)
    out.append(_C(3, "rai", rai["done"] == rai["total"], f"Responsible AI review: {rai['done']}/{rai['total']} principles reviewed", "", "architect"))
    risk = reg.get("risk_level")
    comp = A["compliance"]
    hi_ok = risk != "high" or (comp.get("regulations") and not [t for t in cfg.get("tools", []) if t.get("risk") == "high" and t.get("permission") == "allow"])
    out.append(_C(3, "risk", risk in ("low", "medium", "high") and hi_ok, f"Risk level classified ({risk or 'not set'})" + (": high risk needs regulations listed and a human on every high-risk action" if risk == "high" else ""), "", "architect"))
    out.append(_C(3, "residency", comp.get("residency") or pv["local_only"], "Data residency decision recorded", comp.get("residency") or "", "architect"))
    goals = [c for c in A["goals"].get("criteria") or [] if c.get("metric") and str(c.get("target", "")) != ""]
    out.append(_C(3, "success", goals, f"Measurable success criteria ({len(goals)})", "", "architect"))
    cf = gv.get("confirmed") or {}
    out.append(_C(3, "governance", cf.get("q1") and cf.get("q2") and cf.get("q3"), "Governance questions 1-3 confirmed by the owner", "", "govern"))
    from . import context
    fb = context.fallback_settings(cfg)
    out.append(_C(3, "fallback", fb["enabled"], "Fallback: unclear or failed requests get a supportive answer and a hand-off", "", "architect"))
    return out


def gate_status(checks):
    return dict(ok=all(c["ok"] for c in checks), passed=sum(1 for c in checks if c["ok"]), total=len(checks))


# ------------------------------------------------------------------ actions
def create_release(project_dir, cfg, version, note, maker, force_gate=True):
    """Freeze the working copy as `version` and put it in Test (Gate 1 must pass)."""
    if not SEMVER.match(str(version)):
        raise ValueError("version must look like 1.2.0")
    d = _rel_dir(project_dir, version)
    if os.path.exists(d):
        raise ValueError(f"release {version} already exists - releases are immutable, pick a new version")
    if not str(maker or "").strip():
        raise ValueError("name the maker (who prepared this release)")
    ev = evidence(project_dir, cfg)
    checks = gate_checks(cfg, ev, "test", note=note)
    st = gate_status(checks)
    if force_gate and not st["ok"]:
        return dict(ok=False, checks=checks, evidence=ev)
    b = bundle(project_dir)
    root = os.path.join(d, "bundle")
    for rel in b["files"]:
        dst = os.path.join(root, rel)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy2(os.path.join(project_dir, rel), dst)
    m = dict(version=version, sha=b["sha"], files=b["files"], created=time.time(), maker=str(maker).strip()[:60], note=str(note or "").strip()[:2000],
             agent=cfg.get("name"), model=f"{(cfg.get('model') or {}).get('provider')}/{(cfg.get('model') or {}).get('id')}", evidence=ev, env="test",
             history=[dict(env="test", ts=time.time(), by=str(maker).strip()[:60], action="release", gate=checks)])
    _write_manifest(project_dir, m)
    envs = environments(project_dir)
    envs["test"] = version
    _save_envs(project_dir, envs)
    record_change(project_dir, maker, "release", detail=f"{version} -> test (bundle {b['sha']})")
    return dict(ok=True, checks=checks, manifest=m)


def promote(project_dir, version, target, by, current=None):
    m = manifest(project_dir, version)
    order = ENVS.index(target) if target in ENVS else -1
    if order < 2 or ENVS[order - 1] != m.get("env"):
        raise ValueError(f"{version} is in {m.get('env')}: it can only move to {ENVS[ENVS.index(m.get('env')) + 1] if m.get('env') in ENVS[:-1] else 'nowhere'}")
    ok, bad = verify_release(project_dir, version)
    if not ok:
        raise ValueError("release files were changed after release: " + "; ".join(bad[:5]))
    rcfg = release_cfg(project_dir, version, current)
    has_prev = any(x["version"] != version for x in releases(project_dir))
    checks = gate_checks(rcfg, m["evidence"], target, rel=m, by=by, has_prev=has_prev)
    if not gate_status(checks)["ok"]:
        return dict(ok=False, checks=checks)
    m["env"] = target
    m["history"].append(dict(env=target, ts=time.time(), by=str(by).strip()[:60], action="promote", gate=checks))
    _write_manifest(project_dir, m)
    envs = environments(project_dir)
    prev = envs.get(target)
    envs[target] = version
    _save_envs(project_dir, envs)
    record_change(project_dir, by, "promote", detail=f"{version} -> {target}" + (f" (replaces {prev})" if prev else ""))
    return dict(ok=True, checks=checks, replaced=prev)


def rollback(project_dir, env, to_version, by, reason=""):
    """Point an environment back at an earlier release that was already approved for it."""
    if env not in ENVS[1:]:
        raise ValueError("unknown environment")
    m = manifest(project_dir, to_version)
    if not any(h.get("env") == env for h in m.get("history", [])):
        raise ValueError(f"{to_version} was never approved for {env}")
    ok, bad = verify_release(project_dir, to_version)
    if not ok:
        raise ValueError("release files were changed after release: " + "; ".join(bad[:5]))
    envs = environments(project_dir)
    was = envs.get(env)
    envs[env] = to_version
    _save_envs(project_dir, envs)
    m["history"].append(dict(env=env, ts=time.time(), by=str(by).strip()[:60], action="rollback", reason=str(reason)[:300], gate=[]))
    _write_manifest(project_dir, m)
    record_change(project_dir, by, "rollback", detail=f"{env}: {was} -> {to_version}. {reason}"[:300])
    return dict(ok=True, env=env, was=was, now=to_version)


def stage(project_dir):
    """The furthest environment that holds a release ('dev' when there is none)."""
    envs = environments(project_dir)
    for e in reversed(ENVS[1:]):
        if envs.get(e):
            return e
    return "dev"
