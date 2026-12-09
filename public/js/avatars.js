// Другие игроки: простые low-poly человечки, общие геометрии.
import * as THREE from 'three';

const gBody = new THREE.BoxGeometry(.5, .7, .28), gHead = new THREE.SphereGeometry(.17, 8, 6), gLeg = new THREE.BoxGeometry(.2, .7, .22);
const mats = { suspect: new THREE.MeshLambertMaterial({ color: 0xff9f43 }), cop: new THREE.MeshLambertMaterial({ color: 0x3b82f6 }) };
const skin = new THREE.MeshLambertMaterial({ color: 0xf1c27d });

export class Avatars {
  constructor(scene) { this.scene = scene; this.map = new Map(); }
  ensure(id) {
    let a = this.map.get(id);
    if (!a) {
      const g = new THREE.Group(), body = new THREE.Mesh(gBody, mats.suspect); body.position.y = 1.05;
      const head = new THREE.Mesh(gHead, skin); head.position.y = 1.55;
      const l1 = new THREE.Mesh(gLeg, mats.suspect); l1.position.set(.13, .35, 0);
      const l2 = new THREE.Mesh(gLeg, mats.suspect); l2.position.set(-.13, .35, 0);
      g.add(body, head, l1, l2); this.scene.add(g);
      a = { g, parts: [body, l1, l2], tp: new THREE.Vector3(), yaw: 0, ty: 0, first: true, role: 'suspect' }; this.map.set(id, a);
    }
    return a;
  }
  set(id, x, y, z, yaw) { const a = this.ensure(id); a.tp.set(x, y, z); a.ty = yaw; if (a.first) { a.g.position.copy(a.tp); a.first = false; } }
  setRole(id, role) { const a = this.ensure(id); a.role = role; for (const p of a.parts) p.material = mats[role] || mats.suspect; }
  getPos(id) { const a = this.map.get(id); return a ? a.g.position : null; }
  remove(id) { const a = this.map.get(id); if (a) { this.scene.remove(a.g); this.map.delete(id); } }
  update(dt) {
    const k = 1 - Math.exp(-dt * 14);
    for (const a of this.map.values()) {
      a.g.position.lerp(a.tp, k);
      let d = a.ty - a.g.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); a.g.rotation.y += d * k;
    }
  }
}
