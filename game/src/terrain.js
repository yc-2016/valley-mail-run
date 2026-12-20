import {
  THREE, srgb, clamp, lerp, smoothstep, makeRng,
  makeGlowTexture, makeRunwayTexture
} from './utils.js';

export const STRIP_CENTER_Z = -2150;
export const STRIP_Y = 18;
export const STRIP_HALF_LENGTH = 220;
export const STRIP_HALF_WIDTH = 15;
export const STRIP_THRESHOLD_Z = STRIP_CENTER_Z + STRIP_HALF_LENGTH;

const WORLD_CENTER_Z = -900;
const WORLD_WIDTH = 3600;
const WORLD_DEPTH = 4200;
const TERRAIN_SEGMENTS = 256;

let terrainSeed = 7;

export function setTerrainSeed(seed) {
  terrainSeed = (Number(seed) >>> 0) || 7;
}

function hash2(ix, iy, seed) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967295;
}

export function valueNoise(x, y, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
}

export function fbm(x, y, seed, octaves = 4) {
  let value = 0;
  let amplitude = 0.5;
  let total = 0;
  let px = x;
  let py = y;
  for (let i = 0; i < octaves; i++) {
    value += valueNoise(px, py, seed + i * 19) * amplitude;
    total += amplitude;
    px = px * 2.03 + 13.7;
    py = py * 2.01 - 7.3;
    amplitude *= 0.5;
  }
  return value / total;
}

export function riverX(z) {
  let x = Math.sin(z * 0.0031 + 0.45) * 128 + Math.sin(z * 0.0072 + 1.15) * 48 + Math.sin(z * 0.0145 - 0.6) * 15;
  const pull = clamp((-1050 - z) / 900, 0, 1);
  x *= 1 - smoothstep(0, 1, pull) * 0.97;
  return x;
}

export function terrainHeight(x, z) {
  const seed = terrainSeed;
  const rx = riverX(z);
  const side = x - rx;
  const distance = Math.abs(side);

  const floorEdge = 24 + valueNoise(z * 0.011, 1.3, seed + 4) * 10;
  const wallWidth = 92 + valueNoise(z * 0.007, 4.7, seed + 5) * 32;
  const wallT = smoothstep(floorEdge, floorEdge + wallWidth, distance);

  const broad = fbm(x * 0.0023 + 17.2, z * 0.0023 - 9.4, seed, 4);
  const detail = fbm(x * 0.0084 - 2.1, z * 0.0084 + 5.2, seed + 9, 2);
  let land = 38 + broad * 46 + (detail - 0.5) * 15;
  if (side < 0) land += smoothstep(0, 92, distance) * 28;
  else land *= 0.72;

  const ridge = Math.pow(1 - Math.abs(fbm(x * 0.004 + 4.1, z * 0.004 - 3.3, seed + 12, 3) * 2 - 1), 2);
  land += ridge * 14 * wallT;

  const floor = -8.5 + (fbm(x * 0.018, z * 0.018, seed + 21, 2) - 0.5) * 5;
  let height = floor + (land - floor) * Math.pow(wallT, 0.84);
  height += Math.sin(height * 0.31 + broad * 5.2) * 1.6 * wallT * (1 - wallT);

  const coastStart = 535 + Math.sin(z * 0.0021 + 0.8) * 72;
  const coastT = smoothstep(coastStart, coastStart + 330, x);
  height = lerp(height, -23, coastT);

  const approach = 1 - smoothstep(-1990, -1675, z);
  height = lerp(height, STRIP_Y, approach);

  const stripBox = Math.max(Math.abs(x) / 84, Math.abs(z - STRIP_CENTER_Z) / 286);
  const stripT = 1 - smoothstep(0.72, 1.08, stripBox);
  height = lerp(height, STRIP_Y, stripT);

  return height;
}

function terrainSlope(x, z) {
  const e = 2.5;
  const dx = (terrainHeight(x + e, z) - terrainHeight(x - e, z)) / (2 * e);
  const dz = (terrainHeight(x, z + e) - terrainHeight(x, z - e)) / (2 * e);
  return 1 / Math.sqrt(1 + dx * dx + dz * dz);
}

function mix3(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

function terrainColor(height, slope, wx, wz, noise, ao = 1) {
  const low = [0.63, 0.18, 0.105];
  const mid = [0.90, 0.33, 0.125];
  const high = [0.97, 0.49, 0.20];
  const plateau = [0.93, 0.61, 0.32];
  const sand = [0.86, 0.59, 0.33];
  const green = [0.25, 0.46, 0.18];
  const deepGreen = [0.16, 0.33, 0.12];
  const cliff = [0.45, 0.115, 0.07];
  const strataDark = [0.42, 0.095, 0.06];
  const strataLight = [1.0, 0.59, 0.25];

  let base;
  if (height < 8.0) {
    const wet = smoothstep(-6, 6, height);
    const muddy = [0.34, 0.245, 0.17];
    const greenPatch = smoothstep(0.42, 0.64, noise + Math.sin(wz * 0.026 + wx * 0.014) * 0.045);
    const shore = mix3(mix3(sand, muddy, 0.4), green, 0.22 + greenPatch * 0.68);
    base = mix3(muddy, shore, wet);
    base = mix3(base, deepGreen, greenPatch * smoothstep(-1, 5, height) * 0.28);
  } else if (height < 19) {
    const t = smoothstep(8, 19, height);
    const pasture = smoothstep(0.46, 0.64, noise + Math.sin(wz * 0.017 + wx * 0.009) * 0.04);
    const lowland = mix3(mix3(sand, mid, 0.22), mix3(green, deepGreen, 0.24 + noise * 0.3), pasture * 0.86);
    base = mix3(lowland, mix3(mid, sand, 0.54), t * 0.76);
    if (slope < 0.76) base = mix3(base, cliff, smoothstep(0.76, 0.46, slope) * 0.56);
  } else {
    const strataPhase = height * 0.35 + Math.sin(wz * 0.006 + wx * 0.002) * 1.15 + (noise - 0.5) * 2.2;
    const strata = 0.5 + 0.5 * Math.sin(strataPhase);
    const fine = smoothstep(0.70, 0.94, 0.5 + 0.5 * Math.sin(strataPhase * 2.0 + 1.4));
    let rock = mix3(low, mid, strata);
    rock = mix3(rock, high, smoothstep(20, 86, height + (noise - 0.5) * 18) * 0.72);
    rock = mix3(rock, plateau, smoothstep(62, 96, height + (noise - 0.5) * 15) * 0.55);
    if (slope < 0.80) rock = mix3(rock, cliff, smoothstep(0.80, 0.46, slope) * 0.54);
    const steep = smoothstep(0.82, 0.48, slope);
    const lightBand = smoothstep(0.56, 0.86, strata) * steep;
    const darkBand = smoothstep(0.56, 0.86, 1.0 - strata) * steep;
    rock = mix3(rock, strataLight, lightBand * 0.50);
    rock = mix3(rock, strataDark, darkBand * 0.42);
    rock = mix3(rock, strataDark, fine * steep * 0.22);
    base = rock;
  }
  const shade = clamp(0.86 + noise * 0.27 + (slope - 0.8) * 0.08, 0.58, 1.16) * ao;
  const color = new THREE.Color(clamp(base[0] * shade, 0, 1), clamp(base[1] * shade, 0, 1), clamp(base[2] * shade, 0, 1));
  color.convertSRGBToLinear();
  return color;
}

export class World {
  constructor(scene, seed, renderer) {
    this.scene = scene;
    this.seed = seed;
    this.renderer = renderer;
    setTerrainSeed(seed);
    this.waterUniforms = null;
    this.thresholdGlowMat = null;
    this.createTerrain(scene);
    this.createWater(scene);
    this.createTrees(scene);
    this.createCacti(scene);
    this.createRocks(scene);
    this.createAirstrip(scene);
  }

  createTerrain(scene) {
    const geometry = new THREE.PlaneGeometry(WORLD_WIDTH, WORLD_DEPTH, TERRAIN_SEGMENTS, TERRAIN_SEGMENTS);
    geometry.rotateX(-Math.PI / 2);
    const positions = geometry.attributes.position;
    const count = positions.count;
    for (let i = 0; i < count; i++) {
      const wx = positions.getX(i);
      const wz = positions.getZ(i) + WORLD_CENTER_Z;
      const height = terrainHeight(wx, wz);
      positions.setXYZ(i, wx, height, wz);
    }
    geometry.computeVertexNormals();
    const normals = geometry.attributes.normal;
    const colors = new Float32Array(count * 3);
    const cols = TERRAIN_SEGMENTS + 1;
    for (let i = 0; i < count; i++) {
      const wx = positions.getX(i);
      const wy = positions.getY(i);
      const wz = positions.getZ(i);
      const row = Math.floor(i / cols);
      const col = i - row * cols;
      let neighborTotal = 0;
      let neighborCount = 0;
      if (col > 0) { neighborTotal += positions.getY(i - 1); neighborCount++; }
      if (col < cols - 1) { neighborTotal += positions.getY(i + 1); neighborCount++; }
      if (row > 0) { neighborTotal += positions.getY(i - cols); neighborCount++; }
      if (row < cols - 1) { neighborTotal += positions.getY(i + cols); neighborCount++; }
      const neighborAvg = neighborCount ? neighborTotal / neighborCount : wy;
      const concavity = clamp((neighborAvg - wy) * 0.06, 0, 1);
      const heightAO = 0.56 + 0.44 * smoothstep(-10, 20, wy);
      const ao = clamp(heightAO * (1 - concavity * 0.44), 0.4, 1);
      const noise = fbm(wx * 0.013 + 4.7, wz * 0.013 - 2.8, this.seed + 41, 2);
      const color = terrainColor(wy, normals.getY(i), wx, wz, noise, ao);
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.93,
      metalness: 0.0
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
    this.terrain = mesh;
  }

  createWater(scene) {
    const geometry = new THREE.PlaneGeometry(9000, 9000, 1, 1);
    geometry.rotateX(-Math.PI / 2);
    this.waterUniforms = THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uDeep: { value: srgb('#0d3442') },
        uShallow: { value: srgb('#285851') },
        uReflect: { value: srgb('#f09a6c') },
        uSunDir: { value: new THREE.Vector3(0.55, 0.145, -0.82).normalize() }
      }
    ]);
    const material = new THREE.ShaderMaterial({
      uniforms: this.waterUniforms,
      fog: true,
      vertexShader: `
        uniform float uTime;
        varying vec3 vWorld;
        #include <fog_pars_vertex>
        void main() {
          vec4 worldPosition = modelMatrix * vec4(position, 1.0);
          vWorld = worldPosition.xyz;
          vec4 mvPosition = viewMatrix * worldPosition;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }
      `,
      fragmentShader: `
        precision highp float;
        uniform float uTime;
        uniform vec3 uDeep;
        uniform vec3 uShallow;
        uniform vec3 uReflect;
        uniform vec3 uSunDir;
        varying vec3 vWorld;
        #include <fog_pars_fragment>
        void main() {
          vec2 p = vWorld.xz;
          float t = uTime;
          float riverX = sin(p.y * 0.0031 + 0.45) * 128.0 + sin(p.y * 0.0072 + 1.15) * 48.0 + sin(p.y * 0.0145 - 0.6) * 15.0;
          float center = 1.0 - smoothstep(0.0, 78.0, abs(p.x - riverX));
          float drift = 0.5 + 0.5 * sin(p.y * 0.0075 + p.x * 0.0045 + t * 0.22);
          vec3 viewDir = normalize(cameraPosition - vWorld);
          float fresnel = pow(1.0 - max(viewDir.y, 0.0), 2.8);
          vec3 water = mix(uShallow, uDeep, center * (0.58 + drift * 0.2));
          vec3 col = mix(water, uReflect, 0.08 + fresnel * 0.64 + drift * 0.055);
          vec3 sunDir = normalize(uSunDir);
          vec3 reflected = reflect(-sunDir, vec3(0.0, 1.0, 0.0));
          float sunPath = max(dot(reflected, viewDir), 0.0);
          float streakAim = 1.0 - smoothstep(0.0, 17.0, abs(p.x - riverX + sin(p.y * 0.019 + 0.7) * 5.0));
          float glint = smoothstep(-0.35, 0.65, sin(p.y * 0.045 - p.x * 0.014 + t * 0.85));
          float streak = streakAim * (0.32 + glint * 0.68);
          col += vec3(1.34, 0.76, 0.34) * (pow(sunPath, 2.4) * 0.16 + streak * 0.20);
          col += vec3(1.85, 1.08, 0.58) * streak * streak * smoothstep(0.55, 0.9, glint) * 0.48;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <encodings_fragment>
          #include <fog_fragment>
        }
      `
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(0, 0, -1450);
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
    this.water = mesh;
  }

  gatherTreeSpots() {
    const rng = makeRng(this.seed * 131 + 22);
    const spots = [];
    let attempts = 0;
    while (spots.length < 172 && attempts < 4000) {
      attempts++;
      const x = -980 + rng() * 1960;
      const z = -1660 + rng() * 2680;
      if (z < -1690 && Math.abs(x) < 115) continue;
      const height = terrainHeight(x, z);
      if (height < 7 || height > 78) continue;
      const slope = terrainSlope(x, z);
      if (slope < 0.62) continue;
      const riverDistance = Math.abs(x - riverX(z));
      if (riverDistance < 32) continue;
      spots.push({ x, z, y: height - 0.25, scale: 0.78 + rng() * 0.62, rotation: rng() * Math.PI * 2, tint: rng() });
    }
    return spots;
  }

  createTrees(scene) {
    const spots = this.gatherTreeSpots();
    const count = spots.length;
    const dummy = new THREE.Object3D();

    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.36, 3.5, 6);
    trunkGeo.translate(0, 1.75, 0);
    const coneA = new THREE.ConeGeometry(2.45, 4.8, 7);
    coneA.translate(0, 5.35, 0);
    const coneB = new THREE.ConeGeometry(1.72, 3.7, 7);
    coneB.translate(0, 8.25, 0);

    const trunkMat = new THREE.MeshStandardMaterial({ color: srgb('#5a3c2b'), roughness: 0.95 });
    const leafMatA = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 });
    const leafMatB = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    const leavesA = new THREE.InstancedMesh(coneA, leafMatA, count);
    const leavesB = new THREE.InstancedMesh(coneB, leafMatB, count);
    const colorA1 = srgb('#465c34');
    const colorA2 = srgb('#687544');
    const colorB1 = srgb('#5b7040');
    const colorB2 = srgb('#7d844d');
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const s = spots[i];
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, s.rotation, 0);
      dummy.scale.set(s.scale, s.scale * (0.9 + (s.tint - 0.5) * 0.2), s.scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      leavesA.setMatrixAt(i, dummy.matrix);
      leavesB.setMatrixAt(i, dummy.matrix);
      c.copy(colorA1).lerp(colorA2, s.tint);
      leavesA.setColorAt(i, c);
      c.copy(colorB1).lerp(colorB2, s.tint);
      leavesB.setColorAt(i, c);
    }
    trunks.castShadow = true;
    trunks.receiveShadow = true;
    leavesA.castShadow = true;
    leavesA.receiveShadow = true;
    leavesB.castShadow = true;
    leavesB.receiveShadow = true;
    trunks.instanceMatrix.needsUpdate = true;
    leavesA.instanceMatrix.needsUpdate = true;
    leavesB.instanceMatrix.needsUpdate = true;
    if (leavesA.instanceColor) leavesA.instanceColor.needsUpdate = true;
    if (leavesB.instanceColor) leavesB.instanceColor.needsUpdate = true;
    scene.add(trunks, leavesA, leavesB);
  }

  gatherCactusSpots() {
    const rng = makeRng(this.seed * 173 + 57);
    const spots = [];
    let attempts = 0;
    while (spots.length < 68 && attempts < 3200) {
      attempts++;
      const x = -620 + rng() * 1240;
      const z = -1660 + rng() * 2620;
      if (z < -1700 && Math.abs(x) < 112) continue;
      const height = terrainHeight(x, z);
      if (height < 7.5 || height > 58) continue;
      if (terrainSlope(x, z) < 0.76) continue;
      const riverDistance = Math.abs(x - riverX(z));
      if (riverDistance < 30 || riverDistance > 220) continue;
      spots.push({ x, z, y: height - 0.1, scale: 0.72 + rng() * 0.62, rotation: rng() * Math.PI * 2, tint: rng() });
    }
    return spots;
  }

  createCacti(scene) {
    const spots = this.gatherCactusSpots();
    const count = spots.length;
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 });
    const trunkGeo = new THREE.CylinderGeometry(0.42, 0.54, 4.8, 7);
    trunkGeo.translate(0, 2.4, 0);
    const armGeo = new THREE.CylinderGeometry(0.27, 0.34, 2.35, 6);
    armGeo.translate(0, 1.175, 0);
    const linkGeo = new THREE.CylinderGeometry(0.23, 0.28, 1.1, 6);
    linkGeo.rotateZ(Math.PI / 2);
    const parts = [
      new THREE.InstancedMesh(trunkGeo, mat, count),
      new THREE.InstancedMesh(armGeo, mat, count),
      new THREE.InstancedMesh(armGeo, mat, count),
      new THREE.InstancedMesh(linkGeo, mat, count),
      new THREE.InstancedMesh(linkGeo, mat, count)
    ];
    const parent = new THREE.Matrix4();
    const local = new THREE.Matrix4();
    const world = new THREE.Matrix4();
    const quatY = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const c = new THREE.Color();
    const greenA = srgb('#4f7447');
    const greenB = srgb('#6f8a55');
    for (let i = 0; i < count; i++) {
      const s = spots[i];
      pos.set(s.x, s.y, s.z);
      quatY.setFromAxisAngle(up, s.rotation);
      scale.set(s.scale, s.scale, s.scale);
      parent.compose(pos, quatY, scale);
      c.copy(greenA).lerp(greenB, s.tint);

      parts[0].setMatrixAt(i, parent);
      parts[0].setColorAt(i, c);

      local.makeTranslation(-1.0, 2.45, 0);
      world.multiplyMatrices(parent, local);
      parts[1].setMatrixAt(i, world);
      parts[1].setColorAt(i, c);

      local.makeTranslation(1.02, 3.15, 0);
      world.multiplyMatrices(parent, local);
      parts[2].setMatrixAt(i, world);
      parts[2].setColorAt(i, c);

      local.makeTranslation(-0.56, 2.55, 0);
      world.multiplyMatrices(parent, local);
      parts[3].setMatrixAt(i, world);
      parts[3].setColorAt(i, c);

      local.makeTranslation(0.56, 3.22, 0);
      world.multiplyMatrices(parent, local);
      parts[4].setMatrixAt(i, world);
      parts[4].setColorAt(i, c);
    }
    for (const part of parts) {
      part.castShadow = true;
      part.receiveShadow = true;
      part.instanceMatrix.needsUpdate = true;
      if (part.instanceColor) part.instanceColor.needsUpdate = true;
      scene.add(part);
    }
  }

  createRocks(scene) {
    const rng = makeRng(this.seed * 211 + 99);
    const spots = [];
    let attempts = 0;
    while (spots.length < 196 && attempts < 4500) {
      attempts++;
      const x = -1120 + rng() * 2240;
      const z = -1860 + rng() * 2920;
      if (z < -1870 && z > -2430 && Math.abs(x) < 96) continue;
      const height = terrainHeight(x, z);
      if (height < 1.5 || height > 86) continue;
      spots.push({
        x, z, y: height - 0.35,
        sx: 1.1 + rng() * 4.3, sy: 0.7 + rng() * 2.5, sz: 1.1 + rng() * 3.8,
        rx: rng() * 0.7, ry: rng() * Math.PI * 2, rz: rng() * 0.6, tint: rng()
      });
    }
    const geo = new THREE.IcosahedronGeometry(1, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
    const rocks = new THREE.InstancedMesh(geo, mat, spots.length);
    const dummy = new THREE.Object3D();
    const a = srgb('#7d3c2c');
    const b = srgb('#bd6a45');
    const c = new THREE.Color();
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(s.rx, s.ry, s.rz);
      dummy.scale.set(s.sx, s.sy, s.sz);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
      c.copy(a).lerp(b, s.tint);
      rocks.setColorAt(i, c);
    }
    rocks.castShadow = true;
    rocks.receiveShadow = true;
    rocks.instanceMatrix.needsUpdate = true;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    scene.add(rocks);
  }

  createAirstrip(scene) {
    const group = new THREE.Group();
    const shoulderMat = new THREE.MeshStandardMaterial({ color: srgb('#786651'), roughness: 0.95 });
    const shoulder = new THREE.Mesh(new THREE.PlaneGeometry(41, 466), shoulderMat);
    shoulder.rotation.x = -Math.PI / 2;
    shoulder.position.set(0, STRIP_Y + 0.06, STRIP_CENTER_Z);
    shoulder.receiveShadow = true;
    group.add(shoulder);

    const runwayTexture = makeRunwayTexture();
    if (this.renderer) runwayTexture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const runwayMat = new THREE.MeshStandardMaterial({ map: runwayTexture, roughness: 0.82, metalness: 0.08 });
    const runway = new THREE.Mesh(new THREE.PlaneGeometry(30, 440), runwayMat);
    runway.rotation.x = -Math.PI / 2;
    runway.position.set(0, STRIP_Y + 0.17, STRIP_CENTER_Z);
    runway.receiveShadow = true;
    group.add(runway);

    const glow = makeGlowTexture(96);
    const greenMat = new THREE.MeshBasicMaterial({ color: srgb('#8dffae'), toneMapped: false });
    const amberMat = new THREE.MeshBasicMaterial({ color: srgb('#ffd28a'), toneMapped: false });
    const redMat = new THREE.MeshBasicMaterial({ color: srgb('#ff7559'), toneMapped: false });
    const whiteMat = new THREE.MeshBasicMaterial({ color: srgb('#fff4df'), toneMapped: false });
    this.thresholdGlowMat = new THREE.SpriteMaterial({
      map: glow, color: srgb('#67ffa0'), transparent: true, opacity: 0.82,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false
    });
    const amberGlowMat = new THREE.SpriteMaterial({
      map: glow, color: srgb('#ffb75e'), transparent: true, opacity: 0.62,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false
    });
    const redGlowMat = new THREE.SpriteMaterial({
      map: glow, color: srgb('#ff6245'), transparent: true, opacity: 0.7,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false
    });

    const addLight = (x, z, mat, glowMat, scale = 1) => {
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.42 * scale, 8, 6), mat);
      bulb.position.set(x, STRIP_Y + 0.68, z);
      group.add(bulb);
      const halo = new THREE.Sprite(glowMat);
      halo.position.set(x, STRIP_Y + 0.9, z);
      halo.scale.set(4.8 * scale, 4.8 * scale, 1);
      group.add(halo);
    };

    const thresholdZ = STRIP_THRESHOLD_Z - 5;
    for (const x of [-14, -9.4, -4.7, 0, 4.7, 9.4, 14]) addLight(x, thresholdZ, greenMat, this.thresholdGlowMat, 1.15);
    for (let i = 0; i < 17; i++) {
      const z = STRIP_THRESHOLD_Z - 26 - i * 27;
      const mat = i % 2 === 0 ? amberMat : whiteMat;
      addLight(-15.6, z, mat, amberGlowMat, 0.78);
      addLight(15.6, z, mat, amberGlowMat, 0.78);
    }
    for (const x of [-13, -4.3, 4.3, 13]) addLight(x, STRIP_CENTER_Z - STRIP_HALF_LENGTH + 5, redMat, redGlowMat, 1.0);
    for (let i = 0; i < 6; i++) addLight(0, STRIP_THRESHOLD_Z + 24 + i * 24, amberMat, amberGlowMat, 0.78);

    // PAPI glide lights on the left of the threshold.
    for (let i = 0; i < 4; i++) {
      const mat = i < 2 ? redMat : whiteMat;
      addLight(-21 - i * 2.0, thresholdZ - 6, mat, i < 2 ? redGlowMat : amberGlowMat, 0.74);
    }

    // Mail depot and glowing loading bay beside the runway.
    const depot = new THREE.Group();
    const wallMat = new THREE.MeshStandardMaterial({ color: srgb('#806b5a'), roughness: 0.88 });
    const roofMat = new THREE.MeshStandardMaterial({ color: srgb('#9a422e'), roughness: 0.82 });
    const glowMat = new THREE.MeshStandardMaterial({
      color: srgb('#5a311d'), emissive: srgb('#ffad55'), emissiveIntensity: 1.45, roughness: 0.5
    });
    const body = new THREE.Mesh(new THREE.BoxGeometry(18, 8.2, 26), wallMat);
    body.position.set(0, 4.1, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    depot.add(body);
    const roofA = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.55, 28.2), roofMat);
    roofA.position.set(-4.6, 9.25, 0);
    roofA.rotation.z = 0.4;
    roofA.castShadow = true;
    depot.add(roofA);
    const roofB = roofA.clone();
    roofB.position.x = 4.6;
    roofB.rotation.z = -0.4;
    depot.add(roofB);
    const bay = new THREE.Mesh(new THREE.BoxGeometry(0.22, 5.4, 10), glowMat);
    bay.position.set(9.06, 3.1, 2.5);
    depot.add(bay);
    const bayDivider = new THREE.Mesh(new THREE.BoxGeometry(0.32, 5.6, 0.45), wallMat);
    bayDivider.position.set(9.15, 3.15, 2.5);
    depot.add(bayDivider);
    for (const z of [-8.2, -4.8, 8.4]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.8, 2.1), glowMat);
      win.position.set(9.08, 5.2, z);
      depot.add(win);
    }
    // Sign on the runway-facing wall.
    const signCanvas = document.createElement('canvas');
    signCanvas.width = 512;
    signCanvas.height = 128;
    const sctx = signCanvas.getContext('2d');
    sctx.fillStyle = '#14222b';
    sctx.fillRect(0, 0, 512, 128);
    sctx.strokeStyle = '#ffb654';
    sctx.lineWidth = 7;
    sctx.strokeRect(8, 8, 496, 112);
    sctx.fillStyle = '#fff0d4';
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';
    sctx.font = '700 48px Georgia, serif';
    sctx.fillText('SUNSET POST · AIRMAIL', 256, 67);
    const signTex = new THREE.CanvasTexture(signCanvas);
    signTex.encoding = THREE.sRGBEncoding;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(13, 3.25), new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false }));
    sign.rotation.y = Math.PI / 2;
    sign.position.set(9.15, 7.05, 0);
    depot.add(sign);
    depot.position.set(-45, STRIP_Y, -2132);
    group.add(depot);

    // Windsock beside the threshold.
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 7.5, 8), new THREE.MeshStandardMaterial({ color: srgb('#d9d2c4'), roughness: 0.55, metalness: 0.3 }));
    pole.position.set(-27, STRIP_Y + 3.75, STRIP_THRESHOLD_Z + 14);
    pole.castShadow = true;
    group.add(pole);
    const sockMat = new THREE.MeshStandardMaterial({ color: srgb('#ff7b3d'), roughness: 0.76, side: THREE.DoubleSide });
    const sock = new THREE.Mesh(new THREE.ConeGeometry(0.95, 3.8, 10, 1, true), sockMat);
    sock.rotation.z = Math.PI / 2;
    sock.rotation.y = 0.3;
    sock.position.set(-25.2, STRIP_Y + 7.2, STRIP_THRESHOLD_Z + 14);
    group.add(sock);
    const sockBand = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.76, 0.55, 10, 1, true), new THREE.MeshStandardMaterial({ color: srgb('#fff0d4'), roughness: 0.8, side: THREE.DoubleSide }));
    sockBand.rotation.z = Math.PI / 2;
    sockBand.position.set(-26.2, STRIP_Y + 7.2, STRIP_THRESHOLD_Z + 14);
    group.add(sockBand);

    scene.add(group);
    this.airstrip = group;
  }

  update(time) {
    if (this.waterUniforms) this.waterUniforms.uTime.value = time;
    if (this.thresholdGlowMat) this.thresholdGlowMat.opacity = 0.72 + 0.16 * Math.sin(time * 3.2);
  }
}
