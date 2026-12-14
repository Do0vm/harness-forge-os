"""Trace recorder: one JSON line per event, so every run can be replayed.

Events are written to traces/<run_id>.jsonl. When the harness is started by
Harness Forge (--events), each event is also printed to stdout prefixed with
"@@EV " so the Forge UI can stream it live.
"""
import json, os, time, uuid, re

SECRET_RE = re.compile(r"(sk-[A-Za-z0-9_\-]{16,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,}|xox[bap]-[A-Za-z0-9\-]{10,})")


def _secret_values():
    names = [n for n in os.environ.get("HARNESS_SECRET_VARS", "").split(",") if n]
    return [os.environ[n] for n in names if len(os.environ.get(n, "")) >= 6]


def _scrub(obj, vals=None):
    """Never write anything that looks like a credential - or the value of a declared secret - into a trace."""
    vals = _secret_values() if vals is None else vals
    if isinstance(obj, str):
        obj = SECRET_RE.sub("[SECRET-REDACTED]", obj)
        for v in vals:
            obj = obj.replace(v, "[SECRET-REDACTED]")
        return obj
    if isinstance(obj, dict):
        return {k: _scrub(v, vals) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_scrub(v, vals) for v in obj]
    return obj


class Tracer:
    def __init__(self, project_dir, agent_name, enabled=True, echo=False, log_prompts=False, pii_types=None):
        self.run_id = time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:6]
        self.enabled = enabled
        self.echo = echo
        self.log_prompts = log_prompts
        self.agent = agent_name
        self.t0 = time.time()
        self.events = []
        self.pii_types = pii_types  # privacy.mask_pii_in_traces: the file on disk is masked, the live view is not
        self.path = None
        if enabled:
            d = os.path.join(project_dir, "traces")
            os.makedirs(d, exist_ok=True)
            self.path = os.path.join(d, self.run_id + ".jsonl")

    def emit(self, kind, **data):
        ev = {"ts": round(time.time(), 3), "t": round(time.time() - self.t0, 3),
              "run": self.run_id, "kind": kind}
        ev.update(_scrub(data))
        self.events.append(ev)
        line = json.dumps(ev, ensure_ascii=False, default=str)
        if self.path:
            disk = line
            if self.pii_types:
                from . import privacy
                disk = json.dumps(privacy.mask_obj(ev, self.pii_types), ensure_ascii=False, default=str)
            with open(self.path, "a", encoding="utf-8") as f:
                f.write(disk + "\n")
        if self.echo:
            print("@@EV " + line, flush=True)
        return ev
