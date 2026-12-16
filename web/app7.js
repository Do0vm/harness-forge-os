/* HARNESS//FORGE OS - v7: STUDIO link. Forge Studio is the companion code workspace (node graph, 3D architecture,
   AI chat with a model switcher). This page opens the Forge, or any agent project, in Studio. Uses window.FORGE from app.js. */
(function () {
  'use strict';
  const F = window.FORGE; if (!F || !F.APPS) return;
  const {api, esc, toast, tipdot, APPS, TITLES} = F;
  Object.assign(window.GLOSSARY, {
    studio: {t: 'Forge Studio', p: 'A separate desktop app for reading and changing code: a node graph of files and functions, a 3D map of the architecture, and an AI chat that switches between local Ollama models and Claude.', w: 'The Forge designs and tests agents; Studio is where you look inside the code an agent project is made of, and change it safely.'},
    studio_open: {t: 'Open in Studio', p: 'Starts Studio if it is not running and asks it to open this project folder. Studio asks you to confirm before it opens anything.', w: 'One click from an agent here to its code, its import graph and its 3D architecture there.'},
  });
  TITLES.studio = 'STUDIO · CODE WORKSPACE';

  async function launch(body) {
    try { const r = await api('/api/studio/launch', body); toast(r.opened ? 'Opening in Forge Studio…' : 'Starting Forge Studio…'); setTimeout(() => APPS.studio && F.go('studio'), 4000); }
    catch (e) { toast(e.message, 'err'); }
  }
  F.ACT.studioopen = slug => launch({project: slug});
  F.ACT.studioforge = () => launch({forge: true});
  F.ACT.studiostart = () => launch({});

  APPS.studio = async el => {
    el.innerHTML = '<div class="muted">checking Forge Studio…</div>';
    let st, projects;
    try { [st, projects] = await Promise.all([api('/api/studio'), api('/api/projects')]); }
    catch (e) { el.innerHTML = `<div class="note bad">This Forge has no STUDIO endpoint yet: restart the Forge (close its window, run START.bat). ${esc(e.message)}</div>`; return; }
    el.innerHTML = `
      <div><h1 data-tip="studio">STUDIO · CODE WORKSPACE${tipdot}</h1>
      <p class="muted" style="margin:0 0 14px">See the code behind your agents: a node graph of files and functions, a 3D map of the architecture, and an AI chat that switches between local and Claude models.</p></div>
      <div class="grid2" style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:16px">
        <div class="card">
          <div class="sec-title">CONNECTION</div>
          <div class="kv" style="display:grid;grid-template-columns:110px 1fr;gap:6px 10px;font-size:13px">
            <span class="muted">Studio</span><span style="color:${st.running ? 'var(--c)' : 'var(--muted)'}">${st.running ? 'running' : 'not running'}</span>
            <span class="muted">Address</span><span>${esc(st.url)}</span>
            <span class="muted">Folder</span><span>${st.found ? esc(st.dir) : '<span style="color:var(--r)">not found</span>'}</span>
          </div>
          <div class="row" style="margin-top:12px;gap:8px;flex-wrap:wrap">
            <button class="btn pri" data-act="studiostart" ${st.found ? '' : 'disabled'} data-tip="studio_open">${st.running ? 'OPEN STUDIO' : 'START STUDIO'}</button>
            <button class="btn" data-act="studioforge" ${st.found ? '' : 'disabled'} data-tipt="Open this Forge's own code in Studio: see how the Forge itself is built.">OPEN THE FORGE'S CODE</button>
          </div>
          ${st.found ? '' : '<p class="muted" style="font-size:12px">Put Forge Studio in a folder named forge-studio next to this Forge, or set FORGE_STUDIO_DIR.</p>'}
          <div class="honest" style="margin-top:14px"><b style="color:var(--c)">HOW THEY WORK TOGETHER.</b> Studio opens only the folders you confirm, its AI has no tools (edits come back as diffs you review), and nothing is saved until you press Ctrl+S.
            Studio also lists your agent projects and runs their behaviour tests through this Forge.</div>
        </div>
        <div class="card">
          <div class="sec-title">AGENT PROJECTS (${projects.length})</div>
          ${projects.length ? projects.map(p => `<div class="row" style="justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--line)">
              <div><b>${esc(p.name || p.slug)}</b><div class="muted" style="font-size:11.5px">${esc(p.template || 'custom')} · ${esc(p.provider || '')} · ${p.traces} traces</div></div>
              <button class="btn" data-act="studioopen" data-arg="${esc(p.slug)}" data-tip="studio_open" ${st.found ? '' : 'disabled'}>OPEN IN STUDIO</button></div>`).join('')
            : '<p class="muted">No projects yet: forge one from TEMPLATES.</p>'}
        </div>
      </div>`;
  };
})();
