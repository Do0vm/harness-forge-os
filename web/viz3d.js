// 3D harness map (three.js r128). Centre = model, rings = context / guards / hooks,
// arcs = permission gate per tool, outer boxes = tools. replay(ev) animates trace events.
(function () {
  const COL = {allow: 0x00f0ff, ask: 0xf2f7ff, deny: 0xff003c, off: 0x4a525c, core: 0xf2f7ff, ctx: 0x00f0ff, guard: 0xff3d7f, hook: 0xf2f7ff, ink: 0xe9eef5};
  const live = new Set();

  function label(text, color = '#e9eef5', scale = 1) {
    const c = document.createElement('canvas'); const g = c.getContext('2d');
    g.font = '700 44px "JetBrains Mono", Consolas, monospace';
    const w = Math.ceil(g.measureText(text).width) + 28; c.width = w; c.height = 64;
    g.font = '700 44px "JetBrains Mono", Consolas, monospace'; g.textBaseline = 'middle';
    g.lineWidth = 8; g.strokeStyle = '#000'; g.strokeText(text, 14, 34); g.fillStyle = color; g.fillText(text, 14, 34);
    const tex = new THREE.CanvasTexture(c); tex.minFilter = THREE.LinearFilter;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({map: tex, transparent: true, depthWrite: false}));
    sp.scale.set(w / 64 * 0.42 * scale, 0.42 * scale, 1); return sp;
  }
  const hex = n => '#' + n.toString(16).padStart(6, '0');

  class Arch3D {
    constructor(el, opts = {}) {
      this.el = el; this.opts = opts; this.alive = true; this.visible = true;
      const w = el.clientWidth || 400, h = el.clientHeight || 300;
      this.renderer = new THREE.WebGLRenderer({antialias: true, alpha: true});
      this.renderer.setPixelRatio(Math.min(2, devicePixelRatio)); this.renderer.setSize(w, h); this.renderer.setClearColor(0x000000, 0);
      el.appendChild(this.renderer.domElement);
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 200);
      this.theta = 0.7; this.phi = 1.05; this.dist = opts.dist || 13; this.auto = true;
      this.scene.add(new THREE.AmbientLight(0xffffff, 0.45));
      const pl = new THREE.PointLight(0xffffff, 0.9); pl.position.set(5, 9, 6); this.scene.add(pl);
      const grid = new THREE.PolarGridHelper(6.2, 16, 6, 64, 0x232a33, 0x12161b); grid.position.y = -0.9; this.scene.add(grid);
      this.root = new THREE.Group(); this.scene.add(this.root);
      this.pick = []; this.nodes = {}; this.packets = []; this.flashes = [];
      this.ray = new THREE.Raycaster(); this.mouse = new THREE.Vector2();
      this._events(); this._resize();
      this.io = new IntersectionObserver(e => { this.visible = e[0].isIntersecting; }); this.io.observe(el);
      live.add(this); this._tick = this._tick.bind(this); requestAnimationFrame(this._tick);
    }
    _events() {
      const d = this.renderer.domElement; let drag = null;
      d.addEventListener('pointerdown', e => { drag = {x: e.clientX, y: e.clientY}; this.auto = false; d.setPointerCapture(e.pointerId); });
      d.addEventListener('pointerup', () => { drag = null; clearTimeout(this._at); this._at = setTimeout(() => this.auto = true, 6000); });
      d.addEventListener('pointermove', e => {
        if (drag) { this.theta -= (e.clientX - drag.x) * 0.008; this.phi = Math.max(0.25, Math.min(1.5, this.phi - (e.clientY - drag.y) * 0.006)); drag = {x: e.clientX, y: e.clientY}; return; }
        const r = d.getBoundingClientRect(); this.mouse.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
        this.ray.setFromCamera(this.mouse, this.camera);
        const hit = this.ray.intersectObjects(this.pick, false)[0];
        if (window.TIP) hit ? TIP.showObj(hit.object.userData.tip, e.clientX, e.clientY) : TIP.hide();
        d.style.cursor = hit ? 'help' : 'grab';
      });
      d.addEventListener('pointerleave', () => window.TIP && TIP.hide());
      d.addEventListener('wheel', e => { e.preventDefault(); this.dist = Math.max(6, Math.min(26, this.dist + e.deltaY * 0.01)); }, {passive: false});
      this.ro = new ResizeObserver(() => this._resize()); this.ro.observe(this.el);
    }
    _resize() { const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1; this.renderer.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
    _clear() { while (this.root.children.length) { const o = this.root.children.pop(); o.traverse(x => { x.geometry && x.geometry.dispose(); x.material && (x.material.map && x.material.map.dispose(), x.material.dispose()); }); } this.pick = []; this.nodes = {}; }
    _mesh(geo, color, tip, opts = {}) {
      const m = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({color, emissive: color, emissiveIntensity: opts.ei ?? 0.35, transparent: true, opacity: opts.op ?? 0.95, shininess: 60}));
      m.userData.tip = tip; m.userData.base = opts.ei ?? 0.35; if (tip) this.pick.push(m); this.root.add(m); return m;
    }
    _ring(r, color, y, tip, tube = 0.035) {
      const m = this._mesh(new THREE.TorusGeometry(r, tube, 8, 96), color, tip, {ei: 0.6, op: 0.85}); m.rotation.x = -Math.PI / 2; m.position.y = y; return m;
    }
    _pos(r, a, y = 0) { return new THREE.Vector3(r * Math.cos(a), y, -r * Math.sin(a)); }
    _g(key) { const G = window.GLOSSARY || {}; const g = G[key] || {}; return {t: g.t || key, p: g.p || '', w: g.w || ''}; }

    build(cfg) {
      this._clear(); if (!cfg) return; this.cfg = cfg;
      const tools = (cfg.tools || []); const m = cfg.model || {};
      // core
      const core = this._mesh(new THREE.IcosahedronGeometry(0.62, 1), COL.core, {t: 'MODEL · ' + (m.id || m.provider), p: this._g('model').p, w: `Provider: ${m.provider}. ` + this._g('provider').w}, {ei: 0.5});
      const wire = new THREE.Mesh(new THREE.IcosahedronGeometry(0.9, 1), new THREE.MeshBasicMaterial({color: COL.core, wireframe: true, transparent: true, opacity: 0.35}));
      this.root.add(wire); this.nodes.core = core; this.nodes.wire = wire;
      const lab = label((m.provider === 'mock' ? 'MOCK' : (m.id || m.provider || 'model')).toUpperCase(), '#f2f7ff', 0.9); lab.position.set(0, 1.35, 0); this.root.add(lab);
      // context ring + docs
      const docs = (this.opts.docs || 0);
      this.nodes.ctx = this._ring(1.75, COL.ctx, -0.2, {...this._g('context'), w: `${docs} doc(s) searchable, company profile always on. ` + this._g('context').w});
      for (let i = 0; i < Math.min(docs + 1, 14); i++) { const c = this._mesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), COL.ctx, i ? this._g('retrieval') : this._g('company_context')); c.position.copy(this._pos(1.75, i / (docs + 1) * Math.PI * 2 + 0.3, -0.2)); }
      // guards ring + spikes
      const g = cfg.guards || {};
      const gl = [['max_turns', g.max_turns], ['max_cost', '$' + g.max_cost_usd], ['max_seconds', g.max_seconds + 's'], ['repeat_limit', g.repeat_limit + 'x'], ['max_tokens_total', g.max_tokens_total], ['kill_switch', g.kill_switch ? 'on' : 'OFF']];
      this.nodes.guard = this._ring(2.55, COL.guard, -0.2, this._g('guard'));
      this.nodes.guardSpikes = gl.map(([k, v], i) => { const s = this._mesh(new THREE.ConeGeometry(0.11, 0.42, 6), k === 'kill_switch' && !g.kill_switch ? COL.deny : COL.guard, {...this._g(k), t: this._g(k).t + ' = ' + v}); s.position.copy(this._pos(2.55, i / gl.length * Math.PI * 2 + 0.15, 0.02)); return s; });
      // hooks ring (tilted, above)
      const hk = []; Object.entries(cfg.hooks || {}).forEach(([mo, arr]) => (arr || []).forEach(n => hk.push([mo, n])));
      this.nodes.hookRing = this._ring(2.1, COL.hook, 1.25, this._g('hook'), 0.02);
      this.nodes.hooks = hk.map(([mo, n], i) => { const o = this._mesh(new THREE.OctahedronGeometry(0.13), COL.hook, {t: `HOOK ${n}`, p: `Runs at ${mo}. ` + (this._g(mo).p || ''), w: this._g(n).w || this._g('hook').w}); o.position.copy(this._pos(2.1, i / Math.max(1, hk.length) * Math.PI * 2, 1.25)); o.userData.hook = n; return o; });
      // tools + permission arcs
      const n = Math.max(1, tools.length); const arc = Math.PI * 2 / n * 0.72; this.nodes.tools = {}; this.nodes.arcs = {};
      tools.forEach((t, i) => {
        const a = i / n * Math.PI * 2 + Math.PI / 2; const perm = t.permission || 'ask'; const col = COL[perm] ?? COL.ask;
        const r = {low: 0.35, medium: 0.75, high: 1.25}[t.risk] || 0.6;
        const tip = {t: `TOOL ${t.name}`, p: t.plain || t.description, w: `Permission: ${perm.toUpperCase()} · risk: ${t.risk}. ` + (this._g(perm).p || '')};
        const box = this._mesh(new THREE.BoxGeometry(0.46, r, 0.46), col, tip, {ei: perm === 'off' ? 0.05 : 0.3, op: perm === 'off' ? 0.35 : 0.9});
        box.position.copy(this._pos(4.7, a, -0.9 + r / 2));
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(box.geometry), new THREE.LineBasicMaterial({color: col})); box.add(edges);
        const tl = label(t.name, hex(col), 0.62); tl.position.copy(this._pos(4.7, a, -0.9 + r + 0.32)); this.root.add(tl);
        const pa = this._mesh(new THREE.TorusGeometry(3.45, 0.06, 6, 24, arc), col, {...this._g('permission'), t: `GATE ${t.name}: ${perm.toUpperCase()}`}, {ei: 0.5, op: 0.9});
        pa.rotation.x = -Math.PI / 2; pa.rotation.z = a - arc / 2; pa.position.y = -0.2;
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -0.2, 0), this._pos(4.7, a, -0.6)]),
          new THREE.LineBasicMaterial({color: col, transparent: true, opacity: perm === 'off' ? 0.08 : 0.28})); this.root.add(line);
        this.nodes.tools[t.name] = {box, a}; this.nodes.arcs[t.name] = pa;
      });
      [['CONTEXT', 1.75, -0.2, '#00f0ff'], ['GUARDS', 2.55, -0.2, '#ff3d7f'], ['PERMISSIONS', 3.45, -0.2, '#e9eef5'], ['HOOKS', 2.1, 1.25, '#f2f7ff']].forEach(([s, r, y, c]) => {
        const l = label(s, c, 0.5); l.position.copy(this._pos(r, -0.35, y + 0.22)); l.material.opacity = 0.75; this.root.add(l);
      });
    }

    // ---------------------------------------------------------- animation
    flash(mesh, color, power = 1.6) { if (!mesh || !mesh.material || !mesh.material.emissive) return;this.flashes.push({mesh, t: 1, power, color: color != null ? new THREE.Color(color) : null, orig: mesh.material.emissive.clone()}); }
    packet(from, to, color, dur = 0.55, then) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 12), new THREE.MeshBasicMaterial({color}));
      const glow = label('●', hex(color), 0.8); s.add(glow); glow.position.set(-0.04, 0, 0);
      this.scene.add(s); this.packets.push({s, from: from.clone(), to: to.clone(), t: 0, dur, then});
    }
    toolPos(name) { const t = this.nodes.tools && this.nodes.tools[name]; return t ? t.box.position.clone() : this._pos(4.7, 0, -0.5); }
    gatePos(name) { const t = this.nodes.tools && this.nodes.tools[name]; return this._pos(3.45, t ? t.a : 0, -0.2); }
    replay(ev) {
      const C0 = new THREE.Vector3(0, 0, 0), N = this.nodes; if (!N.core) return;
      switch (ev.kind) {
        case 'run_start': this.flash(N.core); this.flash(N.ctx); break;
        case 'context': this.packet(this._pos(1.75, 0.3, -0.2), C0, COL.ctx); this.flash(N.ctx); break;
        case 'model_call': this.flash(N.core, null, 2.2); this.pulse = 1; break;
        case 'tool_call': {
          const col = ev.decision === 'deny' || ev.approved === false ? COL.deny : ev.decision === 'ask' ? COL.ask : COL.allow;
          this.packet(C0, this.gatePos(ev.name), col, 0.45, () => {
            this.flash(N.arcs[ev.name], col, 2.5);
            if (ev.approved) this.packet(this.gatePos(ev.name), this.toolPos(ev.name), col, 0.35, () => this.flash(N.tools[ev.name] && N.tools[ev.name].box, col, 2));
          }); break;
        }
        case 'tool_result': if (ev.ms > 0 || ev.ok) this.packet(this.toolPos(ev.name), C0, ev.ok ? COL.ctx : COL.deny, 0.55); break;
        case 'hook': { const h = (N.hooks || []).find(o => o.userData.hook === ev.name); this.flash(h, COL.hook, 2.5); break; }
        case 'guard': this.flash(N.guard, COL.guard, 3); (N.guardSpikes || []).forEach(s => this.flash(s, ev.action === 'stopped' ? COL.deny : COL.guard, 2.5)); break;
        case 'approval_request': this.flash(N.arcs[ev.name], COL.ask, 3); break;
        case 'run_end': this.flash(N.core, ev.status === 'ok' ? COL.allow : COL.deny, 3); this.flash(N.wire); break;
        case 'error': this.flash(N.core, COL.deny, 3); break;
      }
    }
    _tick(now) {
      if (!this.alive) return; requestAnimationFrame(this._tick);
      if (!this.visible || document.hidden) return;
      const dt = Math.min(0.05, (now - (this._last || now)) / 1000); this._last = now;
      if (this.auto) this.theta += dt * 0.12;
      this.camera.position.set(this.dist * Math.sin(this.phi) * Math.cos(this.theta), this.dist * Math.cos(this.phi), this.dist * Math.sin(this.phi) * Math.sin(this.theta));
      this.camera.lookAt(0, 0.2, 0);
      if (this.nodes.wire) { this.nodes.wire.rotation.y += dt * 0.4; this.nodes.core.rotation.y -= dt * 0.25; }
      if (this.pulse) { this.pulse = Math.max(0, this.pulse - dt * 2); const s = 1 + this.pulse * 0.35; this.nodes.core && this.nodes.core.scale.set(s, s, s); }
      (this.nodes.hooks || []).forEach((o, i) => o.rotation.y += dt * (1 + i * 0.1));
      this.flashes = this.flashes.filter(f => {
        f.t -= dt * 1.4; const m = f.mesh.material;
        if (f.color) m.emissive.copy(f.orig).lerp(f.color, Math.max(0, f.t));
        m.emissiveIntensity = f.mesh.userData.base + Math.max(0, f.t) * f.power;
        if (f.t <= 0) { m.emissive.copy(f.orig); m.emissiveIntensity = f.mesh.userData.base; return false; } return true;
      });
      this.packets = this.packets.filter(p => {
        p.t += dt / p.dur; const k = Math.min(1, p.t);
        const mid = p.from.clone().lerp(p.to, 0.5); mid.y += 0.9;
        const a = p.from.clone().lerp(mid, k), b = mid.clone().lerp(p.to, k); p.s.position.copy(a.lerp(b, k));
        if (k >= 1) { this.scene.remove(p.s); p.s.geometry.dispose(); p.then && p.then(); return false; } return true;
      });
      this.renderer.render(this.scene, this.camera);
    }
    kill() { this.alive = false; live.delete(this); this.io.disconnect(); this.ro.disconnect(); this._clear(); this.renderer.dispose(); this.renderer.domElement.remove(); }
  }

  // Small spinning logo for the boot / home screen.
  class Logo3D {
    constructor(el) {
      this.alive = true; const w = el.clientWidth, h = el.clientHeight;
      this.r = new THREE.WebGLRenderer({antialias: true, alpha: true}); this.r.setSize(w, h); this.r.setPixelRatio(Math.min(2, devicePixelRatio)); el.appendChild(this.r.domElement);
      this.s = new THREE.Scene(); this.c = new THREE.PerspectiveCamera(40, w / h, 0.1, 50); this.c.position.set(0, 0, 6);
      this.g = new THREE.Group(); this.s.add(this.g);
      [[1.0, 0xf2f7ff], [1.45, 0x00f0ff], [1.9, 0xff003c]].forEach(([r, c], i) => { const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.025, 6, 80), new THREE.MeshBasicMaterial({color: c})); m.rotation.x = 1.2 + i * 0.3; m.rotation.y = i * 0.6; this.g.add(m); });
      this.g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 1), new THREE.MeshBasicMaterial({color: 0xf2f7ff, wireframe: true})));
      const tick = () => { if (!this.alive) return; requestAnimationFrame(tick); this.g.children.forEach((m, i) => { m.rotation.z += 0.004 * (i + 1); m.rotation.y += 0.003; }); this.r.render(this.s, this.c); }; tick();
    }
    kill() { this.alive = false; this.r.dispose(); this.r.domElement.remove(); }
  }
  window.Viz3D = {Arch3D, Logo3D};
})();
