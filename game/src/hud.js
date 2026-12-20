import { clamp, formatScore } from './utils.js';

export class Hud {
  constructor(game) {
    this.game = game;
    this.el = {};
    const ids = [
      'hud', 'score', 'rings-count', 'timer', 'phase-chip', 'guide', 'guide-arrow',
      'guide-name', 'guide-dist', 'toast', 'stall', 'airspeed', 'altitude', 'heading',
      'throttle-fill', 'throttle-pct', 'gear-lights', 'gear-label', 'speed-bar', 'alt-bar',
      'compass-mark', 'title-screen', 'pause-screen', 'end-screen', 'end-badge', 'end-title',
      'end-subtitle', 'end-score', 'end-breakdown', 'btn-start', 'btn-resume',
      'btn-pause-restart', 'btn-pause-title', 'btn-again', 'btn-end-title'
    ];
    for (const id of ids) this.el[id] = document.getElementById(id);
    this.toastTimer = 0;
    this.bindButtons();
  }

  bindButtons() {
    const g = this.game;
    this.el['btn-start'].addEventListener('click', () => g.startFlight());
    this.el['btn-resume'].addEventListener('click', () => g.resumeFlight());
    this.el['btn-pause-restart'].addEventListener('click', () => g.startFlight());
    this.el['btn-pause-title'].addEventListener('click', () => g.quitToTitle());
    this.el['btn-again'].addEventListener('click', () => g.startFlight());
    this.el['btn-end-title'].addEventListener('click', () => g.quitToTitle());
  }

  showTitle(visible) {
    this.el['title-screen'].hidden = !visible;
  }

  showHud(visible) {
    this.el.hud.hidden = !visible;
    if (!visible) this.el.guide.classList.remove('is-visible');
  }

  showPause(visible) {
    this.el['pause-screen'].hidden = !visible;
  }

  showEnd(result) {
    if (!result) {
      this.el['end-screen'].hidden = true;
      return;
    }
    const g = this.game;
    const badge = this.el['end-badge'];
    badge.textContent = result.success ? 'DELIVERED' : 'FLIGHT LOST';
    badge.classList.toggle('is-crash', !result.success);
    this.el['end-title'].textContent = result.title || (result.success ? 'Golden Hour Run' : 'Down in the Canyon');
    this.el['end-subtitle'].textContent = result.subtitle || '';
    this.el['end-score'].textContent = formatScore(result.score);
    const rows = result.success ? result.breakdown : [
      ['Gates cleared', `${g.ringCount} / ${g.rings.count}`],
      ['Ring score', formatScore(g.ringScore)],
      ['Center cuts', formatScore(g.centerBonus)],
      ['Landing bonus', '0'],
      ['Total', formatScore(result.score)]
    ];
    this.el['end-breakdown'].innerHTML = '';
    for (const row of rows) {
      const line = document.createElement('div');
      line.className = `break-row${row[0] === 'Total' ? ' is-total' : ''}`;
      const label = document.createElement('span');
      const dot = document.createElement('i');
      label.append(dot, document.createTextNode(row[0]));
      const value = document.createElement('strong');
      value.textContent = row[1];
      line.append(label, value);
      this.el['end-breakdown'].append(line);
    }
    this.el['end-screen'].hidden = false;
  }

  toast(text, tone = '', duration = 1.75) {
    const node = this.el.toast;
    node.textContent = text;
    node.className = `toast is-visible${tone ? ` is-${tone}` : ''}`;
    this.toastTimer = duration;
  }

  update(dt, game) {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.el.toast.classList.remove('is-visible');
    }
    if (game.state === 'title') return;

    const flight = game.flight;
    const speedKt = Math.round(flight.speed * 1.94384);
    const altitudeFt = Math.max(0, Math.round(flight.pos.y * 3.28084));
    const heading = Math.round((((-flight.yaw * 180) / Math.PI) % 360 + 360) % 360) % 360;
    const throttlePct = Math.round(flight.throttle * 100);

    this.el.score.textContent = formatScore(game.score);
    this.el['rings-count'].textContent = `${String(Math.min(game.ringCount, game.rings.count)).padStart(2, '0')} / ${String(game.rings.count).padStart(2, '0')}`;
    const totalSeconds = Math.max(0, game.elapsed);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds - minutes * 60;
    this.el.timer.textContent = `${String(minutes).padStart(2, '0')}:${seconds.toFixed(1).padStart(4, '0')}`;
    this.el.airspeed.textContent = String(speedKt);
    this.el.altitude.textContent = String(altitudeFt);
    this.el.heading.textContent = String(heading).padStart(3, '0');
    this.el['throttle-pct'].textContent = `${throttlePct}%`;
    this.el['throttle-fill'].style.width = `${throttlePct}%`;
    this.el['speed-bar'].style.width = `${clamp((speedKt / 135) * 100, 0, 100)}%`;
    this.el['alt-bar'].style.width = `${clamp((altitudeFt / 420) * 100, 0, 100)}%`;
    this.el['compass-mark'].style.left = `${clamp((heading / 360) * 100, 0, 100)}%`;

    const gearTarget = flight.gearDown ? 1 : 0;
    const gearAmount = game.plane.gearAmount;
    const gearLights = this.el['gear-lights'];
    gearLights.classList.toggle('is-down', flight.gearDown && gearAmount > 0.92);
    gearLights.classList.toggle('is-transit', Math.abs(gearAmount - gearTarget) > 0.08);
    this.el['gear-label'].textContent = flight.gearDown && gearAmount > 0.92 ? 'DOWN' : (!flight.gearDown && gearAmount < 0.08 ? 'UP' : 'TRANSIT');

    const phase = game.phase === 'landing' ? 'FINAL APPROACH · RUNWAY 18' : 'COURSE · GOLDEN HOUR';
    this.el['phase-chip'].textContent = phase;
    this.el['phase-chip'].classList.toggle('is-final', game.phase === 'landing');
    this.el.stall.hidden = !game.stallActive;

    this.updateGuide(game);
  }

  updateGuide(game) {
    const guide = this.el.guide;
    if (game.state !== 'playing') {
      guide.classList.remove('is-visible');
      return;
    }
    const target = game.getGuideTarget();
    const camera = game.camera;
    camera.updateMatrixWorld(true);
    const camSpace = target.pos.clone().applyMatrix4(camera.matrixWorldInverse);
    const behind = camSpace.z > 0;
    const ndc = target.pos.clone().project(camera);
    let nx = ndc.x;
    let ny = ndc.y;
    if (behind) {
      nx = -nx;
      ny = -ny;
      if (Math.hypot(nx, ny) < 0.16) { nx = 0.72; ny = 0.12; }
    }
    const cx = clamp(nx, -0.86, 0.86);
    const cy = clamp(ny, -0.58, 0.72);
    const offscreen = behind || cx !== nx || cy !== ny || Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1;
    const width = window.innerWidth;
    const height = window.innerHeight;
    const px = (cx * 0.5 + 0.5) * width;
    const py = (-cy * 0.5 + 0.5) * height;
    guide.style.left = `${px.toFixed(1)}px`;
    guide.style.top = `${py.toFixed(1)}px`;
    guide.classList.add('is-visible');
    guide.classList.toggle('is-final', target.isRunway);
    const distance = Math.round(target.pos.distanceTo(game.flight.pos));
    this.el['guide-name'].textContent = target.name;
    this.el['guide-dist'].textContent = `${distance} m`;
    let angle = 180;
    if (offscreen) {
      angle = (Math.atan2(py - height / 2, px - width / 2) * 180) / Math.PI + 90;
    }
    this.el['guide-arrow'].style.transform = `rotate(${angle.toFixed(1)}deg)`;
  }
}
