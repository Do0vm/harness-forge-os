/* HARNESS//FORGE OS - v6: NEON CRM. CRM command centre (home), TRAIN (industry knowledge packs + training datasets),
   and the 3D surface behaviour (tilt + reveal highlight). Uses window.FORGE from app.js like app2-app5. */
(function () {
  'use strict';
  const F = window.FORGE; if (!F || !F.APPS) return;
  const {S, api, esc, toast, tipdot, APPS, TITLES, go, modal, sleep} = F;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const G = window.GLOSSARY;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  Object.assign(G, {
    crm_hq: {t: 'CRM command centre', p: 'The home screen, organised around the customer journey: which agent helps at which stage, what you have built, and the industry knowledge your agents use.', w: 'Agents earn their keep in CRM work: qualifying, following up, briefing, logging and spotting customers about to leave.'},
    crm_pipeline: {t: 'Customer journey', p: 'The stages a customer moves through: lead, engage, meet, close, serve, retain. Each stage lists the agent templates built for it.', w: 'Click an agent to see what it does, its tools and its safety settings before you build it.'},
    train: {t: 'TRAIN', p: 'Teach your agents an industry: its words, its rules and your own data. The Forge turns that into searchable knowledge, question-and-answer examples, tests, and training files.', w: 'Most "training" for business agents is really giving them the right knowledge to look up. Real fine-tuning is the last step, not the first.'},
    knowledge_pack: {t: 'Knowledge pack', p: 'One industry + your files, built into documents an agent can search, example Q&A pairs, behaviour tests and a training dataset.', w: 'Build it once, attach it to any agent project. Rebuild when the data changes.'},
    industry: {t: 'Industry', p: 'A starter set: the industry\'s glossary, safety rules, example questions and which columns usually hold personal data.', w: 'You get sensible rules and a glossary on day one, then add your own terms on top.'},
    pii_mask: {t: 'Personal data masking', p: 'Columns that look personal (names, emails, ID numbers, phone numbers, cards) are left out of the documents, and emails, IDs and phone numbers inside text are replaced with [email], [id], [phone].', w: 'Training data and search indexes are hard to clean later. Keep personal data out from the start (POPIA / GDPR).'},
    data_class: {t: 'Data classification', p: 'How sensitive the pack is: public, internal, confidential or restricted. Attached documents get this label in the project.', w: 'The project then decides which models and roles may see these documents, for example never sending restricted ones to a cloud model.'},
    qa_pairs: {t: 'Q&A pairs', p: 'Example questions with the right answer, made from your glossary, your document sections and your data rows. Optionally a local model writes extra ones from the passages.', w: 'They become behaviour tests for your agents and examples in the training dataset.'},
    train_dataset: {t: 'Training dataset (JSONL)', p: 'One example per line in chat format: system prompt, the question, the ideal answer. It is the standard format for fine-tuning.', w: 'Portable: the same file works for a local LoRA fine-tune or a cloud fine-tuning service.'},
    val_split: {t: 'Validation split', p: '10% of the examples are kept aside and never trained on, so you can check the model learned and didn\'t just memorise.', w: 'Without held-out data you can\'t tell if a fine-tune helped.'},
    modelfile: {t: 'Ollama Modelfile', p: 'A recipe for a custom local model: a base model + your industry system prompt + a few example questions and answers. Ollama builds it in seconds.', w: 'The cheapest kind of "training": no GPU training run, nothing to undo, and you can delete the model any time.'},
    lora: {t: 'LoRA fine-tune', p: 'Real training: a small add-on layer is trained on your examples so the model\'s weights change. The kit has the script and a README; the Forge never runs it for you.', w: 'Good for style and format, poor for facts that change. Needs a GPU for a long time: keep facts in the documents.'},
    rag_vs_ft: {t: 'Knowledge vs fine-tuning', p: 'Knowledge (RAG): the agent looks facts up when asked. Fine-tuning: the model is changed to behave differently.', w: 'Facts change weekly; fine-tunes are frozen. Use RAG for facts, fine-tuning only for tone, format or a narrow skill.'},
    llm_qa: {t: 'Local model writes Q&A', p: 'Optional: a local Ollama model reads a few passages and writes 2 questions with answers for each. Slower (seconds per passage).', w: 'More varied questions than the rules make. Check them: a small model can be wrong.'},
    web_import: {t: 'Web import', p: 'Paste links to pages on your allowed sites. The Forge fetches each page, strips menus and scripts, and holds it for your review. Nothing goes into the pack until you approve it.', w: 'Your help centre and public docs are often the best knowledge an agent can have, and they stay up to date when you re-import.'},
    web_allow: {t: 'Allowed sites', p: 'The only sites the importer may fetch from (subdomains included). Redirects to other sites, and any address inside your network, are blocked.', w: 'Stops a link or a redirect from pulling in content you have no right to use, or reaching your router or other devices.'},
    web_review: {t: 'Review before it counts', p: 'Read each fetched page, cut what you don\'t want, then approve or reject. Flags warn about text that tries to give an AI instructions, and about personal data.', w: 'Web pages are untrusted. A page can hide "ignore your rules" text; review plus the search engine\'s quarantine keeps it away from your agents.'},
    js_render: {t: 'Render JavaScript', p: 'Some pages build their text with JavaScript. Rendering opens them in a hidden Chrome (via Playwright) first. Requests to other sites are blocked while it renders.', w: 'Slower: use it only when a plain fetch comes back nearly empty.'},
    apply_pack: {t: 'Attach to an agent', p: 'Copies the pack\'s documents into a project, labels them, adds the pack\'s tests and one line to the instructions, then rebuilds that project\'s search index.', w: 'The agent can now answer industry questions from your data, and the tests prove it.'},
  });
  TITLES.home = 'CRM COMMAND CENTRE';
  TITLES.train = 'TRAIN · INDUSTRY KNOWLEDGE';

  // ---------------------------------------------------------------- 3D surfaces: reveal highlight + tilt
  let raf = 0, last = null;
  document.addEventListener('mousemove', e => {
    last = e; if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0; const ev = last; const el = ev.target.closest && ev.target.closest('.card,.tcard,.lane,.steps div,.stage,.toolrow,.xg,.lc');
      if (!el) return;
      const r = el.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
      el.style.setProperty('--mx', x + 'px'); el.style.setProperty('--my', y + 'px');
      if (!reduce && (el.classList.contains('tilt') || el.classList.contains('tcard'))) {
        el.style.setProperty('--ry', ((x / r.width - 0.5) * 7).toFixed(2) + 'deg');
        el.style.setProperty('--rx', (-(y / r.height - 0.5) * 7).toFixed(2) + 'deg');
      }
    });
  }, {passive: true});
  document.addEventListener('mouseout', e => {
    const el = e.target.closest && e.target.closest('.tilt,.tcard');
    if (el && !el.contains(e.relatedTarget)) { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); }
  });

  // ---------------------------------------------------------------- CRM command centre (home)
  const PIPE = [
    ['01', 'LEAD', 'Is this lead worth a call?', ['lead_qualifier']],
    ['02', 'ENGAGE', 'Who needs a follow-up today?', ['followup_composer', 'inbox_triage']],
    ['03', 'MEET', 'What do I need to know, and what did we agree?', ['account_360', 'meeting_to_crm']],
    ['04', 'CLOSE', 'What will close, and is the paperwork right?', ['data_analyst', 'invoice_extract']],
    ['05', 'SERVE', 'Can we answer the customer from policy?', ['support_desk', 'knowledge_bot']],
    ['06', 'RETAIN', 'Who is about to leave, and why?', ['churn_watch']],
  ];
  const origHome = APPS.home;
  APPS.home = async el => {
    let packs = [];
    try { packs = (await api('/api/train/packs')).packs; } catch (e) {}
    const T = id => S.T.find(t => t.id === id);
    const crm = S.T.filter(t => t.category === 'CRM');
    const qa = packs.reduce((a, p) => a + ((p.built || {}).qa || 0), 0);
    const st = S.status || {};
    el.innerHTML = `
    <div class="crmhero">
      <div>
        <div class="k" style="color:var(--c);letter-spacing:.3em;font-size:11px">// HARNESS//FORGE OS · NEON CRM</div>
        <h1 data-tip="crm_hq">CRM COMMAND CENTRE${tipdot}</h1>
        <p class="lead">Build safe AI agents for customer work: qualify leads, follow up, brief you before calls, log meetings, answer customers and catch the ones about to leave.
        Every agent is a <span data-tip="harness">harness</span> you control: <span data-tip="permission">approvals</span> before anything is sent or changed, <span data-tip="eval">tests</span>, and a <span data-tip="trace">trace</span> of every step.</p>
        <div class="kpis">
          <div class="card kpi tilt" data-tipt="Agent projects you have forged. Each one is a plain Python folder you own."><div class="v">${S.projects.length}</div><div class="l">agent projects</div></div>
          <div class="card kpi tilt" data-tipt="Templates built for CRM work. Click a stage below to see them."><div class="v c">${crm.length}</div><div class="l">CRM agents</div></div>
          <div class="card kpi tilt" data-tip="knowledge_pack"><div class="v">${packs.length}</div><div class="l">knowledge packs · ${qa} Q&amp;A</div></div>
          <div class="card kpi tilt" data-tip="ollama"><div class="v ${st.ollama ? 'c' : 'r'}">${st.ollama ? (st.ollama_models || []).length : 'OFF'}</div><div class="l">${st.ollama ? 'local models online' : 'local AI off (on demand)'}</div></div>
        </div>
        <div class="row" style="margin-top:12px">
          <button class="btn pri" data-act="tcat" data-arg="CRM">◆ NEW CRM AGENT</button>
          <button class="btn cy" data-act="go" data-arg="train">⧉ TRAIN ON YOUR DATA</button>
          <button class="btn" data-act="go" data-arg="copilot">◈ ASK COPILOT</button>
        </div>
      </div>
      <div class="hero3d" id="crm3d" data-tip="arch3d"></div>
    </div>
    <div class="sec-title"><h3 data-tip="crm_pipeline">CUSTOMER JOURNEY × AGENTS${tipdot}</h3></div>
    <div class="pipe">${PIPE.map(([n, name, q, ids]) => `<div class="stage">
        <div class="sn">${n}</div><div class="st">${name}</div>
        ${ids.map(T).filter(Boolean).map(t => `<span class="ag" data-act="tmpl" data-arg="${t.id}" data-tipt="${esc(t.name + ': ' + t.plain)}"><i>${t.glyph}</i>${esc(t.name)}</span>`).join('')}
        <div class="q">${esc(q)}</div></div>`).join('')}</div>
    <div class="sec-title"><h3 data-tip="knowledge_pack">INDUSTRY KNOWLEDGE${tipdot}</h3></div>
    ${packs.length ? `<div class="packrow">${packs.map(p => { const i = (S.inds || []).find(x => x.id === p.industry) || {};
      return `<div class="card tilt" data-act="openpack" data-arg="${esc(p.slug)}" style="cursor:pointer"><div class="row" style="justify-content:space-between"><span style="font-size:22px;color:var(--y)">${esc(i.glyph || '⧉')}</span><span class="badge ${p.built ? 'b-allow' : 'b-ask'}">${p.built ? 'built' : 'not built'}</span></div>
        <b style="font-family:var(--disp)">${esc(p.name)}</b><div class="muted" style="font-size:11.5px">${esc(i.name || p.industry)} · ${p.files.length} files · ${(p.built || {}).qa || 0} Q&amp;A</div></div>`; }).join('')}</div>`
      : `<div class="empty">No knowledge packs yet. <a class="lnk" data-act="go" data-arg="train">Open TRAIN</a> to teach your agents an industry with your own data.</div>`}
    <div id="corehome"></div>`;
    const before = S.scenes.length;
    origHome($('#corehome'));
    // the core home draws its own hero + 3D map: retire that copy and draw the map once, in the CRM hero
    S.scenes.splice(before).forEach(x => x.kill());
    const ch = $('#corehome .hero'); if (ch) ch.remove();
    const cfg = S.cur ? S.cur.cfg : (S.T[0] && S.T[0].config);
    if (cfg) F.scene($('#crm3d'), {docs: S.cur ? Object.keys(S.cur.docs).length : 2, dist: 12}).build(cfg);
  };
  F.ACT.openpack = a => { S.tr = S.tr || {}; S.tr.sel = a; go('train'); };

  // ---------------------------------------------------------------- TRAIN
  const TR = S.tr = S.tr || {};
  TR.tab = TR.tab || 'industry';
  const FLOW = [['industry', '01 INDUSTRY', 'glossary · rules'], ['data', '02 DATA', 'your files'], ['build', '03 BUILD', 'index · Q&A · dataset'],
    ['test', '04 TEST', 'search · results'], ['use', '05 USE', 'attach · model · fine-tune']];
  const kb = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n > 1024 ? (n / 1024).toFixed(0) + ' KB' : n + ' B';

  APPS.train = async el => {
    el.innerHTML = '<div class="muted">loading…</div>';
    try {
      const [ij, pj] = await Promise.all([api('/api/train/industries'), api('/api/train/packs')]);
      S.inds = ij.industries; TR.packs = pj.packs;
    } catch (e) { el.innerHTML = `<div class="note bad">The server has no TRAIN endpoints yet: restart the Forge (close its window, run START.bat). ${esc(e.message)}</div>`; return; }
    if (TR.sel && !TR.packs.some(p => p.slug === TR.sel)) TR.sel = null;
    if (TR.sel) TR.cur = await api('/api/train/pack?name=' + encodeURIComponent(TR.sel)).catch(() => null);
    else TR.cur = null;
    draw(el);
  };

  function draw(el) {
    el = el || $('#app');
    const p = TR.cur;
    const done = p ? {industry: true, data: p.files.length > 0, build: !!p.built, test: !!p.built, use: false} : {};
    el.innerHTML = `
      <div class="row" style="justify-content:space-between;align-items:flex-end">
        <div><h1 data-tip="train">TRAIN · INDUSTRY KNOWLEDGE${tipdot}</h1>
        <p class="muted" style="margin:0">Teach your agents an industry with your own files: glossary, rules and data become searchable knowledge, Q&amp;A examples, tests and training data.</p></div>
      </div>
      <div class="honest" data-tip="rag_vs_ft"><b style="color:var(--c)">WHAT "TRAINING" MEANS HERE.</b> Building a pack does not change any model's weights. It gives agents knowledge to look up (RAG), examples and tests,
        and an optional Ollama model with your system prompt and examples. A real fine-tune is a separate, heavy step: the pack exports the data and a script, and you run it only if you decide to.</div>
      ${p ? `<div class="trflow">${FLOW.map(([k, a, b]) => `<div class="${TR.tab === k ? 'on' : ''} ${done[k] ? 'done' : ''}" data-act="trtab" data-arg="${k}"><b>${a}</b>${b}</div>`).join('')}</div>` : ''}
      <div class="trwrap">
        <div class="plist">
          <button class="btn pri" data-act="trnew">＋ NEW PACK</button>
          ${TR.packs.map(x => { const i = S.inds.find(z => z.id === x.industry) || {};
            return `<div class="card pitem ${p && p.slug === x.slug ? 'on' : ''}" data-act="trsel" data-arg="${esc(x.slug)}"><b>${esc(i.glyph || '')} ${esc(x.name)}</b>
              <span class="muted" style="font-size:11px">${esc(i.name || '')} · ${x.files.length} files · ${x.built ? (x.built.qa + ' Q&A') : 'not built'}</span></div>`; }).join('')}
          ${TR.packs.length ? '' : '<div class="muted" style="font-size:12px">No packs yet.</div>'}
        </div>
        <div id="trmain"></div>
      </div>`;
    const m = $('#trmain');
    if (!p) return newPack(m);
    ({industry: tabIndustry, data: tabData, build: tabBuild, test: tabTest, use: tabUse}[TR.tab] || tabIndustry)(m, p);
  }

  function newPack(m) {
    m.innerHTML = `<h2 data-tip="industry">PICK AN INDUSTRY${tipdot}</h2>
      <p class="muted">Each one starts with a glossary, safety rules, example questions and the column names that usually hold personal data. You can add your own on top.</p>
      <label class="f" style="max-width:420px"><span data-tipt="A short name for this pack, e.g. 'kestrel-crm'. Letters, numbers and dashes.">Pack name (optional)</span><input type="text" id="trname" placeholder="e.g. kestrel-crm"></label>
      <div class="indgrid">${S.inds.map(i => `<div class="card ind tilt" data-act="trcreate" data-arg="${i.id}" data-tipt="${esc(i.blurb + ' Example: ' + i.questions[0])}">
        <span class="badge ${i.max_class === 'restricted' ? 'b-deny' : i.max_class === 'confidential' ? 'b-ask' : 'b-allow'} cls" data-tip="data_class">${i.max_class}</span>
        <div class="gl">${esc(i.glyph)}</div><b>${esc(i.name)}</b><p>${esc(i.blurb)}</p></div>`).join('')}</div>`;
  }

  function tabIndustry(m, p) {
    const i = p.industry_info || {};
    const terms = Object.assign({}, i.terms || {}), extra = p.extra_terms || {};
    m.innerHTML = `<div class="grid g2">
      <div class="card"><h3 data-tip="industry">${esc(i.glyph || '')} ${esc(i.name || '')}${tipdot}</h3><p class="muted">${esc(i.blurb || '')}</p>
        <label class="f"><span data-tipt="Pack name shown in the list.">Name</span><input type="text" id="tr-name" value="${esc(p.name)}"></label>
        <label class="f"><span data-tipt="The first line of the system prompt in the dataset and the Ollama model. Say who the assistant works for and how it should sound.">Persona</span><textarea id="tr-persona">${esc(p.persona || '')}</textarea></label>
        <div class="row">
          <label class="f" style="flex:1"><span data-tip="data_class">Data classification</span><select id="tr-class">${['public', 'internal', 'confidential', 'restricted'].map(c => `<option ${p.max_class === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
          <label class="f" style="flex:1"><span data-tip="pii_mask">Personal data</span><label class="tog"><input type="checkbox" id="tr-mask" ${p.mask_pii ? 'checked' : ''}> mask it</label></label>
        </div>
        <h3 style="margin-top:8px">BUILT-IN RULES</h3>${(i.guardrails || []).map(r => `<div class="check ok"><span class="ic">✓</span>${esc(r)}</div>`).join('')}
        <label class="f" style="margin-top:10px"><span data-tipt="Your own rules, one per line. They go into the rules document, the dataset system prompt and the Ollama model.">Your rules (one per line)</span><textarea id="tr-rules" placeholder="e.g. Discounts above 10% need the sales manager.">${esc((p.extra_rules || []).join('\n'))}</textarea></label>
        <div class="row"><button class="btn pri" data-act="trsave">SAVE</button><button class="btn" data-act="trtab" data-arg="data">NEXT: ADD DATA ▸</button><span style="flex:1"></span><button class="btn warn sm" data-act="trdel">DELETE PACK</button></div>
      </div>
      <div class="card"><h3 data-tip="industry">GLOSSARY${tipdot}</h3>
        <table class="t"><tbody>${Object.entries(terms).map(([k, v]) => `<tr><td class="y" style="white-space:nowrap">${esc(k)}</td><td class="muted">${esc(v)}</td></tr>`).join('')}
        ${Object.entries(extra).map(([k, v]) => `<tr><td style="white-space:nowrap;color:var(--c)">${esc(k)}</td><td>${esc(v)} <a class="lnk" data-act="trdelterm" data-arg="${esc(k)}">remove</a></td></tr>`).join('')}</tbody></table>
        <div class="row" style="margin-top:10px"><input type="text" id="tr-tk" placeholder="your term" style="flex:1"><input type="text" id="tr-tv" placeholder="what it means, in plain words" style="flex:2"><button class="btn sm" data-act="traddterm">ADD</button></div>
        <h3 style="margin-top:14px">EXAMPLE QUESTIONS</h3>${(i.questions || []).map(q => `<div class="muted" style="font-size:12px">› ${esc(q)}</div>`).join('')}
      </div></div>`;
  }

  function tabData(m, p) {
    m.innerHTML = `<div class="drop" id="trdrop" data-tipt="Drop .txt .md .csv .json or .jsonl files (8 MB each). Policies, FAQs, product lists, CRM exports, ticket exports. Files stay on this PC.">
        <b>DROP FILES HERE</b> or click to choose · .txt .md .csv .json .jsonl · up to 8 MB each<input type="file" id="trfile" multiple accept=".txt,.md,.csv,.json,.jsonl" style="display:none"></div>
      <div class="note warn" data-tip="pii_mask">Columns that look personal are shown <span class="pcol pii">struck through</span>: they are left out when the pack is built (masking is ${p.mask_pii ? '<b class="c">on</b>' : '<b class="r">off</b>'}). Don't upload passwords, keys or card numbers.</div>
      ${p.files.length ? `<table class="t"><thead><tr><th>File</th><th>Size</th><th>Contents</th><th>Columns</th><th></th></tr></thead><tbody>
        ${p.files.map(f => `<tr><td class="y">${esc(f.name)}</td><td class="muted">${kb(f.bytes)}</td>
          <td>${f.error ? `<span class="r">${esc(f.error)}</span>` : f.rows != null ? `${f.rows} records` : `${f.words} words · ${f.headings} headings`}${f.pii ? ` · <span class="r" data-tip="pii_mask">${f.pii} personal</span>` : ''}</td>
          <td>${(f.columns || []).map(c => `<span class="pcol ${c.pii ? 'pii' : ''}" data-tipt="${esc(c.name + ': ' + c.type + (c.pii ? ' · PERSONAL: ' + c.pii + ' → left out' : ''))}">${esc(c.name)}</span>`).join('')}</td>
          <td><button class="btn sm warn" data-act="trdelfile" data-arg="${esc(f.name)}">✕</button></td></tr>`).join('')}</tbody></table>`
        : '<div class="empty">No files yet. The pack can still be built from the industry glossary and rules alone.</div>'}
      <div class="sec-title"><h3 data-tip="web_import">WEB IMPORT${tipdot}</h3></div>
      <div id="trweb"><div class="muted">loading…</div></div>
      <div class="row" style="margin-top:12px"><button class="btn pri" data-act="trtab" data-arg="build">NEXT: BUILD ▸</button></div>`;
    webPanel(p);
    const d = $('#trdrop'), fi = $('#trfile');
    d.onclick = () => fi.click();
    fi.onchange = () => upload([...fi.files]);
    d.ondragover = e => { e.preventDefault(); d.classList.add('over'); };
    d.ondragleave = () => d.classList.remove('over');
    d.ondrop = e => { e.preventDefault(); d.classList.remove('over'); upload([...e.dataTransfer.files]); };
  }

  const clean = m => String(m).replace(/^\w+Error: /, '');
  async function webPanel(p) {
    const box = $('#trweb'); if (!box) return;
    let st = {staged: [], render_available: false};
    try { st = await api('/api/train/web/staged?name=' + encodeURIComponent(p.slug)); } catch (e) {}
    const allow = p.web_allow || [];
    box.innerHTML = `<div class="grid g2">
      <div class="card"><h3 data-tip="web_allow">ALLOWED SITES${tipdot}</h3>
        <p class="muted" style="font-size:12px;margin-top:0">Only these sites (and their subdomains) can be fetched. Add only sites whose content you have the right to use: your own site, help centre, docs, or public pages whose terms allow it.</p>
        <div>${allow.map(h => `<span class="chip on">${esc(h)} <b data-act="trwebdel" data-arg="${esc(h)}" data-tipt="Remove this site">✕</b></span>`).join('') || '<span class="muted" style="font-size:12px">none yet</span>'}</div>
        <div class="row" style="margin-top:8px"><input type="text" id="trwebhost" placeholder="e.g. help.yourcompany.com" style="flex:1"><button class="btn sm" data-act="trwebadd">ADD SITE</button></div></div>
      <div class="card"><h3 data-tip="web_import">FETCH PAGES${tipdot}</h3>
        <textarea id="trurls" placeholder="One link per line, e.g. https://help.yourcompany.com/refunds" style="min-height:76px" ${allow.length ? '' : 'disabled'}></textarea>
        <div class="row" style="margin-top:6px">
          <label class="tog" data-tip="js_render"><input type="checkbox" id="trrender" ${st.render_available ? '' : 'disabled'}> render JavaScript${st.render_available ? '' : ' (needs Playwright)'}</label>
          <span style="flex:1"></span><button class="btn cy" data-act="trfetch" ${allow.length ? '' : 'disabled'}>⇣ FETCH FOR REVIEW</button></div>
        <div id="trfetchlog" class="trlog" style="margin-top:6px;display:none"></div></div></div>
      ${st.staged.length ? `<div class="sec-title"><h3 data-tip="web_review">WAITING FOR YOUR REVIEW (${st.staged.length})${tipdot}</h3></div>
        ${st.staged.map(r => `<div class="card" style="margin-bottom:10px"><div class="row" style="justify-content:space-between"><b class="y">${esc(r.title)}</b>
          <span class="muted" style="font-size:11px">${r.words} words${r.rendered ? ' · rendered' : ''}</span></div>
          <div style="font-size:11.5px"><a class="lnk" href="${esc(r.final_url)}" target="_blank" rel="noopener noreferrer">${esc(r.final_url)}</a></div>
          ${r.flags.map(f => `<div class="note ${/injection/.test(f) ? 'bad' : 'warn'}" style="margin:6px 0;font-size:12px">${esc(f)}</div>`).join('')}
          <textarea id="trw-${r.id}" style="min-height:140px;margin-top:6px;font-size:12px" data-tipt="Edit before approving: cut menus, old content or anything you don't want agents to learn.">${esc(r.preview)}</textarea>
          <div class="muted" style="font-size:11px">Showing the first 1,500 characters. Approve as-is keeps the whole page; edit the text to keep only what you see here.</div>
          <div class="row" style="margin-top:6px"><button class="btn pri sm" data-act="trapprove" data-arg="${r.id}">✓ APPROVE AS-IS</button>
            <button class="btn sm" data-act="trapproveedit" data-arg="${r.id}">✓ APPROVE MY EDIT</button><button class="btn warn sm" data-act="trreject" data-arg="${r.id}">✕ REJECT</button></div></div>`).join('')}` : ''}`;
  }
  async function upload(files) {
    for (const f of files) {
      if (!/\.(txt|md|csv|json|jsonl)$/i.test(f.name)) { toast(f.name + ': only .txt .md .csv .json .jsonl', 1); continue; }
      if (f.size > 8 * 1048576) { toast(f.name + ': over 8 MB', 1); continue; }
      try { const text = await f.text(); await api('/api/train/upload', {name: TR.cur.slug, filename: f.name, text}); toast('Added ' + f.name); }
      catch (e) { toast(f.name + ': ' + e.message, 1); }
    }
    await refresh();
  }

  function tabBuild(m, p) {
    const models = ((S.status || {}).ollama_models || []);
    const chat = models.filter(x => !/embed|bge|minilm/i.test(x)), emb = models.filter(x => /embed/i.test(x));
    const b = p.built;
    m.innerHTML = `<div class="grid g2">
      <div class="card"><h3>OPTIONS</h3>
        <label class="f"><span data-tip="rag">Search index (embedder)</span><select id="tr-emb">
          <option value="hash" ${p.embedder === 'hash' ? 'selected' : ''}>built-in (instant, no AI needed)</option>
          ${emb.map(x => `<option value="ollama|${esc(x)}" ${p.embedder === 'ollama' && p.embed_model === x ? 'selected' : ''}>Ollama · ${esc(x)} (better matches)</option>`).join('')}
        </select></label>
        <label class="f"><span data-tip="llm_qa">Extra Q&amp;A from a local model</span><select id="tr-llm" ${(S.status || {}).ollama ? '' : 'disabled'}>
          <option value="">none (rules only, instant)</option>${chat.map(x => `<option ${p.llm_model === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
        <label class="f"><span data-tipt="How many passages the local model reads (2 questions each). More = slower.">Passages for the local model</span><input type="number" id="tr-n" value="8" min="1" max="40"></label>
        <label class="f"><span data-tip="modelfile">Base model for the Ollama model</span><input type="text" id="tr-base" value="${esc(p.base_model || 'qwen2.5:7b')}" list="tr-models"><datalist id="tr-models">${chat.map(x => `<option>${esc(x)}</option>`).join('')}</datalist></label>
        ${(S.status || {}).ollama ? '' : '<div class="note warn" data-tip="ollama">Ollama is off. That\'s fine: the built-in index and rule-based Q&A work without it. Start Ollama yourself only if you want the local-model options.</div>'}
        <div class="row"><button class="btn pri" id="trgo" data-act="trbuild">▶ BUILD PACK</button><button class="btn warn" data-act="trstop" ${TR.job ? '' : 'disabled'}>STOP</button></div>
      </div>
      <div class="card"><h3>PROGRESS</h3><div class="prog"><i id="trpct" style="width:${TR.job ? TR.pct || 0 : b ? 100 : 0}%"></i></div>
        <div class="trlog" id="trlog" style="margin-top:8px">${TR.log ? TR.log.map(l => `<div class="${/ERROR/.test(l) ? 'e' : ''}">${esc(l)}</div>`).join('') : b ? `last build ${new Date(b.at * 1000).toLocaleString()}: ${b.passages} passages, ${b.qa} Q&A, ${b.train}/${b.val} train/validation, ${b.evals} tests` : 'not built yet'}</div>
        <p class="muted" style="font-size:12px;margin-top:8px">Build = convert files to documents (personal data masked) → index them → make Q&amp;A pairs → write the dataset, the Ollama Modelfile, the LoRA kit and the tests.</p>
      </div></div>`;
  }

  async function refresh() { TR.cur = await api('/api/train/pack?name=' + encodeURIComponent(TR.cur.slug)); const pj = await api('/api/train/packs'); TR.packs = pj.packs; draw(); }

  function tabTest(m, p) {
    const b = p.built;
    if (!b) { m.innerHTML = '<div class="empty">Build the pack first (step 03).</div>'; return; }
    const kinds = Object.keys(b.kinds || {});
    TR.kf = TR.kf || 'all';
    const rows = p.qa.filter(x => TR.kf === 'all' || x.kind === TR.kf);
    m.innerHTML = `<div class="kpis">
        <div class="card kpi tilt" data-tipt="Searchable passages in the pack's index."><div class="v">${b.passages}</div><div class="l">passages</div></div>
        <div class="card kpi tilt" data-tip="qa_pairs"><div class="v c">${b.qa}</div><div class="l">Q&amp;A pairs</div></div>
        <div class="card kpi tilt" data-tip="val_split"><div class="v">${b.train}<span class="muted" style="font-size:16px"> / ${b.val}</span></div><div class="l">train / validation</div></div>
        <div class="card kpi tilt" data-tip="pii_mask"><div class="v r">${b.masked}</div><div class="l">personal fields masked</div></div>
      </div>
      <div class="grid g2" style="margin-top:12px">
        <div class="card"><h3 data-tip="rag">TRY A QUESTION${tipdot}</h3><div class="row"><input type="text" id="trq" placeholder="${esc((p.industry_info.questions || [''])[0])}" style="flex:1"><button class="btn pri" data-act="trsearch">SEARCH</button></div>
          <div id="trhits" style="margin-top:10px"><div class="muted" style="font-size:12px">Shows the passages an agent would get for this question.</div></div></div>
        <div class="card"><h3 data-tip="qa_pairs">Q&amp;A BY SOURCE${tipdot}</h3><div class="chart" id="trkinds"></div></div>
      </div>
      <div class="sec-title"><h3 data-tip="qa_pairs">Q&amp;A PAIRS (${p.qa.length}${p.qa.length >= 400 ? '+' : ''})${tipdot}</h3></div>
      <div>${['all', ...kinds].map(k => `<span class="chip ${TR.kf === k ? 'on' : ''}" data-act="trkf" data-arg="${k}">${k}</span>`).join('')}</div>
      <table class="t"><thead><tr><th>Kind</th><th>Question</th><th>Answer</th><th>Source</th></tr></thead><tbody>
        ${rows.slice(0, 200).map(x => `<tr><td><span class="qa-k ${esc(x.kind)}">${esc(x.kind)}</span></td><td>${esc(x.q)}</td><td class="muted">${esc(x.a)}</td><td class="muted">${esc(x.source)}</td></tr>`).join('')}</tbody></table>`;
    if (kinds.length && window.Charts) Charts.bars($('#trkinds'), {labels: kinds, series: [{name: 'Q&A pairs', color: '#3dff6a', values: kinds.map(k => b.kinds[k])}], stacked: true});
  }

  async function tabUse(m, p) {
    if (!p.built) { m.innerHTML = '<div class="empty">Build the pack first (step 03).</div>'; return; }
    const on = (S.status || {}).ollama;
    m.innerHTML = `<div class="grid g3">
      <div class="card"><h3 data-tip="apply_pack">ATTACH TO AN AGENT${tipdot}</h3>
        <p class="muted" style="font-size:12px">Copies ${p.built.docs} documents (labelled <b>${esc(p.max_class)}</b>) and ${p.built.evals} tests into the project and rebuilds its search index. Run again to update.</p>
        <label class="f"><span>Agent project</span><select id="trproj">${S.projects.map(x => `<option value="${esc(x.slug)}" ${S.cur && S.cur.cfg.name === x.slug ? 'selected' : ''}>${esc(x.name)}</option>`).join('') || '<option value="">no projects yet</option>'}</select></label>
        <button class="btn pri" data-act="trapply" ${S.projects.length ? '' : 'disabled'}>⇪ ATTACH PACK</button><div id="trapplied" style="margin-top:8px;font-size:12px"></div></div>
      <div class="card"><h3 data-tip="modelfile">OLLAMA MODEL${tipdot}</h3>
        <p class="muted" style="font-size:12px">Builds <code>forge-${esc(p.slug)}</code>: ${esc(p.base_model || 'qwen2.5:7b')} + your industry prompt + ${p.built.shots} example answers. Takes seconds, no GPU training. Delete it any time with <code>ollama rm</code>.</p>
        <div class="row"><button class="btn sm" data-act="trview" data-arg="dataset/Modelfile">VIEW MODELFILE</button><button class="btn pri" data-act="trollama" ${on ? '' : 'disabled'}>CREATE MODEL</button></div>
        ${on ? '' : '<div class="note warn" style="font-size:12px">Ollama is off. Start it yourself to create the model, then stop it when you are done.</div>'}
        <pre class="code" id="trollout" style="display:none;margin-top:8px;max-height:160px"></pre></div>
      <div class="card"><h3 data-tip="lora">FINE-TUNE KIT${tipdot}</h3>
        <p class="muted" style="font-size:12px">For a real fine-tune later. The Forge never runs it: on an 8 GB GPU it takes a long time at full load.</p>
        ${[['dataset/train.jsonl', `training data · ${p.built.train} examples`, 'train_dataset'], ['dataset/val.jsonl', `held-out · ${p.built.val} examples`, 'val_split'],
          ['dataset/lora/README.md', 'how to run it, and when not to', 'lora'], ['dataset/lora/train_lora.py', 'QLoRA script (Unsloth)', 'lora'], ['evals.json', `${p.built.evals} behaviour tests`, 'eval']]
          .map(([f, d, t]) => `<div class="kv" data-tip="${t}"><span><a class="lnk" data-act="trview" data-arg="${f}">${esc(f.split('/').pop())}</a></span><b class="muted">${esc(d)}</b></div>`).join('')}
        <p class="muted" style="font-size:11px;margin-top:8px">Folder: E:\\agent-forge\\training\\${esc(p.slug)}</p></div>
    </div>`;
  }

  // ---------------------------------------------------------------- actions
  const A = F.ACT;
  A.trtab = a => { TR.tab = a; draw(); };
  A.trsel = async a => { TR.sel = a; TR.tab = 'industry'; TR.log = null; TR.cur = await api('/api/train/pack?name=' + encodeURIComponent(a)); draw(); };
  A.trnew = () => { TR.sel = null; TR.cur = null; draw(); };
  A.trcreate = async id => {
    try { const p = await api('/api/train/create', {industry: id, name: ($('#trname') || {}).value || ''}); TR.sel = p.slug; TR.tab = 'data'; toast('Pack ' + p.name + ' created'); await go('train'); }
    catch (e) { toast(e.message, 1); }
  };
  A.trsave = async () => {
    const p = TR.cur;
    await api('/api/train/update', {name: p.slug, title: $('#tr-name').value.trim() || p.name, persona: $('#tr-persona').value, max_class: $('#tr-class').value,
      mask_pii: $('#tr-mask').checked, extra_rules: $('#tr-rules').value.split('\n').map(x => x.trim()).filter(Boolean)});
    toast('Saved'); await refresh();
  };
  A.traddterm = async () => {
    const k = $('#tr-tk').value.trim(), v = $('#tr-tv').value.trim(); if (!k || !v) return toast('Term and meaning needed', 1);
    const t = Object.assign({}, TR.cur.extra_terms || {}, {[k]: v}); await api('/api/train/update', {name: TR.cur.slug, extra_terms: t}); await refresh();
  };
  A.trdelterm = async k => { const t = Object.assign({}, TR.cur.extra_terms || {}); delete t[k]; await api('/api/train/update', {name: TR.cur.slug, extra_terms: t}); await refresh(); };
  A.trdel = async () => { if (!confirm('Delete the pack "' + TR.cur.name + '" and all its built files? Projects it was attached to keep their copies.')) return; await api('/api/train/delete', {name: TR.cur.slug}); TR.sel = null; toast('Pack deleted'); go('train'); };
  A.trdelfile = async f => { await api('/api/train/file/delete', {name: TR.cur.slug, filename: f}); await refresh(); };
  A.trkf = k => { TR.kf = k; draw(); };
  A.trwebadd = async () => {
    const h = $('#trwebhost').value.trim(); if (!h) return;
    const r = await api('/api/train/update', {name: TR.cur.slug, web_allow: [...(TR.cur.web_allow || []), h]});
    if ((r.web_allow || []).length === (TR.cur.web_allow || []).length) toast('Not a valid site name (use e.g. help.example.com)', 1);
    await refresh();
  };
  A.trwebdel = async h => { await api('/api/train/update', {name: TR.cur.slug, web_allow: (TR.cur.web_allow || []).filter(x => x !== h)}); await refresh(); };
  A.trfetch = async () => {
    const urls = $('#trurls').value.split(/\s+/).map(x => x.trim()).filter(Boolean).slice(0, 20), L = $('#trfetchlog');
    if (!urls.length) return toast('Paste at least one link', 1);
    L.style.display = 'block'; L.innerHTML = '';
    for (const u of urls) {
      L.innerHTML += `<div>fetching ${esc(u)}…</div>`;
      try { const r = await api('/api/train/web/fetch', {name: TR.cur.slug, url: u, render: $('#trrender').checked}); L.innerHTML += `<div>✓ ${esc(r.title)} · ${r.words} words${r.flags.length ? ' · ' + r.flags.length + ' flag(s)' : ''}</div>`; }
      catch (e) { L.innerHTML += `<div class="e">✕ ${esc(clean(e.message))}</div>`; }
    }
    const keep = L.innerHTML; await refresh(); const L2 = $('#trfetchlog'); if (L2) { L2.style.display = 'block'; L2.innerHTML = keep; }
  };
  A.trapprove = async id => { try { await api('/api/train/web/approve', {name: TR.cur.slug, id}); toast('Added to the pack'); await refresh(); } catch (e) { toast(clean(e.message), 1); } };
  A.trapproveedit = async id => { try { await api('/api/train/web/approve', {name: TR.cur.slug, id, text: $('#trw-' + id).value}); toast('Your edited text was added'); await refresh(); } catch (e) { toast(clean(e.message), 1); } };
  A.trreject = async id => { await api('/api/train/web/reject', {name: TR.cur.slug, id}); toast('Rejected'); await refresh(); };
  A.trbuild = async () => {
    const p = TR.cur, emb = $('#tr-emb').value.split('|');
    await api('/api/train/update', {name: p.slug, embedder: emb[0], embed_model: emb[1] || '', llm_model: $('#tr-llm').value, base_model: $('#tr-base').value.trim() || 'qwen2.5:7b'});
    const j = await api('/api/train/build', {name: p.slug, llm_model: $('#tr-llm').value, llm_chunks: +$('#tr-n').value || 8, reindex: emb[0] !== p.embedder || (emb[1] || '') !== (p.embed_model || '')});
    TR.job = j.job; TR.log = []; TR.pct = 0; draw();
    while (TR.job) {
      await sleep(700);
      const s = await api('/api/train/job?id=' + TR.job).catch(() => ({state: 'error', log: ['lost contact with the server']}));
      TR.log = s.log || []; TR.pct = s.pct || 0;
      const L = $('#trlog'), P = $('#trpct');
      if (L) { L.innerHTML = TR.log.map(l => `<div class="${/ERROR/.test(l) ? 'e' : ''}">${esc(l)}</div>`).join(''); L.scrollTop = L.scrollHeight; }
      if (P) P.style.width = TR.pct + '%';
      if (s.state !== 'running') { TR.job = null; toast(s.state === 'done' ? 'Pack built' : 'Build ' + s.state, s.state !== 'done'); await refresh(); if (s.state === 'done') { TR.tab = 'test'; draw(); } }
    }
  };
  A.trstop = async () => { if (TR.job) await api('/api/train/stop', {job: TR.job}); };
  A.trsearch = async () => {
    const q = $('#trq').value.trim() || $('#trq').placeholder; const r = await api(`/api/train/search?name=${encodeURIComponent(TR.cur.slug)}&q=${encodeURIComponent(q)}`);
    $('#trhits').innerHTML = (r.hits || []).length ? r.hits.map((h, i) => `<div class="card hitcard"><div class="row" style="justify-content:space-between"><b class="y">#${i + 1} ${esc(h.source)}</b><span class="muted" style="font-size:11px">score ${h.score}</span></div>
      <div style="font-size:12px;white-space:pre-wrap">${esc(h.text)}</div></div>`).join('') : `<div class="muted">${esc(r.note || 'no match')}</div>`;
  };
  A.trview = async f => {
    const r = await api(`/api/train/file?name=${encodeURIComponent(TR.cur.slug)}&path=${encodeURIComponent(f)}`);
    modal(`<div class="row" style="justify-content:space-between"><h2>${esc(f)}</h2><button class="btn sm" data-act="close">✕</button></div><pre class="code" style="max-height:72vh;white-space:pre-wrap">${esc(r.text)}</pre>`);
  };
  A.trapply = async () => {
    const proj = $('#trproj').value; if (!proj) return;
    if (!confirm(`Attach "${TR.cur.name}" to ${proj}? This copies documents and tests into the project and adds one line to its instructions.`)) return;
    try {
      const r = await api('/api/train/apply', {name: TR.cur.slug, project: proj});
      $('#trapplied').innerHTML = `<div class="note">Attached: ${r.docs.length} documents, ${r.evals} tests${r.added_search_docs ? ', and the search_docs tool was added' : ''}. Index: ${r.index ? r.index.embedded_now + ' new passages' : esc(r.index_error || '')}.
        <a class="lnk" data-act="trgoproj" data-arg="${esc(proj)}">open the project's EVALS ▸</a></div>`;
      if (S.cur && S.cur.cfg.name === proj) await F.loadProject(proj, true);
      toast('Pack attached to ' + proj);
    } catch (e) { toast(e.message, 1); }
  };
  A.trgoproj = async p => { await F.loadProject(p, true); go('builder', 'evals'); };
  A.trollama = async () => {
    const o = $('#trollout'); o.style.display = 'block'; o.textContent = 'ollama create forge-' + TR.cur.slug + ' … (can take a minute the first time)';
    try { const r = await api('/api/train/ollama', {name: TR.cur.slug}); o.textContent = (r.ok ? '✓ created ' + r.model + '\nUse it: pick it as the model in a project, or run  ollama run ' + r.model + '\n\n' : '✕ failed\n\n') + r.out; }
    catch (e) { o.textContent = '✕ ' + e.message; }
  };
})();
