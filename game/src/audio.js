import { clamp } from './utils.js';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.engineGain = null;
    this.engineFilter = null;
    this.osc1 = null;
    this.osc2 = null;
    this.windGain = null;
    this.windFilter = null;
    this.noiseBuffer = null;
    this.muted = false;
    this.stallCooldown = 0;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return this.ctx;
    }
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    try {
      this.ctx = new AudioCtor();
    } catch (_) {
      this.ctx = null;
      return null;
    }
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.56;
    this.master.connect(ctx.destination);

    this.noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 360;
    this.engineFilter.Q.value = 0.8;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);

    this.osc1 = ctx.createOscillator();
    this.osc1.type = 'sawtooth';
    this.osc1.frequency.value = 56;
    this.osc2 = ctx.createOscillator();
    this.osc2.type = 'triangle';
    this.osc2.frequency.value = 84;
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.52;
    this.osc1.connect(this.engineFilter);
    this.osc2.connect(osc2Gain);
    osc2Gain.connect(this.engineFilter);
    this.osc1.start();
    this.osc2.start();

    const windSource = ctx.createBufferSource();
    windSource.buffer = this.noiseBuffer;
    windSource.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 620;
    this.windFilter.Q.value = 0.65;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    windSource.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    windSource.start();
    return ctx;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.56, this.ctx.currentTime, 0.025);
    }
    return this.muted;
  }

  update(dt, info) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const playing = info.state === 'playing';
    const throttle = clamp(info.throttle, 0, 1);
    const speed = Math.max(0, info.speed);
    let engineTarget = 0;
    if (playing) engineTarget = 0.075 + throttle * 0.13;
    else if (info.state === 'paused') engineTarget = 0.02;
    else if (info.state === 'title') engineTarget = 0.024;
    this.engineGain.gain.setTargetAtTime(engineTarget, now, 0.08);
    this.engineFilter.frequency.setTargetAtTime(260 + throttle * 840 + speed * 4, now, 0.08);
    const base = 46 + throttle * 76 + speed * 0.34;
    this.osc1.frequency.setTargetAtTime(base, now, 0.06);
    this.osc2.frequency.setTargetAtTime(base * 1.505, now, 0.06);
    const windTarget = playing ? clamp(speed / 64, 0, 1) * 0.095 : 0;
    this.windGain.gain.setTargetAtTime(windTarget, now, 0.12);
    this.windFilter.frequency.setTargetAtTime(360 + speed * 19, now, 0.1);

    if (playing && info.stalling) {
      this.stallCooldown -= dt;
      if (this.stallCooldown <= 0) {
        this.stallBeep();
        this.stallCooldown = 0.52;
      }
    } else {
      this.stallCooldown = 0;
    }
  }

  tone(frequency, delay, duration, type = 'sine', volume = 0.14, endFrequency = null) {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, start);
    if (endFrequency !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), start + duration);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), start + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(start);
    osc.stop(start + duration + 0.04);
  }

  uiClick() {
    if (!this.ctx) return;
    this.tone(620, 0, 0.055, 'sine', 0.075, 460);
  }

  ringChime(center = false) {
    if (!this.ctx) return;
    const notes = center ? [659, 880, 1175, 1568] : [587, 880, 1175];
    notes.forEach((note, index) => this.tone(note, index * 0.055, 0.24, 'triangle', center ? 0.12 : 0.095));
    if (center) this.tone(2349, 0.19, 0.34, 'sine', 0.075);
  }

  stallBeep() {
    if (!this.ctx) return;
    this.tone(920, 0, 0.085, 'triangle', 0.105, 840);
    this.tone(1040, 0.105, 0.075, 'triangle', 0.075, 960);
  }

  crash() {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    this.tone(96, 0, 0.55, 'sine', 0.42, 30);
    this.tone(180, 0, 0.22, 'sawtooth', 0.16, 52);
    if (!this.noiseBuffer) return;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(680, now);
    filter.frequency.exponentialRampToValueAtTime(120, now + 0.55);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.34, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start(now);
    source.stop(now + 0.7);
  }

  success() {
    if (!this.ctx) return;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98];
    notes.forEach((note, index) => {
      this.tone(note, index * 0.105, 0.34, index < 2 ? 'triangle' : 'sine', 0.12);
      this.tone(note * 0.5, index * 0.105, 0.28, 'sine', 0.055);
    });
    this.tone(2093, 0.66, 0.62, 'sine', 0.1);
    this.tone(1046.5, 0.66, 0.66, 'triangle', 0.09);
  }
}
