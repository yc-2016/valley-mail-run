import { TAU, clamp, lerp, smoothstep, noise1, fbm1, hash2, makeRng } from './math.js';

export const WORLD = {
  left: -330,
  right: 330,
  startZ: -180,
  endZ: 4390,
  stripStartZ: 3650,
  stripEndZ: 4285,
  stripWidth: 20,
  ringCount: 8,
};

export function centerX(z, seed = 1) {
  return (
    Math.sin(z * 0.00185 + seed * 0.71) * 66 +
    Math.sin(z * 0.0044 + 1.2 + seed * 0.13) * 27 +
    Math.sin(z * 0.0082 + 0.4) * 9
  );
}

export function centerDX(z) {
  return (
    Math.cos(z * 0.00185 + 1.1) * 66 * 0.00185 +
    Math.cos(z * 0.0044 + 1.2) * 27 * 0.0044 +
    Math.cos(z * 0.0082 + 0.4) * 9 * 0.0082
  );
}

export function halfWidthAt(z, seed = 1) {
  const approach = smoothstep(0, 620, z - WORLD.startZ);
  const nearEnd = smoothstep(WORLD.stripEndZ + 140, WORLD.stripStartZ - 60, z);
  const w = 74 + 34 * Math.sin(z * 0.0027 + 0.75) + 15 * Math.sin(z * 0.0067 + 2.1);
  const narrow = 1 - 0.22 * Math.max(0, Math.sin(z * 0.0049 + 0.3 + seed * 0.04));
  return lerp(24, w * narrow, approach) * lerp(0.86, 1, nearEnd);
}

export function riverX(z, seed = 1) {
  const c = centerX(z, seed);
  const width = halfWidthAt(z, seed);
  return c + Math.sin(z * 0.0031 + 0.8) * width * 0.22 + Math.sin(z * 0.0103) * 7;
}

export function riverRadius(z, seed = 1) {
  return 7.5 + 2.8 * Math.sin(z * 0.0051 + 1.2) + 1.5 * Math.sin(z * 0.013 + 0.2);
}

export function wallProfile(z, side, seed = 1) {
  const c = centerX(z, seed);
  const hw = halfWidthAt(z, seed);
  const edge = side < 0 ? c - hw : c + hw;
  const s = z * 0.0032 + (side < 0 ? 11.3 : 37.9) + seed * 0.07;
  const mega = fbm1(s * 0.55, 21 + (side < 0 ? 0 : 7), 4, 0.52);
  const tooth = noise1(s * 2.7, 53 + (side < 0 ? 2 : 9));
  const ridge = noise1(s * 7.1, 89 + (side < 0 ? 4 : 3));
  const gates = 15 * Math.pow(0.5 + 0.5 * Math.sin(z * 0.0041 + (side < 0 ? 0.2 : 1.9)), 3);
  return 62 + mega * 25 + tooth * 13 + ridge * 5 + gates * 0.72;
}

export function wallSlope(z, side, seed = 1) {
  const profile = wallProfile(z, side, seed);
  return 24 + profile * (side < 0 ? 0.34 : 0.38);
}

export function canyonFloorAt(z, x, seed = 1) {
  return 0.9 + noise1(x * 0.026 + z * 0.011, 31 + seed) * 0.65 + noise1(x * 0.07 - z * 0.02, 44) * 0.25;
}

export function wallHeightAt(z, side, x, seed = 1) {
  const c = centerX(z, seed);
  const hw = halfWidthAt(z, seed);
  const edge = side < 0 ? c - hw : c + hw;
  const d = side < 0 ? edge - x : x - edge;
  if (d <= 0) return canyonFloorAt(z, x, seed);
  const profile = wallProfile(z, side, seed);
  const slope = wallSlope(z, side, seed);
  const shaped = profile * (1 - Math.exp(-d / slope));
  const strata = Math.sin(d * 0.31 + profile * 0.07) * 2.3 * smoothstep(0, 25, d) * Math.exp(-d * 0.018);
  return canyonFloorAt(z, x, seed) + shaped + strata;
}

export function terrainHeight(z, x, seed = 1) {
  const c = centerX(z, seed);
  const hw = halfWidthAt(z, seed);
  if (x < c - hw) return wallHeightAt(z, -1, x, seed);
  if (x > c + hw) return wallHeightAt(z, 1, x, seed);
  return canyonFloorAt(z, x, seed);
}

export function clearanceAt(z, x, seed = 1) {
  return terrainHeight(z, x, seed) - canyonFloorAt(z, x, seed);
}

export function isOnStrip(z, x, seed = 1) {
  if (z < WORLD.stripStartZ || z > WORLD.stripEndZ) return false;
  return Math.abs(x - centerX(z, seed)) < WORLD.stripWidth + 8;
}

export function generateCourse(seed = 1) {
  const rng = makeRng((seed * 2654435761) ^ 0x51ed270b);
  const rings = [];
  const zPositions = [315, 735, 1145, 1560, 1980, 2400, 2820, 3240];
  for (let i = 0; i < WORLD.ringCount; i++) {
    const z = zPositions[i] + rng.range(-18, 18);
    const c = centerX(z, seed);
    const nearWall = i % 2 === 0 ? -1 : 1;
    const offset = (i % 3 === 0 ? -0.14 : 0.2 * nearWall) + rng.range(-0.09, 0.09);
    const hw = halfWidthAt(z, seed);
    const x = c + clamp(offset * hw, -19, 19);
    const floor = canyonFloorAt(z, x, seed);
    const alt = [28, 40, 34, 50, 39, 56, 43, 27][i] + rng.range(-3, 3);
    rings.push({
      index: i,
      number: i + 1,
      x,
      y: floor + alt,
      z,
      radius: 16.5,
      heading: Math.atan2(centerX(z + 30, seed) - c, 30),
      seedPhase: rng() * TAU,
    });
  }
  const strip = {
    zStart: WORLD.stripStartZ,
    zEnd: WORLD.stripEndZ,
    zMiss: (WORLD.stripStartZ + WORLD.stripEndZ) * 0.5,
    x: centerX((WORLD.stripStartZ + WORLD.stripEndZ) * 0.5, seed),
    y: canyonFloorAt((WORLD.stripStartZ + WORLD.stripEndZ) * 0.5, centerX((WORLD.stripStartZ + WORLD.stripEndZ) * 0.5, seed), seed),
    heading: Math.atan2(centerX(WORLD.stripEndZ, seed) - centerX(WORLD.stripStartZ, seed), WORLD.stripEndZ - WORLD.stripStartZ),
  };
  return { rings, strip, startZ: 0, startX: centerX(0, seed), seed };
}

function ridgeTrace(z0, z1, step, side, seed) {
  const pts = [];
  const c0 = centerX(z0, seed);
  const hw0 = halfWidthAt(z0, seed);
  const edge0 = side < 0 ? c0 - hw0 : c0 + hw0;
  for (let z = z0; z <= z1 + 0.01; z += step) {
    const c = centerX(z, seed);
    const hw = halfWidthAt(z, seed);
    const edge = side < 0 ? c - hw : c + hw;
    const profile = wallProfile(z, side, seed);
    const extra = 22 + 30 * (0.5 + 0.5 * noise1(z * 0.011 + side * 3.3, 73 + seed));
    pts.push({ x: edge + side * extra, y: profile + 18 + noise1(z * 0.013, 101 + side) * 12, z, edge, profile });
  }
  return pts;
}

export function buildCourseGeometry(course) {
  const seed = course.seed;
  const nearZ = -70;
  const farZ = WORLD.endZ + 170;
  const step = 24;
  const leftNear = ridgeTrace(nearZ, farZ, step, -1, seed);
  const rightNear = ridgeTrace(nearZ, farZ, step, 1, seed);
  const leftFar = ridgeTrace(nearZ - 40, farZ + 130, step * 1.35, -1, seed).map((p, i, arr) => ({ ...p, z: p.z + 130 }));
  const rightFar = ridgeTrace(nearZ - 40, farZ + 130, step * 1.35, 1, seed).map((p, i, arr) => ({ ...p, z: p.z + 130 }));
  const leftBack = leftFar.map((p, i) => ({ ...p, x: p.x - 170, y: p.y * (0.9 + 0.16 * Math.sin(i * 0.31 + 1.2)), z: p.z + 230 }));
  const rightBack = rightFar.map((p, i) => ({ ...p, x: p.x + 170, y: p.y * (0.9 + 0.16 * Math.sin(i * 0.27 + 2.4)), z: p.z + 230 }));
  return { leftNear, rightNear, leftFar, rightFar, leftBack, rightBack };
}

export function brickCount(lengthM) {
  return Math.floor(lengthM / 78);
}
