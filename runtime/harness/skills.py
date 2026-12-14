"""Skills: reusable know-how the agent loads only when it needs it.

Layout (same shape as Agent Skills):
  skills/<name>/SKILL.md      ---
                              name: refund-policy-check
                              description: when to use this skill (one line, shown to the model)
                              ---
                              step-by-step instructions...

Only the name + description of each skill go into the system prompt (cheap).
The model calls load_skill(name) to read the full instructions (progressive disclosure).
Skill files are screened for prompt injection and covered by the integrity seal.
"""
import glob, os, re
from . import security

FRONT = re.compile(r"^---\s*\n(.*?)\n---\s*\n?(.*)$", re.S)


def parse(text):
    m = FRONT.match(text)
    meta, body = {}, text
    if m:
        for line in m.group(1).splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                meta[k.strip()] = v.strip().strip('"')
        body = m.group(2)
    return meta, body.strip()


def render(skill):
    desc = " ".join(str(skill.get("description", "")).split())
    return f"---\nname: {skill['name']}\ndescription: {desc}\n---\n\n{skill.get('body', '').strip()}\n"


def available(project_dir, cfg):
    """Skills on disk that are enabled in agent.json (or all on disk if agent.json lists none)."""
    listed = {s["name"]: s for s in cfg.get("skills", [])}
    out = []
    for path in sorted(glob.glob(os.path.join(project_dir, "skills", "*", "SKILL.md"))):
        name = os.path.basename(os.path.dirname(path))
        if listed and (name not in listed or not listed[name].get("enabled", True)):
            continue
        meta, body = parse(security.clean(open(path, encoding="utf-8", errors="ignore").read(), cfg))
        out.append(dict(name=meta.get("name", name), folder=name, description=meta.get("description", ""),
                        body=body, path=path, flagged=security.injection(body) or security.injection(meta.get("description", ""))))
    return out


def catalog(project_dir, cfg):
    sk = available(project_dir, cfg)
    if not sk:
        return ""
    lines = [f"- {s['name']}: {s['description']}" for s in sk]
    return ("<skills>\nYou can load these skills with the load_skill tool when a task matches the description. "
            "Load a skill before doing that kind of task.\n" + "\n".join(lines) + "\n</skills>")


def load(project_dir, cfg, name):
    for s in available(project_dir, cfg):
        if name in (s["name"], s["folder"]):
            if s["flagged"] and security.settings(cfg)["injection_mode"] == "block":
                raise PermissionError(f"skill '{name}' contains instruction-override text ('{s['flagged']}') and was not loaded")
            note = f"\n\n[warning: this skill contains suspicious text: '{s['flagged']}']" if s["flagged"] else ""
            return f"<skill name=\"{s['name']}\">\n{s['body']}\n</skill>{note}"
    raise LookupError(f"no skill named '{name}'. Available: {', '.join(s['name'] for s in available(project_dir, cfg)) or 'none'}")
