import { clamp, damp } from './utils.js';

const PREVENT_CODES = new Set([
  'Space', 'Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'
]);

export class Input {
  constructor(canvas, onAction) {
    this.canvas = canvas;
    this.onAction = onAction;
    this.keys = new Set();
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.dragging = false;
    this.pointerId = null;
    this.lastX = 0;
    this.lastY = 0;

    window.addEventListener('keydown', (event) => {
      if (PREVENT_CODES.has(event.code)) event.preventDefault();
      this.keys.add(event.code);
      if (!event.repeat && this.onAction) this.onAction(event.code, event);
    });
    window.addEventListener('keyup', (event) => {
      this.keys.delete(event.code);
    });
    window.addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.clear();
    });

    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      this.dragging = true;
      this.pointerId = event.pointerId;
      this.lastX = event.clientX;
      this.lastY = event.clientY;
      try { canvas.setPointerCapture(event.pointerId); } catch (_) { /* ignore */ }
    });
    window.addEventListener('pointermove', (event) => {
      if (!this.dragging || event.pointerId !== this.pointerId) return;
      const dx = event.clientX - this.lastX;
      const dy = event.clientY - this.lastY;
      this.lastX = event.clientX;
      this.lastY = event.clientY;
      this.lookYaw = clamp(this.lookYaw - dx * 0.0034, -0.95, 0.95);
      this.lookPitch = clamp(this.lookPitch - dy * 0.0025, -0.42, 0.5);
    });
    const endDrag = (event) => {
      if (event.pointerId !== this.pointerId) return;
      this.dragging = false;
      this.pointerId = null;
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  clear() {
    this.keys.clear();
    this.dragging = false;
    this.pointerId = null;
  }

  decayLook(dt) {
    if (this.dragging) return;
    this.lookYaw = damp(this.lookYaw, 0, 1.9, dt);
    this.lookPitch = damp(this.lookPitch, 0, 1.9, dt);
  }

  controls() {
    const k = this.keys;
    const pitch = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const bank = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const throttle = (k.has('ShiftLeft') || k.has('ShiftRight') || k.has('KeyR') ? 1 : 0)
      - (k.has('ControlLeft') || k.has('ControlRight') || k.has('KeyF') ? 1 : 0);
    return {
      pitch: clamp(pitch, -1, 1),
      bank: clamp(bank, -1, 1),
      throttle: clamp(throttle, -1, 1),
      brake: k.has('Space')
    };
  }
}
