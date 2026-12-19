import { AIRSTRIP, TAU, clamp, lerp } from './world.js';
import { PAR_TIME, estimateRingValue, navigationInfo, scoreBreakdown, totalScore } from './missions.js';

const FONT_DISPLAY = '"Avenir Next", "Trebuchet MS", "Segoe UI", sans-serif';
const FONT_MONO = '"SFMono-Regular", Consolas, "Liberation Mono", monospace';
const GOLD = '#ffd082';
const GOLD_BRIGHT = '#ffe4aa';
const CREAM = '#f9edd4';
const MINT = '#8bf0c7';
const INK = '#10272c';
const ALERT = '#ff896d';

function font(size, weight = 600, mono = false) {
  return `${weight} ${Math.max(1, size)}px ${mono ? FONT_MONO : FONT_DISPLAY}`;
}

function rr(ctx, x, y, w, h, r) {
  const radius = Math.min(r, Math.abs(w) * 0.5, Math.abs(h) * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fillRR(ctx, x, y, w, h, r, fill, stroke = null, lineWidth = 1) {
  rr(ctx, x, y, w, h, r);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke(); }
}

function panel(ctx, x, y, w, h, r = 16, accent = 'rgba(247,220,172,0.2)') {
  ctx.save();
  ctx.shadowColor = 'rgba(5,15,20,0.34)';
  ctx.shadowBlur = 20;
  ctx.shadowOffsetY = 7;
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, 'rgba(20,45,47,0.88)');
  g.addColorStop(1, 'rgba(11,29,34,0.82)');
  fillRR(ctx, x, y, w, h, r, g, accent, 1);
  ctx.restore();
  ctx.save();
  const sheen = ctx.createLinearGradient(x, y, x + w, y);
  sheen.addColorStop(0, 'rgba(255,228,177,0.07)');
  sheen.addColorStop(0.5, 'rgba(255,228,177,0)');
  sheen.addColorStop(1, 'rgba(255,228,177,0.03)');
  fillRR(ctx, x + 1, y + 1, w - 2, h - 2, Math.max(0, r - 1), sheen, null);
  ctx.restore();
}

function text(ctx, str, x, y, options = {}) {
  ctx.save();
  ctx.font = font(options.size || 14, options.weight || 600, options.mono || false);
  ctx.textAlign = options.align || 'left';
  ctx.textBaseline = options.baseline || 'alphabetic';
  if (options.letterSpacing !== undefined) ctx.letterSpacing = `${options.letterSpacing}px`;
  if (options.shadow) {
    ctx.shadowColor = options.shadowColor || 'rgba(5,18,22,0.55)';
    ctx.shadowBlur = options.shadowBlur || 8;
    ctx.shadowOffsetY = options.shadowY || 2;
  }
  ctx.fillStyle = options.color || CREAM;
  ctx.fillText(str, x, y);
  ctx.restore();
}

function keycap(ctx, x, y, label, options = {}) {
  const size = options.size || 11;
  const h = options.height || Math.round(size * 2);
  const padX = options.padX || 8;
  ctx.save();
  ctx.font = font(size, 700, true);
  const w = options.width || Math.max(h, ctx.measureText(label).width + padX * 2);
  fillRR(ctx, x, y, w, h, 6, options.fill || 'rgba(249,232,195,0.11)', options.stroke || 'rgba(249,224,175,0.34)', 1);
  text(ctx, label, x + w * 0.5, y + h * 0.5 + 0.5, { size, weight: 700, mono: true, align: 'center', baseline: 'middle', color: options.color || GOLD_BRIGHT });
  ctx.restore();
  return w;
}

function formatScore(value) {
  return Math.max(0, Math.round(value)).toLocaleString('en-US');
}

function formatTime(seconds) {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe % 1) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function formatDistance(meters) {
  if (meters >= 1000) return `${(meters / 1000).toFixed(2)} km`;
  return `${Math.round(meters)} m`;
}

function headingDegrees(heading) {
  return ((heading * 180 / Math.PI) % 360 + 360) % 360;
}

function drawKeysCard(ctx, x, y, w, h, compact = false) {
  panel(ctx, x, y, w, h, 18, 'rgba(255,219,155,0.28)');
  text(ctx, 'FLIGHT MANUAL', x + 20, y + 25, { size: 10, weight: 800, color: GOLD, letterSpacing: 1.8 });
  text(ctx, 'Controls', x + 20, y + 46, { size: 22, weight: 800, color: CREAM });
  const rows = [
    [['W'], 'Nose down / descend'],
    [['S'], 'Climb / nose up'],
    [['A', 'D'], 'Bank left / right'],
    [['Shift', 'Ctrl'], 'Throttle up / down  ·  R / F, + / −'],
    [['G'], 'Lower / raise landing gear'],
    [['Space', 'B'], 'Cycle wing flaps'],
    [['P'], 'Pause flight'],
    [['M'], 'Mute engine & sound'],
  ];
  let cy = y + (compact ? 66 : 72);
  const rowH = compact ? 23 : 25;
  const keyH = compact ? 16 : 18;
  const keySize = compact ? 8.5 : 9.5;
  const labelSize = compact ? 10 : 11;
  for (const [keys, label] of rows) {
    let kx = x + 20;
    ctx.save();
    ctx.font = font(keySize, 700, true);
    const keyColumn = keys.reduce((acc, key) => acc + Math.max(keyH, ctx.measureText(key).width + 12) + 4, 0);
    ctx.restore();
    for (const key of keys) kx += keycap(ctx, kx, cy, key, { size: keySize, height: keyH, padX: 6 }) + 4;
    text(ctx, label, x + 20 + Math.max(84, keyColumn + 7), cy + keyH * 0.5 + 1, { size: labelSize, weight: 600, color: 'rgba(249,237,212,0.84)', baseline: 'middle' });
    cy += rowH;
  }
  const noteY = y + h - (compact ? 14 : 16);
  text(ctx, 'MOUSE DRAG steers · CLICK Start · Enter starts', x + 20, noteY, {
    size: compact ? 8.2 : 9.3, weight: 700, color: 'rgba(255,220,158,0.72)', letterSpacing: compact ? 0.35 : 0.55,
  });
}

function titleLayout(view) {
  const w = view.width;
  const h = view.height;
  const compact = w < 1040 || h < 680;
  const left = clamp(w * 0.055, 26, 84);
  const top = h * (compact ? 0.065 : 0.085);
  const titleSize = clamp(Math.min(w * 0.06, h * 0.108), 42, 88);
  const keysW = compact ? Math.min(318, w * 0.34) : Math.min(374, w * 0.31);
  const keysH = compact ? 270 : 318;
  const keysX = w - keysW - clamp(w * 0.04, 20, 64);
  const keysY = h - keysH - clamp(h * 0.048, 20, 44);
  const buttonW = compact ? 224 : 268;
  const buttonH = compact ? 50 : 58;
  const buttonX = left;
  const buttonY = compact ? Math.min(h * 0.72, keysY - 66) : Math.min(h * 0.82, h - 242, keysY + 104);
  return {
    left, top, titleSize, compact,
    keys: { x: keysX, y: keysY, w: keysW, h: keysH },
    buttons: [{ id: 'start', x: buttonX, y: buttonY, w: buttonW, h: buttonH }],
  };
}

function titleBriefingLines(compact) {
  if (compact) {
    return [
      'Golden hour is fading over Marrow Vale.',
      'Thread ten beacon rings above the river, then',
      'land the mail on Golden Valley Strip.',
    ];
  }
  return [
    'Golden hour is fading over Marrow Vale. Thread ten numbered beacon rings',
    'above the winding river, keep your airspeed alive, then bring the mail',
    'down safely on Golden Valley airstrip.',
  ];
}

function drawTitleHud(ctx, view, state) {
  const layout = titleLayout(view);
  const { left, top, titleSize, compact } = layout;
  const w = view.width;
  const h = view.height;
  const time = state.time || 0;

  const topWash = ctx.createLinearGradient(0, 0, 0, h);
  topWash.addColorStop(0, 'rgba(9,24,33,0.48)');
  topWash.addColorStop(0.45, 'rgba(9,24,33,0.08)');
  topWash.addColorStop(1, 'rgba(7,20,27,0.42)');
  ctx.fillStyle = topWash;
  ctx.fillRect(0, 0, w, h);

  const leftWash = ctx.createLinearGradient(0, 0, w * 0.62, 0);
  leftWash.addColorStop(0, 'rgba(7,21,29,0.62)');
  leftWash.addColorStop(0.62, 'rgba(7,21,29,0.22)');
  leftWash.addColorStop(1, 'rgba(7,21,29,0)');
  ctx.fillStyle = leftWash;
  ctx.fillRect(0, 0, w * 0.64, h);

  ctx.save();
  ctx.translate(left, top);
  ctx.fillStyle = GOLD;
  ctx.fillRect(0, 0, compact ? 30 : 42, 3);
  text(ctx, 'ROYAL POSTAL AIR SERVICE  ·  ROUTE 07', compact ? 46 : 58, 5, {
    size: compact ? 9.5 : 11, weight: 800, color: GOLD, letterSpacing: compact ? 1.4 : 2.1, shadow: true,
  });

  const lineHeight = titleSize * 0.94;
  text(ctx, 'VALLEY', 0, (compact ? 60 : 74) + titleSize * 0.5, {
    size: titleSize, weight: 800, color: '#fff1d0', letterSpacing: -titleSize * 0.035,
    shadow: true, shadowColor: 'rgba(8,23,28,0.58)', shadowBlur: 18, shadowY: 5,
  });
  const secondY = (compact ? 60 : 74) + titleSize * 0.5 + lineHeight;
  ctx.save();
  ctx.shadowColor = 'rgba(8,23,28,0.58)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 5;
  const grad = ctx.createLinearGradient(0, secondY - titleSize, 0, secondY + titleSize * 0.1);
  grad.addColorStop(0, '#ffe8b8');
  grad.addColorStop(0.55, '#ffd180');
  grad.addColorStop(1, '#e59a58');
  ctx.fillStyle = grad;
  ctx.font = font(titleSize, 800);
  ctx.letterSpacing = `${-titleSize * 0.035}px`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('MAIL RUN', 0, secondY);
  ctx.restore();

  const contentY = secondY + (compact ? 19 : 25);
  ctx.fillStyle = 'rgba(255,220,161,0.32)';
  ctx.fillRect(0, contentY, compact ? 370 : 478, 1);

  const briefing = titleBriefingLines(compact);
  briefing.forEach((line, i) => {
    text(ctx, line, 0, contentY + (compact ? 25 : 29) + i * (compact ? 18 : 22), {
      size: compact ? 11.5 : 13.5, weight: 500, color: 'rgba(251,239,215,0.88)', shadow: true, shadowBlur: 6,
    });
  });

  const chipY = contentY + (compact ? 88 : 114);
  const chips = compact
    ? [['10', 'BEACONS'], ['GOLDEN VALLEY', 'MARROW VALE'], ['1:50', 'PAR TIME']]
    : [['10', 'BEACON RINGS'], ['GOLDEN VALLEY', 'MARROW VALE'], ['1:50', 'PAR TIME'], ['2,400+', 'BONUS POINTS']];
  let chipX = 0;
  const chipH = compact ? 36 : 42;
  for (const [big, small] of chips) {
    ctx.save();
    ctx.font = font(compact ? 12 : 13.5, 800);
    const bigW = ctx.measureText(big).width;
    ctx.font = font(compact ? 8 : 8.5, 700);
    const smallW = ctx.measureText(small).width;
    const chipW = Math.max(bigW, smallW) + (compact ? 20 : 25);
    fillRR(ctx, chipX, chipY, chipW, chipH, 10, 'rgba(12,34,39,0.62)', 'rgba(255,221,163,0.23)', 1);
    text(ctx, big, chipX + chipW * 0.5, chipY + (compact ? 14 : 16), { size: compact ? 12 : 13.5, weight: 800, align: 'center', color: GOLD_BRIGHT });
    text(ctx, small, chipX + chipW * 0.5, chipY + (compact ? 27 : 31), { size: compact ? 7.5 : 8, weight: 700, align: 'center', color: 'rgba(247,230,199,0.58)', letterSpacing: 0.7 });
    ctx.restore();
    chipX += chipW + 8;
  }

  const btn = layout.buttons[0];
  const hover = state.hoveredButton === 'start';
  ctx.save();
  ctx.shadowColor = hover ? 'rgba(255,200,104,0.56)' : 'rgba(255,178,80,0.28)';
  ctx.shadowBlur = hover ? 28 : 18;
  ctx.shadowOffsetY = 8;
  const btnGrad = ctx.createLinearGradient(btn.x, btn.y, btn.x, btn.y + btn.h);
  btnGrad.addColorStop(0, hover ? '#ffe8b7' : '#ffe0a2');
  btnGrad.addColorStop(0.54, hover ? '#ffd17c' : '#ffc66b');
  btnGrad.addColorStop(1, hover ? '#e7a24e' : '#dd9444');
  fillRR(ctx, btn.x, btn.y, btn.w, btn.h, btn.h * 0.3, btnGrad, 'rgba(255,244,211,0.64)', 1.5);
  ctx.restore();
  const pulse = 0.5 + 0.5 * Math.sin(time * 3.4);
  ctx.save();
  ctx.globalAlpha = 0.23 + pulse * 0.11;
  fillRR(ctx, btn.x - 9, btn.y - 9, btn.w + 18, btn.h + 18, btn.h * 0.4, null, 'rgba(255,218,152,0.9)', 2);
  ctx.restore();
  text(ctx, 'START DELIVERY', btn.x + 27, btn.y + btn.h * 0.5 + 1, { size: btn.h * 0.29, weight: 800, color: '#2d241a', baseline: 'middle', letterSpacing: 1.1 });
  ctx.save();
  ctx.strokeStyle = '#2d241a';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const ax = btn.x + btn.w - 37;
  const ay = btn.y + btn.h * 0.5;
  ctx.beginPath();
  ctx.moveTo(ax - 9, ay);
  ctx.lineTo(ax + 8, ay);
  ctx.moveTo(ax + 2, ay - 6);
  ctx.lineTo(ax + 8, ay);
  ctx.lineTo(ax + 2, ay + 6);
  ctx.stroke();
  ctx.restore();
  text(ctx, 'or press ENTER  ·  audio starts on first click', btn.x + 2, btn.y + btn.h + 23, {
    size: compact ? 9.5 : 10.5, weight: 700, color: 'rgba(249,231,197,0.7)', letterSpacing: 0.45, shadow: true,
  });

  const statusX = btn.x + btn.w + 18;
  fillRR(ctx, statusX, btn.y + 7, compact ? 120 : 138, btn.h - 14, (btn.h - 14) * 0.5, 'rgba(11,34,39,0.6)', 'rgba(143,231,199,0.24)', 1);
  ctx.fillStyle = MINT;
  ctx.beginPath();
  ctx.arc(statusX + 16, btn.y + btn.h * 0.5, 3.2 + pulse * 0.8, 0, TAU);
  ctx.fill();
  text(ctx, 'VALLEY WX  CLEAR', statusX + 27, btn.y + btn.h * 0.5 + 1, {
    size: compact ? 7.8 : 8.3, weight: 800, color: 'rgba(231,249,233,0.8)', baseline: 'middle', letterSpacing: 0.35,
  });
  ctx.restore();

  drawKeysCard(ctx, layout.keys.x, layout.keys.y, layout.keys.w, layout.keys.h, compact);

  ctx.save();
  ctx.fillStyle = 'rgba(249,232,198,0.58)';
  ctx.font = font(compact ? 8.5 : 9.5, 700);
  ctx.letterSpacing = '1.2px';
  ctx.textAlign = 'right';
  ctx.fillText('LATE SUMMER  ·  GOLDEN HOUR', w - clamp(w * 0.04, 20, 64), h - 18);
  ctx.restore();

  return layout;
}

function instrumentLayout(view) {
  const compact = view.width < 1050 || view.height < 660;
  const scale = compact ? 0.86 : 1;
  const panelW = 588 * scale;
  const panelH = 144 * scale;
  const x = compact ? 14 : 22;
  const y = view.height - panelH - (compact ? 14 : 22);
  return { x, y, w: panelW, h: panelH, scale, compact };
}

function hudLayout(view, state) {
  const w = view.width;
  const h = view.height;
  const compact = w < 1050 || h < 660;
  const margin = compact ? 12 : 22;
  const topH = compact ? 72 : 86;
  const leftW = compact ? 236 : 280;
  const targetW = compact ? clamp(w * 0.31, 276, 340) : 372;
  const rightW = compact ? 224 : 258;
  const targetX = clamp(w * 0.5 - targetW * 0.5, margin + leftW + 10, w - margin - rightW - targetW - 10);
  const target = { x: targetX, y: margin, w: targetW, h: topH };
  const progress = { x: margin, y: margin, w: leftW, h: topH };
  const stats = { x: w - margin - rightW, y: margin, w: rightW, h: topH };
  const compass = { x: targetX + targetW * 0.5 - 190, y: margin + topH + (compact ? 5 : 9), w: 380, h: compact ? 26 : 30 };
  const instruments = instrumentLayout(view);
  const hintH = compact ? 26 : 30;
  const hint = { x: Math.max(instruments.x + instruments.w + 14, w * 0.5 - 310), y: h - hintH - margin, w: 0, h: hintH };
  hint.w = Math.max(260, Math.min(640, w - hint.x - margin));
  return { margin, compact, progress, target, stats, compass, instruments, hint, buttons: [] };
}

function drawProgressPanel(ctx, rect, state) {
  const { mission } = state;
  const { x, y, w, h } = rect;
  panel(ctx, x, y, w, h, 16);
  const pad = state.compact ? 13 : 16;
  ctx.save();
  ctx.fillStyle = 'rgba(255,204,118,0.14)';
  ctx.beginPath();
  ctx.arc(x + pad + 11, y + (state.compact ? 21 : 25), 12, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + pad + 11, y + (state.compact ? 14 : 18));
  ctx.lineTo(x + pad + 17, y + (state.compact ? 29 : 34));
  ctx.lineTo(x + pad + 11, y + (state.compact ? 26 : 31));
  ctx.lineTo(x + pad + 5, y + (state.compact ? 29 : 34));
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
  text(ctx, 'VALLEY MAIL RUN', x + pad + 31, y + (state.compact ? 18 : 20), { size: state.compact ? 8.2 : 9, weight: 800, color: 'rgba(255,221,160,0.8)', letterSpacing: 1.2 });
  text(ctx, `BEACONS  ${String(mission.completed).padStart(2, '0')} / ${mission.rings.length}`, x + pad + 31, y + (state.compact ? 35 : 40), { size: state.compact ? 12.5 : 14.5, weight: 800, color: CREAM });
  const scoreX = x + w - pad;
  text(ctx, 'SCORE', scoreX, y + (state.compact ? 18 : 20), { size: state.compact ? 7.5 : 8.2, weight: 800, color: 'rgba(249,234,206,0.54)', align: 'right', letterSpacing: 1.2 });
  text(ctx, formatScore(totalScore(mission)), scoreX, y + (state.compact ? 36 : 41), { size: state.compact ? 14 : 17, weight: 800, color: GOLD_BRIGHT, align: 'right', mono: true });

  const barX = x + pad;
  const barY = y + h - (state.compact ? 13 : 16);
  const barW = w - pad * 2;
  const barH = 4;
  fillRR(ctx, barX, barY, barW, barH, 2, 'rgba(245,226,190,0.14)');
  const ratio = mission.phase === 'rings' ? mission.completed / mission.rings.length : mission.result === 'success' ? 1 : mission.completed / mission.rings.length;
  if (ratio > 0) {
    const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    grad.addColorStop(0, '#f3a85c');
    grad.addColorStop(1, '#ffe09e');
    fillRR(ctx, barX, barY, Math.max(4, barW * ratio), barH, 2, mission.result === 'success' ? MINT : grad);
  }
  const tickGap = barW / mission.rings.length;
  ctx.fillStyle = 'rgba(11,29,33,0.8)';
  for (let i = 1; i < mission.rings.length; i++) ctx.fillRect(barX + tickGap * i - 0.6, barY, 1.2, barH);
}

function drawTargetPanel(ctx, rect, state) {
  const { x, y, w, h } = rect;
  const { mission, plane, nav, compact } = state;
  const landing = mission.phase !== 'rings';
  const accent = landing ? MINT : GOLD;
  panel(ctx, x, y, w, h, 18, landing ? 'rgba(139,240,199,0.48)' : 'rgba(255,205,119,0.5)');
  const pad = compact ? 13 : 16;
  const label = nav.kind === 'ring' ? `NEXT BEACON  ${String(nav.id).padStart(2, '0')}` : 'FINAL APPROACH  ·  AIRSTRIP';
  text(ctx, label, x + pad, y + (compact ? 18 : 20), { size: compact ? 8.4 : 9.2, weight: 800, color: accent, letterSpacing: 1.35 });
  text(ctx, formatDistance(nav.distance), x + pad, y + (compact ? 40 : 45), { size: compact ? 22 : 26, weight: 800, color: CREAM, mono: true });
  const valueY = y + (compact ? 55 : 63);
  let sub;
  if (landing) sub = 'GEAR DOWN  ·  LINE UP  ·  LAND';
  else {
    const est = estimateRingValue(mission.activeIndex, plane.y, plane.airspeed);
    sub = `POINT VALUE  ${formatScore(est)}  ·  CENTER BONUS`;
  }
  text(ctx, sub, x + pad, valueY, { size: compact ? 7.8 : 8.4, weight: 700, color: 'rgba(250,234,204,0.68)', letterSpacing: 0.45 });

  const dialR = compact ? 22 : 27;
  const dx = x + w - pad - dialR - 2;
  const dy = y + h * 0.5;
  ctx.save();
  ctx.fillStyle = 'rgba(7,24,29,0.66)';
  ctx.beginPath();
  ctx.arc(dx, dy, dialR + 3, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = landing ? 'rgba(139,240,199,0.5)' : 'rgba(255,209,128,0.58)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(dx, dy, dialR, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(249,234,206,0.22)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    ctx.beginPath();
    ctx.moveTo(dx + Math.cos(a) * (dialR - 5), dy + Math.sin(a) * (dialR - 5));
    ctx.lineTo(dx + Math.cos(a) * (dialR - 1.5), dy + Math.sin(a) * (dialR - 1.5));
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(dx, dy);
  ctx.rotate(nav.relativeBearing);
  ctx.shadowColor = accent;
  ctx.shadowBlur = 8;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(0, -(dialR - 7));
  ctx.lineTo(6.4, dialR - 11);
  ctx.lineTo(0, dialR - 15);
  ctx.lineTo(-6.4, dialR - 11);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = CREAM;
  ctx.beginPath();
  ctx.arc(dx, dy, 2.6, 0, TAU);
  ctx.fill();
  ctx.restore();
  text(ctx, `${nav.directionLabel} ${String(Math.round(headingDegrees(nav.bearing))).padStart(3, '0')}°`, dx, y + h + (compact ? 12 : 13), {
    size: compact ? 7.5 : 8, weight: 800, align: 'center', color: 'rgba(248,231,198,0.68)', letterSpacing: 0.7,
  });
}

function drawStatsPanel(ctx, rect, state) {
  const { x, y, w, h } = rect;
  const { mission, compact } = state;
  panel(ctx, x, y, w, h, 16);
  const pad = compact ? 13 : 16;
  text(ctx, 'MISSION TIME', x + pad, y + (compact ? 18 : 20), { size: compact ? 7.8 : 8.5, weight: 800, color: 'rgba(249,233,204,0.54)', letterSpacing: 1.2 });
  const parColor = mission.elapsed > PAR_TIME ? ALERT : GOLD_BRIGHT;
  text(ctx, formatTime(mission.elapsed), x + pad, y + (compact ? 40 : 45), { size: compact ? 20 : 23, weight: 800, color: parColor, mono: true });
  text(ctx, `PAR ${formatTime(PAR_TIME).slice(0, 5)}`, x + pad, y + (compact ? 54 : 62), { size: compact ? 7.3 : 8, weight: 700, color: 'rgba(249,233,204,0.48)', letterSpacing: 0.7 });
  const soundX = x + w - pad;
  text(ctx, state.muted ? 'SOUND OFF' : 'SOUND ON', soundX, y + (compact ? 18 : 20), { size: compact ? 7.2 : 7.8, weight: 800, color: state.muted ? ALERT : 'rgba(139,240,199,0.8)', align: 'right', letterSpacing: 0.9 });
  text(ctx, `WIND 04  ·  VIS 12 KM`, soundX, y + (compact ? 33 : 36), { size: compact ? 6.6 : 7.2, weight: 700, color: 'rgba(249,233,204,0.45)', align: 'right', letterSpacing: 0.35 });
  const load = Math.round((mission.completed / mission.rings.length) * 100);
  text(ctx, `MAIL LOAD ${mission.phase === 'rings' ? load : 100}%`, soundX, y + (compact ? 54 : 61), { size: compact ? 8.2 : 9, weight: 800, color: mission.phase === 'rings' ? GOLD : MINT, align: 'right', mono: true });
}

function drawCompassStrip(ctx, rect, state) {
  const { x, y, w, h } = rect;
  const { plane, nav } = state;
  ctx.save();
  fillRR(ctx, x, y, w, h, h * 0.5, 'rgba(10,30,35,0.72)', 'rgba(245,221,177,0.18)', 1);
  ctx.beginPath();
  rr(ctx, x, y, w, h, h * 0.5);
  ctx.clip();
  const centerX = x + w * 0.5;
  const headingDeg = headingDegrees(plane.heading);
  const pxPerDeg = w / 112;
  const cardinals = [[0, 'N'], [45, 'NE'], [90, 'E'], [135, 'SE'], [180, 'S'], [225, 'SW'], [270, 'W'], [315, 'NW']];
  for (let deg = Math.ceil((headingDeg - 58) / 5) * 5; deg <= headingDeg + 58; deg += 5) {
    const delta = deg - headingDeg;
    const px = centerX + delta * pxPerDeg;
    const normalized = ((deg % 360) + 360) % 360;
    const major = normalized % 45 === 0;
    const mid = normalized % 15 === 0;
    ctx.strokeStyle = major ? 'rgba(255,224,168,0.72)' : mid ? 'rgba(249,233,204,0.46)' : 'rgba(249,233,204,0.22)';
    ctx.lineWidth = major ? 1.6 : 1;
    ctx.beginPath();
    ctx.moveTo(px, y + (major ? 4 : mid ? 8 : 11));
    ctx.lineTo(px, y + (major ? 14 : mid ? 14 : 14));
    ctx.stroke();
    if (major) {
      const label = cardinals.find((entry) => entry[0] === normalized)?.[1];
      text(ctx, label, px, y + h - 5, {
        size: label === 'N' ? 10 : 9.2, weight: label === 'N' ? 800 : 700,
        align: 'center', baseline: 'bottom', color: label === 'N' ? GOLD_BRIGHT : 'rgba(249,235,207,0.8)',
      });
    } else if (mid) {
      text(ctx, String(normalized).padStart(3, '0'), px, y + h - 6, {
        size: 6.6, weight: 700, align: 'center', baseline: 'bottom', color: 'rgba(249,235,207,0.44)', mono: true,
      });
    }
  }
  const rel = clamp((nav.relativeBearing * 180 / Math.PI), -55, 55);
  const bx = centerX + rel * pxPerDeg;
  ctx.fillStyle = nav.kind === 'ring' ? GOLD : MINT;
  ctx.beginPath();
  ctx.moveTo(bx, y + h - 1);
  ctx.lineTo(bx - 4.5, y + h - 7);
  ctx.lineTo(bx + 4.5, y + h - 7);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.fillStyle = GOLD_BRIGHT;
  ctx.beginPath();
  ctx.moveTo(centerX, y - 1);
  ctx.lineTo(centerX - 4, y - 7);
  ctx.lineTo(centerX + 4, y - 7);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  const degText = String(Math.round(headingDeg) % 360).padStart(3, '0');
  text(ctx, degText, centerX, y + h * 0.49, { size: 10, weight: 800, align: 'center', baseline: 'middle', color: CREAM, mono: true, shadow: true });
}

function drawAttitude(ctx, x, y, size, plane) {
  ctx.save();
  fillRR(ctx, x, y, size, size, 14, 'rgba(8,23,28,0.85)', 'rgba(246,223,181,0.24)', 1);
  ctx.save();
  rr(ctx, x + 2, y + 2, size - 4, size - 4, 12);
  ctx.clip();
  const cx = x + size * 0.5;
  const cy = y + size * 0.5;
  ctx.translate(cx, cy);
  ctx.rotate(-plane.bank);
  const pitchPx = clamp(plane.pitch / 0.55, -1, 1) * size * 0.36;
  ctx.translate(0, pitchPx);
  const sky = ctx.createLinearGradient(0, -size, 0, 0);
  sky.addColorStop(0, '#214d70');
  sky.addColorStop(0.72, '#5d9aae');
  sky.addColorStop(1, '#a5c7c2');
  ctx.fillStyle = sky;
  ctx.fillRect(-size, -size * 1.5, size * 2, size * 1.5);
  const ground = ctx.createLinearGradient(0, 0, 0, size * 1.5);
  ground.addColorStop(0, '#8b6f4c');
  ground.addColorStop(0.35, '#66543d');
  ground.addColorStop(1, '#3a352c');
  ctx.fillStyle = ground;
  ctx.fillRect(-size, 0, size * 2, size * 1.5);
  ctx.strokeStyle = 'rgba(255,241,208,0.92)';
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.moveTo(-size, 0);
  ctx.lineTo(size, 0);
  ctx.stroke();
  for (const offset of [-0.18, -0.36, 0.18, 0.36]) {
    const py = offset * size;
    ctx.strokeStyle = 'rgba(255,243,215,0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-size * 0.16, py);
    ctx.lineTo(size * 0.16, py);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.translate(x + size * 0.5, y + size * 0.5);
  ctx.strokeStyle = '#ffe2a6';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-size * 0.27, 0);
  ctx.lineTo(-size * 0.1, 0);
  ctx.lineTo(-size * 0.045, size * 0.055);
  ctx.lineTo(0, size * 0.025);
  ctx.lineTo(size * 0.045, size * 0.055);
  ctx.lineTo(size * 0.1, 0);
  ctx.lineTo(size * 0.27, 0);
  ctx.stroke();
  ctx.fillStyle = GOLD_BRIGHT;
  ctx.beginPath();
  ctx.arc(0, 0, 2.3, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = 'rgba(249,225,180,0.3)';
  ctx.lineWidth = 1;
  const ticks = 12;
  for (let i = 0; i < ticks; i++) {
    const a = -Math.PI * 0.92 + (i / (ticks - 1)) * Math.PI * 0.84;
    const r0 = size * 0.455;
    const r1 = size * (i % 3 === 0 ? 0.42 : 0.435);
    ctx.beginPath();
    ctx.moveTo(x + size * 0.5 + Math.cos(a) * r0, y + size * 0.5 + Math.sin(a) * r0);
    ctx.lineTo(x + size * 0.5 + Math.cos(a) * r1, y + size * 0.5 + Math.sin(a) * r1);
    ctx.stroke();
  }
  text(ctx, 'ATT', x + size * 0.5, y + size - 7, { size: 7.2, weight: 800, align: 'center', color: 'rgba(255,236,201,0.65)', letterSpacing: 1.1 });
  ctx.restore();
}

function drawTape(ctx, x, y, w, h, label, valueText, value, min, max, majorStep, unit, accent = GOLD_BRIGHT) {
  ctx.save();
  fillRR(ctx, x, y, w, h, 12, 'rgba(8,23,28,0.74)', 'rgba(246,223,181,0.16)', 1);
  ctx.beginPath();
  rr(ctx, x, y, w, h, 12);
  ctx.clip();
  text(ctx, label, x + 9, y + 15, { size: 7.4, weight: 800, color: 'rgba(249,233,204,0.55)', letterSpacing: 0.9 });
  const norm = clamp((value - min) / (max - min), 0, 1);
  const tapeX = x + w - 13;
  const tapeTop = y + 24;
  const tapeH = h - 34;
  const rangeVisible = majorStep * 4;
  const centerVal = clamp(value, min + rangeVisible * 0.2, max - rangeVisible * 0.2);
  ctx.strokeStyle = 'rgba(249,233,204,0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(tapeX, tapeTop);
  ctx.lineTo(tapeX, tapeTop + tapeH);
  ctx.stroke();
  const first = Math.floor((centerVal - rangeVisible * 0.5) / majorStep) * majorStep;
  for (let v = first; v <= centerVal + rangeVisible * 0.5 + 0.001; v += majorStep / 2) {
    if (v < min || v > max) continue;
    const py = tapeTop + tapeH * 0.5 - ((v - centerVal) / rangeVisible) * tapeH;
    if (py < tapeTop - 2 || py > tapeTop + tapeH + 2) continue;
    const major = Math.abs(v % majorStep) < 0.001;
    ctx.strokeStyle = major ? 'rgba(249,233,204,0.62)' : 'rgba(249,233,204,0.28)';
    ctx.beginPath();
    ctx.moveTo(tapeX - (major ? 9 : 5), py);
    ctx.lineTo(tapeX, py);
    ctx.stroke();
  }
  const pointerY = tapeTop + tapeH * 0.5;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(tapeX + 1, pointerY);
  ctx.lineTo(tapeX - 7, pointerY - 4.5);
  ctx.lineTo(tapeX - 7, pointerY + 4.5);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(8,23,28,0.78)';
  fillRR(ctx, x + 7, pointerY - 17, w - 27, 32, 8, 'rgba(8,23,28,0.7)', null);
  text(ctx, valueText, x + 11, pointerY + 1, { size: w < 95 ? 18 : 21, weight: 800, color: CREAM, mono: true, baseline: 'middle' });
  text(ctx, unit, x + w - 12, y + h - 8, { size: 7, weight: 800, color: accent, align: 'right', letterSpacing: 0.7 });
  if (norm < 0.12) {
    ctx.fillStyle = 'rgba(255,124,96,0.16)';
    ctx.fillRect(x, y + h * 0.55, w, h * 0.45);
  }
  ctx.restore();
}

function drawInstrumentPanel(ctx, layout, state) {
  const { x, y, w, h, scale } = layout;
  const { plane, mission, compact } = state;
  panel(ctx, x, y, w, h, 18, 'rgba(247,220,172,0.22)');
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  const attitudeSize = 112;
  drawAttitude(ctx, 16, 16, attitudeSize, plane);
  const speed = Math.round(plane.airspeed);
  drawTape(ctx, 142, 16, 98, 112, 'AIRSPEED', String(speed), plane.airspeed, 20, 150, 20, 'KTS', plane.stallWarning ? ALERT : GOLD_BRIGHT);
  drawTape(ctx, 252, 16, 104, 112, 'ALTITUDE', String(Math.max(0, Math.round(plane.y * 3.28084))), plane.y, 0, 480, 50, 'FT MSL', GOLD_BRIGHT);

  const tx = 370;
  const ty = 16;
  const tw = 58;
  fillRR(ctx, tx, ty, tw, 112, 12, 'rgba(8,23,28,0.74)', 'rgba(246,223,181,0.16)', 1);
  text(ctx, 'THR', tx + 9, ty + 15, { size: 7.4, weight: 800, color: 'rgba(249,233,204,0.55)', letterSpacing: 0.9 });
  text(ctx, `${Math.round(plane.throttle * 100)}%`, tx + tw * 0.5, ty + 32, { size: 13, weight: 800, align: 'center', color: CREAM, mono: true });
  const barX = tx + 15;
  const barY = ty + 42;
  const barW = tw - 30;
  const barH = 54;
  fillRR(ctx, barX, barY, barW, barH, 5, 'rgba(246,225,185,0.13)');
  const th = Math.max(3, barH * plane.throttle);
  const tg = ctx.createLinearGradient(0, barY + barH - th, 0, barY + barH);
  tg.addColorStop(0, '#ffe4aa');
  tg.addColorStop(0.55, '#f4b55f');
  tg.addColorStop(1, '#d37a3d');
  fillRR(ctx, barX, barY + barH - th, barW, th, 4, tg);
  for (let i = 1; i < 4; i++) {
    ctx.fillStyle = 'rgba(8,23,28,0.65)';
    ctx.fillRect(barX, barY + (barH / 4) * i - 0.6, barW, 1.2);
  }
  text(ctx, 'PWR', tx + tw * 0.5, ty + 107, { size: 6.8, weight: 800, align: 'center', color: 'rgba(249,233,204,0.46)', letterSpacing: 0.8 });

  const gx = 440;
  const gy = 16;
  const gw = 132;
  fillRR(ctx, gx, gy, gw, 112, 12, 'rgba(8,23,28,0.74)', 'rgba(246,223,181,0.16)', 1);
  const gearDown = plane.gear > 0.82;
  const gearMoving = plane.gear > 0.12 && plane.gear < 0.82;
  const gearLabel = gearMoving ? 'GEAR  MOVING' : gearDown ? 'GEAR  DOWN' : 'GEAR  UP';
  const gearColor = gearDown ? MINT : gearMoving ? GOLD_BRIGHT : ALERT;
  fillRR(ctx, gx + 8, gy + 8, gw - 16, 30, 8, 'rgba(139,240,199,0.08)', `${gearColor}66`, 1);
  ctx.fillStyle = gearColor;
  ctx.beginPath();
  ctx.arc(gx + 21, gy + 23, 4, 0, TAU);
  ctx.fill();
  text(ctx, gearLabel, gx + 32, gy + 27.5, { size: 10, weight: 800, color: gearColor, letterSpacing: 0.6 });

  const flapNames = ['FLAPS  UP', 'FLAPS  1', 'FLAPS  FULL'];
  const flapColor = plane.flapsStage > 0 ? GOLD_BRIGHT : 'rgba(249,233,204,0.72)';
  fillRR(ctx, gx + 8, gy + 44, gw - 16, 28, 8, 'rgba(255,209,128,0.06)', 'rgba(247,220,172,0.16)', 1);
  text(ctx, flapNames[plane.flapsStage], gx + 18, gy + 62, { size: 9.5, weight: 800, color: flapColor, letterSpacing: 0.55 });
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i <= plane.flapsStage ? GOLD_BRIGHT : 'rgba(249,233,204,0.16)';
    ctx.beginPath();
    ctx.arc(gx + gw - 35 + i * 10, gy + 58, 3, 0, TAU);
    ctx.fill();
  }

  const verdict = mission.phase === 'landing' ? (plane.gearDown ? 'CLEARED · GEAR DOWN' : 'WARNING · GEAR UP') : 'DELIVER THE MAIL';
  const verdictColor = mission.phase === 'landing' ? (plane.gearDown ? MINT : ALERT) : 'rgba(249,233,204,0.58)';
  text(ctx, verdict, gx + 10, gy + 93, { size: 7.8, weight: 800, color: verdictColor, letterSpacing: 0.65 });
  if (plane.stallWarning) {
    ctx.fillStyle = `rgba(255,121,94,${0.7 + 0.3 * Math.sin((state.time || 0) * 10)})`;
    ctx.beginPath();
    ctx.arc(gx + gw - 12, gy + 90, 4, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawHintBar(ctx, rect, state) {
  const { x, y, w, h, compact } = state;
  ctx.save();
  fillRR(ctx, x, y, w, h, h * 0.5, 'rgba(9,28,33,0.72)', 'rgba(246,222,177,0.18)', 1);
  const parts = compact
    ? [[['W'], 'dive'], [['S'], 'climb'], [['A/D'], 'bank'], [['G'], 'gear'], [['SPACE'], 'flaps'], [['P'], 'pause'], [['M'], 'mute']]
    : [[['W'], 'nose down'], [['S'], 'climb'], [['A/D'], 'bank'], [['SHIFT/CTRL'], 'throttle'], [['G'], 'gear'], [['SPACE'], 'flaps'], [['P'], 'pause'], [['M'], 'mute']];
  ctx.font = font(compact ? 8.3 : 9, 700);
  const widths = parts.map(([keys, label]) => {
    const keyW = keys.reduce((acc, key) => acc + Math.max(compact ? 17 : 19, ctx.measureText(key).width + 8) + 3, 0);
    return keyW + 3 + ctx.measureText(label).width + (compact ? 10 : 16);
  });
  const totalW = widths.reduce((a, b) => a + b, 0);
  let cx = x + Math.max(12, (w - totalW) * 0.5);
  parts.forEach(([keys, label], idx) => {
    let kx = cx;
    for (const key of keys) kx += keycap(ctx, kx, y + (h - (compact ? 17 : 19)) * 0.5, key, { size: compact ? 7.3 : 8, height: compact ? 17 : 19, padX: 4 }) + 3;
    text(ctx, label, kx + 3, y + h * 0.5 + 0.5, { size: compact ? 8.2 : 9.1, weight: 700, color: 'rgba(249,236,211,0.8)', baseline: 'middle' });
    cx += widths[idx];
  });
  ctx.restore();
}

function drawCompassTape(ctx, state) {
  const { plane, mission, nav } = state;
  const { x, y, w, h, compact } = state.layout;
  const targetX = x + w - 44;
  const targetY = y + h * 0.5;
  const accent = mission.phase === 'landing' ? MINT : GOLD;
  ctx.save();
  ctx.fillStyle = 'rgba(10,30,35,0.7)';
  ctx.beginPath();
  ctx.arc(targetX, targetY, compact ? 17 : 20, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = `${accent}88`;
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.translate(targetX, targetY);
  ctx.rotate(nav.relativeBearing);
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(0, compact ? -10 : -12);
  ctx.lineTo(compact ? 4.2 : 5, compact ? 7 : 8.5);
  ctx.lineTo(0, compact ? 4 : 5);
  ctx.lineTo(compact ? -4.2 : -5, compact ? 7 : 8.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  text(ctx, `${nav.directionLabel}  ${formatDistance(nav.distance)}`, targetX - (compact ? 25 : 28), targetY + 1, {
    size: compact ? 7.6 : 8.2, weight: 800, align: 'right', baseline: 'middle', color: 'rgba(249,235,207,0.82)', letterSpacing: 0.45,
  });
}

function drawWarnings(ctx, view, state) {
  const { plane, mission, nav, compact, time } = state;
  const pulse = 0.62 + 0.38 * Math.sin(time * 9);
  let warning = null;
  if (plane.stallWarning && !mission.result) {
    warning = { text: 'STALL WARNING  ·  ADD POWER & LOWER NOSE', color: '#ff8b6e', bg: 'rgba(100,28,22,0.86)' };
  } else if (mission.phase === 'landing' && !plane.gearDown && !mission.result) {
    warning = { text: 'GEAR UP  ·  PRESS G TO LOWER LANDING GEAR', color: '#ffd487', bg: 'rgba(89,59,17,0.86)' };
  }
  if (warning) {
    const w = Math.min(compact ? 340 : 430, view.width - 40);
    const x = view.width * 0.5 - w * 0.5;
    const y = view.height * 0.19;
    ctx.save();
    ctx.globalAlpha = pulse;
    fillRR(ctx, x, y, w, compact ? 30 : 34, 17, warning.bg, warning.color, 1.4);
    ctx.fillStyle = warning.color;
    ctx.beginPath();
    ctx.moveTo(x + 20, y + (compact ? 9 : 10));
    ctx.lineTo(x + 28, y + (compact ? 22 : 25));
    ctx.lineTo(x + 12, y + (compact ? 22 : 25));
    ctx.closePath();
    ctx.fill();
    text(ctx, '!', x + 20, y + (compact ? 20.5 : 23), { size: 11, weight: 800, align: 'center', baseline: 'middle', color: warning.bg });
    text(ctx, warning.text, x + 36, y + (compact ? 16 : 18), { size: compact ? 9.2 : 10, weight: 800, color: warning.color, baseline: 'middle', letterSpacing: 0.65 });
    ctx.restore();
  }
  if (mission.phase === 'landing' && !mission.result) {
    const promptY = view.height - (compact ? 60 : 68);
    const msg = plane.gearDown ? 'FINAL APPROACH  ·  ALIGN WITH STRIP  ·  FLARE AT THE NUMBERS' : 'FINAL APPROACH  ·  LOWER GEAR [G]  ·  ALIGN WITH STRIP';
    const pw = compact ? 390 : 490;
    ctx.save();
    fillRR(ctx, view.width * 0.5 - pw * 0.5, promptY, pw, compact ? 24 : 27, 14, 'rgba(9,31,34,0.8)', plane.gearDown ? 'rgba(139,240,199,0.42)' : 'rgba(255,203,113,0.42)', 1);
    text(ctx, msg, view.width * 0.5, promptY + (compact ? 12.5 : 14), { size: compact ? 8.2 : 8.8, weight: 800, align: 'center', baseline: 'middle', color: plane.gearDown ? MINT : GOLD_BRIGHT, letterSpacing: 0.7 });
    ctx.restore();
  }
  if (state.banner && state.banner.until > time) {
    const age = time - state.banner.started;
    const alpha = clamp(age / 0.22, 0, 1) * clamp((state.banner.until - time) / 0.45, 0, 1);
    const bw = compact ? 360 : 440;
    const bx = view.width * 0.5 - bw * 0.5;
    const by = view.height * 0.245;
    ctx.save();
    ctx.globalAlpha = alpha;
    const isGood = state.banner.tone !== 'alert';
    panel(ctx, bx, by, bw, compact ? 52 : 58, 16, isGood ? 'rgba(255,211,133,0.6)' : 'rgba(255,143,111,0.6)');
    text(ctx, state.banner.title, view.width * 0.5, by + (compact ? 21 : 24), { size: compact ? 15 : 17, weight: 800, align: 'center', color: isGood ? GOLD_BRIGHT : ALERT, letterSpacing: 1 });
    text(ctx, state.banner.subtitle, view.width * 0.5, by + (compact ? 39 : 44), { size: compact ? 8.5 : 9.2, weight: 700, align: 'center', color: 'rgba(250,236,208,0.82)', letterSpacing: 0.7 });
    ctx.restore();
  }
}

function drawPauseOverlay(ctx, view, layout, state) {
  ctx.save();
  ctx.fillStyle = 'rgba(5,18,23,0.62)';
  ctx.fillRect(0, 0, view.width, view.height);
  const cardW = Math.min(500, view.width - 40);
  const cardH = 300;
  const x = view.width * 0.5 - cardW * 0.5;
  const y = view.height * 0.5 - cardH * 0.5;
  panel(ctx, x, y, cardW, cardH, 22, 'rgba(255,214,143,0.4)');
  text(ctx, 'FLIGHT PAUSED', view.width * 0.5, y + 48, { size: 12, weight: 800, align: 'center', color: GOLD, letterSpacing: 2.2 });
  text(ctx, 'Golden hour can wait.', view.width * 0.5, y + 88, { size: 31, weight: 800, align: 'center', color: CREAM });
  text(ctx, 'The mail plane is holding position over Marrow Vale.', view.width * 0.5, y + 118, { size: 12, weight: 500, align: 'center', color: 'rgba(249,235,209,0.72)' });
  const btnW = 210;
  const btnH = 48;
  const btnX = view.width * 0.5 - btnW * 0.5;
  const btnY = y + 154;
  layout.buttons.push({ id: 'resume', x: btnX, y: btnY, w: btnW, h: btnH });
  const hover = state.hoveredButton === 'resume';
  const g = ctx.createLinearGradient(btnX, btnY, btnX, btnY + btnH);
  g.addColorStop(0, hover ? '#ffe8b7' : '#ffe0a0');
  g.addColorStop(1, hover ? '#e9a653' : '#dd9845');
  fillRR(ctx, btnX, btnY, btnW, btnH, 15, g, 'rgba(255,246,218,0.7)', 1.3);
  text(ctx, 'RESUME FLIGHT', view.width * 0.5, btnY + btnH * 0.5 + 1, { size: 14, weight: 800, align: 'center', baseline: 'middle', color: '#2c241b', letterSpacing: 0.8 });
  text(ctx, 'Press P or Esc to resume', view.width * 0.5, y + 232, { size: 10, weight: 700, align: 'center', color: 'rgba(249,235,209,0.58)', letterSpacing: 0.5 });
  text(ctx, 'W / S pitch   ·   A / D bank   ·   Shift / Ctrl throttle   ·   G gear   ·   Space / B flaps   ·   M mute', view.width * 0.5, y + 262, { size: 8.8, weight: 700, align: 'center', color: 'rgba(249,235,209,0.46)' });
  ctx.restore();
}

function endLayout(view) {
  const compact = view.height < 680;
  const cardW = Math.min(780, view.width - 36);
  const cardH = Math.min(compact ? 610 : 668, view.height - 24);
  const x = view.width * 0.5 - cardW * 0.5;
  const y = view.height * 0.5 - cardH * 0.5;
  const buttonH = compact ? 46 : 52;
  const buttonW = compact ? 172 : 190;
  const gap = 12;
  const btnY = y + cardH - buttonH - (compact ? 20 : 24);
  const totalW = buttonW * 2 + gap;
  const buttons = [
    { id: 'restart', x: view.width * 0.5 - totalW * 0.5, y: btnY, w: buttonW, h: buttonH },
    { id: 'title', x: view.width * 0.5 + gap * 0.5, y: btnY, w: buttonW, h: buttonH },
  ];
  return { x, y, w: cardW, h: cardH, compact, buttons };
}

function drawEndScreen(ctx, view, state, crash = false) {
  const layout = endLayout(view);
  const { x, y, w, h, compact, buttons } = layout;
  const { mission, plane } = state;
  ctx.save();
  ctx.fillStyle = crash ? 'rgba(22,10,10,0.68)' : 'rgba(5,20,24,0.62)';
  ctx.fillRect(0, 0, view.width, view.height);
  const glow = ctx.createRadialGradient(view.width * 0.5, view.height * 0.38, 40, view.width * 0.5, view.height * 0.38, w * 0.72);
  glow.addColorStop(0, crash ? 'rgba(255,117,91,0.13)' : 'rgba(255,201,116,0.14)');
  glow.addColorStop(1, 'rgba(10,27,32,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, view.width, view.height);
  panel(ctx, x, y, w, h, 24, crash ? 'rgba(255,134,105,0.5)' : 'rgba(255,214,143,0.55)');

  const pad = compact ? 26 : 34;
  const accent = crash ? ALERT : GOLD;
  const badge = crash ? 'DELIVERY INTERRUPTED' : 'ROUTE COMPLETE  ·  ALL MAIL DELIVERED';
  text(ctx, badge, x + pad, y + (compact ? 34 : 40), { size: compact ? 9 : 10, weight: 800, color: accent, letterSpacing: 1.9 });
  const heading = crash ? 'MAIL RUN DOWN' : 'MAIL DELIVERED!';
  text(ctx, heading, x + pad, y + (compact ? 74 : 84), { size: compact ? 34 : 42, weight: 800, color: crash ? '#ffe0d4' : '#fff0cc', letterSpacing: -0.8, shadow: true });
  const subtitle = crash
    ? mission.crashReason || 'The valley claimed this delivery. Recover the mail and try again.'
    : `Touchdown on Golden Valley Strip with a ${mission.landing.smoothness}% smoothness rating.`;
  text(ctx, subtitle, x + pad, y + (compact ? 96 : 110), { size: compact ? 11 : 12, weight: 500, color: 'rgba(250,236,209,0.78)' });

  const scoreY = y + (compact ? 137 : 154);
  const total = totalScore(mission);
  text(ctx, 'FINAL SCORE', x + pad, scoreY, { size: compact ? 8 : 9, weight: 800, color: 'rgba(250,234,204,0.55)', letterSpacing: 1.4 });
  text(ctx, formatScore(total), x + pad, scoreY + (compact ? 36 : 44), { size: compact ? 36 : 46, weight: 800, color: accent, mono: true, shadow: true, shadowBlur: 12 });
  const statsX = x + w - pad;
  const statItems = [
    ['BEACONS', `${mission.completed} / ${mission.rings.length}`],
    ['TIME', formatTime(mission.elapsed).slice(0, 5)],
    ['PAR', formatTime(PAR_TIME).slice(0, 5)],
  ];
  statItems.forEach(([label, value], i) => {
    const sx = statsX - (2 - i) * (compact ? 82 : 96);
    text(ctx, label, sx, scoreY + 4, { size: compact ? 7.2 : 7.8, weight: 800, align: 'right', color: 'rgba(250,234,204,0.5)', letterSpacing: 0.9 });
    text(ctx, value, sx, scoreY + (compact ? 24 : 28), { size: compact ? 13 : 15, weight: 800, align: 'right', color: CREAM, mono: true });
  });

  const ruleY = y + (compact ? 184 : 218);
  ctx.fillStyle = 'rgba(249,228,188,0.15)';
  ctx.fillRect(x + pad, ruleY, w - pad * 2, 1);

  const rows = scoreBreakdown(mission);
  let rowY = ruleY + (compact ? 25 : 30);
  const rowH = compact ? 26 : 29;
  rows.forEach((row, i) => {
    if (i % 2 === 0) {
      ctx.fillStyle = 'rgba(255,236,201,0.035)';
      ctx.fillRect(x + pad - 6, rowY - 14, w - pad * 2 + 12, rowH - 2);
    }
    text(ctx, row.label, x + pad, rowY, { size: compact ? 10.5 : 11.5, weight: 700, color: row.value > 0 ? 'rgba(251,239,214,0.92)' : 'rgba(251,239,214,0.46)' });
    text(ctx, row.note, x + w * 0.56, rowY, { size: compact ? 8.4 : 9, weight: 600, color: 'rgba(248,231,199,0.45)' });
    text(ctx, `+${formatScore(row.value)}`, x + w - pad, rowY, { size: compact ? 10.5 : 11.5, weight: 800, align: 'right', color: row.value > 0 ? accent : 'rgba(248,231,199,0.38)', mono: true });
    rowY += rowH;
  });

  const buttonsTop = buttons[0].y;
  const totalRowY = buttonsTop - (compact ? 15 : 18);
  ctx.fillStyle = 'rgba(249,228,188,0.16)';
  ctx.fillRect(x + pad, totalRowY, w - pad * 2, 1);
  text(ctx, 'TOTAL', x + pad, totalRowY + 22, { size: compact ? 10 : 11, weight: 800, color: 'rgba(250,234,204,0.72)', letterSpacing: 1.3 });
  text(ctx, formatScore(total), x + w - pad, totalRowY + 23, { size: compact ? 16 : 18, weight: 800, align: 'right', color: accent, mono: true });

  for (const button of buttons) {
    const primary = button.id === 'restart';
    const hover = state.hoveredButton === button.id;
    ctx.save();
    if (primary) {
      ctx.shadowColor = crash ? 'rgba(255,132,102,0.32)' : 'rgba(255,194,98,0.34)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 7;
      const g = ctx.createLinearGradient(button.x, button.y, button.x, button.y + button.h);
      g.addColorStop(0, hover ? '#fff0ca' : '#ffe0a3');
      g.addColorStop(1, hover ? '#e7a450' : '#dc9745');
      fillRR(ctx, button.x, button.y, button.w, button.h, 15, g, 'rgba(255,247,221,0.68)', 1.3);
    } else {
      fillRR(ctx, button.x, button.y, button.w, button.h, 15, hover ? 'rgba(255,238,202,0.18)' : 'rgba(255,238,202,0.08)', 'rgba(249,230,194,0.34)', 1.2);
    }
    ctx.restore();
    text(ctx, primary ? 'FLY AGAIN' : 'TITLE SCREEN', button.x + button.w * 0.5, button.y + button.h * 0.5 + 1, {
      size: compact ? 12 : 13.5, weight: 800, align: 'center', baseline: 'middle',
      color: primary ? '#2c241b' : CREAM, letterSpacing: 0.8,
    });
  }
  text(ctx, 'Press R or Enter to restart  ·  P/Esc returns to title only from pause  ·  M mute', view.width * 0.5, y + h - 7, {
    size: 8, weight: 700, align: 'center', baseline: 'bottom', color: 'rgba(249,234,207,0.4)',
  });
  ctx.restore();
  return layout;
}

export function renderHud(ctx, view, state) {
  if (!ctx) return { buttons: [] };
  ctx.save();
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  let layout = { buttons: [] };
  if (state.mode === 'title') {
    layout = drawTitleHud(ctx, view, state);
  } else if (state.mode === 'playing' || state.mode === 'paused') {
    const base = hudLayout(view, state);
    base.buttons = [];
    base.compact = base.compact;
    const allowed = { ...state, compact: base.compact, layout: base };
    drawProgressPanel(ctx, base.progress, allowed);
    drawTargetPanel(ctx, base.target, allowed);
    drawStatsPanel(ctx, base.stats, allowed);
    drawCompassStrip(ctx, base.compass, allowed);
    drawInstrumentPanel(ctx, base.instruments, allowed);
    drawHintBar(ctx, base.hint, allowed);
    drawWarnings(ctx, view, allowed);
    if (state.mode === 'paused') drawPauseOverlay(ctx, view, base, state);
    layout = base;
  } else if (state.mode === 'success' || state.mode === 'crash') {
    layout = drawEndScreen(ctx, view, state, state.mode === 'crash');
  }
  ctx.restore();
  return layout;
}

export function getTitleLayout(view) {
  return titleLayout(view);
}

export function getEndLayout(view) {
  return endLayout(view);
}

export function hitButton(layout, x, y) {
  if (!layout || !layout.buttons) return null;
  for (const button of layout.buttons) {
    if (x >= button.x && x <= button.x + button.w && y >= button.y && y <= button.y + button.h) return button.id;
  }
  return null;
}

export function isTitleVisible(mode) {
  return mode === 'title';
}

export { formatScore, formatTime, formatDistance, headingDegrees };
