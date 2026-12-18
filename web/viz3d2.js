// Knowledge-layer 3D views (three.js r128):
//   Points3D : embedding space - every chunk is a point (PCA of its vector), the query is a star,
//              lines go to the closest chunks. Colour = data class, red ring = quarantined (injection).
//   Graph3D  : infrastructure knowledge graph - force layout, colour = tier, shape = kind,
//              click a node to see its blast radius light up.
(function () {
  const CAT = [0x3dff6a, 0xf2f7ff, 0x8c8c8c, 0x1fae4a];   // validated categorical palette (fixed order)
  const ST = {ok: 0x3dff6a, warn: 0xf2f7ff, bad: 0xff5a67, off: 0x4a4a4a};
  const CLASSES = ['public', 'internal', 'confidential', 'restricted'];

  function label(text, color = '#e9eef5', scale = 1) {
    const c = document.createElement('canvas'); const g = c.getContext('2d');
    g.font = '700 40px "JetBrains Mono", Consolas, monospace';
    const w = Math.ceil(g.measureText(text).width) + 24; c.width = w; c.height = 58;
    g.font = '700 40px "JetBrains Mono", Consolas, monospace'; g.textBaseline = 'middle';
    g.lineWidth = 8; g.strokeStyle = '#000'; g.strokeText(text, 12, 31); g.fillStyle = color; g.fillText(text, 12, 31);
    const tex = new THREE.CanvasTexture(c); tex.minFilter = THREE.LinearFilter;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({map: tex, transparent: true, depthWrite: false}));
    sp.scale.set(w / 58 * 0.32 * scale, 0.32 * scale, 1); return sp;
  }

  class Orbit3D {
    constructor(el, opts = {}) {
      this.el = el; this.opts = opts; this.alive = true; this.visible = true;
      const w = el.clientWidth || 400, h = el.clientHeight || 300;
      this.renderer = new THREE.WebGLRenderer({antialias: true, alpha: true});
      this.renderer.setPixelRatio(Math.min(2, devicePixelRatio)); this.renderer.setSize(w, h); this.renderer.setClearColor(0x000000, 0);
      el.appendChild(this.renderer.domElement);
      this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 300);
      this.theta = 0.8; this.phi = 1.1; this.dist = opts.dist || 14; this.auto = true;
      this.scene.add(new THREE.AmbientLight(0xffffff, 0.5));
      const pl = new THREE.PointLight(0xffffff, 0.85); pl.position.set(6, 10, 8); this.scene.add(pl);
      this.root = new THREE.Group(); this.scene.add(this.root);
      this.pick = []; this.ray = new THREE.Raycaster(); this.mouse = new THREE.Vector2();
      this._events();
      this.io = new IntersectionObserver(e => { this.visible = e[0].isIntersecting; }); this.io.observe(el);
      this.ro = new ResizeObserver(() => this._resize()); this.ro.observe(el);
      this._tick = this._tick.bind(this); requestAnimationFrame(this._tick);
    }
    _hit(e) {
      const d = this.renderer.domElement, r = d.getBoundingClientRect();
      this.mouse.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
      this.ray.setFromCamera(this.mouse, this.camera); return this.ray.intersectObjects(this.pick, false)[0];
    }
    _events() {
      const d = this.renderer.domElement; let drag = null, down = null;
      d.addEventListener('pointerdown', e => { drag = down = {x: e.clientX, y: e.clientY}; this.auto = false; d.setPointerCapture(e.pointerId); });
      d.addEventListener('pointerup', e => {
        drag = null; clearTimeout(this._at); this._at = setTimeout(() => this.auto = true, 8000);
        if (down && Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) < 5 && this.onPick) { const h = this._hit(e); this.onPick(h ? h.object.userData.id : null); }
        down = null;
      });
      d.addEventListener('pointermove', e => {
        if (drag) { this.theta -= (e.clientX - drag.x) * 0.008; this.phi = Math.max(0.2, Math.min(2.9, this.phi - (e.clientY - drag.y) * 0.006)); drag = {x: e.clientX, y: e.clientY}; return; }
        const h = this._hit(e);
        if (window.TIP) h ? TIP.showObj(h.object.userData.tip, e.clientX, e.clientY) : TIP.hide();
        d.style.cursor = h ? 'pointer' : 'grab';
      });
      d.addEventListener('pointerleave', () => window.TIP && TIP.hide());
      d.addEventListener('wheel', e => { e.preventDefault(); this.dist = Math.max(4, Math.min(40, this.dist + e.deltaY * 0.012)); }, {passive: false});
    }
    _resize() { const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1; this.renderer.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
    _clear() { while (this.root.children.length) { const o = this.root.children.pop(); o.traverse(x => { x.geometry && x.geometry.dispose(); x.material && (x.material.map && x.material.map.dispose(), x.material.dispose()); }); } this.pick = []; }
    _mat(color, op = 0.95, ei = 0.35) { return new THREE.MeshPhongMaterial({color, emissive: color, emissiveIntensity: ei, transparent: true, opacity: op, shininess: 50}); }
    _line(a, b, color, op) { const g = new THREE.BufferGeometry().setFromPoints([a, b]); const l = new THREE.Line(g, new THREE.LineBasicMaterial({color, transparent: true, opacity: op})); this.root.add(l); return l; }
    _tick(now) {
      if (!this.alive) return; requestAnimationFrame(this._tick);
      if (!this.visible || document.hidden) return;
      const dt = Math.min(0.05, (now - (this._last || now)) / 1000); this._last = now;
      if (this.auto) this.theta += dt * 0.1;
      this.camera.position.set(this.dist * Math.sin(this.phi) * Math.cos(this.theta), this.dist * Math.cos(this.phi), this.dist * Math.sin(this.phi) * Math.sin(this.theta));
      this.camera.lookAt(0, 0, 0);
      if (this.animate) this.animate(dt, now);
      this.renderer.render(this.scene, this.camera);
    }
    kill() { this.alive = false; this.io.disconnect(); this.ro.disconnect(); this._clear(); this.renderer.dispose(); this.renderer.domElement.remove(); }
  }

  // ------------------------------------------------------------------ embedding space
  class Points3D extends Orbit3D {
    set(data, opts = {}) {
      this._clear(); this.star = null;
      const S = 5, pts = data.points || [];
      const ax = [[S + 0.6, 0, 0, 'PC1'], [0, S + 0.6, 0, 'PC2'], [0, 0, S + 0.6, 'PC3']];
      ax.forEach(([x, y, z, n]) => { this._line(new THREE.Vector3(-x, -y, -z), new THREE.Vector3(x, y, z), 0x2a2a2a, 0.9); const l = label(n, '#8c8c8c', 0.8); l.position.set(x * 1.06, y * 1.06, z * 1.06); this.root.add(l); });
      const top = new Set(opts.top || []);
      const pos = {};
      pts.forEach(p => {
        const ci = Math.max(0, CLASSES.indexOf(p.cls)); const v = new THREE.Vector3(p.x * S, p.y * S, p.z * S); pos[p.id] = v;
        const hit = top.has(p.id);
        const m = new THREE.Mesh(new THREE.SphereGeometry(hit ? 0.2 : 0.13, 16, 12), this._mat(CAT[ci], p.blocked ? 0.25 : 0.95, hit ? 0.9 : 0.35));
        m.position.copy(v); m.userData = {id: p.id, tip: {t: p.id, p: (p.text || '').slice(0, 220), w: `class: ${p.cls}${p.inj ? ' · QUARANTINED: contains instruction-like text, never sent to the model' : ''}${opts.sims && opts.sims[p.id] != null ? ' · cosine to query: ' + opts.sims[p.id] : ''}`}};
        this.root.add(m); this.pick.push(m);
        if (p.inj) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.025, 6, 32), new THREE.MeshBasicMaterial({color: ST.bad})); r.position.copy(v); r.userData.spin = true; this.root.add(r); }
        if (opts.labels !== false && hit) { const l = label(p.id, '#e9eef5', 0.75); l.position.copy(v).add(new THREE.Vector3(0, 0.38, 0)); this.root.add(l); }
      });
      if (opts.query) {
        const q = new THREE.Vector3(opts.query[0] * S, opts.query[1] * S, opts.query[2] * S);
        this.star = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), new THREE.MeshBasicMaterial({color: 0xffffff}));
        this.star.position.copy(q); this.star.userData = {id: '__query', tip: {t: 'YOUR QUERY', p: 'Where the question lands in the same space. Lines go to the chunks hybrid search picked.', w: ''}};
        this.root.add(this.star); this.pick.push(this.star);
        (opts.top || []).forEach((id, i) => { if (pos[id]) this._line(q, pos[id], 0xffffff, Math.max(0.25, 0.9 - i * 0.15)); });
      }
    }
    animate(dt) { if (this.star) { this.star.rotation.y += dt * 1.5; this.star.rotation.x += dt; } this.root.children.forEach(o => { if (o.userData && o.userData.spin) o.rotation.y += dt * 1.2; }); }
  }

  // ------------------------------------------------------------------ infrastructure graph
  function layout(ids, edges) {
    const P = {}, V = {}; const n = ids.length || 1;
    ids.forEach((id, i) => { const a = i / n * Math.PI * 2, b = (i * 2.399) % Math.PI; P[id] = [Math.cos(a) * 4 * Math.sin(b + 0.5), (i % 5 - 2) * 0.8, Math.sin(a) * 4 * Math.sin(b + 0.5)]; V[id] = [0, 0, 0]; });
    for (let it = 0; it < 320; it++) {
      const F = {}; ids.forEach(id => F[id] = [0, 0, 0]);
      for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
        const a = P[ids[i]], b = P[ids[j]]; const d = [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; const L = Math.max(0.3, Math.hypot(...d)); const f = 3.2 / (L * L);
        for (let k = 0; k < 3; k++) { F[ids[i]][k] += d[k] / L * f; F[ids[j]][k] -= d[k] / L * f; }
      }
      edges.forEach(e => { const a = P[e.src], b = P[e.dst]; if (!a || !b) return; const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const L = Math.max(0.01, Math.hypot(...d)); const f = (L - 2.2) * 0.06;
        for (let k = 0; k < 3; k++) { F[e.src][k] += d[k] / L * f; F[e.dst][k] -= d[k] / L * f; } });
      ids.forEach(id => { for (let k = 0; k < 3; k++) { F[id][k] -= P[id][k] * 0.012; V[id][k] = (V[id][k] + F[id][k]) * 0.82; P[id][k] += Math.max(-0.4, Math.min(0.4, V[id][k])); } });
    }
    const R = Math.max(1, ...ids.map(id => Math.hypot(...P[id]))); ids.forEach(id => P[id] = P[id].map(x => x / R * 5.2));
    return P;
  }
  const tierColor = t => ({1: CAT[0], 2: CAT[1], 3: CAT[2]})[t] ?? ST.off;
  function geoFor(kind) {
    if (kind === 'datastore' || kind === 'cache') return new THREE.CylinderGeometry(0.26, 0.26, 0.42, 20);
    if (kind === 'queue') return new THREE.BoxGeometry(0.55, 0.22, 0.32);
    if (kind === 'external' || kind === 'saas') return new THREE.OctahedronGeometry(0.3, 0);
    if (kind === 'ingress' || kind === 'cdn' || kind === 'loadbalancer') return new THREE.ConeGeometry(0.28, 0.48, 4);
    if (kind === 'bucket' || kind === 'storage') return new THREE.TorusGeometry(0.2, 0.08, 8, 20);
    if (kind === 'unknown') return new THREE.DodecahedronGeometry(0.26, 0);
    return new THREE.SphereGeometry(0.26, 20, 14);
  }

  class Graph3D extends Orbit3D {
    set(g, opts = {}) {
      this._clear(); this.meshes = {}; this.edgeObjs = [];
      const ids = Object.keys(g.nodes || {}); const edges = g.edges || [];
      this.P = layout(ids, edges); const P = this.P;
      edges.forEach(e => {
        if (!P[e.src] || !P[e.dst]) return;
        const a = new THREE.Vector3(...P[e.src]), b = new THREE.Vector3(...P[e.dst]);
        const l = this._line(a, b, 0x3a3a3a, 0.8);
        const dir = b.clone().sub(a).normalize(); const cone = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.2, 8), new THREE.MeshBasicMaterial({color: 0x3a3a3a, transparent: true, opacity: 0.9}));
        cone.position.copy(b.clone().sub(dir.clone().multiplyScalar(0.36))); cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); this.root.add(cone);
        this.edgeObjs.push({e, l, cone});
      });
      ids.forEach(id => {
        const n = g.nodes[id]; const col = n.kind === 'unknown' ? ST.bad : tierColor(n.tier);
        const m = new THREE.Mesh(geoFor(n.kind), this._mat(col, 0.95, 0.35)); m.position.set(...P[id]);
        const issues = (Array.isArray(g.quality) ? g.quality : (g.quality || {}).issues || []).filter(q => q.node === id).map(q => q.text);
        m.userData = {id, base: col, tip: {t: `${id} · ${n.kind}${n.tier ? ' · tier ' + n.tier : ''}`, p: `owner: ${n.owner || 'NONE'} · runbook: ${n.runbook || 'none'} · sources: ${(n.sources || []).join(', ') || '-'}`, w: issues.length ? 'Map issues: ' + issues.join('; ') : (n.note || 'click to see what breaks if this fails')}};
        this.root.add(m); this.pick.push(m); this.meshes[id] = m;
        const l = label(id, n.kind === 'unknown' ? '#ff5a67' : '#e9eef5', 0.7); l.position.set(P[id][0], P[id][1] + 0.5, P[id][2]); this.root.add(l);
      });
      if (opts.selected) this.highlight(opts.selected, opts.impacted || []);
    }
    highlight(sel, impacted) {
      const imp = new Set(impacted); this.sel = sel;
      Object.entries(this.meshes || {}).forEach(([id, m]) => {
        const on = !sel || id === sel || imp.has(id);
        m.material.opacity = on ? 0.95 : 0.18;
        const c = id === sel ? 0xffffff : imp.has(id) ? ST.warn : m.userData.base;
        m.material.color.setHex(c); m.material.emissive.setHex(c); m.material.emissiveIntensity = id === sel ? 0.9 : imp.has(id) ? 0.6 : 0.35;
        m.scale.setScalar(id === sel ? 1.35 : 1);
      });
      (this.edgeObjs || []).forEach(({e, l, cone}) => {
        const hot = sel && (e.dst === sel || imp.has(e.dst)) && (imp.has(e.src) || e.src === sel);
        const col = hot ? ST.warn : 0x3a3a3a; l.material.color.setHex(col); cone.material.color.setHex(col);
        l.material.opacity = !sel || hot ? 0.9 : 0.12; cone.material.opacity = l.material.opacity;
      });
    }
    animate(dt, now) { if (this.sel && this.meshes[this.sel]) { const s = 1.3 + Math.sin(now / 220) * 0.08; this.meshes[this.sel].scale.setScalar(s); } }
  }

  window.Viz3D2 = {Points3D, Graph3D, CLASSES};
})();
