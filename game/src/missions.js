import {
  AIRSTRIP,
  TAU,
  VALLEY,
  angleDelta,
  clamp,
  distanceToRiver,
  riverCenterX,
  terrainHeight,
  wrapAngle,
} from './world.js';

export const PAR_TIME = 110;
export const CONTRACT_BONUS = 1200;

const RING_BLUEPRINT = [
  { z: 390, offset: -34, y: 50, radius: 34 },
  { z: 770, offset: 48, y: 46, radius: 34 },
  { z: 1170, offset: -42, y: 68, radius: 34 },
  { z: 1580, offset: -58, y: 60, radius: 34 },
  { z: 1990, offset: 44, y: 82, radius: 34 },
  { z: 2390, offset: -42, y: 66, radius: 34 },
  { z: 2800, offset: 46, y: 90, radius: 34 },
  { z: 3250, offset: -30, y: 74, radius: 34 },
  { z: 3700, offset: -58, y: 96, radius: 34 },
  { z: 4180, offset: 38, y: 82, radius: 34 },
];

export function createMission() {
  const rings = RING_BLUEPRINT.map((spec, index) => ({
    id: index + 1,
    index,
    x: riverCenterX(spec.z) + spec.offset,
    y: spec.y,
    z: spec.z,
    radius: spec.radius,
    tilt: 0.06 * Math.sin(index * 1.9),
    completed: false,
    grade: null,
    points: 0,
  }));

  return {
    rings,
    activeIndex: 0,
    completed: 0,
    phase: 'rings',
    landed: false,
    result: null,
    elapsed: 0,
    breakdown: {
      ringBase: 0,
      centerBonus: 0,
      lowBonus: 0,
      speedBonus: 0,
      landingBonus: 0,
      parBonus: 0,
      contractBonus: 0,
    },
    ringLog: [],
    landing: {
      smoothness: 0,
      sinkRate: 0,
      centerOffset: 0,
      speed: 0,
    },
    crashReason: '',
    eventQueue: [],
  };
}

export function getNavigationTarget(mission) {
  if (mission.phase === 'rings') {
    const ring = mission.rings[mission.activeIndex];
    if (ring) {
      return {
        kind: 'ring',
        id: ring.id,
        x: ring.x,
        y: ring.y,
        z: ring.z,
        radius: ring.radius,
        label: `Beacon ${String(ring.id).padStart(2, '0')}`,
      };
    }
  }
  return {
    kind: 'airstrip',
    id: 0,
    x: AIRSTRIP.x,
    y: AIRSTRIP.elevation + 20,
    z: AIRSTRIP.thresholdZ + 90,
    radius: AIRSTRIP.halfWidth,
    label: AIRSTRIP.name,
  };
}

export function navigationInfo(mission, plane) {
  const target = getNavigationTarget(mission);
  const dx = target.x - plane.x;
  const dz = target.z - plane.z;
  const dy = target.y - plane.y;
  const horizontal = Math.hypot(dx, dz);
  const bearing = Math.atan2(dx, dz);
  const relativeBearing = wrapAngle(bearing - plane.heading);
  return {
    ...target,
    distance: Math.hypot(dx, dy, dz),
    horizontal,
    dy,
    bearing,
    relativeBearing,
    directionLabel: compassDirection(bearing),
  };
}

export function compassDirection(angle) {
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const normalized = ((angle % TAU) + TAU) % TAU;
  return names[Math.round(normalized / (TAU / 8)) % 8];
}

export function estimateRingValue(index, altitude, airspeed) {
  const ring = RING_BLUEPRINT[index] ?? RING_BLUEPRINT[0];
  const lowBonus = altitude <= ring.y + 14 ? 200 : 0;
  const speedBonus = airspeed > 92 ? Math.min(250, Math.round((airspeed - 92) * 12)) : 0;
  return 1000 + 500 + lowBonus + speedBonus;
}

export function tryPassRing(mission, plane, previous, events) {
  if (mission.phase !== 'rings') return null;
  const ring = mission.rings[mission.activeIndex];
  if (!ring) return null;
  if (!(previous.z < ring.z && plane.z >= ring.z)) return null;
  const span = plane.z - previous.z;
  const t = span > 1e-6 ? clamp((ring.z - previous.z) / span, 0, 1) : 0;
  const crossX = previous.x + (plane.x - previous.x) * t;
  const crossY = previous.y + (plane.y - previous.y) * t;
  const offset = Math.hypot(crossX - ring.x, crossY - ring.y);
  const captureRadius = ring.radius * 1.5;
  if (offset > captureRadius) return null;

  const centerRatio = clamp(1 - offset / captureRadius, 0, 1);
  const centerBonus = Math.round(500 * Math.pow(centerRatio, 1.25));
  const lowBonus = (crossY - terrainHeight(crossX, ring.z)) <= 46 ? 200 : 0;
  const speedBonus = plane.airspeed > 92 ? Math.min(250, Math.round((plane.airspeed - 92) * 12)) : 0;
  const points = 1000 + centerBonus + lowBonus + speedBonus;

  ring.completed = true;
  ring.points = points;
  ring.grade = centerRatio > 0.78 ? 'BULLSEYE' : centerRatio > 0.45 ? 'CLEAN' : 'DELIVERED';
  mission.completed += 1;
  mission.breakdown.ringBase += 1000;
  mission.breakdown.centerBonus += centerBonus;
  mission.breakdown.lowBonus += lowBonus;
  mission.breakdown.speedBonus += speedBonus;
  mission.ringLog.push({
    id: ring.id,
    grade: ring.grade,
    points,
    centerBonus,
    lowBonus,
    speedBonus,
    offset,
  });

  const passed = { ...ring, offset, centerRatio };
  events.push({ type: 'ring', ring: passed });
  mission.eventQueue.push({ type: 'ring', ring: passed });

  if (mission.activeIndex < mission.rings.length - 1) {
    mission.activeIndex += 1;
  } else {
    mission.activeIndex = mission.rings.length;
    mission.phase = 'landing';
    events.push({ type: 'landing-phase' });
    mission.eventQueue.push({ type: 'landing-phase' });
  }
  return passed;
}

function onAirstrip(x, z) {
  return Math.abs(x - AIRSTRIP.x) <= AIRSTRIP.halfWidth + 5 &&
    z >= AIRSTRIP.z - AIRSTRIP.halfLength &&
    z <= AIRSTRIP.z + AIRSTRIP.halfLength;
}

export function evaluateLanding(mission, plane, events) {
  if (mission.phase !== 'landing') return false;
  if (mission.landed) return false;
  const stripHit = onAirstrip(plane.x, plane.z);
  if (!stripHit) return false;
  const heightAboveStrip = plane.y - AIRSTRIP.elevation;
  if (heightAboveStrip > 4.2) return false;
  const impactVy = Number.isFinite(plane.touchdownVy) && plane.touchdownVy !== 0 ? plane.touchdownVy : plane.vy;
  if (impactVy > 2.5) return false;

  const centerOffset = Math.abs(plane.x - AIRSTRIP.x);
  const sinkRate = Math.max(0, -impactVy);
  const aligned = Math.abs(angleDelta(0, plane.heading));
  const gearDown = plane.gearDown;

  if (!gearDown) {
    failMission(mission, 'Gear-up touchdown on the valley strip', events);
    return true;
  }
  if (sinkRate > 14 || plane.bank > 0.38 || plane.pitch < -0.22 || aligned > 0.42) {
    failMission(mission, 'Hard landing — keep wings level and flare gently', events);
    return true;
  }

  const softness = clamp(1 - sinkRate / 11, 0, 1);
  const lineQuality = clamp(1 - centerOffset / AIRSTRIP.halfWidth, 0, 1);
  const alignmentQuality = clamp(1 - aligned / 0.42, 0, 1);
  const speedQuality = clamp(1 - Math.abs(plane.airspeed - 58) / 48, 0, 1);
  const smoothness = Math.round((softness * 0.42 + lineQuality * 0.24 + alignmentQuality * 0.2 + speedQuality * 0.14) * 100);
  const landingBonus = 1200 + Math.round(clamp(smoothness / 100, 0, 1) * 1100);
  const parBonus = Math.max(0, Math.round((PAR_TIME - mission.elapsed) * 18));

  mission.breakdown.landingBonus = landingBonus;
  mission.breakdown.parBonus = parBonus;
  mission.breakdown.contractBonus = CONTRACT_BONUS;
  mission.landing = {
    smoothness,
    sinkRate,
    centerOffset,
    speed: plane.airspeed,
  };
  mission.landed = true;
  mission.phase = 'landed';
  mission.result = 'success';
  events.push({ type: 'landed', smoothness, landingBonus, parBonus });
  mission.eventQueue.push({ type: 'landed', smoothness, landingBonus, parBonus });
  return true;
}

export function failMission(mission, reason, events = []) {
  if (mission.result) return;
  mission.result = 'crash';
  mission.phase = 'crashed';
  mission.crashReason = reason;
  mission.breakdown.parBonus = 0;
  mission.breakdown.contractBonus = 0;
  events.push({ type: 'crash', reason });
  mission.eventQueue.push({ type: 'crash', reason });
}

export function totalScore(mission) {
  const b = mission.breakdown;
  return b.ringBase + b.centerBonus + b.lowBonus + b.speedBonus + b.landingBonus + b.parBonus + b.contractBonus;
}

export function scoreBreakdown(mission) {
  const b = mission.breakdown;
  const rows = [
    { label: `Beacon deliveries (${mission.completed}/${mission.rings.length})`, value: b.ringBase, note: '1,000 each' },
    { label: 'Center-line precision', value: b.centerBonus, note: 'up to 500 / ring' },
    { label: 'Low-level valley flying', value: b.lowBonus, note: '200 / ring' },
    { label: 'Express airspeed bonus', value: b.speedBonus, note: 'up to 250 / ring' },
  ];
  if (mission.result === 'success') {
    rows.push(
      { label: `Landing finesse · ${mission.landing.smoothness}%`, value: b.landingBonus, note: 'gear-down bonus' },
      { label: 'Ahead of par time', value: b.parBonus, note: `par ${PAR_TIME}s` },
      { label: 'Postal contract completed', value: b.contractBonus, note: 'all mail delivered' },
    );
  } else {
    rows.push(
      { label: 'Landing bonus', value: 0, note: 'not landed' },
      { label: 'Postal contract', value: 0, note: 'route incomplete' },
    );
  }
  return rows;
}

export function updateMissionClock(mission, dt) {
  if (mission.result) return;
  mission.elapsed += dt;
}

export function landingRangeHint(mission, plane) {
  if (mission.phase !== 'landing') return '';
  const dx = AIRSTRIP.x - plane.x;
  const dz = AIRSTRIP.thresholdZ - plane.z;
  if (Math.hypot(dx, dz) > 900) return 'Follow the valley south — strip ahead';
  return 'Airstrip ahead · line up · gear down · flare';
}

export { AIRSTRIP, VALLEY };
