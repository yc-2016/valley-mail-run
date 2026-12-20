import {
  THREE, clamp, damp, wrapAngle, formatScore, forwardFromAngles,
  horizontalForward, rightFromYaw
} from './utils.js';
import {
  terrainHeight, World, STRIP_Y, STRIP_CENTER_Z, STRIP_HALF_LENGTH,
  STRIP_HALF_WIDTH, STRIP_THRESHOLD_Z
} from './terrain.js';
import { Environment } from './sky.js';
import { Plane } from './plane.js';
import { Course } from './rings.js';
import { Input } from './input.js';
import { AudioEngine } from './audio.js';
import { Hud } from './hud.js';

const UP = new THREE.Vector3(0, 1, 0);
const STALL_SPEED = 25;
const GROUND_CLEARANCE = 2.05;

class Game {
  constructor() {
    const params = new URLSearchParams(window.location.search);
    const rawShot = (params.get('shot') || '').toLowerCase();
    this.shot = ['title', 'play', 'rings', 'landing'].includes(rawShot) ? rawShot : null;
    this.shotMode = this.shot !== null;
    const parsedSeed = Number.parseInt(params.get('seed') || '7', 10);
    this.seed = Number.isFinite(parsedSeed) ? Math.abs(parsedSeed) : 7;
    document.body.dataset.shot = this.shot || 'live';

    this.canvas = document.getElementById('game');
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(0xf09a6a, 1);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.35, 7200);

    this.env = new Environment(this.scene, this.seed);
    this.world = new World(this.scene, this.seed, this.renderer);
    this.rings = new Course(this.scene, this.seed);
    this.plane = new Plane(this.scene);
    this.audio = new AudioEngine();
    this.input = new Input(this.canvas, (code, event) => this.handleAction(code, event));
    this.hud = new Hud(this);

    this.state = 'title';
    this.phase = 'rings';
    this.score = 0;
    this.ringScore = 0;
    this.centerBonus = 0;
    this.ringCount = 0;
    this.elapsed = 0;
    this.time = 0;
    this.autopilot = true;
    this.stallActive = false;
    this.result = null;
    this.lastMissIndex = -1;

    this.flight = {
      pos: new THREE.Vector3(),
      prevPos: new THREE.Vector3(),
      yaw: 0,
      pitch: 0,
      bank: 0,
      speed: 38,
      throttle: 0.7,
      gearDown: false
    };

    this.camPos = new THREE.Vector3();
    this.camLook = new THREE.Vector3();
    this.camRoll = 0;
    this.camFov = 58;
    this.camInitialized = false;
    this._tmpForward = new THREE.Vector3();
    this._v1 = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._v3 = new THREE.Vector3();
    this._v4 = new THREE.Vector3();
    this._camTarget = new THREE.Vector3();
    this._camLookTarget = new THREE.Vector3();
    this._autoTarget = new THREE.Vector3();

    window.addEventListener('resize', () => this.onResize());
    if (this.shot === 'title' || !this.shot) this.enterTitle();
    else this.setupFlightShot(this.shot);
    this.plane.updateVisual(0, this.flight, this.time, this.state);
    this.updateCamera(1 / 60, true);
    this.env.update(this.camera, this.flight.pos, this.time);
    this.hud.update(0, this);
    this._lastNow = performance.now();
    this._loop = this._loop.bind(this);
  }

  startLoop() {
    this.updateCamera(1 / 60, true);
    this.render();
    requestAnimationFrame(this._loop);
  }

  _loop(now) {
    requestAnimationFrame(this._loop);
    const dt = Math.min(Math.max((now - this._lastNow) / 1000, 0), 0.05);
    this._lastNow = now;
    if (dt > 0) this.step(dt);
    this.render();
  }

  onResize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  enterTitle() {
    this.state = 'title';
    this.phase = 'rings';
    this.autopilot = true;
    this.score = 0;
    this.ringScore = 0;
    this.centerBonus = 0;
    this.ringCount = 1;
    this.elapsed = 0;
    this.result = null;
    this.stallActive = false;
    this.lastMissIndex = -1;
    this.input.clear();
    this.input.lookYaw = 0;
    this.input.lookPitch = 0;
    this.hud.showEnd(null);
    this.hud.showPause(false);
    this.hud.showTitle(true);
    this.hud.showHud(false);
    this.hud.toastTimer = 0;
    this.hud.el.toast.classList.remove('is-visible');
    this.rings.reset();
    this.rings.forceProgress(1);

    const first = this.rings.rings[0];
    const second = this.rings.rings[1];
    const flight = this.flight;
    flight.pos.copy(first.position).lerp(second.position, 0.2);
    flight.pos.x += 4.5;
    flight.pos.y -= 3.0;
    const dir = this._v1.subVectors(second.position, first.position);
    flight.yaw = Math.atan2(-dir.x, -dir.z);
    flight.pitch = -0.02;
    flight.bank = 0.055;
    flight.speed = 22;
    flight.throttle = 0.25;
    flight.gearDown = false;
    this.plane.setGearInstant(false);
    this.camInitialized = false;
    this.updateCamera(1 / 60, true);
  }

  startFlight() {
    this.audio.ensure();
    this.audio.uiClick();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    this.input.clear();
    this.autopilot = false;
    this.state = 'playing';
    this.phase = 'rings';
    this.score = 0;
    this.ringScore = 0;
    this.centerBonus = 0;
    this.ringCount = 0;
    this.elapsed = 0;
    this.result = null;
    this.stallActive = false;
    this.lastMissIndex = -1;
    this.hud.showTitle(false);
    this.hud.showPause(false);
    this.hud.showEnd(null);
    this.hud.showHud(true);
    this.hud.toastTimer = 0;
    this.hud.el.toast.classList.remove('is-visible');
    this.rings.reset();

    const first = this.rings.rings[0];
    const normal = first.normal;
    const right = this._v1.crossVectors(normal, UP).normalize();
    const flight = this.flight;
    flight.pos.copy(first.position).addScaledVector(normal, -150).addScaledVector(right, -8);
    flight.pos.y = Math.max(first.position.y + 10, terrainHeight(flight.pos.x, flight.pos.z) + 44);
    flight.yaw = Math.atan2(-normal.x, -normal.z);
    flight.pitch = 0.02;
    flight.bank = 0;
    flight.speed = 38;
    flight.throttle = 0.72;
    flight.gearDown = false;
    this.plane.setGearInstant(false);
    this.camInitialized = false;
    this.updateCamera(1 / 60, true);
    this.hud.toast('COURSE LIVE · FLY THE CYAN GATES', '', 2.1);
  }

  resumeFlight() {
    if (this.state !== 'paused') return;
    this.audio.ensure();
    this.audio.uiClick();
    this.input.clear();
    this.state = 'playing';
    this.hud.showPause(false);
    this._lastNow = performance.now();
  }

  quitToTitle() {
    if (this.audio.ctx) this.audio.uiClick();
    this.enterTitle();
  }

  togglePause() {
    if (this.state === 'playing') {
      this.state = 'paused';
      this.stallActive = false;
      this.input.clear();
      this.hud.showPause(true);
      if (this.audio.ctx) this.audio.uiClick();
    } else if (this.state === 'paused') {
      this.resumeFlight();
    }
  }

  handleAction(code) {
    if (code === 'KeyM') {
      this.audio.ensure();
      const muted = this.audio.toggleMute();
      if (this.state !== 'title') this.hud.toast(muted ? 'AUDIO MUTED' : 'AUDIO ON', '', 1.1);
      return;
    }
    if (code === 'Enter') {
      if (this.state === 'title' || this.state === 'success' || this.state === 'crash') this.startFlight();
      else if (this.state === 'paused') this.resumeFlight();
      return;
    }
    if (code === 'Space' && this.state === 'title') {
      this.startFlight();
      return;
    }
    if (code === 'KeyP' || code === 'Escape') {
      if (this.state === 'playing' || this.state === 'paused') this.togglePause();
      return;
    }
    if (code === 'KeyG' && this.state === 'playing' && !this.autopilot) {
      this.flight.gearDown = !this.flight.gearDown;
      if (this.audio.ctx) this.audio.uiClick();
      this.hud.toast(this.flight.gearDown ? 'GEAR DOWN · WHEELS LOCKED' : 'GEAR UP · CLEAN CONFIG', 'warn', 1.2);
    }
  }

  setupFlightShot(shot) {
    this.state = 'playing';
    this.autopilot = true;
    this.result = null;
    this.stallActive = false;
    this.lastMissIndex = -1;
    this.hud.showTitle(false);
    this.hud.showPause(false);
    this.hud.showEnd(null);
    this.hud.showHud(true);
    this.hud.toastTimer = 0;
    this.hud.el.toast.classList.remove('is-visible');
    const flight = this.flight;

    if (shot === 'play') {
      this.phase = 'rings';
      this.score = 2500;
      this.ringScore = 2000;
      this.centerBonus = 500;
      this.ringCount = 2;
      this.elapsed = 12.4;
      this.rings.forceProgress(2);
      const ring = this.rings.rings[2];
      const normal = ring.normal;
      const right = this._v1.crossVectors(normal, UP).normalize();
      flight.pos.copy(ring.position).addScaledVector(normal, -104).addScaledVector(right, 5).addScaledVector(UP, -5.0);
      flight.yaw = Math.atan2(-normal.x, -normal.z);
      flight.pitch = -0.025;
      flight.bank = 0.1;
      flight.speed = 38;
      flight.throttle = 0.5;
      flight.gearDown = false;
      this.plane.setGearInstant(false);
    } else if (shot === 'rings') {
      this.phase = 'rings';
      this.score = 6500;
      this.ringScore = 6000;
      this.centerBonus = 500;
      this.ringCount = 5;
      this.elapsed = 27.3;
      this.rings.forceProgress(5);
      const ring = this.rings.rings[5];
      const normal = ring.normal;
      const right = this._v1.crossVectors(normal, UP).normalize();
      flight.pos.copy(ring.position).addScaledVector(normal, -68).addScaledVector(right, 17).addScaledVector(UP, -2.5);
      flight.yaw = Math.atan2(-normal.x, -normal.z);
      flight.pitch = 0.01;
      flight.bank = -0.56;
      flight.speed = 30;
      flight.throttle = 0.42;
      flight.gearDown = false;
      this.plane.setGearInstant(false);
    } else if (shot === 'landing') {
      this.phase = 'landing';
      this.score = 15500;
      this.ringScore = 12000;
      this.centerBonus = 3500;
      this.ringCount = this.rings.count;
      this.elapsed = 58.7;
      this.rings.forceProgress(this.rings.count);
      flight.pos.set(0, 39, -1888);
      flight.yaw = 0;
      flight.pitch = -0.07;
      flight.bank = 0;
      flight.speed = 27;
      flight.throttle = 0.3;
      flight.gearDown = true;
      this.plane.setGearInstant(true);
    }
    this.camInitialized = false;
    this.updateCamera(1 / 60, true);
  }

  step(dt) {
    const stepDt = clamp(Number(dt) || 0, 0, 0.1);
    if (stepDt <= 0) return;
    this.time += stepDt;
    this.input.decayLook(stepDt);

    if (this.state === 'playing') {
      this.elapsed += stepDt;
      this.updateFlight(stepDt, false);
    } else if (this.state === 'title') {
      this.updateFlight(stepDt, true);
    }

    this.plane.updateVisual(stepDt, this.flight, this.time, this.state);
    this.rings.update(this.time, stepDt);
    this.world.update(this.time, stepDt);
    if (this.state !== 'paused') this.updateCamera(stepDt, false);
    this.env.update(this.camera, this.flight.pos, this.time);
    this.hud.update(stepDt, this);
    this.audio.update(stepDt, {
      state: this.state,
      throttle: this.flight.throttle,
      speed: this.flight.speed,
      stalling: this.stallActive
    });
  }

  updateFlight(dt, titleMode) {
    const flight = this.flight;
    flight.prevPos.copy(flight.pos);
    let controls;
    if (this.autopilot) {
      controls = this.autopilotControls(dt, titleMode);
    } else {
      controls = this.input.controls();
      flight.throttle = clamp(flight.throttle + controls.throttle * 0.62 * dt, 0, 1);
      if (controls.pitch !== 0) flight.pitch = clamp(flight.pitch + controls.pitch * 0.86 * dt, -0.62, 0.56);
      else flight.pitch = damp(flight.pitch, 0, 0.52, dt);
      if (controls.bank !== 0) flight.bank = clamp(flight.bank + controls.bank * 1.72 * dt, -0.86, 0.86);
      else flight.bank = damp(flight.bank, 0, 1.72, dt);
    }

    const stalling = !titleMode && flight.speed < STALL_SPEED;
    this.stallActive = stalling && this.state === 'playing';
    if (stalling) {
      const severity = clamp((STALL_SPEED - flight.speed) / STALL_SPEED, 0, 1);
      flight.pitch = clamp(flight.pitch - severity * 0.74 * dt, -0.7, 0.56);
    }

    const yawRate = -Math.sin(flight.bank) * 0.74 * clamp(flight.speed / 34, 0.36, 1.24);
    flight.yaw = wrapAngle(flight.yaw + yawRate * dt);

    const drag = 0.32 + flight.speed * flight.speed * 0.0067;
    const brakeDrag = controls.brake ? 0.95 + flight.speed * 0.036 : 0;
    flight.speed += (flight.throttle * 25.5 - drag - brakeDrag) * dt;
    if (stalling) flight.speed -= clamp((STALL_SPEED - flight.speed) / STALL_SPEED, 0, 1) * 2.8 * dt;
    flight.speed = clamp(flight.speed, 12, 66);

    const forward = forwardFromAngles(flight.yaw, flight.pitch, this._tmpForward);
    flight.pos.addScaledVector(forward, flight.speed * dt);
    if (stalling) flight.pos.y -= clamp((STALL_SPEED - flight.speed) / STALL_SPEED, 0, 1) * 6.5 * dt;

    if (titleMode) {
      const pass = this.rings.checkPass(flight.prevPos, flight.pos);
      if (pass && pass.hit) {
        this.rings.markPassed(pass.index);
        this.ringCount = this.rings.nextIndex;
        if (this.rings.nextIndex >= this.rings.count) {
          this.rings.forceProgress(0);
          this.ringCount = 0;
        }
      }
      return;
    }

    if (this.shotMode && this.shot === 'landing' && flight.pos.z < STRIP_CENTER_Z - STRIP_HALF_LENGTH - 25) {
      flight.pos.set(0, 43, -1818);
      flight.yaw = 0;
      flight.pitch = -0.07;
      flight.bank = 0;
      flight.speed = 27;
      flight.throttle = 0.3;
      flight.gearDown = true;
      this.plane.setGearInstant(true);
      this.camInitialized = false;
      return;
    }

    if (Math.abs(flight.pos.x) > 1730 || flight.pos.z > 1120 || flight.pos.z < -2930) {
      this.crash('Left the route', 'Off the Map');
      return;
    }

    const ground = Math.max(terrainHeight(flight.pos.x, flight.pos.z), 0);
    if (flight.pos.y <= ground + GROUND_CLEARANCE) {
      if (this.phase === 'landing' && this.isOverRunway(flight.pos)) {
        this.handleLandingTouchdown(forward, ground);
      } else {
        flight.pos.y = Math.max(flight.pos.y, ground + GROUND_CLEARANCE);
        flight.bank += 0.28;
        flight.pitch -= 0.1;
        this.crash(ground < 0.5 ? 'Splashdown in the river' : 'Impact with the canyon floor', ground < 0.5 ? 'Splashdown' : 'Down in the Canyon');
      }
      return;
    }

    if (this.phase === 'rings') {
      const pass = this.rings.checkPass(flight.prevPos, flight.pos);
      if (pass) {
        if (pass.hit) this.onRingPassed(pass);
        else if (pass.miss && this.lastMissIndex !== pass.index) {
          this.lastMissIndex = pass.index;
          this.rings.markPassed(pass.index);
          this.ringCount = this.rings.nextIndex;
          this.hud.toast('GATE MISSED · NEXT GATE', 'bad', 1.65);
          if (this.rings.nextIndex >= this.rings.count) this.phase = 'landing';
        }
      }
    }
  }

  autopilotControls(dt, titleMode) {
    const flight = this.flight;
    const landing = this.phase === 'landing' && !titleMode;
    let desiredSpeed = 38;
    let target;
    if (landing) {
      const aimZ = flight.pos.z > STRIP_THRESHOLD_Z + 18 ? STRIP_THRESHOLD_Z : STRIP_CENTER_Z - STRIP_HALF_LENGTH + 24;
      target = this._autoTarget.set(0, STRIP_Y + 3.0, aimZ);
      desiredSpeed = 27;
    } else {
      const ring = this.rings.getNextRing();
      target = ring ? ring.position : this.rings.runwayTarget;
      if (titleMode) desiredSpeed = 22;
      else if (this.shot === 'rings') desiredSpeed = 29;
      else if (this.shot === 'play') desiredSpeed = 38;
    }

    const dx = target.x - flight.pos.x;
    const dz = target.z - flight.pos.z;
    const flatDistance = Math.max(Math.hypot(dx, dz), 1);
    const desiredYaw = Math.atan2(-dx, -dz);
    const yawError = wrapAngle(desiredYaw - flight.yaw);
    const bankCommand = clamp(-yawError * 2.2, -0.67, 0.67);
    flight.bank = damp(flight.bank, bankCommand, 2.7, dt);

    let desiredPitch;
    if (landing) {
      const glideAltitude = STRIP_Y + 2.2 + Math.max(0, flight.pos.z - STRIP_THRESHOLD_Z) * 0.075;
      const targetAltitude = this.shotMode ? Math.max(STRIP_Y + 9.5, glideAltitude) : glideAltitude;
      desiredPitch = clamp(Math.atan2(targetAltitude - flight.pos.y, Math.max(flatDistance, 30)) * 0.9, -0.25, 0.24);
    } else {
      desiredPitch = clamp(Math.atan2(target.y - flight.pos.y, Math.max(flatDistance, 30)) * 0.88, -0.28, 0.34);
    }
    flight.pitch = damp(flight.pitch, desiredPitch, 2.25, dt);

    const feedForward = (0.32 + desiredSpeed * desiredSpeed * 0.0067) / 25.5;
    const throttleCommand = clamp(feedForward + (desiredSpeed - flight.speed) * 0.055, 0.05, 1);
    flight.throttle = damp(flight.throttle, throttleCommand, 2.2, dt);
    return { brake: false };
  }

  isOverRunway(position) {
    return Math.abs(position.x) <= STRIP_HALF_WIDTH + 1.5
      && position.z <= STRIP_CENTER_Z + STRIP_HALF_LENGTH + 8
      && position.z >= STRIP_CENTER_Z - STRIP_HALF_LENGTH - 8;
  }

  handleLandingTouchdown(forward, ground) {
    const flight = this.flight;
    const sink = Math.max(0, -forward.y * flight.speed);
    const headingOff = Math.abs(wrapAngle(flight.yaw));
    const aligned = Math.abs(flight.bank) < 0.25 && headingOff < 0.25 && flight.pitch > -0.28 && flight.pitch < 0.3;
    const gentle = sink < 6.4 && flight.speed < 44;
    const gearDown = flight.gearDown && this.plane.gearAmount > 0.86;
    if (!gearDown) {
      flight.pos.y = ground + GROUND_CLEARANCE;
      this.crash('Gear-up touchdown on runway 18', 'Gear-Up Touchdown');
      return;
    }
    if (!aligned) {
      flight.pos.y = ground + GROUND_CLEARANCE;
      this.crash('Runway misalignment', 'Runway Excursion');
      return;
    }
    if (!gentle) {
      flight.pos.y = ground + GROUND_CLEARANCE;
      this.crash(sink >= 6.4 ? 'Touchdown was too hard' : 'Touchdown speed was too high', 'Hard Landing');
      return;
    }

    flight.pos.y = STRIP_Y + GROUND_CLEARANCE;
    flight.pitch = 0;
    flight.bank = 0;
    flight.yaw = 0;
    flight.speed = Math.min(flight.speed, 22);
    flight.throttle = 0;
    flight.gearDown = true;
    const smoothness = clamp(1 - sink / 6.4, 0, 1);
    const alignment = clamp(1 - headingOff / 0.25, 0, 1);
    const centerline = clamp(1 - Math.abs(flight.pos.x) / (STRIP_HALF_WIDTH + 1.5), 0, 1);
    const landingBase = 1500;
    const smoothBonus = Math.round(smoothness * 1200);
    const alignmentBonus = Math.round(alignment * 250);
    const centerlineBonus = Math.round(centerline * 400);
    const timeBonus = Math.max(0, Math.round((240 - this.elapsed) * 12));
    this.score += landingBase + smoothBonus + alignmentBonus + centerlineBonus + timeBonus;
    this.phase = 'landed';
    this.state = 'success';
    this.stallActive = false;
    this.result = {
      success: true,
      score: this.score,
      title: 'Golden Hour Run',
      subtitle: 'Runway 18 is behind you. Every letter made it through the canyon.',
      breakdown: [
        ['Ring gates', formatScore(this.ringScore)],
        ['Center cuts', formatScore(this.centerBonus)],
        ['Landing base', formatScore(landingBase)],
        ['Touchdown smoothness', formatScore(smoothBonus)],
        ['Runway alignment', formatScore(alignmentBonus)],
        ['Centerline bonus', formatScore(centerlineBonus)],
        ['Time bonus', formatScore(timeBonus)],
        ['Total', formatScore(this.score)]
      ]
    };
    this.audio.success();
    this.hud.showHud(false);
    this.hud.showEnd(this.result);
  }

  crash(reason, title = 'Down in the Canyon') {
    if (this.state !== 'playing') return;
    this.state = 'crash';
    this.stallActive = false;
    this.result = {
      success: false,
      score: this.score,
      title,
      subtitle: `${reason}. The mail still needs a pilot — take her up again.`
    };
    this.audio.crash();
    this.hud.showHud(false);
    this.hud.showEnd(this.result);
  }

  onRingPassed(pass) {
    const base = 1000;
    const bonus = pass.center ? 500 : 0;
    this.score += base + bonus;
    this.ringScore += base;
    if (pass.center) this.centerBonus += bonus;
    this.lastMissIndex = -1;
    this.rings.markPassed(pass.index);
    this.ringCount = this.rings.nextIndex;
    this.rings.triggerBurst(pass.point, pass.center);
    this.audio.ringChime(pass.center);
    const label = String(pass.index + 1).padStart(2, '0');
    if (pass.center) this.hud.toast(`CENTER CUT · GATE ${label} · +${base + bonus}`, 'center', 1.7);
    else this.hud.toast(`GATE ${label} CLEARED · +${base}`, '', 1.5);
    if (this.ringCount >= this.rings.count) {
      this.phase = 'landing';
      this.hud.toast('ALL GATES CLEARED · LAND ON RUNWAY 18', 'warn', 2.8);
    }
  }

  getGuideTarget() {
    if (this.phase === 'landing') {
      return { pos: this.rings.runwayTarget, name: 'RUNWAY 18', isRunway: true };
    }
    return this.rings.getTarget();
  }

  updateCamera(dt, snap = false) {
    const flight = this.flight;
    const camera = this.camera;
    let fovTarget;
    let rollTarget;

    if (this.state === 'title') {
      const hForward = horizontalForward(flight.yaw, this._v1);
      const right = rightFromYaw(flight.yaw, this._v2);
      const side = -10.8 + Math.sin(this.time * 0.09) * 0.8;
      const back = 16.2 + Math.sin(this.time * 0.075 + 1.1) * 0.7;
      const height = 4.7 + Math.sin(this.time * 0.11 + 0.4) * 0.35;
      this._camTarget.copy(flight.pos)
        .addScaledVector(hForward, -back)
        .addScaledVector(right, side)
        .addScaledVector(UP, height);
      this._camLookTarget.copy(flight.pos)
        .addScaledVector(hForward, 15.5)
        .addScaledVector(right, -7.0)
        .addScaledVector(UP, 1.25);
      fovTarget = 54;
      rollTarget = flight.bank * 0.14;
    } else {
      const hForward = horizontalForward(flight.yaw, this._v1);
      const right = rightFromYaw(flight.yaw, this._v2);
      const speedT = clamp((flight.speed - 24) / 38, 0, 1);
      const lookYaw = this.input.lookYaw;
      const lookPitch = this.input.lookPitch;
      const coverShot = this.shotMode && this.shot === 'play';
      const baseSide = coverShot ? 2.9 : 5.0;
      const baseHeight = coverShot ? 3.15 : 3.75 + 0.4 * speedT;
      const baseBack = coverShot ? 11.6 : 12.8 - 0.9 * speedT;
      const cs = Math.cos(lookYaw);
      const sn = Math.sin(lookYaw);
      const sideRot = baseSide * cs + baseBack * sn;
      const backRot = -baseSide * sn + baseBack * cs;
      this._camTarget.copy(flight.pos)
        .addScaledVector(hForward, -backRot)
        .addScaledVector(right, sideRot)
        .addScaledVector(UP, baseHeight + lookPitch * 7.0);
      this._camLookTarget.copy(flight.pos)
        .addScaledVector(hForward, 15.4 + lookYaw * 5.5)
        .addScaledVector(right, lookYaw * 6.5)
        .addScaledVector(UP, 1.35 + lookPitch * 8.0);
      fovTarget = 58 + 7 * speedT;
      rollTarget = flight.bank * 0.34;
      if (this.state === 'playing' && !this.autopilot) {
        const braking = this.input.controls().brake;
        if (braking) fovTarget -= 1.2;
        const shake = clamp((flight.throttle - 0.72) * 0.15, 0, 0.045) * speedT;
        if (shake > 0) {
          this._camTarget.x += Math.sin(this.time * 31.7) * shake;
          this._camTarget.y += Math.sin(this.time * 43.1) * shake * 0.65;
          this._camLookTarget.y += Math.sin(this.time * 27.3) * shake * 0.45;
        }
      }
    }

    if (snap || !this.camInitialized) {
      this.camPos.copy(this._camTarget);
      this.camLook.copy(this._camLookTarget);
      this.camRoll = rollTarget;
      this.camFov = fovTarget;
      this.camInitialized = true;
    } else {
      const posAlpha = 1 - Math.exp(-5.4 * dt);
      const lookAlpha = 1 - Math.exp(-8.0 * dt);
      this.camPos.lerp(this._camTarget, posAlpha);
      this.camLook.lerp(this._camLookTarget, lookAlpha);
      this.camRoll = damp(this.camRoll, rollTarget, 3.2, dt);
      this.camFov = damp(this.camFov, fovTarget, 3.0, dt);
    }

    const camRight = rightFromYaw(flight.yaw, this._v3);
    const upVector = this._v4.set(0, Math.cos(this.camRoll), 0).addScaledVector(camRight, Math.sin(this.camRoll)).normalize();
    camera.position.copy(this.camPos);
    camera.up.copy(upVector);
    camera.lookAt(this.camLook);
    if (Math.abs(camera.fov - this.camFov) > 0.005) {
      camera.fov = this.camFov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld(true);
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  snapshot() {
    const f = this.flight;
    return {
      state: this.state,
      phase: this.phase,
      score: this.score,
      ringCount: this.ringCount,
      elapsed: this.elapsed,
      nextRing: this.rings.nextIndex,
      position: f.pos.toArray(),
      yaw: f.yaw,
      pitch: f.pitch,
      bank: f.bank,
      speed: f.speed,
      throttle: f.throttle,
      gearDown: f.gearDown,
      gearAmount: this.plane.gearAmount,
      shot: this.shot
    };
  }
}

const game = new Game();
window.__game = {
  step: (dt = 1 / 60) => game.step(dt),
  render: () => game.render(),
  get state() { return game.state; },
  start: () => game.startFlight(),
  pause: () => game.togglePause(),
  resetTitle: () => game.enterTitle(),
  get snapshot() { return game.snapshot(); }
};
window.__SUNSET_MAIL_RUN__ = game;
window.__gameReady = true;
game.startLoop();
