export const THREE = window.THREE;

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (edge0, edge1, x) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};
export const damp = (current, target, lambda, dt) => lerp(current, target, 1 - Math.exp(-lambda * dt));
export const wrapAngle = (angle) => {
  let value = angle;
  while (value > Math.PI) value -= Math.PI * 2;
  while (value < -Math.PI) value += Math.PI * 2;
  return value;
};

export function srgb(hex) {
  return new THREE.Color(hex).convertSRGBToLinear();
}

export function makeRng(seed) {
  let state = (Number(seed) >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function formatScore(value) {
  return Math.round(value).toLocaleString('en-US');
}

export function forwardFromAngles(yaw, pitch, target = new THREE.Vector3()) {
  const cp = Math.cos(pitch);
  return target.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
}

export function horizontalForward(yaw, target = new THREE.Vector3()) {
  return target.set(-Math.sin(yaw), 0, -Math.cos(yaw));
}

export function rightFromYaw(yaw, target = new THREE.Vector3()) {
  return target.set(Math.cos(yaw), 0, -Math.sin(yaw));
}

export function makeGlowTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const half = size / 2;
  const gradient = ctx.createRadialGradient(half, half, 0, half, half, half);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.14, 'rgba(255,255,255,0.96)');
  gradient.addColorStop(0.34, 'rgba(255,255,255,0.42)');
  gradient.addColorStop(0.64, 'rgba(255,255,255,0.11)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.encoding = THREE.sRGBEncoding;
  return texture;
}

export function makeCloudTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const puffs = [
    [118, 156, 78, 0.76], [188, 126, 96, 0.88], [270, 112, 110, 0.92],
    [352, 134, 98, 0.86], [412, 164, 68, 0.7], [244, 174, 126, 0.78],
    [158, 184, 86, 0.66], [324, 184, 92, 0.66], [70, 184, 48, 0.42], [452, 186, 44, 0.42]
  ];
  for (const [x, y, radius, alpha] of puffs) {
    const g = ctx.createRadialGradient(x, y - radius * 0.16, radius * 0.08, x, y, radius);
    g.addColorStop(0, `rgba(255,255,255,${alpha})`);
    g.addColorStop(0.52, `rgba(255,250,246,${alpha * 0.62})`);
    g.addColorStop(0.82, `rgba(255,244,236,${alpha * 0.18})`);
    g.addColorStop(1, 'rgba(255,244,236,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.encoding = THREE.sRGBEncoding;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

export function makeRingNumberTexture(label) {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 200;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 320, 200);
  const roundRect = (x, y, w, h, r) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };
  roundRect(26, 48, 268, 130, 38);
  ctx.fillStyle = 'rgba(4,18,25,0.78)';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255,255,255,0.84)';
  ctx.font = '800 22px Arial, sans-serif';
  ctx.fillText('MAIL GATE', 160, 28);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 86px Arial, sans-serif';
  ctx.fillText(label, 160, 116);
  const texture = new THREE.CanvasTexture(canvas);
  texture.encoding = THREE.sRGBEncoding;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

export function makeRunwayTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 2048;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#2a3035';
  ctx.fillRect(0, 0, 256, 2048);
  const rng = makeRng(911);
  for (let i = 0; i < 1800; i++) {
    const shade = 34 + Math.floor(rng() * 26);
    ctx.fillStyle = `rgba(${shade},${shade + 3},${shade + 6},${0.16 + rng() * 0.2})`;
    ctx.fillRect(rng() * 256, rng() * 2048, 1 + rng() * 4, 1 + rng() * 16);
  }
  // subtle rubber marks near the touchdown zone
  for (let i = 0; i < 16; i++) {
    ctx.strokeStyle = `rgba(12,14,16,${0.1 + rng() * 0.16})`;
    ctx.lineWidth = 5 + rng() * 8;
    ctx.beginPath();
    const x = 82 + rng() * 92;
    ctx.moveTo(x, 1320 + rng() * 380);
    ctx.lineTo(x + (rng() - 0.5) * 26, 1480 + rng() * 360);
    ctx.stroke();
  }
  ctx.fillStyle = '#eee8d9';
  ctx.fillRect(12, 64, 8, 1920);
  ctx.fillRect(236, 64, 8, 1920);
  // dashed centreline
  for (let y = 104; y < 1860; y += 118) {
    if (y > 1450 && y < 1710) continue;
    ctx.fillRect(123, y, 10, 64);
  }
  // threshold piano keys at the approach end (canvas bottom)
  for (const x of [54, 94, 134, 174, 214]) ctx.fillRect(x, 1876, 16, 116);
  // aiming point blocks
  ctx.fillRect(70, 1332, 46, 90);
  ctx.fillRect(140, 1332, 46, 90);
  // touchdown zone bars
  for (const y of [1110, 900]) {
    ctx.fillRect(78, y, 18, 52);
    ctx.fillRect(160, y, 18, 52);
  }
  // runway designator
  ctx.save();
  ctx.translate(128, 1622);
  ctx.scale(0.42, 1);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f2ecdd';
  ctx.font = '900 136px Arial, sans-serif';
  ctx.fillText('18', 0, 0);
  ctx.restore();
  const texture = new THREE.CanvasTexture(canvas);
  texture.encoding = THREE.sRGBEncoding;
  texture.anisotropy = 8;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}
