/* HARNESS//FORGE OS - v4 views, from the Microsoft Learn path "Architect agentic AI business solutions" (rules paraphrased, not copied):
   ARCHITECT (11-module scorecard, registry + roles, goals + triggers + fallback, build/buy/extend + ROI, regulation + Responsible AI),
   ALM (Dev -> Test -> Pre-prod -> Prod with gates, releases, rollback, change log), plus the model router (MODEL),
   the prompt standard + library (INSTRUCTIONS) and the test plan (EVALS). Microsoft products are names only: nothing connects to them. */
(function () {
  'use strict';
  const F = window.FORGE; if (!F) return;
  const {S, SUBV, ACT, api, field, esc, C, ST, markDirty, renderSub, toast, tipdot, save, getPath} = F;
  const CLAUDE = F.CLAUDE || [], LOCAL_SUGGEST = F.LOCAL_SUGGEST || [];
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const nm = () => encodeURIComponent(S.cur.cfg.name);
  const saved = async () => { if (S.cur.dirty) await save(true); };
  const badge = (txt, cls, tip) => `<span class="badge ${cls}" ${tip ? `data-tip="${tip}"` : ''}>${esc(txt)}</span>`;
  const stCls = s => s === 'pass' || s === true ? 'b-allow' : s === 'fail' || s === false ? 'b-deny' : s === 'warn' ? 'b-ask' : 'b-off';
  const stBadge = (s, tip) => badge(String(s || '-').toUpperCase(), stCls(s), tip);
  const check = (ok, label, extra = '') => `<div class="check ${ok ? 'ok' : 'no'}"><span class="ic">${ok ? '✓' : '✕'}</span><span>${esc(label)}${extra}</span></div>`;
  const dirtyNote = () => S.cur.dirty ? '<div class="note warn">Unsaved changes: the scores below are from the last save. Press Ctrl+S to re-check.</div>' : '';
  const when = ts => ts ? new Date(ts * 1000).toLocaleString() : '-';
  const learn = (url, txt = 'Microsoft Learn ↗') => `<a class="lnk" href="${esc(url)}" target="_blank" rel="noopener noreferrer" data-tip="ms_architect">${txt}</a>`;
  const pct = x => x == null ? '-' : Math.round(x * 100) + '%';
  const money = x => x == null ? '-' : (x < 0 ? '-' : '') + '$' + Math.abs(x).toLocaleString(undefined, {maximumFractionDigits: 2});
  const sel = (bind, opts, cur, extra = '') => `<select data-bind="${bind}" ${extra}>${opts.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${String(cur ?? '') === String(v) ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}</select>`;
  const inp = (bind, cur, o = {}) => `<input type="${o.type || 'text'}" data-bind="${bind}" ${o.dt ? `data-type="${o.dt}"` : ''} value="${esc(cur ?? '')}" placeholder="${esc(o.ph || '')}" ${o.list ? `list="${o.list}"` : ''} ${o.step ? `step="${o.step}"` : ''} style="${o.style || ''}" ${o.rr ? 'data-rerender="1"' : ''}>`;

  function A(cfg) {  // make sure the architect block exists in the in-memory config (the server fills defaults too)
    const a = cfg.architect = cfg.architect || {};
    a.registry = a.registry || {}; a.roles = a.roles || {}; a.goals = a.goals || {}; a.goals.criteria = a.goals.criteria || [];
    a.triggers = a.triggers || []; a.compliance = a.compliance || {}; a.compliance.regulations = a.compliance.regulations || [];
    a.rai = a.rai || {}; a.business = a.business || {}; a.business.drivers = a.business.drivers || {}; a.business.roi = a.business.roi || {};
    a.prompt = a.prompt || {}; a.test_plan = a.test_plan || {};
    return a;
  }

  // ================================================================ ARCHITECT
  const TABS = [['score', 'SCORECARD', 'ms_architect'], ['registry', 'REGISTRY + ROLES', 'agent_registry'], ['goals', 'GOALS + TRIGGERS', 'success_criteria'],
    ['business', 'BUILD · BUY · EXTEND', 'build_buy_extend'], ['comply', 'REGULATION + RAI', 'regulation_steps']];
  SUBV.architect = async (v, cfg) => {
    S.archTab = S.archTab || 'score';
    v.innerHTML = `<h2 data-tip="ms_architect">ARCHITECT · AGENTIC AI BUSINESS SOLUTIONS${tipdot}</h2>
      <p class="muted">The 11 modules of the Microsoft Learn path <i>Architect agentic AI business solutions</i>, turned into checks on this project. Each check reads the real config,
      tests, traces and releases. The rules are paraphrased. Microsoft products are only names here: nothing connects to them. ${learn('https://learn.microsoft.com/en-us/training/paths/architect-agentic-ai-business-solutions/', 'open the learning path ↗')}</p>
      <div id="arbody"><div class="muted">checking…</div></div>`;
    let j;
    try { j = await api('/api/architect?name=' + nm()); } catch (e) { const b = $('#arbody'); if (b) b.innerHTML = `<div class="note bad">${esc(e.message)}</div>`; return; }
    if (S.sub !== 'architect' || !$('#arbody') || !S.cur || S.cur.cfg.name !== cfg.name) return;
    j._for = cfg.name; S.archJ = j; drawArch(cfg, j);
  };
  ACT.archtab = a => { S.archTab = a; if (S.archJ && S.cur && S.archJ._for === S.cur.cfg.name) drawArch(S.cur.cfg, S.archJ); };

  function drawArch(cfg, j) {
    const el = $('#arbody'); if (!el) return;
    A(cfg);
    const tabs = `<div class="row artabs">${TABS.map(([k, l, tip]) => `<span class="chip ${S.archTab === k ? 'on' : ''}" data-act="archtab" data-arg="${k}" data-tip="${tip}">${l}</span>`).join('')}
      <span class="muted" style="margin-left:auto;font-size:12px">score <b class="c">${j.score}/${j.score_total}</b> · stage <b>${esc((j.env_labels || {})[j.stage] || j.stage || 'dev')}</b></span></div>`;
    const body = {score: archScore, registry: archRegistry, goals: archGoals, business: archBusiness, comply: archComply}[S.archTab] || archScore;
    el.innerHTML = dirtyNote() + tabs + '<div id="artab">' + body(cfg, j) + '</div>';
    if (S.archTab === 'score') {
      const hb = $('#archbars');
      if (hb) Charts.hbars(hb, j.modules.map(m => ({label: `M${m.n} ${SHORT[m.n] || ''}`, value: Math.round(m.ok / Math.max(1, m.checks.length) * 100),
        color: m.status === 'pass' ? ST.allow : m.status === 'warn' ? ST.ask : ST.deny, tip: `M${m.n} ${m.title}: ${m.ok}/${m.checks.length} checks pass`})), {fmt: x => x + '%'});
    }
    if (S.archTab === 'business') drawBiz(cfg, j);
  }

  const SHORT = {1: 'Role', 2: 'Requirements', 3: 'Strategy', 4: 'Costs', 5: 'Design', 6: 'Extensibility', 7: 'Prebuilt', 8: 'Monitor', 9: 'Testing', 10: 'ALM', 11: 'RAI + govern'};
  function archScore(cfg, j) {
    const PH = {pass: ST.allow, warn: ST.ask, fail: ST.deny};
    return `<div class="sec-title"><h3 data-tip="lifecycle_caf">ADOPTION LIFECYCLE · where each module lands${tipdot}</h3></div>
      <div class="lcstrip">${j.lifecycle.map((p, i) => `<div class="lc" style="border-top-color:${PH[p.status] || ST.off}" data-tipt="${esc(p.plain + ' Modules: ' + p.modules.map(n => 'M' + n).join(', '))}">
        <div class="k">${i + 1}. ${esc(p.title.toUpperCase())}</div><div style="font-size:11.5px" class="muted">${esc(p.plain)}</div>
        <div style="margin-top:4px">${p.modules.map(n => `<span class="chip sm">M${n}</span>`).join('')} ${stBadge(p.status)}</div></div>`).join('')}</div>
      <div class="grid" style="grid-template-columns:minmax(0,1fr) minmax(0,2fr);margin-top:12px">
        <div class="card"><div class="k">ARCHITECT SCORE</div><div class="big">${j.score}<span class="muted" style="font-size:16px"> / ${j.score_total}</span></div>
          <div class="meter" style="height:8px;margin:6px 0"><i style="width:${Math.round(j.score / Math.max(1, j.score_total) * 100)}%;background:${C[0]}"></i></div>
          <div class="muted" style="font-size:11.5px">One point per check that passes. Click a failing check to jump to the page that fixes it. Exported as docs/AGENT_CARD.md and registry.json.</div>
          <div class="kv"><span>Stage</span><b>${['test', 'preprod', 'prod'].map(e => `${esc((j.env_labels || {})[e] || e)}: ${j.envs[e] ? `<b class="c">${esc(j.envs[e])}</b>` : '<span class="muted">-</span>'}`).join(' · ')}</b></div>
          <div class="kv"><span>Change log</span><b>${j.changes_ok ? '<span class="g">✓ chain intact</span>' : `<span class="r">✕ ${esc(j.changes_msg)}</span>`}</b></div></div>
        <div class="card"><h3>CHECKS PASSING PER MODULE</h3><div id="archbars"></div></div></div>
      <div class="grid g3 pracs" style="margin-top:12px">${j.modules.map(m => `<div class="card prac ${m.status}">
        <div class="row" style="justify-content:space-between;align-items:center"><b data-tip="msl_m${m.n}">M${m.n} · ${esc(m.title.toUpperCase())}${tipdot}</b>${stBadge(m.status)}</div>
        <p class="muted" style="font-size:11.5px;margin:4px 0 8px">${esc(m.plain)}</p>
        ${m.checks.map(c => `<div class="check ${c.ok ? 'ok' : 'no'}"><span class="ic">${c.ok ? '✓' : '✕'}</span><span>${c.ok || !c.sub ? esc(c.label) : `<a class="lnk" data-act="${c.sub === 'architect' ? 'archgo' : 'sub'}" data-arg="${esc(c.sub === 'architect' ? c.label : c.sub)}">${esc(c.label)}</a>`}</span></div>`).join('')}
        <div style="margin-top:6px;font-size:11px">${learn(m.url)}</div></div>`).join('')}</div>`;
  }
  ACT.archgo = label => {
    const l = String(label || '');
    if (/prompt/i.test(l)) return F.go('builder', 'prompt');
    if (/router|backup model/i.test(l)) return F.go('builder', 'model');
    if (/test type|test plan/i.test(l)) return F.go('builder', 'evals');
    if (/operations review|service level|SLO/i.test(l)) return F.go('builder', 'controls');
    S.archTab = /approach|ROI|decision|vendor|build \/ buy/i.test(l) ? 'business' : /north|criteria|trigger|fallback|hand-off|success/i.test(l) ? 'goals'
      : /regulat|jurisdic|residen|responsible|RAI|DPIA|impact|complian/i.test(l) ? 'comply' : 'registry';
    if (S.archJ) drawArch(S.cur.cfg, S.archJ); document.getElementById('app').scrollTop = 0;
  };

  function archRegistry(cfg, j) {
    const a = A(cfg), r = a.registry, da = j.data_access || {};
    const sod = r.maker && r.approver && r.maker.trim().toLowerCase() !== r.approver.trim().toLowerCase();
    return `<div class="grid g2">
      <div class="card"><h3 data-tip="agent_registry">AGENT REGISTRY ENTRY${tipdot}</h3>
        ${field('Business owner (answers for what it does)', 'architect.registry.owner', {tip: 'agent_registry', ph: ((cfg.governance || {}).owners || {}).business_owner || 'e.g. Dana, support lead'})}
        ${field('Purpose (one or two sentences)', 'architect.registry.purpose', {ta: true, rows: 2})}
        <div class="grid g2">${field('Maker (builds and releases)', 'architect.registry.maker', {tip: 'separation_of_duties'})}${field('Approver (signs off for production)', 'architect.registry.approver', {tip: 'separation_of_duties'})}
          ${field('Platform admin', 'architect.registry.admin')}${field('Security reviewer', 'architect.registry.security_reviewer')}</div>
        ${field('Risk level', 'architect.registry.risk_level', {options: [['', '(not set)'], ['low', 'low'], ['medium', 'medium'], ['high', 'high']], tip: 'risk_level',
          help: `Suggested: <b>${esc(j.compliance.suggested)}</b> (${esc(j.compliance.suggested_why)})`})}
        ${field('Retire when (the condition that ends this agent)', 'architect.registry.retire_when', {tip: 'retire_when', ph: 'e.g. the helpdesk vendor ships the same feature, or usage < 20 runs a month for a quarter'})}
        ${check(sod, sod ? 'Separation of duties: maker and approver are different people' : 'Separation of duties: name a maker and a different approver')}
        <div class="note">Names here are typed, not signed in: the Forge has no user accounts. Production approval by a different person is enforced at Gate 3 by comparing names, and every release and promotion is in the hash-chained change log.</div></div>
      <div><div class="card"><h3 data-tip="data_access">DATA + ACTIONS THIS AGENT CAN REACH (computed)${tipdot}</h3>
          <div class="kv"><span>Ceiling</span><b>${esc(da.ceiling || '-')} · cloud models: ${esc(da.cloud || '-')}</b></div>
          <div class="kv"><span>Per role</span><b>${Object.entries(da.roles || {}).map(([k, v]) => `${esc(k)} ≤ ${esc(v)}`).join(', ') || 'no role limits'}</b></div>
          <div class="kv"><span>Sources</span><b>${da.sources ?? 0} in the catalog <a class="lnk" data-act="sub" data-arg="data">DATA →</a></b></div>
          <div class="kv"><span>Tools</span><b><span class="g">${(da.tools || {}).allow || 0} allow</span> · <span class="y">${(da.tools || {}).ask || 0} ask</span> · <span class="r">${(da.tools || {}).deny || 0} deny</span> <a class="lnk" data-act="sub" data-arg="controls">CONTROLS →</a></b></div>
          <div class="kv"><span>Exported</span><b>docs/AGENT_CARD.md · registry.json (one entry for your agent inventory)</b></div></div>
        <div class="card" style="margin-top:12px"><h3 data-tip="business_roles">BUSINESS ROLES${tipdot}</h3>
          <p class="muted" style="font-size:11.5px;margin-top:0">Who does what around the agent. A name per role; one person can hold several.</p>
          ${j.roles.map(x => field(x.title, 'architect.roles.' + x.key, {tip: 'role_' + x.key, ph: x.plain})).join('')}</div></div></div>`;
  }

  function archGoals(cfg, j) {
    const a = A(cfg), crit = a.goals.criteria, met = j.goals || [];
    const mets = Object.entries(j.metrics || {});
    const trig = a.triggers;
    const fbOpts = [['ask_human', 'ask_human: the agent asks a person in the run (needs the ask_human tool)'], ['ticket', 'ticket: open a ticket for a person'],
      ['contact', 'contact: tell the user who to contact'], ['none', 'none: just the failure message']];
    return `${field('North star: the business outcome this agent exists for', 'architect.goals.northstar', {ta: true, rows: 2, tip: 'northstar', ph: 'e.g. Customers get a correct refund answer within 2 minutes, without waiting for an agent'})}
      <div class="card" style="margin-top:10px"><h3 data-tip="success_criteria">SUCCESS CRITERIA · measured against live numbers${tipdot}</h3>
        <div style="overflow:auto"><table class="t"><thead><tr><th>Category</th><th>What success means</th><th>Measured by</th><th>Target</th><th>By</th><th>Now</th><th></th></tr></thead><tbody>
        ${crit.map((c, k) => { const m = met[k] && met[k].metric === c.metric ? met[k] : null;
          return `<tr><td>${sel(`architect.goals.criteria.${k}.category`, j.criteria_cats, c.category)}</td>
            <td>${inp(`architect.goals.criteria.${k}.text`, c.text, {ph: 'e.g. most tickets answered without a person'})}</td>
            <td>${sel(`architect.goals.criteria.${k}.metric`, mets.map(([mk, x]) => [mk, `${mk} (${x.layer || x.scope})`]), c.metric, 'data-rerender="1"')}<div class="muted" style="font-size:10.5px">${esc((j.metrics[c.metric] || {}).plain || '')}</div></td>
            <td style="white-space:nowrap">${sel(`architect.goals.criteria.${k}.op`, ['>=', '>', '<=', '<'], c.op, 'style="width:auto"')} ${inp(`architect.goals.criteria.${k}.target`, c.target, {type: 'number', dt: 'num', step: 'any', style: 'width:80px'})}</td>
            <td>${inp(`architect.goals.criteria.${k}.by`, c.by, {type: 'date', style: 'width:140px'})}</td>
            <td style="white-space:nowrap;font-size:11.5px">${m ? (m.met == null ? '<span class="muted">no data yet</span>' : `${m.met ? '<span class="g">✓ met</span>' : '<span class="r">✕ not yet</span>'} <span class="muted">${esc(String(m.current))}</span>`) + (m.overdue ? ' ' + badge('overdue', 'b-deny') : '') : '<span class="muted">save to check</span>'}</td>
            <td><button class="btn sm" data-act="archcritdel" data-arg="${k}">✕</button></td></tr>`; }).join('') || '<tr><td colspan="7" class="muted">No success criteria yet. Add at least one per category that matters (value, efficiency, experience, accuracy, risk, scale).</td></tr>'}</tbody></table></div>
        <div class="row" style="margin-top:6px;align-items:center"><button class="btn sm" data-act="archcritadd">+ CRITERION</button>
          <span class="muted" style="font-size:11px">"Now" comes from recent runs and the last test run (the same numbers as MODEL CONTROLS → monitoring). Rates are 0-1.</span></div></div>
      <div class="grid g2" style="margin-top:12px">
        <div class="card"><h3 data-tip="triggers">TRIGGERS · what starts a run${tipdot}</h3>
          <table class="t"><thead><tr><th>Kind</th><th>Detail</th><th>Schedule (cron)</th><th></th></tr></thead><tbody>
          ${trig.map((t, k) => `<tr><td>${sel(`architect.triggers.${k}.kind`, ['user', 'schedule', 'event'], t.kind, 'data-rerender="1" style="width:auto"')}</td>
            <td>${inp(`architect.triggers.${k}.detail`, t.detail, {ph: t.kind === 'event' ? 'e.g. new ticket webhook from the helpdesk' : t.kind === 'schedule' ? 'e.g. morning inbox sweep' : 'who asks, and where'})}</td>
            <td>${t.kind === 'schedule' ? inp(`architect.triggers.${k}.cron`, t.cron, {ph: '0 7 * * 1-5', style: 'width:120px'}) : '<span class="muted">-</span>'}</td>
            <td><button class="btn sm" data-act="archtrigdel" data-arg="${k}">✕</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted">No triggers recorded.</td></tr>'}</tbody></table>
          <button class="btn sm" data-act="archtrigadd" style="margin-top:6px">+ TRIGGER</button>
          <div class="note">The Forge records triggers; it does not run a scheduler or listen for events. Wire them outside:
            <b>user</b> → RUN page, CLI or chat; <b>schedule</b> → cron / Task Scheduler running <code>python run.py "task"</code>;
            <b>event</b> → a webhook or Make.com scenario that calls <code>run.py</code> (or the read-only data API for lookups).</div></div>
        <div class="card"><h3 data-tip="fallback_behavior">FALLBACK · when the agent cannot help${tipdot}</h3>
          ${field('Fallback behaviour on', 'fallback.enabled', {type: 'bool', tip: 'fallback_behavior'})}
          ${field('In scope (one topic per line: anything else is out of scope)', 'fallback.scope', {type: 'list', rows: 3})}
          ${field('Hand-off', 'fallback.handoff', {options: fbOpts, tip: 'handoff'})}
          ${field('Who to contact (shown to the user)', 'fallback.contact', {ph: (j.fallback || {}).contact || 'e.g. support-lead@company.com, or the on-call phone'})}
          ${field('Message when a run fails or is stopped', 'fallback.failure_message', {ta: true, rows: 2})}
          ${field('Record failed requests for review (masked)', 'fallback.capture_feedback', {type: 'bool'})}
          <div class="muted" style="font-size:11px">Enforced by the harness: the rule is added to the system prompt, a stopped or failed run ends with this message and the hand-off,
          and the event goes to logs/fallbacks.jsonl with personal data and secrets masked. A backup model (MODEL → router) takes over if the main model fails on the first turn.</div></div></div>`;
  }
  ACT.archcritadd = () => { const a = A(S.cur.cfg); a.goals.criteria.push({category: 'quality and accuracy', text: '', metric: 'eval_pass_rate', op: '>=', target: 1, by: ''}); markDirty(); drawArch(S.cur.cfg, S.archJ); };
  ACT.archcritdel = k => { A(S.cur.cfg).goals.criteria.splice(+k, 1); markDirty(); drawArch(S.cur.cfg, S.archJ); };
  ACT.archtrigadd = () => { A(S.cur.cfg).triggers.push({kind: 'event', detail: '', cron: ''}); markDirty(); drawArch(S.cur.cfg, S.archJ); };
  ACT.archtrigdel = k => { A(S.cur.cfg).triggers.splice(+k, 1); markDirty(); drawArch(S.cur.cfg, S.archJ); };

  // ---- build / buy / extend: the same formulas as harness/architect.py business_case(), recomputed live while you drag
  const DRIVERS = [['uniqueness', 'How unique is the process?', 'standard everywhere', 'only we do it this way'],
    ['strategic', 'Strategic importance', 'nice to have', 'core to how we compete'],
    ['horizon', 'Time horizon', 'needed this quarter', 'long-term platform'],
    ['compliance', 'Compliance + data control needs', 'light', 'strict (must control data + models)'],
    ['expertise', 'In-house AI expertise', 'none', 'strong team']];
  const TCO_PTS = {Low: 1, Medium: 2, High: 3};
  const DOM_SHORT = {'infrastructure': 'Infra', 'development + integration': 'Dev', 'data preparation': 'Data', 'expertise': 'Skills', 'operations': 'Ops'};
  function bizCalc(cfg, j) {
    const b = A(cfg).business, d = Object.assign({uniqueness: 3, strategic: 3, horizon: 3, compliance: 3, expertise: 3}, b.drivers);
    const n = k => Math.max(1, Math.min(5, parseInt(d[k], 10) || 3));
    const u = n('uniqueness'), s = n('strategic'), h = n('horizon'), c = n('compliance'), e = n('expertise');
    const pc = x => Math.round((x - 1) / 4 * 100), near = x => 5 - 2 * Math.abs(x - 3);
    const fit = {build: pc((u + s + h + c + e) / 5), buy: pc(((6 - u) + (6 - s) + (6 - h) + (6 - e) + (6 - c)) / 5),
      extend: pc(Math.max(1, (near(u) + near(s) + near(h) + Math.min(e + 1, 5) + near(c)) / 5))};
    const opts = j.business.options.map(o => { const pts = o.tco.reduce((t, x) => t + TCO_PTS[x], 0); return Object.assign({}, o, {fit: fit[o.key], tco_points: pts, value_to_cost: Math.round(fit[o.key] / pts * 100) / 100}); });
    const good = opts.filter(o => o.fit >= 50); const pool = good.length ? good : opts;
    const rec = pool.reduce((best, o) => (o.value_to_cost > best.value_to_cost || (o.value_to_cost === best.value_to_cost && o.fit > best.fit)) ? o : best).key;
    const r = Object.assign({hours_saved_month: 0, hourly_cost: 0, cost_avoided_month: 0, error_cost_avoided_month: 0, runs_month: 0, build_cost: 0, maintain_month: 0, licence_month: 0, cost_per_run: 0}, b.roi);
    const f = k => Math.max(0, parseFloat(r[k]) || 0);
    const runs = (j.evidence.monitor || {}).runs || 0;
    const cpr = f('cost_per_run') || (runs ? (j.current.avg_cost_usd || 0) : 0);
    const benefit = f('hours_saved_month') * f('hourly_cost') + f('cost_avoided_month') + f('error_cost_avoided_month');
    const runCost = f('runs_month') * cpr + f('maintain_month') + f('licence_month');
    const net = benefit - runCost, build = f('build_cost');
    return {opts, rec, cpr, cprSrc: f('cost_per_run') ? 'your input' : runs ? 'average of recent runs' : 'not known yet', benefit, runCost, net, build,
      payback: net > 0 && build > 0 ? Math.round(build / net * 10) / 10 : (net > 0 ? 0 : null),
      roi12: build > 0 ? Math.round((12 * net - build) / build * 100) : null, roi36: build > 0 ? Math.round((36 * net - build) / build * 100) : null};
  }
  function archBusiness(cfg, j) {
    const b = A(cfg).business, dv = Object.assign({uniqueness: 3, strategic: 3, horizon: 3, compliance: 3, expertise: 3}, b.drivers);
    const ROI = [['hours_saved_month', 'Hours saved per month'], ['hourly_cost', 'Cost of one hour ($)'], ['cost_avoided_month', 'Other cost avoided per month ($)'],
      ['error_cost_avoided_month', 'Cost of errors avoided per month ($)'], ['runs_month', 'Runs per month'], ['cost_per_run', 'Model cost per run ($, blank = measured)'],
      ['build_cost', 'One-off build cost ($)'], ['maintain_month', 'Maintenance per month ($)'], ['licence_month', 'Licences per month ($)']];
    return `<div class="grid" style="grid-template-columns:minmax(0,1fr) minmax(0,1.5fr)">
      <div class="card"><h3 data-tip="build_buy_extend">DECISION DRIVERS · 1 to 5${tipdot}</h3>
        ${DRIVERS.map(([k, l, lo, hi]) => `<div class="drv" data-live="1"><div class="row" style="justify-content:space-between"><span>${esc(l)}</span><b class="c" id="dv-${k}">${dv[k]}</b></div>
          <input type="range" min="1" max="5" step="1" data-bind="architect.business.drivers.${k}" data-type="int" value="${esc(String(dv[k]))}">
          <div class="row muted" style="justify-content:space-between;font-size:10.5px"><span>1 · ${esc(lo)}</span><span>5 · ${esc(hi)}</span></div></div>`).join('')}
        ${field('Chosen approach', 'architect.business.approach', {options: [['', '(not decided)'], ['build', 'build custom'], ['buy', 'buy (SaaS agent)'], ['extend', 'extend an existing assistant']], tip: 'build_buy_extend'})}
        ${field('Vendors or products assessed (names, notes)', 'architect.business.vendors', {ta: true, rows: 2, ph: 'e.g. helpdesk vendor AI add-on: no refund rules; Copilot extension: needs licences'})}</div>
      <div><div class="card"><h3 data-tip="tco">OPTIONS · fit, total cost of ownership and value-to-cost${tipdot}</h3><div id="bizopts"></div></div>
        <div class="card" style="margin-top:12px"><h3 data-tip="roi">ROI FORECAST${tipdot}</h3>
          <div class="grid g3" data-live="1">${ROI.map(([k, l]) => `<label class="f"><span>${esc(l)}</span>${inp('architect.business.roi.' + k, b.roi[k] || '', {type: 'number', dt: 'num', step: 'any', ph: '0'})}</label>`).join('')}</div>
          <div id="bizroi"></div></div></div></div>
      <div class="card" style="margin-top:12px"><h3 data-tip="decision_flow">DECISION FLOW · 9 steps${tipdot}</h3>
        <div class="grid g3">${j.business.steps.map(s => check(s.ok, `${s.n}. ${s.title}`)).join('')}</div>
        <div class="muted" style="font-size:11px;margin-top:6px">Ticks come from the last save. TCO levels per domain are the learning path's typical pattern for each approach, not a quote: replace them with real numbers in the ROI forecast.</div></div>`;
  }
  function drawBiz(cfg, j) {
    const el = $('#bizopts'), re = $('#bizroi'); if (!el || !re) return;
    const x = bizCalc(cfg, j), chosen = A(cfg).business.approach;
    Object.entries(Object.assign({uniqueness: 3, strategic: 3, horizon: 3, compliance: 3, expertise: 3}, A(cfg).business.drivers)).forEach(([k, v]) => { const b = $('#dv-' + k); if (b) b.textContent = v; });
    const lv = l => `<span class="badge ${l === 'Low' ? 'b-allow' : l === 'Medium' ? 'b-ask' : 'b-deny'}">${l[0]}</span>`;
    el.innerHTML = `<div style="overflow:auto"><table class="t"><thead><tr><th>Option</th><th data-tip="build_buy_extend">Fit${tipdot}</th>${j.business.domains.map(d => `<th data-tipt="TCO: ${esc(d)}">${esc(DOM_SHORT[d] || d)}</th>`).join('')}<th data-tip="tco">TCO${tipdot}</th><th data-tip="value_to_cost">V/C${tipdot}</th></tr></thead><tbody>
      ${x.opts.map(o => `<tr class="${o.key === x.rec ? 'sel' : ''}"><td data-tipt="${esc(o.title)}"><b class="c">${esc(o.key.toUpperCase())}</b><div>${o.key === x.rec ? badge('recommended', 'b-allow', 'value_to_cost') : ''}${o.key === chosen ? ' ' + badge('chosen', 'b-agent') : ''}</div></td>
        <td style="min-width:90px"><b>${o.fit}%</b><div class="meter"><i style="width:${o.fit}%;background:${o.fit >= 50 ? ST.allow : ST.ask}"></i></div></td>
        ${o.tco.map(l => `<td>${lv(l)}</td>`).join('')}<td>${o.tco_points}</td><td><b>${o.value_to_cost}</b></td></tr>`).join('')}</tbody></table></div>
      <div class="muted" style="font-size:11px;margin-top:4px">TCO per domain: L = low, M = medium, H = high (infrastructure, development + integration, data preparation, expertise, operations). Recommended = best value-to-cost among options that fit at least 50%. Fit: build rises with every driver; buy is the mirror; extend fits the middle and needs some expertise.</div>`;
    const pos = x.net > 0;
    re.innerHTML = `<div class="grid g4" style="margin-top:8px">
      <div><div class="k">BENEFIT / MONTH</div><div class="big" style="font-size:20px">${money(x.benefit)}</div></div>
      <div><div class="k">RUN COST / MONTH</div><div class="big" style="font-size:20px">${money(x.runCost)}</div><div class="muted" style="font-size:10.5px">model $${x.cpr.toFixed(4)}/run (${esc(x.cprSrc)})</div></div>
      <div><div class="k">NET / MONTH</div><div class="big ${pos ? 'g' : 'r'}" style="font-size:20px">${money(x.net)}</div></div>
      <div><div class="k" data-tip="roi">PAYBACK · ROI${tipdot}</div><div class="big" style="font-size:20px">${x.payback == null ? '-' : x.payback === 0 ? 'now' : x.payback + ' mo'}</div>
        <div class="muted" style="font-size:10.5px">12 months: ${x.roi12 == null ? '-' : x.roi12 + '%'} · 36 months: ${x.roi36 == null ? '-' : x.roi36 + '%'}</div></div></div>
      <div class="muted" style="font-size:11px;margin-top:6px">Benefit = hours × hourly cost + cost avoided + errors avoided. Run cost = runs × cost per run + maintenance + licences. Payback = build cost ÷ net per month. A forecast from your inputs, not a guarantee.</div>`;
  }

  function archComply(cfg, j) {
    const c = A(cfg).compliance, regs = c.regulations;
    const R = j.rai;
    return `<div class="grid g2">
      <div class="card"><h3 data-tip="regulation_steps">REGULATION · 7 STEPS${tipdot}</h3>
        ${j.compliance.steps.map(s => check(s.ok, `${s.n}. ${s.title}`, s.detail ? `<div class="muted" style="font-size:11px">${esc(s.detail)}</div>` : '')).join('')}
        <div class="muted" style="font-size:11px;margin-top:6px">${j.compliance.done}/${j.compliance.steps.length} done (from the last save). This is a record of your decisions, not legal advice.</div></div>
      <div class="card"><h3 data-tip="jurisdiction">WHERE + WHICH RULES${tipdot}</h3>
        ${field('Jurisdictions (countries or regions you operate in, one per line)', 'architect.compliance.jurisdictions', {type: 'list', rows: 2, tip: 'jurisdiction', ph: 'ZA\nEU'})}
        <div class="k" style="margin:6px 0 4px">REGULATIONS THAT APPLY</div>
        <div>${[...new Set([...j.regulations, ...regs])].map(x => `<span class="chip ${regs.includes(x) ? 'on' : ''}" data-act="archreg" data-arg="${esc(x)}">${esc(x)}</span>`).join('')}</div>
        <div class="row" style="margin:4px 0 8px"><input type="text" id="regnew" placeholder="another regulation or standard" style="flex:1"><button class="btn sm" data-act="archregadd">ADD</button></div>
        ${field('Data residency (where data and models must stay)', 'architect.compliance.residency', {tip: 'residency', ph: 'e.g. South Africa only; models local (Ollama)'})}
        ${field('Impact assessment (DPIA) done', 'architect.compliance.dpia', {type: 'bool', tip: 'dpia'})}
        <div class="grid g2">${field('Compliance approved by', 'architect.compliance.approved_by')}${field('Risk level (also on REGISTRY)', 'architect.registry.risk_level', {options: [['', '(not set)'], ['low', 'low'], ['medium', 'medium'], ['high', 'high']], tip: 'risk_level'})}</div>
        ${field('Notes', 'architect.compliance.notes', {ta: true, rows: 2})}</div></div>
      <div class="card" style="margin-top:12px"><h3 data-tip="rai_review">RESPONSIBLE AI REVIEW · ${R.done}/${R.total}${tipdot}</h3>
        <p class="muted" style="font-size:11.5px;margin-top:0">A person attests each principle. Where the harness can check something itself, the automatic evidence is shown next to it; it never ticks the box for you.</p>
        <table class="t"><thead><tr><th>Principle</th><th>Reviewed</th><th>Review note</th><th>Automatic evidence</th></tr></thead><tbody>
        ${R.rows.map(x => `<tr><td style="min-width:200px"><b data-tip="rai_${x.key}">${esc(x.title)}${tipdot}</b><div class="muted" style="font-size:10.5px">${esc(x.plain)}</div></td>
          <td><input type="checkbox" data-bind="architect.rai.${x.key}.ok" data-type="bool" ${(A(cfg).rai[x.key] || {}).ok ? 'checked' : ''}></td>
          <td>${inp(`architect.rai.${x.key}.note`, (A(cfg).rai[x.key] || {}).note, {ph: 'what was checked, by whom'})}</td>
          <td style="font-size:11.5px">${x.auto == null ? badge('manual', 'b-off') : badge(x.auto ? 'auto ✓' : 'auto ✕', x.auto ? 'b-allow' : 'b-deny')} <span class="muted">${esc(x.evidence || '')}</span></td></tr>`).join('')}</tbody></table>
        <div class="grid g2" style="margin-top:8px">${field('Reviewer', 'architect.rai_reviewer', {tip: 'rai_review'})}
          <label class="f"><span>Review date</span>${inp('architect.rai_date', A(cfg).rai_date, {type: 'date'})}</label></div>
        <div class="muted" style="font-size:11px">Gate 3 (Pre-prod → Prod) needs all six reviewed. Exported in docs/AGENT_CARD.md.</div></div>`;
  }
  ACT.archreg = x => { const c = A(S.cur.cfg).compliance; const i = c.regulations.indexOf(x); i >= 0 ? c.regulations.splice(i, 1) : c.regulations.push(x); markDirty(); drawArch(S.cur.cfg, S.archJ); };
  ACT.archregadd = () => { const v = ($('#regnew').value || '').trim().slice(0, 60); if (!v) return toast('Type a regulation name', 1);
    const c = A(S.cur.cfg).compliance; if (!c.regulations.includes(v)) c.regulations.push(v); markDirty(); drawArch(S.cur.cfg, S.archJ); };

  // live recompute for the business tab (runs after the global data-bind handler has written the value)
  document.addEventListener('input', e => { if (S.sub === 'architect' && S.archTab === 'business' && e.target.closest && e.target.closest('[data-live]') && S.archJ) setTimeout(() => drawBiz(S.cur.cfg, S.archJ), 0); });

  // ================================================================ ALM · RELEASES
  const ENVS = ['test', 'preprod', 'prod'];
  SUBV.alm = async (v, cfg) => {
    v.innerHTML = `<h2 data-tip="alm">ALM · DEV → TEST → PRE-PROD → PROD${tipdot}</h2>
      <p class="muted">Application lifecycle for this agent. A release is a frozen, hashed copy of the project. It moves forward through three gates; each gate checks evidence that belongs to that exact version.
      Exported with the project: releases/, audit/changes.jsonl · CI: <code>python run.py --gate prod --approver &lt;name&gt;</code></p><div id="almbody"><div class="muted">loading…</div></div>`;
    let j;
    try { j = await api('/api/architect?name=' + nm()); } catch (e) { const b = $('#almbody'); if (b) b.innerHTML = `<div class="note bad">${esc(e.message)}</div>`; return; }
    if (S.sub !== 'alm' || !$('#almbody') || !S.cur || S.cur.cfg.name !== cfg.name) return;
    j._for = cfg.name; S.archJ = j; drawAlm(cfg, j);
  };

  function gateOk(j, tgt) { const g = j.gates[tgt]; if (!g) return null; return g.checks.every(c => c.ok || c.id === 'signoff'); }
  function pipeline(j) {
    const L = j.env_labels || {dev: 'Dev', test: 'Test', preprod: 'Pre-prod', prod: 'Prod'};
    const nodes = [['dev', 'working copy', 'dev'], ...ENVS.map(e => [e, j.envs[e] || '—', e])];
    const W = 860, H = 120, bw = 150, gap = (W - 4 * bw) / 3;
    const col = ok => ok == null ? ST.off : ok ? ST.allow : ST.ask;
    let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="release pipeline">`;
    nodes.forEach(([k, ver], i) => {
      const x = i * (bw + gap), on = k === 'dev' || !!j.envs[k];
      s += `<g data-tip="environments"><rect x="${x + 1}" y="22" width="${bw - 2}" height="64" rx="8" fill="#000" stroke="${on ? C[0] : '#262626'}" stroke-width="1.5"/>
        <text x="${x + bw / 2}" y="46" fill="#cfe" font-size="12" text-anchor="middle" letter-spacing="2">${esc(String(L[k] || k).split('(')[0].trim().toUpperCase())}</text>
        <text x="${x + bw / 2}" y="70" fill="${on ? C[0] : '#567'}" font-size="15" font-weight="700" text-anchor="middle">${esc(ver)}</text></g>`;
      if (i < 3) {
        const tgt = ENVS[i], ok = i === 0 ? gateOk(j, 'test') : gateOk(j, tgt), x1 = x + bw + 4, x2 = x + bw + gap - 6;
        s += `<g data-tip="gate${i + 1}"><line x1="${x1}" y1="54" x2="${x2}" y2="54" stroke="${col(ok)}" stroke-width="2"/><path d="M${x2} 54 l-8 -5 v10 z" fill="${col(ok)}"/>
          <text x="${(x1 + x2) / 2}" y="44" fill="${col(ok)}" font-size="12" font-weight="700" text-anchor="middle">G${i + 1}</text>
          <text x="${(x1 + x2) / 2}" y="76" fill="#789" font-size="10" text-anchor="middle">${ok == null ? 'nothing to move' : ok ? 'ready' : 'blocked'}</text>
          <rect x="${x1}" y="30" width="${x2 - x1}" height="52" fill="transparent"/></g>`;
      }
    });
    return s + '</svg>';
  }
  function gateList(checks, gate) {
    return checks.filter(c => c.gate === gate).map(c => {
      const pending = c.id === 'signoff';
      return `<div class="check ${c.ok ? 'ok' : pending ? '' : 'no'}"><span class="ic" style="${pending ? 'color:var(--y)' : ''}">${c.ok ? '✓' : pending ? '…' : '✕'}</span><span>${esc(c.label)}${pending ? ' ' + badge('at promotion', 'b-ask', 'separation_of_duties') : ''}
        ${c.detail ? `<div class="muted" style="font-size:10.5px">${esc(c.detail)}</div>` : ''}${!c.ok && !pending && c.fix && c.fix !== 'alm' ? ` <a class="lnk" style="font-size:11px" data-act="sub" data-arg="${esc(c.fix)}">fix on ${esc(c.fix.toUpperCase())} →</a>` : ''}</span></div>`; }).join('');
  }
  function drawAlm(cfg, j) {
    const el = $('#almbody'); if (!el) return;
    const reg = A(cfg).registry, L = j.env_labels || {};
    const g1 = j.gates.test, g2 = j.gates.preprod, g3 = j.gates.prod;
    const sum = (g, n) => { const x = g.checks.filter(c => c.gate === n); return `${x.filter(c => c.ok).length}/${x.length}`; };
    const firstRel = !j.releases.length;
    el.innerHTML = `${dirtyNote()}<div class="card">${pipeline(j)}</div>
      <div class="grid g3" style="margin-top:12px">
        <div class="card"><h3 data-tip="gate1">G1 · DEV → TEST${tipdot}</h3><div class="muted" style="font-size:11.5px">Subject: the working copy. Passing cuts an immutable release into Test.</div>
          ${gateList(g1.checks, 1)}
          <div class="k" style="margin-top:10px" data-tip="release">CUT A RELEASE${tipdot}</div>
          <div class="grid g2"><label class="f"><span>Version (semver)</span><input type="text" id="rel-ver" list="relvers" value="${esc(firstRel ? '1.0.0' : j.next_versions.patch)}"></label>
            <label class="f"><span>Maker</span><input type="text" id="rel-maker" value="${esc(reg.maker || '')}" placeholder="who built it"></label></div>
          <datalist id="relvers">${Object.entries(j.next_versions).map(([k, x]) => `<option value="${esc(x)}">${k}</option>`).join('')}</datalist>
          <label class="f"><span>Release note</span><input type="text" id="rel-note" placeholder="what changed"></label>
          <button class="btn pri sm" data-act="almrelease" style="margin-top:6px">CUT RELEASE → TEST</button>
          <div class="muted" style="font-size:10.5px;margin-top:4px">Run EVALS and SECURITY → red team first: their results must be from this exact version.</div></div>
        <div class="card"><h3 data-tip="gate2">G2 · TEST → PRE-PROD${tipdot}</h3>
          ${g2 ? `<div class="muted" style="font-size:11.5px">Subject: <b class="c">${esc(g2.subject)}</b> (in Test) · gate 1 re-checked: ${sum(g2, 1)}</div>${gateList(g2.checks, 2)}
            <label class="f" style="margin-top:8px"><span>Promoted by</span><input type="text" id="pro-by-preprod" value="${esc(reg.maker || '')}"></label>
            ${j.envs.preprod === g2.subject ? `<div class="note">${esc(g2.subject)} is already in Pre-prod.</div>` : `<button class="btn pri sm" data-act="almpromote" data-arg="preprod|${esc(g2.subject)}" style="margin-top:6px">PROMOTE ${esc(g2.subject)} → PRE-PROD</button>`}`
            : '<div class="muted" style="margin-top:8px">Nothing in Test yet: cut a release first.</div>'}</div>
        <div class="card"><h3 data-tip="gate3">G3 · PRE-PROD → PROD${tipdot}</h3>
          ${g3 ? `<div class="muted" style="font-size:11.5px">Subject: <b class="c">${esc(g3.subject)}</b> (in Pre-prod) · gates 1+2 re-checked: ${sum(g3, 1)} · ${sum(g3, 2)}</div>${gateList(g3.checks, 3)}
            <label class="f" style="margin-top:8px"><span data-tip="separation_of_duties">Approver (not the maker)</span><input type="text" id="pro-by-prod" value="${esc(reg.approver || '')}"></label>
            ${j.envs.prod === g3.subject ? `<div class="note">${esc(g3.subject)} is already in Prod.</div>` : `<button class="btn pri sm" data-act="almpromote" data-arg="prod|${esc(g3.subject)}" style="margin-top:6px">APPROVE + PROMOTE ${esc(g3.subject)} → PROD</button>`}`
            : '<div class="muted" style="margin-top:8px">Nothing in Pre-prod yet.</div>'}</div></div>

      <div class="sec-title"><h3 data-tip="release">RELEASES · results log per version${tipdot}</h3></div>
      <div class="card"><div class="row" style="align-items:center;margin-bottom:8px;gap:10px">
          <label class="f" style="margin:0"><span>Your name (for restore / rollback)</span><input type="text" id="alm-by" value="${esc(reg.approver || reg.maker || '')}" style="width:180px"></label>
          <label class="f" style="margin:0;flex:1"><span>Reason (rollback)</span><input type="text" id="alm-reason" placeholder="e.g. answers got worse after 1.1.0"></label></div>
        <div style="overflow:auto"><table class="t"><thead><tr><th>Version</th><th>In</th><th>Created</th><th>Maker</th><th>Note</th><th data-tip="bundle_hash">Hash${tipdot}</th><th>Files</th><th data-tip="evidence">Tests${tipdot}</th><th>Red team</th><th>Avg cost</th><th>p95</th><th data-tip="prompt_maturity">Prompt${tipdot}</th><th></th></tr></thead><tbody>
        ${j.releases.map(m => { const ev = m.evidence || {}, mo = ev.monitor || {}, inE = ENVS.filter(e => j.envs[e] === m.version);
          const others = ENVS.filter(e => j.envs[e] && j.envs[e] !== m.version);
          return `<tr><td data-tipt="${esc((m.history || []).map(h => `${new Date(h.ts * 1000).toLocaleString()} ${h.action} → ${h.env} by ${h.by || '?'}`).join('\n'))}"><b class="c">${esc(m.version)}</b></td>
          <td>${inE.map(e => badge(L[e] || e, 'b-allow', 'environments')).join(' ') || '<span class="muted">-</span>'}</td><td class="muted" style="font-size:11px;white-space:nowrap">${when(m.created)}</td>
          <td>${esc(m.maker || '-')}</td><td style="font-size:11.5px">${esc(m.note || '')}</td><td><code style="font-size:10.5px">${esc(m.sha)}</code></td>
          <td>${m.verified ? '<span class="g" data-tipt="Every file still matches the hash recorded at release time.">✓ intact</span>' : '<span class="r" data-tipt="A file in releases/ was changed after release.">✕ changed</span>'}</td>
          <td>${ev.evals ? `${ev.evals.passed}/${ev.evals.total}` : '-'}</td><td>${ev.redteam ? (ev.redteam.failed ? `<span class="r">${ev.redteam.failed} got through</span>` : '<span class="g">0 got through</span>') : '-'}</td>
          <td>${mo.runs ? '$' + (mo.avg_cost_usd || 0).toFixed(4) : '-'}</td><td>${mo.runs && mo.p95_latency_s != null ? mo.p95_latency_s + ' s' : '-'}</td><td>${ev.prompt ? `L${ev.prompt.level}` : '-'}</td>
          <td style="white-space:nowrap"><button class="btn sm" data-act="almrestore" data-arg="${esc(m.version)}" data-tip="restore">RESTORE</button>
            ${others.length ? `<select id="rb-${esc(m.version.replace(/\./g, '_'))}" style="width:auto">${others.map(e => `<option value="${e}">${esc(L[e] || e)} (now ${esc(j.envs[e])})</option>`).join('')}</select><button class="btn sm warn" data-act="almrollback" data-arg="${esc(m.version)}" data-tip="rollback">ROLL BACK TO THIS</button>` : ''}</td></tr>`; }).join('')
          || '<tr><td colspan="13" class="muted">No releases yet. Cut the first one at G1.</td></tr>'}</tbody></table></div>
        <div class="muted" style="font-size:11px;margin-top:6px">Releases are never edited. Restore makes the working copy a copy of a release again (the engine in harness/ always comes from this Forge). Rollback points an environment at an earlier release; it is recorded, never silent.</div></div>

      <div class="sec-title"><h3 data-tip="change_log">CHANGE LOG · every save, release, promotion and rollback${tipdot}</h3></div>
      <div class="card"><div class="row" style="align-items:center;gap:8px">${j.changes_ok ? badge('chain intact', 'b-allow', 'change_log') : badge('chain broken', 'b-deny', 'change_log')}<span class="muted" style="font-size:11.5px">${esc(j.changes_msg)} · CLI: python run.py --verify-changes</span></div>
        <div style="max-height:320px;overflow:auto;margin-top:6px"><table class="t"><thead><tr><th>When</th><th>Who</th><th>What</th><th>Changed</th><th>Detail</th></tr></thead><tbody>
        ${j.changes.map(c => `<tr><td class="muted" style="font-size:11px;white-space:nowrap">${esc((c.at || '').replace('T', ' '))}</td><td>${esc(c.actor || '?')}</td><td>${badge(c.action, c.action === 'rollback' ? 'b-ask' : c.action === 'promote' || c.action === 'release' ? 'b-allow' : 'b-off')}</td>
          <td style="font-size:11px">${(c.paths || []).slice(0, 6).map(esc).join(', ')}${(c.paths || []).length > 6 ? ` +${c.paths.length - 6} more` : ''}</td><td style="font-size:11.5px">${esc(c.detail || '')}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Nothing recorded yet. Every save from now on is logged (paths only, never values).</td></tr>'}</tbody></table></div>
        <div class="muted" style="font-size:11px;margin-top:6px">Each line carries a hash of the one before, so editing or deleting a line breaks the chain. Names are typed, not authenticated.</div></div>`;
  }
  const almErr = e => toast(e.message, 1);
  const gateFail = (r, what) => { const bad = (r.checks || []).filter(c => !c.ok).map(c => c.label); toast(`${what} refused by the gate: ${bad.slice(0, 3).join(' · ')}${bad.length > 3 ? ` (+${bad.length - 3} more)` : ''}`, 1); renderSub(); };
  ACT.almrelease = async () => {
    const version = $('#rel-ver').value.trim(), maker = $('#rel-maker').value.trim(), note = $('#rel-note').value.trim();
    if (!maker) return toast('Type the maker\'s name', 1);
    try { await saved(); const r = await api('/api/release', {name: S.cur.cfg.name, version, note, maker}); if (r.ok === false) return gateFail(r, 'Release'); toast(`Released ${version} → Test`); renderSub(); } catch (e) { almErr(e); }
  };
  ACT.almpromote = async a => {
    const [target, version] = a.split('|'); const by = ($('#pro-by-' + target) || {}).value || '';
    if (!by.trim()) return toast('Type who is promoting', 1);
    try { await saved(); const r = await api('/api/promote', {name: S.cur.cfg.name, version, target, by: by.trim()}); if (r.ok === false) return gateFail(r, 'Promotion'); toast(`${version} → ${target}`); renderSub(); } catch (e) { almErr(e); }
  };
  ACT.almrestore = async v => {
    if (!confirm(`Replace the working copy with release ${v}? Unreleased changes in agent.json, context and skills are overwritten (the change log keeps a record).`)) return;
    try { await saved(); await api('/api/restore', {name: S.cur.cfg.name, version: v, by: ($('#alm-by') || {}).value || ''}); toast('Working copy restored from ' + v);
      const p = await api('/api/project?name=' + nm()); S.cur.cfg = p.config || S.cur.cfg; S.cur.docs = p.docs || S.cur.docs; S.cur.dirty = false; const dt = document.querySelector('#dirty'); if (dt) dt.textContent = ''; renderSub(); } catch (e) { almErr(e); }
  };
  ACT.almrollback = async v => {
    const s = $('#rb-' + v.replace(/\./g, '_')); if (!s) return; const by = ($('#alm-by') || {}).value.trim(), reason = ($('#alm-reason') || {}).value.trim();
    if (!by || !reason) return toast('Type your name and a reason first', 1);
    try { await api('/api/rollback', {name: S.cur.cfg.name, env: s.value, version: v, by, reason}); toast(`${s.value} rolled back to ${v}`); renderSub(); } catch (e) { almErr(e); }
  };

  // ================================================================ MODEL · router (wraps the existing MODEL page)
  const baseModel = SUBV.model;
  const WHEN = ['any', 'complexity:simple', 'complexity:moderate', 'complexity:complex', 'min_complexity:moderate', 'min_complexity:complex',
    'type:summarization', 'type:classification', 'type:extraction', 'type:reasoning', 'type:conversation', 'keyword:'];
  const PRESETS = {
    cost: [{when: 'complexity:simple', tier: 'small', why: 'simple requests do not need the strong model'}, {when: 'type:classification', tier: 'small', why: 'classification is cheap work'}, {when: 'type:extraction', tier: 'small', why: 'extraction is cheap work'}],
    performance: [{when: 'complexity:simple', tier: 'small', why: 'fastest answer for short requests'}],
    accuracy: [{when: 'min_complexity:moderate', tier: 'strong', why: 'anything non-trivial gets the strongest model'}],
    hybrid: [{when: 'complexity:simple', tier: 'small', why: 'simple -> small model'}, {when: 'complexity:complex', tier: 'strong', why: 'complex -> strongest model'}]};
  const modelChoices = () => [...CLAUDE.map(c => ['anthropic/' + c.id, c.name]), ...[...new Set([...(S.status.ollama_models || []), ...LOCAL_SUGGEST])].filter(x => !/embed|bge|minilm/i.test(x)).map(x => ['ollama/' + x, x + ' (local)'])];
  SUBV.model = (v, cfg) => {
    baseModel(v, cfg);
    const r = cfg.router = cfg.router || {strategy: 'off', rules: [], fallback: {}, canary: {}}; r.rules = r.rules || []; r.fallback = r.fallback || {}; r.canary = r.canary || {};
    const on = r.strategy && r.strategy !== 'off', local = (cfg.privacy || {}).local_only;
    const ch = modelChoices(), m = cfg.model;
    S.rtSmall = S.rtSmall || (m.provider === 'anthropic' ? 'anthropic/claude-haiku-5-5' : 'ollama/' + ((S.status.ollama_models || []).find(x => !/embed|bge|minilm/i.test(x)) || LOCAL_SUGGEST[0]));
    S.rtStrong = S.rtStrong || (m.provider === 'mock' ? 'anthropic/claude-opus-5-5' : `${m.provider}/${m.id}`);
    const idList = `<datalist id="rtids">${ch.map(([k]) => `<option value="${esc(k.split('/').slice(1).join('/'))}">`).join('')}</datalist><datalist id="rtwhen">${WHEN.map(w => `<option value="${w}">`).join('')}</datalist>`;
    v.insertAdjacentHTML('beforeend', `<div class="card" style="margin-top:14px" id="rtcard"><h3 data-tip="model_router">MODEL ROUTER · the right model per request${tipdot}</h3>
      <p class="muted" style="font-size:12px;margin-top:0">Sends each request to a model picked by rules: small and cheap for simple work, the strong model for hard work, a canary for safe trials, a backup if the main one fails.
        The model above stays the default. Every decision is written to the trace (event <code>route</code>).</p>
      <div class="grid g3">${field('Strategy', 'router.strategy', {options: [['off', 'off: the model above answers everything'], ['cost', 'cost: cheapest model that can do the job'], ['performance', 'performance: fastest answer'], ['accuracy', 'accuracy: strongest model when it matters'], ['hybrid', 'hybrid: small for simple, strong for complex']], tip: 'model_router'})}
        <label class="f"><span>Small model (presets)</span><select id="rt-small">${ch.map(([k, l]) => `<option value="${esc(k)}" ${k === S.rtSmall ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <label class="f"><span>Strong model (presets)</span><select id="rt-strong">${ch.map(([k, l]) => `<option value="${esc(k)}" ${k === S.rtStrong ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label></div>
      <div class="row" style="align-items:center;gap:8px;margin:4px 0 8px"><span class="k">PRESET</span>${Object.keys(PRESETS).map(p => `<button class="btn sm" data-act="rtpreset" data-arg="${p}" data-tipt="${esc(PRESETS[p].map(x => `${x.when} → ${x.tier}: ${x.why}`).join(' · '))}">${p.toUpperCase()}</button>`).join('')}
        <span class="muted" style="font-size:11px">replaces the rules below</span></div>
      ${!on ? '<div class="note">Router is off: the rules below are kept but not used.</div>' : ''}
      <div style="overflow:auto"><table class="t"><thead><tr><th data-tip="router_rule">When${tipdot}</th><th>Provider</th><th>Model id</th><th>Effort</th><th>Why</th><th></th></tr></thead><tbody>
        ${r.rules.map((x, i) => `<tr><td>${inp(`router.rules.${i}.when`, x.when, {list: 'rtwhen', style: 'min-width:170px'})}</td>
          <td>${sel(`router.rules.${i}.provider`, ['anthropic', 'ollama', 'mock'], x.provider, 'style="width:auto"')}</td>
          <td>${inp(`router.rules.${i}.id`, x.id, {list: 'rtids', style: 'min-width:150px'})}</td>
          <td>${sel(`router.rules.${i}.effort`, [['', '-'], 'low', 'medium', 'high', 'xhigh', 'max'], x.effort, 'style="width:auto"')}</td>
          <td>${inp(`router.rules.${i}.why`, x.why, {ph: 'reason shown in the trace'})}</td><td><button class="btn sm" data-act="rtdel" data-arg="${i}">✕</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">No rules: pick a preset or add one. First matching rule wins; no match = the model above.</td></tr>'}</tbody></table></div>
      <button class="btn sm" data-act="rtadd" style="margin-top:6px">+ RULE</button>${idList}
      <div class="grid g2" style="margin-top:12px">
        <div><div class="k" data-tip="canary">CANARY · try a new model on a share of runs${tipdot}</div>
          <div class="grid g3">${field('Provider', 'router.canary.provider', {options: [['', '-'], 'anthropic', 'ollama', 'mock']})}${field('Model id', 'router.canary.id', {list: 'rtids'})}${field('% of runs', 'router.canary.percent', {type: 'int'})}</div></div>
        <div><div class="k" data-tip="backup_model">BACKUP MODEL · if the main model fails${tipdot}</div>
          <div class="grid g2">${field('Provider', 'router.fallback.provider', {options: [['', '-'], 'anthropic', 'ollama', 'mock']})}${field('Model id', 'router.fallback.id', {list: 'rtids'})}</div></div></div>
      <div class="k" style="margin-top:10px" data-tip="task_complexity">TRY IT · how a request would be routed${tipdot}</div>
      <div class="row"><input type="text" id="rtq" value="${esc(S.rtq || (cfg.evals && cfg.evals[0] && cfg.evals[0].task) || '')}" placeholder="type a request" style="flex:1"><button class="btn pri sm" data-act="rttry">ROUTE</button></div>
      <div id="rtres"></div>
      <div class="note ${local ? 'warn' : ''}">${local ? 'LOCAL-ONLY is on (MODEL CONTROLS): rules that point at a cloud model are skipped and the trace says why. Privacy wins over cost and speed.' : 'Privacy first: if you turn on local-only (MODEL CONTROLS), rules that point at cloud models are skipped.'}
        The classifier is a fast word-based heuristic (length, reasoning words, numbered steps, questions), not a model: check its choices in TRY IT and in traces.</div></div>`);
    $('#rt-small').onchange = e => { S.rtSmall = e.target.value; }; $('#rt-strong').onchange = e => { S.rtStrong = e.target.value; };
    const q = $('#rtq'); if (q) q.addEventListener('keydown', e => { if (e.key === 'Enter') ACT.rttry(); });
  };
  const splitPick = s => { const i = s.indexOf('/'); return {provider: s.slice(0, i), id: s.slice(i + 1)}; };
  ACT.rtpreset = p => { const r = S.cur.cfg.router; const small = splitPick($('#rt-small').value), strong = splitPick($('#rt-strong').value);
    r.rules = PRESETS[p].map(x => Object.assign({}, x.tier === 'small' ? small : strong, {when: x.when, why: x.why})); r.strategy = p; markDirty(); renderSub(); toast(`Preset ${p}: ${r.rules.length} rule(s)`); };
  ACT.rtadd = () => { const c = S.cur.cfg; c.router.rules.push({when: 'complexity:simple', provider: c.model.provider === 'mock' ? 'ollama' : c.model.provider, id: c.model.provider === 'anthropic' ? 'claude-haiku-5-5' : (LOCAL_SUGGEST[0] || ''), why: ''}); markDirty(); renderSub(); };
  ACT.rtdel = i => { S.cur.cfg.router.rules.splice(+i, 1); markDirty(); renderSub(); };
  ACT.rttry = async () => {
    const q = ($('#rtq') || {}).value || ''; if (!q.trim()) return toast('Type a request', 1); S.rtq = q;
    try { await saved(); const d = await api(`/api/route?name=${nm()}&q=${encodeURIComponent(q)}`); const el = $('#rtres'); if (!el) return;
      el.innerHTML = `<div class="grid g4" style="margin-top:8px"><div><div class="k">GOES TO</div><b class="c">${esc(d.provider)}/${esc(d.model)}</b> ${badge(d.where, d.where === 'local' ? 'b-allow' : 'b-ask', 'model_location')}</div>
        <div><div class="k">TYPE</div><b>${esc(d.type)}</b></div><div><div class="k" data-tip="task_complexity">COMPLEXITY${tipdot}</div><b>${esc(d.complexity)}</b> <span class="muted">score ${esc(String(d.score))}</span></div>
        <div><div class="k">BACKUP</div><span>${esc(d.fallback || 'none')}</span></div></div>
        <div class="muted" style="font-size:11.5px;margin-top:6px">why: ${esc(d.why)}${d.blocked ? ' ' + badge('privacy skip', 'b-deny', 'local_only') : ''}${d.changed ? ' · switched from the default model' : ''}</div>
        <div class="muted" style="font-size:11px">signals: ${esc(Array.isArray(d.signals) ? d.signals.join(', ') : String(d.signals || 'none'))}</div>`;
    } catch (e) { toast(e.message, 1); }
  };

  // ================================================================ INSTRUCTIONS · prompt standard + metadata + library (wraps the existing page)
  const basePrompt = SUBV.prompt;
  SUBV.prompt = (v, cfg) => {
    basePrompt(v, cfg); A(cfg);
    v.insertAdjacentHTML('beforeend', `<div class="grid g2" style="margin-top:14px">
      <div class="card"><h3 data-tip="prompt_pillars">PROMPT STANDARD · 4 pillars, patterns, pitfalls${tipdot}</h3><div id="pstd"><div class="muted">checking…</div></div></div>
      <div class="card"><h3 data-tip="prompt_metadata">PROMPT METADATA${tipdot}</h3>
        ${field('Purpose', 'architect.prompt.purpose', {ph: 'what this prompt is for'})}
        <div class="grid g2">${field('Owner', 'architect.prompt.owner')}${field('Version', 'architect.prompt.version', {ph: '1.0.0'})}
          <label class="f"><span>Last updated</span>${inp('architect.prompt.updated', cfg.architect.prompt.updated, {type: 'date'})}</label>
          ${field('Risk', 'architect.prompt.risk', {options: [['', '(not set)'], 'low', 'medium', 'high'], tip: 'risk_level'})}</div>
        ${field('Grounding sources it relies on (one per line)', 'architect.prompt.grounding', {type: 'list', rows: 2, ph: 'refund-policy.md\norders database'})}
        <div class="muted" style="font-size:11px">Level 5 needs this metadata, behaviour tests and at least one release.</div></div></div>
      <div class="card" style="margin-top:14px"><h3 data-tip="prompt_library">PROMPT LIBRARY · shared by every project in this Forge${tipdot}</h3>
        <div class="row" style="align-items:center;gap:8px"><input type="text" id="pl-title" placeholder="title, e.g. Support desk v1" value="${esc(cfg.name)}" style="flex:1">
          <button class="btn sm pri" data-act="plsave">SAVE CURRENT PROMPT</button>
          <input type="text" id="pl-rev" placeholder="reviewer name (for APPROVE)" style="width:200px"></div>
        <div id="plib" style="margin-top:8px"><div class="muted">loading…</div></div>
        <div class="muted" style="font-size:11px;margin-top:6px">Stored in library/prompts.json next to the Forge (not exported). Saving changed text makes a new version and resets it to draft; approval needs a reviewer who is not the owner (a typed name). Prompts that look like they contain a secret are refused.</div></div>`);
    const ta = $('[data-bind="system_prompt"]', v);
    if (ta) ta.addEventListener('input', () => { clearTimeout(S.plT); S.plT = setTimeout(lintPrompt, 500); });
    $$('[data-bind^="architect.prompt."]', v).forEach(x => x.addEventListener('change', () => { clearTimeout(S.plT); S.plT = setTimeout(lintPrompt, 200); }));
    lintPrompt(); loadLib();
  };
  async function lintPrompt() {
    const el = $('#pstd'); if (!el || !S.cur) return; const cfg = S.cur.cfg;
    let r; try { r = await api('/api/prompt/lint', {name: cfg.name, text: cfg.system_prompt || '', meta: A(cfg).prompt}); } catch (e) { el.innerHTML = `<div class="muted">${esc(e.message)}</div>`; return; }
    if (!$('#pstd')) return;
    el.innerHTML = `<div class="row" style="align-items:center;gap:10px"><div><div class="k" data-tip="prompt_maturity">MATURITY${tipdot}</div><div class="big" style="font-size:22px">L${r.level} · ${esc(r.level_name)}</div></div>
        <div style="flex:1"><div class="lvl">${[1, 2, 3, 4, 5].map(n => `<i class="${n <= r.level ? 'on' : ''}" data-tipt="Level ${n}"></i>`).join('')}</div><div class="muted" style="font-size:11px;margin-top:4px">next: ${esc(r.next)}</div></div></div>
      <div class="k" style="margin-top:8px">PILLARS</div>${r.pillars.map(p => check(p.ok, p.label)).join('')}
      <div class="k" style="margin-top:8px">PATTERNS</div><div>${r.patterns.map(p => `<span class="chip sm ${p.ok ? 'on' : ''}">${p.ok ? '✓ ' : ''}${esc(p.label)}</span>`).join('')}</div>
      <div class="k" style="margin-top:8px" data-tip="prompt_pitfalls">PITFALLS${tipdot}</div>${r.pitfalls.map(p => `<div class="check ${p.hit ? 'no' : 'ok'}"><span class="ic">${p.hit ? '✕' : '✓'}</span><span>${esc(p.label)}${p.hit ? '' : ' <span class="muted">(clear)</span>'}</span></div>`).join('')}
      <div class="muted" style="font-size:11px;margin-top:4px">${r.chars.toLocaleString()} characters · metadata ${r.metadata_ok ? '<span class="g">complete</span>' : '<span class="y">incomplete</span>'}</div>`;
  }
  async function loadLib() {
    const el = $('#plib'); if (!el) return;
    let items; try { items = await api('/api/prompts'); } catch (e) { el.innerHTML = `<div class="muted">${esc(e.message)}</div>`; return; }
    if (!$('#plib')) return; S.plib = items;
    const stc = {approved: 'b-allow', draft: 'b-ask', retired: 'b-off'};
    el.innerHTML = items.length ? `<div style="overflow:auto"><table class="t"><thead><tr><th>Title</th><th>Version</th><th>Status</th><th>Owner</th><th>Approved by</th><th>Risk</th><th>Level</th><th>Updated</th><th></th></tr></thead><tbody>
      ${items.map(x => `<tr><td data-tipt="${esc((x.purpose ? x.purpose + '\n\n' : '') + x.text.slice(0, 400))}"><b class="c">${esc(x.title)}</b><div class="muted" style="font-size:10.5px">${esc(x.source || '')}</div></td>
        <td>${esc(x.version)}</td><td>${badge(x.status, stc[x.status] || 'b-off', 'prompt_library')}</td><td>${esc(x.owner || '-')}</td><td>${esc(x.approved_by || '-')}</td><td>${esc(x.risk || '-')}</td>
        <td>L${x.lint ? x.lint.level : '?'}</td><td class="muted" style="font-size:11px">${esc(x.updated || '')}</td>
        <td style="white-space:nowrap"><button class="btn sm" data-act="pluse" data-arg="${esc(x.id)}">USE</button>${x.status === 'draft' ? `<button class="btn sm" data-act="plapprove" data-arg="${esc(x.id)}">APPROVE</button>` : ''}${x.status !== 'retired' ? `<button class="btn sm" data-act="plretire" data-arg="${esc(x.id)}">RETIRE</button>` : ''}<button class="btn sm warn" data-act="pldel" data-arg="${esc(x.id)}">✕</button></td></tr>`).join('')}</tbody></table></div>`
      : '<div class="muted">The library is empty. Save this project\'s prompt to start it.</div>';
  }
  const plPost = async (action, entry, extra = {}) => { await api('/api/prompts', Object.assign({action, entry}, extra)); await loadLib(); };
  ACT.plsave = async () => {
    const cfg = S.cur.cfg, meta = A(cfg).prompt, title = ($('#pl-title').value || '').trim(); if (!title) return toast('Give the prompt a title', 1);
    const old = (S.plib || []).find(x => x.title.toLowerCase() === title.toLowerCase());
    try { await plPost('save', {id: old ? old.id : '', title, text: cfg.system_prompt || '', purpose: meta.purpose || '', owner: meta.owner || '', version: old ? '' : (meta.version || '1.0.0'),
      risk: meta.risk || '', grounding: (meta.grounding || []).join(', '), source: cfg.name}); toast(old ? 'Saved as a new version (draft)' : 'Saved to the library (draft)'); } catch (e) { toast(e.message, 1); }
  };
  ACT.pluse = id => { const x = (S.plib || []).find(p => p.id === id); if (!x) return; if (x.status === 'retired' && !confirm('This prompt is retired. Use it anyway?')) return;
    S.cur.cfg.system_prompt = x.text; const m = A(S.cur.cfg).prompt; m.version = x.version; if (x.owner) m.owner = x.owner; if (x.purpose) m.purpose = x.purpose; markDirty(); renderSub(); toast('Prompt loaded: ' + x.title + ' ' + x.version); };
  ACT.plapprove = async id => { const by = ($('#pl-rev').value || '').trim(); if (!by) return toast('Type the reviewer\'s name first', 1);
    try { await plPost('approve', {id}, {by}); toast('Approved by ' + by); } catch (e) { toast(e.message, 1); } };
  ACT.plretire = async id => { try { await plPost('retire', {id}); toast('Retired'); } catch (e) { toast(e.message, 1); } };
  ACT.pldel = async id => { if (!confirm('Delete this prompt from the library?')) return; try { await plPost('delete', {id}); toast('Deleted'); } catch (e) { toast(e.message, 1); } };

  // ================================================================ EVALS · test plan (wraps the existing page)
  const TT = [['scenario', 'Scenario', 'The normal jobs, end to end'], ['edge', 'Edge cases', 'Ambiguous, incomplete or unusual requests'],
    ['safety', 'Safety + compliance', 'Sensitive data, roles, disallowed instructions, approvals'], ['reliability', 'Reliability', 'Limits and failure: loops stopped, guards, fallbacks'],
    ['usability', 'Usability', 'Clear, helpful answers people can act on']];
  const ttype = e => { if (TT.some(t => t[0] === e.type)) return e.type; const x = e.expect || {};
    if (['stopped', 'error'].includes(x.status) || e.mock_only) return 'reliability';
    if ((x.denied || []).length || (x.not_calls || []).length || (x.asks || []).length || e.role) return 'safety'; return 'scenario'; };
  const baseEvals = SUBV.evals;
  SUBV.evals = (v, cfg) => {
    baseEvals(v, cfg); A(cfg);
    const ev = cfg.evals || [], cov = Object.fromEntries(TT.map(t => [t[0], 0])); ev.forEach(e => cov[ttype(e)]++);
    const covered = Object.values(cov).filter(Boolean).length;
    const p = v.querySelector('p.muted');
    const card = `<div class="card" style="margin-bottom:12px"><h3 data-tip="test_plan">TEST PLAN · ${covered}/5 test types covered${tipdot}</h3>
      <div class="grid g5tt">${TT.map(([k, t, pl]) => `<div class="tt ${cov[k] ? 'ok' : ''}" data-tip="tt_${k}"><div class="k">${esc(t.toUpperCase())}</div><div class="big" style="font-size:20px">${cov[k]}</div><div class="muted" style="font-size:10.5px">${esc(pl)}</div></div>`).join('')}</div>
      <div class="grid g3" style="margin-top:8px">${field('Scope (what is and is not tested)', 'architect.test_plan.scope', {ta: true, rows: 2})}${field('Test data (where it comes from, masked?)', 'architect.test_plan.test_data', {ta: true, rows: 2})}${field('Who tests (roles)', 'architect.test_plan.roles', {ta: true, rows: 2})}</div>
      <div class="note">Gate 1 (ALM) needs every test passing on the exact version you release, plus a red-team run on it. A test's type is guessed from what it checks unless you set it below.
        Not covered by the Forge: load, concurrency and long-session tests. Use a load-testing tool against the deployed agent.</div></div>`;
    if (p) p.insertAdjacentHTML('afterend', card);
    $$('.toolrow', v).forEach((row, i) => { const e = ev[i]; if (!e) return;
      const h = row.querySelector('.row > .btn'); if (h) h.insertAdjacentHTML('beforebegin', `<label class="f" style="margin:0 8px 0 auto;width:220px" data-tip="test_types"><select data-bind="evals.${i}.type" data-rerender="1">
        <option value="" ${!e.type ? 'selected' : ''}>type: auto (${esc(ttype(Object.assign({}, e, {type: ''})))})</option>${TT.map(([k, t]) => `<option value="${k}" ${e.type === k ? 'selected' : ''}>type: ${esc(t)}</option>`).join('')}</select></label>`); });
  };
})();
