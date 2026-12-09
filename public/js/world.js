// Мир: дом, двор, мебель, двери, тайники, реквизит. Статика склеивается по материалам (мало draw call'ов).
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { mergeGeometries } from 'three/addons/BufferGeometryUtils.js';

const TILE = 2, T = 0.2, H = 3, DOOR_W = 1.3, DOOR_H = 2.2;

function boxGeo(sx, sy, sz) {
  const g = new THREE.BoxGeometry(sx, sy, sz), uv = g.attributes.uv;
  const dims = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
    const k = f * 4 + i;
    uv.setXY(k, uv.getX(k) * dims[f][0] / TILE, uv.getY(k) * dims[f][1] / TILE);
  }
  return g;
}

export function buildWorld(scene, pworld) {
  const W = { solids: [], doors: [], conts: [], interact: [], props: [], pworld };
  const loader = new THREE.TextureLoader();
  const tex = (n, rx = 1, ry = 1) => {
    const t = loader.load('/assets/' + n);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 1; return t;
  };
  const lam = (color, map) => new THREE.MeshLambertMaterial({ color, map: map || null });
  const M = {
    brick: lam(0xffffff, tex('brick.jpg')), plaster: lam(0xefe6d2), floor: lam(0xffffff, tex('floor.jpg')),
    roof: lam(0x7a4a3a), couch: lam(0x4b6fa5), counter: lam(0xdddddd), table: lam(0x9b6b3f), bed: lam(0xc9a0dc),
    dump: lam(0x2f8f4e), chest: lam(0x8a5a2b), ward: lam(0xb98a5a), door: lam(0x7a5230), fence: lam(0x555555),
    trunk: lam(0x6b4423), leaf: lam(0x3f9b4a),
  };
  const crateMat = lam(0xffffff, tex('crate.jpg')), chairMat = lam(0xb5651d);
  const batch = new Map();
  const push = (key, geo, x, y, z) => {
    geo.translate(x, y, z);
    if (!batch.has(key)) batch.set(key, []);
    batch.get(key).push(geo);
  };

  function mkBody(cx, cy, cz, sx, sy, sz) {
    if (!pworld) return null;
    const b = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(sx / 2, sy / 2, sz / 2)) });
    b.position.set(cx, cy, cz); pworld.addBody(b); return b;
  }
  function box(key, cx, cy, cz, sx, sy, sz, opt = {}) {
    if (key && !opt.invisible) push(key, boxGeo(sx, sy, sz), cx, cy, cz);
    const s = { min: [cx - sx / 2, cy - sy / 2, cz - sz / 2], max: [cx + sx / 2, cy + sy / 2, cz + sz / 2], enabled: true, body: mkBody(cx, cy, cz, sx, sy, sz) };
    W.solids.push(s); return s;
  }
  function setSolid(s, en) {
    if (s.enabled === en) return; s.enabled = en;
    if (s.body && pworld) { if (en) pworld.addBody(s.body); else pworld.removeBody(s.body); }
  }
  function dynBox(mat, cx, cy, cz, sx, sy, sz) {
    const mesh = new THREE.Mesh(boxGeo(sx, sy, sz), mat); mesh.position.set(cx, cy, cz); scene.add(mesh);
    const s = { min: [cx - sx / 2, cy - sy / 2, cz - sz / 2], max: [cx + sx / 2, cy + sy / 2, cz + sz / 2], enabled: true, body: mkBody(cx, cy, cz, sx, sy, sz) };
    W.solids.push(s); return { mesh, s };
  }
  const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
  function proxy(kind, id, cx, cy, cz, sx, sy, sz) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), proxyMat);
    m.position.set(cx, cy, cz); m.userData = { kind, id }; scene.add(m); W.interact.push(m); m.updateMatrixWorld();
    return m;
  }

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), lam(0xffffff, tex('grass.jpg', 20, 20)));
  ground.rotation.x = -Math.PI / 2; ground.position.set(8, 0, 6); scene.add(ground);
  if (pworld) { const gb = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() }); gb.quaternion.setFromEuler(-Math.PI / 2, 0, 0); pworld.addBody(gb); }

  function wall(axis, fixed, a, b, gaps, key) {
    const seg = (s0, s1, y0, y1) => {
      if (s1 - s0 < 0.01) return;
      const len = s1 - s0, mid = (s0 + s1) / 2, hh = y1 - y0, cy = (y0 + y1) / 2;
      if (axis === 'x') box(key, mid, cy, fixed, len, hh, T); else box(key, fixed, cy, mid, T, hh, len);
    };
    let cur = a;
    for (const [g0, g1] of gaps) {
      seg(cur, g0, 0, H); seg(g0, g1, DOOR_H, H); cur = g1;
      addDoor(axis, fixed, g0, g1);
    }
    seg(cur, b, 0, H);
  }
  function addDoor(axis, fixed, g0, g1) {
    const w = g1 - g0, id = W.doors.length;
    const pivot = new THREE.Group();
    const panel = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, DOOR_H, 0.08), M.door);
    panel.position.set(w / 2, DOOR_H / 2, 0); pivot.add(panel);
    const closedRot = axis === 'x' ? 0 : -Math.PI / 2, openRot = axis === 'x' ? -Math.PI / 2 : 0;
    if (axis === 'x') pivot.position.set(g0, 0, fixed); else pivot.position.set(fixed, 0, g0);
    pivot.rotation.y = closedRot; scene.add(pivot);
    const mid = (g0 + g1) / 2;
    const cx = axis === 'x' ? mid : fixed, cz = axis === 'x' ? fixed : mid;
    const sx = axis === 'x' ? w : 0.14, sz = axis === 'x' ? 0.14 : w;
    const solid = box(null, cx, DOOR_H / 2, cz, sx, DOOR_H, sz, { invisible: true });
    proxy('door', id, cx, DOOR_H / 2, cz, axis === 'x' ? w + 0.3 : 0.5, DOOR_H, axis === 'x' ? 0.5 : w + 0.3);
    W.doors.push({ id, pivot, solid, open: false, cur: closedRot, closedRot, openRot, cx, cz, hx: sx / 2 + 0.45, hz: sz / 2 + 0.45 });
  }
  function container(key, label, cx, cz, sx, sy, sz, lid, mat) {
    const t = 0.08, id = W.conts.length;
    const faces = {
      bottom: [cx, t / 2, cz, sx, t, sz], top: [cx, sy - t / 2, cz, sx, t, sz],
      px: [cx + sx / 2 - t / 2, sy / 2, cz, t, sy, sz], nx: [cx - sx / 2 + t / 2, sy / 2, cz, t, sy, sz],
      pz: [cx, sy / 2, cz + sz / 2 - t / 2, sx, sy, t], nz: [cx, sy / 2, cz - sz / 2 + t / 2, sx, sy, t],
    };
    for (const [n, f] of Object.entries(faces)) if (n !== lid) box(key, ...f);
    const lf = faces[lid], l = dynBox(M[mat], ...lf);
    proxy('cont', id, cx, sy / 2, cz, sx + 0.1, sy + 0.1, sz + 0.1);
    W.conts.push({ id, label, lidMesh: l.mesh, lidSolid: l.s, open: false, cx, cz,
      inner: [[cx - sx / 2 + t, t, cz - sz / 2 + t], [cx + sx / 2 - t, sy, cz + sz / 2 - t]] });
  }

  // границы двора (невидимые)
  const X0 = -10, X1 = 28, Z0 = -8, Z1 = 24;
  box(null, (X0 + X1) / 2, 2, Z0 - 0.5, X1 - X0 + 2, 4, 1, { invisible: true });
  box(null, (X0 + X1) / 2, 2, Z1 + 0.5, X1 - X0 + 2, 4, 1, { invisible: true });
  box(null, X0 - 0.5, 2, (Z0 + Z1) / 2, 1, 4, Z1 - Z0 + 2, { invisible: true });
  box(null, X1 + 0.5, 2, (Z0 + Z1) / 2, 1, 4, Z1 - Z0 + 2, { invisible: true });

  // стены с проёмами и дверьми
  wall('x', 12, 0, 16, [[3,4.3]], 'brick');
  wall('x', 0, 0, 16, [], 'brick');
  wall('z', 0, 0, 12, [], 'brick');
  wall('z', 16, 0, 12, [[8,9.3]], 'brick');
  wall('x', 6, 0, 8, [[3,4.3]], 'plaster');
  wall('x', 6, 8, 16, [[11,12.3]], 'plaster');

  // пол, крыша и мебель
  box('floor', 8, 0.05, 6, 16, 0.1, 12);
  box('roof', 8, 3.1, 6, 17, 0.2, 13);
  box('couch', 1.5, 0.3, 6.9, 2, 0.6, 0.9);
  box('couch', 1, 0.65, 6.5, 1, 0.7, 0.2);
  box('table', 12.2, 0.4, 9.6, 1.6, 0.8, 1);
  box('counter', 12, 0.45, 11.45, 5, 0.9, 0.8);
  box('bed', 2.2, 0.25, 1.2, 2, 0.5, 1.4);
  box('couch', 5.8, 0.25, 11.5, 1.6, 0.5, 0.7);

  // контейнеры-тайники
  container('ward', 'шкаф', 7.3, 4.6, 1.2, 2.2, 1.6, 'nx', 'ward');
  container('chest', 'сундук', 13.2, 1.1, 2.2, 0.8, 1.1, 'top', 'chest');
  container('dump', 'мусорный бак', 18.6, 5.5, 1.3, 1.1, 2.2, 'top', 'dump');

  // деревья (декор)
  for (const [x, z] of [[-6, -4], [-6, 14], [22, -4], [22, 15], [8, -8], [10, 21], [-8, 6], [25, 8]]) {
    const tr = new THREE.CylinderGeometry(0.2, 0.25, 1.6, 5); push('trunk', tr, x, 0.8, z);
    const co = new THREE.ConeGeometry(1.4, 3.2, 6); push('leaf', co, x, 3.0, z);
  }

  const PROPS = [
    ['crate', 0.6, 0.6, 0.6, 4, [10, 0.35, 2]],
    ['crate', 0.6, 0.6, 0.6, 4, [11.5, 0.35, 4]],
    ['crate', 0.6, 0.6, 0.6, 4, [6, 0.35, 10]],
    ['chair', 0.45, 0.9, 0.45, 2.5, [11, 0.5, 10.6]],
    ['chair', 0.45, 0.9, 0.45, 2.5, [13.4, 0.5, 10.6]],
    ['chair', 0.45, 0.9, 0.45, 2.5, [4.5, 0.5, 9]],
  ];

  W.spawn = {"body":[4,0.2,9],"suspects":[[5.5,0,8],[6,0,10.5],[3,0,10.5],[3,0,8]],"cop":[4,0,17],"wait":[33,0,14],"lobby":[4,0,15.5]};

  for (const [key, geos] of batch) {
    const m = new THREE.Mesh(mergeGeometries(geos, false), M[key]);
    scene.add(m);
  }

  W.makeProps = (startId) => PROPS.map(([kind, sx, sy, sz, mass, sp], i) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), kind === 'crate' ? crateMat : chairMat);
    mesh.position.set(...sp); mesh.userData.id = startId + i; scene.add(mesh);
    let body = null;
    if (pworld) {
      body = new CANNON.Body({ mass, shape: new CANNON.Box(new CANNON.Vec3(sx / 2, sy / 2, sz / 2)), linearDamping: 0.2, angularDamping: 0.4 });
      body.position.set(...sp); body.allowSleep = true; body.sleepSpeedLimit = 0.2; body.sleepTimeLimit = 0.6; pworld.addBody(body);
    }
    return { id: startId + i, isPart: false, mesh, body, spawn: sp, tp: new THREE.Vector3(...sp), tq: new THREE.Quaternion(), first: true };
  });

  W.setOpen = (kind, id, open) => {
    if (kind === 'door') { const d = W.doors[id]; if (!d) return; d.open = open; setSolid(d.solid, !open); }
    else { const c = W.conts[id]; if (!c) return; c.open = open; setSolid(c.lidSolid, !open); c.lidMesh.visible = !open; }
  };
  W.openBits = () => [...W.doors.map(d => d.open ? 1 : 0), ...W.conts.map(c => c.open ? 1 : 0)];
  W.applyBits = (bits) => {
    W.doors.forEach((d, i) => { if (!!bits[i] !== d.open) W.setOpen('door', i, !!bits[i]); });
    W.conts.forEach((c, i) => { const v = !!bits[W.doors.length + i]; if (v !== c.open) W.setOpen('cont', i, v); });
  };
  W.closeAll = () => { W.doors.forEach((d, i) => W.setOpen('door', i, false)); W.conts.forEach((c, i) => W.setOpen('cont', i, false)); };
  W.update = (dt) => {
    const k = 1 - Math.exp(-dt * 12);
    for (const d of W.doors) {
      const target = d.open ? d.openRot : d.closedRot;
      d.cur += (target - d.cur) * k; d.pivot.rotation.y = d.cur;
    }
  };
  W.hiddenAt = (p) => W.conts.some(c => !c.open &&
    p.x > c.inner[0][0] && p.x < c.inner[1][0] && p.z > c.inner[0][2] && p.z < c.inner[1][2] && p.y > 0 && p.y < c.inner[1][1]);
  W.doorOccupied = (id, positions) => {
    const d = W.doors[id]; if (!d) return false;
    return positions.some(p => Math.abs(p[0] - d.cx) < d.hx && Math.abs(p[2] - d.cz) < d.hz && p[1] < DOOR_H);
  };
  W.centerOf = (kind, id) => { const o = kind === 'door' ? W.doors[id] : W.conts[id]; return o ? [o.cx, o.cz] : null; };

  W.rayBlocked = (o, d, maxT) => {
    let best = maxT;
    for (const s of W.solids) {
      if (!s.enabled) continue;
      let t0 = 0, t1 = best, ok = true;
      for (let a = 0; a < 3; a++) {
        const oa = a === 0 ? o.x : a === 1 ? o.y : o.z, da = a === 0 ? d.x : a === 1 ? d.y : d.z;
        if (Math.abs(da) < 1e-8) { if (oa < s.min[a] || oa > s.max[a]) { ok = false; break; } continue; }
        let ta = (s.min[a] - oa) / da, tb = (s.max[a] - oa) / da; if (ta > tb) [ta, tb] = [tb, ta];
        if (ta > t0) t0 = ta; if (tb < t1) t1 = tb; if (t0 > t1) { ok = false; break; }
      }
      if (ok && t0 < best) best = t0;
    }
    return best;
  };
  return W;
}