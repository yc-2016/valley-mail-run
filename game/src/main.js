import {
  AIRSTRIP,
  VALLEY,
  clamp,
  distanceToRiver,
  riverCenterX,
  riverWidth,
  terrainHeight,
  worldToMinimap,
} from './world.js';
import { buildWorld } from './world.js';
import {
  createMission,
  evaluateLanding,
  failMission,
  getNavigationTarget,
  landingRangeHint,
  navigationInfo,
  totalScore,
  tryPassRing,
  updateMissionClock,
} from './missions.js';
import {
  createPlane,
  cycleFlaps,
  resetPlaneForStart,
  syncPlanePhysicsFromState,
  toggleGear,
  updatePlane,
} from './plane.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createRenderer } from './render.js';
import { hitButton, renderHud } from './hud.js';

const FIXED_STEP = 1 / 60;
const params = new URLSearchParams(window.location.search);
const shot = params.get('shot') || '';
const seed = Number.parseInt(params.get('seed') || '4242', 10) || 4242;

const COLORS = {
  sky: '#142f43',
  cream: '#f8ecd2',
  gold: '#ffd082',
  mint: '#8bf0c7',
  ember: '#ff896d',
};

const canvas = document.getElementById('flight-canvas');
const screenReader = document.getElementById('screen-reader');
const world = buildWorld(seed);
const plane = createPlane();
const mission = createMission();
const audio = createAudio();
const renderer = createRenderer(canvas, world);

const sim = {
  mode: 'title',
  time: 0,
  accum: 0,
  paused: false,
  shot,
  seed,
  muted: false,
  hoveredButton: null,
  banner: null,
  lastScore: 0,
  landingCheer: 0,
  crashShake: 0,
  uiButtons: [],
  events: [],
  controls: { climb: 0, roll: 0, throttle: 0 },
};

let rendererButtons = [];
const input = createInput(canvas, {
  onAction: handleAction,
  onClick: handleCanvasClick,
});

function announce(message) {
  if (!screenReader) return;
  screenReader.textContent = '';
  window.setTimeout(() => { screenReader.textContent = message; }, 10);
}

function setBanner(title, subtitle, tone = 'good', duration = 2.1) {
  sim.banner = {
    title,
    subtitle,
    tone,
    started: sim.time,
    until: sim.time + duration,
  };
}

function resetMissionState() {
  const fresh = createMission();
  Object.assign(mission, fresh);
  mission.eventQueue = [];
  mission.landing = { smoothness: 0, sinkRate: 0, centerOffset: 0, speed: 0 };
}

function resetAll() {
  resetPlaneForStart(plane);
  resetMissionState();
  sim.time = 0;
  sim.accum = 0;
  sim.banner = null;
  sim.lastScore = 0;
  sim.nextWarningBleep = 0;
  sim.paused = false;
  sim.landingCheer = 0;
  sim.crashShake = 0;
  sim.resultHold = 0;
  sim.events = [];
  sim.controls = { climb: 0, roll: 0, throttle: 0 };
  sim.manualControls = false;
  input.clear();
}

function setMode(mode) {
  sim.mode = mode;
  sim.paused = mode === 'paused';
  if (mode === 'title') {
    resetAll();
    sim.mode = 'title';
  } else if (mode === 'playing' || mode === 'paused') {
    if (mode === 'paused') sim.paused = true;
    else sim.paused = false;
  }
  if (mode !== 'paused') sim.paused = false;
}

function start() {
  resetAll();
  sim.mode = 'playing';
  sim.paused = false;
  audio.start();
  audio.uiClick();
  setBanner('MAIL RUN LIVE', 'Clear the ten beacons, then land on Golden Valley Strip', 'good', 2.6);
  announce('Flight started. Ten beacons ahead. W nose down, S climb, A D bank, G gear.');
  return publicApi;
}

function returnToTitle() {
  resetAll();
  sim.mode = 'title';
  announce('Title screen. Press Enter or click Start Delivery.');
}

function restart() {
  return start();
}

function pauseOrResume() {
  if (sim.mode === 'playing') {
    setMode('paused');
    audio.uiClick();
    announce('Flight paused.');
  } else if (sim.mode === 'paused') {
    setMode('playing');
    audio.uiClick();
    announce('Flight resumed.');
  }
}

function handleAction(action) {
  if (action === 'mute') {
    sim.muted = audio.toggleMute();
    audio.uiClick();
    return;
  }
  if (action === 'pause') {
    if (sim.mode === 'playing' || sim.mode === 'paused') pauseOrResume();
    else if (sim.mode === 'success' || sim.mode === 'crash') returnToTitle();
    return;
  }
  if (action === 'enter') {
    audio.start();
    if (sim.mode === 'title' || sim.mode === 'success' || sim.mode === 'crash') start();
    else if (sim.mode === 'paused') pauseOrResume();
    return;
  }
  if (action === 'restart') {
    return;
  }
  if (sim.mode !== 'playing' && sim.mode !== 'paused') return;
  if (action === 'gear') {
    if (toggleGear(plane)) {
      audio.uiClick();
      setBanner(plane.gearDown ? 'GEAR DOWN' : 'GEAR UP', plane.gearDown ? 'Ready for landing' : 'Clean configuration', 'good', 1.3);
      announce(plane.gearDown ? 'Landing gear down.' : 'Landing gear up.');
    }
  } else if (action === 'flaps') {
    const stage = cycleFlaps(plane);
    audio.uiClick();
    const names = ['Flaps up', 'Flaps half', 'Flaps full'];
    setBanner(names[stage].toUpperCase(), stage === 0 ? 'Clean wing' : 'More lift · lower stall speed', 'good', 1.25);
    announce(names[stage]);
  }
}

function handleCanvasClick(x, y, phase) {
  if (phase !== 'down') return false;
  const button = hitButton({ buttons: sim.uiButtons }, x, y);
  if (!button) return false;
  audio.uiClick();
  if (button === 'start' || button === 'restart') start();
  else if (button === 'title') returnToTitle();
  else if (button === 'resume') {
    if (sim.mode === 'paused') pauseOrResume();
  }
  return true;
}

function applyShotState(shotName) {
  resetAll();
  const normalized = (shotName || 'title').toLowerCase();
  if (normalized === 'play') {
    sim.mode = 'playing';
    plane.x = riverCenterX(510) + 2;
    plane.y = 56;
    plane.z = 510;
    plane.heading = 0.018;
    plane.pitch = 0.03;
    plane.bank = -0.05;
    plane.throttle = 0.64;
    plane.airspeed = 88;
    plane.gearDown = true;
    mission.elapsed = 13.4;
    mission.breakdown.ringBase = 1000;
    mission.breakdown.centerBonus = 388;
    mission.breakdown.lowBonus = 200;
    mission.breakdown.speedBonus = 0;
    mission.completed = 1;
    mission.rings[0].completed = true;
    mission.rings[0].grade = 'BULLSEYE';
    mission.rings[0].points = 1588;
    mission.activeIndex = 1;
    syncPlanePhysicsFromState(plane);
    sim.time = 7.5;
  } else if (normalized === 'rings') {
    sim.mode = 'playing';
    const ring = mission.rings[3];
    const heading = -0.115;
    plane.x = ring.x - Math.sin(heading) * 88;
    plane.y = ring.y + 4.2;
    plane.z = ring.z - Math.cos(heading) * 88;
    plane.heading = heading;
    plane.pitch = 0.045;
    plane.bank = 0.34;
    plane.throttle = 0.76;
    plane.airspeed = 104;
    plane.gearDown = false;
    mission.elapsed = 39.8;
    for (let i = 0; i < 3; i++) {
      mission.rings[i].completed = true;
      mission.rings[i].grade = i === 1 ? 'CLEAN' : 'BULLSEYE';
      mission.rings[i].points = i === 1 ? 1392 : 1618;
    }
    mission.completed = 3;
    mission.activeIndex = 3;
    mission.breakdown.ringBase = 3000;
    mission.breakdown.centerBonus = 948;
    mission.breakdown.lowBonus = 600;
    mission.breakdown.speedBonus = 120;
    syncPlanePhysicsFromState(plane);
    sim.time = 13.8;
    renderer.configureCamera(plane, sim.time, { mode: 'flying', instant: true });
  } else if (normalized === 'landing') {
    sim.mode = 'playing';
    plane.x = AIRSTRIP.x - 4;
    plane.y = 30;
    plane.z = 4910;
    plane.heading = 0.012;
    plane.pitch = -0.085;
    plane.bank = 0.025;
    plane.throttle = 0.32;
    plane.airspeed = 67;
    plane.gearDown = true;
    plane.flapsStage = 2;
    mission.elapsed = 97.6;
    mission.phase = 'landing';
    mission.completed = mission.rings.length;
    mission.activeIndex = mission.rings.length;
    mission.breakdown.ringBase = 10000;
    mission.breakdown.centerBonus = 4470;
    mission.breakdown.lowBonus = 2000;
    mission.breakdown.speedBonus = 860;
    for (const ring of mission.rings) {
      ring.completed = true;
      ring.grade = 'BULLSEYE';
      ring.points = 1733;
    }
    syncPlanePhysicsFromState(plane);
    sim.time = 22.4;
    sim.manualControls = true;
    sim.controls = { climb: -0.25, roll: 0, throttle: 0 };
    renderer.configureCamera(plane, sim.time, { mode: 'flying', instant: true });
  } else {
    sim.mode = 'title';
    plane.x = 16;
    plane.y = 58;
    plane.z = 40;
    plane.heading = 0.02;
    plane.pitch = 0.045;
    plane.bank = -0.11;
    plane.gearDown = true;
    plane.throttle = 0.62;
    plane.airspeed = 88;
    syncPlanePhysicsFromState(plane);
    sim.time = 4.2;
  }
  if (normalized !== 'title') resetPlaneVisualAfterShot();
  sim.mode = normalized === 'title' ? 'title' : sim.mode;
}

function resetPlaneVisualAfterShot() {
  plane.gear = plane.gearDown ? 1 : 0;
  plane.flaps = plane.flapsStage * 0.5;
  plane.propAngle = 0.35;
  plane.propRpm = 1200 + plane.throttle * 600;
}

function computeNavigation() {
  return navigationInfo(mission, plane);
}

function update(dt) {
  sim.time += dt;
  if (sim.mode !== 'playing' && sim.mode !== 'paused') {
    audio.update({ throttle: 0, speed: 0, stall: 0, active: false, muted: sim.muted });
    return;
  }
  if (sim.paused) {
    audio.update({ throttle: plane.throttle * 0.3, speed: plane.airspeed * 0.4, stall: 0, active: true, muted: sim.muted });
    return;
  }
  const manual = sim.manualControls;
  const controls = manual
    ? { climb: sim.controls.climb, roll: sim.controls.roll, throttle: sim.controls.throttle }
    : input.getControls(sim.mode, renderer.view.width);
  sim.controls = controls;
  if (controls.restart) {
    start();
    return;
  }

  const previous = { x: plane.x, y: plane.y, z: plane.z, heading: plane.heading };
  updatePlane(plane, controls, dt, sim.time);
  updateMissionClock(mission, dt);
  sim.events = [];

  if (!mission.result) {
    const passed = tryPassRing(mission, plane, previous, sim.events);
    if (passed) {
      audio.ringChime(passed.grade);
      setBanner(
        `BEACON ${String(passed.id).padStart(2, '0')}  ·  ${passed.grade}`,
        `+${passed.points.toLocaleString('en-US')} pts  ·  ${mission.activeIndex < mission.rings.length ? 'Next beacon tracking' : 'All mail collected — land at Golden Valley Strip'}`,
        'good',
        2.25,
      );
      announce(`Beacon ${passed.id} passed. ${passed.points} points.`);
    }

    if (mission.phase === 'landing') {
      const landed = evaluateLanding(mission, plane, sim.events);
      if (landed && mission.result === 'success') {
        plane.grounded = true;
        plane.airspeed = Math.max(0, plane.airspeed * 0.72);
        sim.lastScore = totalScore(mission);
        audio.landingThud(clamp((mission.landing.sinkRate || 0) / 8, 0.1, 1));
        audio.successJingle();
        setBanner('MAIL DELIVERED!', `Touchdown finesse ${mission.landing.smoothness}%  ·  landing bonus +${mission.breakdown.landingBonus}`, 'good', 2.6);
        announce(`Mail delivered. Final score ${sim.lastScore}.`);
      } else if (landed && mission.result === 'crash') {
        plane.engineDead = true;
        sim.crashShake = 0.6;
        audio.crashSound();
        setBanner('HARD LANDING', mission.crashReason, 'alert', 2.4);
        announce(`Crash. ${mission.crashReason}`);
      }
    }

    if (!mission.result && plane.touchedGround) {
      if (mission.phase === 'landing' && Math.abs(plane.x - AIRSTRIP.x) <= AIRSTRIP.halfWidth + 4 && Math.abs(plane.z - AIRSTRIP.z) <= AIRSTRIP.halfLength) {
        if (!plane.gearDown) {
          failMission(mission, 'Gear-up touchdown on the valley strip', sim.events);
        } else if (plane.touchdownVy < -14) {
          failMission(mission, 'Impact too steep — ease down and flare', sim.events);
        }
      } else if (plane.touchedGround && plane.touchdownVy < -5.2) {
        failMission(mission, 'Crashed into the valley floor', sim.events);
      }
      if (mission.result === 'crash') {
        plane.engineDead = true;
        sim.crashShake = 0.6;
        audio.crashSound();
        setBanner('MAIL RUN DOWN', mission.crashReason, 'alert', 2.4);
        announce(`Crash. ${mission.crashReason}`);
      }
    }

    if (!mission.result && Math.abs(plane.bank) > 1.12) {
      failMission(mission, 'Lost control in an over-banked turn', sim.events);
      sim.crashShake = 0.6;
      audio.crashSound();
    }

    if (!mission.result && !Number.isFinite(plane.x + plane.y + plane.z)) {
      failMission(mission, 'Flight instruments lost orientation', sim.events);
    }
  }

  const warningActive = plane.stallWarning && !plane.grounded && !mission.result;
  if (warningActive) {
    if (sim.time >= (sim.nextWarningBleep || 0)) {
      audio.warningBeep(mission.phase === 'landing');
      sim.nextWarningBleep = sim.time + 0.52;
    }
  } else if (mission.phase === 'landing' && !plane.gearDown && !mission.result) {
    if (sim.time >= (sim.nextWarningBleep || 0)) {
      audio.warningBeep(true);
      sim.nextWarningBleep = sim.time + 0.9;
    }
  } else {
    sim.nextWarningBleep = sim.time;
  }

  audio.update({
    throttle: plane.throttle,
    speed: plane.airspeed,
    stall: plane.stallSeverity,
    active: sim.mode === 'playing' && !mission.result,
    muted: sim.muted,
  });

  if (sim.banner && sim.time > sim.banner.until) sim.banner = null;
  if (sim.crashShake > 0) sim.crashShake = Math.max(0, sim.crashShake - dt * 1.8);
  if (sim.mode === 'success' || sim.mode === 'crash') {
    if (plane.grounded) plane.touchdownTime += dt;
  }
  if (mission.result && sim.mode === 'playing') {
    sim.resultHold = (sim.resultHold || 0) + dt;
    if (sim.resultHold > 1.35) {
      sim.mode = mission.result === 'success' ? 'success' : 'crash';
      sim.resultHold = 0;
      sim.paused = false;
      setBanner(
        mission.result === 'success' ? 'MAIL DELIVERED' : 'MAIL RUN DOWN',
        mission.result === 'success' ? 'Contract complete — review your run' : mission.crashReason,
        mission.result === 'success' ? 'good' : 'alert',
        2.2,
      );
    }
  }
}

function buildHudState() {
  const nav = computeNavigation();
  return {
    mode: sim.mode,
    time: sim.time,
    muted: sim.muted,
    hoveredButton: sim.hoveredButton,
    banner: sim.banner,
    plane,
    mission,
    nav,
    compact: renderer.view.width < 1050 || renderer.view.height < 660,
  };
}

function render() {
  renderer.resize(false);
  const view = renderer.view;
  const mode = sim.mode === 'title' ? 'title' : 'flying';
  renderer.render({ plane, mission, time: sim.time, mode });
  const hudState = buildHudState();
  const layout = renderHud(renderer.ctx, view, hudState);
  rendererButtons = layout && layout.buttons ? layout.buttons : [];
  sim.uiButtons = rendererButtons;
}

function updateHover() {
  if (input.state.pointerDown || sim.mode === 'playing') {
    if (sim.hoveredButton) sim.hoveredButton = null;
    return;
  }
  const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null;
  if (!rect) return;
  const cssX = input.state.pointerX;
  const cssY = input.state.pointerY;
  const found = hitButton({ buttons: sim.uiButtons }, cssX, cssY);
  sim.hoveredButton = found || null;
  canvas.style.cursor = found ? 'pointer' : 'default';
}

window.addEventListener('pointermove', (event) => {
  if (!canvas.getBoundingClientRect) return;
  const rect = canvas.getBoundingClientRect();
  const cssW = canvas.clientWidth || rect.width || 1;
  const cssH = canvas.clientHeight || rect.height || 1;
  input.state.pointerX = (event.clientX - rect.left) * (cssW / Math.max(1, rect.width));
  input.state.pointerY = (event.clientY - rect.top) * (cssH / Math.max(1, rect.height));
  updateHover();
});

window.addEventListener('resize', () => {
  renderer.resize(true);
  render();
});

audio.attachGestureListeners(window);

let lastFrame = performance.now();
let rafId = 0;
let autoRunning = true;

function frame(now) {
  autoRunning = true;
  const rawDt = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  if (sim.mode !== 'title' && sim.mode !== 'paused') {
    sim.accum += rawDt;
    let steps = 0;
    while (sim.accum >= FIXED_STEP && steps < 6) {
      update(FIXED_STEP);
      sim.accum -= FIXED_STEP;
      steps += 1;
    }
  } else {
    sim.time += rawDt;
    sim.accum = 0;
    if (sim.mode === 'title') audio.update({ throttle: 0, speed: 0, stall: 0, active: false, muted: sim.muted });
  }
  updateHover();
  render();
  rafId = window.requestAnimationFrame(frame);
}

const publicApi = {
  start,
  restart,
  update,
  pause: pauseOrResume,
  title: returnToTitle,
  setMode,
  step(dtSeconds = 1 / 60) {
    autoRunning = false;
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    const total = Math.max(0, Number(dtSeconds) || 0);
    let remaining = total;
    while (remaining > 1e-7) {
      const chunk = Math.min(FIXED_STEP, remaining);
      update(chunk);
      remaining -= chunk;
    }
    if (sim.mode !== 'title' && sim.mode !== 'paused') {
      audio.update({
        throttle: plane.throttle,
        speed: plane.airspeed,
        stall: plane.stallSeverity,
        active: sim.mode === 'playing' && !mission.result,
        muted: sim.muted,
      });
    }
    return publicApi.getState();
  },
  render() {
    renderer.resize(false);
    render();
    return publicApi.getState();
  },
  getState() {
    const nav = computeNavigation();
    return {
      mode: sim.mode,
      paused: sim.paused,
      shot: sim.shot,
      seed: sim.seed,
      time: sim.time,
      elapsed: mission.elapsed,
      plane: { ...plane },
      mission: {
        phase: mission.phase,
        result: mission.result,
        activeIndex: mission.activeIndex,
        completed: mission.completed,
        landed: mission.landed,
        crashReason: mission.crashReason,
        elapsed: mission.elapsed,
        rings: mission.rings.map((ring) => ({ id: ring.id, x: ring.x, y: ring.y, z: ring.z, completed: ring.completed, points: ring.points, grade: ring.grade })),
        breakdown: { ...mission.breakdown },
        landing: { ...mission.landing },
      },
      nav: {
        kind: nav.kind,
        id: nav.id,
        distance: nav.distance,
        bearing: nav.bearing,
        relativeBearing: nav.relativeBearing,
        directionLabel: nav.directionLabel,
        x: nav.x,
        y: nav.y,
        z: nav.z,
      },
      score: totalScore(mission),
      muted: sim.muted,
      banner: sim.banner ? { ...sim.banner } : null,
      world: {
        seed: world.seed,
        fields: world.fields.length,
        trees: world.trees.length,
        buildings: world.buildings.length,
        clouds: world.clouds.length,
        riverName: 'Marrow River',
        valleyName: VALLEY.name,
        airstrip: { ...AIRSTRIP },
      },
      view: { width: renderer.view.width, height: renderer.view.height, dpr: renderer.view.dpr },
    };
  },
  state: null,
  world,
  canvas,
  renderer,
  input,
  audio,
  plane,
  mission,
  sim,
  setControls(controls = {}) {
    sim.manualControls = true;
    sim.controls = {
      climb: clamp(Number(controls.climb) || 0, -1, 1),
      roll: clamp(Number(controls.roll) || 0, -1, 1),
      throttle: clamp(Number(controls.throttle) || 0, -1, 1),
    };
    return sim.controls;
  },
  teleport(x, y, z, heading = 0) {
    plane.x = Number(x) || 0;
    plane.y = Number(y) || 0;
    plane.z = Number(z) || 0;
    plane.heading = Number(heading) || 0;
    syncPlanePhysicsFromState(plane);
    return publicApi.getState();
  },
  teleportToRing(index = 0, offset = {}) {
    const ring = mission.rings[clamp(index, 0, mission.rings.length - 1)];
    plane.x = ring.x + (offset.x || 0);
    plane.y = ring.y + (offset.y || 0);
    plane.z = ring.z - 55 + (offset.z || 0);
    plane.heading = 0.01;
    plane.bank = 0;
    plane.pitch = 0.02;
    syncPlanePhysicsFromState(plane);
    return publicApi.getState();
  },
  setTime(seconds) {
    sim.time = Number(seconds) || 0;
    return sim.time;
  },
};

applyShotState(shot || 'title');
sim.state = publicApi.getState();

Object.defineProperty(window, '__valleyMailRun', {
  value: publicApi,
  configurable: true,
  writable: false,
});

if (shot) {
  window.requestAnimationFrame(() => {
    renderer.resize(true);
    render();
  });
}

render();
lastFrame = performance.now();
rafId = window.requestAnimationFrame(frame);

if (shot === 'title' || !shot) {
  announce('Valley Mail Run title screen. Press Enter or click Start Delivery to begin.');
}

export { publicApi as game, publicApi };
