"""Regenerate every template as a mock-provider project, then run its behaviour tests,
the red-team attack suite and the integrity check. Exits non-zero if anything fails.

    python tests/regress.py
"""
import copy, json, os, re, shutil, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from forge import templates as T, generator as G  # noqa: E402

failed = 0
for t in T.TEMPLATES:
    cfg = T.upgrade(copy.deepcopy(t["config"]))
    cfg["name"] = "zz-test-" + t["id"].replace("_", "-")
    cfg["model"]["provider"] = "mock"
    d = G.project_dir(cfg["name"])
    G.write_project(cfg, docs=t.get("docs"), tmpl_name=t["name"], infra=t.get("infra"), classes=t.get("classes"))
    env = dict(os.environ, PYTHONIOENCODING="utf-8")
    run = lambda *a: subprocess.run([sys.executable, "run.py", *a], cwd=d, capture_output=True, text=True,
                                    encoding="utf-8", errors="replace", env=env, timeout=300)
    ev = run("--evals", "--provider", "mock")
    npass, nfail = len(re.findall(r"^PASS ", ev.stdout, re.M)), len(re.findall(r"^FAIL ", ev.stdout, re.M))
    rt = run("--redteam", "--events")
    rj = next((json.loads(l[10:]) for l in rt.stdout.splitlines() if l.startswith("@@REDTEAM ")), None)
    vf = run("--verify")
    through = rj["summary"]["failed"] if rj else "?"
    ok = ev.returncode == 0 and nfail == 0 and npass > 0 and through == 0 and vf.returncode == 0
    failed += not ok
    print(f"{'PASS' if ok else 'FAIL'}  {t['id']:<18} evals {npass}/{npass + nfail}  "
          f"red-team blocked {rj['summary']['passed'] if rj else '?'} got-through {through}  verify-exit {vf.returncode}")
    if not ok:
        print("   " + (ev.stdout + ev.stderr + rt.stderr + vf.stdout + vf.stderr)[-800:].replace("\n", "\n   "))
    shutil.rmtree(d, ignore_errors=True)

print(f"\n{len(T.TEMPLATES) - failed}/{len(T.TEMPLATES)} templates passed")
sys.exit(1 if failed else 0)
