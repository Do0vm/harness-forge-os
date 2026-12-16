"""TRAIN (v6): industry knowledge packs + training datasets.

What it does, honestly:
  * A pack = an industry (glossary, rules, example questions, PII hints) + your own files (txt/md/csv/json/jsonl).
  * BUILD turns the files into searchable documents (PII columns masked), indexes them with the same RAG engine the
    agents use, generates question/answer pairs (rules, plus an optional local Ollama pass) and writes:
      - qa.jsonl                 every pair with its source
      - dataset/train.jsonl, val.jsonl   chat-format fine-tuning data (90/10 split)
      - dataset/Modelfile        an Ollama model = base model + industry system prompt + few-shot examples
      - dataset/lora/            a QLoRA script + README for a real fine-tune later (NOT run here)
      - evals.json               behaviour tests you can attach to a project
  * APPLY copies the pack's documents and tests into an agent project.
No model weights change unless you run the LoRA kit yourself. Everything stays on this PC.
"""
import base64, csv, hashlib, io, json, os, random, re, shutil, subprocess, threading, time, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TRAIN = os.environ.get("FORGE_TRAIN_DIR") or os.path.join(ROOT, "training")
OLLAMA = os.environ.get("OLLAMA_HOST", "http://127.0.0.1:11434").replace("localhost", "127.0.0.1")
if not OLLAMA.startswith("http"):
    OLLAMA = "http://" + OLLAMA
EXT = (".txt", ".md", ".csv", ".json", ".jsonl")
MAX_FILE = 8 * 1024 * 1024
MAX_ROWS = 2000
JOBS = {}

# ------------------------------------------------------------------ industries
def _ind(id, name, glyph, blurb, terms, questions, pii, guard, max_class="internal"):
    return dict(id=id, name=name, glyph=glyph, blurb=blurb, terms=terms, questions=questions, pii=pii, guardrails=guard, max_class=max_class)


INDUSTRIES = [
    _ind("crm_sales", "CRM & Sales", "◆", "Pipelines, deals, accounts, renewals and forecasting.",
         {"ARR": "Annual recurring revenue: what a customer pays per year for subscriptions.",
          "Pipeline": "All open deals, grouped by stage, that could close in a period.",
          "Lead": "A person or company that showed interest but is not yet qualified.",
          "Opportunity": "A qualified lead with a deal value and an expected close date.",
          "ICP": "Ideal customer profile: the kind of company most likely to buy and stay.",
          "Win rate": "Deals won divided by deals closed (won + lost) in a period.",
          "Churn": "Customers or revenue lost when customers leave or downgrade.",
          "QBR": "Quarterly business review: a check-in meeting with a key account."},
         ["Which deals are stalled?", "What is our win rate this quarter?", "Who owns the TrailCo account?", "Which accounts renew in the next 90 days?"],
         ["email", "phone", "mobile", "contact", "name", "surname"],
         ["Never send emails or change deal stages without approval.", "Quote numbers only from the CRM or documents."]),
    _ind("support", "Customer Support", "◎", "Tickets, SLAs, refunds, returns and escalations.",
         {"SLA": "Service-level agreement: how fast a ticket must get a first reply or fix.",
          "First contact resolution": "Share of tickets solved in the first reply.",
          "Escalation": "Handing a ticket to a more senior person or another team.",
          "CSAT": "Customer satisfaction score from a post-ticket survey.",
          "Macro": "A saved reply template for a common question.",
          "Backlog": "Open tickets not yet solved."},
         ["What is the refund window?", "When must a ticket be escalated?", "What is our first-reply SLA?"],
         ["email", "phone", "address", "order", "card"],
         ["Refunds and credits always need approval.", "Answer policy questions only from the policy documents."]),
    _ind("retail", "Retail & E-commerce", "▤", "Products, stock, orders, promotions and stores.",
         {"SKU": "Stock-keeping unit: the code for one exact product variant.",
          "Sell-through": "Units sold divided by units received in a period.",
          "AOV": "Average order value.", "Shrinkage": "Stock lost to theft, damage or errors.",
          "Markdown": "A permanent price cut to clear stock.", "Basket size": "Number of items per order."},
         ["Which SKUs are low on stock?", "What is the AOV this month?", "Which promotion runs this weekend?"],
         ["email", "phone", "address", "card", "loyalty"],
         ["Price changes need approval.", "Never reveal other customers' orders."]),
    _ind("finance", "Banking & Fintech", "₿", "Accounts, payments, KYC, credit and fraud.",
         {"KYC": "Know your customer: checking who a customer really is before opening an account.",
          "AML": "Anti-money laundering: rules to detect and report suspicious money flows.",
          "Chargeback": "A card payment reversed by the bank after a customer dispute.",
          "NPL": "Non-performing loan: a loan more than 90 days behind on payments.",
          "Settlement": "When money actually moves between banks after a payment."},
         ["What documents does KYC need?", "When is a transaction flagged for AML review?", "How long does settlement take?"],
         ["account", "iban", "card", "id_number", "idnumber", "passport", "email", "phone", "balance"],
         ["No payments, transfers or limit changes without approval.", "Never show full account or card numbers."], "confidential"),
    _ind("insurance", "Insurance", "⛨", "Policies, claims, underwriting and renewals.",
         {"Premium": "What the customer pays for cover.", "Excess": "The part of a claim the customer pays themselves.",
          "Underwriting": "Deciding whether to insure someone and at what price.",
          "Loss ratio": "Claims paid divided by premiums earned.", "Rider": "An add-on to a policy that changes its cover."},
         ["What is the excess on a car claim?", "Which claims need an assessor?", "What does the loss ratio mean?"],
         ["policy", "id_number", "email", "phone", "address", "medical"],
         ["Claim decisions are made by a person; the agent only prepares them.", "Medical details are restricted."], "confidential"),
    _ind("healthcare", "Healthcare", "✚", "Appointments, patients, referrals and clinical admin (not diagnosis).",
         {"Triage": "Sorting patients by how urgently they need care.", "Referral": "Sending a patient to a specialist.",
          "EHR": "Electronic health record.", "ICD-10": "The international code list for diagnoses.",
          "PHI": "Protected health information: anything that identifies a patient's health."},
         ["How do I book a follow-up appointment?", "Which forms does a referral need?", "What counts as PHI?"],
         ["patient", "name", "id_number", "medical", "diagnosis", "phone", "email", "dob", "birth"],
         ["Never give a diagnosis or medical advice.", "Patient data is restricted and stays local."], "restricted"),
    _ind("real_estate", "Real Estate", "⌂", "Listings, viewings, leases, rentals and maintenance.",
         {"Listing": "A property advertised for sale or rent.", "Mandate": "The seller's agreement for an agent to sell.",
          "Deposit": "Money held as security for a lease.", "Levy": "Monthly fee in a sectional-title or estate complex.",
          "Transfer": "The legal change of ownership of a property."},
         ["Which listings are in Rosebank?", "How much is the deposit on unit 4B?", "What happens at transfer?"],
         ["email", "phone", "id_number", "tenant", "owner", "bank"],
         ["Price and lease changes need approval.", "Never share tenants' personal details."]),
    _ind("logistics", "Logistics & Supply chain", "⇄", "Shipments, warehouses, routes, carriers and ETAs.",
         {"ETA": "Estimated time of arrival.", "POD": "Proof of delivery.", "Lead time": "Time from order to delivery.",
          "3PL": "Third-party logistics provider.", "Incoterms": "Standard trade terms saying who pays and carries risk at each step."},
         ["Where is shipment SH-2201?", "Which carrier is fastest to Durban?", "What is our average lead time?"],
         ["phone", "email", "address", "driver"],
         ["Re-routing or cancelling shipments needs approval."]),
    _ind("telecom", "Telecom", "◬", "Plans, usage, outages, porting and billing.",
         {"ARPU": "Average revenue per user.", "Porting": "Moving a number to another network.",
          "Churn": "Subscribers who leave.", "Data bundle": "A pre-paid amount of mobile data.", "SIM swap": "Moving a number to a new SIM (a fraud risk)."},
         ["Is there an outage in Midrand?", "How does number porting work?", "Why is my bill higher?"],
         ["msisdn", "phone", "email", "id_number", "imei", "address"],
         ["SIM swaps always need identity checks by a person.", "Never read out other subscribers' details."], "confidential"),
    _ind("legal", "Legal & Compliance", "§", "Contracts, clauses, policies and regulatory duties (not legal advice).",
         {"POPIA": "South Africa's Protection of Personal Information Act.", "Indemnity": "A promise to cover another party's losses.",
          "Force majeure": "A clause that excuses a party when events beyond control stop performance.",
          "NDA": "Non-disclosure agreement.", "Data subject": "The person personal information is about."},
         ["What does our NDA say about term?", "What does POPIA require for consent?", "Which contracts renew this month?"],
         ["name", "id_number", "email", "phone", "address"],
         ["Summaries are not legal advice; a lawyer signs off.", "Quote the clause you rely on."], "confidential"),
    _ind("hospitality", "Hospitality & Travel", "✈", "Bookings, rooms, rates, events and guest requests.",
         {"ADR": "Average daily rate of a room.", "RevPAR": "Revenue per available room.",
          "Occupancy": "Share of rooms sold.", "No-show": "A guest who booked but didn't arrive.", "Rack rate": "The full, undiscounted price."},
         ["What is the cancellation policy?", "Is the conference room free on Friday?", "What is our occupancy this week?"],
         ["guest", "email", "phone", "passport", "card"],
         ["Refunds and rate overrides need approval."]),
    _ind("saas", "SaaS & IT services", "⌘", "Subscriptions, licences, incidents, onboarding and usage.",
         {"MRR": "Monthly recurring revenue.", "Seat": "One user licence.", "NRR": "Net revenue retention: revenue kept from existing customers incl. upgrades.",
          "SSO": "Single sign-on.", "Uptime": "Share of time a service is available."},
         ["How many seats does TrailCo have?", "What is our uptime SLA?", "How do I enable SSO?"],
         ["email", "phone", "name", "ip"],
         ["Licence and plan changes need approval."]),
]
IND = {i["id"]: i for i in INDUSTRIES}

EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
PHONE = re.compile(r"(?<![\d\-])(?!\d{4}-\d{2}-\d{2})(?:\+?\d[\d \-]{8,13}\d)(?![\d\-])")  # not ISO dates
IDNUM = re.compile(r"(?<!\d)\d{13}(?!\d)")
CARD = re.compile(r"(?<!\d)(?:\d[ -]?){13,16}(?!\d)")
STOP = set("a an the and or of to in on for is are was were be it this that with as at by from what which who how when does do our we you your i my".split())


def slug(s):
    return re.sub(r"[^a-z0-9\-]+", "-", str(s).lower()).strip("-")[:40] or "pack"


def pdir(s):
    d = os.path.realpath(os.path.join(TRAIN, slug(s)))
    if not d.startswith(os.path.realpath(TRAIN) + os.sep):
        raise ValueError("bad pack name")
    return d


def _meta(s):
    return json.load(open(os.path.join(pdir(s), "pack.json"), encoding="utf-8"))


def _save_meta(s, m):
    json.dump(m, open(os.path.join(pdir(s), "pack.json"), "w", encoding="utf-8"), indent=1)


def cfg_of(m):
    """A minimal agent config so the runtime's RAG engine can index and search the pack."""
    return {"rag": {"embedder": m.get("embedder", "hash"), "model": m.get("embed_model", ""), "chunk_size": 700, "overlap": 120,
                    "mode": "hybrid", "top_k": 4, "min_score": 0.0, "max_class": "restricted"},
            "security": {}, "data": {}, "privacy": {}}


# ------------------------------------------------------------------ packs
def list_packs():
    os.makedirs(TRAIN, exist_ok=True)
    out = []
    for name in sorted(os.listdir(TRAIN)):
        p = os.path.join(TRAIN, name, "pack.json")
        if os.path.isfile(p):
            m = json.load(open(p, encoding="utf-8"))
            m["slug"] = name
            out.append(m)
    return out


def create(industry, name=""):
    ind = IND.get(industry)
    if not ind:
        raise ValueError("unknown industry")
    s = slug(name or ind["id"])
    d = pdir(s)
    if os.path.exists(os.path.join(d, "pack.json")):
        raise ValueError(f"a pack called '{s}' already exists")
    for sub in ("data", "context/docs", "dataset"):
        os.makedirs(os.path.join(d, sub), exist_ok=True)
    m = dict(name=name or ind["name"], industry=industry, created=time.time(), files=[], built=None,
             max_class=ind["max_class"], mask_pii=True, embedder="hash", embed_model="", llm_model="",
             base_model="qwen2.5:7b", persona=f"You are an assistant for a {ind['name'].lower()} business.",
             extra_terms={}, extra_rules=[])
    _save_meta(s, m)
    return get(s)


def get(s):
    m = _meta(s)
    m["slug"] = slug(s)
    m["industry_info"] = IND.get(m["industry"])
    d = pdir(s)
    qa = os.path.join(d, "qa.jsonl")
    m["qa"] = [json.loads(x) for x in open(qa, encoding="utf-8")][:400] if os.path.exists(qa) else []
    return m


def update(s, b):
    m = _meta(s)
    if str(b.get("title", "")).strip():  # display name; "name" in the request is the pack's slug
        m["name"] = str(b["title"]).strip()[:80]
    for k in ("persona", "base_model", "llm_model", "embedder", "embed_model", "max_class"):
        if k in b:
            m[k] = str(b[k])[:600]
    if m.get("max_class") not in ("public", "internal", "confidential", "restricted"):
        m["max_class"] = "internal"
    if "mask_pii" in b:
        m["mask_pii"] = bool(b["mask_pii"])
    if isinstance(b.get("extra_terms"), dict):
        m["extra_terms"] = {str(k)[:60]: str(v)[:400] for k, v in list(b["extra_terms"].items())[:100] if str(k).strip()}
    if isinstance(b.get("web_allow"), list):  # sites whose content may be imported (exact host or its subdomains)
        clean = []
        for x in b["web_allow"][:40]:
            h = re.sub(r"^[a-z]+://", "", str(x).strip().lower()).split("/")[0].split(":")[0].lstrip("*.")
            if re.fullmatch(r"[a-z0-9.-]+\.[a-z]{2,}", h) and h not in clean:
                clean.append(h)
        m["web_allow"] = clean
    if isinstance(b.get("extra_rules"), list):
        m["extra_rules"] = [str(x)[:300] for x in b["extra_rules"][:30] if str(x).strip()]
    _save_meta(s, m)
    return get(s)


def remove(s):
    shutil.rmtree(pdir(s), ignore_errors=True)
    return {"ok": True}


# ------------------------------------------------------------------ files + profiling
def add_file(s, filename, text=None, b64=None):
    fn = os.path.basename(str(filename or "")).strip()
    if not fn.lower().endswith(EXT):
        raise ValueError("only " + ", ".join(EXT) + " files")
    raw = base64.b64decode(b64) if b64 else str(text or "").encode("utf-8")
    if len(raw) > MAX_FILE:
        raise ValueError("file over 8 MB")
    d = os.path.join(pdir(s), "data")
    os.makedirs(d, exist_ok=True)
    open(os.path.join(d, fn), "wb").write(raw)
    m = _meta(s)
    prof = profile(os.path.join(d, fn), m)
    m["files"] = [f for f in m["files"] if f["name"] != fn] + [prof]
    _save_meta(s, m)
    return prof


def drop_file(s, fn):
    fn = os.path.basename(fn)
    p = os.path.join(pdir(s), "data", fn)
    if os.path.exists(p):
        os.remove(p)
    m = _meta(s)
    m["files"] = [f for f in m["files"] if f["name"] != fn]
    _save_meta(s, m)
    return {"ok": True}


def _read(p):
    return open(p, encoding="utf-8-sig", errors="replace").read()


def _rows(p):
    ext = os.path.splitext(p)[1].lower()
    txt = _read(p)
    if ext == ".csv":
        try:
            dialect = csv.Sniffer().sniff(txt[:4000], delimiters=",;\t|")
        except csv.Error:
            dialect = csv.excel
        return list(csv.DictReader(io.StringIO(txt), dialect=dialect))[:MAX_ROWS]
    if ext == ".jsonl":
        out = []
        for line in txt.splitlines():
            try:
                o = json.loads(line)
                out.append(o if isinstance(o, dict) else {"value": o})
            except ValueError:
                pass
        return out[:MAX_ROWS]
    o = json.loads(txt)
    if isinstance(o, dict):
        o = next((v for v in o.values() if isinstance(v, list)), [o])
    return [x if isinstance(x, dict) else {"value": x} for x in o][:MAX_ROWS]


def _flat(d, pre=""):
    out = {}
    for k, v in d.items():
        k = f"{pre}{k}"
        if isinstance(v, dict):
            out.update(_flat(v, k + "."))
        elif isinstance(v, list):
            out[k] = ", ".join(str(x) for x in v[:10])
        else:
            out[k] = "" if v is None else str(v)
    return out


def pii_columns(cols, rows, hints):
    hit = {}
    for c in cols:
        lc = c.lower().replace(" ", "_")
        vals = [str(r.get(c, "")) for r in rows[:200] if r.get(c)]
        why = ""
        if any(h in lc for h in hints):
            why = "column name suggests personal data"
        elif vals and sum(bool(EMAIL.search(v)) for v in vals) > len(vals) * 0.3:
            why = "contains email addresses"
        elif vals and sum(bool(IDNUM.search(v) or CARD.search(v)) for v in vals) > len(vals) * 0.3:
            why = "contains ID or card numbers"
        elif vals and sum(_is_phone(v) for v in vals) > len(vals) * 0.5:
            why = "contains phone numbers"
        if why:
            hit[c] = why
    return hit


def _ctype(vals):
    vals = [v for v in vals if v != ""]
    if not vals:
        return "empty"
    if all(re.fullmatch(r"-?[\d ,]*\.?\d+", v.replace(" ", "")) for v in vals):
        return "number"
    if all(re.fullmatch(r"\d{4}-\d{2}-\d{2}.*", v) for v in vals):
        return "date"
    return "category" if len(set(vals)) <= max(3, len(vals) // 4) else "text"


def profile(p, m):
    fn = os.path.basename(p)
    ext = os.path.splitext(fn)[1].lower()
    ind = IND.get(m.get("industry"), {})
    out = dict(name=fn, kind=ext[1:], bytes=os.path.getsize(p), at=time.time())
    try:
        if ext in (".csv", ".json", ".jsonl"):
            rows = [_flat(r) for r in _rows(p)]
            cols = list(dict.fromkeys(k for r in rows[:300] for k in r))
            pii = pii_columns(cols, rows, ind.get("pii", []))
            out.update(rows=len(rows), columns=[dict(name=c, type=_ctype([r.get(c, "") for r in rows[:300]]), pii=pii.get(c, ""))
                                                for c in cols][:60], pii=len(pii))
        else:
            t = _read(p)
            out.update(words=len(t.split()), headings=len(re.findall(r"^#{1,4} ", t, re.M)),
                       pii=len(EMAIL.findall(t)) + len(IDNUM.findall(t)) + len(CARD.findall(t)))
    except Exception as e:
        out["error"] = f"{type(e).__name__}: {e}"
    return out


def _is_phone(v):
    return any(len(re.sub(r"\D", "", m.group())) >= 9 for m in PHONE.finditer(v)) and not re.fullmatch(r"[\d.]+", v.strip())


def mask(v):
    v = EMAIL.sub("[email]", v)
    v = IDNUM.sub("[id]", v)
    v = CARD.sub("[number]", v)
    return PHONE.sub(lambda m: "[phone]" if len(re.sub(r"\D", "", m.group())) >= 9 else m.group(), v)


# ------------------------------------------------------------------ build
def _keyword(ans, q=""):
    qs = set(re.findall(r"[a-z0-9]+", q.lower()))
    nums = re.findall(r"\d[\d.,%]*", ans)
    if nums:
        return nums[0].rstrip(".,")
    words = [w for w in re.findall(r"[A-Za-z][A-Za-z\-]{3,}", ans) if w.lower() not in STOP and w.lower() not in qs]
    return max(words, key=len) if words else ans.split()[0] if ans.split() else ""


def _sections(text):
    parts = re.split(r"^(#{1,4} .*)$", text, flags=re.M)
    out, head = [], None
    for x in parts:
        if re.match(r"^#{1,4} ", x):
            head = x.lstrip("#").strip()
        elif head and x.strip():
            out.append((head, re.sub(r"\s+", " ", x).strip()))
    return out


def _first_sentences(t, n=2, cap=320):
    s = re.split(r"(?<=[.!?])\s+", t.strip())
    return " ".join(s[:n])[:cap]


def _ollama_qa(model, chunk, industry, n=2):
    body = {"model": model, "stream": False, "format": "json", "think": False, "options": {"temperature": 0.2, "num_ctx": 4096},
            "messages": [{"role": "system", "content": f"You write training questions for a {industry} assistant. Use ONLY the passage. Return JSON {{\"pairs\":[{{\"q\":...,\"a\":...}}]}} with {n} pairs. Answers are short, factual and copy numbers exactly."},
                         {"role": "user", "content": chunk[:2400]}]}
    req = urllib.request.Request(OLLAMA.rstrip("/") + "/api/chat", data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=120) as r:
        txt = json.loads(r.read())["message"]["content"]
    pairs = json.loads(txt).get("pairs", [])
    return [(str(p["q"]).strip(), str(p["a"]).strip()) for p in pairs if isinstance(p, dict) and p.get("q") and p.get("a")][:n]


def start_build(s, opts):
    jid = hashlib.sha1(f"{s}{time.time()}".encode()).hexdigest()[:10]
    JOBS[jid] = dict(pack=slug(s), state="running", log=[], pct=0, result=None, stop=False)
    threading.Thread(target=_build, args=(jid, s, opts or {}), daemon=True).start()
    return jid


def job(jid):
    j = JOBS.get(jid)
    return dict(j, log=j["log"][-80:]) if j else {"state": "unknown"}


def _build(jid, s, opts):
    J = JOBS[jid]
    log = lambda msg, pct=None: (J["log"].append(time.strftime("%H:%M:%S ") + msg), pct is not None and J.__setitem__("pct", pct))
    try:
        J["result"] = build(s, opts, log, lambda: J["stop"])
        J["state"] = "done"
        log("done", 100)
    except Exception as e:
        J["state"] = "error"
        log(f"ERROR {type(e).__name__}: {e}")


def build(s, opts=None, log=print, stopped=lambda: False):
    from harness import rag  # the runtime's engine (server.py puts runtime/ on sys.path)
    opts = opts or {}
    d = pdir(s)
    m = _meta(s)
    ind = IND[m["industry"]]
    terms = dict(ind["terms"], **m.get("extra_terms", {}))
    rules = ind["guardrails"] + m.get("extra_rules", [])
    docs = os.path.join(d, "context", "docs")
    shutil.rmtree(docs, ignore_errors=True)
    os.makedirs(docs)
    qa, masked, records = [], 0, 0
    rnd = random.Random(42)

    # 1. industry glossary + rules become documents too
    gl = "# " + ind["name"] + " glossary\n\n" + "\n\n".join(f"## {k}\n{v}" for k, v in terms.items())
    open(os.path.join(docs, "pack-glossary.md"), "w", encoding="utf-8").write(gl)
    open(os.path.join(docs, "pack-rules.md"), "w", encoding="utf-8").write("# Rules for this assistant\n\n" + "\n".join(f"- {r}" for r in rules))
    for k, v in terms.items():
        qa.append(dict(q=f"What does {k} mean?", a=f"{k}: {v}", source="pack-glossary.md", kind="glossary"))
    log(f"glossary: {len(terms)} terms, {len(rules)} rules", 5)

    # 2. each data file becomes documents
    files = sorted(os.listdir(os.path.join(d, "data")))
    for i, fn in enumerate(files):
        p = os.path.join(d, "data", fn)
        ext = os.path.splitext(fn)[1].lower()
        base = slug(os.path.splitext(fn)[0])
        if ext in (".md", ".txt"):
            t = _read(p)
            if m.get("mask_pii", True):
                t2 = mask(t)
                masked += t2 != t
                t = t2
            open(os.path.join(docs, f"{base}.md"), "w", encoding="utf-8").write(t if ext == ".md" else f"# {fn}\n\n{t}")
            for head, body in _sections(t)[:60]:
                if len(body) > 40:
                    qa.append(dict(q=f"What does {fn} say about {head.lower()}?", a=_first_sentences(body), source=f"{base}.md", kind="section"))
            log(f"{fn}: text document", 10 + 40 * (i + 1) // max(1, len(files)))
        elif ext in (".csv", ".json", ".jsonl"):
            rows = [_flat(r) for r in _rows(p)]
            cols = list(dict.fromkeys(k for r in rows[:300] for k in r))
            pii = pii_columns(cols, rows, ind["pii"]) if m.get("mask_pii", True) else {}
            keep = [c for c in cols if c not in pii]
            types = {c: _ctype([r.get(c, "") for r in rows[:300]]) for c in keep}
            key = next((c for c in keep if types[c] in ("text", "category") and len({r.get(c) for r in rows}) > len(rows) * 0.8), keep[0] if keep else None)
            lines = [f"# {fn}", "", f"{len(rows)} records. Columns: " + ", ".join(f"{c} ({types[c]})" for c in keep) + ".",
                     ("Masked as personal data (not included): " + ", ".join(f"{c} - {w}" for c, w in pii.items()) + ".") if pii else "", ""]
            for n, r in enumerate(rows):
                vals = "; ".join(f"{c}: {mask(r.get(c, '')) if m.get('mask_pii', True) else r.get(c, '')}" for c in keep if r.get(c, "") != "")
                lines.append(f"## Record {r.get(key, n + 1) if key else n + 1}\n{vals}\n")
            open(os.path.join(docs, f"{base}.md"), "w", encoding="utf-8").write("\n".join(lines))
            masked += len(pii)
            records += len(rows)
            nums = [c for c in keep if types[c] in ("number", "date", "category") and c != key]
            for r in rnd.sample(rows, min(len(rows), 30)):
                if not key or not nums:
                    break
                c = rnd.choice(nums)
                if r.get(c, "") != "" and r.get(key):
                    qa.append(dict(q=f"What is the {c.replace('_', ' ')} of {r[key]}?", a=f"The {c.replace('_', ' ')} of {r[key]} is {r[c]}.",
                                   source=f"{base}.md", kind="record"))
            for c in [c for c in keep if types[c] == "number"][:4]:
                vs = [float(re.sub(r"[ ,]", "", r[c])) for r in rows if r.get(c, "") != ""]
                if vs:
                    qa.append(dict(q=f"What is the total and average {c.replace('_', ' ')} in {fn}?",
                                   a=f"Across {len(vs)} records the total {c.replace('_', ' ')} is {round(sum(vs), 2)} and the average is {round(sum(vs) / len(vs), 2)}.",
                                   source=f"{base}.md", kind="aggregate"))
            log(f"{fn}: {len(rows)} records, {len(keep)} columns kept, {len(pii)} masked", 10 + 40 * (i + 1) // max(1, len(files)))
        if stopped():
            raise RuntimeError("stopped")

    # 3. index with the same RAG engine the agents use
    cfg = cfg_of(m)
    meta = rag.build(d, cfg, force=bool(opts.get("reindex")))
    chunks = (rag.load_index(d) or {}).get("chunks", [])
    log(f"index: {len(chunks)} passages, embedder {meta['embedder']}", 60)

    # 4. optional: local model writes extra Q&A from the passages
    llm = (opts.get("llm_model") or m.get("llm_model") or "").strip()
    if llm and chunks:
        pick = [c for c in chunks if not c["source"].startswith("pack-")]
        pick = rnd.sample(pick, min(len(pick), int(opts.get("llm_chunks", 8))))
        for n, c in enumerate(pick):
            if stopped():
                raise RuntimeError("stopped")
            try:
                for q, a in _ollama_qa(llm, c["text"], ind["name"]):
                    qa.append(dict(q=q, a=a, source=c["source"], kind="llm"))
                log(f"{llm}: Q&A from {c['source']} ({n + 1}/{len(pick)})", 60 + 25 * (n + 1) // len(pick))
            except Exception as e:
                log(f"{llm} skipped a passage: {type(e).__name__}: {e}")
    # de-duplicate questions
    seen, uq = set(), []
    for x in qa:
        k = x["q"].lower()
        if k not in seen:
            seen.add(k)
            uq.append(x)
    qa = uq
    with open(os.path.join(d, "qa.jsonl"), "w", encoding="utf-8") as f:
        for x in qa:
            f.write(json.dumps(x, ensure_ascii=False) + "\n")

    # 5. training data: chat format + Ollama Modelfile + LoRA kit
    system = (m.get("persona") or "").strip() + "\nRules:\n" + "\n".join(f"- {r}" for r in rules) + \
        "\nUse the company's documents; if the answer is not in them, say you don't know."
    ds = os.path.join(d, "dataset")
    os.makedirs(os.path.join(ds, "lora"), exist_ok=True)
    order = qa[:]
    rnd.shuffle(order)
    nval = max(1, len(order) // 10) if len(order) >= 10 else 0
    val, train = order[:nval], order[nval:]
    for name, part in (("train.jsonl", train), ("val.jsonl", val)):
        with open(os.path.join(ds, name), "w", encoding="utf-8") as f:
            for x in part:
                f.write(json.dumps({"messages": [{"role": "system", "content": system}, {"role": "user", "content": x["q"]},
                                                 {"role": "assistant", "content": x["a"]}]}, ensure_ascii=False) + "\n")
    shots = [x for x in qa if x["kind"] != "record"][:8]
    mf = [f"FROM {m.get('base_model') or 'qwen2.5:7b'}", "PARAMETER temperature 0.2", 'SYSTEM """' + system.replace('"""', "'''") + '"""']
    for x in shots:
        mf += ['MESSAGE user """' + x["q"].replace('"""', "'") + '"""', 'MESSAGE assistant """' + x["a"].replace('"""', "'") + '"""']
    open(os.path.join(ds, "Modelfile"), "w", encoding="utf-8").write("\n".join(mf) + "\n")
    open(os.path.join(ds, "lora", "train_lora.py"), "w", encoding="utf-8").write(LORA_SCRIPT)
    open(os.path.join(ds, "lora", "README.md"), "w", encoding="utf-8").write(LORA_README.format(n=len(train), v=len(val), name=m["name"]))
    open(os.path.join(ds, "lora", "requirements.txt"), "w", encoding="utf-8").write("unsloth\ntrl\ndatasets\npeft\ntransformers\n")
    log(f"dataset: {len(train)} train / {len(val)} validation examples, Modelfile with {len(shots)} examples", 90)

    # 6. behaviour tests for agent projects
    evs = []
    for x in [x for x in qa if x["kind"] in ("section", "llm", "glossary")][:8]:
        kw = _keyword(x["a"], x["q"])
        if kw:
            evs.append({"name": f"pack {m['industry']}: {x['q'][:60]}", "task": x["q"], "expect": {"calls": ["search_docs"], "contains": [kw]},
                        "demo": [{"tool": "search_docs", "input": {"query": x["q"]}}, {"say": x["a"]}]})
    json.dump(evs, open(os.path.join(d, "evals.json"), "w", encoding="utf-8"), indent=1)

    kinds = {}
    for x in qa:
        kinds[x["kind"]] = kinds.get(x["kind"], 0) + 1
    m = _meta(s)
    m["built"] = dict(at=time.time(), passages=len(chunks), qa=len(qa), kinds=kinds, train=len(train), val=len(val),
                      evals=len(evs), records=records, masked=masked, docs=len(os.listdir(docs)), embedder=meta["embedder"],
                      shots=len(shots), llm=llm or "")
    _save_meta(s, m)
    return m["built"]


def search(s, q, k=4):
    from harness import rag
    m = _meta(s)
    d = pdir(s)
    if not rag.load_index(d):
        return {"hits": [], "note": "build the pack first"}
    r = rag.search(d, cfg_of(m), q, top_k=k)
    hits = r.get("hits", r) if isinstance(r, dict) else r
    return {"hits": [dict(source=h.get("source"), heading=h.get("heading"), score=round(h.get("score", 0), 3), text=h.get("text", "")[:600])
                     for h in hits][:k]}


def ollama_create(s, name=""):
    d = pdir(s)
    mf = os.path.join(d, "dataset", "Modelfile")
    if not os.path.exists(mf):
        raise ValueError("build the pack first")
    exe = shutil.which("ollama") or r"E:\Ollama\ollama.exe"
    tag = "forge-" + slug(name or s)
    r = subprocess.run([exe, "create", tag, "-f", mf], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=600,
                       creationflags=0x08000000 if os.name == "nt" else 0)
    return {"ok": r.returncode == 0, "model": tag, "out": (r.stdout + r.stderr)[-1500:]}


def apply_to(cfg, project_dir, s):
    """Copy the pack's documents + tests into a project config/folder. Returns (cfg, summary). Caller saves cfg."""
    d = pdir(s)
    m = _meta(s)
    if not m.get("built"):
        raise ValueError("build the pack first")
    src = os.path.join(d, "context", "docs")
    dst = os.path.join(project_dir, "context", "docs")
    os.makedirs(dst, exist_ok=True)
    pre = f"pack-{slug(s)}-"
    for f in os.listdir(dst):
        if f.startswith(pre):
            os.remove(os.path.join(dst, f))
    copied = []
    for f in sorted(os.listdir(src)):
        n = pre + f.replace("pack-", "")
        shutil.copyfile(os.path.join(src, f), os.path.join(dst, n))
        copied.append(n)
    cp = os.path.join(project_dir, "context", "classification.json")
    try:
        cls = json.load(open(cp, encoding="utf-8"))
    except (OSError, ValueError):
        cls = {}
    for n in copied:
        cls[n] = m.get("max_class", "internal")
    json.dump(cls, open(cp, "w", encoding="utf-8"), indent=1)
    added_tool = False
    if not any(t.get("name") == "search_docs" for t in cfg.get("tools", [])):
        from forge.templates import bt
        cfg["tools"].append(bt("search_docs"))
        added_tool = True
    evs = json.load(open(os.path.join(d, "evals.json"), encoding="utf-8"))
    tag = f"pack {m['industry']}:"
    cfg["evals"] = [e for e in cfg.get("evals", []) if not str(e.get("name", "")).startswith(tag)] + evs
    mark = f"[knowledge pack: {m['name']}]"
    p = cfg.get("system_prompt", "")
    if mark not in p:
        cfg["system_prompt"] = (p.rstrip() + f"\n\n{mark} You also have {IND[m['industry']]['name']} documents (glossary, rules and data); "
                                "search them with search_docs before answering industry questions and follow the rules document.").strip()
    return cfg, dict(docs=copied, evals=len(evs), added_search_docs=added_tool, classification=m.get("max_class"))


LORA_README = """# LoRA fine-tune kit: {name}

This folder lets you run a real fine-tune later. The Forge does NOT run it for you.

* `../train.jsonl` ({n} examples) and `../val.jsonl` ({v} examples) are chat-format training data.
* `train_lora.py` runs a 4-bit QLoRA fine-tune with Unsloth.

## Will it run on this PC?
An 8 GB GPU (RTX 3060 Ti) can fine-tune a 1.5B-3B model in 4-bit, slowly. It keeps the GPU at full load for a long time:
close other programs, watch temperatures, and don't run it while you need the PC. A free cloud notebook
(Colab / Kaggle T4) is usually easier.

## Steps
1. `python -m venv E:\\\\lora-venv` then activate it.
2. Install PyTorch with CUDA from pytorch.org, then `pip install -r requirements.txt`.
3. `python train_lora.py --model unsloth/Qwen2.5-1.5B-Instruct --epochs 2`
4. The adapter is saved to `out/`. To use it in Ollama, export to GGUF (Unsloth: `model.save_pretrained_gguf`) and write a
   Modelfile with `FROM ./model.gguf`.

## Before you train
* Under ~200 examples, the Modelfile (system prompt + examples) or RAG usually beats a fine-tune.
* Fine-tuning teaches style and format well; it is a poor way to teach facts that change. Keep facts in the documents (RAG).
* Check the data: no personal data, no secrets. PII columns were masked when this pack was built.
"""

LORA_SCRIPT = '''"""4-bit QLoRA fine-tune of a small instruct model on ../train.jsonl (chat format). Not run by the Forge."""
import argparse
from unsloth import FastLanguageModel
from datasets import load_dataset
from trl import SFTTrainer, SFTConfig

ap = argparse.ArgumentParser()
ap.add_argument("--model", default="unsloth/Qwen2.5-1.5B-Instruct")
ap.add_argument("--epochs", type=int, default=2)
ap.add_argument("--max_len", type=int, default=2048)
a = ap.parse_args()

model, tok = FastLanguageModel.from_pretrained(a.model, max_seq_length=a.max_len, load_in_4bit=True)
model = FastLanguageModel.get_peft_model(model, r=16, lora_alpha=16, lora_dropout=0,
                                         target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"])
ds = load_dataset("json", data_files={"train": "../train.jsonl", "validation": "../val.jsonl"})
fmt = lambda ex: {"text": tok.apply_chat_template(ex["messages"], tokenize=False)}
ds = ds.map(fmt)
trainer = SFTTrainer(model=model, tokenizer=tok, train_dataset=ds["train"], eval_dataset=ds["validation"],
                     args=SFTConfig(output_dir="out", num_train_epochs=a.epochs, per_device_train_batch_size=2,
                                    gradient_accumulation_steps=4, learning_rate=2e-4, logging_steps=5,
                                    dataset_text_field="text", max_seq_length=a.max_len))
trainer.train()
model.save_pretrained("out/adapter")
tok.save_pretrained("out/adapter")
print("saved out/adapter")
'''
