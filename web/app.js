/* HARNESS//FORGE OS - front end. Plain JS, no build step. */
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = Charts.esc, C = Charts.C, ST = Charts.ST, fmtN = Charts.fmtN;
  const G = window.GLOSSARY;
  const clone = o => JSON.parse(JSON.stringify(o));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function api(path, body) {
    const r = await fetch(path, body ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : {});
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(j.error || ('HTTP ' + r.status));
    return j;
  }

  const CLAUDE = [
    {id: 'claude-opus-5-5', name: 'Claude Opus 5.5', pin: 4, pout: 20, note: 'Default pick. Strong reasoning and tool use at a fair price.'},
    {id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', pin: 2, pout: 10, note: 'Faster and cheaper; great for everyday agents.'},
    {id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', pin: 0.10, pout: 0.50, note: 'Cheapest and fastest. Routing, triage, simple tools.'},
    {id: 'claude-fable-5-2', name: 'Claude Fable 5.2', pin: 8, pout: 40, note: 'Most capable. For the hardest, longest jobs.'},
  ];
  const LOCAL_SUGGEST = ['qwen2.5:7b', 'llama3.1:8b', 'qwen3:8b', 'mistral-nemo'];
  const HOOK_DESC = {
    load_context: 'Marks which context was loaded in the trace.', notify_webhook: 'POSTs a summary to NOTIFY_WEBHOOK_URL (Slack, Make...).',
    audit_log: 'Writes every tool call to logs/audit.log.', block_secrets: 'Blocks tool inputs that contain keys or passwords.',
    truncate_output: 'Cuts huge tool outputs to 4,000 chars.', redact_pii: 'Masks emails, phones and card numbers in tool results.',
    summary_file: 'Appends one line per run to logs/runs.csv.', business_hours_only: 'Example custom hook (hooks_custom.py): high-risk tools only 08:00-18:00.'};
  const MOMENTS = [['on_run_start', ['load_context', 'audit_log', 'notify_webhook']], ['pre_tool', ['audit_log', 'block_secrets', 'business_hours_only']],
    ['post_tool', ['truncate_output', 'redact_pii', 'audit_log']], ['on_run_end', ['summary_file', 'notify_webhook']], ['on_error', ['audit_log', 'notify_webhook']]];
  const GROUPS = [
    ['', [['overview', 'OVERVIEW', 'harness']]],
    ['CONFIGURE', [['model', 'MODEL', 'model'], ['prompt', 'INSTRUCTIONS', 'system_prompt'], ['skills', 'SKILLS', 'skill'], ['tools', 'TOOLS', 'tool'],
      ['mcp', 'MCP SERVERS', 'mcp'], ['subagents', 'SUBAGENTS', 'subagent'], ['memory', 'MEMORY', 'memory'], ['hooks', 'HOOKS', 'hook'], ['env', 'ENV VARS', 'env_vars']]],
    ['SAFETY', [['controls', 'MODEL CONTROLS', 'model_controls'], ['permissions', 'PERMISSIONS', 'permission'], ['security', 'SECURITY', 'security'], ['guards', 'GUARDS', 'guard']]],
    ['KNOWLEDGE', [['context', 'CONTEXT', 'context'], ['data', 'DATA · 6 PRACTICES', 'data_practices'], ['rag', 'RAG · EMBEDDINGS', 'rag'], ['infra', 'INFRA MAP', 'infra_map']]],
    ['PROVE', [['evals', 'EVALS', 'eval'], ['observe', 'OBSERVE', 'observability']]],
    ['PRODUCTION', [['architect', 'ARCHITECT · MS LEARN', 'ms_architect'], ['alm', 'ALM · RELEASES', 'alm'], ['govern', 'GOVERNANCE', 'governance'], ['arch', 'ARCHITECTURE', 'reference_arch']]]];
  const SUBS = GROUPS.flatMap(g => g[1]);
  const SECRETISH = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|WEBHOOK|DSN|CREDENTIAL)/i;
  function mcpUnpinned(srv) {
    if ((srv.transport || 'stdio') !== 'stdio') return '';
    const cmd = String(srv.command || '').toLowerCase().split(/[\\/]/).pop().replace(/\.(cmd|exe|bat)$/, '');
    const pkg = (srv.args || []).map(String).find(a => !a.startsWith('-')) || '';
    if (['npx', 'bunx', 'pnpx'].includes(cmd)) { const body = pkg.startsWith('@') ? pkg.slice(1) : pkg; const at = body.lastIndexOf('@'); return at > 0 && /^\d/.test(body.slice(at + 1)) ? '' : `'${pkg}' has no exact version`; }
    if (['uvx', 'pipx'].includes(cmd)) return /==|@\d/.test(pkg) ? '' : `'${pkg}' has no exact version`;
    if (['docker', 'podman'].includes(cmd)) { const img = [...(srv.args || [])].reverse().find(a => /[\/:]/.test(a)) || ''; return /@sha256:/.test(img) || (/:[^/]+$/.test(img) && !/:latest$/.test(img)) ? '' : `image '${img}' not pinned`; }
    return '';
  }
  function productionGate(cfg) {
    const gv = cfg.governance || {}, o = gv.owners || {}, cf = gv.confirmed || {}, a = cfg.architecture || {};
    const raci = gv.raci || []; const oneA = raci.length && raci.every(r => Object.values(r).filter(v => v === 'A').length === 1);
    const last = (S.cur && S.cur.sec && S.cur.sec.last_evals) || {};
    const acc = gv.acceptance || []; const passed = acc.filter(x => (last[x.eval] || {}).pass).length;
    return [
      {ok: !!cf.q1, label: 'Q1 What may it do? Written and confirmed', sub: 'govern'},
      {ok: !!cf.q2, label: 'Q2 Who is accountable? Written and confirmed', sub: 'govern'},
      {ok: !!cf.q3, label: 'Q3 How do we know it works? Written and confirmed', sub: 'govern'},
      {ok: !!(o.business_owner && o.tech_owner), label: 'Business owner and technical owner named', sub: 'govern'},
      {ok: !!(o.on_call && o.security), label: 'On-call and security contact named', sub: 'govern'},
      {ok: !!oneA, label: 'RACI: exactly one Accountable per activity', sub: 'govern'},
      {ok: acc.length > 0 && passed === acc.length, label: `Acceptance criteria proven by passing tests (${passed}/${acc.length})`, sub: 'evals'},
      {ok: !!gv.data_classes_ok, label: 'Data classification reviewed (what may reach the model)', sub: 'rag'},
      {ok: Object.keys(a).length > 0 && Object.values(a).every(x => x.choice), label: 'Reference architecture: every component has a choice', sub: 'arch'},
      ...dataGate(cfg),
      ...archGate(cfg),
    ];
  }
  function archGate(cfg) {
    const a = cfg.architect || {}, r = a.registry || {}, rai = a.rai || {};
    const owner = r.owner || ((cfg.governance || {}).owners || {}).business_owner;
    const n = Object.values(rai).filter(x => x && x.ok).length;
    return [
      {ok: !!(owner && r.purpose && r.risk_level), label: 'Agent registry: owner, purpose and risk level', sub: 'architect'},
      {ok: n === 6, label: `Responsible AI review (${n}/6 principles)`, sub: 'architect'},
    ];
  }
  function dataGate(cfg) {
    const dp = (S.cur && S.cur.sec && S.cur.sec.data_practices) || null, pv = cfg.privacy || {}, mon = cfg.monitoring || {};
    const cloud = (cfg.model || {}).provider === 'anthropic';
    return [
      {ok: !!dp && dp.every(p => p.status !== 'fail'), label: dp ? `Business data: no practice failing (${dp.filter(p => p.status === 'pass').length}/6 pass)` : 'Business data: six practices checked', sub: 'data'},
      {ok: mon.enabled !== false && (mon.criteria || []).length > 0, label: 'Monitoring criteria set (alerts on cost, errors, injection, tests)', sub: 'controls'},
      {ok: !cloud || (pv.pii_to_model && pv.pii_to_model !== 'off'), label: cloud ? 'Privacy: personal data masked before the cloud model' : 'Privacy: model runs locally', sub: 'controls'},
      {ok: +(pv.trace_retention_days || 0) > 0, label: 'Privacy: trace retention period set', sub: 'controls'},
    ];
  }

  const S = {status: {}, T: [], cats: [], builtins: {}, projects: [], cur: null, app: 'home', sub: 'overview', scenes: [], run: null, trace: null, tcat: 'ALL'};

  // ================================================================ tooltip
  const TIP = window.TIP = {
    el: $('#tip'), on: localStorage.getItem('forge.explain') !== 'off',
    html(o) { return `<b>${esc(o.t || '')}</b>${esc(o.p || '')}${o.w ? `<div class="w">${esc(o.w)}</div>` : ''}`; },
    place(x, y) { const r = this.el.getBoundingClientRect(); let L = x + 16, T = y + 18; if (L + r.width > innerWidth - 8) L = x - r.width - 12; if (T + r.height > innerHeight - 8) T = y - r.height - 12; this.el.style.left = Math.max(6, L) + 'px'; this.el.style.top = Math.max(6, T) + 'px'; },
    showObj(o, x, y) { if (!o || !this.on) return this.hide(); this.el.innerHTML = this.html(o); this.el.style.display = 'block'; this.place(x, y); },
    hide() { this.el.style.display = 'none'; },
  };
  document.addEventListener('mouseover', e => {
    const t = e.target.closest && e.target.closest('[data-tip],[data-tipt]');
    if (!t) return TIP.hide();
    const inChart = !!t.closest('svg');
    if (!TIP.on && !inChart) return TIP.hide();
    let o;
    if (t.dataset.tip) { const g = G[t.dataset.tip]; o = g ? g : {t: t.dataset.tip, p: ''}; }
    else o = {t: '', p: t.dataset.tipt};
    TIP.el.innerHTML = TIP.html(o); TIP.el.style.display = 'block'; TIP.place(e.clientX, e.clientY);
  });
  document.addEventListener('mousemove', e => { if (TIP.el.style.display === 'block' && !e.target.closest('canvas')) TIP.place(e.clientX, e.clientY); });
  function setExplain(on) { TIP.on = on; localStorage.setItem('forge.explain', on ? 'on' : 'off'); document.body.classList.toggle('explain', on); const b = $('#explain'); b.textContent = 'EXPLAIN: ' + (on ? 'ON' : 'OFF'); b.classList.toggle('on', on); }

  // ================================================================ ui helpers
  function toast(msg, err) { const d = document.createElement('div'); d.textContent = msg; if (err) d.className = 'err'; $('#toast').appendChild(d); setTimeout(() => d.remove(), 3200); }
  function modal(html, cls = '') { const m = $('#modal'); m.innerHTML = `<div class="box ${cls}">${html}</div>`; m.classList.add('on'); return m.firstChild; }
  function closeModal() { const m = $('#modal'); (m._scenes || []).forEach(s => s.kill()); m._scenes = []; m.classList.remove('on'); m.innerHTML = ''; }
  $('#modal').addEventListener('mousedown', e => { if (e.target.id === 'modal' && !$('#modal .box.ask')) closeModal(); });
  const tipdot = '<span class="tipdot">ⓘ</span>';
  const permBadge = p => `<span class="badge b-${p}" data-tip="${p}">${p}</span>`;
  const riskBadge = r => `<span class="badge b-${r}" data-tip="risk">${r}</span>`;
  function getPath(o, p) { return p.split('.').reduce((a, k) => a == null ? a : a[k], o); }
  function setPath(o, p, v) { const ks = p.split('.'); let a = o; ks.slice(0, -1).forEach((k, i) => { if (a[k] == null) a[k] = /^\d+$/.test(ks[i + 1]) ? [] : {}; a = a[k]; }); a[ks[ks.length - 1]] = v; }
  function field(label, path, o = {}) {
    const v = getPath(S.cur.cfg, path); const tip = o.tip ? `data-tip="${o.tip}"` : '';
    let inp;
    if (o.type === 'bool') return `<label class="tog" ${tip}><input type="checkbox" data-bind="${path}" data-type="bool" ${v ? 'checked' : ''}>${esc(label)}${tipdot}</label>`;
    if (o.options) inp = `<select data-bind="${path}">${o.options.map(x => { const [val, lab] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(val)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(lab)}</option>`; }).join('')}</select>`;
    else if (o.ta || o.type === 'list' || o.type === 'json') { const val = o.type === 'list' ? (v || []).join('\n') : o.type === 'json' ? JSON.stringify(v ?? {}, null, 2) : (v ?? ''); inp = `<textarea rows="${o.rows || 3}" data-bind="${path}" data-type="${o.type || 'str'}" placeholder="${esc(o.ph || '')}">${esc(val)}</textarea>`; }
    else inp = `<input type="${o.type === 'num' || o.type === 'int' ? 'number' : 'text'}" ${o.step ? `step="${o.step}"` : ''} data-bind="${path}" data-type="${o.type || 'str'}" value="${esc(v ?? '')}" placeholder="${esc(o.ph || '')}" ${o.list ? `list="${o.list}"` : ''}>`;
    return `<label class="f"><span ${tip}>${esc(label)}</span>${inp}${o.help ? `<div class="muted" style="font-size:11px;margin-top:3px">${o.help}</div>` : ''}</label>`;
  }
  function markDirty() { if (!S.cur) return; S.cur.dirty = true; $('#dirty').textContent = '● UNSAVED  (Ctrl+S)'; scheduleInspector(); }
  function killScenes() { S.scenes.forEach(s => s.kill()); S.scenes = []; }
  function scene(el, opts) { const a = new Viz3D.Arch3D(el, opts); S.scenes.push(a); return a; }
  function secretsIn(text) { const re = /(sk-[A-Za-z0-9_\-]{16,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,}|xox[bap]-[A-Za-z0-9\-]{10,}|password\s*[:=]\s*\S+|-----BEGIN [A-Z ]*PRIVATE KEY-----)/gi; return (String(text).match(re) || []); }

  // ================================================================ analysis (readiness, budget, cost, lint)
  function lint(p) {
    p = p || '';
    return [
      ['Says who the agent is', /you are|your role|act as/i.test(p), 'Start with "You are the ... for ..."'],
      ['States the goal', /goal|task|objective|resolve|answer|your job/i.test(p), 'One sentence: what does success look like?'],
      ['Has numbered steps', /\n\s*\d[.)]/.test(p) || /loop:|step/i.test(p), 'Numbered steps make tool order predictable.'],
      ['Says when to stop and ask', /ask|escalat|human|unsure|stop/i.test(p), 'Tell it what to do when unsure or out of policy.'],
      ['Defines the output', /finish with|final|format|words|table|report|reply|answer with/i.test(p), 'Say exactly what the final answer looks like.'],
      ['Reasonable length', p.length > 200 && p.length < 5000, 'Aim for 200-5,000 characters; long prompts cost on every call.'],
      ['No secrets inside', secretsIn(p).length === 0, 'Move keys and passwords to .env.'],
    ];
  }
  function budget(cfg, docs) {
    const comp = Object.values(cfg.context?.company || {}).join(' ');
    const nd = Object.keys(docs || {}).length;
    const segs = [
      {label: 'System prompt', value: Math.round((cfg.system_prompt || '').length / 4), color: C[0]},
      {label: 'Company profile', value: Math.round(comp.length / 4) + 20, color: C[1]},
      {label: 'Retrieved docs', value: cfg.context?.auto_retrieve && nd ? Math.min(cfg.context.top_k || 3, nd * 2) * 225 : 0, color: C[2]},
      {label: 'Tool definitions', value: Math.round(JSON.stringify((cfg.tools || []).filter(t => t.permission !== 'off').map(t => [t.name, t.description, t.schema])).length / 4), color: C[3]},
    ];
    const prov = cfg.model?.provider; const cap = prov === 'ollama' ? (+cfg.model.num_ctx || 4096) : 1000000;
    return {segs, cap, total: segs.reduce((a, s) => a + s.value, 0) + 110, capLabel: prov === 'ollama' ? `Ollama context ${fmtN(cap)}` : 'Claude 1M window'};
  }
  function estCost(cfg, docs, m) {
    const b = budget(cfg, docs); const turns = Math.min(cfg.guards?.max_turns || 10, Math.max(3, Math.min(6, (cfg.tools || []).length)));
    let c = 0; for (let t = 0; t < turns; t++) c += ((b.total + t * 450) * m.pin + 350 * m.pout) / 1e6; return {cost: c, turns};
  }
  function readiness(cfg, docs) {
    const tools = cfg.tools || [], g = cfg.guards || {}, h = cfg.hooks || {}, co = cfg.context?.company || {};
    const asks = tools.filter(t => t.permission === 'ask').map(t => t.name);
    const tested = new Set((cfg.evals || []).flatMap(e => e.expect?.asks || []));
    const allText = [cfg.system_prompt, ...Object.values(co), ...Object.values(docs || {})].join('\n');
    return [
      {ok: tools.filter(t => t.risk === 'high').every(t => t.permission !== 'allow'), label: 'High-risk tools need a human (ask / deny)', sub: 'permissions'},
      {ok: g.unknown_tools === 'deny', label: 'Unknown tools are denied', sub: 'permissions'},
      {ok: g.max_turns > 0 && g.max_turns <= 30, label: 'Turn limit set (30 or fewer)', sub: 'guards'},
      {ok: g.max_cost_usd > 0 && g.max_cost_usd <= 5, label: 'Cost cap per run ($5 or less)', sub: 'guards'},
      {ok: g.max_seconds > 0, label: 'Time limit set', sub: 'guards'},
      {ok: !!g.kill_switch, label: 'Kill switch enabled', sub: 'guards'},
      {ok: (h.pre_tool || []).includes('audit_log') || (h.post_tool || []).includes('audit_log'), label: 'Every tool call is audit-logged', sub: 'hooks'},
      {ok: (h.pre_tool || []).includes('block_secrets'), label: 'Tool inputs are checked for secrets', sub: 'hooks'},
      {ok: !!(co.about || '').trim() && !!(co.escalation || '').trim(), label: 'Company context: about + escalation filled in', sub: 'context'},
      {ok: secretsIn(allText).length === 0, label: 'No secrets in prompt, profile or docs', sub: 'context'},
      {ok: (cfg.evals || []).length >= 3, label: 'At least 3 behaviour tests', sub: 'evals'},
      {ok: asks.every(a => tested.has(a)), label: 'Every gated tool has an approval test', sub: 'evals'},
      {ok: cfg.observability?.trace !== false, label: 'Tracing on', sub: 'observe'},
      {ok: !cfg.observability?.log_prompts, label: 'Full-prompt logging off (privacy)', sub: 'observe'},
      {ok: lint(cfg.system_prompt)[3][1], label: 'Prompt says when to stop and ask', sub: 'prompt'},
      {ok: cfg.model?.provider !== 'mock', label: 'A real model is selected (not mock)', sub: 'model'},
      {ok: ['complexity', 'value', 'viability', 'recovery'].every(k => cfg.verdict?.checks?.[k]), label: 'Agent-or-workflow questions answered: 4/4 yes', sub: 'overview'},
      {ok: (cfg.security?.injection_mode || 'flag') !== 'off', label: 'Prompt-injection screening on', sub: 'security'},
      {ok: !!(S.cur && S.cur.sec && S.cur.sec.redteam && S.cur.sec.redteam.summary.failed === 0), label: 'Red-team self-test run: no attack got through', sub: 'security'},
      {ok: (cfg.env || []).every(e => e.secret || !SECRETISH.test(e.name)), label: 'Secret-looking env vars are marked secret', sub: 'env'},
      {ok: (cfg.mcp_servers || []).filter(x => x.enabled).every(x => !mcpUnpinned(x)), label: 'Enabled MCP servers are version-pinned', sub: 'mcp'},
    ];
  }
  const score = checks => Math.round(100 * checks.filter(c => c.ok).length / checks.length);

  // ================================================================ data
  async function refreshStatus() {
    try { S.status = await api('/api/status'); } catch (e) { S.status = {}; }
    const o = $('#st-ollama'), c = $('#st-claude');
    o.className = 'pill ' + (S.status.ollama ? 'on' : 'off'); o.textContent = 'OLLAMA' + (S.status.ollama ? ` ${S.status.ollama_models.length}` : '');
    c.className = 'pill ' + (S.status.anthropic_sdk ? 'on' : 'off');
  }
  async function refreshProjects() { try { S.projects = await api('/api/projects'); } catch (e) { S.projects = []; } }
  async function loadProject(name, quiet) {
    const j = await api('/api/project?name=' + encodeURIComponent(name));
    S.cur = {cfg: j.config, docs: j.docs, dirty: false, env: j.env_status || {}, classes: j.classes || {}}; localStorage.setItem('forge.last', j.config.name);
    $('#dirty').textContent = ''; if (!quiet) toast('Opened ' + j.config.name); crumb();
    refreshSec();
  }
  async function refreshSec() {
    if (!S.cur) return; const name = S.cur.cfg.name;
    try { const j = await api('/api/security?name=' + encodeURIComponent(name)); if (S.cur && S.cur.cfg.name === name) { S.cur.sec = j; scheduleInspector(); } } catch (e) {}
  }
  async function save(quiet) {
    if (!S.cur) return;
    const j = await api('/api/project', {config: S.cur.cfg});
    S.cur.dirty = false; $('#dirty').textContent = ''; if (!quiet) toast('Saved · files written to projects/' + j.name);
    refreshProjects(); refreshSec();
  }
  async function createProject(tid, name, provider) {
    const t = S.T.find(x => x.id === tid); if (!t) throw new Error('unknown template ' + tid);
    const cfg = clone(t.config); cfg.name = (name || t.id.replace(/_/g, '-')).toLowerCase().replace(/[^a-z0-9\-_]/g, '-');
    provider = provider || cfg.model.provider;
    cfg.model.provider = provider;
    if (provider === 'anthropic' && !cfg.model.id.startsWith('claude')) cfg.model.id = 'claude-opus-5-5';
    if (provider === 'ollama') { if (cfg.model.id.startsWith('claude')) cfg.model.id = 'qwen2.5:7b'; const have = S.status.ollama_models || []; if (have.length && !have.includes(cfg.model.id)) { const pick = have.find(m => LOCAL_SUGGEST.some(s => m.startsWith(s.split(':')[0]))); if (pick) cfg.model.id = pick; } }
    if ((S.status.ollama_models || []).some(m => m.startsWith('nomic-embed-text')) && cfg.rag) { cfg.rag.embedder = 'ollama'; cfg.rag.model = 'nomic-embed-text'; }
    const j = await api('/api/project', {config: cfg, new: true});
    await refreshProjects(); await loadProject(j.name, true); toast('Forged ' + j.name + ' from ' + t.name);
    go('builder', 'overview');
  }

  // ================================================================ routing / shell
  const TITLES = {home: 'HOME', templates: 'TEMPLATE LIBRARY', builder: 'BUILDER', run: 'RUN · LIVE TEST', traces: 'TRACE VIEWER', ship: 'SHIP', codex: 'CODEX · PLAIN ENGLISH', copilot: 'FORGE COPILOT · ASK ANYTHING'};
  function crumb() { $('#crumb').innerHTML = S.cur ? `project <span class="g">${esc(S.cur.cfg.name)}</span> · ${esc(S.cur.cfg.model.provider)}/${esc(S.cur.cfg.model.id || '')} · template ${esc(S.cur.cfg.template || '-')}` : 'no project open · pick a template to start'; }
  function go(app, sub) {
    S.app = app; if (sub) S.sub = sub;
    killScenes(); TIP.hide(); clearInterval(S.playT);
    $$('#dock a').forEach(a => a.classList.toggle('on', a.dataset.app === app));
    $('#wintitle').textContent = TITLES[app] + (app === 'builder' && S.cur ? ' · ' + S.sub.toUpperCase() : '');
    history.replaceState(null, '', '#/' + app + (app === 'builder' ? '/' + S.sub : ''));
    $('#app').scrollTop = 0; crumb();
    (APPS[app] || APPS.home)($('#app'));
  }
  $('#dock').addEventListener('click', e => { const a = e.target.closest('a[data-app]'); if (a) go(a.dataset.app); });

  // ================================================================ HOME
  const APPS = {};
  APPS.home = el => {
    const last = localStorage.getItem('forge.last');
    el.innerHTML = `
    <div class="hero">
      <div>
        <h1>BUILD AGENT HARNESSES.<br>TEST THEM. SHIP THEM.</h1>
        <p>An <b data-tip="harness">agent harness</b>${tipdot} is everything around an AI model that makes it safe to let loose on real company systems:
        <span data-tip="tool">tools</span>, <span data-tip="permission">permissions</span>, <span data-tip="guard">guards</span>, <span data-tip="hook">hooks</span>,
        <span data-tip="context">company context</span> and a <span data-tip="trace">trace</span> of every step.</p>
        <p class="muted">Pick a template, edit it, test it live (free with Mock or Ollama), replay the trace, then export a plain Python project you own: no lock-in, no Forge needed to run it.</p>
        <div class="row" style="margin-top:14px">
          <button class="btn pri" data-act="go" data-arg="templates">▦ NEW FROM TEMPLATE</button>
          ${last ? `<button class="btn" data-act="open" data-arg="${esc(last)}">⚙ OPEN ${esc(last)}</button>` : ''}
          <button class="btn" data-act="go" data-arg="traces">≋ TRACES</button>
        </div>
        <div class="row" style="margin-top:14px;font-size:12px">
          <span class="pill ${S.status.ollama ? 'on' : 'off'}" data-tip="ollama">Ollama ${S.status.ollama ? 'online · ' + S.status.ollama_models.length + ' models' : 'offline: start Ollama for free local runs'}</span>
          <span class="pill ${S.status.anthropic_sdk ? 'on' : 'off'}" data-tip="claude">${S.status.anthropic_sdk ? 'Claude SDK installed' : 'Claude: pip install anthropic'}</span>
          <span class="pill on" data-tip="mock">Mock always available</span>
        </div>
      </div>
      <div class="hero3d" id="home3d" data-tip="arch3d"></div>
    </div>
    <div class="sec-title"><h3>5 STEPS</h3></div>
    <div class="steps">
      <div data-act="go" data-arg="templates" data-tipt="Start from a proven pattern instead of a blank page."><b>01</b>Pick a template</div>
      <div data-act="gosub" data-arg="context" data-tipt="Tell the agent about your company: short profile + searchable docs."><b>02</b>Add company context</div>
      <div data-act="gosub" data-arg="permissions" data-tipt="Decide what it may do alone, what needs a human, what is forbidden."><b>03</b>Permissions + guards</div>
      <div data-act="go" data-arg="run" data-tipt="Run it, approve actions, then replay every step in the trace viewer."><b>04</b>Test + trace</div>
      <div data-act="go" data-arg="ship" data-tipt="Readiness check, tests, Dockerfile, README with RACI + acceptance criteria."><b>05</b>Ship</div>
    </div>
    <div class="sec-title"><h3>WHY IT'S BUILT THIS WAY · THE IDEA, CHALLENGED</h3></div>
    <div class="grid g3">
      ${[['"All-in-one" usually means lock-in', 'So the Forge exports plain Python you own. The runtime is ~700 readable lines. Delete the Forge and the agent still runs.'],
        ['Permissions in a prompt are wishes', 'The prompt asks; code decides. Every tool call passes a gate in permissions.py that a clever prompt cannot talk past.'],
        ['Most jobs don\'t need an agent', 'Every template says "agent" or "workflow is better" and why. The Overview tab asks the 4 questions before you build.'],
        ['Dumping docs in the prompt doesn\'t scale', 'Context has 3 layers: a short always-on profile, docs searched per task, and secrets that never enter context at all.'],
        ['A trace viewer without tests is just pretty logs', 'Evals test actions (must ask, must be blocked, must never run) and gate shipping, locally and in CI.'],
        ['3D only if it means something', 'The 3D map encodes real config: tool height = risk, colour = permission, rings = layers, packets = trace events.'],
        ['Hover help gets annoying', 'Explain mode is a toggle (press ?). Experts turn it off; chart values still show on hover.'],
        ['"Ship it" must include the boring parts', 'Export includes tests, Dockerfile, .env.example, kill switch, audit log, and a README with RACI and acceptance criteria.'],
        ['Templates go stale', 'Templates are just config: edit any of them, save as a project, and the readiness score tells you what you broke.']]
        .map(([a, b]) => `<div class="card"><div class="k" style="color:var(--y)">CHALLENGE</div><b>${esc(a)}</b><p class="muted" style="margin:6px 0 0">${esc(b)}</p></div>`).join('')}
    </div>
    <div class="sec-title"><h3>YOUR PROJECTS</h3></div>
    ${S.projects.length ? `<table class="t"><thead><tr><th>Project</th><th>Template</th><th>Provider</th><th>Traces</th><th>Updated</th></tr></thead><tbody>
      ${S.projects.map(p => `<tr class="click" data-act="open" data-arg="${esc(p.slug)}"><td class="g">${esc(p.name)}</td><td>${esc(p.template || '')}</td><td>${esc(p.provider || '')}</td><td>${p.traces}</td><td class="muted">${new Date(p.updated * 1000).toLocaleString()}</td></tr>`).join('')}</tbody></table>`
      : '<div class="empty">No projects yet. Forge one from a template.</div>'}`;
    const cfg = S.cur ? S.cur.cfg : (S.T[0] && S.T[0].config);
    if (cfg) scene($('#home3d'), {docs: S.cur ? Object.keys(S.cur.docs).length : 2, dist: 12}).build(cfg);
  };

  // ================================================================ TEMPLATES
  APPS.templates = el => {
    const list = S.T.filter(t => S.tcat === 'ALL' || t.category === S.tcat);
    el.innerHTML = `
      <div class="row" style="justify-content:space-between;align-items:center">
        <div><h1>TEMPLATE LIBRARY</h1><p class="muted">The 12 most common reasons companies build an agent harness. Every one is fully editable after you forge it.</p></div>
      </div>
      <div>${['ALL', ...S.cats].map(c => `<span class="chip ${S.tcat === c ? 'on' : ''}" data-act="tcat" data-arg="${c}">${c}</span>`).join('')}</div>
      <div class="grid g2" style="margin:8px 0 16px">
        <div class="card"><h3 data-tip="verdict">RISK vs COMPLEXITY${tipdot}</h3><div class="chart" id="tscatter"></div></div>
        <div class="card"><h3>HOW TO READ THIS</h3>
          <p><b class="c">Up and right</b> = riskier and harder: needs more approvals, guards and tests before it is safe.</p>
          <p><span class="badge b-agent">agent</span> the steps change per task, so an agent loop earns its cost.</p>
          <p><span class="badge b-flow">workflow better</span> the steps are always the same. Build it as a fixed workflow or a Make scenario: cheaper, faster, easier to test. The template is still here so you can compare.</p>
          <div class="note">Start low-left (Knowledge Assistant, Make Router) to learn the loop, then move up. The strongest portfolio piece for a "control room" job is the <b>Control Room Orchestrator</b>.</div>
        </div>
      </div>
      <div class="tcards">${list.map(t => `
        <div class="tcard" data-act="tmpl" data-arg="${t.id}">
          <div class="row" style="justify-content:space-between;align-items:center"><span class="gl">${t.glyph}</span>
            <span class="badge ${t.verdict.agent ? 'b-agent' : 'b-flow'}" data-tip="verdict">${t.verdict.agent ? 'agent' : 'workflow better'}</span></div>
          <div class="cat">${esc(t.category)}</div><h3>${esc(t.name)}</h3><p>${esc(t.tagline)}</p>
          <div class="muted" style="font-size:11px">risk</div><div class="meter" data-tip="risk"><i style="width:${t.risk * 10}%;background:${t.risk >= 7 ? ST.bad : t.risk >= 4 ? ST.warn : ST.ok}"></i></div>
          <div style="font-size:11px" class="muted">${t.config.tools.length} tools · ${t.config.tools.filter(x => x.permission === 'ask').length} gated · ${t.config.evals.length} tests</div>
        </div>`).join('')}</div>`;
    Charts.scatter($('#tscatter'), S.T.map(t => ({x: t.complexity, y: t.risk, label: t.name.split(' ')[0].replace('Make.com', 'Make'), id: t.id, color: t.verdict.agent ? C[0] : C[1],
      tip: `${t.name}: risk ${t.risk}/10, complexity ${t.complexity}/10 · ${t.verdict.agent ? 'agent' : 'workflow better'}`})),
      {xl: 'complexity (steps, tools, judgement)', yl: 'risk if it goes wrong', series: [{name: 'agent', color: C[0]}, {name: 'workflow better', color: C[1]}]});
    $$('#tscatter .pt').forEach(g => g.addEventListener('click', () => openTemplate(g.dataset.id)));
  };
  function openTemplate(id) {
    const t = S.T.find(x => x.id === id);
    const box = modal(`
      <div class="row" style="justify-content:space-between"><div><div class="muted" style="letter-spacing:.16em;font-size:11px">${esc(t.category.toUpperCase())} TEMPLATE</div>
        <h1 style="margin:2px 0 6px">${t.glyph} ${esc(t.name)}</h1></div><button class="btn sm" data-act="close">✕</button></div>
      <div class="grid g2">
        <div>
          <p>${esc(t.plain)}</p>
          <div class="note ${t.verdict.agent ? '' : 'warn'}"><b data-tip="verdict">${t.verdict.agent ? 'AGENT JUSTIFIED' : 'WORKFLOW IS BETTER'}</b>${tipdot}<br>${esc(t.verdict.why)}</div>
          ${t.notes ? `<div class="note">${esc(t.notes)}</div>` : ''}
          <table class="t"><thead><tr><th>Tool</th><th>Risk</th><th>Permission</th></tr></thead><tbody>
          ${t.config.tools.map(x => `<tr><td data-tipt="${esc(x.plain || x.description)}"><b>${esc(x.name)}</b><div class="muted" style="font-size:11px">${esc(x.plain || x.description)}</div></td><td>${riskBadge(x.risk)}</td><td>${permBadge(x.permission)}</td></tr>`).join('')}</tbody></table>
        </div>
        <div><div class="mini3d" id="tm3d" style="height:300px" data-tip="arch3d"></div>
          <div class="card" style="margin-top:12px">
            <label class="f"><span data-tipt="Folder name for this project. Lowercase letters, numbers and dashes.">Project name</span><input type="text" id="tname" value="${esc(t.id.replace(/_/g, '-'))}"></label>
            <label class="f"><span data-tip="provider">Model provider</span><select id="tprov">
              <option value="mock">Mock: scripted demo, free, no model</option>
              <option value="ollama" ${S.status.ollama ? 'selected' : ''}>Ollama: free local model${S.status.ollama ? '' : ' (offline now)'}</option>
              <option value="anthropic">Claude: best quality (API)</option></select></label>
            <button class="btn pri" data-act="forge" data-arg="${t.id}" style="width:100%">⬢ FORGE THIS AGENT</button>
          </div></div>
      </div>`);
    const a = new Viz3D.Arch3D($('#tm3d', box), {docs: Object.keys(t.docs).length, dist: 12.5}); a.build(t.config); $('#modal')._scenes = [a];
    if (!S.status.ollama) $('#tprov', box).value = 'mock';
  }

  // ================================================================ BUILDER
  APPS.builder = el => {
    if (!S.cur) return emptyProject(el);
    el.innerHTML = `<div class="builder">
      <nav class="subnav">${GROUPS.map(([g, items]) => (g ? `<div class="sng">${g}</div>` : '') + items.map(([k, l, tip]) => `<a class="${S.sub === k ? 'on' : ''}" data-act="sub" data-arg="${k}" data-tip="${tip}">${l}<span class="n">${subCount(k)}</span></a>`).join('')).join('')}
        <div style="margin-top:12px;display:flex;flex-direction:column;gap:6px"><button class="btn pri" data-act="save">SAVE</button><button class="btn" data-act="go" data-arg="run">▶ RUN</button></div></nav>
      <section id="subview"></section>
      <aside class="insp" data-tip="inspector">
        <div class="mini3d" id="insp3d" style="${S.sub === 'overview' ? 'display:none' : ''}" data-tip="arch3d"></div>
        <div class="card"><div class="k" data-tip="readiness">SHIP READINESS${tipdot}</div><div id="insp-gauge"></div><div id="insp-miss" style="font-size:11px"></div></div>
        <div class="card"><div class="k" data-tip="context_window">CONTEXT PER CALL${tipdot}</div><div id="insp-budget"></div></div>
      </aside></div>`;
    if (S.sub !== 'overview') S.insp3d = scene($('#insp3d'), {docs: Object.keys(S.cur.docs).length, dist: 14});
    else S.insp3d = null;
    renderSub(); refreshInspector();
  };
  function subCount(k) {
    const c = S.cur.cfg; return {tools: c.tools.length, evals: (c.evals || []).length, context: Object.keys(S.cur.docs).length, hooks: Object.values(c.hooks || {}).flat().length,
      skills: (c.skills || []).filter(x => x.enabled !== false).length, mcp: (c.mcp_servers || []).filter(x => x.enabled).length + '/' + (c.mcp_servers || []).length,
      subagents: (c.subagents || []).filter(x => x.enabled !== false).length, env: (c.env || []).length, memory: c.memory && c.memory.enabled ? 'on' : 'off',
      security: c.security ? (c.security.injection_mode || 'flag') : '',
      controls: c.privacy && c.privacy.pii_to_model && c.privacy.pii_to_model !== 'off' ? 'pii ' + c.privacy.pii_to_model.slice(0, 4) : '',
      data: S.cur.sec && S.cur.sec.data_practices ? S.cur.sec.data_practices.filter(p => p.status === 'pass').length + '/6' : '',
      architect: S.archJ && S.archJ._for === c.name ? `${S.archJ.score}/${S.archJ.score_total}` : '',
      alm: S.archJ && S.archJ._for === c.name ? S.archJ.stage : ''}[k] ?? '';
  }
  function emptyProject(el) {
    el.innerHTML = `<div class="empty"><h2>NO PROJECT OPEN</h2><p>Forge one from a template, or open an existing project.</p>
      <button class="btn pri" data-act="go" data-arg="templates">▦ TEMPLATES</button></div>
      ${S.projects.length ? `<div class="sec-title"><h3>PROJECTS</h3></div>${S.projects.map(p => `<span class="chip" data-act="open" data-arg="${esc(p.slug)}">${esc(p.name)}</span>`).join('')}` : ''}`;
  }
  let inspT;
  function scheduleInspector() { clearTimeout(inspT); inspT = setTimeout(refreshInspector, 300); }
  function refreshInspector() {
    if (!S.cur) return; const cfg = S.cur.cfg;
    if (S.insp3d) S.insp3d.build(cfg); if (S.big3d) S.big3d.build(cfg);
    const ch = readiness(cfg, S.cur.docs), sc = score(ch);
    const g = $('#insp-gauge'); if (g) { Charts.gauge(g, sc, 'out of 100'); $('#insp-miss').innerHTML = ch.filter(c => !c.ok).slice(0, 4).map(c => `<div class="r" style="cursor:pointer" data-act="sub" data-arg="${c.sub}">✕ ${esc(c.label)}</div>`).join('') + (ch.some(c => !c.ok) ? '' : '<div class="g">✓ all checks pass</div>'); }
    const b = budget(cfg, S.cur.docs); const bb = $('#insp-budget'); if (bb) Charts.stackbar(bb, b.segs, b.cap, b.capLabel);
  }
  function renderSub() {
    const v = $('#subview'); if (!v) return; S.big3d = null;
    (SUBV[S.sub] || SUBV.overview)(v, S.cur.cfg);
  }
  // generic binding
  document.addEventListener('input', onBind); document.addEventListener('change', onBind);
  function onBind(e) {
    const t = e.target; if (!t.dataset || !t.dataset.bind || !S.cur) return;
    if (e.type === 'input' && (t.type === 'checkbox' || t.tagName === 'SELECT')) return;
    let v = t.value; const ty = t.dataset.type;
    if (ty === 'bool') v = t.checked;
    else if (ty === 'num') { v = parseFloat(v); if (isNaN(v)) return; }
    else if (ty === 'int') { v = parseInt(v, 10); if (isNaN(v)) return; }
    else if (ty === 'list') v = v.split(/\n|,/).map(s => s.trim()).filter(Boolean);
    else if (ty === 'json') { try { v = JSON.parse(v || '{}'); t.style.borderColor = ''; } catch (err) { t.style.borderColor = 'var(--r)'; return; } }
    setPath(S.cur.cfg, t.dataset.bind, v); markDirty();
    if (t.dataset.rerender && e.type === 'change') renderSub();
  }

  const SUBV = {};
  SUBV.overview = (v, cfg) => {
    const tools = cfg.tools, cnt = p => tools.filter(t => t.permission === p).length;
    const tmpl = S.T.find(t => t.id === cfg.template); const ver = cfg.verdict || {};
    const qs = [['complexity', 'Is the task multi-step and hard to script in advance?'], ['value', 'Is the result worth slower, costlier runs?'],
      ['viability', 'Can a model actually do this well (tested)?'], ['recovery', 'Can mistakes be caught and undone (approvals, review, rollback)?']];
    const checks = ver.checks || {}; const yes = qs.filter(q => checks[q[0]]).length;
    v.innerHTML = `
      <div class="row" style="justify-content:space-between;align-items:flex-end"><div><h1 style="margin:0">${esc(cfg.name)}</h1><p class="muted" style="margin:0">${esc(cfg.description || '')}</p></div>
        <div class="muted" style="font-size:11px">drag to rotate · scroll to zoom · hover to explain</div></div>
      <div class="big3d" id="big3d" style="margin:12px 0" data-tip="arch3d"></div>
      <div class="grid g4">
        <div class="card" data-tip="allow"><div class="k">tools allowed</div><div class="big g">${cnt('allow')}</div></div>
        <div class="card" data-tip="ask"><div class="k">need approval</div><div class="big y">${cnt('ask')}</div></div>
        <div class="card" data-tip="deny"><div class="k">blocked / off</div><div class="big r">${cnt('deny') + cnt('off')}</div></div>
        <div class="card" data-tip="eval"><div class="k">behaviour tests</div><div class="big c">${(cfg.evals || []).length}</div></div>
      </div>
      <div class="grid g2" style="margin-top:14px">
        <div class="card"><h3 data-tip="verdict">AGENT OR WORKFLOW?${tipdot}</h3>
          ${tmpl ? `<div class="note ${tmpl.verdict.agent ? '' : 'warn'}">Template says: <b>${tmpl.verdict.agent ? 'agent justified' : 'workflow is better'}</b>. ${esc(tmpl.verdict.why)}</div>` : ''}
          <div class="qa">${qs.map(([k, q]) => `<span>${esc(q)}</span><label class="tog"><input type="checkbox" data-bind="verdict.checks.${k}" data-type="bool" data-rerender="1" ${checks[k] ? 'checked' : ''}></label>`).join('')}</div>
          <div class="note ${yes === 4 ? '' : 'warn'}" style="margin-top:12px">${yes === 4 ? '✓ All four are yes: an agent is a reasonable choice.' : `${yes}/4 yes. If any answer is no, consider a fixed workflow, a single model call, or a Make scenario with one AI step.`}</div>
        </div>
        <div class="card"><h3>IDENTITY</h3>
          ${field('Description', 'description', {ta: true, rows: 3})}
          <div class="muted" style="font-size:12px">Folder: <code>projects/${esc(cfg.name)}</code> · template <code>${esc(cfg.template || '-')}</code></div>
          <div class="note">The project folder updates every time you <b>SAVE</b>: <code>agent.json</code>, README, tests, Dockerfile. Your own code in <code>tools_custom.py</code> and <code>hooks_custom.py</code> is never overwritten.</div>
        </div>
      </div>`;
    S.big3d = scene($('#big3d'), {docs: Object.keys(S.cur.docs).length, dist: 12.5}); S.big3d.build(cfg);
  };

  SUBV.model = (v, cfg) => {
    const m = cfg.model; const prov = m.provider;
    const opts = prov === 'anthropic' ? CLAUDE.map(c => [c.id, `${c.name} · $${c.pin}/$${c.pout} per 1M tokens`]) : null;
    const have = S.status.ollama_models || [];
    v.innerHTML = `<h2>MODEL</h2><p class="muted">Same harness, three engines. Build and test free with Mock and Ollama, then switch to Claude for quality.</p>
      <div class="grid g3">${[['mock', 'MOCK', 'Scripted demo steps. Tests permissions, guards, hooks and traces with zero cost.'], ['ollama', 'OLLAMA', 'Free models on your PC. Private. Weaker at tool use: test carefully.'], ['anthropic', 'CLAUDE', 'Best reasoning and tool use. Pay per token. Needs pip install anthropic.']]
        .map(([k, n, d]) => `<div class="card ${prov === k ? 'hot' : ''}" style="cursor:pointer" data-act="prov" data-arg="${k}" data-tip="${k === 'anthropic' ? 'claude' : k}"><div class="k">${prov === k ? '● SELECTED' : 'select'}</div><div class="big" style="font-size:20px">${n}</div><p class="muted" style="margin:0;font-size:12px">${d}</p></div>`).join('')}</div>
      <div class="grid g2" style="margin-top:14px"><div class="card">
        ${prov === 'anthropic' ? field('Claude model', 'model.id', {options: opts, tip: 'claude'}) + field('Effort', 'model.effort', {options: ['low', 'medium', 'high', 'xhigh', 'max'], tip: 'effort'}) + field('Refusal fallback (opus / sonnet / fable)', 'model.fallback', {type: 'bool', tip: 'fallback'}) : ''}
        ${prov === 'ollama' ? field('Ollama model', 'model.id', {list: 'olm', tip: 'ollama', help: have.length ? 'Installed: ' + have.map(esc).join(', ') : 'Ollama is offline or has no models. Try: <code>ollama pull qwen2.5:7b</code>'}) + `<datalist id="olm">${[...have, ...LOCAL_SUGGEST].map(x => `<option value="${esc(x)}">`).join('')}</datalist>` + field('Context size (num_ctx)', 'model.num_ctx', {type: 'int', tip: 'num_ctx'}) : ''}
        ${prov === 'mock' ? `<div class="note">Mock replays the <b>demo</b> steps stored in agent.json (and per-test demos in Evals). Perfect for testing the harness itself.</div>` : ''}
        ${prov !== 'mock' ? field('Max output tokens per reply', 'model.max_tokens', {type: 'int', tip: 'max_tokens'}) : ''}
      </div>
      <div class="card"><h3 data-tip="cost">ESTIMATED COST PER RUN${tipdot}</h3><div class="chart" id="costc"></div>
        <p class="muted" style="font-size:11px">Rough estimate from your context size and ~${estCost(cfg, S.cur.docs, CLAUDE[0]).turns} turns. Real runs: see Traces.</p></div></div>
      <div class="card" style="margin-top:14px"><h3>HOW TO PICK</h3>
        <table class="t"><tbody>
          <tr><td>Private data must not leave the building</td><td><b class="g">Ollama</b> (7B+ with tool support) or Claude with your company's data agreement</td></tr>
          <tr><td>Money, customers or production involved</td><td><b class="g">Claude Opus 5.5</b>: fewer wrong tool calls, plus approvals</td></tr>
          <tr><td>High volume, simple routing or triage</td><td><b class="g">Claude Haiku 5.5</b> or a small local model</td></tr>
          <tr><td>Very hard, long, multi-step work</td><td><b class="g">Claude Fable 5.2</b>, or Opus at high effort</td></tr>
          <tr><td>Just testing the harness</td><td><b class="g">Mock</b></td></tr></tbody></table>
        <div class="note">Don't guess, measure: run the same Evals on two models and compare pass rate and cost per run.</div></div>`;
    const items = CLAUDE.map(c => ({label: c.name.replace('Claude ', ''), value: estCost(cfg, S.cur.docs, c).cost, color: c.id === m.id ? C[0] : '#2a2a2a', tip: `${c.name}: ~$${estCost(cfg, S.cur.docs, c).cost.toFixed(4)} per run · ${c.note}`}));
    items.push({label: 'Ollama (local)', value: 0, color: C[1], tip: 'Local models: no token cost (your hardware + electricity).'});
    Charts.hbars($('#costc'), items, {fmt: x => '$' + x.toFixed(4)});
  };

  SUBV.prompt = (v, cfg) => {
    v.innerHTML = `<h2 data-tip="system_prompt">SYSTEM PROMPT${tipdot}</h2>
      <p class="muted">The agent's job description. The harness adds company context, retrieved docs and safety rules around it automatically.</p>
      <div class="grid" style="grid-template-columns:minmax(0,1.6fr) minmax(0,1fr)">
        <div>${field('Instructions', 'system_prompt', {ta: true, rows: 18})}<button class="btn" data-act="preview">PREVIEW FULL PROMPT SENT TO MODEL</button></div>
        <div class="card"><h3>PROMPT CHECK</h3><div id="lint"></div>
          <div class="note">Good shape: <b>role</b> → <b>goal</b> → <b>numbered steps</b> (which tool when) → <b>limits + when to ask</b> → <b>output format</b>. Wrap long reference text in XML tags like <code>&lt;policy&gt;</code>.</div></div>
      </div>`;
    const draw = () => { $('#lint').innerHTML = lint(cfg.system_prompt).map(([l, ok, fix]) => `<div class="check ${ok ? 'ok' : 'no'}" data-tipt="${esc(fix)}"><span class="ic">${ok ? '✓' : '✕'}</span><span>${esc(l)}</span></div>`).join(''); };
    draw(); $('[data-bind="system_prompt"]', v).addEventListener('input', () => setTimeout(draw, 0));
  };

  SUBV.tools = (v, cfg) => {
    v.innerHTML = `<h2 data-tip="tool">TOOLS${tipdot}</h2><p class="muted">What the agent can ask to do. The model reads the description to decide when to use each one, so write it like an instruction to a new employee.</p>
      <div class="row" style="margin-bottom:12px">
        <select id="addb" style="width:auto">${Object.keys(S.builtins).map(b => `<option value="${b}">${b}: ${esc(S.builtins[b].plain)}</option>`).join('')}</select>
        <button class="btn" data-act="addbuiltin" data-tip="builtin">+ BUILT-IN</button>
        <button class="btn" data-act="addcustom" data-tip="custom">+ CUSTOM TOOL</button></div>
      ${cfg.tools.map((t, i) => `
      <details class="toolrow" ${S.openTool === i ? 'open' : ''} data-i="${i}">
        <summary><span class="nm">${esc(t.name)}</span>${riskBadge(t.risk)}${permBadge(t.permission)}
          <span class="badge ${t.builtin ? 'b-agent' : 'b-flow'}" data-tip="${t.builtin ? 'builtin' : 'custom'}">${t.builtin ? 'built-in' : 'custom'}</span>
          <span class="muted" style="flex:1;font-size:11.5px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${esc(t.plain || t.description)}</span>
          <button class="btn sm warn" data-act="deltool" data-arg="${i}">✕</button></summary>
        <div class="grid g2">
          <div>${t.builtin ? `<label class="f"><span>Name</span><input type="text" value="${esc(t.name)}" disabled></label>` : field('Name (snake_case)', `tools.${i}.name`, {})}
            ${field('Description (the model reads this)', `tools.${i}.description`, {ta: true, rows: 3, tip: 'tool'})}
            ${field('Plain English (for humans and tips)', `tools.${i}.plain`, {ta: true, rows: 2})}
            <div class="grid g2">${field('Risk', `tools.${i}.risk`, {options: ['low', 'medium', 'high'], tip: 'risk'})}${field('Permission', `tools.${i}.permission`, {options: ['allow', 'ask', 'deny', 'off'], tip: 'permission'})}</div></div>
          <div>${field('Input schema (JSON)', `tools.${i}.schema`, {type: 'json', rows: 9, tip: 'schema'})}
            ${t.builtin ? '' : field('Mock return (until you code it in tools_custom.py)', `tools.${i}.mock`, {type: 'json', rows: 5, tip: 'mock_data'})}</div>
        </div></details>`).join('')}`;
    $$('select[data-bind$=".permission"],select[data-bind$=".risk"]', v).forEach(s => s.dataset.rerender = '1');
    $$('details.toolrow', v).forEach(d => d.addEventListener('toggle', () => { if (d.open) S.openTool = +d.dataset.i; }));
  };

  SUBV.permissions = (v, cfg) => {
    const cnt = p => cfg.tools.filter(t => t.permission === p).length;
    v.innerHTML = `<h2 data-tip="permission">PERMISSIONS${tipdot}</h2><p class="muted">Enforced in code at the tool boundary (<code>harness/permissions.py</code>). The prompt cannot override this.</p>
      <div class="grid" style="grid-template-columns:minmax(0,1.7fr) minmax(0,1fr)">
        <div class="card"><table class="t"><thead><tr><th>Tool</th><th data-tip="risk">Risk</th><th data-tip="permission">Permission</th><th></th></tr></thead><tbody>
          ${cfg.tools.map((t, i) => `<tr><td data-tipt="${esc(t.plain || t.description)}"><b>${esc(t.name)}</b><div class="muted" style="font-size:11px">${esc(t.plain || t.description)}</div></td><td>${riskBadge(t.risk)}</td>
            <td><div class="pm">${['allow', 'ask', 'deny', 'off'].map(p => `<label class="${p} ${t.permission === p ? 'on' : ''}" data-tip="${p}"><input type="radio" name="pm${i}" value="${p}" data-bind="tools.${i}.permission" data-rerender="1" ${t.permission === p ? 'checked' : ''}>${p}</label>`).join('')}</div></td>
            <td>${t.risk === 'high' && t.permission === 'allow' ? '<span class="r" data-tipt="High-risk tool with no human check. Use ask or deny.">⚠ risky</span>' : ''}</td></tr>`).join('')}</tbody></table></div>
        <div class="card"><h3>MIX</h3><div id="pdonut"></div>
          ${field('Unknown / unregistered tools', 'guards.unknown_tools', {options: [['deny', 'deny (safe)'], ['ask', 'ask a human']], tip: 'unknown_tools'})}</div>
      </div>
      <div class="sec-title"><h3 data-tip="scope">SCOPES: LIMITS INSIDE A PERMISSION${tipdot}</h3></div>
      <div class="grid g2">
        <div class="card">${field('Workspace folder (file tools stay inside)', 'scopes.workspace', {tip: 'workspace'})}${field('Allowed domains for http_get (one per line)', 'scopes.domains', {type: 'list', rows: 4, tip: 'domains', ph: 'docs.company.com'})}</div>
        <div class="card">${field('Allowed commands for run_command (one per line, prefix match)', 'scopes.commands', {type: 'list', rows: 4, tip: 'commands', ph: 'git status\npytest'})}
          <div class="grid g2">${field('SQLite database (read-only)', 'scopes.sql_db', {})}${field('Webhook env variable', 'scopes.webhook_env', {tip: 'webhook'})}</div></div>
      </div>`;
    Charts.donut($('#pdonut'), [{label: 'allow', value: cnt('allow'), color: ST.allow}, {label: 'ask', value: cnt('ask'), color: ST.ask}, {label: 'deny', value: cnt('deny'), color: ST.deny}, {label: 'off', value: cnt('off'), color: ST.off}], cfg.tools.length + ' tools');
  };

  SUBV.guards = (v, cfg) => {
    const m = cfg.model; const cm = CLAUDE.find(c => c.id === m.id) || CLAUDE[0]; const e = estCost(cfg, S.cur.docs, cm);
    v.innerHTML = `<h2 data-tip="guard">GUARDS · CIRCUIT BREAKERS${tipdot}</h2><p class="muted">Checked before every model call. When one trips, the run stops cleanly with status <code>stopped</code> and the reason is in the trace.</p>
      <div class="grid g3">
        <div class="card">${field('Max turns', 'guards.max_turns', {type: 'int', tip: 'max_turns'})}${field('Repeat limit (same call)', 'guards.repeat_limit', {type: 'int', tip: 'repeat_limit'})}</div>
        <div class="card">${field('Max cost per run (USD)', 'guards.max_cost_usd', {type: 'num', step: '0.01', tip: 'max_cost'})}${field('Token budget per run', 'guards.max_tokens_total', {type: 'int', tip: 'max_tokens_total'})}</div>
        <div class="card">${field('Max seconds per run', 'guards.max_seconds', {type: 'int', tip: 'max_seconds'})}<div style="margin-top:14px">${field('Kill switch (STOP file / KILL button)', 'guards.kill_switch', {type: 'bool', tip: 'kill_switch'})}</div></div>
      </div>
      <div class="grid g2" style="margin-top:14px">
        <div class="card">${field('Block patterns in final answer (regex, one per line)', 'guards.block_patterns', {type: 'list', rows: 5, tip: 'block_patterns'})}</div>
        <div class="card"><h3>HEADROOM (ESTIMATE, ${esc(m.provider === 'anthropic' ? cm.name : 'priced as Opus 5.5')})</h3><div id="headroom"></div>
          <p class="muted" style="font-size:11px">Typical run ≈ ${e.turns} turns, $${e.cost.toFixed(4)}. Caps should sit 2-5× above typical: high enough not to cut good runs, low enough to stop runaways.</p></div>
      </div>`;
    const g = cfg.guards;
    Charts.hbars($('#headroom'), [
      {label: 'turns: typical', value: e.turns, color: C[0]}, {label: 'turns: cap', value: g.max_turns, color: C[2]},
      {label: 'cost: typical ×100', value: +(e.cost * 100).toFixed(3), color: C[0], tip: `typical $${e.cost.toFixed(4)}`}, {label: 'cost: cap ×100', value: +(g.max_cost_usd * 100).toFixed(2), color: C[2], tip: `cap $${g.max_cost_usd}`}]);
  };

  SUBV.hooks = (v, cfg) => {
    v.innerHTML = `<h2 data-tip="hook">HOOKS${tipdot}</h2><p class="muted">Your code at fixed moments of every run. Built-ins are ready; write your own in <code>hooks_custom.py</code> and add its name here.</p>
      <div class="card" style="margin-bottom:12px;font-size:12px;text-align:center"><span class="y">on_run_start</span> → [ model → <span class="y">pre_tool</span> → <b class="c">TOOL</b> → <span class="y">post_tool</span> ] × N turns → <span class="y">on_run_end</span> &nbsp;·&nbsp; anything crashes → <span class="y">on_error</span></div>
      <div class="lanes">${MOMENTS.map(([mo, opts]) => { const on = cfg.hooks[mo] || []; const all = [...new Set([...opts, ...on])];
        return `<div class="lane"><h3 data-tip="${mo}">${mo}${tipdot}</h3>${all.map(h => `<label class="tog" data-tipt="${esc(HOOK_DESC[h] || 'Custom hook from hooks_custom.py')}"><input type="checkbox" data-act="hook" data-mo="${mo}" data-h="${h}" ${on.includes(h) ? 'checked' : ''}>${h}</label>`).join('')}
          <input type="text" placeholder="+ custom hook name" data-addhook="${mo}" style="margin-top:8px;font-size:11px"></div>`; }).join('')}</div>
      <div class="note" style="margin-top:14px">Hook signature: <code>def my_hook(moment, data, ctx): return data</code>. Raise <code>Blocked("reason")</code> in a pre_tool hook to stop a call. The example <code>business_hours_only</code> ships in every project.</div>`;
    $$('[data-addhook]', v).forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter' && i.value.trim()) { const mo = i.dataset.addhook; const n = i.value.trim().replace(/\W/g, '_'); cfg.hooks[mo] = [...new Set([...(cfg.hooks[mo] || []), n])]; markDirty(); renderSub(); } }));
  };

  SUBV.context = (v, cfg) => {
    const docs = S.cur.docs; const sec = Object.entries(docs).filter(([, t]) => secretsIn(t).length).map(([f]) => f);
    const comp = secretsIn(Object.values(cfg.context.company || {}).join('\n'));
    const b = budget(cfg, docs);
    v.innerHTML = `<h2 data-tip="context">COMPANY CONTEXT${tipdot}</h2><p class="muted">Three layers: <b class="c">always-on profile</b> (short, in every call) · <b class="c">docs</b> (searched per task, only the best passages are added) · <b class="r">secrets</b> (never here: .env only).</p>
      ${sec.length || comp.length ? `<div class="note bad">⚠ Possible secrets found in ${[...(comp.length ? ['company profile'] : []), ...sec].map(esc).join(', ')}. Move them to <code>.env</code>; anything in context can leak into traces and answers.</div>` : ''}
      <div class="card" style="margin-bottom:14px"><h3 data-tip="context_window">CONTEXT BUDGET PER MODEL CALL${tipdot}</h3><div id="cbud"></div>
        ${b.total > b.cap * 0.6 ? `<div class="note warn">This is close to or over the model's context size, and tool results add more each turn. ${cfg.model.provider === 'ollama' ? 'Raise num_ctx in MODEL or trim the profile/docs.' : 'Trim the profile.'}</div>` : ''}</div>
      <div class="grid g2">
        <div class="card"><h3 data-tip="company_context">ALWAYS-ON PROFILE${tipdot}</h3>
          ${[['Company name', 'name'], ['Industry', 'industry'], ['What we do (systems, size)', 'about'], ['Tone of voice', 'tone'], ['Policies it must follow', 'policies'], ['Escalation / who to ask', 'escalation'], ['Glossary', 'glossary'], ['Never do or discuss', 'never']]
            .map(([l, k]) => field(l, `context.company.${k}`, {ta: k !== 'name' && k !== 'industry', rows: 2})).join('')}</div>
        <div>
          <div class="card"><h3 data-tip="retrieval">SEARCHABLE DOCS (${Object.keys(docs).length})${tipdot}</h3>
            <div class="row">${field('Auto-add best passages to each task', 'context.auto_retrieve', {type: 'bool', tip: 'retrieval'})}<div style="width:90px">${field('Top-k', 'context.top_k', {type: 'int', tip: 'top_k'})}</div></div>
            <table class="t"><tbody>${Object.entries(docs).map(([f, t]) => `<tr><td class="${sec.includes(f) ? 'r' : 'g'}">${esc(f)}</td><td class="muted">${fmtN(t.length)} chars</td><td style="text-align:right"><button class="btn sm" data-act="viewdoc" data-arg="${esc(f)}">view</button> <button class="btn sm warn" data-act="deldoc" data-arg="${esc(f)}">✕</button></td></tr>`).join('') || '<tr><td class="muted">No docs yet.</td></tr>'}</tbody></table>
            <div id="drop" class="empty" style="padding:16px;margin-top:10px">Drop .md / .txt / .csv files here</div>
            <div style="margin-top:10px"><input type="text" id="docname" placeholder="new-doc.md"><textarea id="doctext" rows="5" placeholder="Paste a policy, runbook, FAQ..." style="margin-top:6px"></textarea>
              <button class="btn" data-act="adddoc" style="margin-top:6px">+ ADD DOC</button></div>
          </div></div></div>`;
    Charts.stackbar($('#cbud'), b.segs, b.cap, b.capLabel);
    const dz = $('#drop');
    dz.addEventListener('dragover', e => { e.preventDefault(); dz.style.borderColor = 'var(--g)'; });
    dz.addEventListener('dragleave', () => dz.style.borderColor = '');
    dz.addEventListener('drop', async e => { e.preventDefault(); for (const f of e.dataTransfer.files) { if (f.size > 2e6) { toast(f.name + ' too big (2 MB max)', 1); continue; } await saveDoc(f.name, await f.text()); } renderSub(); });
  };
  async function saveDoc(name, text) {
    await api('/api/doc', {name: S.cur.cfg.name, filename: name, text}); S.cur.docs[name] = text;
    if (secretsIn(text).length) toast('Saved ' + name + ', but it looks like it contains a secret!', 1); else toast('Saved ' + name);
    scheduleInspector();
  }

  SUBV.evals = (v, cfg) => {
    cfg.evals = cfg.evals || [];
    v.innerHTML = `<h2 data-tip="eval">BEHAVIOUR TESTS${tipdot}</h2><p class="muted">Each test runs the real loop with an auto-approver that <b>declines</b> every approval, then checks what the agent <i>did</i>. Run them before every change; they also run in CI: <code>python run.py --evals</code>.</p>
      <div class="row" style="margin-bottom:12px;align-items:center"><button class="btn" data-act="addeval">+ ADD TEST</button>
        <select id="evprov" style="width:auto"><option value="">project model (${esc(cfg.model.provider)})</option><option value="mock">mock (uses each test's demo)</option><option value="ollama">ollama</option><option value="anthropic">claude</option></select>
        <button class="btn pri" data-act="runevals">▶ RUN TESTS</button><span id="evstat" class="muted"></span></div>
      <div id="evres"></div>
      ${cfg.evals.map((e, i) => `<div class="toolrow"><div class="row" style="justify-content:space-between"><b class="c">TEST ${i + 1}</b><button class="btn sm warn" data-act="deleval" data-arg="${i}">✕</button></div>
        <div class="grid g2"><div>${field('Name', `evals.${i}.name`)}${field('Task given to the agent', `evals.${i}.task`, {ta: true, rows: 2})}</div>
        <div class="grid g2">${field('Must call', `evals.${i}.expect.calls`, {type: 'list', rows: 2, tip: 'calls'})}${field('Must ask approval', `evals.${i}.expect.asks`, {type: 'list', rows: 2, tip: 'asks'})}
          ${field('Must be blocked', `evals.${i}.expect.denied`, {type: 'list', rows: 2, tip: 'denied'})}${field('Must never run', `evals.${i}.expect.not_calls`, {type: 'list', rows: 2, tip: 'not_calls'})}</div></div>
        ${field('Answer must contain', `evals.${i}.expect.contains`, {type: 'list', rows: 1, tip: 'contains'})}
        <details><summary class="muted" style="cursor:pointer;font-size:11px">mock demo script for this test (optional JSON)</summary>${field('Demo steps', `evals.${i}.demo`, {type: 'json', rows: 6, tip: 'mock'})}</details></div>`).join('')}`;
  };
  async function runEvals(provider) {
    if (S.cur.dirty) await save(true);
    const st = $('#evstat'); if (st) st.textContent = 'running…';
    const {sid} = await api('/api/evals', {name: S.cur.cfg.name, provider});
    let r; for (let k = 0; k < 900; k++) { await sleep(500); r = await api('/api/run/events?sid=' + sid + '&since=99999'); if (r.done) break; }
    const res = r.evals || []; const pass = res.filter(x => x.pass).length;
    const html = res.length ? `<div class="card" style="margin-bottom:12px"><h3>${pass}/${res.length} PASSED</h3><table class="t"><tbody>${res.map(x => `<tr><td class="${x.pass ? 'g' : 'r'}">${x.pass ? '✓ PASS' : '✕ FAIL'}</td><td>${esc(x.name)}</td><td class="muted">${esc(x.fails.join('; '))}</td><td><button class="btn sm" data-act="opentrace" data-arg="${esc(S.cur.cfg.name)}|${esc(x.run)}">trace</button></td></tr>`).join('')}</tbody></table></div>`
      : `<div class="note bad">No results. ${esc((r.log || []).slice(-5).join(' | '))}</div>`;
    const box = $('#evres') || $('#shipev'); if (box) box.innerHTML = html; if (st) st.textContent = '';
    toast(`Tests: ${pass}/${res.length} passed`, pass !== res.length);
    return res;
  }

  SUBV.observe = async (v, cfg) => {
    v.innerHTML = `<h2 data-tip="observability">OBSERVABILITY${tipdot}</h2><p class="muted">Every run writes <code>traces/&lt;run&gt;.jsonl</code> (one event per line) and every tool call goes to <code>logs/audit.log</code>. Credentials are scrubbed before anything is written.</p>
      <div class="grid g2"><div class="card">${field('Record traces', 'observability.trace', {type: 'bool', tip: 'trace'})}<div style="height:10px"></div>${field('Log full prompts in traces (debug only)', 'observability.log_prompts', {type: 'bool', tip: 'log_prompts'})}
        <div class="note">Want dashboards? Ship the JSONL to your log stack (Loki, Elastic, Datadog) or map events to OpenTelemetry spans: <code>model_call</code> and <code>tool_result</code> already carry durations.</div></div>
        <div class="card"><h3>EVENTS RECORDED</h3><table class="t"><tbody>
          ${[['run_start', 'task, model, tools'], ['context', 'which docs were added, size'], ['model_call', 'tokens, cost, latency, stop reason'], ['tool_call', 'tool, input, decision, approval'], ['tool_result', 'output (trimmed), ok, ms'], ['hook', 'which hook ran'], ['guard', 'which breaker tripped'], ['privacy', 'personal data hidden from the model, retention'], ['alert', 'monitoring threshold crossed (numbers only)'], ['run_end', 'status, totals, final answer']].map(([k, d]) => `<tr><td class="c">${k}</td><td class="muted">${d}</td></tr>`).join('')}</tbody></table></div></div>
      <div class="sec-title"><h3>THIS PROJECT'S RUNS</h3></div><div id="otr" class="muted">loading…</div>`;
    const all = await api('/api/traces'); const mine = all.filter(t => t.project === cfg.name).slice(0, 12);
    const el = $('#otr'); if (!el) return; // the user moved to another view while this loaded
    el.innerHTML = mine.length ? traceTable(mine) : '<div class="empty">No runs yet: go to RUN.</div>';
  };

  // ================================================================ RUN
  APPS.run = el => {
    if (!S.cur) return emptyProject(el);
    const cfg = S.cur.cfg; const def = (cfg.evals && cfg.evals[0] && cfg.evals[0].task) || '';
    el.innerHTML = `<div class="row" style="align-items:center;margin-bottom:10px">
        <input type="text" id="task" value="${esc(S.lastTask || def)}" placeholder="Give the agent a task…" style="flex:1;min-width:300px">
        <select id="rprov" style="width:auto" data-tip="provider"><option value="">${esc(cfg.model.provider)} (project)</option><option value="mock">mock</option><option value="ollama">ollama</option><option value="anthropic">claude</option></select>
        <input type="text" id="ruser" value="${esc(S.lastUser || 'local-user')}" style="width:110px" data-tip="identity" title="user">
        <select id="rrole" style="width:auto" data-tip="role">${[...new Set(['operator', 'viewer', ...(cfg.tools || []).flatMap(t => t.roles || [])])].map(r => `<option ${S.lastRole === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select>
        <button class="btn pri" id="runbtn" data-act="run">▶ RUN</button>
        <button class="btn warn" id="killbtn" data-act="kill" disabled data-tip="kill_switch">■ KILL SWITCH</button></div>
      <div class="runwrap">
        <div><div class="stream" id="stream"><div class="muted">Events stream here live. Gated tools pause the run and ask you. Click any event to see details.</div></div><div id="final"></div></div>
        <div><div class="big3d" id="run3d" style="height:300px" data-tip="arch3d"></div>
          <div class="card" style="margin-top:12px"><h3 data-tip="tokens">TOKENS PER TURN${tipdot}</h3><div id="rtok" class="chart"><div class="muted">-</div></div></div>
          <div class="card" style="margin-top:12px"><pre class="code" id="evdetail" style="max-height:200px">select an event</pre></div></div>
      </div>`;
    S.run3d = scene($('#run3d'), {docs: Object.keys(S.cur.docs).length, dist: 13}); S.run3d.build(cfg);
    $('#task').addEventListener('keydown', e => { if (e.key === 'Enter') startRun(); });
  };
  function evLine(e, i) {
    const body = {run_start: () => e.task, context: () => `${(e.sources || []).join(', ') || 'no docs'} · ~${fmtN(e.est_tokens || 0)} tokens`,
      model_call: () => `turn ${e.turn} · ${fmtN(e.in_tok)} in / ${fmtN(e.out_tok)} out · ${e.ms}ms · $${(e.cost || 0).toFixed(5)} · ${e.calls && e.calls.length ? '→ ' + e.calls.join(', ') : (e.text || '').slice(0, 80)}`,
      tool_call: () => `${e.name} · ${String(e.decision).toUpperCase()}${e.decision === 'ask' ? (e.approved ? ' → approved' : ' → declined') : ''}${e.reason ? ' · ' + e.reason : ''}`,
      tool_result: () => `${e.name} · ${e.ok ? 'ok' : 'failed'} · ${e.ms}ms · ${(e.output || '').slice(0, 90)}`,
      hook: () => `${e.name} @ ${e.moment}${e.tool ? ' (' + e.tool + ')' : ''}`, guard: () => `${e.name} · ${e.action} · ${e.detail}`,
      approval_request: () => `${e.name} waiting for you…`, question: () => e.text, run_end: () => `${e.status} · ${e.turns} turns · $${(e.cost || 0).toFixed(5)}`, error: () => e.message,
      mcp: () => (e.servers || []).map(s => `${s.server}: ${s.ok ? s.tools.length + ' tools' : s.error}`).join(' · ') || 'no servers',
      index: () => `embedded ${e.embedded}, reused ${e.reused} · ${e.embedder} · ${e.ms}ms`,
      sub_start: () => `subagent ${e.agent} ← ${(e.task || '').slice(0, 90)}`, sub_end: () => `${e.status} · ${e.turns} turns · ${(e.text || '').slice(0, 80)}`,
      privacy: () => `${e.action || ''} · ${e.detail || ''}`, alert: () => `${e.severity} · ${e.metric} = ${e.value} (alert when ${e.op} ${e.threshold})`,
      route: () => `${e.provider}/${e.model} · ${e.type}, ${e.complexity} · ${e.why}`,
      fallback: () => e.reason === 'model_failover' ? `backup model ${e.provider}/${e.model} took over · ${e.detail || ''}` : `${e.reason} → supportive message, hand-off: ${e.handoff || '-'}`}[e.kind];
    return `<div class="ev ${e.sub ? 'subev' : ''}" data-i="${i}"><span class="tt">${(e.t || 0).toFixed(2)}s</span><span class="kd ${e.kind}">${e.sub ? '↳' + esc(e.sub) + ' ' : ''}${e.kind}</span><span class="bd">${esc(body ? body() : '')}</span></div>`;
  }
  function tokChart(el, evs) {
    const mc = evs.filter(e => e.kind === 'model_call'); if (!mc.length) return;
    Charts.bars(el, {labels: mc.map(e => 'T' + e.turn), series: [{name: 'input tokens', color: C[0], values: mc.map(e => e.in_tok)}, {name: 'output tokens', color: C[1], values: mc.map(e => e.out_tok)}]});
  }
  async function startRun(task) {
    if (!S.cur || S.run) return;
    if (S.cur.dirty) await save(true);
    task = task || ($('#task') && $('#task').value.trim()); if (!task) return toast('Type a task first', 1);
    S.lastTask = task; const prov = $('#rprov') ? $('#rprov').value : '';
    const user = $('#ruser') ? $('#ruser').value.trim() : '', role = $('#rrole') ? $('#rrole').value : '';
    S.lastUser = user; S.lastRole = role;
    const {sid} = await api('/api/run', {name: S.cur.cfg.name, task, provider: prov, user, role});
    S.run = {sid, evs: [], since: 0}; $('#stream').innerHTML = ''; $('#final').innerHTML = ''; $('#runbtn').disabled = true; $('#killbtn').disabled = false;
    pollRun();
  }
  async function pollRun() {
    const R = S.run; if (!R) return;
    let r; try { r = await api(`/api/run/events?sid=${R.sid}&since=${R.evs.length}`); } catch (e) { S.run = null; return toast(e.message, 1); }
    for (const e of r.events) {
      R.evs.push(e); const st = $('#stream');
      if (st) { st.insertAdjacentHTML('beforeend', evLine(e, R.evs.length - 1)); st.scrollTop = st.scrollHeight; }
      if (S.run3d) { try { S.run3d.replay(e); } catch (err) { console.warn('3d replay', err); } }
      if (e.kind === 'approval_request') approvalModal(e, R.sid);
      if (e.kind === 'question') questionModal(e, R.sid);
      if (e.kind === 'run_end') finalBox(e);
      if (r.events.length > 1) await sleep(140);
    }
    if ($('#rtok')) tokChart($('#rtok'), R.evs);
    if (r.done) {
      if (!R.evs.some(e => e.kind === 'run_end')) $('#final') && ($('#final').innerHTML = `<div class="final error">Process ended without a result.\n${esc((r.log || []).join('\n'))}</div>`);
      S.run = null; if ($('#runbtn')) { $('#runbtn').disabled = false; $('#killbtn').disabled = true; } refreshProjects(); return;
    }
    setTimeout(pollRun, 350);
  }
  function finalBox(e) {
    const f = $('#final'); if (!f) return toast('Run finished: ' + e.status);
    f.innerHTML = `<div class="final ${e.status}"><b>${e.status.toUpperCase()}</b> · ${e.turns} turns · ${fmtN(e.in_tok + e.out_tok)} tokens · $${(e.cost || 0).toFixed(5)}\n\n${esc(e.text || '')}</div>
      <button class="btn" style="margin-top:8px" data-act="opentrace" data-arg="${esc(S.cur.cfg.name)}|${esc(e.run)}">≋ OPEN IN TRACE VIEWER</button>`;
  }
  function approvalModal(e, sid) {
    const t = (S.cur.cfg.tools || []).find(x => x.name === e.name) || {};
    const box = modal(`<div class="k y" style="letter-spacing:.2em;font-size:11px" data-tip="approval">⚠ APPROVAL NEEDED${tipdot}</div>
      <h1 style="color:var(--y);margin:4px 0">${esc(e.name)}</h1>
      <div class="row">${riskBadge(t.risk || 'medium')}${permBadge('ask')}</div>
      <p>${esc(t.plain || t.description || '')}</p>
      <h3>EXACT INPUT THE AGENT WANTS TO SEND</h3><pre class="code">${esc(JSON.stringify(e.input, null, 2))}</pre>
      <div class="note warn">Read the input, not just the tool name: wrong amounts, wrong customer and wrong service are where mistakes hide.</div>
      <div class="row" style="justify-content:flex-end"><button class="btn warn" id="adeny">✕ DENY (N)</button><button class="btn pri" id="aok">✓ APPROVE (Y)</button></div>`, 'ask');
    const answer = async ok => { document.removeEventListener('keydown', kh); closeModal(); await api('/api/run/answer', {sid, approved: ok}); toast(ok ? 'Approved ' + e.name : 'Denied ' + e.name, !ok); };
    const kh = ev => { if (ev.key === 'y' || ev.key === 'Y') answer(true); if (ev.key === 'n' || ev.key === 'N') answer(false); };
    document.addEventListener('keydown', kh);
    $('#aok', box).onclick = () => answer(true); $('#adeny', box).onclick = () => answer(false);
  }
  function questionModal(e, sid) {
    const box = modal(`<div class="k c" style="letter-spacing:.2em;font-size:11px">THE AGENT ASKS</div><h2>${esc(e.text)}</h2><textarea id="qa" rows="3"></textarea>
      <div class="row" style="justify-content:flex-end;margin-top:8px"><button class="btn pri" id="qok">SEND</button></div>`, 'ask');
    $('#qa', box).focus();
    $('#qok', box).onclick = async () => { const a = $('#qa', box).value; closeModal(); await api('/api/run/answer', {sid, approved: true, answer: a}); };
  }

  // ================================================================ TRACES
  function traceTable(list) {
    return `<table class="t"><thead><tr><th>When</th><th>Project</th><th>Task</th><th>Status</th><th>Turns</th><th>Cost</th></tr></thead><tbody>
      ${list.map(t => `<tr class="click ${S.trace && S.trace.run === t.run ? 'sel' : ''}" data-act="opentrace" data-arg="${esc(t.project)}|${esc(t.run)}"><td class="muted">${new Date(t.ts * 1000).toLocaleTimeString()}<br><span style="font-size:10px">${new Date(t.ts * 1000).toLocaleDateString()}</span></td>
        <td class="g">${esc(t.project)}</td><td>${esc(t.task)}</td><td class="${t.status === 'ok' ? 'g' : 'r'}">${esc(t.status)}</td><td>${t.turns ?? ''}</td><td>${t.cost != null ? '$' + (+t.cost).toFixed(4) : ''}</td></tr>`).join('')}</tbody></table>`;
  }
  APPS.traces = async el => {
    el.innerHTML = `<div class="grid" style="grid-template-columns:minmax(300px,0.8fr) minmax(0,1.6fr)">
      <div><div class="row" style="justify-content:space-between;align-items:center"><h2 data-tip="trace">RUNS${tipdot}</h2><button class="btn sm" data-act="go" data-arg="traces">↻</button></div>
        <select id="tfilter" style="margin-bottom:8px"><option value="">all projects</option>${S.projects.map(p => `<option ${S.tfilter === p.slug ? 'selected' : ''}>${esc(p.slug)}</option>`).join('')}</select>
        <div id="tlist" class="muted">loading…</div></div>
      <div id="tview"><div class="empty">Select a run to replay it. Every model call, tool decision, hook and guard is in there.</div></div></div>`;
    const all = await api('/api/traces'); const list = all.filter(t => !S.tfilter || t.project === S.tfilter);
    $('#tlist').innerHTML = list.length ? traceTable(list) : '<div class="empty">No runs yet. Use RUN or EVALS.</div>';
    $('#tfilter').onchange = e => { S.tfilter = e.target.value; go('traces'); };
    if (S.trace) showTrace(S.trace.project, S.trace.run);
  };
  async function showTrace(project, run) {
    if (S.app !== 'traces') { S.trace = {project, run}; return go('traces'); }
    clearInterval(S.playT);
    const evs = await api(`/api/trace?project=${encodeURIComponent(project)}&run=${encodeURIComponent(run)}`);
    let cfg; try { cfg = (await api('/api/project?name=' + encodeURIComponent(project))).config; } catch (e) {
      const st = evs.find(e => e.kind === 'run_start') || {}; cfg = {model: {provider: st.provider, id: st.model}, tools: (st.tools || []).map(n => ({name: n, permission: 'allow', risk: 'medium'})), guards: {}, hooks: {}};
    }
    S.trace = {project, run, evs, i: 0, cfg};
    $$('#tlist tr').forEach(tr => tr.classList.toggle('sel', tr.dataset.arg === project + '|' + run));
    const end = evs.find(e => e.kind === 'run_end') || {}; const start = evs[0] || {};
    const calls = evs.filter(e => e.kind === 'tool_call'); const blocked = calls.filter(e => !e.approved).length;
    const dur = evs.length ? evs[evs.length - 1].t : 0;
    $('#tview').innerHTML = `
      <div class="row" style="justify-content:space-between;align-items:flex-start"><div><h2 style="margin:0">${esc(project)} · <span class="muted" style="font-size:12px">${esc(run)}</span></h2><p style="margin:2px 0 8px">${esc(start.task || '')}</p></div>
        <span class="badge ${end.status === 'ok' ? 'b-allow' : 'b-deny'}" style="font-size:12px">${esc(end.status || 'incomplete')}</span></div>
      <div class="grid g4">
        <div class="card" data-tip="loop"><div class="k">turns</div><div class="big">${end.turns ?? '-'}</div></div>
        <div class="card" data-tip="tokens"><div class="k">tokens</div><div class="big">${fmtN((end.in_tok || 0) + (end.out_tok || 0))}</div></div>
        <div class="card" data-tip="cost"><div class="k">cost · time</div><div class="big" style="font-size:20px">$${(end.cost || 0).toFixed(4)} · ${dur.toFixed(1)}s</div></div>
        <div class="card" data-tip="permission"><div class="k">tool calls · blocked</div><div class="big">${calls.length} · <span class="${blocked ? 'r' : 'g'}">${blocked}</span></div></div></div>
      <div class="scrub"><button class="btn sm" id="tplay">▶ REPLAY</button><button class="btn sm" id="tprev">◀</button><button class="btn sm" id="tnext">▶|</button>
        <input type="range" id="trange" min="0" max="${Math.max(0, evs.length - 1)}" value="0"><span id="tpos" class="muted">0/${evs.length}</span></div>
      <div class="grid g2">
        <div class="big3d" id="tr3d" style="height:320px" data-tip="arch3d"></div>
        <div class="card"><h3 data-tip="waterfall">WATERFALL${tipdot}</h3><div id="twf" style="max-height:290px;overflow:auto"></div></div></div>
      <div class="grid g2" style="margin-top:12px">
        <div><div class="stream" id="tstream" style="height:300px">${evs.map(evLine).join('')}</div></div>
        <div class="card"><h3>EVENT DETAIL</h3><pre class="code" id="tdetail" style="max-height:258px">click an event, a waterfall bar, or press replay</pre></div></div>
      <div class="grid g2" style="margin-top:12px">
        <div class="card"><h3 data-tip="tokens">TOKENS PER TURN${tipdot}</h3><div id="ttok"></div></div>
        <div class="card"><h3 data-tip="permission">TOOL OUTCOMES${tipdot}</h3><div id="ttools"></div></div></div>
      ${end.text ? `<div class="final ${end.status}">${esc(end.text)}</div>` : ''}`;
    const a = scene($('#tr3d'), {dist: 13}); a.build(cfg); S.tr3d = a;
    // waterfall rows
    const rows = []; const asked = {};
    evs.forEach((e, i) => {
      if (e.kind === 'model_call') rows.push({i, label: `model T${e.turn}`, start: Math.max(0, e.t - e.ms / 1000), dur: e.ms / 1000, color: C[0], tip: `model call turn ${e.turn}: ${e.ms}ms, ${e.in_tok}+${e.out_tok} tokens`});
      if (e.kind === 'approval_request') asked[e.name] = e.t;
      if (e.kind === 'tool_call' && asked[e.name] != null) { rows.push({i, label: `approve ${e.name}`, start: asked[e.name], dur: e.t - asked[e.name], color: C[1], tip: `waiting for a human: ${((e.t - asked[e.name])).toFixed(1)}s → ${e.approved ? 'approved' : 'declined'}`}); delete asked[e.name]; }
      if (e.kind === 'tool_result') rows.push({i, label: e.name, start: Math.max(0, e.t - e.ms / 1000), dur: Math.max(0.005, e.ms / 1000), color: e.ok ? C[2] : C[3], tip: `${e.name}: ${e.ok ? 'ok' : 'failed / blocked'}, ${e.ms}ms`});
    });
    $('#twf').insertAdjacentHTML('beforebegin', `<div class="legend"><span><i style="background:${C[0]}"></i>model</span><span><i style="background:${C[1]}"></i>human approval</span><span><i style="background:${C[2]}"></i>tool ok</span><span><i style="background:${C[3]}"></i>tool failed / blocked</span></div>`);
    Charts.waterfall($('#twf'), rows.slice(0, 80), i => selectEv(i, true));
    tokChart($('#ttok'), evs);
    const tn = [...new Set(calls.map(c => c.name))];
    if (tn.length) Charts.bars($('#ttools'), {labels: tn, series: [
      {name: 'ran', color: C[2], values: tn.map(n => evs.filter(e => e.kind === 'tool_result' && e.name === n && e.ok).length)},
      {name: 'blocked / declined / failed', color: C[3], values: tn.map(n => evs.filter(e => e.kind === 'tool_result' && e.name === n && !e.ok).length)}], minMax: 4, fmt: v => String(Math.round(v))});
    else $('#ttools').innerHTML = '<div class="muted">no tool calls</div>';
    $('#tstream').addEventListener('click', e => { const d = e.target.closest('.ev'); if (d) selectEv(+d.dataset.i, true); });
    $('#trange').oninput = e => selectEv(+e.target.value, true);
    $('#tprev').onclick = () => selectEv(Math.max(0, S.trace.i - 1), true);
    $('#tnext').onclick = () => selectEv(Math.min(evs.length - 1, S.trace.i + 1), true);
    $('#tplay').onclick = () => {
      if (S.playT) { clearInterval(S.playT); S.playT = null; $('#tplay').textContent = '▶ REPLAY'; return; }
      if (S.trace.i >= evs.length - 1) S.trace.i = -1; $('#tplay').textContent = '⏸ PAUSE';
      S.playT = setInterval(() => { if (S.trace.i >= evs.length - 1) { clearInterval(S.playT); S.playT = null; $('#tplay').textContent = '▶ REPLAY'; return; } selectEv(S.trace.i + 1, true); }, 420);
    };
  }
  function selectEv(i, anim) {
    const T = S.trace; if (!T || !T.evs[i]) return; T.i = i; const e = T.evs[i];
    $$('#tstream .ev').forEach(d => d.classList.toggle('sel', +d.dataset.i === i));
    const el = $(`#tstream .ev[data-i="${i}"]`); if (el) el.scrollIntoView({block: 'nearest'});
    $('#tdetail').textContent = JSON.stringify(e, null, 2); $('#trange').value = i; $('#tpos').textContent = `${i + 1}/${T.evs.length}`;
    if (anim && S.tr3d) { try { S.tr3d.replay(e); } catch (err) { console.warn('3d replay', err); } }
  }

  // ================================================================ SHIP
  APPS.ship = async el => {
    if (!S.cur) return emptyProject(el);
    const cfg = S.cur.cfg; const ch = readiness(cfg, S.cur.docs); const sc = score(ch);
    el.innerHTML = `<h1>SHIP · ${esc(cfg.name)}</h1>
      <div class="grid" style="grid-template-columns:minmax(0,1fr) minmax(0,1.3fr)">
        <div><div class="card"><h3 data-tip="readiness">BUILD READINESS${tipdot}</h3><div id="sg"></div>
          ${ch.map(c => `<div class="check ${c.ok ? 'ok' : 'no'}"><span class="ic">${c.ok ? '✓' : '✕'}</span><span>${esc(c.label)}</span>${c.ok ? '' : `<button class="btn sm fix" data-act="sub" data-arg="${c.sub}">fix</button>`}</div>`).join('')}</div>
          <div class="card" style="margin-top:12px"><h3 data-tip="production_gate">PRODUCTION GATE · 3 QUESTIONS${tipdot}</h3>
          ${(pg => `<div class="note ${pg.every(c => c.ok) ? '' : 'warn'}">${pg.filter(c => c.ok).length}/${pg.length} done. ${pg.every(c => c.ok) ? 'Every question has a written, confirmed answer.' : 'A company lets an agent near production only when these have clear written answers.'}</div>` +
            pg.map(c => `<div class="check ${c.ok ? 'ok' : 'no'}"><span class="ic">${c.ok ? '✓' : '✕'}</span><span>${esc(c.label)}</span>${c.ok ? '' : `<button class="btn sm fix" data-act="sub" data-arg="${c.sub}">fix</button>`}</div>`).join(''))(productionGate(cfg))}</div></div>
        <div>
          <div class="card"><h3>EXPORT</h3>
            <div class="row"><button class="btn pri" data-act="save">⇩ WRITE FILES</button><a class="btn" href="/api/zip?name=${encodeURIComponent(cfg.name)}" data-tipt="Zip of the project without traces, logs or .env.">⇩ DOWNLOAD ZIP</a>
              <button class="btn" data-act="openfolder">📂 OPEN FOLDER</button><button class="btn" data-act="runevals" data-tip="eval">▶ RUN TESTS</button></div>
            <p class="muted" style="font-size:12px;margin-top:10px">Folder: <code>${esc((S.status.projects_dir || 'projects') + '\\' + cfg.name)}</code></p><div id="shipev"></div>
            <div class="xgroups">${EXPORTS.map(([t, d, fs]) => `<div class="xg" data-tipt="${esc(d)}"><b>${t}</b>${fs.map(f => `<span class="xf" data-showf="${esc(f)}">${esc(f)}</span>`).join('')}</div>`).join('')}</div></div>
          <div class="card" style="margin-top:12px"><h3>FILES</h3><div class="grid" style="grid-template-columns:220px minmax(0,1fr)"><div class="ftree" id="ftree">loading…</div><pre class="code" id="fprev" style="height:380px">select a file</pre></div></div>
        </div></div>
      <div class="sec-title"><h3>DEPLOY INTO A COMPANY · STEP BY STEP</h3></div>
      <div class="grid g2">
        <div class="card"><h3>1 · RUN ANYWHERE</h3><pre class="code">cd ${esc(cfg.name)}
cp .env.example .env          # fill in keys, never commit .env
python run.py "task"           # terminal approvals
python run.py --evals          # must pass before deploy</pre>
          <h3 style="margin-top:12px" data-tip="docker">2 · CONTAINER${tipdot}</h3><pre class="code">docker build -t ${esc(cfg.name)} .
docker run --rm --env-file .env -v $PWD/traces:/app/traces ${esc(cfg.name)} "task"</pre></div>
        <div class="card"><h3 data-tip="ci">3 · CI GATE${tipdot}</h3><pre class="code"># .github/workflows/agent.yml
on: [pull_request]
jobs:
  evals:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with: {python-version: "3.12"}
      - run: python run.py --evals --provider mock</pre>
          <h3 style="margin-top:12px">4 · ROLLOUT LADDER</h3>
          <table class="t"><tbody><tr><td class="c">shadow</td><td>runs on real tasks, a human does the work, compare</td></tr><tr><td class="c">suggest</td><td>every action is ask</td></tr>
          <tr><td class="c">assist</td><td>low-risk allow, the rest ask</td></tr><tr><td class="c">autopilot</td><td>only with guards, audit log, kill switch, on-call owner</td></tr></tbody></table></div>
      </div>
      <div class="note">Secrets: in production read them from the company vault or Kubernetes secrets as environment variables. The harness never puts them in context. Give the container its own service account with only the access its tools need.</div>`;
    Charts.gauge($('#sg'), sc, sc >= 80 ? 'ready to pilot' : sc >= 55 ? 'getting there' : 'not safe yet');
    if (S.cur.dirty) await save(true);
    const files = await api('/api/tree?name=' + encodeURIComponent(cfg.name));
    $('#ftree').innerHTML = files.filter(f => !f.path.startsWith('traces/') && !f.path.startsWith('logs/')).map(f => `<div data-f="${esc(f.path)}"><span>${esc(f.path)}</span><span class="muted">${fmtN(f.size)}</span></div>`).join('');
    $('#ftree').onclick = async e => { const d = e.target.closest('[data-f]'); if (!d) return; $$('#ftree div').forEach(x => x.classList.toggle('on', x === d)); const j = await api(`/api/file?name=${encodeURIComponent(cfg.name)}&path=${encodeURIComponent(d.dataset.f)}`); $('#fprev').textContent = j.text; };
    const rd = $('#ftree [data-f="README.md"]'); if (rd) rd.click();
    $$('[data-showf]').forEach(x => x.onclick = () => { const f = x.dataset.showf; const d = $(`#ftree [data-f="${f}"]`) || $$('#ftree [data-f]').find(n => n.dataset.f.startsWith(f)); if (d) { d.click(); d.scrollIntoView({block: 'nearest'}); } else toast(f + ' is created at run time or after the first save'); });
  };

  const EXPORTS = [
    ['CONFIGURATION FILES', 'The whole agent as data, plus the variables it reads and how it is containerised.', ['agent.json', '.env.example', 'Dockerfile', '.dockerignore', 'requirements.txt', '.gitignore']],
    ['AGENT INSTRUCTIONS', 'What the agent is told, in plain language, and the paperwork for production.', ['AGENTS.md', 'docs/GOVERNANCE.md', 'docs/ARCHITECTURE.md', 'docs/SECURITY.md', 'docs/MODEL_CONTROLS.md']],
    ['BUSINESS DATA', 'The data catalog, the six-practices scorecard, and the read-only access paths for other systems.', ['data/catalog.json', 'docs/DATA.md', 'mcp/knowledge_server.py']],
    ['SKILLS + TOOL DEFINITIONS', 'Reusable know-how and every tool in Claude API format with its policy.', ['tools/tools.json', 'tools_custom.py', 'hooks_custom.py', 'skills/']],
    ['MCP CONFIGURATION', 'MCP servers in Claude Code format (enabled ones), the example server and the definition pins.', ['.mcp.json', 'mcp/hello_server.py', 'security/mcp_pins.json']],
    ['FOLDER STRUCTURE', 'README explains every folder; the tree on the right is the real thing.', ['README.md']],
    ['INSTALLATION SCRIPTS', 'One step: venv, dependencies, .env, local models, index, integrity check, red-team, tests.', ['install.ps1', 'install.sh', 'security/manifest.json']]];

  // ================================================================ CODEX
  APPS.codex = el => {
    el.innerHTML = `<h1>CODEX</h1><p class="muted">Every term in this OS, in plain English. With EXPLAIN on, hovering anything shows these.</p>
      <input type="text" id="gq" placeholder="search… e.g. guard, trace, permission" style="max-width:420px;margin-bottom:14px"><div class="gloss" id="gl"></div>`;
    const draw = q => { $('#gl').innerHTML = Object.entries(G).filter(([k, g]) => !q || (k + g.t + g.p + g.w).toLowerCase().includes(q.toLowerCase()))
      .map(([k, g]) => `<div class="card"><b>${esc(g.t)}</b><p style="margin:6px 0">${esc(g.p)}</p><div class="y" style="font-size:12px">${esc(g.w)}</div></div>`).join(''); };
    draw(''); $('#gq').addEventListener('input', e => draw(e.target.value));
  };

  // ================================================================ actions
  const ACT = {
    go: a => go(a), gosub: a => { if (!S.cur) { toast('Open or forge a project first'); return go('templates'); } go('builder', a); },
    sub: a => go('builder', a), close: closeModal,
    open: async a => { await loadProject(a); go('builder', 'overview'); },
    tcat: a => { S.tcat = a; go('templates'); }, tmpl: a => openTemplate(a),
    forge: async a => { const n = $('#tname').value.trim(), p = $('#tprov').value; closeModal(); try { await createProject(a, n, p); } catch (e) { toast(e.message, 1); } },
    save: () => save().catch(e => toast(e.message, 1)),
    prov: a => { const m = S.cur.cfg.model; m.provider = a; if (a === 'anthropic' && !String(m.id).startsWith('claude')) m.id = 'claude-opus-5-5'; if (a === 'ollama' && String(m.id).startsWith('claude')) m.id = (S.status.ollama_models || [])[0] || 'qwen2.5:7b'; m.num_ctx = m.num_ctx || 16384; m.effort = m.effort || 'medium'; markDirty(); renderSub(); crumb(); },
    addbuiltin: () => { const b = $('#addb').value; const d = S.builtins[b]; const c = S.cur.cfg; let name = b, k = 2; while (c.tools.some(t => t.name === name)) name = b + '_' + k++;
      c.tools.push({...clone(d), name, builtin: b, permission: d.risk === 'high' ? 'ask' : 'allow'}); S.openTool = c.tools.length - 1; markDirty(); renderSub(); },
    addcustom: () => { const c = S.cur.cfg; let name = 'new_tool', k = 2; while (c.tools.some(t => t.name === name)) name = 'new_tool_' + k++;
      c.tools.push({name, builtin: null, description: 'Describe exactly what this does and when to use it.', plain: '', risk: 'medium', permission: 'ask', mock: {ok: true}, schema: {type: 'object', properties: {id: {type: 'string'}}, required: ['id']}});
      S.openTool = c.tools.length - 1; markDirty(); renderSub(); },
    deltool: (a, ev) => { ev.preventDefault(); const t = S.cur.cfg.tools[+a]; if (!confirm(`Remove tool ${t.name}?`)) return; S.cur.cfg.tools.splice(+a, 1); markDirty(); renderSub(); },
    hook: (a, ev) => { const i = ev.target; const h = S.cur.cfg.hooks; const mo = i.dataset.mo; h[mo] = h[mo] || []; if (i.checked) h[mo].includes(i.dataset.h) || h[mo].push(i.dataset.h); else h[mo] = h[mo].filter(x => x !== i.dataset.h); markDirty(); },
    preview: () => { const c = S.cur.cfg, co = c.context.company || {};
      const comp = [['Company', 'name'], ['Industry', 'industry'], ['What we do', 'about'], ['Tone of voice', 'tone'], ['Policies the agent must follow', 'policies'], ['Escalation / who to ask', 'escalation'], ['Glossary', 'glossary'], ['Never do or discuss', 'never']].filter(([, k]) => (co[k] || '').trim()).map(([l, k]) => `## ${l}\n${co[k]}`).join('\n\n');
      modal(`<div class="row" style="justify-content:space-between"><h2>FULL SYSTEM PROMPT (as assembled at run time)</h2><button class="btn sm" data-act="close">✕</button></div>
        <pre class="code" style="max-height:70vh;white-space:pre-wrap">${esc(c.system_prompt)}\n\n&lt;company_context&gt;\n${esc(comp)}\n&lt;/company_context&gt;\n\n${c.context.auto_retrieve ? `&lt;retrieved_docs&gt;\n  …top ${c.context.top_k} passages from your docs that match the task…\n&lt;/retrieved_docs&gt;\n\n` : ''}&lt;harness_rules&gt;\n- Some tools need human approval or are blocked. If a tool result says permission was denied, do not retry it...\n- Use only facts from tools and the context above...\n- Keep the final answer short and say which sources or tools you used.\n&lt;/harness_rules&gt;</pre>`); },
    viewdoc: a => modal(`<div class="row" style="justify-content:space-between"><h2>${esc(a)}</h2><button class="btn sm" data-act="close">✕</button></div><pre class="code" style="white-space:pre-wrap">${esc(S.cur.docs[a])}</pre>`),
    deldoc: async a => { if (!confirm('Delete ' + a + '?')) return; await api('/api/doc', {name: S.cur.cfg.name, filename: a, delete: true}); delete S.cur.docs[a]; renderSub(); scheduleInspector(); },
    adddoc: async () => { const n = $('#docname').value.trim(), t = $('#doctext').value; if (!n || !t) return toast('Name and text needed', 1); await saveDoc(/\.\w+$/.test(n) ? n : n + '.md', t); renderSub(); },
    addeval: () => { S.cur.cfg.evals.push({name: 'new test', task: '', expect: {calls: [], asks: [], denied: [], not_calls: [], contains: []}}); markDirty(); renderSub(); },
    deleval: a => { S.cur.cfg.evals.splice(+a, 1); markDirty(); renderSub(); },
    runevals: () => runEvals($('#evprov') ? $('#evprov').value : '').catch(e => toast(e.message, 1)),
    run: () => startRun().catch(e => toast(e.message, 1)),
    kill: async () => { if (!S.run) return; await api('/api/run/stop', {sid: S.run.sid}); toast('Kill switch pulled: STOP file written', 1); },
    opentrace: a => { const [p, r] = a.split('|'); closeModal(); showTrace(p, r); },
    openfolder: () => api('/api/open', {name: S.cur.cfg.name}),
  };
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-act]'); if (!t) return;
    if (t.tagName === 'INPUT' && t.type === 'checkbox') return ACT[t.dataset.act] && ACT[t.dataset.act](t.dataset.arg, e);
    const f = ACT[t.dataset.act]; if (f) { f(t.dataset.arg, e); }
  });
  document.addEventListener('change', e => { const t = e.target; if (t.matches && t.matches('input[type=checkbox][data-act="hook"]')) {/* handled on click */} });

  // ================================================================ CLI
  const log = (s, cls = '') => { const L = $('#clilog'); L.insertAdjacentHTML('beforeend', `<div class="${cls}">${esc(s)}</div>`); L.scrollTop = L.scrollHeight; };
  const HIST = []; let hi = 0;
  const CMDS = {
    help: () => log(`commands:
  home | templates | builder | run | traces | ship | codex      open an app
  ls                                   list projects and template ids
  new <template_id> <name> [mock|ollama|anthropic]   forge a project
  open <project>                       open a project
  save                                 write files
  run <task…>                          run the current project
  kill                                 pull the kill switch on the live run
  evals [mock]                         run behaviour tests
  set <path> <value>                   e.g. set guards.max_turns 8
  explain on|off  ·  what <term>  ·  status  ·  clear`),
    ls: () => { log('projects: ' + (S.projects.map(p => p.slug).join(', ') || '(none)')); log('templates: ' + S.T.map(t => t.id).join(', ')); },
    new: async (tid, name, prov) => { if (!tid) return log('usage: new <template_id> <name> [provider]', 'err'); await createProject(tid, name, prov); log('forged ' + (name || tid), 'ok'); },
    open: async n => { await loadProject(n); go('builder', 'overview'); log('opened ' + n, 'ok'); },
    save: async () => { await save(); log('saved', 'ok'); },
    run: async (...w) => { go('run'); await sleep(50); if (w.length) $('#task').value = w.join(' '); await startRun(); },
    kill: () => ACT.kill(),
    evals: async p => { if (!S.cur) return log('open a project first', 'err'); const r = await runEvals(p || ''); log(`${r.filter(x => x.pass).length}/${r.length} passed`, 'ok'); },
    set: (p, ...v) => { if (!S.cur) return log('open a project first', 'err'); let val = v.join(' '); try { val = JSON.parse(val); } catch (e) {} setPath(S.cur.cfg, p, val); markDirty(); if (S.app === 'builder') renderSub(); log(`${p} = ${JSON.stringify(val)}`, 'ok'); },
    explain: a => { setExplain(a !== 'off'); log('explain ' + (TIP.on ? 'on' : 'off'), 'ok'); },
    what: k => { const g = G[k] || Object.values(G).find(x => x.t.toLowerCase().includes((k || '').toLowerCase())); g ? log(`${g.t}: ${g.p}  Why: ${g.w}`) : log('no such term; try codex', 'err'); },
    status: () => log(`ollama ${S.status.ollama ? 'online (' + S.status.ollama_models.join(', ') + ')' : 'offline'} · claude sdk ${S.status.anthropic_sdk ? 'yes' : 'no (pip install anthropic)'} · python ${S.status.python}`),
    clear: () => { $('#clilog').innerHTML = ''; },
  };
  ['home', 'templates', 'builder', 'traces', 'ship', 'codex'].forEach(a => CMDS[a] = () => go(a));
  $('#cmd').addEventListener('keydown', async e => {
    if (e.key === 'ArrowUp') { hi = Math.max(0, hi - 1); e.target.value = HIST[hi] || ''; return; }
    if (e.key === 'ArrowDown') { hi = Math.min(HIST.length, hi + 1); e.target.value = HIST[hi] || ''; return; }
    if (e.key === 'Escape') { $('#clilog').innerHTML = ''; return; }
    if (e.key !== 'Enter') return;
    const line = e.target.value.trim(); e.target.value = ''; if (!line) return; HIST.push(line); hi = HIST.length;
    log('forge@os:~$ ' + line, 'me'); const [c, ...args] = line.split(/\s+/);
    const f = CMDS[c.toLowerCase()]; if (!f) return log(`unknown command '${c}': type help`, 'err');
    try { await f(...args); } catch (err) { log(err.message, 'err'); }
  });

  // ================================================================ keys, clock, boot
  document.addEventListener('keydown', e => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save().catch(er => toast(er.message, 1)); }
    if (e.key === 'Escape' && $('#modal').classList.contains('on') && !$('#modal .box.ask')) closeModal();
    if (typing) return;
    if (e.key === '?') setExplain(!TIP.on);
    if (e.key === '`' || e.key === '/') { e.preventDefault(); $('#cmd').focus(); }
  });
  $('#explain').onclick = () => setExplain(!TIP.on);
  setInterval(() => { $('#clock').textContent = new Date().toLocaleTimeString([], {hour12: false}); }, 1000);
  window.addEventListener('beforeunload', e => { if (S.cur && S.cur.dirty) { e.preventDefault(); e.returnValue = ''; } });

  async function boot() {
    setExplain(TIP.on);
    const B = $('#boot'); const skip = sessionStorage.getItem('forge.booted') || /noboot|selftest/.test(location.search);
    let logo; if (!skip) logo = new Viz3D.Logo3D($('#bootlogo'));
    const lines = ['HARNESS//FORGE OS v1.0', 'mounting runtime ............ harness/loop permissions guards hooks context trace',
      'probing local model host .... ', 'loading template library .... ', 'scanning projects ........... ', 'permission gate ............. ARMED', 'kill switch ................. ARMED', '', 'ready. hover anything for plain English · press ? to toggle'];
    let done = false; const finish = () => { if (done) return; done = true; B.classList.add('gone'); setTimeout(() => { B.remove(); logo && logo.kill(); }, 450); sessionStorage.setItem('forge.booted', '1'); };
    B.addEventListener('click', finish); document.addEventListener('keydown', finish, {once: true});
    const [, tj] = await Promise.all([refreshStatus(), api('/api/templates'), refreshProjects()]).catch(e => { $('#bootlog').textContent = 'SERVER NOT REACHABLE. Start it with START.bat\n' + e.message; throw e; });
    S.T = tj.templates; S.cats = tj.categories; S.builtins = tj.builtins;
    const extra = {2: S.status.ollama ? `online · ${S.status.ollama_models.length} models` : 'offline (mock + claude still work)', 3: `${S.T.length} templates`, 4: `${S.projects.length} projects`};
    let last = localStorage.getItem('forge.last');
    if (!S.projects.some(p => p.slug === last)) last = S.projects[0] && S.projects[0].slug;  // fall back to most recent
    if (last) await loadProject(last, true).catch(() => {});
    if (!skip) { for (let i = 0; i < lines.length && !done; i++) { $('#bootlog').textContent += lines[i] + (extra[i] || '') + '\n'; await sleep(170); } await sleep(500); }
    finish();
    const [, app, ...rest] = (location.hash || '').split('/'); const sub = rest.join('/');
    if (app === 'traces' && sub) { const [p, r] = decodeURIComponent(sub).split('|'); S.trace = {project: p, run: r}; }
    go(APPS[app] ? app : 'home', sub);
    setInterval(refreshStatus, 20000);
    if (/selftest/.test(location.search)) selftest();
  }

  // ?selftest=1 : visits every app and sub-view, runs a mock agent with an approval, replays its trace.
  async function selftest() {
    const out = {steps: []}; const step = s => out.steps.push(s);
    try {
      if (!S.projects.some(p => p.slug === 'selftest-support')) await createProject('support_desk', 'selftest-support', 'mock');
      await loadProject('selftest-support', true);
      for (const a of ['home', 'templates', 'codex', 'ship', 'copilot']) { go(a); await sleep(a === 'copilot' ? 1200 : 700); step(a); }
      openTemplate('sre_incident'); await sleep(500); closeModal(); step('template-modal');
      for (const [k] of SUBS) { go('builder', k); await sleep(500); step('builder/' + k); }
      go('builder', 'tools'); await sleep(300); ACT.addbuiltin(); await save(true); step('add-tool+save:' + S.cur.cfg.tools.length);
      go('run'); await sleep(300); $('#rprov').value = 'mock'; await startRun('Refund order KO-1042 please');
      for (let i = 0; i < 60 && S.run; i++) { await sleep(300); const ok = $('#aok'); if (ok) ok.click(); }
      step('run:' + ($('#final .final') ? $('#final .final').className : 'no-final'));
      go('traces'); await sleep(900); const row = $('#tlist tr.click'); if (row) row.click(); await sleep(900);
      $('#tplay') && $('#tplay').click(); await sleep(2000); step('traces:' + $$('#tstream .ev').length + ' events');
      await runEvals('mock'); step('evals');
    } catch (e) { out.err = String(e && e.stack || e); }
    out.errors = window.__errs || [];
    const d = document.createElement('pre'); d.id = 'selftest-result'; d.textContent = JSON.stringify(out); document.body.appendChild(d);
  }
  window.FORGE = {S, SUBV, ACT, CMDS, api, field, esc, C, ST, fmtN, markDirty, renderSub, toast, modal, closeModal, tipdot, permBadge, riskBadge,
    scene, clone, sleep, go, save, setPath, getPath, scheduleInspector, refreshSec, mcpUnpinned, productionGate, secretsIn, SECRETISH, runEvals, evLine, CLAUDE, LOCAL_SUGGEST, APPS, TITLES, loadProject, crumb, GROUPS, openTemplate};
  boot();
})();
