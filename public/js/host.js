// Правила и физика — только в браузере хоста. Клиенты шлют события, хост рассылает состояние.
import * as CANNON from 'cannon-es';

const PREP = 60, SEARCH = 180, END = 10;

export class Host {
  constructor({ net, W, ents, pworld, Q }) {
    Object.assign(this, { net, W, ents, pworld, Q });
    this.players = new Map(); this.phase = 'lobby'; this.tm = 0; this.result = ''; this.roles = {}; this.solo = false;
    this.acc = 0; this.sendAcc = 0; this.stains = []; this.nextStain = 1; this.stainDirty = false; this.stainAcc = 0; this.lastDrop = null;
    this.bh = 0;
    this.addPlayer(net.id);
    net.on('peer+', m => this.addPlayer(m.id));
    net.on('peer-', m => this.players.delete(m.id));
    net.on('ps', m => { const p = this.players.get(m.from); if (p) { p.pos = m.p; p.g = m.g; p.t = m.tg; } });
    net.on('toggle', m => this.toggle(m));
    net.on('clean', m => this.clean(m));
    net.on('id', m => this.ident(m));
  }
  addPlayer(id) { if (!this.players.has(id)) this.players.set(id, { id, pos: [4, 0, 15], g: -1, t: [0, 0, 0] }); }
  setLocal(pos, g, t) { const p = this.players.get(this.net.id); p.pos = pos; p.g = g; p.t = t; }
  emit(m) { this.net.emitAll(m); }
  active() { return this.phase === 'prep' || this.phase === 'search'; }

  start() {
    if (this.phase !== 'lobby') return;
    const ids = [...this.players.keys()].sort((a, b) => a - b);
    const roles = {}; ids.forEach(i => roles[i] = 'suspect');
    this.solo = ids.length === 1;
    if (!this.solo) roles[ids[Math.floor(Math.random() * ids.length)]] = 'cop';
    this.roles = roles;
    // сброс мира
    const [bx, by, bz] = this.W.spawn.body;
    this.ents.reset(bx, by, bz);
    for (const e of this.ents) if (!e.isPart) { const b = e.body; b.position.set(...e.spawn); b.quaternion.set(0, 0, 0, 1); b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0); b.wakeUp(); }
    this.W.closeAll();
    this.stains = []; this.nextStain = 1; this.addStain(bx, bz, 1.3); this.lastDrop = [bx, bz];
    for (const p of this.players.values()) p.g = -1;
    this.phase = 'prep'; this.tm = PREP; this.result = '';
    this.emit({ t: 'roles', roles, solo: this.solo, phase: 'prep' });
  }
  addStain(x, z, s) { this.stains.push([this.nextStain++, +x.toFixed(2), +z.toFixed(2), s]); this.stainDirty = true; }
  endRound(result) { this.phase = 'end'; this.result = result; this.tm = END; for (const p of this.players.values()) p.g = -1; }

  toggle(m) {
    const c = this.W.centerOf(m.k, m.id); if (!c) return;
    const from = this.players.get(m.from); if (!from) return;
    if (Math.hypot(from.pos[0] - c[0], from.pos[2] - c[1]) > 5) return;
    const obj = m.k === 'door' ? this.W.doors[m.id] : this.W.conts[m.id];
    const willOpen = !obj.open;
    if (!willOpen && m.k === 'door' && this.W.doorOccupied(m.id, [...this.players.values()].map(p => p.pos))) return;
    this.W.setOpen(m.k, m.id, willOpen);
  }
  clean(m) {
    if (!this.active() || this.roles[m.from] !== 'suspect') return;
    const s = this.stains.find(s => s[0] === m.id); if (!s) return;
    s[3] -= 0.14;
    if (s[3] < 0.22) this.stains = this.stains.filter(x => x !== s);
    this.stainDirty = true;
  }
  ident(m) {
    if (this.phase !== 'search' || this.roles[m.from] !== 'cop') return;
    const e = this.ents[m.part]; const p = this.players.get(m.from);
    if (!e || !e.isPart || !p) return;
    const bp = e.body.position;
    if (this.W.hiddenAt(bp)) return;
    if (Math.hypot(bp.x - p.pos[0], bp.z - p.pos[2]) > 4.2) return;
    this.endRound('cop');
  }

  applyGrabs() {
    const bodiesHeld = new Set();
    for (const p of this.players.values()) {
      if (p.g < 0) continue;
      const e = this.ents[p.g];
      if (!e || !this.active() || this.roles[p.id] !== 'suspect') { p.g = -1; continue; }
      const b = e.body, t = p.t;
      if (Math.hypot(t[0] - p.pos[0], t[2] - p.pos[2]) > 5) { p.g = -1; continue; }
      const k = 150 * b.mass, c = 25 * b.mass;
      let fx = k * (t[0] - b.position.x) - c * b.velocity.x, fy = k * (Math.max(0.25, t[1]) - b.position.y) - c * b.velocity.y, fz = k * (t[2] - b.position.z) - c * b.velocity.z;
      const max = e.isPart ? 450 : 320, mag = Math.hypot(fx, fy, fz);
      if (mag > max) { const s = max / mag; fx *= s; fy *= s; fz *= s; }
      b.applyForce(new CANNON.Vec3(fx, fy, fz)); b.wakeUp();
      if (e.isPart) bodiesHeld.add(p.id);
    }
    this.bh = bodiesHeld.size;
  }

  step(dt) {
    // таймеры
    if (this.phase !== 'lobby') {
      this.tm -= dt;
      if (this.tm <= 0) {
        if (this.phase === 'prep') {
          if (this.solo) { for (const id in this.roles) this.roles[id] = 'cop'; }
          this.phase = 'search'; this.tm = SEARCH;
          this.emit({ t: 'roles', roles: this.roles, solo: this.solo, phase: 'search' });
        } else if (this.phase === 'search') this.endRound('suspects');
        else if (this.phase === 'end') { this.phase = 'lobby'; this.tm = 0; }
      }
    }
    // физика фиксированным шагом
    this.acc += dt; let n = 0;
    while (this.acc >= this.Q.step && n < this.Q.sub) { this.applyGrabs(); this.pworld.step(this.Q.step); this.acc -= this.Q.step; n++; }
    if (this.acc > this.Q.step) this.acc = 0;
    // следы крови от волочения трупа
    const tp = this.ents[0].body.position;
    if (this.lastDrop && this.active() && tp.y < 0.7 && Math.hypot(tp.x - this.lastDrop[0], tp.z - this.lastDrop[1]) > 1.4 && this.stains.length < 28) {
      this.addStain(tp.x + (Math.random() - .5) * .3, tp.z + (Math.random() - .5) * .3, 0.35 + Math.random() * .3);
      this.lastDrop = [tp.x, tp.z];
    }
    // рассылка
    this.stainAcc += dt;
    if (this.stainDirty && this.stainAcc > 0.2) { this.stainAcc = 0; this.stainDirty = false; this.emit({ t: 'st', l: this.stains }); }
    this.sendAcc += dt;
    if (this.sendAcc >= 1 / this.Q.hz) {
      this.sendAcc = 0;
      const b = []; const r = v => Math.round(v * 1000) / 1000;
      for (const e of this.ents) { const p = e.body.position, q = e.body.quaternion; b.push(r(p.x), r(p.y), r(p.z), r(q.x), r(q.y), r(q.z), r(q.w)); }
      this.emit({ t: 's', ph: this.phase, tm: Math.ceil(this.tm), res: this.result, b, o: this.W.openBits(), bh: this.bh });
    }
  }
}
