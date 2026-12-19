export class FlightAudio {
  constructor() {
    this.context = null;
    this.master = null;
    this.engineOsc = null;
    this.engineSub = null;
    this.engineGain = null;
    this.engineFilter = null;
    this.windSource = null;
    this.windGain = null;
    this.windFilter = null;
    this.muted = false;
    this.started = false;
    this.nextWarningBeep = 0;
    this.lofiWarning = false;
  }

  attachGestureListeners(target = window) {
    const unlock = () => {
      this.start();
      target.removeEventListener('pointerdown', unlock);
      target.removeEventListener('keydown', unlock);
      target.removeEventListener('touchstart', unlock);
    };
    target.addEventListener('pointerdown', unlock, { passive: true });
    target.addEventListener('keydown', unlock);
    target.addEventListener('touchstart', unlock, { passive: true });
  }

  start() {
    if (this.started) {
      if (this.context && this.context.state === 'suspended') this.context.resume().catch(() => {});
      return;
    }
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    try {
      const ctx = new AudioCtor();
      this.context = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.72;
      this.master.connect(ctx.destination);

      this.engineFilter = ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 380;
      this.engineFilter.Q.value = 0.8;
      this.engineGain = ctx.createGain();
      this.engineGain.gain.value = 0.0001;

      this.engineOsc = ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 78;
      this.engineSub = ctx.createOscillator();
      this.engineSub.type = 'triangle';
      this.engineSub.frequency.value = 39;
      const subGain = ctx.createGain();
      subGain.gain.value = 0.52;

      this.engineOsc.connect(this.engineFilter);
      this.engineSub.connect(subGain);
      subGain.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.master);
      this.engineOsc.start();
      this.engineSub.start();

      const bufferLength = Math.floor(ctx.sampleRate * 2);
      const noiseBuffer = ctx.createBuffer(1, bufferLength, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < bufferLength; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.035 * white) / 1.035;
        data[i] = last * 4.2;
      }
      this.windSource = ctx.createBufferSource();
      this.windSource.buffer = noiseBuffer;
      this.windSource.loop = true;
      this.windFilter = ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 560;
      this.windFilter.Q.value = 0.42;
      this.windGain = ctx.createGain();
      this.windGain.gain.value = 0.0001;
      this.windSource.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(this.master);
      this.windSource.start();

      this.started = true;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      this.engineOsc.frequency.setTargetAtTime(72, ctx.currentTime, 0.2);
    } catch {
      this.started = false;
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.context && this.master) {
      const now = this.context.currentTime;
      const value = this.muted ? 0 : 0.72;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(value, now, 0.025);
    }
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  update(engine = { throttle: 0.5, speed: 60, stall: 0, active: false, muted: false }) {
    if (!this.context || !this.engineOsc || !this.master) return;
    const now = this.context.currentTime;
    const active = engine.active ? 1 : 0;
    const throttle = Math.max(0, Math.min(1, engine.throttle ?? 0.5));
    const speed = Math.max(0, Math.min(160, engine.speed ?? 60));
    const stall = Math.max(0, Math.min(1, engine.stall ?? 0));
    const masterTarget = this.muted ? 0 : 0.72;
    this.master.gain.setTargetAtTime(masterTarget, now, 0.03);

    const baseFreq = 58 + throttle * 78 + speed * 0.16;
    this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.08);
    this.engineSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.1);
    this.engineFilter.frequency.setTargetAtTime(250 + throttle * 720 + speed * 2.4, now, 0.1);
    this.engineGain.gain.setTargetAtTime(active ? 0.028 + throttle * 0.055 : 0.0001, now, 0.12);
    this.windFilter.frequency.setTargetAtTime(420 + speed * 8.2, now, 0.15);
    this.windGain.gain.setTargetAtTime(active ? Math.max(0, speed - 25) * 0.00072 : 0.0001, now, 0.18);
  }

  playTone(frequency, duration, options = {}) {
    if (!this.context || !this.master || this.muted) return;
    const ctx = this.context;
    const now = ctx.currentTime + (options.delay || 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = options.type || 'sine';
    osc.frequency.setValueAtTime(frequency, now);
    if (options.endFrequency) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, options.endFrequency), now + duration);
    }
    const volume = options.volume ?? 0.16;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + (options.attack || 0.015));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + duration + 0.04);
  }

  noiseBurst(duration = 0.25, volume = 0.18, lowpass = 620, delay = 0) {
    if (!this.context || !this.master || this.muted) return;
    const ctx = this.context;
    const now = ctx.currentTime + delay;
    const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = lowpass;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start(now);
  }

  uiClick() {
    this.start();
    this.playTone(540, 0.07, { type: 'triangle', volume: 0.1, endFrequency: 740 });
  }

  ringChime(grade = 'DELIVERED') {
    const base = grade === 'BULLSEYE' ? 659.25 : 587.33;
    this.playTone(base, 0.26, { type: 'sine', volume: 0.16 });
    this.playTone(base * 1.25, 0.3, { type: 'sine', volume: 0.13, delay: 0.075 });
    this.playTone(base * 1.5, 0.42, { type: 'triangle', volume: 0.12, delay: 0.15 });
    if (grade === 'BULLSEYE') this.playTone(base * 2, 0.45, { type: 'sine', volume: 0.09, delay: 0.22 });
  }

  transitionChime() {
    this.playTone(392, 0.3, { type: 'sine', volume: 0.13 });
    this.playTone(523.25, 0.46, { type: 'triangle', volume: 0.13, delay: 0.13 });
  }

  warningBeep(urgent = false) {
    this.playTone(urgent ? 880 : 740, 0.095, { type: 'square', volume: urgent ? 0.075 : 0.055 });
  }

  landingThud(severity = 0.35) {
    this.noiseBurst(0.42, 0.26 + severity * 0.22, 260);
    this.playTone(72, 0.34, { type: 'sine', volume: 0.25, endFrequency: 42 });
    this.playTone(108, 0.18, { type: 'triangle', volume: 0.1, endFrequency: 66, delay: 0.03 });
  }

  successJingle() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((frequency, index) => {
      this.playTone(frequency, index === 3 ? 0.85 : 0.32, {
        type: index === 3 ? 'triangle' : 'sine',
        volume: 0.14,
        delay: index * 0.13,
      });
    });
    this.playTone(261.63, 0.85, { type: 'triangle', volume: 0.09, delay: 0.39 });
  }

  crashSound() {
    this.noiseBurst(0.85, 0.38, 340);
    this.playTone(180, 0.72, { type: 'sawtooth', volume: 0.2, endFrequency: 44 });
    this.playTone(92, 0.9, { type: 'triangle', volume: 0.18, endFrequency: 32, delay: 0.05 });
  }
}

export function createAudio() {
  return new FlightAudio();
}
