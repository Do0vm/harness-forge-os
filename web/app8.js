/* HARNESS//FORGE v8: Microsoft-suite shell, in the same look as Forge Studio.
   - Title bar: brand | a command box in the middle (Ctrl+K) | EXPLAIN.
   - Command palette: jump to any page, builder view, template, project, CLI command or Codex term.
   - Status bar: project, Ollama, Claude SDK, clock (moved out of the title bar).
   It only moves existing elements and adds new ones: every id the other scripts use stays in the page. */
(function () {
  'use strict';
  const F = window.FORGE; if (!F) return;
  const $ = (s, r = document) => r.querySelector(s), esc = F.esc;
  document.body.classList.add('suite');
  const brand = $('#top .brand');  // the square mark comes from suite.css: drop the old glyph so there is one logo
  if (brand && brand.firstChild && brand.firstChild.nodeType === 3) brand.firstChild.textContent = brand.firstChild.textContent.replace(/^\s*\u2B22\s*/, '');

  // ---------------------------------------------------------------- title bar + status bar
  const top = $('#top'), crumb = $('#crumb'), status = $('#top .status');
  const box = document.createElement('button');
  box.id = 'fcmdbox'; box.type = 'button';
  box.setAttribute('data-tipt', 'Search pages, builder views, templates, projects, commands and Codex terms (Ctrl+K).');
  box.innerHTML = '<span class="ic">⌕</span><span id="fcmdlabel">Search Harness Forge</span><kbd>Ctrl+K</kbd>';
  top.insertBefore(box, status);
  const sb = document.createElement('footer');
  sb.id = 'fstatus'; sb.setAttribute('role', 'status');
  sb.innerHTML = '<span class="si accent" data-tipt="Harness Forge OS">◆ FORGE</span>';
  crumb.classList.add('si'); sb.appendChild(crumb);
  const sp = document.createElement('span'); sp.className = 'sp'; sb.appendChild(sp);
  ['#st-ollama', '#st-claude', '#clock'].forEach(s => { const el = $(s); if (el) sb.appendChild(el); });
  document.body.appendChild(sb);
  const label = () => { const t = $('#wintitle'); $('#fcmdlabel').textContent = (t ? t.textContent + ' · ' : '') + 'Harness Forge'; };
  new MutationObserver(label).observe($('#wintitle'), {childList: true, characterData: true, subtree: true}); label();

  // ---------------------------------------------------------------- command palette
  const pal = document.createElement('div');
  pal.id = 'fpal'; pal.hidden = true;
  pal.innerHTML = '<div class="fpal-box" role="dialog" aria-label="Command palette"><input id="fpalin" type="text" autocomplete="off" spellcheck="false" placeholder="Type a page, builder view, template, project, command or term"><div id="fpallist" role="listbox"></div></div>';
  document.body.appendChild(pal);
  const cli = line => { const i = $('#cmd'); i.value = line; i.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true})); };
  const needProject = f => () => F.S.cur ? f() : F.toast('Open a project first: pick a template or a project', true);
  function items() {
    const S = F.S, out = [];
    Object.keys(F.TITLES).forEach(k => out.push({g: 'Page', t: F.TITLES[k], run: () => F.go(k)}));
    (F.GROUPS || []).forEach(([grp, subs]) => subs.forEach(([k, t]) => out.push({g: 'Builder', t, d: (grp || 'builder').toLowerCase() + (S.cur ? ' · ' + S.cur.cfg.name : ''), run: needProject(() => F.go('builder', k))})));
    (S.T || []).forEach(t => out.push({g: 'Template', t: t.name, d: t.category + ' · ' + (t.tagline || ''), run: () => { F.go('templates'); if (F.openTemplate) setTimeout(() => F.openTemplate(t.id), 60); }}));
    (S.projects || []).forEach(p => out.push({g: 'Project', t: p.slug, d: 'open in the builder', run: async () => { await F.loadProject(p.slug); F.go('builder', 'overview'); }}));
    [['save', 'Save project files', 'save'], ['evals', 'Run behaviour tests (mock model)', 'evals mock'], ['status', 'Show Ollama / Claude / Python status', 'status'],
     ['explain', 'Explain mode on / off', 'explain ' + (document.body.classList.contains('explain') ? 'off' : 'on')], ['ls', 'List projects and template ids', 'ls'], ['help', 'All CLI commands', 'help']]
      .forEach(([k, t, line]) => out.push({g: 'Command', t, d: 'forge@os:~$ ' + line, run: () => cli(line)}));
    const G = window.GLOSSARY || {};
    Object.keys(G).forEach(k => out.push({g: 'Codex', t: G[k].t, d: G[k].p, run: () => cli('what ' + k)}));
    return out;
  }
  let list = [], sel = 0;
  function score(it, q) {
    if (!q) return it.g === 'Page' ? 3 : it.g === 'Builder' ? 2 : 1;
    const t = it.t.toLowerCase(), d = (it.d || '').toLowerCase();
    if (t.startsWith(q)) return 100 - t.length / 100;
    if (t.includes(q)) return 60 - t.indexOf(q) / 100;
    if (q.split(/\s+/).every(w => t.includes(w) || d.includes(w))) return 30;
    let i = 0; for (const ch of t) if (ch === q[i]) i++;
    return i === q.length ? 10 : 0;
  }
  const mark = (t, q) => { const i = q ? t.toLowerCase().indexOf(q) : -1; return i < 0 ? esc(t) : esc(t.slice(0, i)) + '<mark>' + esc(t.slice(i, i + q.length)) + '</mark>' + esc(t.slice(i + q.length)); };
  function render() {
    const q = $('#fpalin').value.trim().toLowerCase();
    list = items().map(it => [score(it, q), it]).filter(x => x[0] > 0).sort((a, b) => b[0] - a[0]).slice(0, 80).map(x => x[1]);
    sel = Math.min(sel, Math.max(0, list.length - 1));
    $('#fpallist').innerHTML = list.map((it, i) => `<div class="fpi ${i === sel ? 'on' : ''}" data-i="${i}" role="option"><span class="fg">${esc(it.g)}</span><span>${mark(it.t, q)}</span><span class="fd">${esc(it.d || '')}</span></div>`).join('')
      || '<div class="fpempty">Nothing matches. Try a page name, a template, or a word like "guard".</div>';
    const on = $('#fpallist .fpi.on'); if (on) on.scrollIntoView({block: 'nearest'});
  }
  function openPal() { pal.hidden = false; const i = $('#fpalin'); i.value = ''; sel = 0; render(); i.focus(); }
  function closePal() { pal.hidden = true; }
  function pick(i) { const it = list[i]; closePal(); if (it) Promise.resolve(it.run()).catch(e => F.toast(e.message, true)); }
  box.addEventListener('click', openPal);
  $('#fpalin').addEventListener('input', () => { sel = 0; render(); });
  $('#fpalin').addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(list.length - 1, sel + 1); render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); render(); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(sel); }
    else if (e.key === 'Escape') { e.preventDefault(); closePal(); }
  });
  pal.addEventListener('mousedown', e => { const r = e.target.closest('.fpi'); if (r) { e.preventDefault(); pick(+r.dataset.i); } else if (!e.target.closest('.fpal-box')) closePal(); });
  document.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if ((e.ctrlKey && k === 'k') || (e.ctrlKey && e.shiftKey && k === 'p')) { e.preventDefault(); pal.hidden ? openPal() : closePal(); }
  }, true);
  F.openPalette = openPal;
})();
