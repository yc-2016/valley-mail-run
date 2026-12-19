import {
  AIRSTRIP,
  clamp,
  damp,
  terrainHeight,
} from './world.js';

export function createPlane() {
  return {
    x: 0,
    y: 52,
    z: 40,
    heading: 0,
    pitch: 0.025,
    bank: 0,
    airspeed: 88,
    throttle: 0.62,
    vy: 0,
    yawRate: 0,
    gearDown: true,
    gear: 1,
    flapsStage: 0,
    flaps: 0,
    stallWarning: false,
    stallSeverity: 0,
    touchedGround: false,
    touchdownVy: 0,
    grounded: false,
    propAngle: 0,
    propRpm: 1500,
    throttleInput: 0,
    controlPitch: 0,
    controlRoll: 0,
    distanceFlown: 0,
    touchdownTime: 0,
    engineDead: false,
  };
}

export function resetPlaneForStart(plane) {
  const fresh = createPlane();
  Object.assign(plane, fresh);
  return plane;
}

export function toggleGear(plane) {
  if (plane.grounded) return false;
  plane.gearDown = !plane.gearDown;
  return true;
}

export function cycleFlaps(plane) {
  plane.flapsStage = (plane.flapsStage + 1) % 3;
  return plane.flapsStage;
}

export function stallSpeedFor(plane) {
  return 46 - plane.flaps * 10;
}

export function updatePlane(plane, control, dt, time) {
  if (!(dt > 0)) return;
  plane.touchedGround = false;
  plane.touchdownVy = 0;

  const climbInput = clamp((control.climb || 0), -1, 1);
  const rollInput = clamp((control.roll || 0), -1, 1);
  plane.controlPitch = damp(plane.controlPitch, climbInput, 8, dt);
  plane.controlRoll = damp(plane.controlRoll, rollInput, 8, dt);

  if (plane.grounded) {
    plane.throttle = damp(plane.throttle, 0, 2.4, dt);
    plane.airspeed = damp(plane.airspeed, 0, 1.25, dt);
    plane.bank = damp(plane.bank, 0, 5, dt);
    plane.pitch = damp(plane.pitch, 0, 4, dt);
    plane.heading = damp(plane.heading, 0, 2.2, dt);
    plane.gear = damp(plane.gear, plane.gearDown ? 1 : 0, 5, dt);
    plane.flaps = damp(plane.flaps, plane.flapsStage * 0.5, 3.8, dt);
    plane.vy = 0;
    plane.stallWarning = false;
    plane.stallSeverity = 0;
    plane.propAngle += Math.max(0.4, plane.throttle * 2 + 0.6) * dt * 14;
    plane.propRpm = 500;
    plane.touchdownTime += dt;
    const forward = plane.airspeed * dt;
    plane.x += Math.sin(plane.heading) * forward;
    plane.z += Math.cos(plane.heading) * forward;
    plane.y = AIRSTRIP.elevation + 2.15;
    plane.distanceFlown += forward;
    return;
  }

  plane.throttle = clamp(plane.throttle + (control.throttle || 0) * 0.52 * dt, 0, 1);
  const flapDrag = plane.flaps * 10;
  const targetSpeed = 25 + plane.throttle * 112 - flapDrag - (plane.bank > 0.5 ? 3 : 0);
  const pitchSpeedEffect = Math.sin(plane.pitch) * 26;
  const speedError = targetSpeed - plane.airspeed - pitchSpeedEffect;
  plane.airspeed = clamp(plane.airspeed + speedError * 0.55 * dt, 20, 148);

  const stallSpeed = stallSpeedFor(plane);
  const stallRatio = clamp((stallSpeed - plane.airspeed) / 14, 0, 1);
  plane.stallSeverity = stallRatio;
  plane.stallWarning = plane.airspeed < stallSpeed + 4 && !plane.grounded;
  const controlAuthority = 1 - stallRatio * 0.55;

  let pitchTarget = climbInput * 0.34 * controlAuthority;
  pitchTarget -= stallRatio * 0.16;
  plane.pitch = damp(plane.pitch, pitchTarget, 2.5, dt);
  plane.pitch = clamp(plane.pitch, -0.48, 0.48);

  const bankTarget = rollInput * 0.6 * (1 - stallRatio * 0.4);
  plane.bank = damp(plane.bank, bankTarget, 3.9, dt);
  plane.bank = clamp(plane.bank, -0.72, 0.72);

  const liftFactor = clamp((plane.airspeed - 24) / 24, 0.2, 1.08);
  const stallSink = stallRatio * 15;
  plane.vy = Math.sin(plane.pitch) * plane.airspeed * 0.62 * liftFactor - stallSink;

  const turnRate = 0.44 * Math.sin(plane.bank * 1.42) * clamp(plane.airspeed / 72, 0.45, 1.28) * controlAuthority;
  plane.yawRate = damp(plane.yawRate, turnRate, 4.5, dt);
  plane.heading += plane.yawRate * dt;

  const prevX = plane.x;
  const prevY = plane.y;
  const prevZ = plane.z;
  const forwardSpeed = plane.airspeed * Math.cos(plane.pitch);
  plane.x += Math.sin(plane.heading) * forwardSpeed * dt;
  plane.z += Math.cos(plane.heading) * forwardSpeed * dt;
  plane.y += plane.vy * dt;
  plane.distanceFlown += Math.hypot(plane.x - prevX, plane.y - prevY, plane.z - prevZ);

  plane.gear = damp(plane.gear, plane.gearDown ? 1 : 0, 4.2, dt);
  plane.flaps = damp(plane.flaps, plane.flapsStage * 0.5, 3.8, dt);

  const rpmFactor = 0.32 + plane.throttle * 0.68 + Math.max(0, plane.vy) * 0.012;
  plane.propRpm = 520 + rpmFactor * 1900;
  plane.propAngle += (plane.propRpm / 60) * Math.PI * 2 * 0.13 * dt;

  const ground = terrainHeight(plane.x, plane.z) + 3.0;
  if (plane.y <= ground) {
    plane.touchdownVy = plane.vy;
    plane.y = ground;
    plane.touchedGround = true;
    plane.vy = 0;
  }

  plane.x = clamp(plane.x, -1450, 1450);
  plane.z = clamp(plane.z, -240, 6900);
  plane.y = clamp(plane.y, -10, 480);
}

export function syncPlanePhysicsFromState(plane) {
  plane.vy = Math.sin(plane.pitch) * plane.airspeed * 0.62;
  const liftFactor = clamp((plane.airspeed - 24) / 24, 0.2, 1.08);
  plane.vy *= liftFactor;
  plane.gear = plane.gearDown ? 1 : 0;
  plane.flaps = plane.flapsStage * 0.5;
  plane.propRpm = 520 + (0.32 + plane.throttle * 0.68) * 1900;
  return plane;
}
