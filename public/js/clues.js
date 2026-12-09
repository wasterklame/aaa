// Пятна крови: общий материал/геометрия, мешей не больше 40.
import * as THREE from 'three';

export class Stains {
  constructor(scene) {
    this.scene = scene; this.map = new Map();
    this.geo = new THREE.CircleGeometry(0.5, 12); this.geo.rotateX(-Math.PI / 2);
    this.mat = new THREE.MeshBasicMaterial({ color: 0x8a0f14, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.list = [];
  }
  set(list) {
    this.list = list;
    const seen = new Set();
    for (const [id, x, z, s] of list) {
      seen.add(id);
      let m = this.map.get(id);
      if (!m) { m = new THREE.Mesh(this.geo, this.mat); this.scene.add(m); this.map.set(id, m); }
      const inside = x > 0 && x < 16 && z > 0 && z < 12;
      m.position.set(x, inside ? 0.12 : 0.03, z); m.scale.set(s, 1, s);
    }
    for (const [id, m] of this.map) if (!seen.has(id)) { this.scene.remove(m); this.map.delete(id); }
  }
  nearest(x, z, r) {
    let best = null, bd = r * r;
    for (const s of this.list) { const d = (s[1] - x) ** 2 + (s[2] - z) ** 2; if (d < bd + (s[3] * 0.5) ** 2) { if (!best || d < bd) { best = s; bd = Math.min(bd, d); } } }
    return best;
  }
}
