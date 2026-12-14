/* HARNESS//FORGE OS - v3 views: DATA (six practices for AI-ready business data) and MODEL CONTROLS
   (data access, action guardrails, monitoring criteria, privacy boundaries - per model). Uses window.FORGE. */
(function () {
  'use strict';
  const F = window.FORGE; if (!F) return;
  const {S, SUBV, ACT, api, field, esc, C, ST, fmtN, markDirty, renderSub, toast, tipdot, save} = F;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const nm = () => encodeURIComponent(S.cur.cfg.name);
  const saved = async () => { if (S.cur.dirty) await save(true); };
  const badge = (txt, cls, tip) => `<span class="badge ${cls}" ${tip ? `data-tip="${tip}"` : ''}>${esc(txt)}</span>`;
  const stBadge = s => badge(String(s || '').toUpperCase(), s === 'pass' ? 'b-allow' : s === 'fail' ? 'b-deny' : 'b-ask', 'data_practices');
  const FRC = {fresh: 'b-allow', due: 'b-ask', stale: 'b-deny', superseded: 'b-off', unknown: 'b-off', live: 'b-off', map: 'b-off'};
  const freshBadge = f => badge(f || '-', FRC[f] || 'b-off', 'freshness');
  const lvlBadge = l => badge(l === 'bad' ? 'BLOCKING' : l === 'warn' ? 'WARN' : 'INFO', l === 'bad' ? 'b-deny' : l === 'warn' ? 'b-ask' : 'b-off', 'quality_rules');
  const check = (ok, label) => `<div class="check ${ok ? 'ok' : 'no'}"><span class="ic">${ok ? '✓' : '✕'}</span><span>${esc(label)}</span></div>`;
  const dirtyNote = () => S.cur.dirty ? '<div class="note warn">Unsaved changes: press Ctrl+S (or RE-CHECK) to re-check against them.</div>' : '';
  const PLATFORMS = ['Local files (this project)', 'Microsoft Fabric / OneLake', 'Dataverse', 'Azure Blob / ADLS + Azure AI Search', 'SharePoint + Microsoft Graph connectors',
    'Snowflake', 'Databricks', 'BigQuery', 'Postgres + pgvector', 'S3 + OpenSearch'];
  const GOVTOOLS = ['This project (labels + rules in the repo)', 'Microsoft Purview', 'Collibra', 'DataHub', 'OpenMetadata', 'Unity Catalog', 'Atlan', 'Alation'];
  const daysSince = (d, today) => { const a = Date.parse(d), b = Date.parse(today); return isNaN(a) || isNaN(b) ? null : Math.round((b - a) / 864e5); };

  // ================================================================ DATA · SIX PRACTICES
  SUBV.data = async (v, cfg) => {
    if (S.dataFor !== cfg.name) { S.dataFor = cfg.name; S.dataDoc = null; S.dataQ = ''; S.dataRes = null; }
    v.innerHTML = `<h2 data-tip="data_practices">DATA · SIX PRACTICES FOR AI-READY BUSINESS DATA${tipdot}</h2>
      <p class="muted">How the business data this agent uses is organised, governed and kept current. Every check runs against the project's real files;
      retrieval enforces the policy on every request (labels, roles, freshness, quarantine), so this page is not just paperwork.</p><div id="dpbody"><div class="muted">checking…</div></div>`;
    let j;
    try { j = await api('/api/data?name=' + nm()); } catch (e) { const b = $('#dpbody'); if (b) b.innerHTML = `<div class="note bad">${esc(e.message)}</div>`; return; }
    if (S.sub !== 'data' || !$('#dpbody') || !S.cur || S.cur.cfg.name !== cfg.name) return;
    S.dataJ = j; drawData(cfg, j);
  };

  function drawData(cfg, j) {
    const cat = j.catalog, P = j.practices, d = cfg.data || (cfg.data = {}), docs = cat.sources.filter(s => s.kind === 'document');
    d.rules = d.rules || {}; d.role_access = d.role_access || {};
    const cnt = k => P.filter(p => p.status === k).length;
    if (!S.dataDoc || !docs.some(x => x.name === S.dataDoc)) S.dataDoc = (docs.find(x => x.issues.some(i => i.level !== 'info')) || docs[0] || {}).name || null;
    const roles = [...new Set(['operator', 'viewer', ...j.roles, ...Object.keys(d.role_access)])];
    $('#dpbody').innerHTML = `${dirtyNote()}
      <div class="row" style="align-items:center;margin-bottom:10px;gap:10px"><b>${cnt('pass')} pass · ${cnt('warn')} warn · ${cnt('fail')} fail</b>
        <button class="btn sm" data-act="datarecheck">↻ RE-CHECK</button><span class="muted" style="font-size:11.5px">exported as docs/DATA.md + data/catalog.json · CLI: python run.py --catalog / --data-lint</span></div>
      <div class="grid g3 pracs">${P.map(p => `<div class="card prac ${p.status}"><div class="row" style="justify-content:space-between;align-items:center"><b data-tip="prac_${p.key}">${p.n}. ${esc(p.title.toUpperCase())}${tipdot}</b>${stBadge(p.status)}</div>
        <p class="muted" style="font-size:11.5px;margin:4px 0 8px">${esc(p.plain)}</p>${p.checks.map(c => check(c.ok, c.label)).join('')}
        <div class="muted" style="font-size:11px;margin-top:6px">${esc(p.evidence)}${p.fix && p.fix !== 'data' ? ` · <a class="lnk" data-act="sub" data-arg="${p.fix}">open ${esc(p.fix.toUpperCase())} →</a>` : ''}</div></div>`).join('')}</div>

      ${(j.grounding || []).length ? `<div class="card" style="margin-top:12px"><h3 data-tip="grounding_quality">GROUNDING DATA QUALITY · five dimensions${tipdot}</h3>
        <div class="gq">${j.grounding.map(g => `<div class="gqr"><b data-tip="gq_${g.key}">${esc(g.title)}${tipdot}</b><div class="meter"><i style="width:${Math.max(2, Math.round(g.score * 100))}%;background:${{pass: ST.allow, warn: ST.ask, fail: ST.deny}[g.status] || ST.off}"></i></div>
          <span>${Math.round(g.score * 100)}%</span>${stBadge(g.status)}<span class="muted" style="font-size:11.5px">${esc(g.detail)}</span></div>`).join('')}</div>
        <div class="muted" style="font-size:11px;margin-top:6px">From the learning path's grounding-data module (accuracy, relevance, timeliness, cleanliness, availability). Scored from the same catalog as the six practices; 90%+ passes.</div></div>` : ''}
      <div class="grid g2" style="margin-top:12px">
        <div class="card"><h3 data-tip="centralize">1 · PLATFORM + GOVERNANCE TOOL${tipdot}</h3>
          ${field('Where the data lives (system of record)', 'data.platform', {list: 'platlist'})}${field('Governance / catalog tool', 'data.governance_tool', {list: 'govlist'})}
          <datalist id="platlist">${PLATFORMS.map(x => `<option value="${esc(x)}">`).join('')}</datalist><datalist id="govlist">${GOVTOOLS.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
          <div class="note">These are names you record in the catalog and the docs. The Forge does not connect to these services: the labels, roles, freshness and quality rules are enforced by <code>harness/</code> in this project. Mirror them in your platform's own tool.</div></div>
        <div class="card"><h3 data-tip="freshness">6 · AUTHORITATIVE + UP TO DATE${tipdot}</h3>
          <div class="grid g2">${field('Review every (days)', 'data.review_days', {type: 'int'})}${field('Stale after (days)', 'data.max_age_days', {type: 'int'})}</div>
          <div class="grid g2">${field('Stale documents', 'data.stale_policy', {options: [['exclude', 'exclude: never sent to the model'], ['warn', 'warn: sent, marked stale'], ['off', 'off']]})}
            ${field('Quality gate', 'data.quality_gate', {options: [['warn', 'warn: report only'], ['block', 'block: documents with a blocking issue are not retrievable'], ['off', 'off']], tip: 'quality_rules'})}</div>
          ${field('Rank authoritative and recent sources first', 'data.prefer_authoritative', {type: 'bool', tip: 'authoritative'})}
          ${field('Embed title, section and tags with each passage', 'data.enrich_embeddings', {type: 'bool', tip: 'embedding'})}</div>
      </div>

      <div class="sec-title"><h3 data-tip="freshness">FRESHNESS · days since each document was updated${tipdot}</h3></div>
      <div class="card"><div class="fresh">${docs.length ? docs.map(x => { const a = daysSince(x.updated, j.today); const w = a == null ? 0 : Math.min(100, a / Math.max(1, d.max_age_days || 365) * 100);
          return `<div class="fr" data-tipt="${esc(`${x.name}: ${x.freshness} · ${x.freshness_note}${x.review_by ? ' · review by ' + x.review_by : ''}`)}"><span class="c">${esc(x.name)}</span>${freshBadge(x.freshness)}
            <div class="meter"><i style="width:${Math.max(a == null ? 0 : 2, w)}%;background:${{fresh: ST.allow, due: ST.ask, stale: ST.deny}[x.freshness] || ST.off}"></i></div><span class="muted">${a == null ? 'no date' : a + ' days'}</span></div>`; }).join('')
        : '<div class="muted">No company documents yet. Add them on the CONTEXT page.</div>'}</div>
        <div class="muted" style="font-size:11px;margin-top:6px">Bar = age as a share of the stale limit (${d.max_age_days || 365} days). Review is due after ${d.review_days || 180} days unless a document sets its own review_days.</div></div>

      <div class="sec-title"><h3 data-tip="catalog">1 · CATALOG · every source the agent can reach${tipdot}</h3></div>
      <div class="card" style="overflow:auto"><table class="t"><thead><tr><th>Source</th><th>Kind</th><th>Owner</th><th>Updated</th><th>Freshness</th><th>Label</th><th data-tip="access_paths">Agent reaches it via${tipdot}</th><th>Issues</th></tr></thead><tbody>
        ${cat.sources.map(x => { const bad = x.issues.filter(i => i.level === 'bad').length, warn = x.issues.filter(i => i.level === 'warn').length;
          return `<tr class="${x.kind === 'document' ? 'clk' : ''} ${x.name === S.dataDoc ? 'sel' : ''}" ${x.kind === 'document' ? `data-act="datadoc" data-arg="${esc(x.name)}"` : ''}>
          <td><b class="c">${esc(x.name)}</b>${x.authoritative && x.kind === 'document' ? ' ' + badge('authoritative', 'b-allow', 'authoritative') : ''}${x.superseded_by ? ' ' + badge('→ ' + x.superseded_by, 'b-off', 'superseded') : ''}</td>
          <td class="muted">${esc(x.kind)}</td><td>${x.owner ? esc(x.owner) : '<span class="r">none</span>'}</td><td class="muted">${esc(x.updated || '-')}</td><td>${freshBadge(x.freshness)}</td>
          <td>${badge(x.label + (x.label_set ? '' : ' (default)'), 'b-off', 'classification')}</td><td style="font-size:11.5px">${(x.agent_paths || []).map(esc).join(', ') || '<span class="r">not reachable</span>'}</td>
          <td>${bad ? badge(bad + ' blocking', 'b-deny') : ''} ${warn ? badge(warn + ' warn', 'b-ask') : ''}${!bad && !warn ? '<span class="g">ok</span>' : ''}</td></tr>`; }).join('')}</tbody></table>
        <div class="muted" style="font-size:11px;margin-top:6px">Click a document to edit its metadata. ${cat.sources.find(s => s.kind === 'sql') ? 'SQL tables: ' + cat.sources.find(s => s.kind === 'sql').tables.map(t => `${esc(t.name)} (${t.rows} rows${t.documented ? '' : ', <span class="y">undescribed</span>'})`).join(', ') : ''}</div></div>

      <div class="grid" style="grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);margin-top:12px">
        <div class="card" id="dmeta"></div>
        <div class="card"><h3 data-tip="taxonomy">2 · NORMALIZE · taxonomy + quality rules${tipdot}</h3>
          ${field('Taxonomy: the agreed tags (one per line)', 'data.taxonomy', {type: 'list', rows: 4})}
          <div class="grid g2">${[['require_owner', 'Every document has an owner'], ['require_updated', "Every document has an 'updated' date"], ['require_tags', 'Every document has tags'],
            ['naming', 'File names: lowercase, - or _'], ['no_secrets', 'No secrets in documents'], ['no_pii_in_public', 'No personal data in public documents'],
            ['duplicates', 'Flag repeated text across documents'], ['schema_documented', 'Every SQL table is described']].map(([k, l]) => field(l, 'data.rules.' + k, {type: 'bool', tip: 'quality_rules'})).join('')}</div>
          ${field('Minimum length (characters)', 'data.rules.min_chars', {type: 'int'})}
          <button class="btn sm" data-act="dataautofill" data-tipt="Documents without a header get a title (first heading) and an 'updated' date (the file's last-modified date). Owner and tags are never guessed.">FILL TITLES + DATES FROM FILES</button></div>
      </div>

      <div class="grid g2" style="margin-top:12px">
        <div class="card"><h3 data-tip="role_access">5 · GOVERNANCE · access by role${tipdot}</h3>
          <p class="muted" style="font-size:12px;margin-top:0">Highest sensitivity label each role may retrieve. It can only tighten the project ceiling (<b>${esc((cfg.rag || {}).max_class || 'internal')}</b>, set on RAG).
          Applies to the agent, the data API and the MCP knowledge server.</p>
          <table class="t"><thead><tr><th>Role</th><th>May retrieve up to</th><th></th></tr></thead><tbody>
            ${Object.entries(d.role_access).map(([r, c]) => `<tr><td><b>${esc(r)}</b></td><td><select data-ra="${esc(r)}">${j.classes.map(x => `<option ${x === c ? 'selected' : ''}>${x}</option>`).join('')}</select></td>
              <td><button class="btn sm" data-act="radel" data-arg="${esc(r)}">✕</button></td></tr>`).join('') || '<tr><td colspan="3" class="muted">No role limits: every role sees up to the ceiling.</td></tr>'}</tbody></table>
          <div class="row" style="margin-top:8px"><input type="text" id="ranew" placeholder="role, e.g. viewer" list="rolelist" style="flex:1"><datalist id="rolelist">${roles.map(r => `<option value="${esc(r)}">`).join('')}</datalist>
            <select id="racls" style="width:auto">${j.classes.map(x => `<option>${x}</option>`).join('')}</select><button class="btn sm" data-act="raadd">ADD</button></div>
          ${field('Labels reviewed with the data owner', 'governance.data_classes_ok', {type: 'bool', tip: 'production_gate'})}</div>
        <div class="card"><h3 data-tip="role_access">TEST AS A ROLE · what retrieval returns${tipdot}</h3>
          <div class="row"><input type="text" id="dq" value="${esc(S.dataQ || '')}" placeholder="ask like a user would" style="flex:1">
            <select id="drole" style="width:auto">${['', ...roles].map(r => `<option value="${esc(r)}" ${r === S.dataRole ? 'selected' : ''}>${r || '(no role)'}</option>`).join('')}</select><button class="btn pri sm" data-act="datatest">SEARCH</button></div>
          <div id="dres" style="margin-top:8px"><div class="muted" style="font-size:12px">Shows the passages the model would get, and what was withheld and why (label, role, superseded, stale, quarantine).</div></div></div>
      </div>

      <div class="sec-title"><h3 data-tip="access_paths">4 · ACCESS PATHS · the same governed data, several ways in${tipdot}</h3></div>
      <div class="grid g2"><div class="card"><table class="t"><thead><tr><th>Path</th><th>Used by</th><th>Sources</th></tr></thead><tbody>
        ${accessRows(cat).map(([p, who, srcs]) => `<tr><td><b class="c">${esc(p)}</b></td><td class="muted">${esc(who)}</td><td style="font-size:11.5px">${srcs.map(esc).join(', ')}</td></tr>`).join('')}</tbody></table></div>
        <div class="card"><h3 data-tip="data_api">FOR OTHER SYSTEMS${tipdot}</h3>
          <p class="muted" style="font-size:12px;margin-top:0">Exported with the project. Both apply the same labels, role limits, freshness and quarantine as the agent.</p>
          <pre class="code" style="font-size:11px">python run.py --data-api --port 8830 --role viewer
curl "http://127.0.0.1:8830/search?q=refund&amp;k=3"
curl http://127.0.0.1:8830/catalog
# optional: set DATA_API_TOKEN to require a bearer token</pre>
          <pre class="code" style="font-size:11px">${esc(JSON.stringify({mcpServers: {[cfg.name + '-knowledge']: {command: 'python', args: ['mcp/knowledge_server.py'], env: {KNOWLEDGE_ROLE: 'viewer'}}}}, null, 1))}</pre>
          <div class="muted" style="font-size:11px">MCP tools: search_knowledge, get_catalog, lookup_component. Outside AI clients count as cloud: they get at most the cloud label limit (MODEL CONTROLS).</div></div></div>

      <div class="sec-title"><h3 data-tip="lineage">5 · LINEAGE · which answers used which document version${tipdot}</h3></div><div class="card" id="dlin"><div class="muted">loading…</div></div>
      <details class="card" style="margin-top:12px"><summary class="k" style="cursor:pointer">data/catalog.json preview</summary><pre class="code" style="max-height:360px">${esc(JSON.stringify(cat, null, 1))}</pre></details>`;
    drawMeta(cfg, j); loadLineage(); if (S.dataRes) drawTest(S.dataRes);
    $$('[data-ra]').forEach(s => s.onchange = () => { d.role_access[s.dataset.ra] = s.value; markDirty(); });
    const dq = $('#dq'); if (dq) dq.addEventListener('keydown', e => { if (e.key === 'Enter') ACT.datatest(); });
  }

  function accessRows(cat) {
    const m = new Map();
    cat.sources.forEach(s => (s.agent_paths || []).forEach(p => { const k = p.split(' (')[0]; if (!m.has(k)) m.set(k, []); m.get(k).push(s.name); }));
    const rows = [...m.entries()].map(([p, srcs]) => [p, 'the agent', srcs]);
    const docs = cat.sources.filter(s => s.kind === 'document').map(s => s.name);
    rows.push(['read-only data API', 'other systems', ['catalog', 'search over documents', 'graph', 'lineage']]);
    rows.push(['MCP knowledge server', 'other AI tools', docs.length ? ['documents', 'catalog', 'graph'] : ['catalog']]);
    rows.push(['search index (index/index.json)', 'any vector store', [docs.length + ' documents, embedded']]);
    return rows;
  }

  function drawMeta(cfg, j) {
    const el = $('#dmeta'); if (!el) return;
    const docs = j.catalog.sources.filter(s => s.kind === 'document'); const x = docs.find(s => s.name === S.dataDoc);
    if (!x) { el.innerHTML = '<h3>DOCUMENT METADATA</h3><div class="muted">No documents yet.</div>'; return; }
    const tax = (cfg.data || {}).taxonomy || [];
    el.innerHTML = `<div class="row" style="justify-content:space-between;align-items:center"><h3 data-tip="doc_metadata">2 · METADATA · ${esc(x.name)}${tipdot}</h3>${freshBadge(x.freshness)}</div>
      <div class="grid g2 dm">
        <label class="f"><span>Title</span><input type="text" id="dm-title" value="${esc(x.title === x.name ? '' : x.title)}"></label>
        <label class="f"><span data-tip="owner">Owner (team or person)</span><input type="text" id="dm-owner" value="${esc(x.owner)}" placeholder="e.g. team-support"></label>
        <label class="f"><span>Updated</span><input type="date" id="dm-updated" value="${esc(/^\d{4}-\d{2}-\d{2}$/.test(x.updated) ? x.updated : '')}"></label>
        <label class="f"><span>Review every (days, blank = project default)</span><input type="number" id="dm-review" min="1" value="${esc(String(x.review_days || ''))}" placeholder="${esc(String((cfg.data || {}).review_days || 180))}"></label>
        <label class="f"><span data-tip="taxonomy">Tags (comma separated)</span><input type="text" id="dm-tags" value="${esc((x.tags || []).join(', '))}" placeholder="${esc(tax.slice(0, 4).join(', '))}"></label>
        <label class="f"><span data-tip="superseded">Superseded by</span><select id="dm-sup"><option value="">(current)</option>${docs.filter(o => o.name !== x.name).map(o => `<option ${o.name === x.superseded_by ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select></label>
        <label class="f"><span>System of record</span><input type="text" id="dm-sor" value="${esc(x.system_of_record || '')}" placeholder="e.g. Helpdesk > Policies"></label>
        <label class="f"><span data-tip="classification">Sensitivity label</span><select id="dm-label">${j.classes.map(c => `<option ${c === x.label ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
      </div>
      <label class="tog" data-tip="authoritative"><input type="checkbox" id="dm-auth" ${x.authoritative ? 'checked' : ''}>Authoritative: the official version when documents disagree${tipdot}</label>
      ${tax.length ? `<div class="muted" style="font-size:11px">taxonomy: ${tax.map(esc).join(', ')}</div>` : ''}
      <div class="row" style="margin-top:8px"><button class="btn pri sm" data-act="datameta">SAVE HEADER</button><span class="muted" style="font-size:11px">writes the --- header at the top of context/docs/${esc(x.name)}; the text below it is untouched</span></div>
      <div style="margin-top:10px">${x.issues.length ? x.issues.map(i => `<div class="row" style="gap:6px;margin:3px 0;align-items:baseline">${lvlBadge(i.level)}<span style="font-size:12px">${esc(i.text)}</span></div>`).join('') : '<div class="g">✓ no issues</div>'}</div>`;
  }

  async function loadLineage() {
    const el = $('#dlin'); if (!el) return;
    try {
      const L = await api('/api/data/lineage?name=' + nm()); if (!$('#dlin')) return;
      const src = Object.entries(L.sources);
      if (!src.length) { el.innerHTML = `<div class="muted">No runs have used company documents yet (${L.scanned} trace(s) scanned). Run the agent from the RUN app; every passage it receives is recorded with its document version and date.</div>`; return; }
      el.innerHTML = `<div class="grid g2"><div><div class="k">PER DOCUMENT</div><table class="t"><thead><tr><th>Document</th><th>Runs</th><th>Versions seen</th><th>Built on an old version</th></tr></thead><tbody>
        ${src.map(([k, s]) => `<tr><td class="c">${esc(k)}${s.exists ? '' : ' ' + badge('deleted', 'b-deny')}</td><td>${s.runs}</td><td style="font-size:11px">${s.versions.map(v => `<code${v === s.current ? ' class="g"' : ''}>${esc(v)}</code>`).join(' ')}</td>
          <td>${s.old_version_runs ? badge(s.old_version_runs + ' run(s)', 'b-ask', 'lineage') : '<span class="g">none</span>'}</td></tr>`).join('')}</tbody></table>
          <div class="muted" style="font-size:11px">Green hash = the current version of the file.</div></div>
        <div><div class="k">RECENT RUNS</div><div style="max-height:260px;overflow:auto"><table class="t"><tbody>${L.runs.slice(0, 25).map(r => `<tr><td class="muted" style="white-space:nowrap;font-size:11px">${r.ts ? new Date(r.ts * 1000).toLocaleString() : esc(r.run)}</td>
          <td style="font-size:11.5px">${esc((r.task || '').slice(0, 80))}<div>${[...new Map(r.sources.map(s => [s.source + s.doc_sha, s])).values()].map(s => `<span class="chip sm ${s.old_version ? 'warn' : ''}" data-tipt="${esc(`${s.source} @ ${s.doc_sha || '-'} · updated ${s.updated || '?'} · via ${s.via}${s.old_version ? ' · OLDER VERSION than the current file' : ''}`)}">${esc(s.source)}${s.old_version ? ' ⚠' : ''}</span>`).join('')}</div></td></tr>`).join('')}</tbody></table></div></div></div>`;
    } catch (e) { el.innerHTML = `<div class="muted">${esc(e.message)}</div>`; }
  }

  function drawTest(r) {
    const el = $('#dres'); if (!el) return;
    el.innerHTML = `<div class="muted" style="font-size:11.5px;margin-bottom:6px">role <b>${esc(r.role || '(none)')}</b> sees up to <b>${esc(r.limit)}</b> · ${r.blocked} passage(s) above that hidden · ${r.ms} ms</div>
      ${r.hybrid.length ? r.hybrid.map((h, i) => `<div class="hit" data-tipt="${esc(h.text.slice(0, 320))}"><div class="row" style="justify-content:space-between"><b class="c">${i + 1}. ${esc(h.id)}</b><span>${freshBadge(h.fresh)} ${badge(h.cls, 'b-off')}</span></div>
        <div class="muted" style="font-size:10.5px">owner ${esc(h.owner || '?')} · updated ${esc(h.updated || '?')}${h.authoritative ? ' · <span class="g">authoritative</span>' : ''} · rank boost ×${h.boost}</div></div>`).join('') : '<div class="muted">no passages</div>'}
      ${(r.withheld || []).map(w => `<div class="row" style="gap:6px;margin-top:4px">${badge('withheld', 'b-ask')}<span style="font-size:11.5px">${esc(w.id)}: ${esc(w.why)}</span></div>`).join('')}
      ${(r.quarantined || []).map(id => `<div class="row" style="gap:6px;margin-top:4px">${badge('quarantined', 'b-deny', 'quarantine')}<span style="font-size:11.5px">${esc(id)}: instruction-like text</span></div>`).join('')}`;
  }

  ACT.datadoc = a => { S.dataDoc = a; $$('#dpbody tr.clk').forEach(r => r.classList.toggle('sel', r.dataset.arg === a)); if (S.dataJ) drawMeta(S.cur.cfg, S.dataJ); };
  ACT.datarecheck = async () => { try { await saved(); renderSub(); } catch (e) { toast(e.message, 1); } };
  ACT.datameta = async () => {
    const fn = S.dataDoc; if (!fn) return;
    const fields = {title: $('#dm-title').value, owner: $('#dm-owner').value, updated: $('#dm-updated').value, review_days: $('#dm-review').value,
      tags: $('#dm-tags').value, superseded_by: $('#dm-sup').value, system_of_record: $('#dm-sor').value, authoritative: $('#dm-auth').checked};
    try {
      await saved();
      const r = await api('/api/data/meta', {name: S.cur.cfg.name, filename: fn, fields});
      S.cur.docs[fn] = r.text;
      const lab = $('#dm-label').value;
      if (lab !== (S.cur.classes || {})[fn]) { await api('/api/classify', {name: S.cur.cfg.name, filename: fn, cls: lab}); S.cur.classes = Object.assign(S.cur.classes || {}, {[fn]: lab}); }
      toast('Header saved · ' + fn); renderSub();
    } catch (e) { toast(e.message, 1); }
  };
  ACT.dataautofill = async () => { try { await saved(); const r = await api('/api/data/autofill', {name: S.cur.cfg.name}); toast(r.changed.length ? `Filled ${r.changed.length} document(s): ${r.changed.map(c => c.file).join(', ')}` : 'Every document already has a title and date');
    const p = await api('/api/project?name=' + nm()); S.cur.docs = p.docs; renderSub(); } catch (e) { toast(e.message, 1); } };
  ACT.raadd = () => { const r = ($('#ranew').value || '').trim().replace(/[^\w\-]/g, '').slice(0, 40); if (!r) return toast('Type a role name', 1);
    const d = S.cur.cfg.data; d.role_access = d.role_access || {}; d.role_access[r] = $('#racls').value; markDirty(); if (S.dataJ) drawData(S.cur.cfg, S.dataJ); };
  ACT.radel = a => { delete S.cur.cfg.data.role_access[a]; markDirty(); if (S.dataJ) drawData(S.cur.cfg, S.dataJ); };
  ACT.datatest = async () => { const q = ($('#dq') || {}).value; if (!q) return toast('Type a question', 1); S.dataQ = q; S.dataRole = $('#drole').value;
    try { await saved(); const r = await api(`/api/rag/search?name=${nm()}&k=4&q=${encodeURIComponent(q)}&role=${encodeURIComponent(S.dataRole)}`); S.dataRes = r; drawTest(r); } catch (e) { toast(e.message, 1); } };

  // ================================================================ MODEL CONTROLS
  const OPS = ['>', '>=', '<', '<=', '==', '!='];
  const COND_OPS = ['>', '>=', '<', '<=', '==', '!=', 'contains', 'matches'];
  SUBV.controls = async (v, cfg) => {
    v.innerHTML = `<h2 data-tip="model_controls">MODEL CONTROLS · DATA · ACTIONS · MONITORING · PRIVACY${tipdot}</h2>
      <p class="muted">What each model may see, what it may do, what is watched, and what never leaves. All four are enforced in code by <code>harness/</code>, not by asking the model.
      Exported as docs/MODEL_CONTROLS.md · CLI: python run.py --controls / --monitor</p><div id="ctlbody"><div class="muted">loading…</div></div>`;
    let j;
    try { j = await api('/api/controls?name=' + nm()); } catch (e) { const b = $('#ctlbody'); if (b) b.innerHTML = `<div class="note bad">${esc(e.message)}</div>`; return; }
    if (S.sub !== 'controls' || !$('#ctlbody') || !S.cur || S.cur.cfg.name !== cfg.name) return;
    S.ctlJ = j; drawControls(cfg, j);
  };

  function drawControls(cfg, j) {
    cfg.guards = cfg.guards || {}; cfg.privacy = cfg.privacy || {}; cfg.monitoring = cfg.monitoring || {criteria: []}; cfg.observability = cfg.observability || {};
    const pv = cfg.privacy, mon = j.monitor, M = mon.metrics, tools = cfg.tools;
    const whereB = w => badge(w, w === 'local' ? 'b-allow' : 'b-ask', 'model_location');
    const permCnt = p => `<span class="g">${p.allow} allow</span> · <span class="y">${p.ask} ask</span> · <span class="r">${p.deny} deny</span>`;
    const crit = cfg.monitoring.criteria || (cfg.monitoring.criteria = []);
    const now = c => mon.criteria.find(x => x.metric === c.metric && x.op === c.op && +x.value === +c.value);
    $('#ctlbody').innerHTML = `${dirtyNote()}
      <div class="card"><h3 data-tip="model_controls">PER MODEL${tipdot}</h3><div style="overflow:auto"><table class="t"><thead><tr><th>Model</th><th>Provider / id</th><th data-tip="model_location">Runs${tipdot}</th><th data-tip="classification">Most sensitive data it may receive${tipdot}</th><th data-tip="pii">Personal data${tipdot}</th><th>Tools it may invoke</th></tr></thead><tbody>
        ${j.models.map(m => `<tr><td><b>${esc(m.name)}</b><div class="muted" style="font-size:10.5px">${esc(m.kind)}</div></td><td class="c">${esc(m.provider)} / ${esc(m.model)}</td><td>${whereB(m.where)}</td>
          <td>${badge(m.max_class, 'b-off', 'classification')}</td><td style="font-size:11.5px">${esc(m.pii)}</td><td style="font-size:11.5px">${m.kind === 'embedder' ? '<span class="muted">none</span>' : permCnt(m.perms)}${m.tools.length ? `<div class="muted" style="font-size:10.5px">${m.tools.map(esc).join(', ')}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>
        ${j.boundary.length ? `<div class="note ${pv.local_only ? 'bad' : ''}">${pv.local_only ? 'LOCAL-ONLY is on and these would leave this machine, so runs are refused: ' : 'Leaves this machine: '}${j.boundary.map(esc).join('; ')}</div>` : '<div class="note">Every model runs on this machine: nothing is sent to a model provider.</div>'}</div>

      <div class="grid g2 ctl4" style="margin-top:12px">
        <div class="card"><h3 data-tip="data_access">1 · DATA ACCESS CONTROLS${tipdot}</h3>
          <div class="grid g2">${field('Ceiling for every model', 'rag.max_class', {options: j.classes, tip: 'classification'})}${field('Cloud models + outside AI clients get at most', 'privacy.cloud_max_class', {options: j.classes, tip: 'cloud_boundary'})}</div>
          <div class="kv"><span>Per role</span><b>${Object.entries((cfg.data || {}).role_access || {}).map(([r, c]) => `${esc(r)} ≤ ${esc(c)}`).join(', ') || 'none'} <a class="lnk" data-act="sub" data-arg="data">edit on DATA →</a></b></div>
          <div class="kv"><span>Files</span><b>only ${esc((cfg.scopes || {}).workspace || 'workspace')}/ · secrets files blocked</b></div>
          <div class="kv"><span>SQL</span><b>read-only · one SELECT · ${esc(String((cfg.security || {}).sql_max_rows || 200))} rows max</b></div>
          <div class="kv"><span>Web</span><b>${((cfg.scopes || {}).domains || []).map(esc).join(', ') || 'no domains'} <a class="lnk" data-act="sub" data-arg="tools">edit on TOOLS →</a></b></div>
          <div class="kv"><span>Documents</span><b>superseded never · stale: ${esc((cfg.data || {}).stale_policy || 'exclude')} · injected passages quarantined</b></div>
          ${j.index.kept_from_cloud ? `<div class="note warn">${j.index.kept_from_cloud} passage(s) are above the cloud limit, so the cloud embedder never receives them and they are not in the index. Use a local embedder to include them.</div>` : ''}</div>

        <div class="card"><h3 data-tip="privacy_boundary">4 · PRIVACY BOUNDARIES${tipdot}</h3>
          ${field('Personal data sent to the model', 'privacy.pii_to_model', {options: [['off', 'off: sent as written'], ['mask', 'mask: [EMAIL], the model and tools never see it'], ['pseudonymize', 'pseudonymize: [EMAIL_1], tools still get the real value']], tip: 'pseudonymize'})}
          <div class="row pii">${Object.entries(j.pii_types).map(([k, l]) => `<label class="tog"><input type="checkbox" data-pii="${k}" ${(pv.pii_types || []).includes(k) ? 'checked' : ''}>${esc(l)}</label>`).join('')}</div>
          <div class="grid g2">${field('Mask personal data in traces + audit log', 'privacy.mask_pii_in_traces', {type: 'bool', tip: 'pii'})}${field('Store full prompts in traces', 'observability.log_prompts', {type: 'bool', tip: 'trace'})}
            ${field('Local models only (refuse cloud)', 'privacy.local_only', {type: 'bool', tip: 'local_only'})}${field('Delete traces after (days, 0 = keep)', 'privacy.trace_retention_days', {type: 'int', tip: 'retention'})}</div>
          ${(cfg.memory || {}).enabled ? field('Long-term memory expires after (days)', 'memory.ttl_days', {type: 'int', tip: 'memory'}) : ''}
          <div class="k" style="margin-top:8px">TRY IT</div><textarea id="pvt" rows="2">${esc(S.pvt || 'Refund order KO-1042 for jane.doe@example.com, card 4111 1111 1111 1111, call +27 82 555 1234')}</textarea>
          <button class="btn sm" data-act="pvtest" style="margin-top:6px">SHOW WHAT THE MODEL SEES</button><div id="pvres"></div></div>

        <div class="card" style="grid-column:1/-1"><h3 data-tip="guard">2 · GUARDRAILS FOR ACTIONS + TOOL INVOCATION${tipdot}</h3>
          <div class="grid g3">${field('Max turns', 'guards.max_turns', {type: 'int'})}${field('Max $ per run', 'guards.max_cost_usd', {type: 'num', step: '0.05'})}${field('Max seconds', 'guards.max_seconds', {type: 'int'})}
            ${field('Max tool calls per run (0 = no limit)', 'guards.max_tool_calls', {type: 'int'})}${field('Same call max', 'guards.repeat_limit', {type: 'int'})}${field('Per-tool rate limit (0 = off)', 'guards.tool_rate_limit', {type: 'int'})}</div>
          <div class="grid g2">${field('Unknown tools', 'guards.unknown_tools', {options: [['deny', 'deny'], ['ask', 'ask a human']]})}
            ${field('Dry run', 'guards.dry_run', {options: [['off', 'off: tools really run'], ['risky', 'risky: approval / high-risk tools are simulated'], ['all', 'all: every tool is simulated']], tip: 'dry_run'})}</div>
          <div style="overflow:auto"><table class="t ctlt"><thead><tr><th>Tool</th><th>Permission</th><th data-tip="max_calls">Max / run${tipdot}</th><th data-tip="dry_run">Dry run${tipdot}</th><th data-tip="condition">Conditions on its arguments${tipdot}</th></tr></thead><tbody>
            ${tools.map((t, i) => t.permission === 'off' ? '' : `<tr><td><b class="c">${esc(t.name)}</b><div class="muted" style="font-size:10.5px">${esc(t.risk || '?')} risk${(t.roles || []).length ? ' · roles: ' + t.roles.map(esc).join(', ') : ''}</div></td>
              <td><select data-bind="tools.${i}.permission">${['allow', 'ask', 'deny', 'off'].map(p => `<option ${t.permission === p ? 'selected' : ''}>${p}</option>`).join('')}</select></td>
              <td><input type="number" min="0" style="width:64px" data-bind="tools.${i}.max_calls" data-type="int" value="${esc(String(t.max_calls || 0))}"></td>
              <td><input type="checkbox" data-bind="tools.${i}.dry_run" data-type="bool" ${t.dry_run ? 'checked' : ''}></td>
              <td>${(t.conditions || []).map((c, k) => `<span class="chip sm cond ${c.then}" data-tipt="${esc(c.why || '')}">if ${esc(c.field)} ${esc(c.op)} ${esc(c.value)} → ${esc(c.then)} <b data-act="delcond" data-arg="${i}:${k}">✕</b></span>`).join('')}
                ${S.condFor === i ? condForm(t, i) : `<span class="chip sm" data-act="condform" data-arg="${i}">+ condition</span>`}</td></tr>`).join('')}</tbody></table></div>
          <div class="muted" style="font-size:11px">Conditions look at a call's arguments and can only make a tool stricter (allow → ask → deny). Example: refunds above 200 → deny.</div></div>

        <div class="card" style="grid-column:1/-1"><h3 data-tip="monitoring_criteria">3 · MONITORING CRITERIA${tipdot}</h3>
          <div class="grid g3">${field('Monitoring on', 'monitoring.enabled', {type: 'bool'})}${field('Window (recent runs)', 'monitoring.window_runs', {type: 'int'})}${field('Alert webhook env var (optional)', 'monitoring.alert_webhook_env', {ph: 'ALERT_WEBHOOK_URL', tip: 'alert'})}</div>
          <div class="grid g4">${field('Ops review every (days)', 'monitoring.review_days', {type: 'int', tip: 'ops_review'})}
            <label class="f"><span data-tip="ops_review">Last ops review</span><input type="date" data-bind="monitoring.last_review" value="${esc(cfg.monitoring.last_review || '')}"></label>
            ${field('SLO: p95 answer time at most (s, 0 = none)', 'monitoring.slo_p95_latency_s', {type: 'num', step: 'any', tip: 'slo'})}${field('SLO: success without a human at least (0-1, 0 = none)', 'monitoring.slo_success_rate', {type: 'num', step: '0.05', tip: 'slo'})}</div>
          <div class="row" style="gap:6px;align-items:center;margin:2px 0 8px"><span class="k" data-tip="monitoring_layers">LAYERS${tipdot}</span>${(mon.layers || []).map(l => `<span class="chip sm ${l.criteria ? 'on' : 'warn'}" data-tipt="${esc(`${l.title}: ${l.plain}. ${l.criteria} criteria watch this layer.`)}">${esc(l.title)} · ${l.criteria}</span>`).join('')}
            <span class="muted" style="font-size:11px">${(mon.layers || []).filter(l => l.criteria).length}/${(mon.layers || []).length} layers watched · ALM Gate 2 needs 4+</span></div>
          ${opsLine(mon.ops || {})}
          <div style="overflow:auto"><table class="t ctlt"><thead><tr><th>Metric</th><th>Alert when</th><th>Severity</th><th>Now</th><th></th></tr></thead><tbody>
            ${crit.map((c, k) => { const n = now(c); return `<tr><td><select data-bind="monitoring.criteria.${k}.metric" data-rerender="1">${Object.entries(M).map(([m, x]) => `<option value="${m}" ${m === c.metric ? 'selected' : ''}>${m} (${x.scope}${x.layer ? ' · ' + x.layer : ''})</option>`).join('')}</select>
                <div class="muted" style="font-size:10.5px">${esc((M[c.metric] || {}).plain || '')}</div></td>
              <td style="white-space:nowrap"><select style="width:auto" data-bind="monitoring.criteria.${k}.op">${OPS.map(o => `<option ${o === c.op ? 'selected' : ''}>${o}</option>`).join('')}</select>
                <input type="number" step="any" style="width:80px" data-bind="monitoring.criteria.${k}.value" data-type="num" value="${esc(String(c.value))}"></td>
              <td><select style="width:auto" data-bind="monitoring.criteria.${k}.severity">${['warn', 'critical'].map(s => `<option ${s === c.severity ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
              <td style="font-size:11.5px;white-space:nowrap">${n ? (n.ok === null ? '<span class="muted">no data</span>' : `${n.ok ? '<span class="g">✓ ok</span>' : `<span class="${c.severity === 'critical' ? 'r' : 'y'}">✕ crossed</span>`} <span class="muted">${esc(String(n.current))}</span>`) : '<span class="muted">save to check</span>'}</td>
              <td><button class="btn sm" data-act="delcrit" data-arg="${k}">✕</button></td></tr>`; }).join('')}</tbody></table></div>
          <div class="row" style="margin-top:6px"><button class="btn sm" data-act="addcrit">+ CRITERION</button><button class="btn sm" data-act="ctlrecheck">↻ CHECK NOW</button>
            <span class="muted" style="font-size:11px">${mon.runs.length} recent run(s) · ${mon.critical} critical crossed</span></div>
          <div class="k" style="margin-top:10px">TOOL CALLS PER RUN · by outcome</div><div id="ctlbars"></div>
          <div class="k" style="margin-top:8px" data-tip="alert">LATEST ALERTS${tipdot}</div><div style="max-height:150px;overflow:auto">${mon.alerts.length ? mon.alerts.slice(0, 12).map(a => `<div class="row" style="gap:6px;font-size:11.5px;margin:2px 0">${badge(a.severity, a.severity === 'critical' ? 'b-deny' : 'b-ask')}<span>${esc(a.metric)} = ${esc(String(a.value))} (alert when ${esc(a.op)} ${esc(String(a.threshold))})</span><span class="muted">${a.ts ? new Date(a.ts * 1000).toLocaleString() : ''}</span></div>`).join('') : '<div class="muted" style="font-size:11.5px">No alerts. They appear here, in the trace and in logs/alerts.jsonl (numbers only, never the request or answer).</div>'}</div></div>
      </div>`;
    const runs = mon.runs.slice(0, 24).reverse(), el = $('#ctlbars');
    if (el) { if (!runs.length) el.innerHTML = '<div class="muted" style="font-size:11.5px">No runs yet (behaviour-test runs are not counted).</div>';
      else Charts.bars(el, {labels: runs.map(r => new Date(r.ts * 1000).toTimeString().slice(0, 5)), series: [
        {name: 'ran', color: ST.allow, values: runs.map(r => Math.max(0, r.metrics.tool_calls - r.metrics.approvals_asked - r.metrics.denied_calls))},
        {name: 'needed approval', color: ST.ask, values: runs.map(r => r.metrics.approvals_asked)},
        {name: 'blocked', color: ST.deny, values: runs.map(r => r.metrics.denied_calls)}]}); }
    $$('[data-pii]').forEach(x => x.onchange = () => { const s = new Set(pv.pii_types || []); x.checked ? s.add(x.dataset.pii) : s.delete(x.dataset.pii); pv.pii_types = [...s]; markDirty(); });
  }

  function opsLine(o) {
    const rv = o.next_review ? (o.review_due ? `<span class="r">ops review due since ${esc(o.next_review)}</span>` : `next ops review ${esc(o.next_review)}`) : '<span class="y">no ops review recorded yet</span>';
    const sl = (o.slos || []).map(s => `<span class="chip sm ${s.current == null ? '' : s.ok ? 'on' : 'warn'}" data-tip="slo">${esc(s.name)} ${esc(s.target)}: ${s.current == null ? 'no data' : esc(String(s.current)) + (s.ok ? ' ✓' : ' ✕')}</span>`).join('');
    return `<div class="row" style="gap:6px;align-items:center;font-size:11.5px;margin-bottom:6px"><span data-tip="ops_review">${rv}</span>${sl || '<span class="muted">no SLOs set</span>'}</div>`;
  }
  function condForm(t, i) {
    const props = Object.keys(((t.schema || {}).properties) || {});
    return `<div class="condf"><select id="cf-field" style="width:auto">${props.map(p => `<option>${esc(p)}</option>`).join('')}</select>
      <select id="cf-op" style="width:auto">${COND_OPS.map(o => `<option>${o}</option>`).join('')}</select><input type="text" id="cf-val" placeholder="value" style="width:90px">
      <select id="cf-then" style="width:auto"><option value="ask">→ ask</option><option value="deny">→ deny</option></select>
      <input type="text" id="cf-why" placeholder="reason the model is told" style="width:180px"><button class="btn sm pri" data-act="addcond" data-arg="${i}">ADD</button><button class="btn sm" data-act="condform" data-arg="">✕</button></div>`;
  }
  ACT.condform = a => { S.condFor = a === '' ? null : +a; if (S.ctlJ) drawControls(S.cur.cfg, S.ctlJ); };
  ACT.addcond = a => { const t = S.cur.cfg.tools[+a]; const f = $('#cf-field').value, v = $('#cf-val').value.trim(); if (!f || !v) return toast('Pick an argument and a value', 1);
    t.conditions = t.conditions || []; t.conditions.push({field: f, op: $('#cf-op').value, value: v, then: $('#cf-then').value, why: $('#cf-why').value.trim()}); S.condFor = null; markDirty(); drawControls(S.cur.cfg, S.ctlJ); };
  ACT.delcond = a => { const [i, k] = a.split(':').map(Number); const t = S.cur.cfg.tools[i]; t.conditions.splice(k, 1); if (!t.conditions.length) delete t.conditions; markDirty(); drawControls(S.cur.cfg, S.ctlJ); };
  ACT.addcrit = () => { S.cur.cfg.monitoring.criteria.push({metric: 'cost_usd', op: '>', value: 1, severity: 'warn'}); markDirty(); drawControls(S.cur.cfg, S.ctlJ); };
  ACT.delcrit = a => { S.cur.cfg.monitoring.criteria.splice(+a, 1); markDirty(); drawControls(S.cur.cfg, S.ctlJ); };
  ACT.ctlrecheck = async () => { try { await saved(); renderSub(); } catch (e) { toast(e.message, 1); } };
  ACT.pvtest = async () => { const text = $('#pvt').value; S.pvt = text;
    try { await saved(); const mode = (S.cur.cfg.privacy || {}).pii_to_model; const r = await api('/api/privacy/test', {name: S.cur.cfg.name, text, mode: mode === 'off' ? 'pseudonymize' : mode});
      $('#pvres').innerHTML = `${mode === 'off' ? '<div class="note warn">Personal data is OFF (sent as written). Preview shows pseudonymize:</div>' : ''}
        <div class="k" style="margin-top:6px">THE MODEL SEES</div><pre class="code" style="white-space:pre-wrap">${esc(r.masked)}</pre>
        <div class="k">TOOLS + THE USER GET BACK</div><pre class="code" style="white-space:pre-wrap">${esc(mode === 'mask' ? r.masked : r.restored)}</pre><div class="muted" style="font-size:11px">${r.count} item(s) hidden</div>`;
    } catch (e) { toast(e.message, 1); } };
})();
