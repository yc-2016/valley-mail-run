import { clamp, lerp, smoothstep, TAU } from './math.js';
import { projectPoly, polygonBounds, tracePoly } from './project.js';

const C = {
  cream: '#ffe0ae',
  creamHot: '#fff3cf',
  creamMid: '#e7b77f',
  creamShade: '#ad6d58',
  coral: '#ef5b42',
  coralHot: '#ff9a62',
  coralDark: '#9e3044',
  teal: '#1ec9bd',
  tealDeep: '#0c6e79',
  ink: '#231a36',
  glass: '#153d56',
  glassHot: '#ffb26f',
  tire: '#151426',
  metal: '#d1ad8c',
};

function basisOf(state) {
  const h = state.heading, p = state.pitch, b = state.bank;
  const ch = Math.cos(h), sh = Math.sin(h);
  const cp = Math.cos(p), sp = Math.sin(p);
  const cb = Math.cos(b), sb = Math.sin(b);
  // Forward after heading + pitch.
  const f0 = { x: sh * cp, y: sp, z: ch * cp };
  // Right after heading (level). Right turns toward +x for positive heading.
  const r0 = { x: ch, y: 0, z: -sh };
  // Up.
  const u0 = { x: -sh * sp, y: cp, z: -ch * sp };
  // Positive bank = right wing down: rotate right/up around forward.
  return {
    right: { x: r0.x * cb - u0.x * sb, y: r0.y * cb - u0.y * sb, z: r0.z * cb - u0.z * sb },
    up: { x: u0.x * cb + r0.x * sb, y: u0.y * cb + r0.y * sb, z: u0.z * cb + r0.z * sb },
    fwd: f0,
  };
}

function makeFrame(cam, state) {
  const b = basisOf(state);
  const origin = { x: state.x, y: state.y, z: state.z };
  const world = (lx, ly, lz) => ({
    x: origin.x + b.right.x * lx + b.up.x * ly + b.fwd.x * lz,
    y: origin.y + b.right.y * lx + b.up.y * ly + b.fwd.y * lz,
    z: origin.z + b.right.z * lx + b.up.z * ly + b.fwd.z * lz,
  });
  const proj = (lx, ly, lz) => {
    const w = world(lx, ly, lz);
    return cam.project(w.x, w.y, w.z);
  };
  const depth = (lx, ly, lz) => {
    const w = world(lx, ly, lz);
    return cam.depthOf(w.x, w.y, w.z);
  };
  return { world, proj, depth, origin };
}

export class PlaneRenderer {
  constructor(ctx) {
    this.ctx = ctx;
  }

  draw(cam, state, time) {
    const ctx = this.ctx;
    const f = makeFrame(cam, state);
    const layers = [];
    const add = (name, depth, fn) => layers.push({ name, depth, fn });
    const ext = clamp(state.gear, 0, 1);
    const gearSwing = smoothstep(0, 1, ext);

    add('farMainGear', f.depth(2.75, -1.0, 0.9) + 0.15, () => this._gear(f, 2.75, 0.9, gearSwing, true, time));
    add('farWing', f.depth(3.0, 0.05, 0.2), () => this._wing(f, 1, time, state));
    add('fuselage', f.depth(-0.2, 0.0, -0.4), () => this._fuselage(f, time, state));
    add('tailPlaneFar', f.depth(0.9, 0.42, -4.9) + 0.08, () => this._tailplane(f, 1, time));
    add('tailFin', f.depth(0.0, 1.8, -5.0), () => this._tailfin(f, time));
    add('nearWing', f.depth(-3.0, 0.05, 0.2) - 0.1, () => this._wing(f, -1, time, state));
    add('tailPlaneNear', f.depth(-0.9, 0.42, -4.9) - 0.1, () => this._tailplane(f, -1, time));
    add('nearMainGear', f.depth(-2.75, -1.0, 0.9), () => this._gear(f, -2.75, 0.9, gearSwing, false, time));
    add('tailGear', f.depth(0.0, -0.8, -4.75), () => this._tailwheel(f, gearSwing, time));
    add('canopy', f.depth(-0.35, 1.22, 2.3) - 0.35, () => this._canopy(f, time));
    add('spinner', f.depth(0.0, 0.1, 5.7), () => this._spinner(f, time));
    add('prop', f.depth(0.0, 0.1, 6.15) - 0.5, () => this._propeller(f, state, time));

    layers.sort((a, b) => b.depth - a.depth);
    ctx.save();
    for (let i = 0; i < layers.length; i++) {
      ctx.save();
      layers[i].fn();
      ctx.restore();
    }
    ctx.restore();
  }

  _poly(f, pts, fill, stroke, lineWidth = 1) {
    const ctx = this.ctx;
    const worldPts = pts.map((p) => f.world(p[0], p[1], p[2]));
    const poly = projectPoly(this._cam || f.cam, worldPts);
    if (!poly) return null;
    ctx.beginPath();
    ctx.moveTo(poly[0].x, poly[0].y);
    for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke(); }
    return poly;
  }

  _pp(f, pts) {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const p = f.proj(pts[i][0], pts[i][1], pts[i][2]);
      if (!p) return null;
      out.push(p);
    }
    return out;
  }

  _fillPoly(f, pts, fill) {
    const ctx = this.ctx;
    const p = this._pp(f, pts);
    if (!p) return null;
    ctx.beginPath();
    ctx.moveTo(p[0].x, p[0].y);
    for (let i = 1; i < p.length; i++) ctx.lineTo(p[i].x, p[i].y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    return p;
  }

  _strokePts(f, pts, color, width, cap = 'round') {
    const ctx = this.ctx;
    const p = this._pp(f, pts);
    if (!p) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = cap;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(p[0].x, p[0].y);
    for (let i = 1; i < p.length; i++) ctx.lineTo(p[i].x, p[i].y);
    ctx.stroke();
  }

  _wingShape(side) {
    const xr = side * 0.52, xt = side * 5.7;
    const yRoot = 1.08, yTip = 1.34;
    const q = (x) => {
      const t = side > 0 ? (x - 0.52) / 5.18 : (0.52 - x) / 5.18;
      const y = lerp(yRoot, yTip, Math.pow(clamp(t, 0, 1), 0.85)) - Math.sin(clamp(t, 0, 1) * Math.PI) * 0.11;
      const zle = lerp(1.74, 0.52, t);
      const zte = lerp(-1.25, -1.06, t);
      return { x, y, zle, zte, t };
    };
    return { q, xr, xt };
  }

  _wing(f, side, time, state) {
    const ctx = this.ctx;
    const { q } = this._wingShape(side);
    const strip = (t0, t1) => {
      const a = q(lerp(side * 0.52, side * 5.7, t0));
      const b = q(lerp(side * 0.52, side * 5.7, t1));
      return [
        [a.x, a.y, a.zte - 0.04], [a.x, a.y, a.zle], [b.x, b.y, b.zle], [b.x, b.y, b.zte - 0.04],
      ];
    };
    // Soft drop shadow below the wing in the air.
    const shadowPts = strip(0.02, 0.98).map((p) => [p[0], p[1] - 0.32, p[2] - 0.1]);
    this._fillPoly(f, shadowPts, 'rgba(28,10,42,.18)');

    // Underside thickness wedge along trailing edge.
    const under = [
      [q(side * 0.52).x, q(side * 0.52).y - 0.1, q(side * 0.52).zte],
      [q(side * 5.7).x, q(side * 5.7).y - 0.1, q(side * 5.7).zte],
      [q(side * 5.7).x, q(side * 5.7).y + 0.03, q(side * 5.7).zle + 0.18],
      [q(side * 0.52).x, q(side * 0.52).y + 0.03, q(side * 0.52).zle + 0.18],
    ];
    this._fillPoly(f, under, '#642d43');

    // Base wing.
    const basePts = strip(0, 1);
    const base = this._pp(f, basePts);
    if (!base) return;
    const b = { minX: Math.min(...base.map((p) => p.x)), maxX: Math.max(...base.map((p) => p.x)), minY: Math.min(...base.map((p) => p.y)), maxY: Math.max(...base.map((p) => p.y)) };
    const g = ctx.createLinearGradient(b.minX, b.minY, b.maxX, b.maxY);
    if (side < 0) {
      g.addColorStop(0, '#fff0c9');
      g.addColorStop(0.42, '#f6cd97');
      g.addColorStop(0.8, '#e09368');
      g.addColorStop(1, '#c46a58');
    } else {
      g.addColorStop(0, '#d99a72');
      g.addColorStop(0.45, '#efba84');
      g.addColorStop(1, '#ffd89d');
    }
    ctx.fillStyle = g;
    this._trace(base);
    ctx.fill();

    // Livery bands: coral mid stripe + deep teal tip block + warm cream cap.
    this._fillPoly(f, strip(0.62, 0.72), side < 0 ? '#e9573e' : '#cf4b45');
    this._fillPoly(f, strip(0.85, 1.0), side < 0 ? '#166b76' : '#155867');
    this._fillPoly(f, strip(0.925, 1.0), side < 0 ? '#ff9860' : '#e87854');
    this._fillPoly(f, strip(0.0, 0.09), 'rgba(255,255,235,.18)');

    // Aileron seam.
    const seam = [];
    for (let i = 0; i <= 8; i++) {
      const t = lerp(0.1, 0.61, i / 8);
      const p = q(lerp(side * 0.52, side * 5.7, t));
      seam.push([p.x, p.y + 0.03, lerp(p.zte, p.zle, 0.34)]);
    }
    this._strokePts(f, seam, side < 0 ? 'rgba(105,52,57,.58)' : 'rgba(105,52,57,.44)', 1.5);
    this._strokePts(f, seam.map((p) => [p[0], p[1] - 0.015, p[2] - 0.03]), 'rgba(255,225,168,.46)', 1);

    // Leading-edge sun glare.
    const le = [];
    for (let i = 0; i <= 10; i++) {
      const p = q(lerp(side * 0.52, side * 5.7, i / 10));
      le.push([p.x, p.y + 0.055, p.zle]);
    }
    this._strokePts(f, le, side < 0 ? '#fff5cc' : '#ffd6a0', side < 0 ? 4.5 : 3.2);
    this._strokePts(f, le.map((p) => [p[0], p[1] - 0.07, p[2] - 0.08]), 'rgba(75,29,52,.6)', 1.8);

    // Wingtip navigation lights: red left, green-teal right, with pulses.
    const tip = q(side * 5.7);
    const tp = f.proj(tip.x + side * 0.08, tip.y + 0.14, tip.zle - 0.35);
    if (tp) {
      const pulse = 0.7 + 0.3 * Math.sin(time * 5.2 + (side < 0 ? 0 : Math.PI));
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const col = side < 0 ? '255,74,68' : '73,255,212';
      const lg = ctx.createRadialGradient(tp.x, tp.y, 0, tp.x, tp.y, clamp(tp.scale * 1.6, 6, 34));
      lg.addColorStop(0, `rgba(${col},${0.95 * pulse})`);
      lg.addColorStop(0.3, `rgba(${col},${0.52 * pulse})`);
      lg.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(tp.x, tp.y, clamp(tp.scale * 1.6, 6, 34), 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#fffce9';
      ctx.beginPath();
      ctx.arc(tp.x, tp.y, clamp(tp.scale * 0.17, 2, 5), 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // Wing strut on high-wing mail plane.
    const strutA = [side * 0.78, -0.7, 0.75];
    const strutB = [side * 3.15, 1.15, 0.92];
    this._strokePts(f, [strutA, strutB], side < 0 ? '#2e1c3c' : '#442441', 4.2);
    this._strokePts(f, [strutA, strutB], side < 0 ? '#f2c28c' : '#d69569', 2.2);
  }

  _fuselage(f, time, state) {
    const ctx = this.ctx;
    // Left-facing body silhouette at x = -0.52 (near side toward camera).
    const xb = 0.0, xs = -0.62;
    const dorsal = [];
    const topLine = [
      [5.25, 0.38], [4.72, 0.75], [3.65, 0.96], [1.9, 1.08], [-0.8, 1.04], [-3.2, 0.86], [-4.75, 0.55], [-5.62, 0.24],
    ];
    const botLine = [
      [-5.62, -0.06], [-4.65, -0.43], [-2.8, -0.82], [-0.4, -0.98], [2.0, -0.94], [3.9, -0.68], [5.05, -0.36], [5.58, 0.0], [5.25, 0.38],
    ];
    const sidePoly = [];
    for (const p of topLine) sidePoly.push([xs, p[1], p[0]]);
    for (const p of botLine) sidePoly.push([xs, p[1], p[0]]);
    // Right/top deck to give a rounded fuselage volume.
    const deckPoly = [];
    for (const p of topLine) deckPoly.push([xb, p[1] + 0.12, p[0]]);
    for (let i = topLine.length - 1; i >= 0; i--) {
      const p = topLine[i];
      deckPoly.push([xs, p[1], p[0]]);
    }

    // Soft body glow / rim.
    const side = this._fillPoly(f, sidePoly, '#d99770');
    if (side) {
      const b = { minX: Math.min(...side.map((p) => p.x)), maxX: Math.max(...side.map((p) => p.x)), minY: Math.min(...side.map((p) => p.y)), maxY: Math.max(...side.map((p) => p.y)) };
      // Longitudinal sun-to-shadow gradient.
      const g = ctx.createLinearGradient(b.maxX, b.minY, b.minX, b.maxY);
      g.addColorStop(0, '#ffe7b8');
      g.addColorStop(0.34, '#f0bd87');
      g.addColorStop(0.62, '#c57f64');
      g.addColorStop(1, '#7c4051');
      ctx.save();
      ctx.fillStyle = g;
      this._trace(side);
      ctx.fill();
      ctx.clip();
      // Vertical cylindrical shade: darker toward belly.
      const vg = ctx.createLinearGradient(0, b.minY, 0, b.maxY);
      vg.addColorStop(0, 'rgba(255,238,190,.16)');
      vg.addColorStop(0.52, 'rgba(255,170,110,.02)');
      vg.addColorStop(0.82, 'rgba(83,37,62,.26)');
      vg.addColorStop(1, 'rgba(37,17,47,.5)');
      ctx.fillStyle = vg;
      ctx.fillRect(b.minX - 4, b.minY - 4, b.maxX - b.minX + 8, b.maxY - b.minY + 8);

      // Coral speed stripe along the flank.
      const stripe = [
        [xs - 0.02, 0.38, 5.0], [xs - 0.02, 0.44, 4.1], [xs - 0.02, 0.2, 0.2], [xs - 0.02, 0.18, -4.7], [xs - 0.02, -0.08, -4.7],
        [xs - 0.02, -0.05, 0.2], [xs - 0.02, 0.17, 4.1], [xs - 0.02, 0.13, 5.0],
      ];
      this._fillPoly(f, stripe, 'rgba(230,73,55,.94)');
      ctx.restore();
    }

    // Top deck lighter sunlit surface.
    const deck = this._fillPoly(f, deckPoly, '#f6c88f');
    if (deck) {
      const db = { minX: Math.min(...deck.map((p) => p.x)), maxX: Math.max(...deck.map((p) => p.x)) };
      const g = ctx.createLinearGradient(db.minX, 0, db.maxX, 0);
      g.addColorStop(0, 'rgba(255,246,207,.88)');
      g.addColorStop(0.55, 'rgba(255,204,133,.35)');
      g.addColorStop(1, 'rgba(178,97,78,.1)');
      ctx.save();
      ctx.fillStyle = g;
      this._trace(deck);
      ctx.fill();
      ctx.restore();
    }

    // Top sun rim along roof line.
    const rimPts = topLine.map((p) => [0.08, p[1] + 0.15, p[0]]);
    this._strokePts(f, rimPts, 'rgba(255,246,206,.88)', 3.2);

    // Belly shade line.
    const bellyPts = botLine.map((p) => [xs - 0.03, p[1], p[0]]);
    this._strokePts(f, bellyPts, 'rgba(39,18,49,.72)', 3.2);

    // Mail service markings and panel seams.
    const panelZs = [4.35, 2.85, 0.55, -2.0, -4.1];
    for (const z of panelZs) {
      this._strokePts(f, [[xs - 0.04, -0.66, z], [xs - 0.04, 0.78, z]], 'rgba(71,31,53,.34)', 1.2);
    }
    // Door outline at mid cabin.
    const door = [
      [xs - 0.05, 0.12, 1.2], [xs - 0.05, 0.68, 1.24], [xs - 0.05, 0.7, 0.25], [xs - 0.05, 0.1, 0.2],
    ];
    this._strokePts(f, [...door, door[0]], 'rgba(66,28,51,.52)', 1.4);
    // Gold "ROYAL MAIL" style roundel.
    const mark = f.proj(xs - 0.07, 0.34, -0.55);
    if (mark) {
      const r = clamp(mark.scale * 0.31, 2.4, 20);
      ctx.save();
      ctx.fillStyle = 'rgba(255,220,138,.92)';
      ctx.beginPath(); ctx.arc(mark.x, mark.y, r, 0, TAU); ctx.fill();
      ctx.fillStyle = '#2b1a38';
      ctx.beginPath(); ctx.arc(mark.x, mark.y, r * 0.66, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#ffd27b';
      ctx.lineWidth = Math.max(1, r * 0.22);
      ctx.beginPath();
      ctx.moveTo(mark.x - r * 0.38, mark.y + r * 0.1);
      ctx.lineTo(mark.x, mark.y - r * 0.34);
      ctx.lineTo(mark.x + r * 0.38, mark.y + r * 0.1);
      ctx.stroke();
      ctx.restore();
    }
    // Registration tail letters.
    const reg = f.proj(xs - 0.08, -0.05, -3.55);
    if (reg && reg.scale > 12) {
      ctx.save();
      ctx.font = `900 ${clamp(reg.scale * 0.2, 5, 18)}px "Trebuchet MS", sans-serif`;
      ctx.fillStyle = 'rgba(255,229,180,.86)';
      ctx.textAlign = 'center';
      ctx.fillText('CM·03', reg.x, reg.y);
      ctx.restore();
    }

    // Nose cowl shading and exhaust.
    const nose = f.proj(xs - 0.08, 0.04, 5.16);
    if (nose) {
      const r = clamp(nose.scale * 0.42, 3, 23);
      const g = ctx.createRadialGradient(nose.x, nose.y, 0, nose.x, nose.y, r);
      g.addColorStop(0, 'rgba(87,34,50,.42)');
      g.addColorStop(1, 'rgba(87,34,50,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(nose.x, nose.y, r, 0, TAU);
      ctx.fill();
    }
    const exhaust = f.proj(xs - 0.18, -0.5, 4.32);
    if (exhaust) {
      const ex = clamp(exhaust.scale * 0.14, 1.5, 8);
      ctx.fillStyle = '#2d1c35';
      ctx.beginPath();
      ctx.ellipse(exhaust.x, exhaust.y, ex * 1.4, ex * 0.75, -0.2, 0, TAU);
      ctx.fill();
      if (state.throttle > 0.3) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const glow = ctx.createRadialGradient(exhaust.x - ex * 2, exhaust.y + ex * 0.2, 0, exhaust.x - ex * 2, exhaust.y + ex * 0.2, ex * 4);
        glow.addColorStop(0, 'rgba(255,207,126,.34)');
        glow.addColorStop(1, 'rgba(255,120,74,0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(exhaust.x - ex * 2, exhaust.y + ex * 0.2, ex * 4, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  _tailfin(f, time) {
    const ctx = this.ctx;
    const x = 0.02;
    // Shadowed right face offset for thickness.
    const body = [
      [x, 0.42, -3.65], [x, 3.05, -5.18], [x, 3.02, -5.56], [x, 0.52, -5.42],
    ];
    this._fillPoly(f, body, '#c95d49');
    const poly = this._pp(f, body);
    if (poly) {
      const b = { minX: Math.min(...poly.map((p) => p.x)), maxX: Math.max(...poly.map((p) => p.x)), minY: Math.min(...poly.map((p) => p.y)), maxY: Math.max(...poly.map((p) => p.y)) };
      const g = ctx.createLinearGradient(b.minX, b.minY, b.maxX, b.maxY);
      g.addColorStop(0, '#fff0c4');
      g.addColorStop(0.36, '#ffd39b');
      g.addColorStop(0.7, '#e97a57');
      g.addColorStop(1, '#a64249');
      ctx.fillStyle = g;
      this._trace(poly);
      ctx.fill();
    }
    // Teal diagonal fin band and coral base.
    const band = [
      [x - 0.02, 1.82, -4.02], [x - 0.02, 2.34, -4.72], [x - 0.02, 2.08, -5.04], [x - 0.02, 1.56, -4.6],
    ];
    this._fillPoly(f, band, '#1f8f9a');
    this._fillPoly(f, [
      [x - 0.02, 0.48, -3.66], [x - 0.02, 1.16, -3.86], [x - 0.02, 1.04, -5.42], [x - 0.02, 0.54, -5.4],
    ], '#e8543f');
    // Leading edge highlight, rudder seam, and fin number.
    this._strokePts(f, [[x, 0.48, -3.66], [x, 3.05, -5.18]], '#fff1c1', 3.4);
    this._strokePts(f, [[x - 0.03, 0.65, -5.05], [x - 0.03, 2.66, -5.38]], 'rgba(62,26,49,.55)', 1.6);
    const num = f.proj(x - 0.06, 2.42, -4.92);
    if (num && num.scale > 10) {
      ctx.save();
      ctx.font = `900 ${clamp(num.scale * 0.34, 7, 28)}px "Trebuchet MS", sans-serif`;
      ctx.fillStyle = '#fff2ca';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.save();
      ctx.translate(num.x, num.y);
      ctx.transform(1, 0.15, 0, 1, 0, 0);
      ctx.fillText('03', 0, 0);
      ctx.restore();
      ctx.restore();
    }
    // Tail beacon glow.
    const tip = f.proj(x, 3.12, -5.28);
    if (tip) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const pulse = 0.55 + 0.45 * Math.sin(time * 4.5);
      const g = ctx.createRadialGradient(tip.x, tip.y, 0, tip.x, tip.y, clamp(tip.scale * 0.9, 7, 32));
      g.addColorStop(0, `rgba(255,245,205,${0.92 * pulse})`);
      g.addColorStop(0.3, `rgba(255,88,74,${0.68 * pulse})`);
      g.addColorStop(1, 'rgba(255,72,74,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, clamp(tip.scale * 0.9, 7, 32), 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  _tailplane(f, side, time) {
    const xRoot = side * 0.18, xTip = side * 2.65;
    const pts = [
      [xRoot, 0.5, -4.15], [xTip, 0.62, -4.85], [xTip, 0.62, -5.58], [xRoot, 0.5, -5.38],
    ];
    this._fillPoly(f, pts, side < 0 ? '#efb782' : '#d18b69');
    this._strokePts(f, [[xRoot, 0.52, -4.15], [xTip, 0.64, -4.85]], side < 0 ? '#ffedb9' : '#f4bd8e', 2.6);
    this._fillPoly(f, [
      [lerp(xRoot, xTip, 0.78), lerp(0.5, 0.62, 0.78), lerp(-4.15, -4.85, 0.78)],
      [xTip, 0.62, -4.85], [xTip, 0.62, -5.58],
      [lerp(xRoot, xTip, 0.78), lerp(0.5, 0.62, 0.78), lerp(-5.38, -5.58, 0.78)],
    ], '#e85742');
  }

  _canopy(f, time) {
    const ctx = this.ctx;
    const outer = [
      [-0.55, 0.95, 3.72], [-0.5, 1.42, 3.28], [-0.36, 1.7, 2.72], [-0.36, 1.62, 2.05], [-0.48, 0.98, 1.96],
    ];
    const poly = this._pp(f, outer);
    if (!poly) return;
    const b = { minX: Math.min(...poly.map((p) => p.x)), maxX: Math.max(...poly.map((p) => p.x)), minY: Math.min(...poly.map((p) => p.y)), maxY: Math.max(...poly.map((p) => p.y)) };
    // Frame underlay.
    ctx.save();
    ctx.strokeStyle = '#fff0c3';
    ctx.lineWidth = clamp((b.maxY - b.minY) * 0.14, 2, 9);
    ctx.lineJoin = 'round';
    this._trace(poly);
    ctx.stroke();
    // Glass.
    const g = ctx.createLinearGradient(b.minX, b.minY, b.maxX, b.maxY);
    g.addColorStop(0, '#ffbd7a');
    g.addColorStop(0.24, '#a36c7b');
    g.addColorStop(0.5, '#23465f');
    g.addColorStop(1, '#10263e');
    ctx.fillStyle = g;
    this._trace(poly);
    ctx.fill();
    ctx.clip();
    // Sunset glint on glass.
    const glint = [
      [b.minX - 4, b.minY + (b.maxY - b.minY) * 0.36],
      [b.maxX + 4, b.minY - 2],
      [b.maxX + 4, b.minY + (b.maxY - b.minY) * 0.22],
      [b.minX - 4, b.minY + (b.maxY - b.minY) * 0.62],
    ];
    ctx.fillStyle = 'rgba(255,213,151,.52)';
    ctx.beginPath();
    ctx.moveTo(glint[0][0], glint[0][1]);
    for (let i = 1; i < 4; i++) ctx.lineTo(glint[i][0], glint[i][1]);
    ctx.closePath();
    ctx.fill();
    // Pilot silhouette.
    const head = f.proj(-0.12, 1.29, 2.48);
    if (head) {
      ctx.fillStyle = 'rgba(20,17,38,.86)';
      ctx.beginPath();
      ctx.arc(head.x, head.y, clamp(head.scale * 0.21, 3, 14), 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(head.x - clamp(head.scale * 0.03, 0, 3), head.y + clamp(head.scale * 0.3, 4, 22), clamp(head.scale * 0.42, 6, 28), clamp(head.scale * 0.26, 4, 18), -0.1, 0, TAU);
      ctx.fill();
    }
    // Window mullion.
    const mullionStart = f.proj(-0.56, 0.98, 2.85);
    const mullionEnd = f.proj(-0.38, 1.68, 2.82);
    if (mullionStart && mullionEnd) {
      ctx.strokeStyle = '#f8d6a1';
      ctx.lineWidth = clamp((b.maxY - b.minY) * 0.08, 1.5, 5);
      ctx.beginPath();
      ctx.moveTo(mullionStart.x, mullionStart.y);
      ctx.lineTo(mullionEnd.x, mullionEnd.y);
      ctx.stroke();
    }
    ctx.restore();
    // Top rim sun glint.
    this._strokePts(f, [[-0.52, 1.44, 3.28], [-0.38, 1.72, 2.72], [-0.38, 1.64, 2.05]], 'rgba(255,246,207,.9)', 2.5);
  }

  _spinner(f, time) {
    const ctx = this.ctx;
    const base = f.proj(0, 0.08, 5.58);
    const tip = f.proj(0, 0.08, 6.42);
    if (!base || !tip) return;
    const r = clamp(base.scale * 0.58, 4, 30);
    // Cowl lip.
    ctx.save();
    const cg = ctx.createLinearGradient(base.x - r, base.y - r, base.x + r, base.y + r);
    cg.addColorStop(0, '#fff0bd');
    cg.addColorStop(0.5, '#df9b6c');
    cg.addColorStop(1, '#693048');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.ellipse(base.x, base.y, r * 1.22, r, 0.1, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,236,190,.7)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // Spinner cone.
    ctx.beginPath();
    ctx.moveTo(base.x - r * 0.42, base.y - r * 0.42);
    ctx.lineTo(tip.x, tip.y);
    ctx.lineTo(base.x + r * 0.42, base.y + r * 0.42);
    ctx.quadraticCurveTo(base.x + r * 0.2, base.y, base.x - r * 0.42, base.y - r * 0.42);
    ctx.closePath();
    const sg = ctx.createLinearGradient(base.x, base.y - r, tip.x, tip.y);
    sg.addColorStop(0, '#fff6ce');
    sg.addColorStop(0.6, '#ffc27d');
    sg.addColorStop(1, '#eb5a42');
    ctx.fillStyle = sg;
    ctx.fill();
    ctx.restore();
  }

  _propeller(f, state, time) {
    const ctx = this.ctx;
    const center = f.proj(0, 0.08, 6.12);
    if (!center) return;
    const radius = 2.24;
    // Build the disc in local plane right/up basis (perpendicular to forward axis).
    const ringPts = [];
    const N = 32;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * TAU;
      ringPts.push([Math.cos(a) * radius, 0.08 + Math.sin(a) * radius, 6.12]);
    }
    const ring = this._pp(f, ringPts);
    if (!ring) return;
    const scale = center.scale;
    const speed = clamp((state.throttle || 0.5) * 0.8 + (state.speed || 0) / 90, 0.2, 1.4);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    // Motion blur disc glow.
    const b = {
      minX: Math.min(...ring.map((p) => p.x)), maxX: Math.max(...ring.map((p) => p.x)),
      minY: Math.min(...ring.map((p) => p.y)), maxY: Math.max(...ring.map((p) => p.y)),
    };
    const cx = (b.minX + b.maxX) * 0.5, cy = (b.minY + b.maxY) * 0.5;
    const rad = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.5;
    const g = ctx.createRadialGradient(cx, cy, rad * 0.05, cx, cy, rad);
    g.addColorStop(0, 'rgba(255,244,208,.28)');
    g.addColorStop(0.3, 'rgba(255,208,151,.16)');
    g.addColorStop(0.7, 'rgba(176,230,225,.12)');
    g.addColorStop(0.94, 'rgba(143,255,242,.34)');
    g.addColorStop(1, 'rgba(255,196,131,.08)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(ring[0].x, ring[0].y);
    for (let i = 1; i < ring.length; i++) ctx.lineTo(ring[i].x, ring[i].y);
    ctx.closePath();
    ctx.fill();
    // Blurred blade sweep arcs: 3 blurred tails + one sharper ghost.
    const spin = time * (16 + speed * 20);
    const bladeCount = 3;
    for (let k = 0; k < bladeCount; k++) {
      const baseA = spin + (k * TAU) / bladeCount;
      for (let ghost = 0; ghost < 3; ghost++) {
        const a0 = baseA - ghost * 0.16 - 0.14;
        const a1 = baseA - ghost * 0.16 + 0.1;
        const r0 = radius * 0.24, r1 = radius;
        const pts = [
          [0.08 + Math.cos(a0) * r0, 0.08 + Math.sin(a0) * r0, 6.12].map((v, i) => i === 0 ? v : v),
        ];
        const blade = [
          [Math.cos(a0) * r0, 0.08 + Math.sin(a0) * r0, 6.12],
          [Math.cos(a0 + 0.12) * radius, 0.08 + Math.sin(a0 + 0.12) * radius, 6.12],
          [Math.cos(a1) * radius, 0.08 + Math.sin(a1) * radius, 6.12],
          [Math.cos(a1 - 0.06) * r0, 0.08 + Math.sin(a1 - 0.06) * r0, 6.12],
        ];
        const alpha = ghost === 0 ? 0.38 : 0.14 - ghost * 0.03;
        this._fillPoly(f, blade, ghost === 0 ? `rgba(41,29,52,${alpha})` : `rgba(255,190,117,${alpha})`);
      }
    }
    // Crisp outer rim arcs and highlight tips.
    const rimGrad = ctx.createLinearGradient(b.minX, b.minY, b.maxX, b.maxY);
    rimGrad.addColorStop(0, 'rgba(255,244,208,.75)');
    rimGrad.addColorStop(0.5, 'rgba(255,176,109,.28)');
    rimGrad.addColorStop(1, 'rgba(81,255,238,.6)');
    ctx.strokeStyle = rimGrad;
    ctx.lineWidth = clamp(scale * 0.09, 1.2, 4.5);
    ctx.beginPath();
    ctx.moveTo(ring[0].x, ring[0].y);
    for (let i = 1; i < ring.length; i++) ctx.lineTo(ring[i].x, ring[i].y);
    ctx.closePath();
    ctx.stroke();
    // Glowing arc segments along tip path.
    for (let k = 0; k < 2; k++) {
      const a0 = spin * 0.7 + k * Math.PI;
      const arc = [];
      for (let i = 0; i <= 8; i++) {
        const a = a0 + (i / 8) * 0.8;
        arc.push([Math.cos(a) * radius * 0.97, 0.08 + Math.sin(a) * radius * 0.97, 6.12]);
      }
      const ap = this._pp(f, arc);
      if (ap) {
        ctx.strokeStyle = k === 0 ? 'rgba(255,241,205,.86)' : 'rgba(110,255,241,.62)';
        ctx.lineWidth = clamp(scale * 0.08, 1.4, 4);
        ctx.beginPath();
        ctx.moveTo(ap[0].x, ap[0].y);
        for (let i = 1; i < ap.length; i++) ctx.lineTo(ap[i].x, ap[i].y);
        ctx.stroke();
      }
    }
    // Center hub over blur.
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#ffe8b7';
    ctx.beginPath();
    ctx.arc(center.x, center.y, clamp(scale * 0.19, 2.6, 10), 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#e95742';
    ctx.beginPath();
    ctx.arc(center.x, center.y, clamp(scale * 0.09, 1.2, 5), 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  _gear(f, x, z, ext, far, time) {
    const ctx = this.ctx;
    const top = [x, -0.26, z];
    const drop = 2.1 * ext;
    const foot = [x, -0.52 - drop, z + 0.05];
    const pivot = [x, -0.28, z - 0.7];
    // Gear bay cover.
    const bay = this._pp(f, [[x - 0.2, -0.18, z + 1.1], [x + 0.2, -0.18, z + 1.1], [x + 0.2, -0.18, z - 0.95], [x - 0.2, -0.18, z - 0.95]]);
    if (bay) {
      ctx.fillStyle = far ? 'rgba(54,25,46,.75)' : 'rgba(32,18,43,.82)';
      ctx.beginPath();
      ctx.moveTo(bay[0].x, bay[0].y);
      for (let i = 1; i < bay.length; i++) ctx.lineTo(bay[i].x, bay[i].y);
      ctx.closePath();
      ctx.fill();
    }
    if (ext < 0.03) return;
    // Diagonal drag brace.
    this._strokePts(f, [pivot, [x, lerp(-0.5, -0.5 - drop, 0.42), z - 0.25]], far ? '#593246' : '#352035', 3.4);
    // Oleo strut.
    this._strokePts(f, [top, foot], far ? '#6c3d4b' : '#2e1c39', 5.5);
    this._strokePts(f, [top, foot], far ? '#c38867' : '#dba37c', 2.5);
    // Wheel.
    const wp = f.proj(x, foot[1] - 0.15, foot[2]);
    if (!wp) return;
    const r = clamp(wp.scale * 0.66, 3, 27);
    ctx.save();
    ctx.translate(wp.x, wp.y);
    ctx.rotate(0.15 * (far ? 1 : -1));
    // Tire thickness shadow.
    ctx.fillStyle = '#0e0e20';
    ctx.beginPath();
    ctx.ellipse(far ? r * 0.18 : -r * 0.18, 0, r * 1.28, r * 0.98, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = C.tire;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.14, r * 0.9, 0, 0, TAU);
    ctx.fill();
    // Sidewall sun tint.
    ctx.strokeStyle = far ? 'rgba(255,152,98,.48)' : 'rgba(255,180,119,.66)';
    ctx.lineWidth = Math.max(1.2, r * 0.12);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.8, -2.5, 0.55);
    ctx.stroke();
    // Hub.
    ctx.fillStyle = far ? '#b98a73' : '#ffe4b0';
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.5, r * 0.4, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#df5a42';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.2, 0, TAU);
    ctx.fill();
    // Strut scissor hint.
    ctx.restore();
    const strutVisible = clamp(ext * 1.2 - 0.1, 0, 1);
    if (strutVisible > 0.2) {
      this._strokePts(f, [[x, -0.55 - drop * 0.35, z + 0.25], [x, -0.56 - drop * 0.55, z - 0.22]], 'rgba(255,209,153,.58)', 1.8);
    }
  }

  _tailwheel(f, ext, time) {
    if (ext < 0.03) return;
    const ctx = this.ctx;
    const drop = 0.72 * ext;
    this._strokePts(f, [[0, -0.44, -4.8], [0, -0.52 - drop, -4.92]], '#2c1b38', 4);
    this._strokePts(f, [[0, -0.44, -4.8], [0, -0.52 - drop, -4.92]], '#d69b75', 1.8);
    const wp = f.proj(0, -0.64 - drop, -4.95);
    if (!wp) return;
    const r = clamp(wp.scale * 0.28, 2, 11);
    ctx.fillStyle = C.tire;
    ctx.beginPath();
    ctx.ellipse(wp.x, wp.y, r * 1.18, r * 0.94, 0.1, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#d89b74';
    ctx.beginPath();
    ctx.ellipse(wp.x, wp.y, r * 0.5, r * 0.42, 0, 0, TAU);
    ctx.fill();
  }

  _trace(poly) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(poly[0].x, poly[0].y);
    for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
    ctx.closePath();
  }
}
