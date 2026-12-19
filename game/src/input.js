const MONITORED_CODES = new Set([
  'KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyR', 'KeyF', 'KeyG', 'KeyB', 'KeyP', 'KeyM',
  'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'Equal', 'Minus',
  'NumpadAdd', 'NumpadSubtract', 'Space', 'Enter', 'Escape', 'ArrowUp', 'ArrowDown',
  'ArrowLeft', 'ArrowRight',
]);

const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));

export function createInput(canvas, options = {}) {
  const pressed = new Set();
  const onAction = options.onAction || (() => {});
  const onClick = options.onClick || (() => false);
  const state = {
    pressed,
    pointerDown: false,
    pointerStartX: 0,
    pointerStartY: 0,
    pointerX: 0,
    pointerY: 0,
    pointerMoved: false,
    pointerConsumed: false,
    mouseSteering: false,
    lastInputWasKeyboard: false,
  };

  const toCanvasPoint = (event) => {
    const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { left: 0, top: 0, width: canvas.width, height: canvas.height };
    const cssWidth = canvas.clientWidth || rect.width || canvas.width;
    const cssHeight = canvas.clientHeight || rect.height || canvas.height;
    const scaleX = cssWidth / Math.max(1, rect.width || cssWidth);
    const scaleY = cssHeight / Math.max(1, rect.height || cssHeight);
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
    };
  };

  window.addEventListener('keydown', (event) => {
    if (MONITORED_CODES.has(event.code)) {
      if (event.code === 'Space' || event.code.startsWith('Arrow')) event.preventDefault();
      if ((event.ctrlKey || event.metaKey) && ['KeyR', 'KeyW', 'KeyS'].includes(event.code)) event.preventDefault();
    }
    if (event.repeat) return;
    if (MONITORED_CODES.has(event.code)) pressed.add(event.code);
    state.lastInputWasKeyboard = true;

    if (event.code === 'KeyM') onAction('mute');
    else if (event.code === 'KeyP' || event.code === 'Escape') onAction('pause');
    else if (event.code === 'KeyG') onAction('gear');
    else if (event.code === 'Space' || event.code === 'KeyB') onAction('flaps');
    else if (event.code === 'Enter') onAction('enter');
  }, { passive: false });

  window.addEventListener('keyup', (event) => {
    pressed.delete(event.code);
  });

  window.addEventListener('blur', () => {
    pressed.clear();
    state.pointerDown = false;
    state.pointerMoved = false;
  });

  const handlePointerDown = (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    const point = toCanvasPoint(event);
    state.pointerDown = true;
    state.pointerStartX = point.x;
    state.pointerStartY = point.y;
    state.pointerX = point.x;
    state.pointerY = point.y;
    state.pointerMoved = false;
    state.pointerConsumed = Boolean(onClick(point.x, point.y, 'down'));
    if (canvas.focus) canvas.focus({ preventScroll: true });
    if (state.pointerConsumed) event.preventDefault();
  };

  const handlePointerMove = (event) => {
    if (!state.pointerDown) return;
    const point = toCanvasPoint(event);
    state.pointerX = point.x;
    state.pointerY = point.y;
    if (Math.hypot(point.x - state.pointerStartX, point.y - state.pointerStartY) > 14) state.pointerMoved = true;
  };

  const handlePointerUp = (event) => {
    if (!state.pointerDown) return;
    const point = toCanvasPoint(event);
    if (!state.pointerConsumed && !state.pointerMoved) {
      onClick(point.x, point.y, 'up');
    }
    state.pointerDown = false;
    state.pointerMoved = false;
    state.pointerConsumed = false;
    state.mouseSteering = false;
  };

  canvas.addEventListener('pointerdown', handlePointerDown);
  window.addEventListener('pointermove', handlePointerMove);
  window.addEventListener('pointerup', handlePointerUp);
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  function isDown(...codes) {
    return codes.some((code) => pressed.has(code));
  }

  function getControls(mode, width) {
    const climbKey = (isDown('KeyS', 'ArrowUp') ? 1 : 0) - (isDown('KeyW', 'ArrowDown') ? 1 : 0);
    const rollKey = (isDown('KeyD', 'ArrowRight') ? 1 : 0) - (isDown('KeyA', 'ArrowLeft') ? 1 : 0);
    const restartKey = (mode === 'ended' && (isDown('KeyR') || isDown('Enter'))) ? 1 : 0;
    const throttleKey =
      (isDown('ShiftLeft', 'ShiftRight', 'KeyR', 'Equal', 'NumpadAdd') ? 1 : 0) -
      (isDown('ControlLeft', 'ControlRight', 'KeyF', 'Minus', 'NumpadSubtract') ? 1 : 0);

    let roll = rollKey;
    let climb = climbKey;
    if (mode === 'playing' && state.pointerDown && !state.pointerConsumed && state.pointerMoved) {
      const deltaX = (state.pointerX - state.pointerStartX) / Math.max(120, width * 0.16);
      const deltaY = (state.pointerY - state.pointerStartY) / Math.max(100, width * 0.11);
      roll = clamp(deltaX, -1, 1);
      climb = clamp(-deltaY, -1, 1);
    }
    return {
      climb: clamp(climb, -1, 1),
      roll: clamp(roll, -1, 1),
      throttle: clamp(throttleKey, -1, 1),
      restart: restartKey > 0,
      airborne: true,
    };
  }

  function clear() {
    pressed.clear();
    state.pointerDown = false;
    state.pointerMoved = false;
  }

  return { state, getControls, clear, isDown };
}
