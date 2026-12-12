// Builds a map's cartoon scenery: terrain, rivers, trees, rocks, sheds, sky.
import * as THREE from './three.module.js';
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

function waterTexture(color = 0x3aa8ee, repeat = 40) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = `#${color.toString(16).padStart(6, '0')}`; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 3; g.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const x = (i * 47) % 128, y = (i * 29) % 128;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 8, y - 5, x + 16, y); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Builds one map's scene. Everything added is tracked so switching maps can
// remove it again with env.dispose().
// opts.low = Low graphics (🎛️ Settings): shorter view, no small-prop outlines, no flowers.
export function buildWorld(scene, W, opts = {}) {
  const LOW = !!opts.low;
  const P = W.pal;
  const HALF = W.MAP_HALF;
  const SIZE = HALF * 2;
  const added = [];
  const addToScene = (...objs) => { for (const o of objs) { scene.add(o); added.push(o); } };
  const world = new THREE.Group();
  addToScene(world);

  // ---------- sky & light ----------
  scene.background = new THREE.Color(P.skyBottom);
  scene.fog = new THREE.Fog(P.fog, LOW ? 45 : 60, Math.max(200, SIZE * 0.95) * (LOW ? 0.7 : 1));
  const skyGeo = new THREE.SphereGeometry(450, 24, 12);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(P.skyTop) }, bottom: { value: new THREE.Color(P.skyBottom) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float t = smoothstep(-0.05, 0.6, vP.y); gl_FragColor = vec4(mix(bottom, top, t), 1.0); }',
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.renderOrder = -1;
  addToScene(sky);

  const hemi = new THREE.HemisphereLight(0xdff4ff, P.grassB, 1.3);
  const sun = new THREE.DirectionalLight(W.id === 'autumn' ? 0xffe2b8 : 0xfff2d6, 2.2);
  sun.position.set(60, 100, 40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 1; sc.far = 250;
  sun.shadow.bias = -0.0005;
  addToScene(hemi, sun, sun.target);

  // clouds
  const clouds = new THREE.Group();
  const cloudMat = toon(0xffffff, { unique: true }); // own material: weather tints it
  for (let i = 0; i < 18; i++) {
    const c = new THREE.Group();
    const n = 3 + (i % 3);
    for (let k = 0; k < n; k++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(6 + (k % 2) * 3, 10, 8), cloudMat);
      s.position.set(k * 7 - n * 3.5, (k % 2) * 2, (k % 3) * 2);
      c.add(s);
    }
    c.position.set(((i * 97) % (SIZE + 200)) - HALF - 100, 70 + (i % 4) * 8, ((i * 61) % (SIZE + 200)) - HALF - 100);
    clouds.add(c);
  }
  addToScene(clouds);

  // ---------- terrain ----------
  const SEG = HALF; // one vertex every 2 units
  const tg = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG).rotateX(-Math.PI / 2);
  const pos = tg.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cA = new THREE.Color(P.grassA), cB = new THREE.Color(P.grassB), sand = new THREE.Color(P.sand);
  const rock = new THREE.Color(P.rock), snow = new THREE.Color(P.peak), mud = new THREE.Color(P.mud);
  const poiC = new THREE.Color(P.poi);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = W.heightAt(x, z);
    pos.setY(i, h);
    const wd = W.waterDistAt(x, z);
    const n = (Math.sin(x * 0.21) * Math.cos(z * 0.17) + 1) * 0.5;
    if (P.tiles) tmp.setRGB(1, 1, 1); // kitchen floor: the tile texture below gives the colour
    else if (W.theme === 'roof') { // each roof its own shade, with a light rim along its edge
      tmp.copy(cA).lerp(cB, n).offsetHSL(0, 0.05, (W.blockShade(x, z) - 0.5) * 0.22);
      if (W.blockEdge(x, z) < 1.5) tmp.setHex(0xe4e7ea);
    }
    else tmp.copy(cA).lerp(cB, n);
    if (h > 22) tmp.lerp(rock, Math.min(1, (h - 22) / 8));
    if (h > 34) tmp.lerp(snow, Math.min(1, (h - 34) / 6));
    if (wd < 3.5) tmp.lerp(sand, 1 - Math.max(0, wd) / 3.5);
    if (wd < 0) tmp.copy(mud);
    for (const p of W.POIS) {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < p.r * 0.8) tmp.lerp(poiC, 0.35);
    }
    colors.set([tmp.r, tmp.g, tmp.b], i * 3);
  }
  tg.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  tg.computeVertexNormals();
  const terrainMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });
  if (P.tiles) { // crisp checkered kitchen tiles, 8 m each
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
    g.fillStyle = hex(P.grassA); g.fillRect(0, 0, 64, 64);
    g.fillStyle = hex(P.grassB); g.fillRect(0, 0, 32, 32); g.fillRect(32, 32, 32, 32);
    g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 2; g.strokeRect(0, 0, 64, 64); g.strokeRect(0, 0, 32, 32); g.strokeRect(32, 32, 32, 32);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(SIZE / 16, SIZE / 16); t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = LOW ? 1 : 4;
    terrainMat.map = t;
  }
  const terrain = new THREE.Mesh(tg, terrainMat);
  terrain.receiveShadow = true;
  world.add(terrain);

  // ---------- water ----------
  const wtex = waterTexture(P.water, SIZE / 10);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2),
    new THREE.MeshToonMaterial({ map: wtex, transparent: true, opacity: 0.82, gradientMap: toonGradient() }));
  water.position.y = W.WATER_LEVEL - 0.12;
  world.add(water);

  // ---------- trees ----------
  const pines = W.TREES.filter((t) => t.type === 'pine');
  const rounds = W.TREES.filter((t) => t.type === 'round');
  const tables = W.TREES.filter((t) => t.type === 'table');
  const palms = W.TREES.filter((t) => t.type === 'palm');
  const deads = W.TREES.filter((t) => t.type === 'dead');
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3();
  const place = (dy, sx = 1, sy = 1) => (t, m) => {
    q.setFromAxisAngle(up, t.rot);
    v.set(t.x, t.y0 + 0.75 + dy * t.scale, t.z);
    s.set(t.scale * sx, t.scale * sy, t.scale * sx);
    m.compose(v, q, s);
  };
  const leafMat = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: toonGradient() });
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 2.6, 7).translate(0, 1.3, 0);
  const trunkMat = toon(P.trunk);
  world.add(makeInstanced(trunkGeo, trunkMat, [...pines, ...rounds], place(0), null, 0.12));
  // Giant Kitchen: big round tables on one leg (climb the leg to hide under the top)
  if (tables.length) {
    const wood = toon(P.trunk);
    world.add(makeInstanced(new THREE.CylinderGeometry(0.42, 0.55, 4.6, 10).translate(0, 2.0, 0), wood, tables, place(0), null, LOW ? 0 : 0.08));
    world.add(makeInstanced(new THREE.CylinderGeometry(1.4, 1.6, 0.3, 12).translate(0, -0.2, 0), wood, tables, place(0), null, 0));
    const topColor = (t, c) => c.set([0xffffff, 0xd9573f, 0x4a90d9, 0xf2c14e, 0xc98b4a][Math.floor(t.hue * 5)]);
    world.add(makeInstanced(new THREE.CylinderGeometry(3.4, 3.4, 0.35, 20).translate(0, 4.5, 0), toon(0xffffff), tables, place(0), topColor, 0.04));
  }
  // Beach: curvy palm trees with drooping leaves and coconuts
  if (palms.length) {
    const tg = new THREE.CylinderGeometry(0.2, 0.34, 6.4, 8, 8).translate(0, 3.2, 0);
    const tp = tg.attributes.position;
    for (let i = 0; i < tp.count; i++) { const y = tp.getY(i); tp.setX(i, tp.getX(i) + (y * y) * 0.03); }
    tg.computeVertexNormals();
    world.add(makeInstanced(tg, toon(P.trunk), palms, place(0), null, LOW ? 0 : 0.1));
    const palmColor = (t, c) => c.setHSL(0.27 + t.hue * 0.06, 0.62, 0.36 + t.hue * 0.08);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const fg = new THREE.SphereGeometry(1, 8, 4).scale(1.9, 0.12, 0.45).translate(1.7, 0, 0).rotateZ(-0.35).rotateY(a).translate(1.23, 6.3, 0);
      world.add(makeInstanced(fg, leafMat, palms, place(0), palmColor, 0));
    }
    world.add(makeInstanced(new THREE.IcosahedronGeometry(0.42, 0).translate(1.23, 5.9, 0.2), toon(0x6b4a2a), palms, place(0), null, 0));
  }
  // Haunted House: bare, twisted dead trees
  if (deads.length) {
    const dm = toon(P.trunk);
    world.add(makeInstanced(new THREE.CylinderGeometry(0.16, 0.42, 6.5, 6).translate(0, 3.2, 0), dm, deads, place(0), null, LOW ? 0 : 0.1));
    for (const [rz, ry, y] of [[0.9, 0, 3.6], [-0.8, 1.9, 4.6], [0.75, 3.8, 5.6], [-0.6, 5.1, 2.8]]) {
      const bg = new THREE.CylinderGeometry(0.06, 0.16, 2.6, 5).translate(0, 1.3, 0).rotateZ(rz).rotateY(ry).translate(0, y, 0);
      world.add(makeInstanced(bg, dm, deads, place(0), null, 0));
    }
  }
  const pineColor = (t, c) => c.setHSL(P.pineH + t.hue * 0.06, P.snowCaps ? 0.4 : 0.55, P.pineL + t.hue * 0.1);
  const cone = (r, h, y) => new THREE.ConeGeometry(r, h, 8).translate(0, y, 0);
  world.add(makeInstanced(cone(2.3, 3.2, 3.4), leafMat, pines, place(0), pineColor, 0.08));
  world.add(makeInstanced(cone(1.8, 2.8, 4.9), leafMat, pines, place(0), pineColor, 0.08));
  world.add(makeInstanced(cone(1.2, 2.3, 6.3), leafMat, pines, place(0), pineColor, 0.08));
  const roundColor = (t, c) => {
    if (t.hue > 1 - P.autumn) c.setHSL(0.02 + ((t.hue * 7) % 1) * 0.1, 0.85, 0.5 + (t.hue % 0.1)); // orange / red / gold
    else c.setHSL(P.roundH + t.hue * 0.08, 0.6, P.roundL);
  };
  const blob = new THREE.IcosahedronGeometry(2.3, 1).translate(0, 4.3, 0);
  world.add(makeInstanced(blob, leafMat, rounds, place(0), roundColor, 0.06));
  const blob2 = new THREE.IcosahedronGeometry(1.5, 1).translate(0.9, 5.6, 0.4);
  world.add(makeInstanced(blob2, leafMat, rounds, place(0), roundColor, 0.08));
  if (P.snowCaps) {
    // white tips on the pines and snow on round trees
    const snowMat = toon(0xffffff);
    world.add(makeInstanced(cone(0.75, 1.2, 7.1), snowMat, pines, place(0), null, 0.06));
    world.add(makeInstanced(cone(1.55, 0.7, 4.35), snowMat, pines, place(0), null, 0));
    world.add(makeInstanced(new THREE.IcosahedronGeometry(1.7, 1).scale(1, 0.45, 1).translate(0, 5.8, 0), snowMat, rounds, place(0), null, 0));
  }

  // ---------- rocks ----------
  const rockKind = W.def.rockKind || 'rock';
  const rockAt = (dy = 0, sx = 1, sy = 1) => (r, m) => {
    q.setFromAxisAngle(up, r.rot);
    m.compose(v.set(r.x, r.y0 + 1 + dy * r.s, r.z), q, s.set(r.s * sx, r.s * sy, r.s * sx));
  };
  const rockCol = (r, c) => c.set(P.rock).offsetHSL(0, 0, (r.rot % 1) * 0.12 - 0.04);
  const OL = LOW ? 0 : 0.08;
  if (rockKind === 'kitchen') { // giant mugs and cereal boxes
    const mugs = W.ROCKS.filter((r, i) => i % 2 === 0), boxes = W.ROCKS.filter((r, i) => i % 2 === 1);
    const mugCol = (r, c) => c.set([0xffffff, 0xd9573f, 0x4a90d9, 0x6abf69, 0xf2c14e][Math.floor((r.rot * 7) % 5)]);
    world.add(makeInstanced(new THREE.CylinderGeometry(0.85, 0.8, 1.5, 14).translate(0, 0.75, 0), toon(0xffffff), mugs, rockAt(-0.6), mugCol, OL));
    world.add(makeInstanced(new THREE.TorusGeometry(0.42, 0.12, 6, 12).translate(0.95, 0.8, 0), toon(0xffffff), mugs, rockAt(-0.6), mugCol, 0));
    world.add(makeInstanced(new THREE.CylinderGeometry(0.72, 0.72, 0.05, 14).translate(0, 1.4, 0), toon(0x6b3f22), mugs, rockAt(-0.6), null, 0)); // cocoa
    const boxCol = (r, c) => c.set([0xf2c14e, 0xd9573f, 0x4a90d9, 0x8e5cc2][Math.floor((r.rot * 5) % 4)]);
    world.add(makeInstanced(new THREE.BoxGeometry(1.5, 2.1, 0.6).translate(0, 1.05, 0), toon(0xffffff), boxes, rockAt(-0.6), boxCol, OL));
    world.add(makeInstanced(new THREE.BoxGeometry(1.0, 0.9, 0.62).translate(0, 1.2, 0.01), toon(0xffffff), boxes, rockAt(-0.6), null, 0)); // label
  } else if (rockKind === 'castle') { // sandcastles
    world.add(makeInstanced(new THREE.CylinderGeometry(0.95, 1.05, 1.0, 10).translate(0, 0.5, 0), toon(0xffffff), W.ROCKS, rockAt(-0.6), rockCol, OL));
    for (const [x, z] of [[0.55, 0.55], [-0.55, 0.55], [0.55, -0.55], [-0.55, -0.55]]) {
      world.add(makeInstanced(new THREE.CylinderGeometry(0.28, 0.3, 0.7, 8).translate(x, 1.3, z), toon(0xffffff), W.ROCKS, rockAt(-0.6), rockCol, 0));
    }
    world.add(makeInstanced(new THREE.ConeGeometry(0.45, 0.9, 8).translate(0, 1.6, 0), toon(0xffffff), W.ROCKS, rockAt(-0.6), rockCol, 0));
    world.add(makeInstanced(new THREE.PlaneGeometry(0.4, 0.25).translate(0.2, 2.25, 0), toon(0xff5a5a), W.ROCKS, rockAt(-0.6), null, 0)); // flag
  } else if (rockKind === 'chimney') { // brick chimneys and AC units
    const ch = W.ROCKS.filter((r, i) => i % 3 !== 0), ac = W.ROCKS.filter((r, i) => i % 3 === 0);
    world.add(makeInstanced(new THREE.BoxGeometry(1.2, 2.2, 1.2).translate(0, 1.1, 0), toon(0xffffff), ch, rockAt(-0.6, 0.9, 0.9), rockCol, OL));
    world.add(makeInstanced(new THREE.BoxGeometry(1.4, 0.3, 1.4).translate(0, 2.2, 0), toon(0x3a3a3a), ch, rockAt(-0.6, 0.9, 0.9), null, 0));
    world.add(makeInstanced(new THREE.BoxGeometry(1.8, 1.2, 1.3).translate(0, 0.6, 0), toon(0xd5dbe2), ac, rockAt(-0.6), null, OL));
    world.add(makeInstanced(new THREE.CylinderGeometry(0.45, 0.45, 0.05, 12).rotateX(Math.PI / 2).translate(0, 0.65, 0.66), toon(0x4a4f5a), ac, rockAt(-0.6), null, 0));
  } else if (rockKind === 'grave') { // gravestones
    const gcol = (r, c) => c.set(P.rock).offsetHSL(0, 0, (r.rot % 1) * 0.15 - 0.08);
    world.add(makeInstanced(new THREE.BoxGeometry(1.1, 1.3, 0.35).translate(0, 0.65, 0), toon(0xffffff), W.ROCKS, rockAt(-0.6, 0.85, 0.9), gcol, OL));
    world.add(makeInstanced(new THREE.CylinderGeometry(0.55, 0.55, 0.35, 12, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).translate(0, 1.3, 0),
      toon(0xffffff), W.ROCKS, rockAt(-0.6, 0.85, 0.9), gcol, 0));
    world.add(makeInstanced(new THREE.BoxGeometry(0.9, 0.08, 0.05).translate(0, 1.0, 0.19), toon(0x4a4f5a), W.ROCKS, rockAt(-0.6, 0.85, 0.9), null, 0)); // RIP line
  } else {
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    world.add(makeInstanced(rockGeo, toon(0xffffff), W.ROCKS, (r, m) => {
      q.setFromAxisAngle(up, r.rot);
      m.compose(v.set(r.x, r.y0 + 1 + r.s * 0.35, r.z), q, s.set(r.s, r.s * 0.8, r.s));
    }, rockCol, OL));
  }

  // ---------- bushes ----------
  const bushKind = W.def.bushKind || 'bush';
  const bushAt = (dy, sx, sy) => (b, m) => { q.identity(); m.compose(v.set(b.x, b.y + b.s * dy, b.z), q, s.set(b.s * sx, b.s * sy, b.s * sx)); };
  const bushGreen = (b, c) => c.setHSL(P.bushH + b.hue * 0.08, 0.6, 0.36 + b.hue * 0.1);
  if (bushKind === 'plant' || bushKind === 'planter') { // potted plants (kitchen) and roof planters
    const potGeo = bushKind === 'plant' ? new THREE.CylinderGeometry(0.7, 0.5, 0.9, 10).translate(0, 0.45, 0) : new THREE.BoxGeometry(1.8, 0.7, 1.1).translate(0, 0.35, 0);
    world.add(makeInstanced(potGeo, toon(bushKind === 'plant' ? 0xc8643b : 0x8a6d55), W.BUSHES, bushAt(0, 1, 1), null, LOW ? 0 : 0.08));
    world.add(makeInstanced(new THREE.IcosahedronGeometry(1, 1), leafMat, W.BUSHES, bushAt(1.25, 1.05, 0.9), bushGreen, LOW ? 0 : 0.1));
  } else if (bushKind === 'grass') { // tall beach dune grass
    for (const [x, z, h] of [[0, 0, 1.8], [0.45, 0.2, 1.4], [-0.4, 0.3, 1.5], [0.1, -0.45, 1.6], [-0.3, -0.3, 1.2]]) {
      world.add(makeInstanced(new THREE.ConeGeometry(0.35, h, 5).translate(x, h / 2, z), leafMat, W.BUSHES, bushAt(0, 1.1, 1), (b, c) => c.setHSL(0.17 + b.hue * 0.06, 0.55, 0.45), 0));
    }
  } else if (bushKind === 'pumpkin') { // glowing jack-o'-lanterns
    const pm = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: toonGradient(), emissive: 0xff6a00, emissiveIntensity: 0.35 });
    world.add(makeInstanced(new THREE.SphereGeometry(1, 12, 8).scale(1, 0.75, 1), pm, W.BUSHES, bushAt(0.5, 1, 1),
      (b, c) => c.setHSL(0.07 + b.hue * 0.03, 0.95, 0.5), LOW ? 0 : 0.08));
    world.add(makeInstanced(new THREE.CylinderGeometry(0.08, 0.12, 0.45, 5).translate(0, 0.85, 0), toon(0x3d6b2a), W.BUSHES, bushAt(0.5, 1, 1), null, 0));
    const face = new THREE.MeshBasicMaterial({ color: 0xffe066 });
    for (const x of [-0.32, 0.32]) world.add(makeInstanced(new THREE.ConeGeometry(0.15, 0.22, 3).rotateX(Math.PI / 2).translate(x, 0.15, 0.94), face, W.BUSHES, bushAt(0.5, 1, 1), null, 0));
    world.add(makeInstanced(new THREE.BoxGeometry(0.55, 0.1, 0.1).translate(0, -0.22, 0.95), face, W.BUSHES, bushAt(0.5, 1, 1), null, 0));
  } else {
  const bushGeo = new THREE.IcosahedronGeometry(1, 1);
  world.add(makeInstanced(bushGeo, leafMat, W.BUSHES, (b, m) => {
    q.identity();
    m.compose(v.set(b.x, b.y + b.s * 0.45, b.z), q, s.set(b.s * 1.2, b.s * 0.8, b.s * 1.2));
  }, (b, c) => (P.autumn > 0.3 && b.hue > 0.55 ? c.setHSL(0.06 + b.hue * 0.05, 0.75, 0.45) : c.setHSL(P.bushH + b.hue * 0.08, P.snowCaps ? 0.25 : 0.6, (P.snowCaps ? 0.55 : 0.38) + b.hue * 0.1)), LOW ? 0 : 0.1));
  }
  // flowers
  const flowerList = (P.snowCaps || LOW || W.theme !== 'wild' ? [] : W.BUSHES.filter((b, i) => i % (P.flowers ? 1 : 2) === 0)).map((b, i) => ({ x: b.x + 2.3, z: b.z + 1.1, hue: b.hue, i }));
  flowerList.forEach((f) => { f.y = W.heightAt(f.x, f.z); });
  world.add(makeInstanced(new THREE.SphereGeometry(0.14, 6, 4), toon(0xffffff), flowerList.filter((f) => W.waterDistAt(f.x, f.z) > 1), (f, m) => {
    m.compose(v.set(f.x, f.y + 0.12, f.z), q.identity(), s.set(1, 1, 1));
  }, (f, c) => c.setHSL([0.95, 0.13, 0.75, 0.0][f.i % 4], 0.85, 0.7)));

  // ---------- sheds ----------
  const shedColors = P.shedColors || [0xe74c3c, 0x3498db, 0xf1c40f, 0x9b59b6];
  for (const sh of W.SHEDS) {
    const g = new THREE.Group();
    g.position.set(sh.x, sh.y, sh.z);
    g.rotation.y = -sh.rot;
    if (sh.big) g.scale.set(1, 2, 1); // the haunted mansion is twice as tall
    const wood = toon(W.theme === 'haunted' ? 0x5a4a3a : 0xb07a45), roofM = toon(shedColors[sh.color]);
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
  addToScene(zoneWall);

  // ---------- weather (rain, fog, night) ----------
  const base = {
    top: skyMat.uniforms.top.value.clone(), bottom: skyMat.uniforms.bottom.value.clone(), bg: scene.background.clone(),
    fogColor: scene.fog.color.clone(), near: scene.fog.near, far: scene.fog.far,
    hemi: hemi.intensity, hemiColor: hemi.color.clone(), sun: sun.intensity, sunColor: sun.color.clone(), cloud: cloudMat.color.clone(),
  };
  const fx = new THREE.Group(); addToScene(fx);
  let rain = null, flies = null, weather = 'clear';
  function makeRain() {
    const n = LOW ? 500 : 1400, arr = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) {
      const x = (Math.random() - 0.5) * 60, y = Math.random() * 30, z = (Math.random() - 0.5) * 60;
      arr.set([x, y, z, x + 0.05, y - 0.9, z + 0.05], i * 6);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xcfe6ff, transparent: true, opacity: 0.55, fog: false }));
  }
  function makeFlies() {
    const n = LOW ? 60 : 160, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) arr.set([(Math.random() - 0.5) * 120, 0.5 + Math.random() * 4, (Math.random() - 0.5) * 120], i * 3);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    return new THREE.Points(g, new THREE.PointsMaterial({ color: 0xfff27a, size: 0.35, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  }
  function setWeather(kind) {
    weather = kind || 'clear';
    const sk = skyMat.uniforms;
    sk.top.value.copy(base.top); sk.bottom.value.copy(base.bottom); scene.background.copy(base.bg);
    scene.fog.color.copy(base.fogColor); scene.fog.near = base.near; scene.fog.far = base.far;
    hemi.intensity = base.hemi; hemi.color.copy(base.hemiColor); sun.intensity = base.sun; sun.color.copy(base.sunColor);
    cloudMat.color.copy(base.cloud); clouds.visible = true;
    water.material.emissive.setHex(0x000000); water.material.emissiveIntensity = 1;
    if (rain) rain.visible = false; if (flies) flies.visible = false;
    const tint = (hex) => { const c = new THREE.Color(hex); sk.top.value.copy(c); return c; };
    if (weather === 'rain') {
      tint(0x6f7f95); sk.bottom.value.setHex(0xb7c2cf); scene.background.setHex(0xb7c2cf);
      scene.fog.color.setHex(0xa9b5c3); scene.fog.near = 35; scene.fog.far = base.far * 0.75;
      hemi.intensity = base.hemi * 0.75; sun.intensity = base.sun * 0.45; cloudMat.color.setHex(0x9aa4b2);
      if (!rain) { rain = makeRain(); fx.add(rain); }
      rain.visible = true;
    } else if (weather === 'fog') {
      sk.top.value.setHex(0xe9eef4); sk.bottom.value.setHex(0xdfe6ee); scene.background.setHex(0xdfe6ee);
      scene.fog.color.setHex(0xdfe6ee); scene.fog.near = 8; scene.fog.far = 55;
      sun.intensity = base.sun * 0.6; clouds.visible = false;
    } else if (weather === 'night') {
      sk.top.value.setHex(0x070b26); sk.bottom.value.setHex(0x1f2a57); scene.background.setHex(0x1f2a57);
      scene.fog.color.setHex(0x161f45); scene.fog.near = 25; scene.fog.far = base.far * 0.6;
      hemi.intensity = 0.55; hemi.color.setHex(0x8fa6ff); sun.intensity = 0.75; sun.color.setHex(0xb9ccff);
      cloudMat.color.setHex(0x39406a);
      water.material.emissive.setHex(P.glow ?? 0x1b8cff); water.material.emissiveIntensity = 0.75; // glowing water
      if (!flies) { flies = makeFlies(); fx.add(flies); }
      flies.visible = true;
    }
  }

  return {
    world, sun, clouds, water, wtex, zoneWall, mapId: W.id, setWeather, get weather() { return weather; },
    dispose() {
      for (const o of added) {
        scene.remove(o);
        o.traverse((n) => {
          if (n.geometry) n.geometry.dispose();
          const mats = Array.isArray(n.material) ? n.material : n.material ? [n.material] : [];
          for (const m of mats) { if (m.map) m.map.dispose(); } // materials are shared (cached), keep them
        });
      }
      if (sun.shadow.map) sun.shadow.map.dispose();
    },
    update(dt, camPos, t) {
      wtex.offset.x = (t * 0.02) % 1; wtex.offset.y = (t * 0.035) % 1;
      clouds.position.x = ((t * 1.5) % 100) - 50;
      sun.position.set(camPos.x + 50, camPos.y + 90, camPos.z + 35);
      sun.target.position.copy(camPos);
      sky.position.copy(camPos);
      if (rain && rain.visible) { // rain streaks fall around the camera
        rain.position.set(camPos.x, camPos.y - 8, camPos.z);
        const a = rain.geometry.attributes.position, arr = a.array;
        for (let i = 0; i < arr.length; i += 6) {
          arr[i + 1] -= dt * 26; arr[i + 4] -= dt * 26;
          if (arr[i + 4] < 0) { arr[i + 1] += 30; arr[i + 4] += 30; }
        }
        a.needsUpdate = true;
      }
      if (flies && flies.visible) { // fireflies drift and blink
        flies.position.set(Math.floor(camPos.x / 60) * 60, 0, Math.floor(camPos.z / 60) * 60);
        flies.position.y = W.heightAt(camPos.x, camPos.z) * 0.6 + Math.sin(t * 0.7) * 0.3;
        flies.material.opacity = 0.6 + Math.sin(t * 3) * 0.3;
        flies.rotation.y = t * 0.03;
      }
    },
  };
}

// Pre-rendered minimap image for one map.
export function renderMinimap(W, size = 320) {
  const HALF = W.MAP_HALF, SIZE = HALF * 2;
  const [gr, gg0, gb] = W.pal.minimapGrass;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const wc = W.pal.water;
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    const x = (px / size) * SIZE - HALF, z = (py / size) * SIZE - HALF;
    const h = W.heightAt(x, z), wd = W.waterDistAt(x, z);
    const shade = Math.min(1.2, 0.8 + h * 0.03);
    let r = gr * shade, gg = gg0 * shade, b = gb * shade;
    if (h > 22) { r = 160; gg = 158; b = 148; }
    if (h > 34) { r = 240; gg = 244; b = 255; }
    if (W.pal.tiles && (Math.floor(x / 8) + Math.floor(z / 8)) & 1) { r *= 0.86; gg *= 0.82; b *= 0.76; }
    if (W.theme === 'roof') { const k = W.blockEdge(x, z) < 1.5 ? 1.35 : 0.85 + W.blockShade(x, z) * 0.3; r *= k; gg *= k; b *= k; }
    if (wd < 2.5 && wd >= 0 && W.theme === 'wild') { r = 233; gg = 215; b = 154; }
    if (h < -0.2) { r = (wc >> 16) & 255; gg = (wc >> 8) & 255; b = wc & 255; }
    const i = (py * size + px) * 4;
    img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = b; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  g.fillStyle = W.pal.minimapTree || (W.pal.snowCaps ? 'rgba(40,80,60,0.6)' : W.pal.autumn > 0.3 ? 'rgba(150,70,20,0.55)' : 'rgba(30,90,40,0.55)');
  const k = size / SIZE;
  for (const t of W.TREES) g.fillRect((t.x + HALF) * k - 0.8, (t.z + HALF) * k - 0.8, 1.6, 1.6);
  g.fillStyle = 'rgba(120,70,30,0.9)';
  for (const sh of W.SHEDS) g.fillRect((sh.x + HALF) * k - 2, (sh.z + HALF) * k - 2, 4, 4);
  return c;
}
