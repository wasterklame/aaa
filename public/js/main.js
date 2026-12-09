import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { buildWorld } from './world.js';
import { createRagdoll } from './ragdoll.js';
import { Stains } from './clues.js';
import { Avatars } from './avatars.js';
import { Player } from './player.js';
import { Host } from './host.js';
import { Net } from './net.js';
import { Voice } from './voice.js';

const $ = id => document.getElementById(id);
// Настройки качества. Для слабых ПК: low (по умолчанию в меню можно выбрать), плюс авто-снижение разрешения при просадке FPS.
const QS = {
  low:  { pr: 0.6,  far: 45, fl: false, hz: 15, step: 1 / 40, sub: 2 },
  med:  { pr: 0.85, far: 60, fl: true,  hz: 20, step: 1 / 50, sub: 3 },
  high: { pr: 1.0,  far: 80, fl: true,  hz: 30, step: 1 / 60, sub: 3 },
};
const qSel = $('quality'); qSel.value = localStorage.getItem('nbnp_q') || 'med';
let Q = QS[qSel.value], pr = Q.pr;

const renderer = new THREE.WebGLRenderer({ antialias: false, stencil: false, powerPreference: 'high-performance' });
renderer.setClearColor(0x9ec9e8);
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x9ec9e8, 22, 52);
const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 60);
scene.add(camera);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7a6a, 2.3));
const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(10, 20, 6); scene.add(sun);
function applyRes() {
  renderer.setPixelRatio(pr * Math.min(window.devicePixelRatio || 1, 1));
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
}
applyRes(); addEventListener('resize', applyRes);

const S = { role: '-', phase: 'lobby', tm: 0, res: '', roles: {}, bh: 0, tool: 1, grab: null, locked: false, joined: false, idProg: 0, idLock: 0 };
let net, W, ents, host, stains, avatars, player, voice, spot, mop;
const partMeshes = [], grabMeshes = [];
const ray = new THREE.Raycaster(), dir = new THREE.Vector3(), org = new THREE.Vector3();
let lastSend = 0, lastClean = 0, mouseDown = false, last = performance.now(), fpsT = 0, fpsN = 0;

function toast(t, ms = 2500) { const e = $('toast'); e.textContent = t; e.style.opacity = 1; clearTimeout(toast.h); toast.h = setTimeout(() => e.style.opacity = 0, ms); }

// ---------------- вход в комнату ----------------
async function enter(create) {
  const code = ($('code').value.trim()) || (create ? String(1000 + Math.floor(Math.random() * 9000)) : '');
  $('err').textContent = '';
  localStorage.setItem('nbnp_q', qSel.value); Q = QS[qSel.value]; pr = Q.pr; applyRes(); camera.far = Q.far; camera.updateProjectionMatrix();
  net = new Net();
  voice = new Voice(net, id => avatars.getPos(id), () => camera.position);
  voice.unlock();
  try { await net.connect(code, create); } catch (e) { $('err').textContent = e.message; return; }

  let pworld = null;
  if (net.isHost) {
    pworld = new CANNON.World({ gravity: new CANNON.Vec3(0, -14, 0) });
    pworld.broadphase = new CANNON.SAPBroadphase(pworld);
    pworld.allowSleep = true; pworld.solver.iterations = 8;
    pworld.defaultContactMaterial.friction = 0.4; pworld.defaultContactMaterial.restitution = 0.05;
  }
  W = buildWorld(scene, pworld);
  const parts = createRagdoll(scene, pworld), props = W.makeProps(6);
  ents = [...parts, ...props]; ents.reset = parts.reset;
  parts.forEach(p => partMeshes.push(p.mesh)); ents.forEach(e => grabMeshes.push(e.mesh));
  stains = new Stains(scene); avatars = new Avatars(scene);
  player = new Player(camera, W); player.teleport(W.spawn.lobby);
  if (net.isHost) {
    host = new Host({ net, W, ents, pworld, Q });
    const [bx, by, bz] = W.spawn.body; ents.reset(bx, by, bz);
    for (const e of ents) if (e.isPart) { e.mesh.position.copy(e.body.position); e.mesh.quaternion.copy(e.body.quaternion); }
    host.stains = [[1, bx, bz, 1.3]]; stains.set(host.stains); host.nextStain = 2; host.lastDrop = [bx, bz];
  }
  if (Q.fl) { spot = new THREE.SpotLight(0xfff2cc, 0, 28, 0.55, 0.45, 1.6); spot.position.set(0.2, -0.1, 0); spot.target.position.set(0, 0, -5); camera.add(spot, spot.target); }
  // кувалда-швабра в руках
  mop = new THREE.Group();
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.9, 5), new THREE.MeshLambertMaterial({ color: 0x8a5a2b }));
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.1), new THREE.MeshLambertMaterial({ color: 0xcccccc }));
  head.position.y = -0.46; mop.add(stick, head); mop.position.set(0.32, -0.25, -0.6); mop.rotation.set(0.3, 0, -0.2); mop.visible = false; camera.add(mop);

  wireNet(code);
  S.joined = true; S.role = '-';
  $('menu').style.display = 'none'; $('hud').style.display = 'block'; $('code-show').textContent = code;
  updateHud();
  requestAnimationFrame(frame);
}

function wireNet(code) {
  net.on('s', m => {
    S.tm = m.tm; S.res = m.res; S.bh = m.bh; W.applyBits(m.o);
    if (!net.isHost) {
      for (let i = 0; i < ents.length; i++) {
        const e = ents[i], o = i * 7;
        e.tp.set(m.b[o], m.b[o + 1], m.b[o + 2]); e.tq.set(m.b[o + 3], m.b[o + 4], m.b[o + 5], m.b[o + 6]);
        if (e.first) { e.mesh.position.copy(e.tp); e.mesh.quaternion.copy(e.tq); e.first = false; }
      }
    }
    if (m.ph !== S.phase) { S.phase = m.ph; onPhase(); }
  });
  net.on('st', m => stains.set(m.l));
  net.on('ps', m => avatars.set(m.from, m.p[0], m.p[1], m.p[2], m.y));
  net.on('peer-', m => avatars.remove(m.id));
  net.on('roles', m => {
    S.roles = m.roles; S.role = m.roles[net.id] || 'suspect';
    for (const id in m.roles) if (+id !== net.id) avatars.setRole(+id, m.roles[id]);
    if (m.phase === 'prep') {
      const sus = Object.keys(m.roles).filter(i => m.roles[i] === 'suspect').map(Number).sort((a, b) => a - b);
      if (S.role === 'suspect') player.teleport(W.spawn.suspects[Math.max(0, sus.indexOf(net.id)) % 4]); else player.teleport(W.spawn.wait);
      toast(S.role === 'cop' ? 'Ты — КОП. Дождись конца подготовки.' : 'Ты — ПОДОЗРЕВАЕМЫЙ. Спрячь труп и убери кровь!', 4000);
    } else if (m.phase === 'search') {
      if (S.role === 'cop') { player.teleport(W.spawn.cop); toast(m.solo ? 'Тренировка: теперь ты коп — найди труп!' : 'Обыск начался — найди труп!', 4000); }
      else toast('Коп вошёл. Изображайте невиновных!', 3000);
    }
    if (spot) spot.intensity = S.role === 'cop' ? 45 : 0;
    S.grab = null; updateHud();
  });
  net.on('closed', () => { alert('Хост закрыл комнату'); location.reload(); });
  net.on('close', () => { if (S.joined) { alert('Связь с сервером потеряна'); location.reload(); } });
  $('startBtn').onclick = () => host && host.start();
  $('micBtn').onclick = async () => {
    try {
      if (!voice.on) { await voice.enable(); $('micBtn').textContent = '🎤 Микрофон: ВКЛ (нажми — мут)'; }
      else { const m = voice.toggleMute(); $('micBtn').textContent = m ? '🔇 Микрофон: мут' : '🎤 Микрофон: ВКЛ (нажми — мут)'; }
    } catch (e) { toast('Микрофон: ' + e.message, 4000); }
  };
}

function onPhase() {
  const b = $('banner');
  if (S.phase === 'end') {
    b.textContent = S.res === 'cop' ? '🚔 КОП НАШЁЛ ТРУП — ПОДОЗРЕВАЕМЫЕ ПРОИГРАЛИ' : '😎 ТРУП НЕ НАЙДЕН — ПОДОЗРЕВАЕМЫЕ ПОБЕДИЛИ';
    b.style.display = 'block'; S.grab = null;
  } else b.style.display = 'none';
  if (S.phase === 'lobby') {
    S.role = '-'; player.teleport(W.spawn.lobby);
    for (const id of net.peers) avatars.setRole(id, 'suspect');
    if (spot) spot.intensity = 0;
  }
  updateHud();
}

// ---------------- HUD ----------------
const cache = {};
function setText(id, v) { if (cache[id] !== v) { cache[id] = v; $(id).textContent = v; } }
function updateHud() {
  const roleTxt = S.role === 'cop' ? '🚔 КОП' : S.role === 'suspect' ? '🕵️ ПОДОЗРЕВАЕМЫЙ' : 'ЛОББИ';
  setText('role', roleTxt);
  const ph = { lobby: `Игроков: ${net.peers.size + 1}`, prep: `Подготовка: ${S.tm} с`, search: `Обыск: ${S.tm} с`, end: 'Раунд окончен' }[S.phase];
  setText('timer', ph);
  $('startBtn').style.display = net.isHost && S.phase === 'lobby' ? 'block' : 'none';
  const waiting = S.role === 'cop' && S.phase === 'prep';
  $('wait').style.display = waiting ? 'flex' : 'none';
  if (waiting) setText('waitT', `Ты коп. Подозреваемые прячут труп.\nВходишь через ${S.tm} с`);
  setText('tool', S.role === 'suspect' ? (S.tool === 1 ? '[1] Руки  (2 — швабра)' : '[2] Швабра  (1 — руки)') : '');
  mop.visible = S.role === 'suspect' && S.tool === 2;
}

// ---------------- ввод ----------------
const canvas = renderer.domElement;
const lock = () => { if (S.joined && !S.locked) canvas.requestPointerLock && canvas.requestPointerLock(); };
canvas.addEventListener('click', lock); $('pause').addEventListener('click', lock);
document.addEventListener('pointerlockchange', () => { S.locked = document.pointerLockElement === canvas; $('pause').style.display = S.joined && !S.locked ? 'flex' : 'none'; if (!S.locked) { S.grab = null; mouseDown = false; } });
document.addEventListener('mousemove', e => { if (S.locked && player) player.look(e.movementX, e.movementY); });
document.addEventListener('mousedown', e => { if (S.locked && e.button === 0) { mouseDown = true; tryGrab(); } });
document.addEventListener('mouseup', e => { if (e.button === 0) { mouseDown = false; S.grab = null; } });
document.addEventListener('wheel', e => { if (S.grab) S.grab.dist = Math.max(1, Math.min(3, S.grab.dist - Math.sign(e.deltaY) * 0.2)); });
document.addEventListener('keydown', e => {
  if (!player) return;
  if (['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code) && S.locked) e.preventDefault();
  player.keys.add(e.code);
  if (!S.locked || e.repeat) return;
  if (e.code === 'Digit1') { S.tool = 1; updateHud(); }
  if (e.code === 'Digit2') { S.tool = 2; S.grab = null; updateHud(); }
  if (e.code === 'KeyF' && spot && S.role === 'cop') spot.intensity = spot.intensity ? 0 : 45;
  if (e.code === 'KeyE') interact();
  if (e.code === 'Enter' && host && S.phase === 'lobby') host.start();
  if (e.code === 'KeyM') $('micBtn').click();
});
document.addEventListener('keyup', e => { if (player) player.keys.delete(e.code); });

const isActive = () => S.phase === 'prep' || S.phase === 'search';
function aim() {
  camera.getWorldDirection(dir); org.copy(camera.position);
  const info = { part: null, inter: null, grab: null };
  if (S.role === 'cop' && S.phase === 'search') {
    ray.set(org, dir); ray.far = 2.5;
    const h = ray.intersectObjects(partMeshes, false)[0];
    if (h && W.rayBlocked(org, dir, h.distance) >= h.distance - 0.05 && !W.hiddenAt(h.object.position)) info.part = { id: h.object.userData.id, dist: h.distance };
  }
  ray.set(org, dir); ray.far = 3.2;
  const hi = ray.intersectObjects(W.interact, false)[0];
  if (hi && W.rayBlocked(org, dir, hi.distance + 0.5) >= hi.distance - 0.3) info.inter = { kind: hi.object.userData.kind, id: hi.object.userData.id, dist: hi.distance };
  if (S.role === 'suspect' && isActive() && S.tool === 1) {
    ray.far = 3;
    const g = ray.intersectObjects(grabMeshes, false)[0];
    if (g && W.rayBlocked(org, dir, g.distance) >= g.distance - 0.05) info.grab = { id: g.object.userData.id, dist: g.distance };
  }
  return info;
}
let info = { part: null, inter: null, grab: null };
function tryGrab() { if (S.role === 'suspect' && isActive() && S.tool === 1) { const g = aim().grab; if (g) S.grab = { id: g.id, dist: Math.max(1.1, Math.min(2.6, g.dist)) }; } }
function interact() {
  const i = aim();
  if (i.part && (!i.inter || i.part.dist <= i.inter.dist)) return; // E-удержание = опознание
  if (i.inter) net.sendHost({ t: 'toggle', k: i.inter.kind, id: i.inter.id });
}

// ---------------- кадр ----------------
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  // FPS + авто-снижение разрешения
  fpsN++; fpsT += dt;
  if (fpsT >= 2) {
    const fps = fpsN / fpsT; setText('fps', Math.round(fps) + ' FPS');
    if (fps < 28 && pr > 0.45) { pr = Math.max(0.45, pr - 0.1); applyRes(); }
    fpsT = 0; fpsN = 0;
  }
  const frozen = S.role === 'cop' && S.phase === 'prep';
  let mul = 1;
  if (S.grab) mul = S.grab.id < 6 ? (S.bh >= 2 ? 1 : 0.6) : 0.85;
  player.update(dt, S.locked && !frozen, mul);

  if (S.locked) {
    info = aim();
    // подсказки
    let hint = '';
    if (info.part) hint = 'Удерживай E — опознать труп';
    else if (info.inter) hint = 'E — открыть/закрыть ' + (info.inter.kind === 'door' ? 'дверь' : W.conts[info.inter.id].label);
    else if (info.grab && !S.grab) hint = 'ЛКМ (держать) — взять';
    else if (S.role === 'suspect' && S.tool === 2 && stains.list.length) hint = 'ЛКМ — тереть пятно крови';
    setText('hint', hint);
    // опознание (коп)
    if (S.role === 'cop' && S.phase === 'search') {
      S.idLock -= dt;
      if (info.part && player.keys.has('KeyE') && S.idLock <= 0) {
        S.idProg += dt / 2;
        if (S.idProg >= 1) { net.sendHost({ t: 'id', part: info.part.id }); S.idProg = 0; S.idLock = 1; }
      } else S.idProg = Math.max(0, S.idProg - dt * 2);
    } else S.idProg = 0;
    $('ring').style.display = S.idProg > 0.02 ? 'block' : 'none';
    $('ring').style.background = `conic-gradient(#ff3b3b ${S.idProg * 360}deg, rgba(255,255,255,.15) 0)`;
    // уборка крови
    if (mouseDown && S.role === 'suspect' && isActive() && S.tool === 2) {
      mop.rotation.z = -0.2 + Math.sin(now / 90) * 0.25;
      lastClean += dt;
      if (lastClean > 0.1 && dir.y < -0.05) {
        lastClean = 0;
        const t = (0.1 - org.y) / dir.y;
        if (t > 0 && t < 3.3) { const st = stains.nearest(org.x + dir.x * t, org.z + dir.z * t, 0.9); if (st) net.sendHost({ t: 'clean', id: st[0] }); }
      }
    }
    // упускаем захват, если условия пропали
    if (S.grab && (!mouseDown || !isActive() || S.role !== 'suspect')) S.grab = null;
  }

  // отправка своего состояния
  lastSend += dt;
  if (lastSend >= 1 / Q.hz) {
    lastSend = 0;
    const p = player.pos, r = v => Math.round(v * 100) / 100;
    let g = -1, tg = [0, 0, 0];
    if (S.grab) { g = S.grab.id; tg = [r(org.x + dir.x * S.grab.dist), r(org.y + dir.y * S.grab.dist), r(org.z + dir.z * S.grab.dist)]; }
    const pos = [r(p.x), r(p.y), r(p.z)];
    net.send({ t: 'ps', p: pos, y: r(player.yaw), g, tg });
    if (host) host.setLocal(pos, g, tg);
  }

  if (host) {
    host.step(dt);
    for (const e of ents) { e.mesh.position.copy(e.body.position); e.mesh.quaternion.copy(e.body.quaternion); }
  } else {
    const k = 1 - Math.exp(-dt * 18);
    for (const e of ents) { e.mesh.position.lerp(e.tp, k); e.mesh.quaternion.slerp(e.tq, k); }
  }
  avatars.update(dt); W.update(dt); voice.update();
  updateHud();
  renderer.render(scene, camera);
}

$('btnCreate').onclick = () => enter(true);
$('btnJoin').onclick = () => enter(false);
window.__g = { S, get player() { return player; }, get net() { return net; }, get ents() { return ents; }, get host() { return host; }, get W() { return W; } };
