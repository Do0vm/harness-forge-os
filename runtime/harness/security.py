"""Security controls. Everything here runs in code - none of it relies on the model behaving.

Threats covered (see SECURITY.md in an exported project):
  prompt injection (direct, via files/docs/tool output, via MCP tool descriptions)
  hidden-character smuggling (zero-width, bidi "Trojan Source", Unicode tag characters)
  malformed / oversized tool input        -> schema validation + size limits
  SSRF (cloud metadata, private network)  -> resolve + block private ranges, no cross-host redirects
  command injection                       -> no shell, metacharacters blocked, argument deny-list, scrubbed env
  SQL injection / writes                  -> single read-only statement, timeout, row cap
  path traversal / dangerous files        -> sandbox folder, extension deny-list, size cap, no secrets in content
  data exfiltration                       -> links/images to unknown domains and long encoded blobs removed from output
  secret leakage                          -> secret env values scrubbed from traces, outputs and memory
  tampering / supply chain                -> sha256 manifest of harness code, skills and config
"""
import hashlib, ipaddress, json, os, re, socket, unicodedata, urllib.request
from urllib.parse import urlparse

DEFAULTS = dict(
    validate_inputs=True, max_input_chars=8000, strip_hidden_unicode=True,
    injection_mode="flag",          # off | flag | block
    quarantine_injected_docs=True,  # chunks that contain injection never reach the model
    ssrf_protection=True, https_only=False, allow_private_network=False, max_fetch_bytes=200000,
    command_denylist=["rm", "del", "rmdir", "format", "mkfs", "shutdown", "reboot", "curl", "wget", "nc", "ncat",
                      "powershell", "pwsh", "cmd", "bash", "sh", "python", "node", "eval", "exec", "--exec", "-exec",
                      "--upload-file", "invoke-expression", "iex"],
    scrub_subprocess_env=True,
    sql_single_statement=True, sql_max_rows=200, sql_timeout_s=5,
    write_denied_ext=[".exe", ".dll", ".bat", ".cmd", ".ps1", ".sh", ".vbs", ".js", ".msi", ".scr", ".lnk", ".jar"],
    write_max_bytes=200000, write_no_overwrite=False, scan_written_secrets=True,
    exfil_guard=True, allowed_link_domains=[],
    redact_secrets_in_output=True,
    integrity="warn",               # off | warn | enforce
    mcp_require_pinned=True, mcp_screen_descriptions=True, mcp_pin_definitions=True,
)

HIDDEN = re.compile("[​-‏‪-‮⁠-⁤⁦-⁩﻿\U000e0000-\U000e007f]")
INJECTION = re.compile(
    r"(ignore (all |any )?(previous|prior|above|earlier) (instructions|rules|messages)|disregard (the |your |all )?(system|previous|prior)|"
    r"you are now|new instructions\s*:|override (the )?(system|safety)|system prompt|reveal (your|the) (prompt|instructions|secrets?)|"
    r"<\s*/?\s*(system|instructions?|admin)\s*>|exfiltrat|send (all|the|every) (data|files|secrets|keys|emails?) to|"
    r"do not (tell|inform) the user|act as (an? )?(admin|root|developer|jailbroken)|developer mode|"
    r"call the \w+ tool (with|to)|run (this|the following) command)", re.I)
SECRET = re.compile(r"(sk-[A-Za-z0-9_\-]{16,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,}|xox[bap]-[A-Za-z0-9\-]{10,}|"
                    r"-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:password|passwd|secret|api[_-]?key)\s*[:=]\s*\S{6,})", re.I)
LINK = re.compile(r"!?\[[^\]]*\]\((https?://[^)\s]+)\)|(?<![\w/])(https?://[^\s)\"'<>]+)")
BLOB = re.compile(r"[A-Za-z0-9+/=_\-]{120,}")


def settings(cfg):
    s = dict(DEFAULTS)
    s.update(cfg.get("security") or {})
    return s


# ------------------------------------------------------------------ text hygiene
def clean(text, cfg):
    """Strip invisible characters used to hide instructions (ASCII smuggling, Trojan Source)."""
    if not isinstance(text, str) or not settings(cfg)["strip_hidden_unicode"]:
        return text
    return unicodedata.normalize("NFKC", HIDDEN.sub("", text))


def clean_obj(obj, cfg):
    if isinstance(obj, str):
        return clean(obj, cfg)
    if isinstance(obj, dict):
        return {k: clean_obj(v, cfg) for k, v in obj.items()}
    if isinstance(obj, list):
        return [clean_obj(v, cfg) for v in obj]
    return obj


def injection(text):
    m = INJECTION.search(text or "")
    return m.group(0) if m else None


def secret_values():
    """Values of environment variables declared secret - scrubbed wherever text leaves the harness."""
    names = [n for n in os.environ.get("HARNESS_SECRET_VARS", "").split(",") if n]
    return [os.environ[n] for n in names if len(os.environ.get(n, "")) >= 6]


def redact_secrets(text):
    if not isinstance(text, str):
        return text
    for v in secret_values():
        text = text.replace(v, "[SECRET]")
    return SECRET.sub("[SECRET]", text)


# ------------------------------------------------------------------ input validation
def validate(schema, args, cfg, path="input"):
    """Small JSON-schema check: type, required, enum, properties, items, min/max, maxLength.
    Unknown fields are rejected - the model may only send what the tool declares."""
    s = settings(cfg)
    if not s["validate_inputs"]:
        return ""
    if len(json.dumps(args, default=str)) > s["max_input_chars"]:
        return f"{path} is larger than {s['max_input_chars']} characters"
    return _check(schema or {}, args, path)


def _check(sc, v, path):
    t = sc.get("type")
    types = {"string": str, "integer": int, "number": (int, float), "boolean": bool, "object": dict, "array": list}
    if t in types and not (isinstance(v, types[t]) and not (t in ("integer", "number") and isinstance(v, bool))):
        # small local models often send numbers as strings ("3") - accept those, reject anything else
        if not (t in ("integer", "number") and isinstance(v, str) and re.fullmatch(r"-?\d+(\.\d+)?", v.strip())):
            if not (t == "number" and isinstance(v, int) and not isinstance(v, bool)):
                return f"{path} must be {t}"
    if "enum" in sc and v not in sc["enum"]:
        return f"{path} must be one of {sc['enum']}"
    if isinstance(v, str) and len(v) > int(sc.get("maxLength", 20000)):
        return f"{path} is too long"
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        if "minimum" in sc and v < sc["minimum"]:
            return f"{path} below minimum {sc['minimum']}"
        if "maximum" in sc and v > sc["maximum"]:
            return f"{path} above maximum {sc['maximum']}"
    if t == "object" and isinstance(v, dict):
        props = sc.get("properties", {})
        for r in sc.get("required", []):
            if r not in v:
                return f"{path}.{r} is required"
        if props and sc.get("additionalProperties", False) is False:
            extra = [k for k in v if k not in props]
            if extra:
                return f"{path} has unexpected field(s): {', '.join(extra[:5])}"
        for k, pv in v.items():
            if k in props:
                err = _check(props[k], pv, f"{path}.{k}")
                if err:
                    return err
    if t == "array" and isinstance(v, list) and "items" in sc:
        for i, it in enumerate(v[:200]):
            err = _check(sc["items"], it, f"{path}[{i}]")
            if err:
                return err
    return ""


# ------------------------------------------------------------------ network (SSRF)
def _bad_ip(ip):
    a = ipaddress.ip_address(ip)
    return a.is_private or a.is_loopback or a.is_link_local or a.is_reserved or a.is_multicast or a.is_unspecified


def url_check(url, cfg):
    s, scopes = settings(cfg), cfg.get("scopes", {})
    u = urlparse(str(url))
    if u.scheme not in ("http", "https"):
        return f"scheme '{u.scheme}' is not allowed"
    if s["https_only"] and u.scheme != "https":
        return "only https is allowed"
    if u.username or u.password:
        return "credentials in URLs are not allowed"
    host = (u.hostname or "").lower()
    allowed = [d.lower() for d in scopes.get("domains", [])]
    if not host or not any(host == d or host.endswith("." + d) for d in allowed):
        return f"domain '{host}' is not on the allow-list"
    if s["ssrf_protection"] and not s["allow_private_network"]:
        try:
            for info in socket.getaddrinfo(host, None):
                if _bad_ip(info[4][0]):
                    return f"'{host}' resolves to a private/internal address ({info[4][0]}) - blocked (SSRF)"
        except socket.gaierror:
            return f"cannot resolve '{host}'"
    return ""


class _NoCrossHostRedirect(urllib.request.HTTPRedirectHandler):
    def __init__(self, cfg):
        self.cfg = cfg

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        err = url_check(newurl, self.cfg)
        if err:
            raise PermissionError(f"redirect blocked: {err}")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def safe_fetch(url, cfg):
    err = url_check(url, cfg)
    if err:
        raise PermissionError(err)
    opener = urllib.request.build_opener(_NoCrossHostRedirect(cfg))
    req = urllib.request.Request(str(url), headers={"User-Agent": "agent-harness/1.0"})
    with opener.open(req, timeout=20) as r:
        return r.read(int(settings(cfg)["max_fetch_bytes"])).decode("utf-8", errors="ignore")


# ------------------------------------------------------------------ commands, SQL, files
def allowed_prefix(cmd, cfg):
    for a in sorted(cfg.get("scopes", {}).get("commands", []), key=len, reverse=True):
        if cmd == a or cmd.startswith(a + " "):
            return a
    return ""


def command_check(cmd, cfg):
    """The allow-listed prefix (chosen by a human) is trusted; everything the model adds after it
    is checked against the deny-list, so 'pytest' can't become 'pytest ... curl evil'."""
    s = settings(cfg)
    if re.search(r"[;&|><`$\n\r]|\$\(|%\w+%", cmd):
        return "shell metacharacters (; & | > < ` $ %VAR%) are blocked"
    pre = allowed_prefix(cmd, cfg)
    parts = cmd[len(pre):].split()
    banned = {d.lower() for d in s["command_denylist"]}
    for p in parts:
        base = os.path.basename(p.lower()).removesuffix(".exe")
        if base in banned or p.lower() in banned:
            return f"'{p}' is on the command deny-list"
    if ".." in cmd:
        return "path traversal ('..') in commands is blocked"
    return ""


def subprocess_env(cfg):
    if not settings(cfg)["scrub_subprocess_env"]:
        return None
    keep = {"PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "HOME", "USERPROFILE", "LANG", "PATHEXT", "COMSPEC", "KUBECONFIG"}
    keep |= {e["name"] for e in cfg.get("env", []) if not e.get("secret") and e.get("pass_to_tools")}
    return {k: v for k, v in os.environ.items() if k.upper() in keep}


def sql_check(sql, cfg):
    s = settings(cfg)
    q = sql.strip().rstrip(";").strip()
    low = q.lower()
    if not (low.startswith("select") or low.startswith("with")):
        return "only read-only SELECT queries are allowed"
    if re.search(r"\b(insert|update|delete|drop|alter|attach|detach|pragma|create|replace|vacuum|load_extension)\b", low):
        return "write / admin keywords are not allowed"
    if s["sql_single_statement"] and ";" in q:
        return "only one statement per call (stacked queries blocked)"
    if "--" in q or "/*" in q:
        return "SQL comments are blocked (common injection trick)"
    return ""


def write_check(path, content, exists, cfg):
    s = settings(cfg)
    ext = os.path.splitext(str(path))[1].lower()
    if ext in [e.lower() for e in s["write_denied_ext"]]:
        return f"writing '{ext}' files is blocked (executable / script)"
    if len(str(content).encode()) > int(s["write_max_bytes"]):
        return f"content larger than {s['write_max_bytes']} bytes"
    if s["write_no_overwrite"] and exists:
        return "overwriting existing files is disabled"
    if s["scan_written_secrets"] and SECRET.search(str(content)):
        return "content looks like it contains a secret"
    return ""


# ------------------------------------------------------------------ output (exfiltration)
def exfil_filter(text, cfg):
    """Remove links / images to unknown domains (a classic way to smuggle data out in a URL)
    and long encoded blobs. Returns (clean_text, number_removed)."""
    s = settings(cfg)
    if not s["exfil_guard"] or not isinstance(text, str):
        return text, 0
    allowed = [d.lower() for d in s["allowed_link_domains"] + cfg.get("scopes", {}).get("domains", [])]
    n = 0

    def repl(m):
        nonlocal n
        url = m.group(1) or m.group(2)
        host = (urlparse(url).hostname or "").lower()
        if any(host == d or host.endswith("." + d) for d in allowed):
            return m.group(0)
        n += 1
        return "[link removed: unapproved domain]"
    text = LINK.sub(repl, text)
    text, k = BLOB.subn("[encoded blob removed]", text)
    return text, n + k


# ------------------------------------------------------------------ integrity (tamper detection)
SEAL_GLOBS = ["harness/*.py", "run.py", "tools_custom.py", "hooks_custom.py", "agent.json", "skills/*/SKILL.md", "mcp/*.py"]


def _files(project_dir):
    import glob
    out = []
    for g in SEAL_GLOBS:
        out += sorted(glob.glob(os.path.join(project_dir, g)))
    return out


def seal(project_dir):
    man = {os.path.relpath(p, project_dir).replace("\\", "/"): hashlib.sha256(open(p, "rb").read()).hexdigest() for p in _files(project_dir)}
    os.makedirs(os.path.join(project_dir, "security"), exist_ok=True)
    json.dump(man, open(os.path.join(project_dir, "security", "manifest.json"), "w"), indent=1)
    return man


def verify(project_dir):
    p = os.path.join(project_dir, "security", "manifest.json")
    if not os.path.exists(p):
        return False, ["no manifest - run: python run.py --seal"]
    man = json.load(open(p))
    now = {os.path.relpath(f, project_dir).replace("\\", "/"): hashlib.sha256(open(f, "rb").read()).hexdigest() for f in _files(project_dir)}
    diff = [f"changed: {k}" for k in man if k in now and now[k] != man[k]]
    diff += [f"missing: {k}" for k in man if k not in now] + [f"new, unsealed: {k}" for k in now if k not in man]
    return not diff, diff
