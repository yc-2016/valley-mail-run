import { clamp, padScore, fmtTime, wrapAngle } from './math.js';
import { generateCourse, centerX, canyonFloorAt } from './terrain.js';
import { Camera } from './project.js';
import { WorldRenderer } from './world.js';
import { PlaneRenderer } from './plane.js';
import {
  createFlightState, placeAtStart, setupPlayState, updateFlight, computeChaseCamera, computeTitleCamera,
  computeTitlePlane, createInput,
} from './flight.js';
import { AudioEngine } from './audio.js';

const params = new URLSearchParams(location.search);
const shotParam = params.get('shot');
const shot = ['title', 'play', 'rings', 'landing'].includes(shotParam) ? shotParam : null;
const rawSeed = Number(params.get('seed'));
const seed = Number.isFinite(rawSeed) && rawSeed > 0 ? Math.floor(rawSeed) : 3;

const $ = (id) => document.getElementById(id);
const canvas = $('gameCanvas');
const ctx = canvas.getContext('2d', { alpha: false });
const els = {
  root: $('gameRoot'),
  title: $('titleScreen'),
  pause: $('pauseScreen'),
  end: $('endScreen'),
  hud: $('hud'),
  startButton: $('startButton'),
  bestTitle: $('bestScoreTitle'),
  resumeButton: $('resumeButton'),
  restartFromPause: $('restartFromPause'),
  endRestart: $('endRestart'),
  endKicker: $('endKicker'),
  endTitle: $('endTitle'),
  endSubtitle: $('endSubtitle'),
  endGrade: $('endGrade'),
  endStats: $('endStats'),
  endBreakdown: $('endBreakdown'),
  endTotal: $('endTotal'),
  endBest: $('endBest'),
  hudScore: $('hudScore'),
  hudRingCount: $('hudRingCount'),
  ringPips: $('ringPips'),
  hudTimer: $('hudTimer'),
  hudSpeedTag: $('hudSpeedTag'),
  guide: $('guide'),
  guideArrow: $('guideArrow'),
  guideText: $('guideText'),
  guideDist: $('guideDist'),
  hazard: $('hazard'),
  toast: $('toast'),
  hudHint: $('hudHint'),
  instSpeed: $('instSpeed'),
  instAlt: $('instAlt'),
  instHdg: $('instHdg'),
  instThrottle: $('instThrottle'),
  instThrottleText: $('instThrottleText'),
  instGear: $('instGear'),
  instFlaps: $('instFlaps'),
};

const course = generateCourse(seed);
const state = createFlightState(course);
state.nextRing = 1;
const camera = new Camera();
const audio = new AudioEngine();
const input = createInput();
const world = new WorldRenderer(ctx, canvas, seed, course);
const plane = new PlaneRenderer(ctx);

let appMode = 'title';
let gameTime = 0;
let lastFrame = 0;
let viewportW = 1, viewportH = 1, dpr = 1;
let endTimer = 0;
let toastTimer = 0;
let savedBest = 0;
let frameCount = 0;
let activeShot = shot;
const emptyInput = createInput();

try {
  savedBest = Number(localStorage.getItem('canyonMailRunBest') || 0) || 0;
} catch (_) { savedBest = 0; }
updateBestTitle();

// Build HUD pips.
const pips = [];
for (let i = 0; i < course.rings.length; i++) {
  const el = document.createElement('span');
  el.className = 'pip';
  els.ringPips.appendChild(el);
  pips.push(el);
}

function updateBestTitle() {
  els.bestTitle.textContent = savedBest > 0 ? `${padScore(savedBest)} pts` : '—';
}

function resize() {
  viewportW = Math.max(320, window.innerWidth || 1600);
  viewportH = Math.max(240, window.innerHeight || 900);
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(viewportW * dpr);
  canvas.height = Math.round(viewportH * dpr);
  canvas.style.width = `${viewportW}px`;
  canvas.style.height = `${viewportH}px`;
  camera.setViewport(viewportW, viewportH);
}

function showEl(el, on) {
  if (on) el.removeAttribute('hidden');
  else el.setAttribute('hidden', '');
}

function configureShot() {
  resize();
  activeShot = shot;
  if (activeShot === 'title') {
    appMode = 'title';
    state.nextRing = 1;
    showEl(els.title, true);
    showEl(els.pause, false);
    showEl(els.end, false);
    showEl(els.hud, false);
    gameTime = 8.2;
  } else if (activeShot) {
    setupPlayState(state, course, activeShot);
    appMode = 'play';
    shotFrozen = true;
    showEl(els.title, false);
    showEl(els.pause, false);
    showEl(els.end, false);
    showEl(els.hud, true);
    gameTime = activeShot === 'play' ? 18.4 : activeShot === 'rings' ? 44.3 : 86.2;
    configureShotCamera(0);
    updateHud();
  } else {
    appMode = 'title';
    state.nextRing = 1;
  }
}

let shotFrozen = false;
let demoMode = !!shot;
let shotTime = 0;

function configureShotCamera(dt) {
  if (activeShot === 'play') {
    computeChaseCamera(state, course, camera, dt, { dist: 25.5, height: 3.0, lateral: -5.2, ahead: 30, lookUp: 2.4, bankFollow: 0.34, forcePitch: -0.055 });
  } else if (activeShot === 'rings') {
    computeChaseCamera(state, course, camera, dt, { dist: 24.5, height: 3.1, lateral: -5.6, ahead: 26, lookUp: 2.8, bankFollow: 0.36, forcePitch: -0.04 });
  } else if (activeShot === 'landing') {
    computeChaseCamera(state, course, camera, dt, { dist: 27, height: 4.1, lateral: -5.4, ahead: 36, lookUp: 4.6, bankFollow: 0.3, forcePitch: -0.025 });
  }
}

function beginPlay(fromRestart = false) {
  audio.unlock().then(() => audio.click());
  placeAtStart(state, course);
  state.nextRing = 0;
  state.worldTime = 0;
  state.passedRingFlash = 0;
  activeShot = null;
  appMode = 'play';
  shotFrozen = false;
  demoMode = false;
  shotTime = 0;
  endTimer = 0;
  toastTimer = 0;
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  held.clear();
  syncKeys();
  showEl(els.title, false);
  showEl(els.pause, false);
  showEl(els.end, false);
  showEl(els.hud, true);
  showEl(els.hazard, false);
  showEl(els.toast, false);
  pointerDown = false;
  input.up = input.down = input.left = input.right = false;
  input.throttleUp = input.throttleDown = false;
  input.gearPressed = input.flapsPressed = false;
  computeChaseCamera(state, course, camera, 0, {});
  updateHud();
  if (!fromRestart) {
    pushToast('Lift-off · Follow the glowing beacons', false, 2.2);
  }
}

function togglePause(force) {
  if (appMode !== 'play' && appMode !== 'paused') return;
  if (shotFrozen) return;
  const wantPause = typeof force === 'boolean' ? force : appMode === 'play';
  if (wantPause && appMode === 'play') {
    appMode = 'paused';
    showEl(els.pause, true);
    audio.click();
  } else if (!wantPause && appMode === 'paused') {
    appMode = 'play';
    showEl(els.pause, false);
    audio.click();
    lastFrame = performance.now();
  }
}

function restart() {
  if (appMode === 'title') return;
  audio.unlock().then(() => audio.click());
  beginPlay(true);
}

function pushToast(message, perfect = false, seconds = 1.75) {
  if (demoMode) return;
  els.toast.textContent = message;
  els.toast.classList.toggle('perfect', !!perfect);
  showEl(els.toast, true);
  // Restart CSS animation.
  els.toast.style.animation = 'none';
  void els.toast.offsetWidth;
  els.toast.style.animation = '';
  toastTimer = seconds;
}

function processEvents(events) {
  for (const ev of events) {
    if (ev.type === 'ring') {
      audio.chime(ev.center);
      state.shake = Math.max(state.shake, ev.center ? 0.62 : 0.4);
      pushToast(ev.center ? `Beacon ${String(ev.number).padStart(2, '0')} · Center hit +${ev.points}` : `Beacon ${String(ev.number).padStart(2, '0')} · Cleared +${ev.points}`, ev.center, 1.75);
    } else if (ev.type === 'ringMiss') {
      audio.ringMiss();
      pushToast(`Beacon ${String(ev.number).padStart(2, '0')} missed`, false, 1.35);
    } else if (ev.type === 'gear') {
      audio.gear(ev.down);
      pushToast(ev.down ? 'Landing gear down' : 'Landing gear up', false, 1.2);
    } else if (ev.type === 'flaps') {
      audio.flaps(ev.on);
      pushToast(ev.on ? 'Flaps set · landing speed' : 'Flaps up · clean wing', false, 1.2);
    } else if (ev.type === 'allRings') {
      pushToast('All beacons cleared · Land at the airstrip', true, 2.6);
      audio.chime(true);
    } else if (ev.type === 'landed') {
      audio.touchdown(ev.smoothness);
      setTimeout(() => audio.success(), 260);
      state.shake = 0.65;
      endTimer = 1.05;
    } else if (ev.type === 'crash') {
      audio.crash();
      endTimer = 1.1;
    } else if (ev.type === 'finish') {
      appMode = 'ended';
      endTimer = Math.max(endTimer, 0.8);
      showEndScreen(ev.result);
    }
  }
}

function showEndScreen(result) {
  if (!result) return;
  if (savedBest === 0 || result.total > savedBest) {
    savedBest = result.total;
    try { localStorage.setItem('canyonMailRunBest', String(savedBest)); } catch (_) {}
  }
  updateBestTitle();
  els.endKicker.textContent = result.success ? 'ROUTE COMPLETE · MAIL DELIVERED' : result.reason === 'timeout' ? 'TWILIGHT EXPIRED' : 'FLIGHT INTERRUPTED';
  els.endTitle.textContent = result.title;
  els.endSubtitle.textContent = result.subtitle;
  els.endGrade.textContent = result.grade;
  els.endGrade.style.borderColor = result.success ? '#ffc35c' : '#ff6b56';
  els.endGrade.style.color = result.success ? '#fff0c4' : '#ffc1ae';
  els.endStats.innerHTML = [
    ['BEACONS', `${result.ringsCleared}/${result.ringsTotal}`],
    ['PERFECT CENTERS', `${result.perfects}`],
    ['FLIGHT TIME', fmtTime(result.elapsed)],
    ['LANDING', result.success ? `${Math.round((result.landingBase + result.landingBonus) / 16)}%` : '—'],
  ].map(([k, v]) => `<div class="stat-cell"><span>${k}</span><strong>${v}</strong></div>`).join('');
  els.endBreakdown.innerHTML = result.breakdown.map((b) => {
    const sign = b.value > 0 ? '+' : '';
    const cls = b.negative ? 'brow neg' : 'brow';
    return `<div class="${cls}"><span>${b.label}</span><b>${sign}${b.value.toLocaleString('en-US')}</b></div>`;
  }).join('');
  els.endTotal.textContent = result.total.toLocaleString('en-US');
  els.endBest.textContent = `LOCAL BEST ${padScore(savedBest)}`;
  // Modal is revealed by the update loop once the touchdown beat has played.
}

function showEndNow() {
  if (appMode !== 'ended') return;
  showEl(els.end, true);
  showEl(els.hud, false);
  showEl(els.hazard, false);
  showEl(els.toast, false);
}

function updateHud() {
  const score = Math.max(0, Math.round(state.score));
  els.hudScore.textContent = padScore(score);
  const cleared = state.ringPoints.filter((p) => p > 0).length;
  els.hudRingCount.textContent = `${cleared} / ${course.rings.length}`;
  for (let i = 0; i < pips.length; i++) {
    const done = i < state.nextRing && (state.ringPoints[i] || 0) > 0;
    pips[i].className = `pip${done ? ' done' : i === state.nextRing ? ' next' : ''}`;
  }
  els.hudTimer.textContent = fmtTime(state.timeLeft);
  const behind = state.timeLeft < 24;
  els.hudSpeedTag.textContent = behind ? 'TWILIGHT CLOSING' : state.nextRing >= course.rings.length ? 'FINAL APPROACH' : 'ON PACE';
  els.hudSpeedTag.classList.toggle('behind', behind);

  const speedKts = Math.round(state.speed * 1.94);
  const altFt = Math.round((state.y - canyonFloorAt(state.z, state.x, course.seed)) * 3.28);
  let hdg = Math.round((state.heading * 180 / Math.PI + 360) % 360);
  if (hdg === 360) hdg = 0;
  els.instSpeed.textContent = String(speedKts).padStart(3, '0');
  els.instAlt.textContent = String(Math.max(0, altFt)).padStart(3, '0');
  els.instHdg.textContent = String(hdg).padStart(3, '0');
  els.instThrottle.style.transform = `scaleX(${clamp(state.throttle, 0, 1)})`;
  els.instThrottleText.textContent = `${Math.round(state.throttle * 100)}%`;
  els.instGear.textContent = state.gear > 0.92 ? 'DOWN' : state.gear < 0.08 ? 'UP' : 'MOVE';
  els.instGear.classList.toggle('down', state.gear > 0.5);
  els.instFlaps.textContent = state.flaps ? 'FLAPS 1' : 'FLAPS 0';

  // Guidance marker: rotate arrow toward the next target and report range.
  let targetX, targetZ, targetY, label, targetLabel;
  if (state.nextRing < course.rings.length) {
    const r = course.rings[state.nextRing];
    targetX = r.x; targetZ = r.z; targetY = r.y;
    targetLabel = `NEXT · ${String(r.number).padStart(2, '0')}`;
    label = targetLabel;
  } else {
    targetZ = Math.max(state.z + 12, course.strip.zStart + 95);
    targetX = centerX(targetZ, course.seed);
    targetY = state.y;
    label = 'LAND · RWY 03';
  }
  const dx = targetX - state.x, dz = targetZ - state.z, dy = targetY - state.y;
  const bearing = Math.atan2(dx, dz);
  const rel = wrapAngle(bearing - state.heading);
  els.guideArrow.style.setProperty('--arrow-angle', `${clamp(rel * 180 / Math.PI, -125, 125)}deg`);
  const distM = Math.hypot(dx, dz);
  const distText = distM > 1000 ? `${(distM / 1000).toFixed(1)} KM` : `${Math.round(distM / 10) * 10} M`;
  let vertical = '';
  if (Math.abs(dy) > 5) vertical = dy > 0 ? ' ↑' : ' ↓';
  els.guideText.textContent = `${label}${vertical}`;
  els.guideDist.textContent = distText;
  els.guide.style.borderColor = state.nextRing >= course.rings.length ? 'rgba(255,198,100,.58)' : 'rgba(76,245,232,.42)';
  const arrowCol = state.nextRing >= course.rings.length ? '#ffc35c' : '#42f5e3';
  els.guideArrow.style.borderBottomColor = arrowCol;
  els.guideArrow.style.filter = `drop-shadow(0 0 5px ${arrowCol})`;

  els.hazard.hidden = !state.stalled;
}

function updateTitle(dt) {
  gameTime += dt;
  computeTitleCamera(course, camera, gameTime, { wide: viewportW / viewportH > 1.35 });
}

function updateShot(dt) {
  shotTime += dt;
  gameTime += dt;
  state.worldTime = 18.4 + shotTime;
  if (activeShot === 'title') {
    updateTitle(dt);
  } else {
    // Frozen flight state, gently breathing camera for a stable cover composition.
    configureShotCamera(dt);
    if (activeShot === 'play') state.worldTime = 18.4 + shotTime;
    if (activeShot === 'rings') state.worldTime = 44.3 + shotTime;
    if (activeShot === 'landing') state.worldTime = 86.2 + shotTime;
    updateHud();
  }
}

function step(dt) {
  dt = clamp(dt, 0, 0.05);
  if (demoMode) {
    updateShot(dt);
    return;
  }
  if (appMode === 'title') {
    updateTitle(dt);
    audio.update(dt, state, false);
    return;
  }
  if (appMode === 'paused') return;
  if (appMode === 'play') {
    gameTime += dt;
    const events = [];
    updateFlight(state, course, input, dt, events);
    processEvents(events);
    computeChaseCamera(state, course, camera, dt, {});
    audio.update(dt, state, true);
    if (state.stalled) audio.warning();
    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) showEl(els.toast, false);
    }
    updateHud();
  } else if (appMode === 'ended') {
    gameTime += dt;
    const events = [];
    updateFlight(state, course, emptyInput, dt, events);
    processEvents(events);
    computeChaseCamera(state, course, camera, dt, {});
    audio.update(dt, state, true);
    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) showEl(els.toast, false);
    }
    if (endTimer > 0) {
      endTimer -= dt;
      if (endTimer <= 0) {
        endTimer = 0;
        showEndNow();
      }
    }
  }
}

function render() {
  if (viewportW <= 1) resize();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, viewportW, viewportH);

  if (appMode === 'title') {
    computeTitleCamera(course, camera, gameTime, { wide: viewportW / viewportH > 1.35 });
    const titlePlane = computeTitlePlane(course, gameTime);
    world.render(camera, gameTime, { mode: 'title', nextRing: 1, speedFactor: 0.34 });
    plane.draw(camera, titlePlane, gameTime);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const g = ctx.createRadialGradient(viewportW * 0.2, viewportH * 0.18, 0, viewportW * 0.2, viewportH * 0.18, viewportW * 0.55);
    g.addColorStop(0, 'rgba(255,156,102,.08)');
    g.addColorStop(1, 'rgba(255,120,90,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, viewportW, viewportH);
    ctx.restore();
    return;
  }

  const nextActive = state.nextRing;
  const fxState = {
    mode: state.mode,
    nextRing: nextActive,
    speedFactor: clamp((state.speed - 36) / 50, 0, 1.2),
  };
  world.render(camera, state.worldTime || gameTime, fxState);
  plane.draw(camera, state, state.worldTime || gameTime);

  // Ring-pass flash overlay.
  if (state.flash > 0.01) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const a = clamp(state.flash, 0, 1);
    const g = ctx.createRadialGradient(viewportW * 0.5, viewportH * 0.48, viewportW * 0.1, viewportW * 0.5, viewportH * 0.5, viewportW * 0.65);
    g.addColorStop(0, `rgba(128,255,243,${a * 0.22})`);
    g.addColorStop(0.7, `rgba(255,175,102,${a * 0.1})`);
    g.addColorStop(1, 'rgba(255,140,90,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, viewportW, viewportH);
    ctx.restore();
  }
  // Subtle crash vignette on failure.
  if (state.mode === 'crashed' || state.mode === 'timeout') {
    const endA = appMode === 'ended' ? 0.42 : 0.2;
    const g = ctx.createRadialGradient(viewportW * 0.5, viewportH * 0.5, Math.min(viewportW, viewportH) * 0.3, viewportW * 0.5, viewportH * 0.5, Math.max(viewportW, viewportH) * 0.7);
    g.addColorStop(0, 'rgba(94,12,26,0)');
    g.addColorStop(1, `rgba(70,8,28,${endA})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, viewportW, viewportH);
  }
}

function frame(now) {
  if (!lastFrame) lastFrame = now;
  const dt = Math.min((now - lastFrame) / 1000, 0.05);
  lastFrame = now;
  step(dt);
  render();
  frameCount++;
  requestAnimationFrame(frame);
}

// ---------- Input ----------
const KEY_TRACK = new Set([
  'KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight',
]);

function syncKeys() {
  input.up = held.has('KeyW') || held.has('ArrowUp');
  input.down = held.has('KeyS') || held.has('ArrowDown');
  input.left = held.has('KeyA') || held.has('ArrowLeft');
  input.right = held.has('KeyD') || held.has('ArrowRight');
  input.throttleUp = held.has('ShiftLeft') || held.has('ShiftRight');
  input.throttleDown = held.has('ControlLeft') || held.has('ControlRight');
}

const held = new Set();

window.addEventListener('keydown', (e) => {
  const onButton = e.target instanceof HTMLElement && !!e.target.closest('button');
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) || (e.code === 'Space' && (appMode === 'play' || !onButton))) {
    e.preventDefault();
  }
  if (e.repeat) return;
  if (KEY_TRACK.has(e.code)) {
    held.add(e.code);
    syncKeys();
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) && appMode === 'title') {
      audio.unlock();
    }
    return;
  }
  if (e.code === 'Enter') {
    if (appMode === 'title') {
      e.preventDefault();
      beginPlay();
    } else if (appMode === 'ended') {
      e.preventDefault();
      beginPlay(true);
    } else if (appMode === 'paused') {
      e.preventDefault();
      togglePause(false);
    }
    return;
  }
  if (e.code === 'KeyR') {
    if (appMode !== 'title') restart();
    return;
  }
  if (e.code === 'KeyP' || e.code === 'Escape') {
    togglePause();
    return;
  }
  if (e.code === 'KeyM') {
    audio.unlock().then(() => {
      const muted = audio.toggleMute();
      if (appMode === 'play' && !shotFrozen) pushToast(muted ? 'Sound muted' : 'Sound on', false, 0.9);
    });
    return;
  }
  if (appMode === 'play' && !shotFrozen) {
    if (e.code === 'KeyG') input.gearPressed = true;
    if (e.code === 'Space' || e.code === 'KeyB') input.flapsPressed = true;
  }
});

window.addEventListener('keyup', (e) => {
  if (KEY_TRACK.has(e.code)) {
    held.delete(e.code);
    syncKeys();
  }
});

window.addEventListener('blur', () => {
  held.clear();
  syncKeys();
});

els.startButton.addEventListener('click', () => beginPlay());
els.resumeButton.addEventListener('click', () => togglePause(false));
els.restartFromPause.addEventListener('click', () => restart());
els.endRestart.addEventListener('click', () => beginPlay(true));

// Mouse / touch convenience: hold the pointer to bank, tap start only. Keeps desktop keyboard primary.
let pointerDown = false;
canvas.addEventListener('pointerdown', (e) => {
  if (appMode !== 'play' || shotFrozen) return;
  pointerDown = true;
  const fx = e.clientX / Math.max(1, window.innerWidth);
  if (fx < 0.42) input.left = true;
  else if (fx > 0.58) input.right = true;
});
window.addEventListener('pointerup', () => {
  if (!pointerDown) return;
  pointerDown = false;
  if (!held.has('KeyA') && !held.has('KeyD')) {
    input.left = false;
    input.right = false;
  }
});

window.addEventListener('resize', () => {
  resize();
  if (activeShot) configureShotCamera(0);
});

// ---------- Public API for screenshots / automated checks ----------
const api = {
  state,
  course,
  input,
  camera,
  audio,
  step(dt = 1 / 60) { step(dt); },
  render() { render(); },
  start() {
    demoMode = false;
    shotFrozen = false;
    activeShot = null;
    beginPlay(true);
    render();
  },
  restart() { restart(); },
  pause() { togglePause(true); },
  resume() { togglePause(false); },
  setShot(mode) {
    if (!['title', 'play', 'rings', 'landing'].includes(mode)) return;
    activeShot = mode;
    shotTime = 0;
    demoMode = true;
    if (activeShot === 'title') {
      shotFrozen = true;
      appMode = 'title';
      gameTime = 8.2;
      showEl(els.title, true);
      showEl(els.hud, false);
      showEl(els.end, false);
      showEl(els.pause, false);
    } else {
      setupPlayState(state, course, activeShot);
      shotFrozen = true;
      appMode = 'play';
      gameTime = activeShot === 'play' ? 18.4 : activeShot === 'rings' ? 44.3 : 86.2;
      showEl(els.title, false);
      showEl(els.hud, true);
      showEl(els.end, false);
      showEl(els.pause, false);
      configureShotCamera(0);
      updateHud();
    }
  },
  get mode() { return appMode; },
  get shot() { return activeShot; },
  get ready() { return true; },
  get frameCount() { return frameCount; },
  get canvas() { return canvas; },
};
window.__canyonMailRun = api;
window.__valleyMailRun = api;

configureShot();
if (shot) {
  updateShot(0);
  render();
}
requestAnimationFrame(frame);
