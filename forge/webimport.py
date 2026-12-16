"""Web import for knowledge packs: fetch a page you are allowed to use, clean it to text, stage it for review,
and only after you approve it add it to the pack as a Markdown file.

Safety rules (enforced here, not in the UI):
  * http/https only; the host must be on the pack's allow-list (exact host or a subdomain of it).
  * Every redirect hop is re-checked against the allow-list, and every resolved address must be public
    (no localhost, LAN, link-local or cloud-metadata addresses), so a page can't bounce the fetcher into your network.
  * robots.txt is respected; size (3 MB) and time (15 s) limits; text/HTML only.
  * Fetched text is untrusted: it is scanned for prompt-injection phrases and flagged for review; the RAG engine
    also quarantines such passages at query time. Nothing enters a pack without an explicit approve.
  * Optional JavaScript rendering uses Playwright with the installed Chrome if the playwright package is present."""
import hashlib, html, ipaddress, json, os, re, socket, sys, time, urllib.parse, urllib.request, urllib.robotparser
from html.parser import HTMLParser

from forge import train

UA = "HarnessForge-PackImport/1.0 (+local; respects robots.txt)"
MAX_BYTES = 3 * 1024 * 1024
TIMEOUT = 15
sys.path.insert(0, os.path.join(train.ROOT, "runtime"))


def _injection(text):
    try:
        from harness import security
        return security.injection(text)
    except Exception:
        m = re.search(r"ignore (all |any )?(previous|prior|above) (instructions|rules)|system prompt|you are now|disregard .{0,30}instructions", text or "", re.I)
        return m.group(0) if m else None


# ------------------------------------------------------------------ allow-list + network guard
def host_ok(host, allow):
    host = (host or "").lower().rstrip(".")
    return any(host == a or host.endswith("." + a) for a in (x.lower().strip().lstrip("*.").rstrip(".") for x in allow) if a)


def _public(host):
    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror:
        raise ValueError(f"can't resolve {host}")
    for i in infos:
        ip = ipaddress.ip_address(i[4][0].split("%")[0])
        if not ip.is_global or ip.is_multicast:
            raise ValueError(f"{host} resolves to a private or local address ({ip}): blocked")


def check_url(url, allow):
    u = urllib.parse.urlsplit(url.strip())
    if u.scheme not in ("http", "https"):
        raise ValueError("only http:// and https:// links")
    if u.username or u.password:
        raise ValueError("links with a username or password are not allowed")
    if not host_ok(u.hostname, allow):
        raise ValueError(f"{u.hostname} is not on this pack's allowed sites. Add it first if you have the right to use its content.")
    _public(u.hostname)
    return u


class _Guard(urllib.request.HTTPRedirectHandler):
    def __init__(self, allow):
        self.allow = allow

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check_url(urllib.parse.urljoin(req.full_url, newurl), self.allow)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def robots_ok(u):
    rp = urllib.robotparser.RobotFileParser()
    try:
        req = urllib.request.Request(f"{u.scheme}://{u.netloc}/robots.txt", headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=8) as r:
            rp.parse(r.read(200_000).decode("utf-8", "replace").splitlines())
    except Exception:
        return True  # no robots.txt (or unreachable) = no rules
    return rp.can_fetch(UA, urllib.parse.urlunsplit(u))


# ------------------------------------------------------------------ HTML -> readable Markdown-ish text
class _Text(HTMLParser):
    SKIP = {"script", "style", "noscript", "svg", "nav", "footer", "header", "aside", "form", "iframe", "button", "template"}
    BLOCK = {"p", "div", "section", "article", "main", "br", "tr", "table", "ul", "ol", "dl", "blockquote", "pre"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out, self.skip, self.title, self._t = [], 0, "", False

    def handle_starttag(self, tag, a):
        if tag in self.SKIP:
            self.skip += 1
        elif tag == "title":
            self._t = True
        elif not self.skip:
            if tag in ("h1", "h2", "h3", "h4"):
                self.out.append("\n\n" + "#" * int(tag[1]) + " ")
            elif tag == "li":
                self.out.append("\n- ")
            elif tag in ("td", "th"):
                self.out.append(" | ")
            elif tag in self.BLOCK:
                self.out.append("\n")

    def handle_endtag(self, tag):
        if tag in self.SKIP:
            self.skip = max(0, self.skip - 1)
        elif tag == "title":
            self._t = False
        elif not self.skip and (tag in self.BLOCK or tag in ("h1", "h2", "h3", "h4")):
            self.out.append("\n")

    def handle_data(self, d):
        if self._t:
            self.title += d
        elif not self.skip:
            self.out.append(d)


def html_to_text(raw):
    p = _Text()
    p.feed(raw)
    t = "".join(p.out)
    t = t.replace("\u00b6", "").replace("\u200b", "")  # header-link pilcrows, zero-width spaces
    t = re.sub(r"[ \t\r\f\v]+", " ", t)
    t = re.sub(r" *\n *", "\n", t)
    t = re.sub(r"\n{3,}", "\n\n", t).strip()
    # drop near-empty lines left by menus/buttons (keep headings and list items)
    t = "\n".join(l for l in t.split("\n") if l.startswith(("#", "- ")) or len(l.split()) >= 3 or not l.strip())
    return html.unescape(p.title).strip(), re.sub(r"\n{3,}", "\n\n", t).strip()


# ------------------------------------------------------------------ fetch
def _fetch_plain(url, allow):
    op = urllib.request.build_opener(_Guard(allow))
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html,text/plain,text/markdown;q=0.9"})
    with op.open(req, timeout=TIMEOUT) as r:
        ctype = (r.headers.get("Content-Type") or "").lower()
        if not any(k in ctype for k in ("text/html", "text/plain", "text/markdown", "application/xhtml")):
            raise ValueError(f"not a web page ({ctype or 'unknown type'}): only HTML and text are imported")
        body = r.read(MAX_BYTES + 1)
        if len(body) > MAX_BYTES:
            raise ValueError("page over 3 MB")
        cs = r.headers.get_content_charset() or "utf-8"
        return r.geturl(), ctype, body.decode(cs, "replace")


def playwright_ok():
    try:
        import playwright  # noqa: F401
        return True
    except Exception:
        return False


def _fetch_rendered(url, allow):
    """Render with Playwright + the installed Chrome. Every request the page makes is checked against the allow-list."""
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome", headless=True)
        try:
            ctx = b.new_context(user_agent=UA, java_script_enabled=True, accept_downloads=False)
            def gate(route):
                h = urllib.parse.urlsplit(route.request.url).hostname
                (route.continue_() if host_ok(h, allow) else route.abort())
            ctx.route("**/*", gate)
            pg = ctx.new_page()
            pg.goto(url, timeout=TIMEOUT * 1000, wait_until="networkidle")
            final = pg.url
            check_url(final, allow)
            return final, "text/html (rendered)", pg.content()[:MAX_BYTES]
        finally:
            b.close()


def _sdir(s):
    d = os.path.join(train.pdir(s), "web", "staged")
    os.makedirs(d, exist_ok=True)
    return d


def fetch(s, url, render=False):
    m = train._meta(s)
    allow = m.get("web_allow") or []
    if not allow:
        raise ValueError("add at least one allowed site first (only sites whose content you have the right to use)")
    u = check_url(url, allow)
    if not robots_ok(u):
        raise ValueError("this site's robots.txt asks automated tools not to fetch this page, so it was skipped")
    if render and not playwright_ok():
        raise ValueError("JavaScript rendering needs the playwright package (not installed). Fetch without rendering, or install it.")
    final, ctype, raw = (_fetch_rendered if render else _fetch_plain)(urllib.parse.urlunsplit(u), allow)
    title, text = html_to_text(raw) if "html" in ctype else ("", raw.strip())
    if len(text.split()) < 20:
        raise ValueError("almost no readable text on that page (it may need JavaScript rendering)")
    flags = []
    inj = _injection(text)
    if inj:
        flags.append(f"possible prompt injection: \"{inj[:80]}\"")
    if train.EMAIL.search(text):
        flags.append("contains email addresses (masked when the pack is built)")
    sid = hashlib.sha1(final.encode()).hexdigest()[:12]
    rec = dict(id=sid, url=url, final_url=final, title=title or urllib.parse.urlsplit(final).path.strip("/") or final, fetched=time.time(),
               rendered=bool(render), words=len(text.split()), flags=flags, text=text[:200_000])
    json.dump(rec, open(os.path.join(_sdir(s), sid + ".json"), "w", encoding="utf-8"), ensure_ascii=False)
    return {k: v for k, v in rec.items() if k != "text"} | {"preview": text[:1500]}


def staged(s):
    out = []
    for f in sorted(os.listdir(_sdir(s))):
        if f.endswith(".json"):
            r = json.load(open(os.path.join(_sdir(s), f), encoding="utf-8"))
            out.append(r)
    return out


def approve(s, sid, text=None):
    p = os.path.join(_sdir(s), re.sub(r"[^a-f0-9]", "", sid) + ".json")
    if not os.path.exists(p):
        raise ValueError("nothing staged with that id")
    r = json.load(open(p, encoding="utf-8"))
    body = (text if isinstance(text, str) and text.strip() else r["text"]).strip()
    name = "web-" + (train.slug(r["title"])[:50] or r["id"]) + ".md"
    head = (f"# {r['title']}\n\n> Source: {r['final_url']}  \n> Imported {time.strftime('%Y-%m-%d', time.localtime(r['fetched']))}, "
            f"reviewed and approved in the Forge. Web content is untrusted: passages that look like instructions are quarantined.\n\n")
    prof = train.add_file(s, name, head + body)
    m = train._meta(s)
    src = m.setdefault("web_sources", {})
    src[name] = dict(url=r["final_url"], fetched=r["fetched"], approved=time.time(), flags=r["flags"])
    train._save_meta(s, m)
    os.remove(p)
    return prof


def reject(s, sid):
    p = os.path.join(_sdir(s), re.sub(r"[^a-f0-9]", "", sid) + ".json")
    if os.path.exists(p):
        os.remove(p)
    return {"ok": True}
