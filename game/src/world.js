export const TAU = Math.PI * 2;

export const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, value) => clamp((value - a) / (b - a), 0, 1);
export const smoothstep = (a, b, value) => {
  const t = invLerp(a, b, value);
  return t * t * (3 - 2 * t);
};
export const damp = (current, target, rate, dt) => lerp(current, target, 1 - Math.exp(-rate * dt));

export const wrapAngle = (angle) => {
  let wrapped = angle;
  while (wrapped > Math.PI) wrapped -= TAU;
  while (wrapped < -Math.PI) wrapped += TAU;
  return wrapped;
};

export const angleDelta = (target, current) => wrapAngle(target - current);

export const mix = (a, b, t) => a + (b - a) * t;

export function mulberry32(seed) {
  let state = (Number(seed) || 1) >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const VALLEY = Object.freeze({
  name: 'Golden Valley',
  region: 'Marrow Vale · Postal Route 07',
  minZ: -500,
  maxZ: 7200,
  parTime: 165,
  floorY: 5,
});

export const AIRSTRIP = Object.freeze({
  x: -236,
  z: 5535,
  halfWidth: 25,
  halfLength: 245,
  elevation: 5,
  heading: 0,
  thresholdZ: 5295,
  name: 'Golden Valley Strip',
});

export function riverCenterX(z) {
  return (
    200 * Math.sin(z * 0.00108 + 0.2) +
    95 * Math.sin(z * 0.00255 + 1.1) +
    35 * Math.sin(z * 0.0063 + 0.4)
  );
}

export function riverWidth(z) {
  return 88 + 18 * Math.sin(z * 0.004 + 0.3) + 8 * Math.sin(z * 0.011 + 1.4);
}

export function distanceToRiver(x, z) {
  return Math.abs(x - riverCenterX(z));
}

export function terrainHeight(x, z) {
  const cx = riverCenterX(z);
  const dist = Math.abs(x - cx);
  const width = riverWidth(z);
  if (dist < width * 0.42) return VALLEY.floorY - 7;
  const bank = smoothstep(width * 0.42, width + 120, dist);
  const rolling =
    14 * Math.sin(x * 0.006 + z * 0.0021) +
    9 * Math.sin(x * 0.013 - z * 0.0037 + 1.2) +
    5 * Math.sin(z * 0.009 + x * 0.004);
  const floor = VALLEY.floorY + rolling * 0.28 * bank;
  const foothill = Math.pow(smoothstep(260, 760, dist), 1.35) * 105;
  const folds =
    (24 * Math.sin(z * 0.0022 + dist * 0.003 + 0.8) +
      17 * Math.sin(z * 0.0057 - dist * 0.004 + 2.1) +
      8 * Math.sin(x * 0.008 + z * 0.007)) *
    smoothstep(280, 900, dist);
  const ridge = Math.pow(smoothstep(760, 1650, dist), 1.45) * 255;
  const crag = 32 * Math.sin(x * 0.0041 + z * 0.0033) * smoothstep(900, 1550, dist);
  let height = floor + foothill + folds + ridge + crag;

  const stripDistX = Math.abs(x - AIRSTRIP.x);
  const stripDistZ = Math.abs(z - AIRSTRIP.z);
  if (stripDistX < 95 && stripDistZ < AIRSTRIP.halfLength + 100) {
    const blend = smoothstep(95, 52, stripDistX) * smoothstep(AIRSTRIP.halfLength + 100, AIRSTRIP.halfLength + 35, stripDistZ);
    height = lerp(height, AIRSTRIP.elevation, blend);
  }
  return height;
}

const FIELD_PALETTE = [
  [116, 158, 66],
  [141, 174, 76],
  [94, 139, 65],
  [166, 177, 84],
  [189, 171, 85],
  [207, 157, 74],
  [132, 152, 85],
  [82, 128, 70],
  [201, 181, 104],
  [105, 150, 82],
];

const TREE_GREENS = ['#244f3b', '#2d6142', '#356b43', '#3e7348', '#27523d', '#4d7b45'];
const ROOF_COLORS = ['#8e4938', '#a4543c', '#74443e', '#b76543', '#5e4a52', '#92513b'];
const WALL_COLORS = ['#f0dfbd', '#ead2aa', '#d9c7a8', '#f3e5c7', '#c9b28f'];

function isOnStrip(x, z, margin = 0) {
  return Math.abs(x - AIRSTRIP.x) < AIRSTRIP.halfWidth + margin && Math.abs(z - AIRSTRIP.z) < AIRSTRIP.halfLength + margin;
}

export function buildWorld(seed = 4242) {
  const rng = mulberry32(seed);

  const gridCols = 13;
  const gridRows = 31;
  const minX = -1900;
  const maxX = 1900;
  const minZ = -420;
  const maxZ = 7080;
  const verts = [];
  for (let row = 0; row <= gridRows; row++) {
    for (let col = 0; col <= gridCols; col++) {
      const baseX = lerp(minX, maxX, col / gridCols);
      const baseZ = lerp(minZ, maxZ, row / gridRows);
      const edge = col === 0 || col === gridCols || row === 0 || row === gridRows;
      const jitterX = edge ? 0 : (rng() - 0.5) * 150;
      const jitterZ = edge ? 0 : (rng() - 0.5) * 95;
      verts.push({ x: baseX + jitterX, z: baseZ + jitterZ });
    }
  }

  const fields = [];
  const cells = [];
  for (let row = 0; row < gridRows; row++) {
    for (let col = 0; col < gridCols; col++) {
      const i00 = row * (gridCols + 1) + col;
      const i10 = i00 + 1;
      const i01 = i00 + gridCols + 1;
      const i11 = i01 + 1;
      const x0 = verts[i00], x1 = verts[i10], x2 = verts[i11], x3 = verts[i01];
      const cx = (x0.x + x1.x + x2.x + x3.x) * 0.25;
      const cz = (x0.z + x1.z + x2.z + x3.z) * 0.25;
      const corners = [x0, x1, x2, x3];
      const overRiver = Math.abs(cx - riverCenterX(cz)) < riverWidth(cz) * 0.78;
      const onStripPad = isOnStrip(cx, cz, 86);
      const missingField = rng() < 0.035;
      cells.push({ corners, cx, cz, water: overRiver, strip: onStripPad });
      if (overRiver || onStripPad || missingField) continue;
      const tone = Math.floor(rng() * FIELD_PALETTE.length);
      const kind = Math.floor(rng() * 4);
      const stripe = (rng() - 0.5) * 0.24;
      const shade = 0.9 + rng() * 0.2;
      fields.push({
        corners,
        color: FIELD_PALETTE[tone],
        kind,
        stripe,
        shade,
        index: fields.length,
      });
    }
  }

  const trees = [];
  const treeClusterCenters = [];
  for (let i = 0; i < 44; i++) {
    const z = lerp(120, 6700, rng());
    const side = rng() < 0.5 ? -1 : 1;
    const offset = riverWidth(z) + 55 + rng() * 380;
    treeClusterCenters.push({ x: riverCenterX(z) + side * offset, z });
  }
  for (let i = 0; i < 560; i++) {
    let x;
    let z;
    if (i < 330) {
      const center = treeClusterCenters[i % treeClusterCenters.length];
      x = center.x + (rng() - 0.5) * 190;
      z = center.z + (rng() - 0.5) * 210;
    } else {
      x = lerp(-780, 780, rng());
      z = lerp(40, 6820, rng());
    }
    if (distanceToRiver(x, z) < riverWidth(z) * 0.65 + 18) continue;
    if (isOnStrip(x, z, 48)) continue;
    if (Math.hypot(x - 310, z - 2580) < 130 && rng() < 0.72) continue;
    const height = terrainHeight(x, z);
    if (height > 190) continue;
    const size = 7 + rng() * 11 + (height > 90 ? -2 : 2);
    trees.push({
      x,
      y: height,
      z,
      size,
      tone: TREE_GREENS[Math.floor(rng() * TREE_GREENS.length)],
      shape: rng() < 0.58 ? 0 : 1,
      phase: rng() * TAU,
    });
  }

  const buildings = [];
  const addBuilding = (x, z, w, d, h, kind = 'house', yaw = 0) => {
    buildings.push({
      x,
      z,
      y: terrainHeight(x, z),
      w,
      d,
      h,
      kind,
      yaw,
      roof: ROOF_COLORS[Math.floor(rng() * ROOF_COLORS.length)],
      wall: WALL_COLORS[Math.floor(rng() * WALL_COLORS.length)],
      chimney: rng() < 0.55,
    });
  };

  const villageZ = 2550;
  const villageX = riverCenterX(villageZ) + 250;
  const villageLayout = [
    [0, 0, 18, 14, 12, 'hall'], [-36, -48, 14, 12, 9], [28, 42, 15, 11, 8], [-48, 24, 12, 11, 8],
    [46, -26, 13, 12, 9], [-8, 62, 15, 12, 9], [62, 20, 12, 10, 7], [-70, -16, 14, 11, 8],
    [8, -64, 12, 10, 7], [78, -52, 14, 12, 8], [-86, 54, 13, 12, 8], [36, 88, 13, 11, 8],
    [-34, -92, 12, 10, 7], [104, 46, 15, 12, 8], [-60, 102, 12, 10, 7],
  ];
  for (const item of villageLayout) {
    addBuilding(
      villageX + item[0],
      villageZ + item[1],
      item[2], item[3], item[4], item[5] || 'house',
      (rng() - 0.5) * 0.5,
    );
  }
  addBuilding(villageX + 20, villageZ + 18, 7, 7, 25, 'tower', 0.1);

  addBuilding(42, 5482, 26, 17, 13, 'barn', 0.18);
  addBuilding(78, 5512, 18, 14, 10, 'house', -0.25);
  addBuilding(28, 5512, 16, 12, 9, 'house', 0.3);
  addBuilding(92, 5458, 8, 8, 22, 'silo', 0);
  addBuilding(-404, 5320, 18, 12, 9, 'hangar', 0.05);
  addBuilding(-432, 5418, 13, 11, 8, 'house', 0.12);
  addBuilding(184, 1210, 19, 14, 10, 'farm', -0.2);
  addBuilding(214, 1242, 11, 10, 8, 'house', 0.2);
  addBuilding(-318, 3750, 22, 15, 11, 'barn', -0.3);
  addBuilding(-355, 3795, 14, 11, 8, 'house', 0.1);

  const clouds = [];
  for (let i = 0; i < 34; i++) {
    clouds.push({
      x: lerp(-1900, 1900, rng()),
      y: 230 + rng() * 330,
      z: lerp(280, 6600, rng()),
      size: 65 + rng() * 125,
      puffs: 4 + Math.floor(rng() * 4),
      drift: 3 + rng() * 5,
      tone: rng(),
      seed: rng() * TAU,
    });
  }

  const boats = [
    { x: riverCenterX(1320) - 18, z: 1320, yaw: 0.4, sail: '#f3dfb5' },
    { x: riverCenterX(2830) + 22, z: 2830, yaw: -0.6, sail: '#e9c58e' },
    { x: riverCenterX(3520) - 12, z: 3520, yaw: 1.2, sail: '#f7ead0' },
    { x: riverCenterX(4730) + 25, z: 4730, yaw: -0.3, sail: '#d98759' },
  ];

  const poles = [];
  for (let z = 700; z < 5200; z += 150) {
    poles.push({
      x: riverCenterX(z) + 128 + 14 * Math.sin(z * 0.012),
      z,
      y: terrainHeight(riverCenterX(z) + 128, z),
    });
  }

  return {
    seed,
    cells,
    fields,
    trees,
    buildings,
    clouds,
    boats,
    poles,
    village: { x: villageX, z: villageZ },
  };
}

export function worldToMinimap(x, z, width, height, pad = 16) {
  const zMin = -350;
  const zMax = 6850;
  const xHalf = 760;
  const usableW = width - pad * 2;
  const usableH = height - pad * 2;
  return {
    mx: pad + usableW * 0.5 + (x / xHalf) * usableW * 0.5,
    my: pad + usableH * (1 - (z - zMin) / (zMax - zMin)),
  };
}
