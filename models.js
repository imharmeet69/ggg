// Cartoon models built from simple shapes: cats, water guns, loot.
import * as THREE from './three.module.js';
import { BREEDS, WEAPONS } from './config.js';

let gradient = null;
export function toonGradient() {
  if (gradient) return gradient;
  const data = new Uint8Array([90, 90, 90, 255, 170, 170, 170, 255, 255, 255, 255, 255]);
  gradient = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
  gradient.needsUpdate = true;
  return gradient;
}

const matCache = new Map();
export function toon(color, opts = {}) {
  const { unique, ...rest } = opts;
  const key = color + JSON.stringify(rest);
  if (!unique && matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshToonMaterial({ color, gradientMap: toonGradient(), ...rest });
  if (!unique) matCache.set(key, m);
  return m;
}
export const outlineMat = new THREE.MeshBasicMaterial({ color: 0x1b1530, side: THREE.BackSide });

// Adds a dark "inverted hull" outline to a mesh for the cartoon look.
export function outline(mesh, thickness = 0.04) {
  const o = new THREE.Mesh(mesh.geometry, outlineMat);
  const s = mesh.geometry.boundingSphere || (mesh.geometry.computeBoundingSphere(), mesh.geometry.boundingSphere);
  const k = 1 + thickness / Math.max(0.05, s.radius);
  o.scale.setScalar(k);
  o.raycast = () => {};
  mesh.add(o);
  return mesh;
}

function part(geo, mat, x = 0, y = 0, z = 0, parent, line = 0.035) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  if (line) outline(m, line);
  if (parent) parent.add(m);
  return m;
}

const sphere = (r, w = 16, h = 12) => new THREE.SphereGeometry(r, w, h);

// ---------- Cats ----------
// Returns a Group standing on y=0, facing -Z. Holds references for animation.
export function makeCat(breedId, opts = {}) {
  const breed = BREEDS[breedId] || BREEDS.tabby;
  const c = breed.colors;
  const g = new THREE.Group();
  const rig = new THREE.Group();
  g.add(rig);
  const body = toon(c.body), dark = toon(c.dark), belly = toon(c.belly);
  const isSiamese = breedId === 'siamese', isPersian = breedId === 'persian';
  const isCoon = breedId === 'mainecoon', isSphynx = breedId === 'sphynx', isTabby = breedId === 'tabby';
  const isBengal = breedId === 'bengal', isRagdoll = breedId === 'ragdoll', isBlack = breedId === 'blackcat';
  const pointMat = isSiamese || isRagdoll ? dark : body;

  // torso (upright, cartoon style)
  const torso = part(sphere(0.36), body, 0, 0.72, 0, rig);
  torso.scale.set(1, 1.15, 0.85);
  const tummy = part(sphere(0.27), belly, 0, 0.68, -0.14, rig, 0);
  tummy.scale.set(1, 1.2, 0.6);
  if (isPersian || isCoon || isRagdoll) {
    // fluffy ruff
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      part(sphere(0.14, 8, 6), isCoon || isRagdoll ? belly : body, Math.cos(a) * 0.3, 0.98, Math.sin(a) * 0.24, rig, 0.02);
    }
  }
  if (isBengal) {
    // leopard spots on the body
    const spots = [[0.2, 0.85, -0.2], [-0.22, 0.8, -0.18], [0.3, 0.62, 0.05], [-0.3, 0.6, 0.06], [0.12, 0.55, 0.26],
      [-0.14, 0.75, 0.27], [0.05, 0.95, 0.25], [0.28, 0.82, 0.14], [-0.27, 0.9, 0.1], [0.0, 0.48, -0.2]];
    for (const [x, y, z] of spots) {
      const sp = part(sphere(0.055, 8, 6), dark, x, y, z, rig, 0);
      sp.scale.set(1, 0.8, 0.45);
      sp.lookAt(new THREE.Vector3(x * 3, y, z * 3));
    }
  }
  if (isTabby || isCoon) {
    for (let i = 0; i < 3; i++) {
      const s = part(new THREE.TorusGeometry(0.33, 0.035, 6, 20, Math.PI), dark, 0, 0.58 + i * 0.13, 0.02, rig, 0);
      s.scale.set(1.05, 0.9, 1);
      s.rotation.set(Math.PI / 2, 0, 0);
    }
  }

  // head
  const head = new THREE.Group();
  head.position.set(0, 1.22, 0);
  rig.add(head);
  const skull = part(sphere(0.32), isSiamese ? toon(0xd8c3a0) : body, 0, 0, 0, head);
  skull.scale.set(1.12, 0.95, 1);
  if (isSiamese || isRagdoll) { const mask = part(sphere(0.2), dark, 0, -0.05, -0.17, head, 0); mask.scale.set(1.2, 1, 0.7); }
  if (isBengal) for (const [x, y] of [[-0.14, 0.17], [0.14, 0.17], [0, 0.24], [-0.24, 0.02], [0.24, 0.02]]) {
    const sp = part(sphere(0.04, 8, 6), dark, x, y, -0.26 + Math.abs(x) * 0.3, head, 0); sp.scale.set(1, 0.8, 0.5);
  }
  if (isPersian) for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    part(sphere(0.12, 8, 6), body, Math.cos(a) * 0.3, Math.sin(a) * 0.24, 0.05, head, 0.015);
  }
  if (isTabby) {
    for (let i = -1; i <= 1; i++) { const st = part(new THREE.BoxGeometry(0.05, 0.14, 0.04), dark, i * 0.09, 0.2, -0.24, head, 0); st.rotation.x = -0.6; }
  }
  // muzzle & nose
  const muzzle = part(sphere(0.14), belly, 0, -0.08, -0.25, head, 0.02);
  muzzle.scale.set(1.3, 0.8, 0.8);
  part(sphere(0.045, 8, 6), toon(c.nose), 0, -0.02, -0.36, head, 0);
  // eyes
  const eyeWhite = toon(0xffffff), pupil = new THREE.MeshBasicMaterial({ color: 0x111111 }), iris = toon(c.eye);
  for (const sx of [-1, 1]) {
    const e = part(sphere(0.085, 12, 10), eyeWhite, sx * 0.13, 0.06, -0.26, head, 0.015);
    e.scale.set(1, 1.15, 0.6);
    const ir = part(sphere(0.06, 10, 8), iris, sx * 0.13, 0.05, -0.31, head, 0);
    ir.scale.set(1, 1.2, 0.4);
    const pu = part(sphere(0.03, 8, 6), pupil, sx * 0.13, 0.05, -0.335, head, 0);
    pu.scale.set(0.6, 1.4, 0.4);
    part(sphere(0.015, 6, 4), eyeWhite, sx * 0.13 + 0.02, 0.09, -0.34, head, 0);
  }
  // whiskers
  const wMat = new THREE.MeshBasicMaterial({ color: isSphynx ? 0xb07060 : isBlack ? 0xdddddd : 0x333333 });
  for (const sx of [-1, 1]) for (let i = 0; i < 2; i++) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.32), wMat);
    w.rotation.z = Math.PI / 2 + sx * (0.12 - i * 0.22);
    w.position.set(sx * 0.2, -0.08 - i * 0.04, -0.3);
    head.add(w);
  }
  // ears
  const earSize = isSphynx ? 1.45 : isPersian ? 0.7 : isCoon ? 1.15 : isRagdoll ? 0.9 : 1;
  for (const sx of [-1, 1]) {
    const ear = part(new THREE.ConeGeometry(0.12 * earSize, 0.26 * earSize, 4), isSiamese || isRagdoll ? dark : body, sx * 0.19, 0.27, 0, head);
    ear.rotation.z = -sx * 0.35; ear.rotation.y = Math.PI / 4;
    const inner = part(new THREE.ConeGeometry(0.07 * earSize, 0.17 * earSize, 4), toon(isBlack ? 0x6a4a5a : 0xffb3c4), sx * 0.19, 0.25, -0.04, head, 0);
    inner.rotation.copy(ear.rotation);
    if (isCoon) { const tuft = part(new THREE.ConeGeometry(0.025, 0.14, 4), dark, sx * 0.25, 0.47, 0, head, 0); tuft.rotation.z = -sx * 0.35; }
  }

  // arms (hold the gun out front)
  const arms = [];
  for (const sx of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(sx * 0.3, 0.92, -0.05);
    const a = part(new THREE.CapsuleGeometry(0.08, 0.28, 4, 8), pointMat, 0, -0.16, 0, arm);
    a.rotation.x = 0;
    part(sphere(0.095), isSiamese ? dark : belly, 0, -0.36, 0, arm, 0.02);
    arm.rotation.x = -1.2; arm.rotation.z = sx * 0.35;
    rig.add(arm); arms.push(arm);
  }
  // legs
  const legs = [];
  for (const sx of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(sx * 0.17, 0.42, 0);
    part(new THREE.CapsuleGeometry(0.1, 0.18, 4, 8), pointMat, 0, -0.18, 0, leg);
    const foot = part(sphere(0.11), isSiamese ? dark : belly, 0, -0.36, -0.06, leg, 0.02);
    foot.scale.set(1, 0.6, 1.4);
    rig.add(leg); legs.push(leg);
  }
  // tail
  const tail = new THREE.Group();
  tail.position.set(0, 0.5, 0.28);
  rig.add(tail);
  const segs = 6;
  const tailThick = isCoon || isPersian || isRagdoll ? 1.9 : isSphynx ? 0.7 : 1;
  let prev = tail;
  const tailSegs = [];
  for (let i = 0; i < segs; i++) {
    const s = new THREE.Group();
    s.position.set(0, i === 0 ? 0 : 0.13, 0);
    s.rotation.x = 0.35;
    const col = isSiamese || isRagdoll || (isTabby && i % 2) || (isCoon && i % 2) || (isBengal && i % 2) ? dark : body;
    part(sphere(0.07 * tailThick * (1 - i * 0.08), 8, 6), col, 0, 0.07, 0, s, 0.02);
    prev.add(s); prev = s; tailSegs.push(s);
  }

  // hidden gun holder (in front of hands)
  const gunSocket = new THREE.Group();
  gunSocket.position.set(0.05, 0.92, -0.45);
  rig.add(gunSocket);

  rig.scale.setScalar(breed.scale);
  g.userData = { rig, head, arms, legs, tailSegs, gunSocket, breed: breedId, walk: 0 };
  return g;
}

export function animateCat(cat, dt, moving, speed = 1, extra = {}) {
  const u = cat.userData;
  u.walk += dt * (moving ? 10 * speed : 0);
  u.t = (u.t || 0) + dt;
  const sw = moving ? Math.sin(u.walk) * 0.6 : 0;
  u.legs[0].rotation.x = sw; u.legs[1].rotation.x = -sw;
  u.rig.position.y = moving ? Math.abs(Math.sin(u.walk)) * 0.06 : Math.sin(u.t * 2) * 0.01;
  u.tailSegs.forEach((s, i) => { s.rotation.z = Math.sin(u.t * 3 + i * 0.6) * 0.18; });
  if (extra.pitch != null) u.head.rotation.x = -extra.pitch * 0.5;
  const armPitch = -1.25 - (extra.pitch || 0) * 0.6;
  u.arms[0].rotation.x = armPitch; u.arms[1].rotation.x = armPitch;
  u.gunSocket.rotation.x = (extra.pitch || 0) * 0.8;
  if (extra.using) { u.arms[0].rotation.x = -2.2 + Math.sin(u.t * 12) * 0.2; }
}

// ---------- Water guns ----------
// Returns a Group pointing along -Z, with userData.tank (mesh whose scale.y shows fill).
export function makeGun(type) {
  const def = WEAPONS[type] || WEAPONS.pistol;
  const g = new THREE.Group();
  const main = toon(def.color), acc = toon(def.accent), grey = toon(0x4a4a5a);
  const waterMat = new THREE.MeshToonMaterial({ color: 0x4fc3ff, gradientMap: toonGradient(), transparent: true, opacity: 0.85 });
  const glass = new THREE.MeshBasicMaterial({ color: 0xe0f7ff, transparent: true, opacity: 0.25, depthWrite: false });
  const L = 0.02;
  let tankR = 0.07, tankH = 0.18, tankPos = [0, 0.12, 0.02];
  if (type === 'pistol') {
    part(new THREE.BoxGeometry(0.09, 0.1, 0.32), main, 0, 0, 0, g, L);
    part(new THREE.CylinderGeometry(0.025, 0.03, 0.14, 10).rotateX(Math.PI / 2), acc, 0, 0.01, -0.22, g, L);
    const h = part(new THREE.BoxGeometry(0.07, 0.17, 0.08), main, 0, -0.11, 0.09, g, L); h.rotation.x = 0.3;
    part(new THREE.TorusGeometry(0.035, 0.01, 6, 10), acc, 0, -0.07, 0.01, g, 0).rotation.y = Math.PI / 2;
    tankR = 0.055; tankH = 0.12; tankPos = [0, 0.1, 0.04];
  } else if (type === 'rifle') {
    part(new THREE.BoxGeometry(0.1, 0.12, 0.62), main, 0, 0, 0, g, L);
    part(new THREE.CylinderGeometry(0.03, 0.035, 0.3, 10).rotateX(Math.PI / 2), acc, 0, 0.02, -0.44, g, L);
    part(new THREE.BoxGeometry(0.08, 0.16, 0.1), main, 0, -0.12, 0.12, g, L).rotation.x = 0.3;
    part(new THREE.BoxGeometry(0.08, 0.12, 0.22), acc, 0, -0.02, 0.38, g, L);
    part(new THREE.BoxGeometry(0.06, 0.12, 0.08), grey, 0, -0.1, -0.15, g, L);
    tankR = 0.08; tankH = 0.24; tankPos = [0, 0.15, 0.05];
  } else if (type === 'shotgun') {
    part(new THREE.BoxGeometry(0.14, 0.14, 0.55), main, 0, 0, 0, g, L);
    for (const sx of [-0.035, 0.035]) part(new THREE.CylinderGeometry(0.035, 0.04, 0.25, 10).rotateX(Math.PI / 2), acc, sx, 0.02, -0.38, g, L);
    part(new THREE.BoxGeometry(0.16, 0.08, 0.2), acc, 0, -0.08, -0.15, g, L);
    part(new THREE.BoxGeometry(0.09, 0.17, 0.1), main, 0, -0.12, 0.14, g, L).rotation.x = 0.3;
    tankR = 0.1; tankH = 0.2; tankPos = [0, 0.16, 0.08];
  } else if (type === 'sniper') {
    part(new THREE.BoxGeometry(0.09, 0.1, 0.8), main, 0, 0, 0, g, L);
    part(new THREE.CylinderGeometry(0.022, 0.026, 0.5, 10).rotateX(Math.PI / 2), acc, 0, 0.01, -0.62, g, L);
    part(new THREE.CylinderGeometry(0.035, 0.035, 0.28, 10).rotateX(Math.PI / 2), grey, 0, 0.11, -0.05, g, L);
    part(new THREE.BoxGeometry(0.08, 0.14, 0.24), acc, 0, -0.03, 0.46, g, L);
    part(new THREE.BoxGeometry(0.07, 0.15, 0.08), main, 0, -0.12, 0.15, g, L).rotation.x = 0.3;
    tankR = 0.06; tankH = 0.22; tankPos = [0, 0.1, 0.22];
  } else if (type === 'balloon') {
    part(new THREE.CylinderGeometry(0.12, 0.1, 0.55, 14).rotateX(Math.PI / 2), main, 0, 0, 0, g, L);
    part(new THREE.CylinderGeometry(0.14, 0.12, 0.08, 14).rotateX(Math.PI / 2), acc, 0, 0, -0.3, g, L);
    part(new THREE.BoxGeometry(0.08, 0.17, 0.1), acc, 0, -0.15, 0.1, g, L).rotation.x = 0.3;
    const bal = part(sphere(0.09), toon(0xff3d6e), 0, 0, -0.33, g, 0.015);
    bal.scale.set(1, 1, 1.2);
    tankR = 0.07; tankH = 0.16; tankPos = [0, 0.17, 0.12];
  }
  // transparent water tank on top
  const tankGlass = new THREE.Mesh(new THREE.CylinderGeometry(tankR, tankR, tankH, 14), glass);
  tankGlass.position.set(...tankPos);
  g.add(tankGlass);
  const tankWater = new THREE.Mesh(new THREE.CylinderGeometry(tankR * 0.86, tankR * 0.86, tankH, 14).translate(0, tankH / 2, 0), waterMat);
  tankWater.position.set(tankPos[0], tankPos[1] - tankH / 2, tankPos[2]);
  g.add(tankWater);
  part(new THREE.CylinderGeometry(tankR * 0.6, tankR * 0.6, 0.03, 10), acc, tankPos[0], tankPos[1] + tankH / 2 + 0.015, tankPos[2], g, 0.01);
  g.userData = { tank: tankWater, type };
  return g;
}

// ---------- Loot pickups ----------
export function makeLootMesh(l) {
  const g = new THREE.Group();
  if (l.kind === 'weapon') {
    const gun = makeGun(l.type);
    gun.scale.setScalar(1.6);
    gun.rotation.y = Math.PI / 2;
    g.add(gun);
    gun.userData.tank.scale.y = Math.max(0.02, l.tank / WEAPONS[l.type].tank);
  } else if (l.type === 'bottle') {
    const bottleMat = new THREE.MeshToonMaterial({ color: 0x7fd6ff, gradientMap: toonGradient(), transparent: true, opacity: 0.8 });
    part(new THREE.CylinderGeometry(0.13, 0.13, 0.42, 12), bottleMat, 0, 0, 0, g, 0.02);
    part(new THREE.CylinderGeometry(0.06, 0.12, 0.1, 12), bottleMat, 0, 0.26, 0, g, 0.015);
    part(new THREE.CylinderGeometry(0.065, 0.065, 0.07, 12), toon(0x2f7cff), 0, 0.34, 0, g, 0.015);
    part(new THREE.CylinderGeometry(0.135, 0.135, 0.12, 12), toon(0xffffff), 0, 0.02, 0, g, 0);
  } else if (l.type === 'fish') {
    const f = part(sphere(0.16), toon(0xff9f43), 0, 0, 0, g, 0.025);
    f.scale.set(1.6, 0.8, 0.5);
    const tail = part(new THREE.ConeGeometry(0.12, 0.18, 3), toon(0xff7f11), 0.3, 0, 0, g, 0.02);
    tail.rotation.z = Math.PI / 2;
    part(sphere(0.03, 6, 4), new THREE.MeshBasicMaterial({ color: 0x111111 }), -0.17, 0.04, 0.07, g, 0);
  } else if (l.type === 'tuna') {
    part(new THREE.CylinderGeometry(0.2, 0.2, 0.16, 18), toon(0xc9d6df), 0, 0, 0, g, 0.025);
    part(new THREE.CylinderGeometry(0.205, 0.205, 0.09, 18), toon(0x2e86de), 0, 0, 0, g, 0);
    part(new THREE.TorusGeometry(0.06, 0.015, 6, 12), toon(0xdfe6e9), 0, 0.09, 0, g, 0).rotation.x = Math.PI / 2;
  } else if (l.type === 'catnip') {
    const c = part(new THREE.CylinderGeometry(0.2, 0.2, 0.07, 16), toon(0xd9a066), 0, 0, 0, g, 0.025);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      part(sphere(0.035, 6, 4), toon(0x3fbf4f), Math.cos(a) * 0.11, 0.05, Math.sin(a) * 0.11, c, 0);
    }
  }
  // glowing ring under loot
  const ringCol = l.kind === 'weapon' ? { pistol: 0xcfd8dc, rifle: 0x3aa0ff, shotgun: 0x3aa0ff, sniper: 0xb065ff, balloon: 0xffb020 }[l.type] : 0xffffff;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.6, 24).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: ringCol, transparent: true, opacity: 0.55, depthWrite: false }));
  ring.position.y = -0.38;
  g.add(ring);
  return g;
}
