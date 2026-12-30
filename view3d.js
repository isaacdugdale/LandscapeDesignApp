/* Interactive 3D view for 234 Duffy: Landscape Studio.
   Uses vendored Three.js r128, window.DUFFY (site-data.js), window.DUFFY_HOUSE
   (house-data.js), and the live scheme state from the App instance. */
(function () {
  'use strict';

  const PRESETS = [
    ['back', 'Back', { tgt: [10, 10, 0.5], az: -0.55, el: 0.42, dist: 21 }],
    ['w09', 'Bed 4', { tgt: [10.5, 6.5, 1.2], az: -1.15, el: 0.06, dist: 5.5 }],
    ['court', 'Courtyard', { tgt: [18.2, 15.5, 0.8], az: 0.65, el: 0.45, dist: 9.5 }],
    ['reserve', 'Reserve', { tgt: [12, 10.5, 0.5], az: 3.0, el: 0.25, dist: 22 }],
    ['front', 'Front', { tgt: [34, 10.5, -0.8], az: 0.2, el: 0.35, dist: 18 }],
    ['all', 'Block', { tgt: [19, 10.5, 0.0], az: -0.95, el: 0.65, dist: 44 }]
  ];

  function createController() {
    let host = null, canvas = null, renderer = null, scene = null, camera = null, hintEl = null;
    let sunLight = null, ambLight = null, gHouse = null, gEnv = null, gDyn = null;
    let curPreset = 'back';
    let cam = { tgt: [10, 10, 0.5], az: -0.55, el: 0.42, dist: 21 };
    let lastItemsKey = '', lastEnvKey = '';

    function F(app) { return (app && app.D && app.D.FFL) || 611.65; }
    function MAP(x, y, z, f) { return [x, z - f, -y]; }
    function V(p, f) { const m = MAP(p[0], p[1], p[2], f); return new THREE.Vector3(m[0], m[1], m[2]); }
    function pv(arr, p, f) { const m = MAP(p[0], p[1], p[2], f); arr.push(m[0], m[1], m[2]); }
    function tri(arr, a, b, c, f) { pv(arr, a, f); pv(arr, b, f); pv(arr, c, f); }
    function fan(arr, pts, f) { for (let i = 1; i < pts.length - 1; i++) tri(arr, pts[0], pts[i], pts[i + 1], f); }
    function hexa(arr, b, t, f) {
      const n = b.length;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        tri(arr, b[i], b[j], t[j], f);
        tri(arr, b[i], t[j], t[i], f);
      }
      fan(arr, t, f);
      fan(arr, b.slice().reverse(), f);
    }
    function boxT(arr, x0, y0, z0, x1, y1, z1, f) {
      hexa(arr,
        [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]],
        [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], f);
    }
    function addMesh(grp, arr, mat, cast, recv) {
      if (!arr.length) return null;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat);
      m.castShadow = !!cast;
      m.receiveShadow = !!recv;
      grp.add(m);
      return m;
    }
    function clearGrp(grp) {
      if (!grp) return;
      while (grp.children.length) {
        const c = grp.children[0];
        grp.remove(c);
        if (c.geometry) c.geometry.dispose();
        if (c.material && c.material._own) c.material.dispose();
      }
    }
    function hipPolys(x0, y0, x1, y1, eave, ridge) {
      const w = x1 - x0, d = y1 - y0, res = [];
      if (w >= d) {
        const ym = (y0 + y1) / 2, inset = d / 2;
        const r0 = [x0 + inset, ym, ridge], r1 = [x1 - inset, ym, ridge];
        res.push([[x0, y0, eave], [x1, y0, eave], r1, r0]);
        res.push([[x1, y1, eave], [x0, y1, eave], r0, r1]);
        res.push([[x0, y1, eave], [x0, y0, eave], r0]);
        res.push([[x1, y0, eave], [x1, y1, eave], r1]);
      } else {
        const xm = (x0 + x1) / 2, inset = w / 2;
        const r0 = [xm, y0 + inset, ridge], r1 = [xm, y1 - inset, ridge];
        res.push([[x0, y0, eave], [x0, y1, eave], r1, r0]);
        res.push([[x1, y1, eave], [x1, y0, eave], r0, r1]);
        res.push([[x1, y0, eave], [x0, y0, eave], r0]);
        res.push([[x0, y1, eave], [x1, y1, eave], r1]);
      }
      return res;
    }

    function buildHouse(app) {
      clearGrp(gHouse);
      const D = app.D, HH = window.DUFFY_HOUSE, f = F(app);
      const matGround = new THREE.MeshLambertMaterial({ color: 0xbac4a6, side: THREE.DoubleSide });
      const matBrick = new THREE.MeshLambertMaterial({ color: 0xd9c7a6 });
      const matTile = new THREE.MeshLambertMaterial({ color: 0x7e4c3a });
      const matBlack = new THREE.MeshLambertMaterial({ color: 0x2b2c2e });
      const matMetal = new THREE.MeshLambertMaterial({ color: 0x4b4f54 });
      const matScreen = new THREE.MeshLambertMaterial({ color: 0x8c7051 });
      const matGlass = new THREE.MeshLambertMaterial({ color: 0x79aec8, transparent: true, opacity: 0.78 });
      const matStone = new THREE.MeshLambertMaterial({ color: 0xd6d0c4 });

      // Surveyed terrain mesh (SPOT + TRI)
      const tPos = [];
      (D.TRI || []).forEach(t => {
        const a = D.SPOT[t[0]], b = D.SPOT[t[1]], c = D.SPOT[t[2]];
        if (a && b && c) tri(tPos, a, b, c, f);
      });
      addMesh(gHouse, tPos, matGround, false, true);

      // Block boundary outline
      const bndPts = [[0, 0], [39.999, 0], [39.999, 21.333], [4.343, 21.333], [0, 0]]
        .map(p => V([p[0], p[1], app.RL(p[0], p[1]) + 0.05], f));
      gHouse.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(bndPts),
        new THREE.LineBasicMaterial({ color: 0x1c1b19 })));

      const brick = [], tile = [], black = [], metal = [], screen = [], glass = [], stone = [];
      (D.BOXH || []).forEach(b => {
        const n = b[0], x0 = b[1], y0 = b[2], x1 = b[3], y1 = b[4], ridge = b[5], eave = b[6];
        if (n === 'existing house' || n === 'east wing') {
          boxT(brick, x0, y0, 609.0, x1, y1, eave, f);
          hipPolys(x0, y0, x1, y1, eave, ridge).forEach(p => fan(tile, p, f));
        } else if (n === 'rear addition') {
          const rt = 0.16;
          hexa(black,
            [[x0, y0, 609.5], [x1, y0, 609.5], [x1, y1, 609.5], [x0, y1, 609.5]],
            [[x0, y0, ridge - rt], [x1, y0, ridge - rt], [x1, y1, eave - rt], [x0, y1, eave - rt]], f);
          hexa(metal,
            [[x0 - 0.14, y0 - 0.14, ridge - rt], [x1 + 0.14, y0 - 0.14, ridge - rt], [x1 + 0.14, y1 + 0.14, eave - rt], [x0 - 0.14, y1 + 0.14, eave - rt]],
            [[x0 - 0.14, y0 - 0.14, ridge], [x1 + 0.14, y0 - 0.14, ridge], [x1 + 0.14, y1 + 0.14, eave], [x0 - 0.14, y1 + 0.14, eave]], f);
        } else if (n === 'link' || n === 'kitchen addition') {
          boxT(black, x0, y0, 609.5, x1, y1, eave, f);
          boxT(metal, x0 - 0.1, y0 - 0.1, eave, x1 + 0.1, y1 + 0.1, ridge, f);
        } else if (n === 'garage') {
          hexa(metal,
            [[x0, y0, ridge - 0.1], [x1, y0, ridge - 0.1], [x1, y1, eave - 0.1], [x0, y1, eave - 0.1]],
            [[x0, y0, ridge], [x1, y0, ridge], [x1, y1, eave], [x0, y1, eave]], f);
          boxT(metal, x0, y1 - 0.12, 609.5, x1, y1, eave - 0.1, f);
          boxT(screen, x0, y0, 609.5, x0 + 0.08, y1, ridge - 0.1, f);
          boxT(screen, x1 - 0.08, y0, 609.5, x1, y1, eave - 0.1, f);
        }
      });

      // Courtyard awning and stepping stones
      boxT(metal, 19.93, 13.88, 614.10, 20.79, 17.34, 614.15, f);
      [[20.23, 16.83], [20.23, 16.24], [20.23, 15.61], [20.23, 15.01], [20.23, 14.42]].forEach(p => {
        const z = app.RL(p[0], p[1]);
        boxT(stone, p[0] - 0.36, p[1] - 0.21, z - 0.02, p[0] + 0.36, p[1] + 0.21, z + 0.04, f);
      });

      // Exterior doors and windows from house-data.js
      if (HH && HH.OPEN && HH.WALL) {
        HH.OPEN.forEach(o => {
          if (o[6] < 0) return;
          const w = HH.WALL[o[6]];
          if (!w) return;
          const dx = w[2] - w[0], dy = w[3] - w[1], L = Math.hypot(dx, dy);
          if (L < 0.05) return;
          const ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
          const hw = (o[10] || o[3] || 1) / 2, h = o[4] || 1.8, z0 = o[5] || f, t = 0.14;
          const cx = o[1], cy = o[2];
          const b = [
            [cx - ux * hw - nx * t, cy - uy * hw - ny * t, z0],
            [cx + ux * hw - nx * t, cy + uy * hw - ny * t, z0],
            [cx + ux * hw + nx * t, cy + uy * hw + ny * t, z0],
            [cx - ux * hw + nx * t, cy - uy * hw + ny * t, z0]
          ];
          const tp = b.map(p => [p[0], p[1], z0 + h]);
          hexa(glass, b, tp, f);
        });
      }

      addMesh(gHouse, brick, matBrick, true, true);
      addMesh(gHouse, tile, matTile, true, true);
      addMesh(gHouse, black, matBlack, true, true);
      addMesh(gHouse, metal, matMetal, true, true);
      addMesh(gHouse, screen, matScreen, true, true);
      addMesh(gHouse, glass, matGlass, false, false);
      addMesh(gHouse, stone, matStone, false, true);
    }

    function buildEnv(app) {
      clearGrp(gEnv);
      const D = app.D, f = F(app), doy = app.state.doy || 355;

      // Neighbouring houses
      const nb = [], nbR = [];
      (D.NBR || []).forEach(b => {
        boxT(nb, b[1], b[2], 609.0, b[3], b[4], b[6], f);
        hipPolys(b[1], b[2], b[3], b[4], b[6], b[5]).forEach(p => fan(nbR, p, f));
      });
      addMesh(gEnv, nb, new THREE.MeshLambertMaterial({ color: 0xd4cbbd, transparent: true, opacity: 0.86 }), true, true);
      addMesh(gEnv, nbR, new THREE.MeshLambertMaterial({ color: 0xa99f8d, transparent: true, opacity: 0.86 }), true, true);

      // Solid side fences (FEN[1..]) and translucent rear chainmesh (FEN[0])
      const sideF = [], rearF = [];
      (D.FEN || []).forEach((fn, idx) => {
        const ax = fn[0], ay = fn[1], bx = fn[2], by = fn[3], steps = 12, fh = idx === 0 ? 1.5 : 1.8;
        const target = idx === 0 ? rearF : sideF;
        for (let i = 0; i < steps; i++) {
          const t0 = i / steps, t1 = (i + 1) / steps;
          const x0 = ax + (bx - ax) * t0, y0 = ay + (by - ay) * t0;
          const x1 = ax + (bx - ax) * t1, y1 = ay + (by - ay) * t1;
          const z0 = app.RL(x0, y0), z1 = app.RL(x1, y1);
          fan(target, [[x0, y0, z0], [x1, y1, z1], [x1, y1, z1 + fh], [x0, y0, z0 + fh]], f);
        }
      });
      addMesh(gEnv, sideF, new THREE.MeshLambertMaterial({ color: 0x9b8e78, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }), true, true);
      addMesh(gEnv, rearF, new THREE.MeshLambertMaterial({ color: 0x888d92, side: THREE.DoubleSide, transparent: true, opacity: 0.22 }), false, false);

      // Protected site trees with seasonal transmission
      const matTrunk = new THREE.MeshLambertMaterial({ color: 0x6e553d });
      (D.STREE || []).forEach(tr => {
        const x = tr[1], y = tr[2], r = tr[3], zb = tr[4], zt = tr[5];
        const tx = tr[7] != null ? tr[7] : x, ty = tr[8] != null ? tr[8] : y;
        const gz = app.RL(tx, ty), trH = Math.max(0.8, (zb + zt) / 2 - gz);
        const tk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, trH, 10), matTrunk);
        tk.position.copy(V([tx, ty, gz + trH / 2], f));
        tk.castShadow = true;
        gEnv.add(tk);

        const tv = app.trans(tr, doy);
        const bare = typeof tr[6] !== 'number' && tv > 0.5;
        const col = bare ? 0x9e9280 : (typeof tr[6] === 'number' ? 0x688358 : 0x5f9446);
        const op = bare ? 0.22 : (typeof tr[6] === 'number' ? 0.55 : 0.74);
        const cm = new THREE.MeshLambertMaterial({ color: col, transparent: true, opacity: op });
        cm._own = true;
        const cr = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), cm);
        cr.scale.set(r, (zt - zb) / 2, r);
        cr.position.copy(V([x, y, (zb + zt) / 2], f));
        cr.castShadow = !bare;
        gEnv.add(cr);
      });
    }

    function itemHeight(it) {
      const n = it.n || '';
      if (n === 'Shed') return 2.1;
      if (n === 'Water tank') return 2.0;
      if (n === 'Outdoor kitchen') return 0.95;
      if (n === 'Raised veg bed') return 0.55;
      if (n === 'Seat / retaining wall') return 0.5;
      if (n === 'Sandstone block edge') return 0.4;
      if (n === 'Clothesline') return 1.8;
      if (n === 'Bench / seat') return 0.45;
      if (n === 'Gate') return 1.7;
      if (n === 'Sunken firepit') return 0.12;
      if (n === 'Planting mound' || n === 'Mound, built up' || n === 'Diversion berm') return 0.22;
      if (n === 'Stormwater line') return 0.04;
      return 0.08;
    }

    function buildItems(app) {
      clearGrp(gDyn);
      const items = (app.state && app.state.items) || [];
      const years = app.state && app.state.years != null ? app.state.years : 6;
      const selId = app.state ? app.state.sel : null;
      const f = F(app);
      const trunkMat = new THREE.MeshLambertMaterial({ color: 0x6b4f35 });

      items.forEach(it => {
        if (it.n === 'Stormwater line') return;
        const isSel = it.u === selId;
        const col = new THREE.Color(it.fill || '#8fbf4f');
        const mat = new THREE.MeshLambertMaterial({ color: col, emissive: isSel ? new THREE.Color(0x6b2e0e) : new THREE.Color(0x000000) });
        mat._own = true;

        if (it.t === 'plant') {
          const rad = Math.max(0.18, app.growR ? app.growR(it, years) : (it.w || 0.5));
          const scaleF = it.w ? rad / it.w : 1;
          const ht = Math.max(0.22, (it.ht || 1.2) * scaleF);
          const gz = app.RL(it.x, it.y);
          if (it.g === 'tree' && ht > 1.6) {
            const tkH = ht * 0.42;
            const tk = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.12, tkH, 8), trunkMat);
            tk.position.copy(V([it.x, it.y, gz + tkH / 2], f));
            tk.castShadow = true;
            gDyn.add(tk);
            const cr = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), mat);
            cr.scale.set(rad, (ht - tkH) / 2, rad);
            cr.position.copy(V([it.x, it.y, gz + tkH + (ht - tkH) / 2], f));
            cr.castShadow = true;
            cr.receiveShadow = true;
            gDyn.add(cr);
          } else {
            const cr = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), mat);
            cr.scale.set(rad, ht / 2, rad);
            cr.position.copy(V([it.x, it.y, gz + ht / 2], f));
            cr.castShadow = ht > 0.35;
            cr.receiveShadow = true;
            gDyn.add(cr);
          }
        } else if (app.isRun && app.isRun(it)) {
          // Curved run (path, swale, sandstone block edge, wall)
          const pts = app.spline(it.pts, 6);
          const hh = itemHeight(it), hw = (it.w || 0.6) / 2;
          const arr = [];
          for (let i = 0; i + 1 < pts.length; i++) {
            const a = pts[i], b = pts[i + 1];
            const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
            if (L < 0.02) continue;
            const nx = -dy / L * hw, ny = dx / L * hw;
            const za = app.RL(a[0], a[1]), zb = app.RL(b[0], b[1]);
            hexa(arr,
              [[a[0] - nx, a[1] - ny, za], [b[0] - nx, b[1] - ny, zb], [b[0] + nx, b[1] + ny, zb], [a[0] + nx, a[1] + ny, za]],
              [[a[0] - nx, a[1] - ny, za + hh], [b[0] - nx, b[1] - ny, zb + hh], [b[0] + nx, b[1] + ny, zb + hh], [a[0] + nx, a[1] + ny, za + hh]], f);
          }
          addMesh(gDyn, arr, mat, hh > 0.2, true);
        } else {
          const cx = it.shape === 'circ' ? it.x : it.x + it.w / 2;
          const cy = it.shape === 'circ' ? it.y : it.y + it.h / 2;
          const gz = app.RL(cx, cy);
          const hh = itemHeight(it);
          let mesh;
          if (it.shape === 'circ') {
            mesh = new THREE.Mesh(new THREE.CylinderGeometry(it.w, it.w, hh, 20), mat);
            mesh.position.copy(V([cx, cy, gz + hh / 2], f));
          } else {
            mesh = new THREE.Mesh(new THREE.BoxGeometry(it.w, hh, it.h), mat);
            mesh.position.copy(V([cx, cy, gz + hh / 2], f));
            mesh.rotation.y = (it.rot || 0) * Math.PI / 180;
          }
          mesh.castShadow = hh > 0.2;
          mesh.receiveShadow = true;
          gDyn.add(mesh);
        }
      });
    }

    function updateSun(app) {
      if (!sunLight) return;
      const f = F(app), doy = app.state.doy || 355, hour = app.state.hour || 13;
      const sp = app.sunpos(doy, hour);
      const nb = 346.9061;
      const th = (nb - sp.az) * Math.PI / 180;
      const al = Math.max(2, sp.alt) * Math.PI / 180;
      const r = 65;
      const dx = Math.cos(th) * Math.cos(al) * r;
      const dy = Math.sin(th) * Math.cos(al) * r;
      const dz = Math.sin(al) * r;
      sunLight.position.copy(V([18 + dx, 11 + dy, f + dz], f));
      sunLight.target.position.copy(V([18, 11, f], f));
      sunLight.target.updateMatrixWorld();
      sunLight.intensity = sp.alt > 0 ? (0.42 + 0.52 * Math.min(1, sp.alt / 35)) : 0.0;
      ambLight.intensity = sp.alt > 0 ? 0.48 : 0.24;
      scene.background = new THREE.Color(sp.alt > 12 ? 0xcad9e6 : (sp.alt > 0 ? 0xe6cdb2 : 0x1b2434));
    }

    function render() {
      if (!renderer || !scene || !camera) return;
      const t = cam.tgt;
      const x = t[0] + cam.dist * Math.cos(cam.el) * Math.cos(cam.az);
      const y = t[1] + cam.dist * Math.cos(cam.el) * Math.sin(cam.az);
      const z = t[2] + cam.dist * Math.sin(cam.el);
      camera.position.set(x, z, -y);
      camera.lookAt(t[0], t[2], -t[1]);
      renderer.render(scene, camera);
    }

    function resize() {
      if (!renderer || !host) return;
      const w = host.clientWidth || 640, h = host.clientHeight || 420;
      if (hintEl) hintEl.style.display = w < 780 ? 'none' : 'block';
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      render();
    }

    function zoom(factor) {
      cam.dist = Math.max(4, Math.min(80, cam.dist * factor));
      render();
    }

    function mount(el, app) {
      if (!el || typeof THREE === 'undefined') return;
      if (host !== el) {
        host = el;
        host.innerHTML = '';
        host.style.position = 'relative';
        host.style.overflow = 'hidden';

        canvas = document.createElement('canvas');
        canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;cursor:grab';
        host.appendChild(canvas);

        // Camera preset bar matching app pill palette
        const bar = document.createElement('div');
        bar.style.cssText = 'position:absolute;left:12px;bottom:12px;z-index:4;display:flex;flex-wrap:wrap;gap:4px;padding:4px;border-radius:999px;background:rgba(255,255,255,.94);box-shadow:0 2px 8px rgba(0,0,0,.1)';
        PRESETS.forEach(([id, label, p]) => {
          const btn = document.createElement('button');
          btn.textContent = label;
          btn.dataset.p = id;
          btn.style.cssText = 'font:inherit;font-size:12px;font-weight:600;padding:6px 12px;border-radius:999px;border:none;background:transparent;color:#474238;cursor:pointer';
          btn.onclick = () => {
            curPreset = id;
            cam = { tgt: p.tgt.slice(), az: p.az, el: p.el, dist: p.dist };
            bar.querySelectorAll('button').forEach(b => {
              const on = b.dataset.p === curPreset;
              b.style.background = on ? '#b2622d' : 'transparent';
              b.style.color = on ? '#fff' : '#474238';
            });
            render();
          };
          bar.appendChild(btn);
        });
        host.appendChild(bar);
        const first = bar.querySelector('[data-p="' + curPreset + '"]');
        if (first) { first.style.background = '#b2622d'; first.style.color = '#fff'; }

        hintEl = document.createElement('div');
        hintEl.textContent = 'Drag to orbit · Shift-drag to pan · Scroll to zoom';
        hintEl.style.cssText = 'position:absolute;right:12px;bottom:14px;z-index:4;padding:5px 11px;border-radius:999px;background:rgba(255,255,255,.88);font-size:11.5px;color:#5a564e;pointer-events:none';
        host.appendChild(hintEl);

        try {
          renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
        } catch (e) {
          host.innerHTML = '<div style="padding:28px;color:#5a564e">WebGL 3D view is unavailable in this browser.</div>';
          renderer = null;
          return;
        }
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        scene = new THREE.Scene();
        camera = new THREE.PerspectiveCamera(45, 1.5, 0.2, 260);
        ambLight = new THREE.HemisphereLight(0xf6f9ff, 0x7d7668, 0.48);
        scene.add(ambLight);
        sunLight = new THREE.DirectionalLight(0xfff7e8, 0.85);
        sunLight.castShadow = true;
        sunLight.shadow.mapSize.set(2048, 2048);
        sunLight.shadow.camera.left = -28;
        sunLight.shadow.camera.right = 28;
        sunLight.shadow.camera.top = 28;
        sunLight.shadow.camera.bottom = -28;
        sunLight.shadow.camera.near = 5;
        sunLight.shadow.camera.far = 140;
        sunLight.shadow.bias = -0.0005;
        scene.add(sunLight);
        scene.add(sunLight.target);

        gHouse = new THREE.Group();
        gEnv = new THREE.Group();
        gDyn = new THREE.Group();
        scene.add(gHouse);
        scene.add(gEnv);
        scene.add(gDyn);
        buildHouse(app);
        lastItemsKey = '';
        lastEnvKey = '';

        // Orbit / pan / touch pinch controls
        let dr = null;
        const ptrs = new Map();
        let pinch0 = null;
        canvas.addEventListener('contextmenu', e => e.preventDefault());
        canvas.addEventListener('pointerdown', e => {
          ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (ptrs.size === 2) {
            dr = null;
            const ps = [...ptrs.values()];
            pinch0 = { d: Math.hypot(ps[1].x - ps[0].x, ps[1].y - ps[0].y) || 1, dist: cam.dist };
            return;
          }
          dr = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey, az: cam.az, el: cam.el, tgt: cam.tgt.slice() };
          canvas.setPointerCapture(e.pointerId);
        });
        canvas.addEventListener('pointermove', e => {
          if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (ptrs.size === 2 && pinch0) {
            const ps = [...ptrs.values()];
            const d = Math.hypot(ps[1].x - ps[0].x, ps[1].y - ps[0].y) || 1;
            cam.dist = Math.max(4, Math.min(80, pinch0.dist * pinch0.d / d));
            render();
            return;
          }
          if (!dr) return;
          const dx = e.clientX - dr.x, dy = e.clientY - dr.y;
          if (dr.pan) {
            const s = cam.dist * 0.0022;
            const rx = -Math.sin(cam.az), ry = Math.cos(cam.az);
            const fx = Math.cos(cam.az), fy2 = Math.sin(cam.az);
            cam.tgt[0] = dr.tgt[0] + (rx * dx + fx * dy) * s;
            cam.tgt[1] = dr.tgt[1] + (ry * dx + fy2 * dy) * s;
          } else {
            cam.az = dr.az - dx * 0.007;
            cam.el = Math.max(0.04, Math.min(1.48, dr.el + dy * 0.007));
          }
          render();
        });
        const end = e => {
          ptrs.delete(e.pointerId);
          if (ptrs.size < 2) pinch0 = null;
          dr = null;
        };
        canvas.addEventListener('pointerup', end);
        canvas.addEventListener('pointercancel', end);
        canvas.addEventListener('wheel', e => {
          e.preventDefault();
          cam.dist = Math.max(4, Math.min(80, cam.dist * (e.deltaY > 0 ? 1.1 : 0.91)));
          render();
        }, { passive: false });
      }

      if (!renderer) return;
      const envKey = String(app.state.doy || 355);
      if (envKey !== lastEnvKey) {
        buildEnv(app);
        lastEnvKey = envKey;
      }
      const yrKey = app.state.years != null ? app.state.years : 6;
      const itemsKey = yrKey + ':' + String(app.state.sel || '') + ':' + JSON.stringify((app.state.items || []).map(i => [i.u, i.x, i.y, i.w, i.h, i.rot, i.pts]));
      if (itemsKey !== lastItemsKey) {
        buildItems(app);
        lastItemsKey = itemsKey;
      }
      updateSun(app);
      resize();
    }

    return { mount, resize, zoom };
  }

  window.DUFFY_VIEW3D = createController();
})();
