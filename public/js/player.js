// Управление от первого лица + простые AABB-коллизии (без физического движка — дёшево для слабых ПК).
import * as THREE from 'three';

const R = 0.3, HEIGHT = 1.7, EYE = 1.6, GRAV = 20, JUMP = 6.5, WALK = 4.2, RUN = 6.5;

export class Player {
  constructor(camera, world) {
    this.camera = camera; this.W = world;
    this.pos = new THREE.Vector3(4, 0, 15); this.vy = 0; this.ground = true;
    this.yaw = 0; this.pitch = 0; this.keys = new Set();
    camera.rotation.order = 'YXZ';
  }
  teleport(p) { this.pos.set(p[0], p[1], p[2]); this.vy = 0; }
  look(dx, dy) {
    this.yaw -= dx * 0.0022; this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - dy * 0.0022));
  }
  hits() {
    const p = this.pos;
    for (const s of this.W.solids) {
      if (!s.enabled) continue;
      if (p.x + R > s.min[0] && p.x - R < s.max[0] && p.y + HEIGHT > s.min[1] && p.y < s.max[1] && p.z + R > s.min[2] && p.z - R < s.max[2]) return s;
    }
    return null;
  }
  tryMove(axis, d) {
    const p = this.pos; p[axis] += d;
    if (!this.hits()) return;
    if (this.ground) { const oy = p.y; for (const up of [0.2, 0.5]) { p.y = oy + up; if (!this.hits()) return; } p.y = oy; }
    p[axis] -= d;
  }
  update(dt, active, speedMul = 1) {
    const k = this.keys;
    let fx = 0, fz = 0;
    if (active) {
      fz = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0); fx = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
      const l = Math.hypot(fx, fz); if (l > 1) { fx /= l; fz /= l; }
    }
    const sp = (k.has('ShiftLeft') ? RUN : WALK) * speedMul;
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const vx = (fx * cos - fz * sin) * sp, vz = (-fx * sin - fz * cos) * sp;
    this.tryMove('x', vx * dt); this.tryMove('z', vz * dt);
    if (active && k.has('Space') && this.ground) { this.vy = JUMP; this.ground = false; }
    this.vy -= GRAV * dt; this.pos.y += this.vy * dt; this.ground = false;
    const s = this.hits();
    if (s) {
      if (this.vy <= 0) { this.pos.y = s.max[1]; this.ground = true; } else this.pos.y = s.min[1] - HEIGHT;
      this.vy = 0;
    }
    if (this.pos.y <= 0) { this.pos.y = 0; this.vy = 0; this.ground = true; }
    this.camera.position.set(this.pos.x, this.pos.y + EYE, this.pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }
}
