// In-match props that change during a match: cardboard boxes (hiding spots) and cat traps.
import * as THREE from './three.module.js';
import { toon, outline } from './models.js';

/** A cartoon cardboard box, about cat-sized, with open flaps and a strip of tape. */
export function makeBoxMesh() {
  const g = new THREE.Group();
  const card = toon(0xc8935a), dark = toon(0xa8743f), tape = toon(0xe8d9a8);
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.0, 1.25), card);
  body.position.y = 0.5; body.castShadow = true; outline(body, 0.04); g.add(body);
  for (const [x, z, rx, rz] of [[0, 0.62, 0.9, 0], [0, -0.62, -0.9, 0], [0.62, 0, 0, -0.9], [-0.62, 0, 0, 0.9]]) {
    const flap = new THREE.Mesh(new THREE.BoxGeometry(x ? 0.04 : 1.2, 0.42, z ? 0.04 : 1.2), dark);
    flap.position.set(x * 1.12, 1.12, z * 1.12); flap.rotation.set(rx, 0, rz); outline(flap, 0.03); g.add(flap);
  }
  const t = new THREE.Mesh(new THREE.BoxGeometry(1.27, 0.14, 0.3), tape); t.position.y = 0.5; g.add(t);
  // two little peep holes
  for (const sx of [-0.2, 0.2]) {
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.07, 10), new THREE.MeshBasicMaterial({ color: 0x1b1530 }));
    hole.position.set(sx, 0.72, -0.63); hole.rotation.y = Math.PI; g.add(hole);
  }
  return g;
}

/** Yarn ball: a pink ball wrapped in strands, with a loose thread. */
export function makeYarnMesh() {
  const g = new THREE.Group();
  const pink = toon(0xff6fae), light = toon(0xffa9d0);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 10), pink);
  ball.position.y = 0.42; ball.castShadow = true; outline(ball, 0.04); g.add(ball);
  for (let i = 0; i < 4; i++) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.03, 6, 24), light);
    r.position.y = 0.42; r.rotation.set(i * 0.8, i * 1.3, 0); g.add(r);
  }
  const thread = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.025, 6, 16, Math.PI), light);
  thread.position.set(0.55, 0.05, 0); thread.rotation.x = -Math.PI / 2; g.add(thread);
  return g;
}

/** Hairball: a fuzzy grey-green blob with little tufts. Step on it and you slip! */
export function makeHairballMesh() {
  const g = new THREE.Group();
  const fur = toon(0x9aa486), dark = toon(0x737c62);
  const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 1), fur);
  blob.position.y = 0.22; blob.scale.set(1.3, 0.65, 1); blob.castShadow = true; outline(blob, 0.04); g.add(blob);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.28, 5), dark);
    tuft.position.set(Math.cos(a) * 0.34, 0.3, Math.sin(a) * 0.26); tuft.rotation.set(Math.sin(a) * 0.8, 0, -Math.cos(a) * 0.8);
    g.add(tuft);
  }
  // a little "stink" puff so it reads as gross from far away
  const puff = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0xc8f07a, transparent: true, opacity: 0.5 }));
  puff.position.y = 0.75; puff.name = 'puff'; g.add(puff);
  return g;
}

/** Keeps the box and trap meshes of one match in the scene. */
export class MatchProps {
  constructor(scene, W, init) {
    this.scene = scene; this.W = W;
    this.group = new THREE.Group(); scene.add(this.group);
    this.boxes = new Map(); // id -> { data, mesh }
    this.traps = new Map(); // id -> { data, mesh }
    for (const b of init.boxes || []) this.setBox(b);
    for (const t of init.traps || []) this.addTrap(t);
    this.t = 0;
  }
  setBox(b) {
    let e = this.boxes.get(b.id);
    if (!e) { e = { data: b, mesh: makeBoxMesh() }; this.group.add(e.mesh); this.boxes.set(b.id, e); }
    e.data = b;
    e.mesh.position.set(b.x, this.W.groundY(b.x, b.z), b.z);
    e.mesh.rotation.y = b.rot || 0;
    e.mesh.visible = !b.occ; // an occupied box is drawn on the cat inside it
  }
  addTrap(t) {
    if (this.traps.has(t.id)) return;
    const mesh = t.kind === 'yarn' ? makeYarnMesh() : makeHairballMesh();
    mesh.position.set(t.x, this.W.groundY(t.x, t.z), t.z);
    mesh.rotation.y = (t.id * 1.7) % 6.28;
    this.group.add(mesh);
    this.traps.set(t.id, { data: t, mesh });
  }
  removeTrap(id) {
    const e = this.traps.get(id);
    if (!e) return;
    this.group.remove(e.mesh);
    this.traps.delete(id);
  }
  /** The nearest free box within reach, or null. */
  freeBoxNear(x, z, reach) {
    let best = null, bd = reach;
    for (const { data: b } of this.boxes.values()) {
      if (b.occ) continue;
      const d = Math.hypot(b.x - x, b.z - z);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }
  update(dt, cam) {
    this.t += dt;
    for (const { mesh } of this.traps.values()) {
      const far = Math.abs(mesh.position.x - cam.x) > 80 || Math.abs(mesh.position.z - cam.z) > 80;
      mesh.visible = !far;
      if (far) continue;
      const puff = mesh.getObjectByName('puff');
      if (puff) { puff.position.y = 0.6 + ((this.t * 0.5) % 0.6); puff.material.opacity = 0.5 - ((this.t * 0.5) % 0.6) * 0.8; }
    }
  }
  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((n) => { if (n.geometry) n.geometry.dispose(); });
  }
}
