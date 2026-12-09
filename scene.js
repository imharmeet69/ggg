// Builds the static cartoon forest: terrain, rivers, trees, rocks, sheds, sky.
import * as THREE from '/vendor/three/three.module.js';
import * as W from './world.js';
import { toon, toonGradient, outlineMat, outline } from './models.js';

function makeInstanced(geo, mat, list, matrixFn, colorFn, withOutline = 0) {
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  const m = new THREE.Matrix4();
  const col = new THREE.Color();
  list.forEach((it, i) => {
    matrixFn(it, m);
    mesh.setMatrixAt(i, m);
    if (colorFn) { colorFn(it, col); mesh.setColorAt(i, col); }
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.instanceMatrix.needsUpdate = true;
  const group = new THREE.Group();
  group.add(mesh);
  if (withOutline) {
    const og = geo.clone();
    og.computeBoundingBox();
    const c = new THREE.Vector3(); og.boundingBox.getCenter(c);
    og.translate(-c.x, -c.y, -c.z).scale(1 + withOutline, 1 + withOutline * 0.8, 1 + withOutline).translate(c.x, c.y, c.z);
    const o = new THREE.InstancedMesh(og, outlineMat, list.length);
    for (let i = 0; i < list.length; i++) { mesh.getMatrixAt(i, m); o.setMatrixAt(i, m); }
    o.instanceMatrix.needsUpdate = true;
    group.add(o);
  }
  return group;
}

function waterTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#3aa8ee'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 3; g.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const x = (i * 47) % 128, y = (i * 29) % 128;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 8, y - 5, x + 16, y); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(40, 40);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildWorld(scene) {
  W.initWorld();
  const world = new THREE.Group();
  scene.add(world);

  // ---------- sky & light ----------
  scene.background = new THREE.Color(0x9fdcff);
  scene.fog = new THREE.Fog(0xbfe8ff, 70, 260);
  const skyGeo = new THREE.SphereGeometry(450, 24, 12);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x4aa8ff) }, bottom: { value: new THREE.Color(0xd8f3ff) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float t = smoothstep(-0.05, 0.6, vP.y); gl_FragColor = vec4(mix(bottom, top, t), 1.0); }',
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.renderOrder = -1;
  scene.add(sky);

  const hemi = new THREE.HemisphereLight(0xdff4ff, 0x6a8f3a, 1.3);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2d6, 2.2);
  sun.position.set(60, 100, 40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 1; sc.far = 250;
  sun.shadow.bias = -0.0005;
  scene.add(sun, sun.target);

  // clouds
  const clouds = new THREE.Group();
  const cloudMat = toon(0xffffff);
  for (let i = 0; i < 26; i++) {
    const c = new THREE.Group();
    const n = 3 + (i % 3);
    for (let k = 0; k < n; k++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(6 + (k % 2) * 3, 10, 8), cloudMat);
      s.position.set(k * 7 - n * 3.5, (k % 2) * 2, (k % 3) * 2);
      c.add(s);
    }
    c.position.set(((i * 97) % 500) - 250, 70 + (i % 4) * 8, ((i * 61) % 500) - 250);
    clouds.add(c);
  }
  scene.add(clouds);

  // ---------- terrain ----------
  const SEG = 200;
  const tg = new THREE.PlaneGeometry(400, 400, SEG, SEG).rotateX(-Math.PI / 2);
  const pos = tg.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cA = new THREE.Color(0x7ccf4a), cB = new THREE.Color(0x5bb53b), sand = new THREE.Color(0xe9d79a);
  const rock = new THREE.Color(0x9c9a8f), snow = new THREE.Color(0xf4f7ff), mud = new THREE.Color(0x8a6d45);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = W.heightAt(x, z);
    pos.setY(i, h);
    const wd = W.waterDistAt(x, z);
    const n = (Math.sin(x * 0.21) * Math.cos(z * 0.17) + 1) * 0.5;
    tmp.copy(cA).lerp(cB, n);
    if (h > 22) tmp.lerp(rock, Math.min(1, (h - 22) / 8));
    if (h > 40) tmp.lerp(snow, Math.min(1, (h - 40) / 6));
    if (wd < 3.5) tmp.lerp(sand, 1 - Math.max(0, wd) / 3.5);
    if (wd < 0) tmp.copy(mud);
    for (const p of W.POIS) {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < p.r * 0.8) tmp.lerp(new THREE.Color(0xa7d36a), 0.35);
    }
    colors.set([tmp.r, tmp.g, tmp.b], i * 3);
  }
  tg.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  tg.computeVertexNormals();
  const terrain = new THREE.Mesh(tg, new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() }));
  terrain.receiveShadow = true;
  world.add(terrain);

  // ---------- water ----------
  const wtex = waterTexture();
  const water = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2),
    new THREE.MeshToonMaterial({ map: wtex, transparent: true, opacity: 0.82, gradientMap: toonGradient() }));
  water.position.y = W.WATER_LEVEL - 0.12;
  world.add(water);

  // ---------- trees ----------
  const pines = W.TREES.filter((t) => t.type === 'pine');
  const rounds = W.TREES.filter((t) => t.type === 'round');
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3();
  const place = (dy, sx = 1, sy = 1) => (t, m) => {
    q.setFromAxisAngle(up, t.rot);
    v.set(t.x, t.y0 + 0.75 + dy * t.scale, t.z);
    s.set(t.scale * sx, t.scale * sy, t.scale * sx);
    m.compose(v, q, s);
  };
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 2.6, 7).translate(0, 1.3, 0);
  const trunkMat = toon(0x8a5a33);
  world.add(makeInstanced(trunkGeo, trunkMat, W.TREES, place(0), null, 0.12));
  const pineColor = (t, c) => c.setHSL(0.33 + t.hue * 0.06, 0.55, 0.3 + t.hue * 0.1);
  const leafMat = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: toonGradient() });
  const cone = (r, h, y) => new THREE.ConeGeometry(r, h, 8).translate(0, y, 0);
  world.add(makeInstanced(cone(2.3, 3.2, 3.4), leafMat, pines, place(0), pineColor, 0.08));
  world.add(makeInstanced(cone(1.8, 2.8, 4.9), leafMat, pines, place(0), pineColor, 0.08));
  world.add(makeInstanced(cone(1.2, 2.3, 6.3), leafMat, pines, place(0), pineColor, 0.08));
  const roundColor = (t, c) => {
    if (t.hue > 0.88) c.setHSL(0.08 + (t.hue - 0.88) * 0.5, 0.85, 0.55); // a few autumn trees
    else c.setHSL(0.22 + t.hue * 0.08, 0.6, 0.45);
  };
  const blob = new THREE.IcosahedronGeometry(2.3, 1).translate(0, 4.3, 0);
  world.add(makeInstanced(blob, leafMat, rounds, place(0), roundColor, 0.06));
  const blob2 = new THREE.IcosahedronGeometry(1.5, 1).translate(0.9, 5.6, 0.4);
  world.add(makeInstanced(blob2, leafMat, rounds, place(0), roundColor, 0.08));

  // ---------- rocks ----------
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  world.add(makeInstanced(rockGeo, toon(0xffffff), W.ROCKS, (r, m) => {
    q.setFromAxisAngle(up, r.rot);
    m.compose(v.set(r.x, r.y0 + 1 + r.s * 0.35, r.z), q, s.set(r.s, r.s * 0.8, r.s));
  }, (r, c) => c.setHSL(0.1, 0.05, 0.52 + (r.rot % 1) * 0.12), 0.08));

  // ---------- bushes ----------
  const bushGeo = new THREE.IcosahedronGeometry(1, 1);
  world.add(makeInstanced(bushGeo, leafMat, W.BUSHES, (b, m) => {
    q.identity();
    m.compose(v.set(b.x, b.y + b.s * 0.45, b.z), q, s.set(b.s * 1.2, b.s * 0.8, b.s * 1.2));
  }, (b, c) => c.setHSL(0.27 + b.hue * 0.08, 0.6, 0.38 + b.hue * 0.1), 0.1));
  // flowers
  const flowerList = W.BUSHES.filter((b, i) => i % 2 === 0).map((b, i) => ({ x: b.x + 2.3, z: b.z + 1.1, hue: b.hue, i }));
  flowerList.forEach((f) => { f.y = W.heightAt(f.x, f.z); });
  world.add(makeInstanced(new THREE.SphereGeometry(0.14, 6, 4), toon(0xffffff), flowerList.filter((f) => W.waterDistAt(f.x, f.z) > 1), (f, m) => {
    m.compose(v.set(f.x, f.y + 0.12, f.z), q.identity(), s.set(1, 1, 1));
  }, (f, c) => c.setHSL([0.95, 0.13, 0.75, 0.0][f.i % 4], 0.85, 0.7)));

  // ---------- sheds ----------
  const shedColors = [0xe74c3c, 0x3498db, 0xf1c40f, 0x9b59b6];
  for (const sh of W.SHEDS) {
    const g = new THREE.Group();
    g.position.set(sh.x, sh.y, sh.z);
    g.rotation.y = -sh.rot;
    const wood = toon(0xb07a45), roofM = toon(shedColors[sh.color]);
    for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3.2, 0.3), wood);
      post.position.set(px * sh.w / 2, 1.4, pz * sh.l / 2);
      post.castShadow = true; outline(post, 0.03); g.add(post);
    }
    for (const sx of [-1, 1]) {
      const roof = new THREE.Mesh(new THREE.BoxGeometry(sh.w / 2 + 0.8, 0.18, sh.l + 1), roofM);
      roof.position.set(sx * sh.w / 4.2, 3.4, 0);
      roof.rotation.z = -sx * 0.45;
      roof.castShadow = true; outline(roof, 0.04); g.add(roof);
    }
    const floor = new THREE.Mesh(new THREE.BoxGeometry(sh.w + 0.4, 0.2, sh.l + 0.4), wood);
    floor.position.y = -0.05; floor.receiveShadow = true; g.add(floor);
    // back wall
    const wall = new THREE.Mesh(new THREE.BoxGeometry(sh.w, 1.2, 0.12), wood);
    wall.position.set(0, 0.6, sh.l / 2); outline(wall, 0.03); g.add(wall);
    world.add(g);
  }
  for (const c of W.CRATES) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.3, 1.3), toon(0xc98b4a));
    m.position.set(c.x, c.y0 + 0.5 + 0.65, c.z);
    m.rotation.y = c.rot;
    m.castShadow = m.receiveShadow = true;
    outline(m, 0.05);
    const band = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.2, 1.34), toon(0x7a4a22));
    m.add(band);
    world.add(m);
  }

  // ---------- zone wall ----------
  const zoneMat = new THREE.MeshBasicMaterial({ color: 0x8a5cff, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, fog: false });
  const zoneWall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 120, 96, 1, true), zoneMat);
  zoneWall.position.y = 30;
  scene.add(zoneWall);

  return {
    world, sun, clouds, water, wtex, zoneWall,
    update(dt, camPos, t) {
      wtex.offset.x = (t * 0.02) % 1; wtex.offset.y = (t * 0.035) % 1;
      clouds.position.x = ((t * 1.5) % 100);
      sun.position.set(camPos.x + 50, camPos.y + 90, camPos.z + 35);
      sun.target.position.copy(camPos);
      sky.position.copy(camPos);
    },
  };
}

// Pre-rendered minimap image.
export function renderMinimap(size = 256) {
  W.initWorld();
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    const x = (px / size) * 400 - 200, z = (py / size) * 400 - 200;
    const h = W.heightAt(x, z), wd = W.waterDistAt(x, z);
    let r = 110, gg = 190, b = 80;
    const shade = Math.min(1.25, 0.8 + h * 0.03);
    r *= shade; gg *= shade; b *= shade;
    if (h > 22) { r = 160; gg = 158; b = 148; }
    if (h > 40) { r = 240; gg = 244; b = 255; }
    if (wd < 2.5 && wd >= 0) { r = 233; gg = 215; b = 154; }
    if (h < -0.2) { r = 58; gg = 168; b = 238; }
    const i = (py * size + px) * 4;
    img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = b; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  g.fillStyle = 'rgba(30,90,40,0.55)';
  for (const t of W.TREES) {
    g.fillRect(((t.x + 200) / 400) * size - 0.6, ((t.z + 200) / 400) * size - 0.6, 1.3, 1.3);
  }
  return c;
}
