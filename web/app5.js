/* HARNESS//FORGE OS - v5: FORGE COPILOT. An assistant for virtual-environment commands, troubleshooting, RAG labs,
   guardrails/permissions and AB-100 study, grounded in a local knowledge base (built-in docs + your notes folder +
   screenshot captions + the glossary). Runs on local Ollama, Claude (SDK on E:) or Mock. Its tools are read-only;
   settings changes come back as proposals you APPLY yourself. */
(function () {
  'use strict';
  const F = window.FORGE; if (!F || !F.APPS) return;
  const {S, ACT, api, esc, toast, tipdot, save, sleep, APPS} = F;
  const CLAUDE = F.CLAUDE || [];
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const KEY = 'forge.copilot.chat';
  const CP = S.cp = S.cp || {tab: 'chat', msgs: load(), busy: false, sid: null, st: null};

  function load() { try { return JSON.parse(localStorage.getItem(KEY) || '[]').slice(-40); } catch (e) { return []; } }
  function keep() { try { localStorage.setItem(KEY, JSON.stringify(CP.msgs.slice(-40).map(m => ({role: m.role, content: m.content, steps: m.steps, stats: m.stats, proposals: m.proposals})))); } catch (e) {} }
  const isEmbed = m => /embed|bge|minilm/i.test(m);

  const QUICK = [
    ['venv commands', 'Give me the commands to create, activate and check a Python virtual environment in PowerShell, and the same for bash in a Linux lab VM.'],
    ['activate blocked', 'PowerShell says "Activate.ps1 cannot be loaded because running scripts is disabled". Fix it step by step.'],
    ['RAG lab setup', 'Walk me through Task 1 of my RAG lab (ChromaDB, sentence-transformers, Flask) and what to check if pip or uv fails.'],
    ['chroma errors', 'My ChromaDB lab fails with a sqlite3 version error, and later search returns nothing. Troubleshoot both.'],
    ['disk full install', 'My C: drive is nearly full. How do I install Python packages and models on E: instead?'],
    ['check my PC', 'Check my environment and tell me what Python versions, tools and free disk space I have, and anything I should fix.'],
    ['guardrails review', () => `Review the guardrails and permissions of ${S.cur ? 'the project ' + S.cur.cfg.name : 'my projects (list them first)'} and propose safer settings where it matters.`],
    ['AB-100 quiz', 'Quiz me with 5 AB-100 style scenario questions on orchestration patterns, build vs extend, and guardrails. Wait for my answers before giving the solutions.'],
    ['orchestration', 'Explain sequential, concurrent, group chat and handoff orchestration using my diagrams, and when to pick each.'],
  ];

  // ---------------------------------------------------------------- markdown-lite (escape first, then format)
  function md(text) {
    const blocks = [];
    let t = String(text || '').replace(/```([\w+-]*)[^\n]*\n([\s\S]*?)```/g, (m, lang, code) => {
      const lines = code.replace(/\n$/, '').split('\n');  // drop the indent a list item gave the whole block
      const ind = Math.min(...lines.filter(l => l.trim()).map(l => l.match(/^ */)[0].length), 99);
      blocks.push({lang, code: lines.map(l => l.slice(ind === 99 ? 0 : ind)).join('\n')}); return `\u0000${blocks.length - 1}\u0000`;
    });
    t = esc(t)
      .replace(/^### (.*)$/gm, '<h4>$1</h4>').replace(/^## (.*)$/gm, '<h4>$1</h4>').replace(/^# (.*)$/gm, '<h4>$1</h4>')
      .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
      .replace(/`([^`\n]+)`/g, '<code>$1</code>')
      .replace(/^(WARNING:.*)$/gm, '<div class="cpwarn">$1</div>')
      .replace(/\[([\w.\-]+\.(?:md|txt|png|jpg))\]/g, '<span class="chip sm cpsrc" data-tipt="Source in the copilot knowledge base">$1</span>')
      .replace(/^\s*[-*] (.*)$/gm, '<div class="li">• $1</div>')
      .replace(/^\s*(\d+)\. (.*)$/gm, '<div class="li"><b class="c">$1.</b> $2</div>')
      .replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>');
    t = t.replace(/(<br>)*(<\/?(?:div|h4)[^>]*>)(<br>)*/g, '$2');
    return t.replace(/\u0000(\d+)\u0000/g, (m, i) => {
      const b = blocks[+i];
      return `<div class="cpcode"><div class="cpbar"><span>${esc(b.lang || 'text')}</span><button class="btn sm" data-act="cpcopy">COPY</button></div><pre class="code">${esc(b.code)}</pre></div>`;
    });
  }

  // ---------------------------------------------------------------- page
  APPS.copilot = async el => {
    el.innerHTML = `<div class="row" style="justify-content:space-between;align-items:flex-end">
        <div><h1 data-tip="copilot">FORGE COPILOT${tipdot}</h1>
        <p class="muted" style="margin:0">Ask for virtual-environment commands, troubleshooting steps, RAG lab help, guardrail and permission settings, or AB-100 study help.
        Answers are grounded in <span data-tip="copilot_kb">your notes + the Forge knowledge base</span>. It cannot run commands or change anything by itself.</p></div>
        <div class="row" id="cptabs"></div></div><div id="cpbody"><div class="muted">loading…</div></div>`;
    try { CP.st = await api('/api/copilot/status'); } catch (e) { $('#cpbody').innerHTML = `<div class="note bad">${esc(e.message)}</div>`; return; }
    if (S.app !== 'copilot') return;
    draw();
  };

  function draw() {
    const tabs = $('#cptabs'); if (!tabs) return;
    tabs.innerHTML = [['chat', 'CHAT', 'copilot'], ['kb', 'KNOWLEDGE', 'copilot_kb'], ['guard', 'GUARDRAILS', 'copilot_permissions']]
      .map(([k, l, tip]) => `<span class="chip ${CP.tab === k ? 'on' : ''}" data-act="cptab" data-arg="${k}" data-tip="${tip}">${l}</span>`).join('');
    ({chat: drawChat, kb: drawKB, guard: drawGuard}[CP.tab] || drawChat)($('#cpbody'));
  }
  ACT.cptab = a => { CP.tab = a; draw(); };

  // ---------------------------------------------------------------- CHAT
  function modelOpts(st) {
    const s = st.settings;
    if (s.provider === 'anthropic') return CLAUDE.map(c => [c.id, `${c.name} · $${c.pin}/$${c.pout} per 1M`]).map(([v, l]) => `<option value="${esc(v)}" ${v === s.claude_model ? 'selected' : ''}>${esc(l)}</option>`).join('');
    if (s.provider === 'mock') return '<option value="mock">mock (no model, shows the tool flow)</option>';
    const ms = (st.ollama_models || []).filter(m => !isEmbed(m));
    if (!ms.length) return `<option value="${esc(s.model)}">${esc(s.model)} (Ollama offline)</option>`;
    if (!ms.includes(s.model)) ms.unshift(s.model);
    return ms.map(m => `<option value="${esc(m)}" ${m === s.model ? 'selected' : ''}>${esc(m)}</option>`).join('');
  }

  function drawChat(el) {
    const st = CP.st, s = st.settings;
    const claudeReady = st.claude_sdk && st.claude_key;
    el.innerHTML = `
      <div class="row cpbar0">
        <label class="f" style="margin:0"><span data-tip="copilot_provider">Model runs on</span>
          <select id="cpprov">${[['ollama', 'Ollama · local, free, private'], ['anthropic', 'Claude · cloud'], ['mock', 'Mock · test only']].map(([v, l]) => `<option value="${v}" ${s.provider === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="f" style="margin:0"><span>Model</span><select id="cpmodel">${modelOpts(st)}</select></label>
        ${s.provider === 'anthropic' ? `<label class="f" style="margin:0"><span data-tip="effort">Effort</span><select id="cpeffort">${['low', 'medium', 'high', 'xhigh', 'max'].map(e => `<option ${e === s.effort ? 'selected' : ''}>${e}</option>`).join('')}</select></label>` : ''}
        <div class="row" style="gap:6px;margin-left:auto;font-size:11.5px">
          <span class="pill ${st.ollama ? 'on' : 'off'}" data-tip="ollama">Ollama ${st.ollama ? 'online' : 'offline'}</span>
          <span class="pill ${st.claude_sdk ? 'on' : 'off'}" data-tip="claude">SDK ${st.claude_sdk ? esc(st.claude_sdk) : 'missing'}</span>
          <span class="pill ${st.claude_key ? 'on' : 'off'}" data-tip="copilot_claude_key">Claude key ${st.claude_key ? 'set' : 'not set'}</span>
          <span class="pill ${st.kb.index && st.kb.index.fresh ? 'on' : 'off'}" data-tip="copilot_kb">KB ${st.kb.index && st.kb.index.chunks ? st.kb.index.chunks + ' passages' : 'not indexed'}</span>
        </div>
      </div>
      ${s.provider === 'anthropic' && !claudeReady ? claudeHelp(st) : ''}
      <div class="row" style="margin:8px 0 4px">${QUICK.map(([l], i) => `<span class="chip" data-act="cpquick" data-arg="${i}" data-tipt="Ask this">${esc(l)}</span>`).join('')}</div>
      <div id="cplog" class="cplog">${CP.msgs.length ? CP.msgs.map(msgHTML).join('') : emptyHTML()}</div>
      <div class="cpin">
        <textarea id="cpq" rows="3" placeholder="Ask… e.g. my venv won't activate in PowerShell · review the guardrails of ${esc(S.cur ? S.cur.cfg.name : 'my-project')} · quiz me on AB-100   (Enter = send, Shift+Enter = new line)"></textarea>
        <div class="col" style="gap:6px">
          <button class="btn pri" id="cpsend" data-act="cpsend" ${CP.busy ? 'disabled' : ''}>${CP.busy ? 'WORKING…' : 'SEND ▸'}</button>
          <button class="btn sm" data-act="cpstop" ${CP.busy ? '' : 'disabled'} data-tipt="Stop this answer (the copilot finishes its current step first).">STOP</button>
          <button class="btn sm" data-act="cpclear" data-tipt="Clear this chat (the masked log in copilot/logs stays).">CLEAR</button>
        </div>
      </div>
      <div class="muted" style="font-size:11.5px;margin-top:4px">${S.cur ? `Open project: <b class="g">${esc(S.cur.cfg.name)}</b> (the copilot is told its name so it can inspect it). ` : ''}Never paste passwords or API keys here: secrets are redacted, and on Claude personal data is masked before it leaves this PC.</div>`;
    $('#cpprov').addEventListener('change', async e => { await setSettings({provider: e.target.value}); drawChat(el); });
    $('#cpmodel').addEventListener('change', e => setSettings(CP.st.settings.provider === 'anthropic' ? {claude_model: e.target.value} : CP.st.settings.provider === 'ollama' ? {model: e.target.value} : {}));
    const ef = $('#cpeffort'); if (ef) ef.addEventListener('change', e => setSettings({effort: e.target.value}));
    $('#cpq').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ACT.cpsend(); } });
    scrollLog();
  }

  function claudeHelp(st) {
    return `<div class="note warn"><b>Claude needs a credential before it can answer.</b> ${st.claude_sdk ? 'The SDK is installed (E:\\agent-forge\\pylib).' : 'The SDK is missing.'} Pick one, in your own terminal, never in this chat:
      <div class="li">1. <code>ant auth login</code>: browser sign-in to a Claude Console account (separate from claude.ai; no key to copy). ${st.ant_cli ? '' : 'The <code>ant</code> CLI is not installed: on Windows get it from the anthropic-cli GitHub releases.'}</div>
      <div class="li">2. Or create a key at <a class="lnk" href="https://platform.claude.com/" target="_blank" rel="noopener noreferrer">platform.claude.com ↗</a> (API keys page) and add the line <code>ANTHROPIC_API_KEY=...</code> to <code>E:\\agent-forge\\.env</code>. No restart needed.</div>
      <div class="muted" style="font-size:11.5px">Local Ollama works now at no cost. If Claude Code warns that its own /login is expiring, run /login there first.</div></div>`;
  }

  function emptyHTML() {
    return `<div class="empty" style="padding:26px">Ask anything about virtual environments, pip/uv/conda, your RAG lab, guardrails and permissions, or AB-100.<br>
      <span class="muted">Each answer shows which knowledge it used. Settings changes come back as proposals for you to APPLY.</span></div>`;
  }

  function stepsHTML(steps) {
    if (!steps || !steps.length) return '';
    return `<div class="cpsteps">${steps.map(e => {
      if (e.kind === 'tool') return `<div><span class="c">▸ ${esc(e.tool)}</span> <span class="muted">${esc(e.input || '')}</span></div>`;
      if (e.kind === 'result') return `<div class="${e.ok ? 'g' : 'r'}">  ${e.ok ? '✓' : '✕'} ${esc(e.summary || '')} <span class="muted">${e.ms} ms</span></div>`;
      if (e.kind === 'blocked') return `<div class="y">  ⊘ ${esc(e.tool)} blocked: ${esc(e.why)}</div>`;
      if (e.kind === 'guard') return `<div class="y">■ ${esc(e.msg)}</div>`;
      if (e.kind === 'flag') return `<div class="r">⚑ injected-looking text in ${esc(e.tool)} result (treated as data)</div>`;
      if (e.kind === 'error') return `<div class="r">✕ ${esc(e.msg)}</div>`;
      if (e.kind === 'thinking') return `<div class="muted">… turn ${e.turn}</div>`;
      if (e.kind === 'note') return `<div class="muted">“${esc(e.text.slice(0, 160))}”</div>`;
      return '';
    }).join('')}</div>`;
  }

  function propHTML(p) {
    const done = p.status && p.status !== 'pending';
    return `<div class="card cpprop ${done ? '' : 'hot'}"><div class="k">PROPOSAL ${esc(p.id)} · project <span class="g">${esc(p.project)}</span> · ${esc(p.status || 'pending')}</div>
      <p style="margin:6px 0">${esc(p.reason || '')}</p>
      <table class="t"><thead><tr><th>Setting</th><th>Now</th><th>Proposed</th></tr></thead><tbody>
      ${p.changes.map(c => `<tr><td><code>${esc(c.path)}</code></td><td class="muted">${esc(JSON.stringify(c.current ?? null))}</td><td class="g">${esc(JSON.stringify(c.value))}</td></tr>`).join('')}</tbody></table>
      ${done ? '' : `<div class="row" style="margin-top:8px"><button class="btn pri sm" data-act="cpapply" data-arg="${esc(p.id)}" data-tip="copilot_proposals">APPLY</button>
        <button class="btn sm" data-act="cpreject" data-arg="${esc(p.id)}">REJECT</button>
        <span class="muted" style="font-size:11.5px">Applying saves through the normal validation and is written to the project's change log as "forge-copilot (approved in UI)".</span></div>`}</div>`;
  }

  function msgHTML(m, i) {
    if (m.role === 'user') return `<div class="cpmsg u"><div class="who">YOU</div><div class="txt">${esc(m.content).replace(/\n/g, '<br>')}</div></div>`;
    const st = m.stats || {};
    const meta = st.model ? `<div class="cpmeta muted">${esc(st.provider)}/${esc(st.model)} · ${st.turns || 0} turns · ${st.tool_calls || 0} tool calls · ${st.seconds || 0}s${st.cost ? ' · $' + st.cost.toFixed(4) : ''}${(st.sources || []).length ? ' · sources: ' + st.sources.map(x => `<span class="chip sm">${esc(x)}</span>`).join('') : ''}</div>` : '';
    return `<div class="cpmsg a" data-i="${i}"><div class="who">COPILOT</div>${stepsHTML(m.steps)}<div class="txt">${m.pending ? '<span class="muted blink">working…</span>' : md(m.content)}</div>
      ${(m.proposals || []).map(propHTML).join('')}${meta}</div>`;
  }

  function scrollLog() { const l = $('#cplog'); if (l) l.scrollTop = l.scrollHeight; }
  function redrawLog() { const l = $('#cplog'); if (l) { l.innerHTML = CP.msgs.map(msgHTML).join('') || emptyHTML(); scrollLog(); } }

  async function setSettings(ch) {
    try { const j = await api('/api/copilot/settings', ch); CP.st.settings = j.settings; } catch (e) { toast(e.message, 1); }
  }

  ACT.cpquick = a => { const q = QUICK[+a][1]; const t = $('#cpq'); if (t) { t.value = typeof q === 'function' ? q() : q; ACT.cpsend(); } };
  ACT.cpclear = () => { if (CP.busy) return; if (CP.msgs.length && !confirm('Clear this chat?')) return; CP.msgs = []; keep(); redrawLog(); };
  ACT.cpstop = async () => { if (CP.sid) { try { await api('/api/copilot/stop', {sid: CP.sid}); toast('Stopping after the current step…'); } catch (e) {} } };
  ACT.cpcopy = (a, ev) => {
    const pre = ev.target.closest('.cpcode').querySelector('pre');
    navigator.clipboard.writeText(pre.textContent).then(() => toast('Copied'), () => toast('Copy failed: select the text instead', 1));
  };

  ACT.cpsend = async () => {
    const t = $('#cpq'); if (!t || CP.busy) return;
    const q = t.value.trim(); if (!q) return;
    t.value = '';
    CP.msgs.push({role: 'user', content: q});
    const ans = {role: 'assistant', content: '', steps: [], pending: true};
    CP.msgs.push(ans); CP.busy = true; redrawLog(); setBusy();
    const hist = CP.msgs.filter(m => !m.pending && m.content).map(m => ({role: m.role, content: m.content}));
    try {
      const s = CP.st.settings;
      const j = await api('/api/copilot/ask', {messages: hist, provider: s.provider, project: S.cur ? S.cur.cfg.name : '',
        model: s.provider === 'anthropic' ? s.claude_model : s.provider === 'ollama' ? s.model : 'mock', effort: s.effort});
      CP.sid = j.sid; let since = 0;
      for (;;) {
        await sleep(700);
        const e = await api(`/api/copilot/events?sid=${j.sid}&since=${since}`);
        since = e.next; ans.steps.push(...e.events);
        const box = $(`.cpmsg.a[data-i="${CP.msgs.length - 1}"]`);
        if (box && S.app === 'copilot') { box.outerHTML = msgHTML(ans, CP.msgs.length - 1); scrollLog(); }
        if (e.done) { ans.content = e.answer; ans.proposals = e.proposals; ans.stats = e.stats; break; }
      }
    } catch (e) { ans.content = 'Error: ' + e.message; }
    ans.pending = false; CP.busy = false; CP.sid = null; keep();
    if (S.app === 'copilot' && CP.tab === 'chat') { redrawLog(); setBusy(); }
  };
  function setBusy() { const b = $('#cpsend'); if (b) { b.disabled = CP.busy; b.textContent = CP.busy ? 'WORKING…' : 'SEND ▸'; } const s = $('[data-act="cpstop"]'); if (s) s.disabled = !CP.busy; }

  function findProp(id) { for (const m of CP.msgs) for (const p of m.proposals || []) if (p.id === id) return p; return null; }
  ACT.cpapply = async a => {
    const p = findProp(a); if (!p) return;
    if (!confirm(`Apply ${p.changes.length} change(s) to project ${p.project}?\n\n` + p.changes.map(c => `${c.path}: ${JSON.stringify(c.current ?? null)} -> ${JSON.stringify(c.value)}`).join('\n'))) return;
    try {
      if (S.cur && S.cur.cfg.name === p.project && S.cur.dirty) await save(true);  // your unsaved edits first, so nothing is lost
      const j = await api('/api/copilot/apply', {id: a});
      p.status = j.status; keep(); redrawLog();
      if (S.cur && S.cur.cfg.name === p.project && F.loadProject) await F.loadProject(p.project, true);
      toast(`Applied to ${p.project}: ${(j.paths || []).length} setting(s) changed`);
    } catch (e) { toast(e.message, 1); }
  };
  ACT.cpreject = async a => {
    const p = findProp(a); if (!p) return;
    try { await api('/api/copilot/apply', {id: a, reject: true}); } catch (e) { /* forgotten after a restart: reject locally */ }
    p.status = 'rejected'; keep(); redrawLog();
  };

  // ---------------------------------------------------------------- KNOWLEDGE
  function drawKB(el) {
    const st = CP.st, kb = st.kb, ix = kb.index || {};
    const notes = st.notes || [];
    const docs = kb.docs || [];
    el.innerHTML = `
      <div class="grid g3" style="margin-bottom:12px">
        <div class="card"><div class="k" data-tip="copilot_kb">KNOWLEDGE BASE</div><div class="big">${ix.chunks || 0}</div><div class="muted">passages from ${docs.length} documents</div></div>
        <div class="card"><div class="k" data-tip="embedding">EMBEDDER</div><div class="big" style="font-size:16px">${esc(ix.index_embedder || kb.embedder)}</div><div class="muted">${ix.dims || 0} dimensions · hybrid search (keywords + meaning)</div></div>
        <div class="card"><div class="k" data-tip="rag">INDEX</div><div class="big ${ix.fresh ? 'g' : 'y'}" style="font-size:18px">${ix.fresh ? 'UP TO DATE' : 'NEEDS RESYNC'}</div>
          <div class="muted">${ix.built_at ? 'built ' + new Date(ix.built_at * 1000).toLocaleString() : 'never built'}</div>
          <button class="btn sm pri" style="margin-top:6px" data-act="cpsync" data-tipt="Copy your notes + captions into the knowledge base and rebuild the index. The first build with Ollama takes about a minute; later builds reuse cached embeddings.">RESYNC</button></div>
      </div>
      <h3>NOTES FOLDERS</h3>
      <p class="muted" style="margin-top:0">.txt and .md files are indexed as they are. Pictures are indexed through their caption (a local model cannot read them reliably), so write what the picture shows.</p>
      <div class="row"><input type="text" id="cpdirs" value="${esc(st.settings.notes_dirs.join('; '))}" style="flex:1" data-tipt="Folders to read, separated by ;"><button class="btn sm" data-act="cpdirs">SAVE FOLDERS</button></div>
      <table class="t" style="margin-top:8px"><thead><tr><th>File</th><th>Kind</th><th>Indexed</th><th>Caption (pictures)</th></tr></thead><tbody>
      ${notes.map(n => n.kind === 'missing' ? `<tr><td colspan="4" class="r">folder not found: ${esc(n.dir)}</td></tr>` : `<tr>
        <td>${n.kind === 'image' ? `<img class="cpthumb" src="/api/copilot/image?name=${encodeURIComponent(n.name)}" alt="" data-act="cpimg" data-arg="${esc(n.name)}">` : ''}<span class="${n.kind === 'other' ? 'muted' : ''}">${esc(n.name)}</span></td>
        <td>${esc(n.kind)}</td>
        <td>${n.kind === 'note' ? '<span class="g">yes</span>' : n.kind === 'image' ? (n.captioned ? '<span class="g">via caption</span>' : '<span class="y">no caption yet</span>') : '<span class="muted">skipped</span>'}</td>
        <td>${n.kind === 'image' ? `<textarea rows="2" class="cpcap" data-name="${esc(n.name)}">${esc(st.captions[n.name] || '')}</textarea><button class="btn sm" data-act="cpcap" data-arg="${esc(n.name)}">SAVE</button>` : ''}</td></tr>`).join('')}</tbody></table>
      <h3 style="margin-top:16px">TEST A SEARCH</h3>
      <div class="row"><input type="text" id="cpsq" placeholder="e.g. uv command not found" style="flex:1"><button class="btn sm" data-act="cpsearch">SEARCH</button></div>
      <div id="cphits"></div>
      <h3 style="margin-top:16px">DOCUMENTS IN THE INDEX</h3>
      <div>${docs.map(d => `<span class="chip sm ${d.startsWith('notes__') ? 'warn' : ''}">${esc(d)}</span>`).join('')}</div>
      <p class="muted" style="font-size:11.5px">forge__ = built into the Forge (copilot/kb, edit them freely) · notes__ = from your notes folder. Copies live in E:\\agent-forge\\copilot\\context\\docs; your originals are never changed.</p>`;
    $('#cpsq').addEventListener('keydown', e => { if (e.key === 'Enter') ACT.cpsearch(); });
  }
  ACT.cpsync = async () => {
    toast('Resyncing the knowledge base…');
    try { const r = await api('/api/copilot/sync', {}); CP.st = await api('/api/copilot/status');
      toast(`Indexed ${r.docs.length} documents · ${r.captioned}/${r.images} pictures captioned${r.error ? ' · ' + r.error : ''}`, !!r.error); if (CP.tab === 'kb') draw(); }
    catch (e) { toast(e.message, 1); }
  };
  ACT.cpdirs = async () => { const v = $('#cpdirs').value.split(';').map(x => x.trim()).filter(Boolean); await setSettings({notes_dirs: v}); CP.st = await api('/api/copilot/status'); draw(); toast('Saved. Press RESYNC to index them.'); };
  ACT.cpcap = async a => {
    const ta = $$('.cpcap').find(x => x.dataset.name === a); if (!ta) return;
    try { const j = await api('/api/copilot/caption', {name: a, text: ta.value}); CP.st.captions = j.captions; toast('Caption saved. Press RESYNC to index it.'); } catch (e) { toast(e.message, 1); }
  };
  ACT.cpimg = a => F.modal(`<div class="row" style="justify-content:space-between"><h2>${esc(a)}</h2><button class="btn sm" data-act="close">✕</button></div><img src="/api/copilot/image?name=${encodeURIComponent(a)}" style="max-width:100%;max-height:75vh">`);
  ACT.cpsearch = async () => {
    const q = $('#cpsq').value.trim(); if (!q) return;
    $('#cphits').innerHTML = '<div class="muted">searching…</div>';
    try { const j = await api('/api/copilot/search?q=' + encodeURIComponent(q));
      $('#cphits').innerHTML = j.hits.map(h => `<div class="card" style="margin-top:6px"><div class="k">${esc(h.source)} · ${esc(h.heading)} · score ${h.score}</div><pre class="code" style="white-space:pre-wrap;max-height:160px;margin-top:4px">${esc(h.text)}</pre></div>`).join('') || '<div class="muted">no hits</div>'; }
    catch (e) { $('#cphits').innerHTML = `<div class="note bad">${esc(e.message)}</div>`; }
  };

  // ---------------------------------------------------------------- GUARDRAILS (the copilot's own)
  function drawGuard(el) {
    const st = CP.st, s = st.settings;
    const lim = [['max_turns', 'Max model turns per answer', 'max_turns'], ['max_tool_calls', 'Max tool calls per answer', 'tool_budget'], ['repeat_limit', 'Same call repeated at most', 'repeat_limit'],
      ['max_seconds', 'Time limit (seconds)', 'max_seconds'], ['max_cost_usd', 'Cost cap per answer (USD, Claude only)', 'cost_cap'], ['history_turns', 'Earlier chat turns sent with each question', 'context']];
    el.innerHTML = `
      <p class="muted">The copilot is a small harness itself. These rules are enforced in code (forge/copilot.py), not by asking the model nicely.</p>
      <h3>TOOLS AND PERMISSIONS</h3>
      <table class="t"><thead><tr><th>Tool</th><th>Risk</th><th>What it can do</th><th data-tip="permission">Permission</th></tr></thead><tbody>
      ${st.tools.map(t => `<tr><td class="c">${esc(t.name)}</td><td>${F.riskBadge ? F.riskBadge(t.risk) : esc(t.risk)}</td><td class="muted" style="font-size:12px" ${t.description.includes('Allowed paths:') ? `data-tipt="${esc(t.description.slice(t.description.indexOf('Allowed paths:')))}"` : ''}>${esc(t.description.split(' Allowed paths:')[0])}${t.description.includes('Allowed paths:') ? ' <span class="c">(hover for the allowed settings)</span>' : ''}</td>
        <td><select data-cpperm="${esc(t.name)}">${['allow', 'off'].map(v => `<option ${s.permissions[t.name] === v ? 'selected' : ''}>${v}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table>
      <div class="note">No shell, no file writes outside <code>copilot/</code>, no web access. <b>check_environment</b> runs a fixed list of read-only commands (python/pip versions, <code>py -0p</code>, PATH lookups, disk space, local ports); nothing the model writes reaches a shell.
        <b>propose_settings</b> only stores a proposal; the project changes when you press APPLY, through the same validation as SAVE, and the change log records it.</div>
      <h3 style="margin-top:14px">LIMITS</h3>
      <div class="grid g3">${lim.map(([k, l, tip]) => `<label class="f"><span data-tip="${tip}">${esc(l)}</span><input type="number" step="${k === 'max_cost_usd' ? '0.05' : '1'}" min="${st.limits[k][0]}" max="${st.limits[k][1]}" data-cplim="${k}" value="${s[k]}"></label>`).join('')}</div>
      <h3 style="margin-top:14px">PRIVACY</h3>
      <label class="row" style="gap:8px"><input type="checkbox" data-cpbool="mask_pii_cloud" ${s.mask_pii_cloud ? 'checked' : ''}><span data-tip="pii">Mask personal data (emails, phone numbers, card numbers…) before anything is sent to Claude</span></label>
      <h3 style="margin-top:14px">GROUNDING AND SPEED</h3>
      <label class="row" style="gap:8px"><input type="checkbox" data-cpbool="auto_retrieve" ${s.auto_retrieve ? 'checked' : ''}><span data-tip="rag">Search the knowledge base with every question before the model starts (recommended: small local models often skip the search tool)</span></label>
      <label class="row" style="gap:8px"><input type="checkbox" data-cpbool="local_thinking" ${s.local_thinking ? 'checked' : ''}><span data-tip="ollama">Let local models think before answering (qwen3: better on hard questions, but minutes slower on this PC)</span></label>
      <h3 style="margin-top:14px">LOGGING</h3>
      <label class="row" style="gap:8px"><input type="checkbox" data-cpbool="log_chats" ${s.log_chats ? 'checked' : ''}><span>Keep a masked chat log in E:\\agent-forge\\copilot\\logs (one file per day)</span></label>
      <div class="note">Always on: API keys and passwords are redacted from questions, tool results and logs · tool results are marked as data, and text that looks like injected instructions is flagged · Ollama runs on this PC, so nothing leaves it.</div>
      <div class="row" style="margin-top:10px"><button class="btn pri" data-act="cpguard">SAVE GUARDRAILS</button></div>`;
  }
  ACT.cpguard = async () => {
    const ch = {permissions: {}};
    $$('[data-cpperm]').forEach(x => { ch.permissions[x.dataset.cpperm] = x.value; });
    $$('[data-cplim]').forEach(x => { ch[x.dataset.cplim] = +x.value; });
    $$('[data-cpbool]').forEach(x => { ch[x.dataset.cpbool] = x.checked; });
    await setSettings(ch); toast('Copilot guardrails saved'); drawGuard($('#cpbody'));
  };

  // CLI: "copilot" opens the page; "ask <question>" opens it and asks
  if (F.CMDS) {
    F.CMDS.copilot = () => F.go('copilot');
    F.CMDS.ask = async (...a) => { const q = a.join(' ').trim(); CP.tab = 'chat'; F.go('copilot'); for (let i = 0; i < 30 && !$('#cpq'); i++) await sleep(100); const t = $('#cpq'); if (t && q) { t.value = q; ACT.cpsend(); } };
  }
})();
