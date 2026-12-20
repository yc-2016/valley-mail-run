import { clamp, lerp, damp, wrapAngle, TAU, noise1 } from './math.js';
import {
  WORLD, centerX, halfWidthAt, canyonFloorAt, terrainHeight, generateCourse, isOnStrip,
} from './terrain.js';

export const MISSION_TIME = 112;
export const RING_BASE = 800;
export const RING_PERFECT = 150;
export const LANDING_BASE = 1000;
export const LANDING_BONUS_MAX = 600;

export function createFlightState(course, mode = 'flying') {
  const state = {
    mode,
    x: centerX(0, course.seed),
    y: 38,
    z: 0,
    heading: 0,
    pitch: 0.015,
    bank: 0,
    throttle: 0.72,
    speed: 68,
    verticalSpeed: 0,
    gear: 0,
    gearTarget: 0,
    flaps: 0,
    time: 0,
    timeLeft: MISSION_TIME,
    elapsed: 0,
    nextRing: 0,
    ringsPassed: 0,
    perfects: 0,
    missed: 0,
    score: 0,
    ringPoints: [],
    landingQuality: 0,
    landingBonus: 0,
    landingBase: 0,
    finishReason: '',
    crashReason: '',
    wallHits: 0,
    groundHits: 0,
    stalled: false,
    finished: false,
    success: false,
    result: null,
    shake: 0,
    flash: 0,
    ringPulse: 0,
    passedRingFlash: 0,
    prevZ: 0,
    speedFactor: 0.55,
    steerHint: 0,
    activeRing: null,
    worldTime: 0,
  };
  return state;
}

export function placeAtStart(state, course) {
  state.mode = 'flying';
  state.x = centerX(0, course.seed);
  state.y = 36;
  state.z = 2;
  state.prevZ = state.z;
  state.heading = Math.atan2(centerX(85, course.seed) - state.x, 85);
  state.pitch = 0.012;
  state.bank = 0;
  state.throttle = 0.74;
  state.speed = 70;
  state.verticalSpeed = 0;
  state.gear = 0;
  state.gearTarget = 0;
  state.flaps = 0;
  state.time = 0;
  state.timeLeft = MISSION_TIME;
  state.elapsed = 0;
  state.nextRing = 0;
  state.ringsPassed = 0;
  state.perfects = 0;
  state.missed = 0;
  state.score = 0;
  state.ringPoints = [];
  state.landingQuality = 0;
  state.landingBonus = 0;
  state.landingBase = 0;
  state.finishReason = '';
  state.crashReason = '';
  state.wallHits = 0;
  state.groundHits = 0;
  state.stalled = false;
  state.finished = false;
  state.success = false;
  state.result = null;
  state.shake = 0;
  state.flash = 0;
  state.ringPulse = 0;
  state.passedRingFlash = 0;
  state.finishedEmitted = false;
  state.completedEmitted = false;
  state.worldTime = 0;
  state.speedFactor = 0.55;
  state.activeRing = null;
}

export function setupPlayState(state, course, shot) {
  placeAtStart(state, course);
  state.mode = 'flying';
  if (shot === 'play') {
    const r = course.rings[1];
    const look = course.rings[2];
    state.nextRing = 1;
    state.x = r.x + 10;
    state.y = r.y - 8.5;
    state.z = r.z - 90;
    state.prevZ = state.z;
    state.heading = Math.atan2(look.x - state.x, look.z - state.z) * 0.55 + Math.atan2(r.x - state.x, Math.max(12, r.z - state.z)) * 0.45;
    state.bank = -0.29;
    state.pitch = 0.02;
    state.throttle = 1;
    state.speed = 88;
    state.gear = 0;
    state.gearTarget = 0;
    state.time = 18.4;
    state.timeLeft = MISSION_TIME - 18.4;
    state.ringPoints = [RING_BASE + RING_PERFECT];
    state.ringsPassed = 1;
    state.perfects = 1;
    state.score = RING_BASE + RING_PERFECT;
    state.nextRing = 1;
    state.ringPoints = [RING_BASE + RING_PERFECT];
  } else if (shot === 'rings') {
    const r = course.rings[2];
    const next = course.rings[3];
    state.nextRing = 2;
    state.x = r.x - 8.5;
    state.y = r.y + 0.8;
    state.z = r.z - 27;
    state.prevZ = state.z;
    state.heading = Math.atan2(next.x - state.x, next.z - state.z);
    state.bank = 0.44;
    state.pitch = 0.035;
    state.throttle = 1;
    state.speed = 91;
    state.time = 44.3;
    state.timeLeft = MISSION_TIME - 44.3;
    state.ringsPassed = 2;
    state.perfects = 1;
    state.score = RING_BASE * 2 + RING_PERFECT + 80;
    state.ringPoints = [RING_BASE + RING_PERFECT, RING_BASE + 80];
    state.ringPulse = 0.7;
  } else if (shot === 'landing') {
    const strip = course.strip;
    const z = strip.zStart - 108;
    state.nextRing = course.rings.length;
    state.x = centerX(z, course.seed) + 3.4;
    state.y = canyonFloorAt(z, centerX(z, course.seed), course.seed) + 16;
    state.z = z;
    state.prevZ = z;
    state.heading = strip.heading;
    state.pitch = -0.065;
    state.bank = -0.07;
    state.throttle = 0.42;
    state.speed = 55;
    state.verticalSpeed = -2.0;
    state.gear = 1;
    state.gearTarget = 1;
    state.flaps = 1;
    state.time = 86.2;
    state.timeLeft = MISSION_TIME - 86.2;
    state.ringsPassed = 8;
    state.perfects = 5;
    state.score = RING_BASE * 8 + RING_PERFECT * 5 + 3 * 70;
    state.ringPoints = [RING_BASE + RING_PERFECT, RING_BASE + RING_PERFECT, RING_BASE + RING_PERFECT, RING_BASE + 70, RING_BASE + RING_PERFECT, RING_BASE + RING_PERFECT, RING_BASE + 90, RING_BASE + 80];
  }
  return state;
}

export function updateFlight(state, course, input, dt, events) {
  dt = Math.min(dt, 0.05);
  state.elapsed += dt;
  state.time += dt;
  state.worldTime += dt;

  if (state.mode !== 'flying') {
    state.shake = Math.max(0, state.shake - dt * 2.5);
    state.flash = Math.max(0, state.flash - dt * 2.2);
    state.ringPulse = damp(state.ringPulse, 0, 4, dt);
    state.speedFactor = damp(state.speedFactor, 0.25, 2, dt);
    if (state.mode === 'crashed' || state.mode === 'landed' || state.mode === 'timeout') {
      updateWreck(state, course, dt);
    }
    return;
  }

  state.timeLeft = Math.max(0, state.timeLeft - dt);
  if (state.timeLeft <= 0) {
    finishFlight(state, course, 'timeout', events);
    return;
  }

  const prevZ = state.z;
  const prevX = state.x;
  const prevY = state.y;

  const pitchInput = (input.down || input.s ? 1 : 0) - (input.up || input.w ? 1 : 0);
  const bankInput = (input.right || input.d ? 1 : 0) - (input.left || input.a ? 1 : 0);
  const throttleInput = (input.throttleUp ? 1 : 0) - (input.throttleDown ? 1 : 0);
  if (input.gearPressed) {
    state.gearTarget = state.gearTarget > 0.5 ? 0 : 1;
    input.gearPressed = false;
    events.push({ type: 'gear', down: state.gearTarget > 0.5 });
  }
  if (input.flapsPressed) {
    state.flaps = state.flaps ? 0 : 1;
    input.flapsPressed = false;
    events.push({ type: 'flaps', on: !!state.flaps });
  }

  const clearance = state.y - canyonFloorAt(state.z, state.x, course.seed);
  const groundEffect = clamp(clearance / 24, 0, 1);
  state.throttle = clamp(state.throttle + throttleInput * 0.62 * dt, 0, 1);
  state.gear = clamp(state.gear + Math.sign(state.gearTarget - state.gear) * Math.min(Math.abs(state.gearTarget - state.gear), dt * 1.8), 0, 1);

  // Bank follows aileron input, with gentle self-leveling.
  const targetBank = bankInput * 0.78;
  const bankRate = bankInput !== 0 ? 3.25 : 2.4;
  state.bank = damp(state.bank, targetBank, bankRate, dt);
  state.bank = clamp(state.bank, -0.94, 0.94);

  // Pitch: W noses down, S noses up. Stall and low-speed reduce authority.
  const speedRatio = clamp((state.speed - 24) / 44, 0, 1);
  state.stalled = state.speed < 31 && clearance > 5;
  const authority = state.stalled ? 0.36 : lerp(0.68, 1, speedRatio);
  const trim = 0.02 * (0.74 - state.throttle) - state.flaps * 0.025;
  const targetPitch = clamp(trim + pitchInput * 0.4 * authority, -0.48, 0.46);
  state.pitch = damp(state.pitch, targetPitch, 2.35, dt);

  // Heading / coordinated turn.
  const turnRate = (9.81 / Math.max(30, state.speed)) * Math.tan(state.bank) * 3.3;
  state.heading = wrapAngle(state.heading + turnRate * dt);

  // Speed: thrust minus drag, climbing costs energy.
  const flapsDrag = state.flaps ? 0.72 : 0;
  const gearDrag = state.gear > 0.1 ? 0.35 * state.gear : 0;
  const stallDrag = state.stalled ? 0.9 : 0;
  const thrust = 5 + state.throttle * 27.5;
  const drag = 4.6 + state.speed * 0.135 + flapsDrag * 4.4 + gearDrag * 2.8 + Math.abs(state.bank) * 3.6;
  let accel = thrust - drag - state.pitch * 26 - stallDrag * 8;
  if (state.stalled) accel -= 5;
  state.speed = clamp(state.speed + accel * dt, 19, 99);

  // Lift vector and vertical motion.
  const liftTrim = state.stalled ? 0.72 : 1;
  const liftPitch = state.pitch * (0.86 + state.flaps * 0.16) * liftTrim;
  const targetVy = state.speed * liftPitch * 0.78 - (state.stalled ? 8.5 : 0);
  // Slight float when low and gear/flaps are down.
  const flare = state.flaps && clearance < 9 ? 0.55 : 0;
  state.verticalSpeed = damp(state.verticalSpeed, targetVy + flare, 2.5, dt);

  // Integrate world position.
  const cosP = Math.cos(state.pitch);
  const fwdX = Math.sin(state.heading) * cosP;
  const fwdZ = Math.cos(state.heading) * cosP;
  state.x += fwdX * state.speed * dt;
  state.z += fwdZ * state.speed * dt;
  state.y += state.verticalSpeed * dt;

  // Soft canyon containment force to keep a stray aircraft from flying off-map.
  const center = centerX(state.z, course.seed);
  const hw = halfWidthAt(state.z, course.seed);
  const corridor = clamp((state.x - (center - hw)) / 18, 0, 1) * clamp(((center + hw) - state.x) / 18, 0, 1);

  // Ring crossing logic.
  checkRings(state, course, prevZ, prevX, prevY, dt, events);

  // Collision with terrain/walls.
  const worldGround = canyonFloorAt(state.z, state.x, course.seed);
  const surface = terrainHeight(state.z, state.x, course.seed);
  const onStrip = isOnStrip(state.z, state.x, course.seed) && state.z >= WORLD.stripStartZ - 2 && state.z <= WORLD.stripEndZ + 2;
  const altitudeAGL = state.y - worldGround;
  const clearance2 = state.y - surface;

  if (onStrip) {
    const stripCenter = centerX(state.z, course.seed);
    const lateral = Math.abs(state.x - stripCenter);
    const touchdownAltitude = 2.25;
    if (state.z >= WORLD.stripStartZ + 8 && lateral <= WORLD.stripWidth + 1 && state.y <= worldGround + touchdownAltitude) {
      attemptLanding(state, course, events, lateral);
      return;
    }
    if ((lateral > WORLD.stripWidth - 2 || state.z < WORLD.stripStartZ + 8) && state.y < surface + 2.8) {
      crashFlight(state, course, 'Off-strip in the rocks', events);
      return;
    }
  } else if (clearance2 < 3.0 && state.y < surface + 3.4) {
    const inCorridor = corridor > 0.02;
    crashFlight(state, course, inCorridor ? 'Clipped the canyon floor' : 'Struck the canyon wall', events);
    return;
  }

  if (state.z > WORLD.stripEndZ + 58 && !state.finished) {
    crashFlight(state, course, 'Overran the airstrip', events);
    return;
  }
  if (state.y > 165) {
    state.y = 165;
    state.verticalSpeed = Math.min(0, state.verticalSpeed);
  }
  if (state.x < WORLD.left || state.x > WORLD.right) {
    crashFlight(state, course, 'Left the canyon route', events);
    return;
  }

  state.shake = Math.max(0, state.shake - dt * 2.6);
  state.flash = Math.max(0, state.flash - dt * 2.4);
  state.ringPulse = damp(state.ringPulse, 0, 4, dt);
  state.passedRingFlash = Math.max(0, state.passedRingFlash - dt * 2.2);
  const fast = clamp((state.speed - 38) / 52, 0, 1.1);
  const low = clamp(1 - clearance / 35, 0, 1) * 0.22;
  state.speedFactor = damp(state.speedFactor, fast + low + (state.throttle - 0.6) * 0.16, 3.5, dt);

  // Guidance target.
  if (state.nextRing < course.rings.length) {
    const r = course.rings[state.nextRing];
    state.activeRing = r;
    state.steerHint = wrapAngle(Math.atan2(r.x - state.x, r.z - state.z) - state.heading);
  } else {
    const targetZ = Math.max(state.z + 12, course.strip.zStart + 95);
    const tx = centerX(targetZ, course.seed);
    state.activeRing = null;
    state.steerHint = wrapAngle(Math.atan2(tx - state.x, targetZ - state.z) - state.heading);
  }
  state.prevZ = state.z;
}

function checkRings(state, course, prevZ, prevX, prevY, dt, events) {
  if (state.nextRing >= course.rings.length || state.finished) return;
  const r = course.rings[state.nextRing];
  if (prevZ < r.z && state.z >= r.z) {
    // Interpolate cross-section at the ring plane.
    const t = clamp((r.z - prevZ) / (state.z - prevZ || 1), 0, 1);
    const cx = lerp(prevX, state.x, t);
    const cy = lerp(prevY, state.y, t);
    const d = Math.hypot(cx - r.x, cy - r.y);
    if (d <= r.radius * 1.06) {
      const center = d <= r.radius * 0.36;
      const pts = RING_BASE + (center ? RING_PERFECT + 100 : 80 - clamp(Math.floor((d / r.radius) * 80), 0, 80));
      state.ringPoints.push(pts);
      state.score += pts;
      state.ringsPassed = Math.max(state.ringsPassed, state.nextRing + 1);
      state.perfects += center ? 1 : 0;
      state.nextRing++;
      state.ringPulse = 1;
      state.passedRingFlash = 1;
      state.flash = center ? 0.75 : 0.5;
      state.shake = Math.max(state.shake, center ? 0.65 : 0.42);
      events.push({ type: 'ring', center, points: pts, number: r.number, index: state.nextRing - 1 });
      if (state.nextRing === course.rings.length) {
        events.push({ type: 'allRings', message: 'All beacons cleared — land at the airstrip' });
      }
      return;
    } else {
      state.missed++;
      state.nextRing++;
      state.ringPoints.push(0);
      events.push({ type: 'ringMiss', number: r.number });
      return;
    }
  }
  if (state.z > r.z + 46) {
    state.missed++;
    state.nextRing++;
    state.ringPoints.push(0);
    events.push({ type: 'ringMiss', number: r.number });
    if (state.nextRing === course.rings.length) {
      events.push({ type: 'allRings', message: 'All beacons cleared — land at the airstrip' });
    }
  }
}

function attemptLanding(state, course, events, lateral) {
  const strip = course.strip;
  const headingError = Math.abs(wrapAngle(state.heading - strip.heading));
  const bankAbs = Math.abs(state.bank);
  const vy = state.verticalSpeed;
  const gearDown = state.gear >= 0.78;
  const centered = clamp(1 - lateral / (WORLD.stripWidth * 0.82), 0, 1);
  const alignment = clamp(1 - headingError / 0.55, 0, 1);
  const flare = clamp(1 - Math.abs(vy + 1.4) / 8.5, 0, 1);
  const wings = clamp(1 - bankAbs / 0.4, 0, 1);
  const smoothness = clamp(flare * 0.5 + wings * 0.22 + alignment * 0.16 + centered * 0.12, 0, 1);

  if (!gearDown) {
    state.landingQuality = smoothness;
    state.landingBase = 0;
    state.landingBonus = 0;
    crashFlight(state, course, 'Gear-up touchdown — belly landing', events);
    return;
  }
  if (vy < -12.5) {
    state.landingQuality = smoothness * 0.4;
    state.landingBase = 150;
    state.landingBonus = 0;
    state.score += 150;
    crashFlight(state, course, 'Hard touchdown — gear collapsed', events);
    return;
  }
  if (bankAbs > 0.42) {
    state.landingQuality = smoothness * 0.5;
    state.landingBase = 200;
    state.landingBonus = 0;
    state.score += 200;
    crashFlight(state, course, 'Wingtip struck the runway', events);
    return;
  }

  state.landingQuality = smoothness;
  state.landingBase = LANDING_BASE;
  state.landingBonus = Math.round(smoothness * LANDING_BONUS_MAX);
  state.score += LANDING_BASE + state.landingBonus;
  state.pitch = damp(state.pitch, 0.015, 8, 0.2);
  state.bank = 0;
  state.verticalSpeed = 0;
  state.y = canyonFloorAt(state.z, state.x, course.seed) + 1.72;
  state.x = centerX(state.z, course.seed) + clamp(state.x - centerX(state.z, course.seed), -WORLD.stripWidth * 0.45, WORLD.stripWidth * 0.45);
  state.finished = true;
  state.success = true;
  state.mode = 'landed';
  state.finishReason = smoothness > 0.78 ? 'Silk-smooth arrival' : smoothness > 0.5 ? 'Safe arrival' : 'Firm but safe arrival';
  state.shake = 0.75;
  state.flash = 0.45;
  events.push({ type: 'landed', smoothness });
  finishFlight(state, course, 'landed', events, true);
}

function crashFlight(state, course, reason, events) {
  if (state.finished) return;
  state.crashReason = reason;
  state.finished = true;
  state.success = false;
  state.mode = 'crashed';
  state.finishReason = reason;
  state.shake = 1.4;
  state.flash = 1;
  state.verticalSpeed = Math.min(state.verticalSpeed, -5);
  state.wallHits++;
  events.push({ type: 'crash', reason });
  finishFlight(state, course, 'crash', events, true);
}

function finishFlight(state, course, reason, events, emit = true) {
  if (state.completedEmitted && reason !== 'timeout') return;
  state.finished = true;
  state.mode = reason === 'timeout' ? 'timeout' : state.mode;
  if (reason === 'timeout') {
    state.success = false;
    state.crashReason = 'Twilight expired before delivery';
    state.finishReason = state.crashReason;
    state.mode = 'timeout';
  }
  const result = computeResult(state, course, reason);
  state.result = result;
  state.completedEmitted = true;
  if (emit && !state.finishedEmitted) {
    state.finishedEmitted = true;
    events.push({ type: 'finish', result });
  }
}

function updateWreck(state, course, dt) {
  if (state.mode === 'landed') {
    // Roll out along the runway and settle.
    const stripHeading = course.strip.heading;
    state.speed = Math.max(0, state.speed - 18 * dt);
    state.heading = damp(state.heading, stripHeading, 2.5, dt);
    state.x += Math.sin(state.heading) * state.speed * dt;
    state.z += Math.cos(state.heading) * state.speed * dt;
    state.y = canyonFloorAt(state.z, state.x, course.seed) + 1.72;
    state.bank = damp(state.bank, 0, 5, dt);
    state.pitch = damp(state.pitch, 0.02, 5, dt);
  } else if (state.mode === 'crashed' || state.mode === 'timeout') {
    state.speed = Math.max(0, state.speed - 24 * dt);
    if (state.mode === 'crashed') {
      const ground = canyonFloorAt(state.z, state.x, course.seed) + 1.2;
      state.y = Math.max(ground, state.y - 9 * dt);
      state.bank = damp(state.bank, state.bank >= 0 ? 0.6 : -0.6, 2.5, dt);
      state.pitch = damp(state.pitch, -0.22, 2.2, dt);
    }
  }
}

export function computeResult(state, course, reason) {
  const ringsCleared = state.ringPoints.filter((p) => p > 0).length;
  const ringTotal = state.ringPoints.reduce((a, b) => a + b, 0);
  const completionBonus = state.success ? 500 : 0;
  let landingPoints = 0;
  if (state.success) landingPoints = state.landingBase + state.landingBonus;
  else if (state.landingBase > 0) landingPoints = state.landingBase;
  let timeBonus = 0;
  if (state.success) {
    const pace = clamp(state.timeLeft / 26, 0, 1);
    timeBonus = Math.round(pace * 350);
  }
  const total = Math.max(0, ringTotal + landingPoints + completionBonus + timeBonus);
  const perfects = state.perfects;
  const missed = Math.max(0, course.rings.length - ringsCleared);
  const success = !!state.success;
  let grade = 'C';
  if (!success) grade = total > 4200 ? 'C' : total > 2400 ? 'D' : 'F';
  else {
    const ratio = total / 9000;
    grade = ratio > 0.84 ? 'S' : ratio > 0.73 ? 'A' : ratio > 0.6 ? 'B' : 'C';
  }
  const beaconBase = ringsCleared * RING_BASE;
  const centerBonus = perfects * RING_PERFECT;
  const precisionBonus = Math.max(0, ringTotal - beaconBase - centerBonus);
  return {
    success,
    reason,
    title: success ? 'Mail Delivered' : reason === 'timeout' ? 'Twilight Lost' : 'Flight Down',
    subtitle: success
      ? (state.landingQuality > 0.78 ? 'Silky touchdown. The canyon post office is impressed.' : state.landingQuality > 0.5 ? 'Pouch on the dock. A clean dusk delivery.' : 'The mail made it — just a little firm on the wheels.')
      : state.crashReason || 'The mail pouch is still in the canyon.',
    grade,
    total,
    ringTotal,
    ringsCleared,
    ringsTotal: course.rings.length,
    perfects,
    missed,
    landingPoints,
    landingBase: state.landingBase,
    landingBonus: state.success ? state.landingBonus : 0,
    landingQuality: state.landingQuality,
    completionBonus,
    timeBonus,
    timeLeft: state.timeLeft,
    elapsed: state.elapsed,
    breakdown: [
      { label: `Beacons cleared (${ringsCleared}/${course.rings.length} × 800)`, value: beaconBase },
      { label: `Center-hit precision (${perfects} perfect)`, value: centerBonus },
      { label: 'Ring accuracy & near-hit credit', value: precisionBonus },
      { label: success ? 'Gear-down landing' : state.landingBase ? 'Partial landing credit' : 'Gear-up / crash landing', value: landingPoints, negative: !success },
      { label: 'Route completion bonus', value: completionBonus },
      { label: 'Twilight pace bonus', value: timeBonus },
    ],
  };
}

export function createInput() {
  return {
    up: false,
    down: false,
    left: false,
    right: false,
    throttleUp: false,
    throttleDown: false,
    gearPressed: false,
    flapsPressed: false,
  };
}

export function computeChaseCamera(state, course, camera, dt, options = {}) {
  const heading = state.heading;
  const speedShake = clamp((state.speed - 55) / 55, 0, 1);
  const shakeAmt = (state.shake * 0.9 + speedShake * 0.12 + (state.stalled ? 0.32 : 0)) * (options.shake ?? 1);
  const t = state.worldTime;
  const sx = (noise1(t * 15.3, 2) * 0.6 + Math.sin(t * 26) * 0.2) * shakeAmt;
  const sy = (noise1(t * 13.7, 9) * 0.6 + Math.sin(t * 31) * 0.16) * shakeAmt;

  const dist = options.dist ?? 26.5;
  const height = options.height ?? 3.45;
  const lateral = options.lateral ?? -5.05;
  const ch = Math.cos(heading), sh = Math.sin(heading);
  // Right vector level with the horizon.
  const rx = ch, rz = -sh;
  const fx = sh, fz = ch;

  const bankFollow = options.bankFollow ?? 0.34;
  const camX = state.x - fx * dist + rx * lateral + sx * 0.4;
  const camZ = state.z - fz * dist + rz * lateral;
  const camY = state.y + height + sy * 0.28;

  // Look toward a point well ahead and slightly above; horizon stays high in frame.
  const ahead = options.ahead ?? 28;
  const lookUp = options.lookUp ?? 2.9;
  const targetX = state.x + fx * ahead + rx * 1.2;
  const targetZ = state.z + fz * ahead + rz * 1.2;
  const targetY = state.y + lookUp;

  const dx = targetX - camX, dy = targetY - camY, dz = targetZ - camZ;
  const horiz = Math.hypot(dx, dz) || 1;
  const targetYaw = Math.atan2(dx, dz);
  // Keep camera yaw close to flight heading so banking does not swing the horizon wildly.
  const yaw = options.fixedYaw ? options.fixedYaw : Math.atan2(
    Math.sin(heading) * 0.9 + Math.sin(targetYaw) * 0.1,
    Math.cos(heading) * 0.9 + Math.cos(targetYaw) * 0.1,
  );
  const targetPitch = options.forcePitch ?? clamp(Math.atan2(dy, horiz) - 0.012, -0.22, 0.09);

  camera.x = camX;
  camera.y = camY;
  camera.z = camZ;
  camera.yaw = dt > 0 ? damp(camera.yaw, yaw, 5.5, dt) : yaw;
  camera.pitch = dt > 0 ? damp(camera.pitch, targetPitch, 4.2, dt) : targetPitch;
  camera.roll = dt > 0 ? damp(camera.roll, state.bank * bankFollow, 4.5, dt) : state.bank * bankFollow;
  camera.fov = options.fov ?? 1.05;
  camera.updateBasis();
  return camera;
}

export function computeTitleCamera(course, camera, time, viewport) {
  const seed = course.seed;
  const baseYaw = 0.012 * Math.sin(time * 0.08) - 0.03;
  camera.x = centerX(-22, seed) - 11 + 2.6 * Math.sin(time * 0.12);
  camera.y = 29.5 + 1.0 * Math.sin(time * 0.17);
  camera.z = -27 + 1.5 * Math.sin(time * 0.09);
  camera.yaw = baseYaw;
  camera.pitch = -0.035 + 0.005 * Math.sin(time * 0.13);
  camera.roll = 0.012 + 0.006 * Math.sin(time * 0.11);
  camera.updateBasis();
  return camera;
}

export function computeTitlePlane(course, time) {
  const seed = course.seed;
  const z = 21 + 15 * Math.sin(time * 0.1);
  return {
    x: centerX(z, seed) - 1.0 + 4 * Math.sin(time * 0.13),
    y: 22.4 + 1.3 * Math.sin(time * 0.17 + 0.5),
    z,
    heading: Math.atan2(centerX(z + 60, seed) - centerX(z, seed), 60) + 0.25,
    pitch: -0.03 + 0.014 * Math.sin(time * 0.4),
    bank: -0.33 + 0.09 * Math.sin(time * 0.24),
    throttle: 0.72,
    speed: 72,
    gear: 0,
    gearTarget: 0,
    flaps: 0,
    worldTime: time,
    shake: 0,
    stalled: false,
  };
}
