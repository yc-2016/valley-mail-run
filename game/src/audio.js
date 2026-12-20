export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.engineGain = null;
    this.windGain = null;
    this.engineOsc = [];
    this.engineFilter = null;
    this.windFilter = null;
    this.ambientGain = null;
    this.muted = false;
    this.unlocked = false;
    this.lastWarning = 0;
    this.engineOn = false;
  }

  async unlock() {
    if (!this.ctx) this._create();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      try { await this.ctx.resume(); } catch (_) {}
    }
    this.unlocked = this.ctx.state === 'running';
  }

  _create() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch (_) {
      this.ctx = null;
      return;
    }
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.72;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 18;
    comp.ratio.value = 5;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    this.master.connect(comp);
    comp.connect(ctx.destination);

    // Engine growl: two detuned saws plus a sub triangle through a low-pass.
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 340;
    this.engineFilter.Q.value = 1.8;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);

    const specs = [
      { type: 'sawtooth', mult: 1.0, detune: -7, level: 0.28 },
      { type: 'sawtooth', mult: 1.5, detune: 5, level: 0.16 },
      { type: 'triangle', mult: 0.5, detune: 0, level: 0.28 },
    ];
    for (const s of specs) {
      const osc = ctx.createOscillator();
      osc.type = s.type;
      osc.frequency.value = 72 * s.mult;
      osc.detune.value = s.detune;
      const g = ctx.createGain();
      g.gain.value = s.level;
      osc.connect(g);
      g.connect(this.engineFilter);
      osc.start();
      this.engineOsc.push({ osc, mult: s.mult });
    }

    // Band-passed noise for airflow / rush.
    const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04;
      data[i] = last * 3.2;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    noise.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 520;
    this.windFilter.Q.value = 0.7;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    noise.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    noise.start();

    // Soft high-altitude dusk wind bed.
    const bed = ctx.createOscillator();
    bed.type = 'sine';
    bed.frequency.value = 54;
    const bedGain = ctx.createGain();
    bedGain.gain.value = 0.018;
    bed.connect(bedGain);
    bedGain.connect(this.master);
    bed.start();
  }

  setMuted(muted) {
    this.muted = !!muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.72, this.ctx.currentTime, 0.025);
    }
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  update(dt, state, active) {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const flying = active && state && (state.mode === 'flying' || state.mode === 'landed' || state.mode === 'crashed');
    if (flying && state.mode === 'flying') {
      const thr = state.throttle ?? 0.6;
      const spd = Math.min(1.3, (state.speed ?? 0) / 85);
      const base = 54 + thr * 64 + spd * 10;
      for (const e of this.engineOsc) {
        e.osc.frequency.setTargetAtTime(base * e.mult, now, 0.08);
      }
      this.engineFilter.frequency.setTargetAtTime(250 + thr * 780 + spd * 180, now, 0.09);
      this.engineGain.gain.setTargetAtTime(0.1 + thr * 0.17, now, 0.08);
      this.windGain.gain.setTargetAtTime(0.035 + spd * 0.13, now, 0.12);
      this.windFilter.frequency.setTargetAtTime(420 + spd * 720, now, 0.12);
    } else if (flying && state.mode === 'crashed') {
      this.engineGain.gain.setTargetAtTime(0.015, now, 0.12);
      this.windGain.gain.setTargetAtTime(0.01, now, 0.15);
    } else if (flying && state.mode === 'landed') {
      this.engineGain.gain.setTargetAtTime(0.05, now, 0.16);
      this.windGain.gain.setTargetAtTime(0.018, now, 0.16);
    } else {
      this.engineGain.gain.setTargetAtTime(0, now, 0.15);
      this.windGain.gain.setTargetAtTime(0, now, 0.18);
    }
  }

  _tone(freq, duration, opts = {}) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const t0 = ctx.currentTime + (opts.delay ?? 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = opts.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (opts.slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slideTo), t0 + duration);
    const peak = opts.gain ?? 0.16;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + (opts.attack ?? 0.012));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    let node = osc;
    if (opts.filter) {
      const f = ctx.createBiquadFilter();
      f.type = opts.filter;
      f.frequency.value = opts.filterFreq ?? 800;
      node.connect(f);
      node = f;
    }
    node.connect(gain);
    gain.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + duration + 0.03);
  }

  _noise(duration, peak, filterFreq = 900, type = 'lowpass', delay = 0) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(filterFreq, t0);
    f.frequency.exponentialRampToValueAtTime(Math.max(90, filterFreq * 0.35), t0 + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(peak, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(t0);
  }

  click() {
    this._tone(620, 0.055, { type: 'triangle', gain: 0.09, slideTo: 840 });
  }

  chime(center = false) {
    if (center) {
      [659.3, 987.8, 1318.5, 1975.5].forEach((f, i) => {
        this._tone(f, 0.6, { type: 'sine', gain: i === 0 ? 0.14 : 0.085, delay: i * 0.045 });
        this._tone(f * 2.005, 0.24, { type: 'triangle', gain: 0.028, delay: i * 0.045 });
      });
    } else {
      [523.3, 784, 1046.5].forEach((f, i) => {
        this._tone(f, 0.46, { type: 'sine', gain: i === 0 ? 0.12 : 0.075, delay: i * 0.05 });
      });
    }
  }

  ringMiss() {
    this._tone(210, 0.3, { type: 'sawtooth', gain: 0.055, slideTo: 130, filter: 'lowpass', filterFreq: 700 });
  }

  warning() {
    if (!this.ctx) return;
    const now = performance.now();
    if (now - this.lastWarning < 1300) return;
    this.lastWarning = now;
    this._tone(480, 0.12, { type: 'square', gain: 0.045 });
    this._tone(410, 0.14, { type: 'square', gain: 0.045, delay: 0.16 });
  }

  gear(down) {
    this._tone(down ? 150 : 190, 0.44, { type: 'sawtooth', gain: 0.06, slideTo: down ? 90 : 130, filter: 'lowpass', filterFreq: 480 });
    this._noise(0.36, 0.045, 520, 'bandpass', 0.24);
  }

  flaps(on) {
    this._tone(on ? 170 : 230, 0.3, { type: 'triangle', gain: 0.055, slideTo: on ? 120 : 160 });
    this._noise(0.25, 0.036, 780, 'bandpass', 0.04);
  }

  touchdown(smoothness = 0.7) {
    this._noise(0.18, 0.16 * (1.2 - smoothness * 0.5), 240, 'lowpass');
    this._tone(88, 0.24, { type: 'sine', gain: 0.18, slideTo: 48 });
    for (let i = 0; i < 4; i++) {
      this._tone(220 + i * 110, 0.1, { type: 'triangle', gain: 0.028, delay: 0.24 + i * 0.07 });
    }
    if (smoothness > 0.55) {
      this._tone(523.3, 0.32, { type: 'sine', gain: 0.06, delay: 0.36 });
      this._tone(784, 0.42, { type: 'sine', gain: 0.06, delay: 0.46 });
    }
  }

  success() {
    const notes = [392, 523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this._tone(f, 0.75, { type: 'triangle', gain: 0.12, delay: 0.15 + i * 0.115 });
      this._tone(f * 2, 0.4, { type: 'sine', gain: 0.04, delay: 0.15 + i * 0.115 });
    });
    [261.6, 329.6, 392].forEach((f) => {
      this._tone(f, 1.3, { type: 'sine', gain: 0.065, delay: 0.78 });
    });
  }

  crash() {
    this._noise(0.85, 0.34, 1200, 'lowpass');
    this._tone(120, 0.7, { type: 'sawtooth', gain: 0.16, slideTo: 34, filter: 'lowpass', filterFreq: 420 });
    this._tone(68, 0.9, { type: 'square', gain: 0.08, slideTo: 28, delay: 0.04 });
  }
}
