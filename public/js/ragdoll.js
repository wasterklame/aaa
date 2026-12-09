// Труп: 6 сегментов (торс, голова, 2 руки, 2 ноги). Физика (cannon-es) создаётся только у хоста.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';

const DEF = [
  { n: 'torso', sh: 'box', h: [.25, .35, .14], m: 8, c: 0xd24b4b, off: [0, 0, 0] },
  { n: 'head', sh: 'sph', r: .17, m: 3, c: 0xf1c27d, off: [0, .57, 0] },
  { n: 'armR', sh: 'box', h: [.07, .3, .07], m: 2, c: 0xd24b4b, off: [.32, 0, 0] },
  { n: 'armL', sh: 'box', h: [.07, .3, .07], m: 2, c: 0xd24b4b, off: [-.32, 0, 0] },
  { n: 'legR', sh: 'box', h: [.09, .4, .09], m: 4, c: 0x3a4a8a, off: [.12, -.75, 0] },
  { n: 'legL', sh: 'box', h: [.09, .4, .09], m: 4, c: 0x3a4a8a, off: [-.12, -.75, 0] },
];
const DOWN = new CANNON.Vec3(0, -1, 0), UP = new CANNON.Vec3(0, 1, 0);

export function createRagdoll(scene, pworld) {
  const parts = DEF.map((d, i) => {
    const geo = d.sh === 'box' ? new THREE.BoxGeometry(d.h[0] * 2, d.h[1] * 2, d.h[2] * 2) : new THREE.SphereGeometry(d.r, 8, 6);
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: d.c }));
    mesh.userData.id = i; scene.add(mesh);
    let body = null;
    if (pworld) {
      const shape = d.sh === 'box' ? new CANNON.Box(new CANNON.Vec3(...d.h)) : new CANNON.Sphere(d.r);
      body = new CANNON.Body({ mass: d.m, shape, linearDamping: 0.3, angularDamping: 0.6, allowSleep: false });
      pworld.addBody(body);
    }
    return { id: i, isPart: true, mesh, body, def: d, tp: new THREE.Vector3(), tq: new THREE.Quaternion(), first: true };
  });
  if (pworld) {
    const [torso, head, armR, armL, legR, legL] = parts.map(p => p.body);
    const link = (a, b, pa, pb, axA, axB, angle) => pworld.addConstraint(new CANNON.ConeTwistConstraint(a, b, {
      pivotA: new CANNON.Vec3(...pa), pivotB: new CANNON.Vec3(...pb), axisA: axA, axisB: axB,
      angle, twistAngle: 0.8, maxForce: 1e4, collideConnected: false,
    }));
    link(torso, head, [0, .37, 0], [0, -.2, 0], UP, UP, 0.8);
    link(torso, armR, [.32, .3, 0], [0, .3, 0], DOWN, DOWN, 1.7);
    link(torso, armL, [-.32, .3, 0], [0, .3, 0], DOWN, DOWN, 1.7);
    link(torso, legR, [.12, -.35, 0], [0, .4, 0], DOWN, DOWN, 1.2);
    link(torso, legL, [-.12, -.35, 0], [0, .4, 0], DOWN, DOWN, 1.2);
  }
  // уложить тело на пол лицом вверх, голова к -Z
  parts.reset = (x, y, z) => {
    if (!pworld) return;
    const q = new CANNON.Quaternion(); q.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
    for (const p of parts) {
      const [ox, oy, oz] = p.def.off, b = p.body;
      b.position.set(x + ox, y + oz, z - oy); b.quaternion.copy(q);
      b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0); b.force.set(0, 0, 0); b.torque.set(0, 0, 0); b.wakeUp();
    }
  };
  return parts;
}
