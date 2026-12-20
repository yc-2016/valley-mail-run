import { clamp, lerp, smoothstep, hash2, makeRng, shadeHex, mixHex, TAU } from './math.js';
import {
  WORLD, centerX, halfWidthAt, riverX, riverRadius, wallProfile, wallSlope, canyonFloorAt, terrainHeight,
  buildCourseGeometry, clearanceAt, isOnStrip,
} from './terrain.js';
import { projectPoly, polygonBounds, tracePoly, clipNear } from './project.js';

const SKY_TOP = '#20113f';
const SKY_MID = '#6e2b69';
const SKY_LOW = '#e25b54';
const SKY_HORIZON = '#ffb15c';
const ROCK_LIT = '#ef7043';
const ROCK_MID = '#b53e3e';
const ROCK_DARK = '#4d2243';
const ROCK_DEEP = '#24142f';

function ridgeColors(depth) {
  const fog = smoothstep(520, 3700, depth);
  return {
    top: mixHex('#a63e56', '#c96b79', fog * 0.7),
    mid: mixHex('#5f294d', '#854063', fog * 0.65),
    low: mixHex('#37213f', '#57304f', fog * 0.55),
    fog,
  };
}

export class WorldRenderer {
  constructor(ctx, canvas, seed, course) {
    this.ctx = ctx;
    this.canvas = canvas;
    this.seed = seed;
    this.course = course;
    this.cam = null;
    this.time = 0;
    this.geo = null;
    this.decor = [];
    this.sparkles = [];
    this.stars = [];
    this.speedLines = [];
    this.dust = [];
    this._prepare();
  }

  _prepare() {
    const seed = this.seed;
    this.geo = buildCourseGeometry(this.course);
    const rng = makeRng(seed * 97 + 41);
    this.stars = [];
    for (let i = 0; i < 140; i++) {
      this.stars.push({
        x: rng(),
        y: rng() * 0.44,
        r: rng.range(0.35, 1.5),
        a: rng.range(0.2, 0.85),
        tw: rng() * TAU,
      });
    }

    this.decor = [];
    const addDecor = (type, z, side, variant) => {
      const c = centerX(z, seed);
      const hw = halfWidthAt(z, seed);
      const rx = riverX(z, seed);
      const rr = riverRadius(z, seed);
      const t = rng();
      let x;
      if (side < 0) {
        const lo = c - hw + 9;
        const hi = Math.min(rx - rr - 8, c - 7);
        const f = lerp(0.08, 0.9, t);
        x = lerp(lo, Math.max(lo + 6, hi), f);
      } else {
        const lo = Math.max(rx + rr + 8, c + 7);
        const hi = c + hw - 9;
        const f = lerp(0.1, 0.92, t);
        x = lerp(Math.min(hi - 6, lo), hi, f);
      }
      const y = canyonFloorAt(z, x, seed);
      this.decor.push({
        type,
        x, y, z,
        side: side < 0 ? -1 : 1,
        variant,
        size: type === 'cactus' ? rng.range(0.75, 1.35) : rng.range(0.65, 1.55),
        tone: rng(),
        phase: rng() * TAU,
      });
    };

    const cacti = ['saguaro', 'saguaro', 'saguaro', 'barrel', 'ocotillo'];
    for (let z = 22; z < WORLD.endZ - 60; z += 19) {
      if (z > WORLD.stripStartZ - 20 && z < WORLD.stripEndZ + 20) continue;
      const hw = halfWidthAt(z, seed);
      const rx = riverX(z, seed);
      const rr = riverRadius(z, seed);
      if (rx - rr - centerX(z, seed) + hw > 30) {
        addDecor(rng.pick(cacti), z + rng.range(-6, 6), -1, rng.int(0, 5));
      }
      if (centerX(z, seed) + hw - (rx + rr) > 30) {
        addDecor(rng.pick(cacti), z + rng.range(-6, 6), 1, rng.int(0, 5));
      }
    }
    const boulderTones = [0, 0, 0, 1, 1, 2];
    for (let z = 8; z < WORLD.endZ; z += 15) {
      for (const side of [-1, 1]) {
        const count = rng.int(1, 2);
        for (let k = 0; k < count; k++) {
          const zz = z + rng.range(-7, 7);
          const c = centerX(zz, seed);
          const hw = halfWidthAt(zz, seed);
          const rx = riverX(zz, seed);
          const rr = riverRadius(zz, seed);
          let x;
          if (side < 0) {
            const edge = c - hw;
            const nearEdge = rng.chance(0.72);
            x = nearEdge ? edge + rng.range(2, 18) : edge + rng.range(18, 48);
            x = Math.min(x, rx - rr - 5);
          } else {
            const edge = c + hw;
            const nearEdge = rng.chance(0.72);
            x = nearEdge ? edge - rng.range(2, 18) : edge - rng.range(18, 48);
            x = Math.max(x, rx + rr + 5);
          }
          x = clamp(x, c - hw + 1, c + hw - 1);
          this.decor.push({
            type: 'boulder',
            x,
            y: canyonFloorAt(zz, x, seed),
            z: zz,
            side,
            size: rng.range(0.7, 2.2),
            tone: boulderTones[rng.int(0, boulderTones.length - 1)],
            variant: rng.int(0, 3),
            phase: rng() * TAU,
          });
        }
      }
    }
    this.decor.sort((a, b) => a.z - b.z);

    this.speedLines = [];
    for (let i = 0; i < 44; i++) {
      this.speedLines.push({
        x: rng.range(-1, 1),
        y: rng.range(0.16, 0.92),
        len: rng.range(0.05, 0.22),
        speed: rng.range(0.65, 1.7),
        off: rng(),
        alpha: rng.range(0.25, 0.85),
        depth: rng.int(0, 2),
      });
    }
    this.dust = [];
    for (let i = 0; i < 26; i++) {
      this.dust.push({ ang: rng() * TAU, rad: rng.range(0.2, 1), speed: rng.range(0.4, 1.2), phase: rng() * TAU });
    }
  }

  render(cam, time, fxState) {
    this.cam = cam;
    this.time = time;
    const ctx = this.ctx;
    const W = cam.width, H = cam.height;
    ctx.save();
    this._drawSky(cam, W, H);
    this._drawSun(cam, W, H);
    this._drawClouds(cam, W, H);
    this._drawDistant(cam, W, H);
    this._drawFloor(cam, W, H);
    this._drawRiver(cam, W, H, time);
    this._drawStrip(cam, W, H, time);
    this._drawDecor(cam, W, H, time, fxState);
    this._drawWalls(cam, W, H);
    this._drawRings(cam, W, H, time, fxState);
    this._drawAtmosphere(cam, W, H, fxState);
    this._drawAir(cam, W, H, time, fxState);
    this._drawSunRays(cam, W, H);
    ctx.restore();
  }

  _drawSky(cam, W, H) {
    const ctx = this.ctx;
    const horizon = clamp(cam.horizonY, H * 0.22, H * 0.86);
    const g = ctx.createLinearGradient(0, 0, 0, Math.max(horizon + H * 0.08, H * 0.7));
    g.addColorStop(0, '#171033');
    g.addColorStop(0.24, '#3a1a56');
    g.addColorStop(0.48, '#7e2d68');
    g.addColorStop(0.68, '#c64a60');
    g.addColorStop(0.84, '#f07952');
    g.addColorStop(0.95, '#ffb35f');
    g.addColorStop(1, '#ffd489');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    for (const s of this.stars) {
      const sy = s.y * horizon;
      if (sy > horizon * 0.72) continue;
      const tw = 0.62 + 0.38 * Math.sin(this.time * 1.7 + s.tw);
      ctx.globalAlpha = s.a * (1 - smoothstep(horizon * 0.25, horizon * 0.75, sy)) * tw;
      ctx.fillStyle = '#ffe8cf';
      ctx.beginPath();
      ctx.arc(s.x * W, sy, s.r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  _drawSun(cam, W, H) {
    const ctx = this.ctx;
    const sunDir = { x: -0.25, y: 0.085, z: 0.97 };
    const p = cam.projectDirection(sunDir.x, sunDir.y, sunDir.z);
    const sx = clamp(p.x, W * 0.1, W * 0.92);
    const sy = clamp(p.y, H * 0.12, H * 0.78);
    const sunR = H * 0.088;
    const horizon = clamp(cam.horizonY, H * 0.25, H * 0.86);
    const sunY = Math.min(sy, horizon - sunR * 0.18);

    // Broad sunset bloom
    let g = ctx.createRadialGradient(sx, sunY, 0, sx, sunY, sunR * 8.5);
    g.addColorStop(0, 'rgba(255,238,176,.95)');
    g.addColorStop(0.08, 'rgba(255,194,104,.86)');
    g.addColorStop(0.26, 'rgba(255,126,82,.38)');
    g.addColorStop(0.58, 'rgba(214,75,107,.13)');
    g.addColorStop(1, 'rgba(120,48,118,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Sun core
    g = ctx.createRadialGradient(sx - sunR * 0.2, sunY - sunR * 0.18, sunR * 0.06, sx, sunY, sunR);
    g.addColorStop(0, '#fffce3');
    g.addColorStop(0.42, '#ffe9a2');
    g.addColorStop(0.82, '#ffbb62');
    g.addColorStop(1, 'rgba(255,147,73,.9)');
    ctx.save();
    ctx.shadowColor = 'rgba(255,166,88,.95)';
    ctx.shadowBlur = sunR * 0.62;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(sx, sunY, sunR, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Stylized cloud bands crossing the lower sun.
    const bands = [
      { y: -0.24, w: 1.65, h: 0.09, a: 0.3 },
      { y: 0.08, w: 1.95, h: 0.13, a: 0.42 },
      { y: 0.42, w: 1.42, h: 0.085, a: 0.34 },
    ];
    for (const b of bands) {
      const by = sunY + sunR * b.y;
      const bw = sunR * b.w;
      const bh = sunR * b.h;
      const cg = ctx.createLinearGradient(sx - bw, by, sx + bw, by + bh);
      cg.addColorStop(0, 'rgba(85,31,91,0)');
      cg.addColorStop(0.3, `rgba(79,28,88,${b.a})`);
      cg.addColorStop(0.7, `rgba(119,41,85,${b.a * 0.9})`);
      cg.addColorStop(1, 'rgba(255,155,88,0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.ellipse(sx + sunR * 0.12, by, bw, bh, -0.025, 0, TAU);
      ctx.fill();
    }
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const rg = ctx.createRadialGradient(sx, sunY + sunR * 0.06, 0, sx, sunY + sunR * 0.06, sunR * 1.55);
    rg.addColorStop(0, 'rgba(255,225,150,.38)');
    rg.addColorStop(1, 'rgba(255,160,84,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(sx, sunY + sunR * 0.06, sunR * 1.55, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  _drawClouds(cam, W, H) {
    const ctx = this.ctx;
    const horizon = clamp(cam.horizonY, H * 0.25, H * 0.86);
    const clouds = [
      { x: 0.78, y: 0.13, w: 0.26, a: 0.34 },
      { x: 0.2, y: 0.2, w: 0.32, a: 0.25 },
      { x: 0.58, y: 0.07, w: 0.22, a: 0.2 },
      { x: 0.9, y: 0.27, w: 0.25, a: 0.26 },
    ];
    ctx.save();
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      const drift = Math.sin(this.time * 0.035 + i * 1.8) * 0.012;
      const cx = (c.x + drift - cam.yaw * 0.1) * W;
      const cy = c.y * horizon;
      const cw = c.w * W;
      const ch = H * 0.03;
      const g = ctx.createLinearGradient(cx - cw, cy, cx + cw, cy + ch);
      g.addColorStop(0, 'rgba(61,24,83,0)');
      g.addColorStop(0.28, `rgba(67,25,86,${c.a})`);
      g.addColorStop(0.65, `rgba(155,57,98,${c.a * 0.9})`);
      g.addColorStop(1, 'rgba(255,150,96,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(cx, cy, cw * 0.5, ch, -0.03, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawRidgeLayer(cam, pts, W, H, depthHint, litSide) {
    const ctx = this.ctx;
    const horizon = clamp(cam.horizonY, H * 0.25, H * 0.86);
    const minZ = cam.z + 460;
    const projected = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p.z < minZ) continue;
      const pr = cam.projectRaw(p.x, p.y, p.z);
      if (pr.depth < 60) continue;
      projected.push({
        x: clamp(pr.x, -W * 0.35, W * 1.35),
        y: clamp(pr.y, horizon - H * 0.28, horizon + H * 0.2),
        depth: pr.depth,
        wx: p.x, wy: p.y, wz: p.z,
      });
    }
    if (projected.length < 2) return;
    const left = [...projected].sort((a, b) => a.x - b.x);
    // Drop points that are effectively stacked at the frame edge.
    const clean = [];
    for (const p of left) {
      if (!clean.length || Math.abs(p.x - clean[clean.length - 1].x) > 3) clean.push(p);
    }
    if (clean.length < 2) return;
    const depth = clamp(depthHint, 500, 5000);
    const col = ridgeColors(depth);
    const baseY = H * 1.05;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(clean[0].x - 12, baseY);
    for (const p of clean) ctx.lineTo(p.x, p.y);
    ctx.lineTo(clean[clean.length - 1].x + 12, baseY);
    ctx.closePath();
    const minY = Math.min(...clean.map((p) => p.y));
    const g = ctx.createLinearGradient(0, Math.max(0, minY - 20), 0, horizon + H * 0.24);
    g.addColorStop(0, col.top);
    g.addColorStop(0.36, col.mid);
    g.addColorStop(1, col.low);
    ctx.fillStyle = g;
    ctx.fill();
    // Sunlit crest highlight
    ctx.strokeStyle = litSide > 0 ? 'rgba(255,196,130,.42)' : 'rgba(255,168,116,.26)';
    ctx.lineWidth = Math.max(1, H * 0.0022);
    ctx.beginPath();
    ctx.moveTo(clean[0].x, clean[0].y);
    for (let i = 1; i < clean.length; i++) ctx.lineTo(clean[i].x, clean[i].y);
    ctx.stroke();
    ctx.restore();
  }

  _drawDistant(cam, W, H) {
    this._drawRidgeLayer(cam, this.geo.leftBack, W, H, 3500, -1);
    this._drawRidgeLayer(cam, this.geo.rightBack, W, H, 3300, 1);
    this._drawRidgeLayer(cam, this.geo.leftFar, W, H, 2300, -1);
    this._drawRidgeLayer(cam, this.geo.rightFar, W, H, 2100, 1);
  }

  _drawFloor(cam, W, H) {
    const ctx = this.ctx;
    const seed = this.seed;
    const zStart = Math.max(cam.z - 25, -95);
    const zEnd = Math.min(cam.z + 1450, WORLD.endZ + 170);
    const steps = 25;
    const strip = [];
    for (let i = 0; i <= steps; i++) {
      const z = lerp(zStart, zEnd, i / steps);
      const c = centerX(z, seed);
      const hw = halfWidthAt(z, seed);
      strip.push({ z, left: c - hw - 16, right: c + hw + 16, c, hw });
    }
    // Ground base: all floor spans merged.
    ctx.save();
    const basePoly = [];
    const backLeft = [], backRight = [], frontLeft = [], frontRight = [];
    for (let i = steps; i >= 0; i--) backLeft.push({ x: strip[i].left, y: 0.4, z: strip[i].z });
    for (let i = 0; i <= steps; i++) backRight.push({ x: strip[i].right, y: 0.4, z: strip[i].z });
    const poly = projectPoly(cam, [...backLeft, ...backRight]);
    if (poly) {
      const b = polygonBounds(poly);
      const gy0 = clamp(cam.horizonY - H * 0.01, 0, H * 0.72);
      const g = ctx.createLinearGradient(0, gy0, 0, H * 1.02);
      g.addColorStop(0, '#d87a55');
      g.addColorStop(0.28, '#c55d49');
      g.addColorStop(0.66, '#8d3941');
      g.addColorStop(1, '#4d243c');
      ctx.fillStyle = g;
      tracePoly(ctx, poly);
      ctx.fill();
    }
    ctx.restore();

    // Floor bands / sand bars for speed and depth.
    const nearest = 0.8;
    const zBandStart = Math.floor((cam.z + 12) / 34) * 34;
    ctx.save();
    for (let z = zBandStart; z < cam.z + 950; z += 34) {
      const z1 = Math.max(z, cam.z + nearest), z2 = Math.max(z + 19, cam.z + nearest + 6);
      if (z2 <= z1) continue;
      const a = centerX(z1, seed), b = centerX(z2, seed);
      const w1 = halfWidthAt(z1, seed) + 12, w2 = halfWidthAt(z2, seed) + 12;
      const leftW = [0.12, 0.42, 0.7].map((f) => ({ x: a - w1 * (1 - f * 0.24), y: canyonFloorAt(z1, a, seed) + 0.1, z: z1 }));
      const rightW = [0.7, 0.42, 0.12].map((f) => ({ x: b + w2 * (1 - f * 0.24), y: canyonFloorAt(z2, b, seed) + 0.1, z: z2 }));
      const p = projectPoly(cam, [...leftW, ...rightW]);
      if (!p) continue;
      const dist = Math.max(0, z1 - cam.z);
      const alpha = 0.15 * (1 - smoothstep(240, 800, dist));
      if (alpha < 0.01) continue;
      ctx.fillStyle = `rgba(255,163,98,${alpha})`;
      tracePoly(ctx, p);
      ctx.fill();
    }

    // Strata contour lines on the canyon floor.
    const contourZ = Math.floor((cam.z + 30) / 58) * 58;
    for (let z = contourZ; z < cam.z + 820; z += 58) {
      const zz = Math.max(z, cam.z + 8);
      const c = centerX(zz, seed);
      const hw = halfWidthAt(zz, seed);
      const pts = [];
      const n = 10;
      for (let i = 0; i <= n; i++) {
        const f = i / n;
        const x = lerp(c - hw + 5, c + hw - 5, f);
        const y = canyonFloorAt(zz, x, seed) + 0.12 + Math.sin(f * 11 + zz * 0.01) * 0.35;
        pts.push({ x, y, z: zz + Math.sin(f * 7 + zz * 0.02) * 4 });
      }
      const pp = pts.map((p) => cam.project(p.x, p.y, p.z)).filter(Boolean);
      if (pp.length < 2) continue;
      const dist = zz - cam.z;
      const a = 0.28 * (1 - smoothstep(140, 640, dist));
      if (a < 0.015) continue;
      ctx.strokeStyle = `rgba(255,184,115,${a})`;
      ctx.lineWidth = clamp(2.2 - dist * 0.002, 0.55, 2);
      ctx.beginPath();
      ctx.moveTo(pp[0].x, pp[0].y);
      for (let j = 1; j < pp.length; j++) ctx.lineTo(pp[j].x, pp[j].y);
      ctx.stroke();
      ctx.strokeStyle = `rgba(58,21,46,${a * 0.65})`;
      ctx.beginPath();
      ctx.moveTo(pp[0].x, pp[0].y + 2.2);
      for (let j = 1; j < pp.length; j++) ctx.lineTo(pp[j].x, pp[j].y + 2.2);
      ctx.stroke();
    }
    ctx.restore();
  }

  _riverPath(cam, z0, z1, steps) {
    const seed = this.seed;
    const left = [], right = [];
    for (let i = 0; i <= steps; i++) {
      const z = lerp(z0, z1, i / steps);
      const rx = riverX(z, seed);
      const rr = riverRadius(z, seed);
      const y = canyonFloorAt(z, rx, seed);
      left.push({ x: rx - rr, y, z });
      right.push({ x: rx + rr, y, z });
    }
    return projectPoly(cam, [...left, ...right.reverse()]);
  }

  _drawRiver(cam, W, H, time) {
    const ctx = this.ctx;
    const seed = this.seed;
    const zA = Math.max(cam.z + 3, -30);
    const zB = Math.min(cam.z + 1150, WORLD.endZ + 150);
    if (zB <= zA + 20) return;

    const poly = this._riverPath(cam, zA, zB, 30);
    if (poly) {
      const b = polygonBounds(poly);
      ctx.save();
      const ry0 = clamp(cam.horizonY, 0, H * 0.72);
      const g = ctx.createLinearGradient(0, ry0, 0, H * 1.02);
      g.addColorStop(0, '#ffbe86');
      g.addColorStop(0.17, '#f08b7c');
      g.addColorStop(0.4, '#b45c96');
      g.addColorStop(0.68, '#543d83');
      g.addColorStop(1, '#16234d');
      ctx.fillStyle = g;
      tracePoly(ctx, poly);
      ctx.fill();
      ctx.clip();

      // Reflected sunset column softens from bright gold at the horizon to
      // deep blue-violet water at the camera.
      ctx.globalCompositeOperation = 'screen';
      const rg = ctx.createLinearGradient(0, clamp(cam.horizonY - H * 0.02, 0, H * 0.7), 0, H);
      rg.addColorStop(0, 'rgba(255,228,154,.78)');
      rg.addColorStop(0.22, 'rgba(255,167,106,.38)');
      rg.addColorStop(0.5, 'rgba(255,124,122,.1)');
      rg.addColorStop(1, 'rgba(255,102,132,.01)');
      ctx.fillStyle = rg;
      tracePoly(ctx, poly);
      ctx.fill();

      // Horizontal streak glints.
      const startZ = Math.floor((zA + 10) / 9) * 9;
      for (let z = startZ; z < zB - 6; z += 9) {
        const dist = z - cam.z;
        if (dist < 8) continue;
        const rx = riverX(z, seed);
        const rr = riverRadius(z, seed) * 0.86;
        for (let k = 0; k < 4; k++) {
          const h = hash2(Math.round(z), k, 11 + seed);
          const h2 = hash2(Math.round(z), k, 27 + seed);
          const local = (h * 2 - 1) * rr;
          const x = rx + local;
          const wz = z + (h2 - 0.5) * 6;
          const p = cam.project(x, canyonFloorAt(wz, x, seed) + 0.25, wz);
          if (!p) continue;
          const fade = 1 - smoothstep(160, 720, dist);
          const tw = 0.55 + 0.45 * Math.sin(time * (1.8 + k * 0.3) + h * 18 + z * 0.14);
          const width = (rr * 0.85 * p.scale) * (0.24 + h2 * 0.45);
          const sunWeight = 1 - clamp(Math.abs(local) / rr, 0, 1);
          ctx.globalAlpha = (0.22 + sunWeight * 0.72) * fade * tw;
          ctx.fillStyle = sunWeight > 0.35 ? '#ffe4a2' : '#ffb798';
          ctx.fillRect(p.x - width * 0.5, p.y, width, clamp(p.scale * 0.34, 0.6, 3.2));
        }
      }
      ctx.restore();
    }

    // Near-field sparkles just above the water for motion.
    ctx.save();
    for (let z = Math.max(cam.z + 6, 0); z < Math.min(cam.z + 170, WORLD.endZ); z += 5.5) {
      const rx = riverX(z, seed);
      const rr = riverRadius(z, seed);
      const dist = z - cam.z;
      if (dist < 4) continue;
      const h = hash2(Math.round(z * 2), 3, seed);
      const x = rx + (h * 2 - 1) * rr * 0.82;
      const p = cam.project(x, canyonFloorAt(z, x, seed) + 0.4, z);
      if (!p) continue;
      const pulse = Math.max(0, Math.sin(time * (3.5 + h * 2.5) + z * 0.19));
      if (pulse < 0.38) continue;
      const a = (pulse - 0.38) * (1 - smoothstep(40, 170, dist)) * 0.95;
      const len = clamp(p.scale * rr * 0.22, 2, 34);
      ctx.strokeStyle = `rgba(255,226,158,${a})`;
      ctx.lineWidth = clamp(p.scale * 0.28, 0.7, 2.6);
      ctx.beginPath();
      ctx.moveTo(p.x - len * 0.5, p.y);
      ctx.lineTo(p.x + len * 0.5, p.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawStrip(cam, W, H, time) {
    const ctx = this.ctx;
    const seed = this.seed;
    const z0 = Math.max(WORLD.stripStartZ, cam.z + 2);
    const z1 = WORLD.stripEndZ + 20;
    if (cam.z > z1) return;
    const half = WORLD.stripWidth;
    const quad = [];
    const n = 10;
    let xRight = [], xLeft = [];
    for (let i = 0; i <= n; i++) {
      const z = lerp(z0, z1, i / n);
      const c = centerX(z, seed);
      const y = canyonFloorAt(z, c, seed) + 0.3;
      xRight.push({ x: c + half, y, z });
      xLeft.push({ x: c - half, y, z });
    }
    const poly = projectPoly(cam, [...xLeft, ...xRight.reverse()]);
    if (poly) {
      ctx.save();
      ctx.fillStyle = '#3d2e45';
      tracePoly(ctx, poly);
      ctx.fill();
      // Warm sun-polished asphalt gradient clipped to runway.
      ctx.clip();
      const g = ctx.createLinearGradient(0, cam.horizonY, 0, H);
      g.addColorStop(0, 'rgba(255,156,104,.34)');
      g.addColorStop(0.5, 'rgba(132,70,82,.12)');
      g.addColorStop(1, 'rgba(22,17,39,.26)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);

      // Edge lines.
      for (const side of [-1, 1]) {
        const linePts = [];
        for (let i = 0; i <= 20; i++) {
          const z = lerp(z0, z1, i / 20);
          const x = centerX(z, seed) + side * (half - 4);
          const y = canyonFloorAt(z, x, seed) + 0.42;
          const p = cam.project(x, y, z);
          if (p && p.depth < 1400) linePts.push(p);
        }
        if (linePts.length > 1) {
          ctx.strokeStyle = 'rgba(255,239,208,.88)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(linePts[0].x, linePts[0].y);
          for (let i = 1; i < linePts.length; i++) ctx.lineTo(linePts[i].x, linePts[i].y);
          ctx.stroke();
        }
      }
      // Dashed centerline.
      for (let z = Math.floor(z0 / 30) * 30; z < z1; z += 30) {
        const za = Math.max(z, z0), zb = Math.min(z + 15, z1);
        if (zb <= za + 2) continue;
        const ca = centerX(za, seed), cb = centerX(zb, seed);
        const p = projectPoly(cam, [
          { x: ca - 1.3, y: canyonFloorAt(za, ca, seed) + 0.44, z: za },
          { x: ca + 1.3, y: canyonFloorAt(za, ca, seed) + 0.44, z: za },
          { x: cb + 1.3, y: canyonFloorAt(zb, cb, seed) + 0.44, z: zb },
          { x: cb - 1.3, y: canyonFloorAt(zb, cb, seed) + 0.44, z: zb },
        ]);
        if (p) {
          ctx.fillStyle = 'rgba(255,213,134,.86)';
          tracePoly(ctx, p);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // Threshold bars.
    const zt0 = WORLD.stripStartZ - 8, zt1 = WORLD.stripStartZ - 2;
    for (let k = -3; k <= 3; k++) {
      const off = k * 8.5;
      const c0 = centerX(zt0, seed), c1 = centerX(zt1, seed);
      const p = projectPoly(cam, [
        { x: c0 + off - 2.1, y: canyonFloorAt(zt0, c0 + off, seed) + 0.46, z: zt0 },
        { x: c1 + off - 2.1, y: canyonFloorAt(zt1, c1 + off, seed) + 0.46, z: zt1 },
        { x: c1 + off + 2.1, y: canyonFloorAt(zt1, c1 + off, seed) + 0.46, z: zt1 },
        { x: c0 + off + 2.1, y: canyonFloorAt(zt0, c0 + off, seed) + 0.46, z: zt0 },
      ]);
      if (p) {
        ctx.fillStyle = 'rgba(255,241,214,.9)';
        tracePoly(ctx, p);
        ctx.fill();
      }
    }

    // Approach lights mark both sides of the strip.
    const lampPositions = [];
    for (let z = WORLD.stripStartZ - 55; z <= WORLD.stripEndZ; z += 46) lampPositions.push(z);
    for (const z of lampPositions) {
      const c = centerX(z, seed);
      for (const side of [-1, 1]) {
        const x = c + side * (half + 4);
        const y = canyonFloorAt(z, x, seed) + 1.6;
        const p = cam.project(x, y, z);
        if (!p || p.depth > 1500 || p.depth < 2) continue;
        const size = clamp(p.scale * 1.2, 1.4, 10);
        const pulse = 0.72 + 0.28 * Math.sin(time * 4 + z * 0.1 + side);
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, size * 4.2);
        g.addColorStop(0, `rgba(255,244,196,${0.95 * pulse})`);
        g.addColorStop(0.26, `rgba(255,168,82,${0.7 * pulse})`);
        g.addColorStop(1, 'rgba(255,105,68,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, size * 4.2, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#fffde7';
        ctx.beginPath();
        ctx.arc(p.x, p.y, size * 0.62, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  _drawDecor(cam, W, H, time, fxState) {
    const ctx = this.ctx;
    const list = this.decor;
    const zMin = cam.z - 5;
    const zMax = cam.z + 720;
    const farStart = smoothstep(240, 680, 1);

    // Far to near: far large objects need to be under nearer ones.
    const visible = [];
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      if (d.z >= zMin && d.z <= zMax) visible.push(d);
    }
    visible.sort((a, b) => b.z - a.z);
    for (let i = 0; i < visible.length; i++) {
      const d = visible[i];
      const dist = d.z - cam.z;
      if (dist < 2) continue;
      if (d.z > WORLD.stripStartZ - 135 && d.z < WORLD.stripEndZ + 35 && Math.abs(d.x - centerX(d.z, this.seed)) < WORLD.stripWidth + 24) continue;
      if (d.type === 'boulder') this._drawBoulder(cam, d, time, dist);
      else this._drawPlant(cam, d, time, dist);
    }
  }

  _shadow(ctx, cam, d, dist, lengthFactor = 1) {
    const y = d.y + 0.12;
    const sh = [
      { x: d.x, y, z: d.z },
      { x: d.x - 2.4 * d.size * lengthFactor, y, z: d.z + 6.5 * d.size * lengthFactor },
      { x: d.x - 5.4 * d.size * lengthFactor, y, z: d.z + 2.6 * d.size * lengthFactor },
      { x: d.x - 2.2 * d.size * lengthFactor, y, z: d.z - 4.2 * d.size * lengthFactor },
      { x: d.x + 0.8 * d.size * lengthFactor, y, z: d.z - 1.6 * d.size * lengthFactor },
    ];
    const p = projectPoly(cam, sh);
    if (!p) return;
    ctx.save();
    ctx.fillStyle = `rgba(20,11,37,${clamp(0.43 * (1 - smoothstep(160, 620, dist)), 0.05, 0.43)})`;
    tracePoly(ctx, p);
    ctx.fill();
    ctx.restore();
  }

  _drawPlant(cam, d, time, dist) {
    const ctx = this.ctx;
    const seed = this.seed;
    const fade = 1 - smoothstep(260, 680, dist);
    if (fade < 0.02) return;
    const sx = d.x + 0.2;
    const baseY = d.y;
    const p0 = cam.project(sx, baseY, d.z);
    if (!p0) return;
    const size = d.size;
    ctx.save();
    if (dist < 270) this._shadow(ctx, cam, d, dist, d.type === 'ocotillo' ? 0.6 : 0.8);
    const scale = p0.scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (d.type === 'saguaro') {
      const h = 8.2 * size;
      const lean = Math.sin(d.phase + time * 0.7) * 0.1;
      const top = cam.project(sx + lean, baseY + h, d.z);
      const armY1 = cam.project(sx + lean, baseY + h * 0.45, d.z);
      const armY2 = cam.project(sx + lean, baseY + h * 0.62, d.z);
      const leftTip = cam.project(sx + lean - 3.1 * size, baseY + h * 0.72, d.z);
      const rightTip = cam.project(sx + lean + 2.7 * size, baseY + h * 0.8, d.z);
      if (!top || !armY1 || !armY2 || !leftTip || !rightTip) { ctx.restore(); return; }
      const w = Math.max(2, scale * 1.28 * size);
      // Warm rim stroke first, then dark core.
      ctx.strokeStyle = `rgba(255,147,88,${fade * 0.95})`;
      ctx.lineWidth = w + Math.max(1, scale * 0.42);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y); ctx.lineTo(top.x, top.y);
      ctx.moveTo(armY1.x, armY1.y); ctx.lineTo(armY1.x - scale * 2.6 * size, armY1.y);
      ctx.lineTo(leftTip.x, leftTip.y);
      ctx.moveTo(armY2.x, armY2.y); ctx.lineTo(armY2.x + scale * 2.3 * size, armY2.y);
      ctx.lineTo(rightTip.x, rightTip.y);
      ctx.stroke();
      ctx.strokeStyle = `rgba(37,53,53,${fade})`;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y); ctx.lineTo(top.x, top.y);
      ctx.moveTo(armY1.x, armY1.y); ctx.lineTo(armY1.x - scale * 2.6 * size, armY1.y);
      ctx.lineTo(leftTip.x, leftTip.y);
      ctx.moveTo(armY2.x, armY2.y); ctx.lineTo(armY2.x + scale * 2.3 * size, armY2.y);
      ctx.lineTo(rightTip.x, rightTip.y);
      ctx.stroke();
      ctx.fillStyle = `rgba(255,176,104,${fade * 0.5})`;
      ctx.beginPath();
      ctx.arc(top.x + w * 0.2, top.y, w * 0.34, 0, TAU);
      ctx.fill();
    } else if (d.type === 'barrel') {
      const r = 2.15 * size;
      const body = [];
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU;
        body.push({ x: sx + Math.cos(a) * r, y: baseY + 0.3 + Math.max(0, Math.sin(a)) * r * 1.35, z: d.z });
      }
      const poly = projectPoly(cam, body);
      if (poly) {
        const b = polygonBounds(poly);
        const g = ctx.createLinearGradient(b.minX, b.minY, b.maxX, b.maxY);
        g.addColorStop(0, 'rgba(255,157,96,0.96)');
        g.addColorStop(0.35, 'rgba(71,91,71,0.96)');
        g.addColorStop(1, 'rgba(27,42,49,0.96)');
        ctx.globalAlpha = fade;
        ctx.fillStyle = g;
        tracePoly(ctx, poly);
        ctx.fill();
      }
    } else {
      // Ocotillo: a fan of thin glowing stems.
      const stems = 6;
      for (let i = 0; i < stems; i++) {
        const a = -0.9 + (i / (stems - 1)) * 1.8 + Math.sin(d.phase + i) * 0.08;
        const len = (4.6 + (i % 2) * 1.7) * size;
        const tip = cam.project(sx + Math.sin(a) * len, baseY + Math.cos(a) * len, d.z);
        if (!tip) continue;
        ctx.strokeStyle = `rgba(54,44,55,${fade * 0.95})`;
        ctx.lineWidth = Math.max(1.2, scale * 0.28);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.quadraticCurveTo((p0.x + tip.x) * 0.5 + Math.sin(a) * scale * 1.2, (p0.y + tip.y) * 0.5, tip.x, tip.y);
        ctx.stroke();
        ctx.fillStyle = `rgba(255,119,71,${fade * 0.9})`;
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, Math.max(1.1, scale * 0.42), 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  _drawBoulder(cam, d, time, dist) {
    const ctx = this.ctx;
    const fade = 1 - smoothstep(320, 700, dist);
    if (fade < 0.02) return;
    const s = d.size;
    const verts = [
      [-2.8, 0], [-2.45, 2.0], [-1.25, 3.15], [0.75, 3.55], [2.3, 2.55], [2.95, 0.8], [2.35, 0],
    ];
    const jitter = [
      [0, 0], [-0.2, 0.1], [0.25, -0.15], [-0.1, 0.2], [0.18, 0.12], [-0.15, -0.08], [0.1, 0],
    ];
    const front = verts.map((v, i) => ({
      x: d.x + (v[0] + jitter[(i + d.variant) % 7][0]) * s,
      y: d.y + Math.max(0, v[1] + jitter[(i + d.variant) % 7][1]) * s,
      z: d.z + 1.3 * s,
    }));
    const back = verts.map((v, i) => ({
      x: d.x + (v[0] * 0.86) * s,
      y: d.y + Math.max(0, v[1] * 0.9 + 0.25) * s,
      z: d.z - 1.8 * s,
    }));
    ctx.save();
    if (dist < 280) this._shadow(ctx, cam, d, dist, 1.2);
    // Back face side
    const sidePts = [
      { x: d.x + 2.35 * s, y: d.y, z: d.z + 1.3 * s },
      { x: d.x + 2.35 * s, y: d.y + 2.45 * s, z: d.z + 1.3 * s },
      { x: d.x + 2.3 * 0.86 * s, y: d.y + 2.55 * 0.9 * s, z: d.z - 1.8 * s },
      { x: d.x + 2.2 * s, y: d.y, z: d.z - 1.8 * s },
    ];
    const sidePoly = projectPoly(cam, sidePts);
    const frontPoly = projectPoly(cam, front);
    if (!frontPoly) { ctx.restore(); return; }
    const b = polygonBounds(frontPoly);
    const tones = [
      ['#ffb07a', '#b74e50', '#52243f'],
      ['#f38e63', '#91404e', '#3e213f'],
      ['#d97860', '#7e3d57', '#321c3e'],
    ];
    const tone = tones[d.tone % tones.length];
    if (sidePoly) {
      ctx.globalAlpha = fade;
      ctx.fillStyle = tone[2];
      tracePoly(ctx, sidePoly);
      ctx.fill();
    }
    const g = ctx.createLinearGradient(b.minX, b.minY, b.maxX, b.maxY);
    g.addColorStop(0, tone[0]);
    g.addColorStop(0.43, tone[1]);
    g.addColorStop(1, tone[2]);
    ctx.globalAlpha = fade;
    ctx.fillStyle = g;
    tracePoly(ctx, frontPoly);
    ctx.fill();
    // Stratum bands across rock face
    ctx.save();
    tracePoly(ctx, frontPoly);
    ctx.clip();
    for (let k = 0; k < 3; k++) {
      const y = b.minY + (b.maxY - b.minY) * (0.28 + k * 0.22);
      ctx.strokeStyle = k === 0 ? `rgba(255,213,155,${0.62 * fade})` : `rgba(64,25,53,${0.44 * fade})`;
      ctx.lineWidth = clamp(b.maxY - b.minY, 1, 4) * 0.11;
      ctx.beginPath();
      ctx.moveTo(b.minX - 2, y);
      ctx.quadraticCurveTo((b.minX + b.maxX) * 0.5, y + (b.maxY - b.minY) * 0.05, b.maxX + 2, y - 2);
      ctx.stroke();
    }
    ctx.restore();
    // Warm sun edge
    ctx.strokeStyle = `rgba(255,197,126,${0.66 * fade})`;
    ctx.lineWidth = clamp((b.maxY - b.minY) * 0.045, 1, 3.2);
    ctx.beginPath();
    ctx.moveTo(front[1].x, 0);
    const hp1 = cam.project(front[1].x, front[1].y, front[1].z);
    const hp2 = cam.project(front[2].x, front[2].y, front[2].z);
    const hp3 = cam.project(front[3].x, front[3].y, front[3].z);
    if (hp1 && hp2 && hp3) {
      ctx.beginPath();
      ctx.moveTo(hp1.x, hp1.y);
      ctx.lineTo(hp2.x, hp2.y);
      ctx.lineTo(hp3.x, hp3.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawWalls(cam, W, H) {
    const seed = this.seed;
    const zNear = cam.z + 4;
    const zFar = Math.min(cam.z + 870, WORLD.endZ + 100);
    if (zFar <= zNear + 15) return;
    for (const side of [-1, 1]) {
      this._drawWallSide(cam, W, H, side, zNear, zFar, seed);
    }
  }

  _wallPoly(cam, side, zList, fList, seed) {
    const pts = [];
    for (let i = 0; i < zList.length; i++) {
      const z = zList[i], f = fList[i];
      const c = centerX(z, seed);
      const hw = halfWidthAt(z, seed);
      const edge = side < 0 ? c - hw : c + hw;
      const profile = wallProfile(z, side, seed);
      const slope = wallSlope(z, side, seed);
      const d = f * slope * 1.72;
      const x = edge + side * d;
      const shaped = profile * (1 - Math.exp(-d / slope));
      const strata = Math.sin(d * 0.31 + profile * 0.07) * 2.3 * smoothstep(0, 25, d) * Math.exp(-d * 0.018);
      const y = canyonFloorAt(z, x, seed) + shaped + strata;
      pts.push({ x, y, z });
    }
    const a = cam.project(pts[0].x, pts[0].y, pts[0].z);
    const b = cam.project(pts[1].x, pts[1].y, pts[1].z);
    if (!a || !b || a.depth < 1.1 || b.depth < 1.1) return null;
    return [a, b];
  }

  _drawWallSide(cam, W, H, side, zNear, zFar, seed) {
    const ctx = this.ctx;
    const slices = 22;
    const zList = [];
    for (let i = 0; i <= slices; i++) {
      const t = i / slices;
      zList.push(lerp(zNear, zFar, Math.pow(t, 1.78)));
    }
    const fs = [0, 0.035, 0.085, 0.15, 0.24, 0.35, 0.47, 0.6, 0.73, 0.86, 1.0];
    const litTop = ['#ffc181', '#ffb475', '#ff9d67', '#f18458', '#de6d4e', '#c15447', '#953e43', '#6a303e', '#432439', '#2d1c34'];
    const litBot = ['#ffab70', '#f18c5d', '#dc6f50', '#c35746', '#a34742', '#803a40', '#62303c', '#48263a', '#351f37', '#281a32'];
    const darkTop = ['#1a1228', '#181127', '#171026', '#161026', '#151025', '#141024', '#131023', '#121022', '#111021', '#111021'];
    const darkBot = ['#24152c', '#22142a', '#20132a', '#1e1329', '#1c1228', '#1a1127', '#191126', '#181026', '#171025', '#161024'];

    ctx.save();
    // Far intervals first, bands bottom-to-top inside each interval, so nearer
    // canyon sections correctly occlude everything behind them.
    for (let i = slices - 1; i >= 0; i--) {
      const zs = [zList[i], zList[i + 1]];
      for (let f = 0; f < fs.length - 1; f++) {
        const f0 = fs[f], f1 = fs[f + 1];
        const top = this._wallPoly(cam, side, zs, [f1, f1], seed);
        const bot = this._wallPoly(cam, side, zs, [f0, f0], seed);
        if (!top || !bot) continue;
        const quad = [...bot, ...top.reverse()];
        const b = polygonBounds(quad);
        if (b.maxX < -35 || b.minX > W + 35 || b.maxY < -35 || b.minY > H + 35) continue;
        const depth = cam.depthOf((quad[0].x + quad[2].x) * 0.5, cam.height * 0.5, (zs[0] + zs[1]) * 0.5);
        const dist = clamp(depth, 0, 1600);
        const haze = smoothstep(480, 1500, dist);
        let cTop = side > 0 ? litTop[f] : darkTop[f];
        let cBot = side > 0 ? litBot[f] : darkBot[f];
        // Bend-dependent variation breaks up the strata into believable blocks.
        const bend = 0.5 + 0.5 * Math.sin((zs[0] + zs[1]) * 0.012 + f * 1.9 + side * 2.1);
        const shade = side > 0 ? 0.92 + bend * 0.14 : 0.9 + bend * 0.2;
        const yy0 = clamp(b.minY, -200, H + 200);
        const yy1 = clamp(b.maxY, -200, H + 200);
        const g = ctx.createLinearGradient(0, yy0, 0, Math.max(yy0 + 2, yy1));
        g.addColorStop(0, mixHex(cTop, '#f39474', haze * 0.62));
        g.addColorStop(1, mixHex(cBot, '#6e3b63', haze * 0.56));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(quad[0].x - 1.1, quad[0].y);
        for (let k = 1; k < quad.length; k++) ctx.lineTo(quad[k].x, quad[k].y);
        ctx.closePath();
        ctx.fill();

        // Copper-lit strata seams on the sunlit wall, deep plum seams on the shade wall.
        if (f > 0 && f < fs.length - 2) {
          const sa = (side > 0 ? 0.42 : 0.24) * (1 - haze * 0.74);
          ctx.strokeStyle = side > 0 ? `rgba(255,216,153,${sa})` : `rgba(88,52,94,${sa})`;
          ctx.lineWidth = clamp(2.6 - dist * 0.0024, 0.55, 2.4);
          ctx.beginPath();
          ctx.moveTo(top[0].x, top[0].y);
          ctx.lineTo(top[1].x, top[1].y);
          ctx.stroke();
        }
      }
    }

    // Tall sunlit buttresses / vertical cracks on near wall faces add parallax detail.
    for (let i = 0; i < slices - 1; i++) {
      const z0 = zList[i], z1 = zList[i + 1];
      const dist = z0 - cam.z;
      if (dist > 520) continue;
      const crackF = [0.025, 0.19, 0.1, 0.36, 0.21, 0.52, 0.29, 0.68, 0.38, 0.79];
      const crack = crackF.map((f, k) => {
        const z = lerp(z0, z1, k / (crackF.length - 1));
        const c = centerX(z, seed);
        const hw = halfWidthAt(z, seed);
        const edge = side < 0 ? c - hw : c + hw;
        const profile = wallProfile(z, side, seed);
        const slope = wallSlope(z, side, seed);
        const d = f * slope * 1.72;
        return { x: edge + side * d, y: canyonFloorAt(z, edge, seed) + profile * (1 - Math.exp(-d / slope)) + 1.2, z };
      });
      const p = projectPoly(cam, crack);
      if (!p) continue;
      const k = 1 - smoothstep(120, 520, dist);
      ctx.strokeStyle = side > 0 ? `rgba(74,28,48,${0.48 * k})` : `rgba(8,5,20,${0.62 * k})`;
      ctx.lineWidth = clamp(4.2 - dist * 0.007, 0.9, 4.2);
      ctx.beginPath();
      ctx.moveTo(p[0].x, p[0].y);
      for (let j = 1; j < p.length; j++) ctx.lineTo(p[j].x, p[j].y);
      ctx.stroke();
      ctx.strokeStyle = side > 0 ? `rgba(255,200,134,${0.26 * k})` : `rgba(153,83,109,${0.2 * k})`;
      ctx.lineWidth = clamp(1.8 - dist * 0.002, 0.5, 1.8);
      ctx.beginPath();
      ctx.moveTo(p[0].x + 1.5, p[0].y + 1.2);
      for (let j = 1; j < p.length; j++) ctx.lineTo(p[j].x + 1.5, p[j].y + 1.2);
      ctx.stroke();
    }

    // Low sunset rim-light catching the lip of both canyon walls.
    const rim = [];
    for (let i = 0; i < zList.length; i++) {
      const z = zList[i];
      const c = centerX(z, seed);
      const hw = halfWidthAt(z, seed);
      const edge = side < 0 ? c - hw : c + hw;
      const profile = wallProfile(z, side, seed);
      const slope = wallSlope(z, side, seed);
      const d = slope * 1.72;
      const x = edge + side * d;
      const y = canyonFloorAt(z, x, seed) + profile * (1 - Math.exp(-d / slope)) + 1.6;
      const pr = cam.project(x, y, z);
      if (pr && pr.depth > 2) rim.push(pr);
    }
    if (rim.length > 1) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (side < 0) {
        ctx.shadowColor = 'rgba(255,154,88,.8)';
        ctx.shadowBlur = 12;
        ctx.strokeStyle = 'rgba(255,174,102,.66)';
        ctx.lineWidth = 3.2;
      } else {
        ctx.shadowColor = 'rgba(255,210,148,.75)';
        ctx.shadowBlur = 10;
        ctx.strokeStyle = 'rgba(255,229,178,.86)';
        ctx.lineWidth = 3.8;
      }
      ctx.beginPath();
      ctx.moveTo(rim[0].x, rim[0].y);
      for (let i = 1; i < rim.length; i++) ctx.lineTo(rim[i].x, rim[i].y);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  _drawRings(cam, W, H, time, fxState) {
    const ctx = this.ctx;
    const rings = this.course.rings;
    const active = fxState.nextRing;
    const stripActive = active >= rings.length;
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      const dist = r.z - cam.z;
      if (dist < -18 || dist > 1800) continue;
      const isActive = i === active;
      const isPast = i < active;
      const p = cam.project(r.x, r.y, r.z);
      if (!p || p.depth < 2) continue;
      const radiusPx = r.radius * p.scale;
      if (radiusPx < 2.4) continue;
      const fade = isActive ? 1 : isPast ? 0.16 : 0.34;
      if (isPast) continue;

      // Far-visible halo behind ring.
      const haloR = radiusPx * (isActive ? 2.25 : 1.65);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const halo = ctx.createRadialGradient(p.x, p.y, radiusPx * 0.62, p.x, p.y, haloR);
      halo.addColorStop(0, isActive ? 'rgba(61,248,235,0)' : 'rgba(255,192,92,0)');
      halo.addColorStop(0.5, isActive ? 'rgba(56,246,233,.3)' : 'rgba(255,181,86,.18)');
      halo.addColorStop(1, isActive ? 'rgba(34,209,210,0)' : 'rgba(255,150,70,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(p.x, p.y, haloR, 0, TAU);
      ctx.fill();
      ctx.restore();

      // Vertical guide pillar for active ring.
      if (isActive && p.depth < 1250) {
        const pillarTop = cam.project(r.x, r.y + 170, r.z);
        const pillarBot = cam.project(r.x, r.y - 18, r.z);
        if (pillarTop && pillarBot) {
          ctx.save();
          ctx.globalCompositeOperation = 'screen';
          const pg = ctx.createLinearGradient(0, pillarTop.y, 0, pillarBot.y);
          pg.addColorStop(0, 'rgba(62,250,235,0)');
          pg.addColorStop(0.28, 'rgba(62,250,235,.18)');
          pg.addColorStop(0.58, 'rgba(150,255,246,.34)');
          pg.addColorStop(1, 'rgba(62,250,235,.06)');
          ctx.fillStyle = pg;
          const pw = clamp(radiusPx * 0.7, 4, 46);
          ctx.beginPath();
          ctx.moveTo(pillarTop.x - pw * 0.2, pillarTop.y);
          ctx.lineTo(pillarTop.x + pw * 0.2, pillarTop.y);
          ctx.lineTo(p.x + pw, pillarBot.y);
          ctx.lineTo(p.x - pw, pillarBot.y);
          ctx.closePath();
          ctx.fill();
          // Energy particles climbing the pillar.
          for (let k = 0; k < 7; k++) {
            const ph = ((time * 0.55 + k / 7 + r.seedPhase) % 1);
            const py = lerp(pillarBot.y, pillarTop.y, ph);
            const px = p.x + Math.sin(ph * 14 + k * 2.1 + time * 2) * pw * 0.58;
            ctx.fillStyle = `rgba(176,255,247,${(1 - ph) * 0.85})`;
            ctx.beginPath();
            ctx.arc(px, py, clamp(radiusPx * 0.035, 1, 3.2), 0, TAU);
            ctx.fill();
          }
          ctx.restore();
        }
      }

      // Outer glow ring.
      const ringW = clamp(radiusPx * (isActive ? 0.105 : 0.075), 2.2, 17);
      ctx.save();
      ctx.shadowColor = isActive ? 'rgba(54,247,234,.98)' : 'rgba(255,177,77,.8)';
      ctx.shadowBlur = clamp(radiusPx * (isActive ? 0.42 : 0.24), 5, 46);
      ctx.strokeStyle = isActive ? '#28e7db' : 'rgba(255,181,82,.82)';
      ctx.lineWidth = ringW * 1.75;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radiusPx, 0, TAU);
      ctx.stroke();
      ctx.restore();

      // Main saturated thick ring.
      ctx.save();
      const rg = ctx.createLinearGradient(p.x - radiusPx, p.y - radiusPx, p.x + radiusPx, p.y + radiusPx);
      if (isActive) {
        rg.addColorStop(0, '#8ffff5');
        rg.addColorStop(0.42, '#2cf1e1');
        rg.addColorStop(0.78, '#0bbdca');
        rg.addColorStop(1, '#56fff0');
      } else {
        rg.addColorStop(0, '#ffe6a8');
        rg.addColorStop(0.5, '#ffa33f');
        rg.addColorStop(1, '#ff7c36');
      }
      ctx.strokeStyle = rg;
      ctx.lineWidth = ringW;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radiusPx, 0, TAU);
      ctx.stroke();

      // White-hot core arc.
      ctx.strokeStyle = isActive ? 'rgba(236,255,251,.98)' : 'rgba(255,248,218,.78)';
      ctx.lineWidth = Math.max(1.1, ringW * 0.28);
      ctx.setLineDash([radiusPx * 0.58, radiusPx * 0.34]);
      ctx.lineDashOffset = -time * (isActive ? 42 : 18) * (isActive ? 1 : 0.7);
      ctx.beginPath();
      ctx.arc(p.x, p.y, radiusPx, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);

      // Animated inner chevrons for active target.
      if (isActive && radiusPx > 26) {
        for (let k = 0; k < 4; k++) {
          const a = time * 0.7 + k * (TAU / 4);
          const ax = p.x + Math.cos(a) * radiusPx * 0.82;
          const ay = p.y + Math.sin(a) * radiusPx * 0.82;
          ctx.fillStyle = 'rgba(226,255,250,.9)';
          ctx.beginPath();
          ctx.arc(ax, ay, clamp(radiusPx * 0.036, 1.5, 4.5), 0, TAU);
          ctx.fill();
        }
      }

      // Number plate above the ring.
      const numY = p.y - radiusPx - clamp(radiusPx * 0.28, 15, 44) - 13;
      const fs = clamp(radiusPx * 0.24, 10, 28);
      ctx.font = `900 ${fs}px "Trebuchet MS", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(11,10,26,.85)';
      ctx.shadowBlur = 8;
      ctx.fillStyle = isActive ? '#cffff9' : 'rgba(255,225,169,.8)';
      ctx.fillText(String(r.number).padStart(2, '0'), p.x, numY);
      ctx.shadowBlur = 0;
      ctx.restore();
    }

    if (stripActive) this._drawStripMarker(cam, W, H, time, fxState);
  }

  _drawStripMarker(cam, W, H, time, fxState) {
    const ctx = this.ctx;
    const strip = this.course.strip;
    const z = strip.zStart + 95;
    const x = centerX(z, this.seed);
    const y = canyonFloorAt(z, x, this.seed) + 38;
    const p = cam.project(x, y, z);
    if (!p) return;
    const rp = p.scale * 15.5;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const g = ctx.createRadialGradient(p.x, p.y, rp * 0.2, p.x, p.y, rp * 2.4);
    g.addColorStop(0, 'rgba(255,242,171,.76)');
    g.addColorStop(0.35, 'rgba(255,177,78,.34)');
    g.addColorStop(1, 'rgba(255,113,62,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, rp * 2.4, 0, TAU);
    ctx.fill();
    // Downward arrows toward threshold.
    ctx.fillStyle = '#fff3bf';
    const pulse = Math.sin(time * 4) * 0.5 + 0.5;
    for (let k = 0; k < 2; k++) {
      const ay = p.y - rp * 0.4 + k * rp * 0.56 + pulse * rp * 0.16;
      const aw = clamp(rp * 0.34, 7, 22);
      ctx.beginPath();
      ctx.moveTo(p.x - aw, ay);
      ctx.lineTo(p.x, ay + aw * 0.9);
      ctx.lineTo(p.x + aw, ay);
      ctx.lineTo(p.x + aw * 0.58, ay);
      ctx.lineTo(p.x, ay + aw * 0.38);
      ctx.lineTo(p.x - aw * 0.58, ay);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  _drawAtmosphere(cam, W, H, fxState) {
    const ctx = this.ctx;
    const horizon = clamp(cam.horizonY, H * 0.23, H * 0.86);
    ctx.save();
    // Warm haze along the canyon depth.
    let g = ctx.createLinearGradient(0, horizon - H * 0.14, 0, horizon + H * 0.28);
    g.addColorStop(0, 'rgba(255,156,105,0)');
    g.addColorStop(0.36, 'rgba(255,142,93,.22)');
    g.addColorStop(0.6, 'rgba(244,104,88,.13)');
    g.addColorStop(1, 'rgba(88,38,76,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Vignette tinted plum rather than black.
    g = ctx.createRadialGradient(W * 0.5, H * 0.47, Math.min(W, H) * 0.3, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
    g.addColorStop(0, 'rgba(25,8,37,0)');
    g.addColorStop(1, 'rgba(22,7,38,.43)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  _drawAir(cam, W, H, time, fxState) {
    const ctx = this.ctx;
    const speed = clamp(fxState.speedFactor ?? 0.5, 0, 1.25);
    const vibe = fxState.mode === 'title' ? 0.28 : speed;
    ctx.save();
    // Air motes / dust flecks moving toward camera.
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < this.dust.length; i++) {
      const d = this.dust[i];
      const zPhase = ((time * (0.34 + d.speed * 0.42) * (0.4 + vibe) + d.rad * 1.7) % 1);
      const localZ = 5 + (1 - zPhase) * 85;
      const scale = cam.focal / localZ;
      const lx = Math.cos(d.ang) * (0.38 + d.rad * 0.9) * W * 0.65;
      const ly = Math.sin(d.ang) * (0.28 + d.rad * 0.55) * H;
      const px = W * 0.5 + lx * (0.5 + scale * 0.0005);
      const py = H * 0.54 + ly * (0.55 + scale * 0.0007);
      const a = clamp((1 - zPhase) * 0.3 * (0.35 + vibe), 0, 0.38);
      const r = clamp(scale * 0.012, 0.8, 3.4);
      ctx.fillStyle = i % 3 === 0 ? `rgba(255,210,140,${a})` : `rgba(255,155,110,${a * 0.8})`;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, TAU);
      ctx.fill();
    }

    // Speed streaks at the edges of frame, never over the focal center.
    if (vibe > 0.45) {
      const strength = smoothstep(0.45, 1.05, vibe);
      for (let i = 0; i < this.speedLines.length; i++) {
        const l = this.speedLines[i];
        const t = (time * l.speed * (0.6 + vibe * 0.55) + l.off) % 1;
        const side = l.x < 0 ? -1 : 1;
        const edge = Math.abs(l.x);
        const x0 = W * 0.5 + side * W * (0.25 + edge * 0.29) * (0.65 + t * 0.7);
        const y = H * l.y;
        const len = l.len * H * (0.35 + t * 0.95);
        const slant = side * len * 0.58;
        const alpha = l.alpha * strength * Math.sin(t * Math.PI) * 0.6;
        const grd = ctx.createLinearGradient(x0, y, x0 + slant, y - len * 0.35);
        grd.addColorStop(0, `rgba(255,224,183,0)`);
        grd.addColorStop(0.45, `rgba(255,231,201,${alpha})`);
        grd.addColorStop(1, `rgba(255,174,115,0)`);
        ctx.strokeStyle = grd;
        ctx.lineWidth = l.depth === 0 ? 1.1 : l.depth === 1 ? 1.7 : 2.2;
        ctx.beginPath();
        ctx.moveTo(x0, y);
        ctx.lineTo(x0 + slant, y - len * 0.35);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _drawSunRays(cam, W, H) {
    const ctx = this.ctx;
    const p = cam.projectDirection(-0.25, 0.085, 0.97);
    const sx = clamp(p.x, -W * 0.1, W * 1.05);
    const sy = clamp(p.y, -H * 0.1, H * 0.8);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const len = W * 1.25;
    const g = ctx.createLinearGradient(sx, sy, sx + len * 0.82, sy + H * 0.64);
    g.addColorStop(0, 'rgba(255,206,142,.24)');
    g.addColorStop(0.45, 'rgba(255,148,102,.11)');
    g.addColorStop(1, 'rgba(255,112,101,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + len * 0.46, sy - H * 0.08);
    ctx.lineTo(sx + len * 0.88, sy + H * 0.7);
    ctx.lineTo(sx + len * 0.38, sy + H * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
