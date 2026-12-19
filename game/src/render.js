import {
  AIRSTRIP,
  TAU,
  clamp,
  damp,
  distanceToRiver,
  lerp,
  riverCenterX,
  riverWidth,
  smoothstep,
  terrainHeight,
  worldToMinimap,
} from './world.js';

const FOV = (64 * Math.PI) / 180;
const FOCAL_LENGTH = 1 / Math.tan(FOV / 2);
const NEAR = 1.4;
const FAR = 5600;

const FONT_DISPLAY = '"Avenir Next", "Trebuchet MS", "Segoe UI", sans-serif';
const FONT_MONO = '"SFMono-Regular", Consolas, "Liberation Mono", monospace';

const SKY_STOPS = [
  [0.0, [23, 54, 90]],
  [0.2, [52, 91, 124]],
  [0.42, [154, 143, 133]],
  [0.6, [239, 174, 112]],
  [0.76, [255, 207, 139]],
  [0.9, [255, 230, 174]],
  [1.0, [255, 239, 198]],
];

function mixColor(a, b, t) {
  return [Math.round(lerp(a[0], b[0], t)), Math.round(lerp(a[1], b[1], t)), Math.round(lerp(a[2], b[2], t))];
}

function rgba(rgb, alpha = 1) {
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;
}

function scaleRgb(rgb, factor, lift = 0) {
  return [clamp(rgb[0] * factor + lift, 0, 255), clamp(rgb[1] * factor + lift, 0, 255), clamp(rgb[2] * factor + lift, 0, 255)];
}

export function createRenderer(canvas, world) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const view = {
    width: 1280,
    height: 720,
    dpr: 1,
    focal: 1000,
    cx: 640,
    cy: 360,
    pitchOffset: 160,
    cameraX: 0,
    cameraY: 45,
    cameraZ: -20,
    cameraHeading: 0,
    cameraRoll: 0,
    cameraBank: 0,
    cameraPitch: 0,
    worldPitch: 0,
    actualRoll: 0,
    time: 0,
    mode: 'title',
  };
  const smooth = { bank: 0, pitch: 0, cameraY: 48, cameraZ: -20 };
  let gradientCache = null;
  let gradientHeight = 0;
  const drawList = [];

  function resize(force = false) {
    const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { width: 0, height: 0 };
    const cssW = Math.max(320, Math.round(rect.width || canvas.clientWidth || window.innerWidth || 1280));
    const cssH = Math.max(240, Math.round(rect.height || canvas.clientHeight || window.innerHeight || 720));
    const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (!force && canvas.width === targetW && canvas.height === targetH) return false;
    canvas.width = targetW;
    canvas.height = targetH;
    view.width = cssW;
    view.height = cssH;
    view.dpr = dpr;
    view.focal = Math.min(cssH * 0.86, cssW * 0.78) * FOCAL_LENGTH;
    view.cx = cssW * 0.5;
    view.cy = cssH * 0.46;
    view.pitchOffset = cssH * 0.1;
    if (view.mode === 'title') view.pitchOffset = cssH * 0.02;
    gradientCache = null;
    buildSkyGradient();
    return true;
  }

  function buildSkyGradient() {
    if (!ctx) return;
    const h = view.height;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    for (const [stop, color] of SKY_STOPS) g.addColorStop(stop, `rgb(${color[0]},${color[1]},${color[2]})`);
    gradientCache = g;
    gradientHeight = h;
  }

  function configureCamera(plane, time, options = {}) {
    const mode = options.mode || 'flying';
    view.mode = mode;
    view.time = time;
    const targetBank = mode === 'title' ? 0.65 : clamp(plane.bank, -0.72, 0.72);
    const targetPitch = mode === 'title' ? 0.055 : clamp(plane.pitch, -0.42, 0.42);
    smooth.bank = mode === 'title' ? 9 : clamp(plane.bank, -0.72, 0.72);
    smooth.pitch = targetPitch;
    view.cameraBank = targetBank;
    view.cameraPitch = targetPitch;

    const heading = mode === 'title' ? 0.02 : plane.heading;
    const rollFactor = mode === 'title' ? 0.26 : 0.34;
    const roll = targetBank * rollFactor;
    view.actualRoll = roll;
    view.worldRoll = roll;
    view.worldPitch = targetPitch * (mode === 'title' ? 0.55 : 0.72);

    if (mode === 'title') {
      view.cameraX = 18;
      view.cameraY = 68;
      view.cameraZ = -32;
      view.cameraHeading = heading;
      view.pitchOffset = view.height * 0.015;
    } else {
      const distance = options.chaseDistance ?? 40;
      const height = options.chaseHeight ?? 16;
      const backX = Math.sin(heading);
      const backZ = Math.cos(heading);
      const chaseX = plane.x - backX * distance;
      const chaseZ = plane.z - backZ * distance;
      const groundAtCamera = terrainHeight(chaseX, chaseZ);
      const chaseY = Math.max(plane.y + height, groundAtCamera + 6.5);
      if (options.instant) {
        smooth.cameraY = chaseY;
        smooth.cameraZ = chaseZ;
      } else {
        smooth.cameraY = damp(smooth.cameraY, chaseY, 3.4, 0.016);
        smooth.cameraZ = damp(smooth.cameraZ, chaseZ, 5.5, 0.016);
      }
      view.cameraX = chaseX;
      view.cameraY = smooth.cameraY;
      view.cameraZ = chaseZ;
      view.cameraHeading = heading;
      view.pitchOffset = view.height * 0.115;
    }
  }

  function worldToCamera(x, y, z) {
    const dx = x - view.cameraX;
    const dy = y - view.cameraY;
    const dz = z - view.cameraZ;
    const sinH = Math.sin(view.cameraHeading);
    const cosH = Math.cos(view.cameraHeading);
    const rx = dx * cosH - dz * sinH;
    const rz = dx * sinH + dz * cosH;
    const pitch = view.worldPitch;
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);
    const py = dy * cosP + rz * sinP;
    const pz = -dy * sinP + rz * cosP;
    if (pz < NEAR) return null;
    const scale = view.focal / pz;
    const roll = view.worldRoll;
    const cosR = Math.cos(roll);
    const sinR = Math.sin(roll);
    const sx0 = rx * scale;
    const sy0 = -py * scale;
    const sx = sx0 * cosR - sy0 * sinR;
    const sy = sx0 * sinR + sy0 * cosR;
    return {
      x: view.cx + sx,
      y: view.cy - view.pitchOffset + sy,
      z: pz,
      scale,
    };
  }

  function projectPoint(x, y, z) {
    const raw = worldToCamera(x, y, z);
    if (!raw) return null;
    const threshold = view.mode === 'title' ? 420 : 340;
    if (raw.z <= threshold) return raw;
    if (Math.abs(view.worldRoll) < 0.004 && Math.abs(view.worldPitch) < 0.012) return raw;
    const dx = x - view.cameraX;
    const dz = z - view.cameraZ;
    const rx = dx * Math.cos(view.cameraHeading) - dz * Math.sin(view.cameraHeading);
    const rz = dx * Math.sin(view.cameraHeading) + dz * Math.cos(view.cameraHeading);
    const spread = (view.focal / raw.z) * 1.8;
    const perspectiveX = spread < 1 ? view.cx + rx * spread : raw.x;
    const horizon = view.cy - view.pitchOffset + (view.mode === 'title' ? view.height * 0.035 : view.height * 0.012);
    const groundDrop = rz * 0.056 + Math.min(rz, 3800) * Math.min(rz, 3800) * 0.000026;
    const blendedY = lerp(raw.y, horizon + groundDrop, clamp((raw.z - threshold) / 380, 0, 1));
    return {
      x: perspectiveX,
      y: blendedY,
      z: raw.z,
      scale: raw.scale,
    };
  }

  function fogAmount(z) {
    return clamp((z - 1500) / 3700, 0, 1);
  }

  function fogColor(z) {
    const t = fogAmount(z);
    const warm = mixColor([194, 183, 160], [239, 194, 143], 0.45);
    return mixColor([124, 147, 139], warm, t);
  }

  function drawSky(mode) {
    const w = view.width;
    const h = view.height;
    if (!gradientCache || gradientHeight !== h) buildSkyGradient();
    ctx.fillStyle = gradientCache || '#243a58';
    ctx.fillRect(0, 0, w, h);

    const horizon = view.cy - view.pitchOffset + view.height * 0.055;
    const sunX = w * (mode === 'title' ? 0.72 : 0.68);
    const sunY = lerp(h * 0.25, horizon, 0.58);

    const sunGlow = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, Math.max(w, h) * 0.48);
    sunGlow.addColorStop(0, 'rgba(255,238,181,0.95)');
    sunGlow.addColorStop(0.08, 'rgba(255,206,128,0.58)');
    sunGlow.addColorStop(0.3, 'rgba(247,164,94,0.18)');
    sunGlow.addColorStop(1, 'rgba(247,164,94,0)');
    ctx.fillStyle = sunGlow;
    ctx.fillRect(0, 0, w, h);

    const skyGlow = ctx.createLinearGradient(0, horizon - h * 0.32, 0, horizon + h * 0.08);
    skyGlow.addColorStop(0, 'rgba(255,194,126,0)');
    skyGlow.addColorStop(0.72, 'rgba(255,196,123,0.2)');
    skyGlow.addColorStop(1, 'rgba(255,225,170,0.42)');
    ctx.fillStyle = skyGlow;
    ctx.fillRect(0, horizon - h * 0.32, w, h * 0.4);

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const disc = ctx.createRadialGradient(sunX, sunY, 2, sunX, sunY, h * 0.085);
    disc.addColorStop(0, 'rgba(255,251,225,1)');
    disc.addColorStop(0.56, 'rgba(255,235,171,0.96)');
    disc.addColorStop(0.62, 'rgba(255,203,112,0.45)');
    disc.addColorStop(1, 'rgba(255,180,86,0)');
    ctx.fillStyle = disc;
    ctx.beginPath();
    ctx.arc(sunX, sunY, h * 0.09, 0, TAU);
    ctx.fill();
    ctx.restore();

    const bandCount = 5;
    for (let i = 0; i < bandCount; i++) {
      const t = i / (bandCount - 1);
      const y = horizon - h * (0.08 + t * 0.19);
      const alpha = 0.07 + (1 - t) * 0.045;
      const c = i % 2 ? '255,219,166' : '255,238,203';
      ctx.fillStyle = `rgba(${c},${alpha})`;
      ctx.fillRect(w * 0.08, y, w * (0.48 + i * 0.08), h * (0.012 + i * 0.004));
    }
  }

  function drawDistantMountains() {
    const w = view.width;
    const horizon = view.cy - view.pitchOffset + view.height * 0.06;
    const layers = 3;
    for (let layer = 0; layer < layers; layer++) {
      const amplitude = view.height * (0.15 - layer * 0.028);
      const baseY = horizon + 10 + layer * view.height * 0.02;
      const alpha = 0.3 + layer * 0.25;
      const color = layer === 0 ? `rgba(115,131,143,${alpha})` : layer === 1 ? `rgba(92,116,118,${alpha})` : `rgba(72,101,91,${alpha})`;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(-20, baseY + 30);
      const steps = 42;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const x = -20 + u * (w + 40);
        const phase = u * (8 + layer * 4) + layer * 2.3 + 0.45;
        const peak =
          Math.sin(phase * 1.3) * 0.46 +
          Math.sin(phase * 3.1 + 1.2) * 0.25 +
          Math.sin(phase * 7.7 + 0.3) * 0.11;
        const falloff = 0.6 + 0.4 * Math.sin(u * Math.PI);
        const y = baseY - amplitude * (0.48 + peak * 0.52) * falloff;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w + 20, baseY + 40);
      ctx.lineTo(w + 20, horizon + view.height * 0.2);
      ctx.lineTo(-20, horizon + view.height * 0.2);
      ctx.closePath();
      ctx.fill();
    }

    const haze = ctx.createLinearGradient(0, horizon - view.height * 0.08, 0, horizon + view.height * 0.12);
    haze.addColorStop(0, 'rgba(255,211,153,0)');
    haze.addColorStop(0.5, 'rgba(244,194,137,0.2)');
    haze.addColorStop(1, 'rgba(220,178,132,0)');
    ctx.fillStyle = haze;
    ctx.fillRect(0, horizon - view.height * 0.08, w, view.height * 0.22);
  }

  function pushPoly(points, fill, stroke, alpha = 1, strokeWidth = 1, depth = null) {
    drawList.push({ type: 'poly', points, fill, stroke, alpha, strokeWidth, depth });
  }

  function pushCircle(x, y, radius, fill, stroke, alpha = 1) {
    drawList.push({ type: 'circle', x, y, radius, fill, stroke, alpha });
  }

  function pushRect(x, y, w, h, fill, alpha = 1) {
    drawList.push({ type: 'rect', x, y, w, h, fill, alpha });
  }

  function buildTerrain() {
    drawList.length = 0;
    const horizon = view.cy - view.pitchOffset;
    const camZ = view.cameraZ;
    const maxDist = view.mode === 'title' ? 4200 : 4600;

    for (const cell of world.cells) {
      if (cell.cz < camZ - 260 || cell.cz > camZ + maxDist) continue;
      const corners = cell.corners;
      const proj = [];
      let ok = true;
      let nearest = Infinity;
      let maxZ = 0;
      for (const c of corners) {
        const y = terrainHeight(c.x, c.z);
        const p = projectPoint(c.x, y, c.z);
        if (!p) { ok = false; break; }
        proj.push(p);
        nearest = Math.min(nearest, p.z);
        maxZ = Math.max(maxZ, p.z);
      }
      if (!ok) continue;
      if (maxZ > FAR) continue;
      if (proj.every((p) => p.y < horizon - view.height * 0.04)) continue;
      if (proj.every((p) => p.x < -120 || p.x > view.width + 120)) continue;

      const centerY = terrainHeight(cell.cx, cell.cz);
      const distToRiverCenter = distanceToRiver(cell.cx, cell.cz);
      const water = cell.water || (centerY < 6 && distToRiverCenter < riverWidth(cell.cz) * 0.7);
      let fill;
      if (water) {
        const depth = clamp(1 - distToRiverCenter / Math.max(30, riverWidth(cell.cz)), 0, 1);
        fill = mixColor([79, 127, 135], [40, 92, 112], depth * 0.78);
        const sun = clamp((cell.cx - riverCenterX(cell.cz)) / 105, -1, 1);
        if (sun > 0.15 && Math.sin(cell.cz * 0.015) > 0.1) fill = mixColor(fill, [198, 169, 127], 0.28);
      } else if (cell.strip) {
        fill = mixColor([155, 147, 103], [126, 127, 90], clamp((centerY - 5) / 200, 0, 1));
      } else {
        const slope = clamp((centerY - 7) / 250, 0, 1);
        let green = mixColor([105, 151, 72], [143, 169, 94], clamp((Math.sin(cell.cx * 0.004 + cell.cz * 0.003) + 1) * 0.5, 0, 1));
        green = mixColor(green, [69, 112, 72], slope * 0.78);
        green = mixColor(green, [171, 169, 119], slope * 0.26);
        fill = green;
        const sunSide = clamp((cell.cx - riverCenterX(cell.cz)) / 780, -1, 1);
        if (sunSide > 0) fill = mixColor(fill, [210, 190, 122], 0.12 * sunSide);
        if (centerY > 145) fill = mixColor(fill, [122, 127, 113], clamp((centerY - 145) / 180, 0, 1) * 0.55);
      }
      fill = mixColor(fill, fogColor(nearest), fogAmount(nearest) * 0.8);
      const nearby = maxZ < 260 ? maxZ : null;
      pushPoly(proj, rgba(fill), null, 1, 1, nearby);
    }
  }

  function buildFields() {
    const camZ = view.cameraZ;
    const horizon = view.cy - view.pitchOffset;
    for (const field of world.fields) {
      if (field.corners[0].z < camZ - 200) continue;
      const proj = [];
      let ok = true;
      let nearest = Infinity;
      let maxZ = 0;
      for (const c of field.corners) {
        const p = projectPoint(c.x, terrainHeight(c.x, c.z) + 0.7, c.z);
        if (!p) { ok = false; break; }
        proj.push(p);
        nearest = Math.min(nearest, p.z);
        maxZ = Math.max(maxZ, p.z);
      }
      if (!ok || maxZ > FAR) continue;
      if (proj.every((p) => p.y < horizon - view.height * 0.03) && nearest > 700) continue;
      let color = scaleRgb(field.color, field.shade);
      const cx = (field.corners[0].x + field.corners[2].x) * 0.5;
      const sunSide = clamp((cx - riverCenterX(field.corners[0].z)) / 700, -1, 1);
      if (sunSide > 0) color = mixColor(color, [227, 193, 111], 0.15 * sunSide);
      color = mixColor(color, fogColor(nearest), fogAmount(nearest) * 0.7);
      pushPoly(proj, rgba(color, 0.96), `rgba(48,66,44,0.36)`, 1, 1.2, nearest < 380 ? maxZ : null);

      if (field.kind > 0 && nearest < 1500) {
        const c0 = field.corners[0];
        const c1 = field.corners[1];
        const c2 = field.corners[2];
        const c3 = field.corners[3];
        const stripeCount = field.kind === 1 ? 4 : field.kind === 2 ? 5 : 3;
        const fade = clamp(1 - nearest / 1500, 0.12, 0.72);
        for (let i = 1; i < stripeCount; i++) {
          const t = i / stripeCount + field.stripe * 0.12;
          const ax = lerp(c0.x, c1.x, t), az = lerp(c0.z, c1.z, t);
          const bx = lerp(c3.x, c2.x, t), bz = lerp(c3.z, c2.z, t);
          const pa = projectPoint(ax, terrainHeight(ax, az) + 0.9, az);
          const pb = projectPoint(bx, terrainHeight(bx, bz) + 0.9, bz);
          if (!pa || !pb) continue;
          pushPoly([pa, pb], null, `rgba(55,72,43,${field.kind === 3 ? 0.16 : 0.3 * fade})`, 1, field.kind === 2 ? 2.2 : 1.4, nearest);
        }
      }
    }
  }

  function buildAirstrip() {
    const ax = AIRSTRIP.x;
    const z0 = AIRSTRIP.z - AIRSTRIP.halfLength;
    const z1 = AIRSTRIP.z + AIRSTRIP.halfLength;
    const hw = AIRSTRIP.halfWidth;
    const y = AIRSTRIP.elevation + 0.5;
    const pts = [];
    const corners = [
      [ax - hw - 5, z0 - 8], [ax + hw + 5, z0 - 8],
      [ax + hw + 5, z1 + 8], [ax - hw - 5, z1 + 8],
    ];
    let ok = true;
    let nearest = Infinity;
    for (const [x, z] of corners) {
      const p = projectPoint(x, y, z);
      if (!p) { ok = false; break; }
      pts.push(p);
      nearest = Math.min(nearest, p.z);
    }
    if (!ok || nearest > 2600) return;
    pushPoly(pts, 'rgba(66,71,66,0.97)', 'rgba(235,220,177,0.5)', 1, 2, nearest - 1);

    const inner = [
      [ax - hw, z0], [ax + hw, z0], [ax + hw, z1], [ax - hw, z1],
    ].map(([x, z]) => projectPoint(x, y + 0.2, z));
    if (inner.every(Boolean)) pushPoly(inner, 'rgba(53,57,56,0.98)', null, 1, 1, nearest - 1.2);

    const stripes = 14;
    for (let i = 0; i < stripes; i++) {
      const z = lerp(z0 + 24, z1 - 24, i / (stripes - 1));
      const sz = 11;
      const a = projectPoint(ax, y + 0.5, z - sz);
      const b = projectPoint(ax, y + 0.5, z + sz);
      if (!a || !b) continue;
      const width = Math.max(1.3, 2.1 * a.scale * view.width / 900);
      pushPoly([a, b], null, 'rgba(245,226,170,0.9)', 1, width, nearest - 1.3);
    }

    for (const side of [-1, 1]) {
      for (let i = 0; i < 10; i++) {
        const za = lerp(z0 + 26, z1 - 26, i / 10);
        const zb = lerp(z0 + 26, z1 - 26, (i + 0.55) / 10);
        const pa = projectPoint(ax + side * (hw - 2.5), y + 0.8, za);
        const pb = projectPoint(ax + side * (hw - 2.5), y + 0.8, zb);
        if (!pa || !pb) continue;
        pushPoly([pa, pb], null, 'rgba(246,232,190,0.9)', 1, Math.max(1.2, 1.6 * pa.scale * view.width / 900), nearest - 1.3);
      }
    }

    const t0 = projectPoint(ax - hw, y + 0.8, z0 + 8);
    const t1 = projectPoint(ax + hw, y + 0.8, z0 + 8);
    const t2 = projectPoint(ax + hw, y + 0.8, z0 + 22);
    const t3 = projectPoint(ax - hw, y + 0.8, z0 + 22);
    if (t0 && t1 && t2 && t3) pushPoly([t0, t1, t2, t3], 'rgba(240,224,174,0.86)', null, 1, 1, nearest - 1.4);
  }

  function buildRoads() {
    const camZ = view.cameraZ;
    const roadPoints = [];
    for (let z = Math.floor((camZ - 120) / 90) * 90; z < camZ + 1900; z += 90) {
      const cx = riverCenterX(z);
      const x = cx + 112 + 26 * Math.sin(z * 0.0035 + 0.8);
      const p = projectPoint(x, terrainHeight(x, z) + 1.2, z);
      if (p) roadPoints.push(p);
      else if (roadPoints.length > 1) {
        drawList.push({ type: 'line', points: roadPoints.slice(), stroke: 'rgba(213,190,139,0.42)', width: 2.4, depth: roadPoints[roadPoints.length - 1].z });
        roadPoints.length = 0;
      }
    }
    if (roadPoints.length > 1) drawList.push({ type: 'line', points: roadPoints.slice(), stroke: 'rgba(213,190,139,0.42)', width: 2.4, depth: roadPoints[roadPoints.length - 1].z });
  }

  function buildTrees() {
    const camX = view.cameraX;
    const camY = view.cameraY;
    const camZ = view.cameraZ;
    const limit = view.mode === 'title' ? 1000 : 1350;
    for (const tree of world.trees) {
      const dz = tree.z - camZ;
      if (dz < -55 || dz > limit) continue;
      const dx = tree.x - camX;
      if (Math.abs(dx) > limit * 0.85) continue;
      const base = projectPoint(tree.x, tree.y + tree.size * 0.25, tree.z);
      if (!base || base.x < -90 || base.x > view.width + 90 || base.y < view.cy - view.pitchOffset - view.height * 0.28 || base.y > view.height + 140) continue;
      const height = tree.size * 1.55 * base.scale;
      const width = tree.size * (tree.shape === 0 ? 0.92 : 1.05) * base.scale;
      if (height < 0.8 || width < 0.6) continue;
      const fog = fogAmount(base.z);
      const shade = clamp(0.7 + tree.size / 48, 0.64, 1.04);
      const trunkH = height * 0.38;
      const crownY = base.y - trunkH - height * 0.3;
      drawList.push({ type: 'tree', x: base.x, y: base.y, height, width, color: tree.tone, fog, shade, depth: base.z, shape: tree.shape, trunkH });
    }
  }

  const SPRITE_BUCKETS = 12;
  function buildBuildings() {
    const camZ = view.cameraZ;
    for (const b of world.buildings) {
      const dz = b.z - camZ;
      if (dz < -30 || dz > 1700) continue;
      const p = projectPoint(b.x, b.y, b.z);
      if (!p || p.x < -120 || p.x > view.width + 120) continue;
      const h = b.h * p.scale;
      const w = b.w * p.scale;
      if (h < 0.9) continue;
      drawList.push({
        type: 'building', x: p.x, y: p.y, w, h,
        roof: b.roof, wall: b.wall, kind: b.kind, depth: p.z,
        fog: fogAmount(p.z), chimney: b.chimney, d: b.d * p.scale,
      });
    }
  }

  function buildBoats() {
    for (const boat of world.boats) {
      const dz = boat.z - view.cameraZ;
      if (dz < -20 || dz > 1200) continue;
      const p = projectPoint(boat.x, 6.2, boat.z);
      if (!p || p.x < -40 || p.x > view.width + 40) continue;
      const size = Math.max(2, 7 * p.scale);
      const wakeA = projectPoint(boat.x - 5, 6, boat.z - 16);
      const wakeB = projectPoint(boat.x - 5, 6, boat.z - 34);
      if (wakeA && wakeB) drawList.push({ type: 'line', points: [wakeA, wakeB], stroke: 'rgba(238,222,184,0.28)', width: Math.max(1, p.scale * 1.5) });
      drawList.push({ type: 'boat', x: p.x, y: p.y, size, sail: boat.sail, depth: p.z, yaw: boat.yaw });
    }
  }

  function buildPoles() {
    const camZ = view.cameraZ;
    for (const pole of world.poles) {
      if (pole.z < camZ + 10 || pole.z > camZ + 700) continue;
      const base = projectPoint(pole.x, pole.y, pole.z);
      if (!base || base.x < 0 || base.x > view.width) continue;
      const top = projectPoint(pole.x, pole.y + 9, pole.z);
      if (!top) continue;
      drawList.push({ type: 'pole', base, top, depth: base.z });
    }
  }

  function buildClouds(time) {
    const camZ = view.cameraZ;
    for (const cloud of world.clouds) {
      const z = cloud.z + Math.sin(time * 0.08 + cloud.seed) * 8;
      const dz = z - camZ;
      if (dz < 80 || dz > 4200) continue;
      const p = projectPoint(cloud.x + time * cloud.drift, cloud.y, z);
      if (!p || p.x < -view.width * 0.25 || p.x > view.width * 1.25) continue;
      const size = cloud.size * p.scale;
      if (size < 4) continue;
      drawList.push({ type: 'cloud', x: p.x, y: p.y, size, depth: p.z, tone: cloud.tone, puffs: cloud.puffs });
    }
  }

  function buildRings(mission, plane, time) {
    if (!mission) return;
    for (const ring of mission.rings) {
      const dz = ring.z - view.cameraZ;
      if (dz < 2 || dz > 2300) continue;
      const center = projectPoint(ring.x, ring.y, ring.z);
      if (!center) continue;
      const scale = center.scale;
      const radiusPx = ring.radius * scale;
      if (radiusPx < 2) continue;
      if (center.x < -radiusPx * 1.5 - 60 || center.x > view.width + radiusPx * 1.5 + 60) continue;
      if (center.y < -radiusPx * 1.5 || center.y > view.height + radiusPx * 1.5) continue;
      const state = ring.index === mission.activeIndex && mission.phase === 'rings'
        ? 'active'
        : ring.completed ? 'done' : 'upcoming';
      drawList.push({
        type: 'ring', x: center.x, y: center.y, radius: radiusPx, state,
        id: ring.id, depth: center.z, time, finished: ring.completed,
      });
    }
  }

  function buildAirstripGuide(mission, time) {
    if (!mission || mission.phase !== 'landing') return;
    const dz = AIRSTRIP.z - view.cameraZ;
    if (dz < 20 || dz > 2200) return;
    const hw = AIRSTRIP.halfWidth;
    const zNear = AIRSTRIP.z - AIRSTRIP.halfLength;
    const zFar = AIRSTRIP.z + AIRSTRIP.halfLength;
    const y = AIRSTRIP.elevation + 42;
    const gate = [
      projectPoint(AIRSTRIP.x - hw, y, zNear),
      projectPoint(AIRSTRIP.x + hw, y, zNear),
      projectPoint(AIRSTRIP.x + hw, y, zFar),
      projectPoint(AIRSTRIP.x - hw, y, zFar),
    ];
    if (!gate.every(Boolean)) return;
    const pulse = 0.62 + 0.28 * Math.sin(time * 4);
    for (let i = 0; i < 4; i++) {
      drawList.push({ type: 'line', points: [gate[i], gate[(i + 1) % 4]], stroke: `rgba(128,245,196,${pulse})`, width: 2.2, depth: gate[i].z });
    }
    const beaconA = projectPoint(AIRSTRIP.x, AIRSTRIP.elevation + 2, AIRSTRIP.thresholdZ);
    const beaconB = projectPoint(AIRSTRIP.x, AIRSTRIP.elevation + 68, AIRSTRIP.thresholdZ);
    if (beaconA && beaconB) {
      drawList.push({ type: 'line', points: [beaconA, beaconB], stroke: `rgba(128,245,196,${pulse * 0.75})`, width: 2, depth: beaconA.z });
      drawList.push({ type: 'glow', x: beaconB.x, y: beaconB.y, radius: Math.max(5, 13 * beaconB.scale), color: 'rgba(128,245,196,0.9)', depth: beaconB.z });
    }
  }

  function flushDrawList() {
    drawList.sort((a, b) => (b.depth ?? 1e9) - (a.depth ?? 1e9));
    const horizon = view.cy - view.pitchOffset;
    for (const item of drawList) {
      if (item.type === 'poly') {
        if (!item.points || item.points.length < 2) continue;
        ctx.save();
        ctx.globalAlpha = item.alpha ?? 1;
        ctx.beginPath();
        ctx.moveTo(item.points[0].x, item.points[0].y);
        for (let i = 1; i < item.points.length; i++) ctx.lineTo(item.points[i].x, item.points[i].y);
        ctx.closePath();
        if (item.fill) { ctx.fillStyle = item.fill; ctx.fill(); }
        if (item.stroke) { ctx.strokeStyle = item.stroke; ctx.lineWidth = item.strokeWidth || 1; ctx.stroke(); }
        ctx.restore();
      } else if (item.type === 'line') {
        if (!item.points || item.points.length < 2) continue;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(item.points[0].x, item.points[0].y);
        for (let i = 1; i < item.points.length; i++) ctx.lineTo(item.points[i].x, item.points[i].y);
        ctx.strokeStyle = item.stroke;
        ctx.lineWidth = item.width || 1.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
        ctx.restore();
      } else if (item.type === 'tree') {
        const { x, y, height, width, color, fog, shade, trunkH } = item;
        ctx.save();
        ctx.globalAlpha = clamp(1 - fog * 0.58, 0.35, 1);
        ctx.fillStyle = 'rgba(45,54,37,0.86)';
        ctx.fillRect(x - Math.max(0.7, width * 0.08), y - trunkH, Math.max(1.2, width * 0.16), trunkH + 1);
        const crownBase = y - trunkH;
        const crownTop = crownBase - height * 0.62;
        if (item.shape === 1) {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.ellipse(x, (crownTop + crownBase) * 0.5, width * 0.44, height * 0.42, 0, 0, TAU);
          ctx.fill();
          ctx.fillStyle = 'rgba(244,197,113,0.28)';
          ctx.beginPath();
          ctx.ellipse(x + width * 0.15, crownTop + height * 0.15, width * 0.26, height * 0.23, 0, 0, TAU);
          ctx.fill();
        } else {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.moveTo(x, crownTop);
          ctx.lineTo(x + width * 0.54, crownBase);
          ctx.lineTo(x - width * 0.54, crownBase);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = 'rgba(255,205,123,0.22)';
          ctx.beginPath();
          ctx.moveTo(x, crownTop);
          ctx.lineTo(x + width * 0.4, crownBase - height * 0.05);
          ctx.lineTo(x + width * 0.12, crownBase - height * 0.14);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      } else if (item.type === 'building') {
        drawBuilding(item);
      } else if (item.type === 'boat') {
        ctx.save();
        ctx.globalAlpha = clamp(1 - item.depth / 1400, 0.3, 1);
        ctx.fillStyle = 'rgba(53,48,41,0.95)';
        ctx.beginPath();
        ctx.ellipse(item.x, item.y, item.size, item.size * 0.27, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = item.sail;
        ctx.beginPath();
        ctx.moveTo(item.x, item.y - item.size * 0.16);
        ctx.lineTo(item.x + item.size * 0.6, item.y - item.size * 1.12);
        ctx.lineTo(item.x + item.size * 0.12, item.y - item.size * 0.16);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else if (item.type === 'pole') {
        ctx.save();
        ctx.strokeStyle = 'rgba(68,57,42,0.72)';
        ctx.lineWidth = Math.max(1, item.base.scale * 0.7);
        ctx.beginPath();
        ctx.moveTo(item.base.x, item.base.y);
        ctx.lineTo(item.top.x, item.top.y);
        ctx.moveTo(item.top.x - 4, item.top.y + 2);
        ctx.lineTo(item.top.x + 4, item.top.y + 2);
        ctx.stroke();
        ctx.restore();
      } else if (item.type === 'cloud') {
        drawCloud(item);
      } else if (item.type === 'ring') {
        drawRing(item);
      } else if (item.type === 'glow') {
        const g = ctx.createRadialGradient(item.x, item.y, 0, item.x, item.y, item.radius * 4);
        g.addColorStop(0, item.color);
        g.addColorStop(1, 'rgba(128,245,196,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(item.x, item.y, item.radius * 4, 0, TAU);
        ctx.fill();
      }
    }
  }

  function drawBuilding(b) {
    ctx.save();
    ctx.globalAlpha = clamp(1 - b.fog * 0.62, 0.35, 1);
    ctx.fillStyle = b.wall;
    ctx.fillRect(b.x - b.w * 0.5, b.y - b.h, b.w, b.h);
    ctx.fillStyle = 'rgba(68,49,37,0.28)';
    ctx.fillRect(b.x - b.w * 0.5, b.y - b.h, b.w * 0.26, b.h);
    ctx.fillStyle = b.roof;
    ctx.beginPath();
    if (b.kind === 'tower' || b.kind === 'silo') {
      ctx.moveTo(b.x - b.w * 0.56, b.y - b.h);
      ctx.lineTo(b.x, b.y - b.h - b.w * 0.95);
      ctx.lineTo(b.x + b.w * 0.56, b.y - b.h);
      ctx.closePath();
      if (b.kind === 'tower') {
        ctx.fill();
        ctx.fillStyle = 'rgba(255,220,152,0.85)';
        ctx.beginPath();
        ctx.arc(b.x, b.y - b.h + b.h * 0.38, Math.max(1.2, b.w * 0.16), 0, TAU);
        ctx.fill();
      } else {
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(b.x, b.y - b.h - b.w * 0.45, b.w * 0.55, b.w * 0.22, 0, 0, TAU);
        ctx.fill();
      }
    } else {
      ctx.moveTo(b.x - b.w * 0.58, b.y - b.h);
      ctx.lineTo(b.x - b.w * 0.46, b.y - b.h - Math.max(2, b.h * 0.38));
      ctx.lineTo(b.x + b.w * 0.46, b.y - b.h - Math.max(2, b.h * 0.38));
      ctx.lineTo(b.x + b.w * 0.58, b.y - b.h);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(57,45,37,0.82)';
      for (let i = -1; i <= 1; i += 2) {
        ctx.fillRect(b.x + i * b.w * 0.23 - b.w * 0.07, b.y - b.h * 0.72, b.w * 0.14, b.h * 0.22);
      }
      ctx.fillStyle = 'rgba(58,44,36,0.9)';
      ctx.fillRect(b.x - b.w * 0.085, b.y - b.h * 0.43, b.w * 0.17, b.h * 0.43);
      if (b.chimney) {
        ctx.fillStyle = 'rgba(97,67,53,0.92)';
        ctx.fillRect(b.x + b.w * 0.25, b.y - b.h - b.h * 0.48, Math.max(1.4, b.w * 0.1), b.h * 0.3);
      }
    }
    ctx.strokeStyle = 'rgba(59,43,35,0.36)';
    ctx.lineWidth = 1;
    ctx.strokeRect(b.x - b.w * 0.5, b.y - b.h, b.w, b.h);
    ctx.restore();
  }

  function drawCloud(cloud) {
    const { x, y, size, tone } = cloud;
    ctx.save();
    const warm = tone > 0.46;
    const body = warm ? 'rgba(255,226,184,0.72)' : 'rgba(232,224,207,0.68)';
    const shade = warm ? 'rgba(157,128,119,0.28)' : 'rgba(112,125,139,0.27)';
    ctx.fillStyle = shade;
    for (let i = 0; i < cloud.puffs; i++) {
      const u = (i / (cloud.puffs - 1 || 1)) * 2 - 1;
      const px = x + u * size * 0.8;
      const py = y + Math.abs(u) * size * 0.12 + size * 0.08;
      const r = size * (0.34 + (1 - Math.abs(u)) * 0.26);
      ctx.beginPath();
      ctx.ellipse(px, py, r * 1.24, r * 0.62, 0, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = body;
    for (let i = 0; i < cloud.puffs; i++) {
      const u = (i / (cloud.puffs - 1 || 1)) * 2 - 1;
      const px = x + u * size * 0.72;
      const py = y - size * 0.05 - (1 - Math.abs(u)) * size * 0.14;
      const r = size * (0.34 + (1 - Math.abs(u)) * 0.25);
      ctx.beginPath();
      ctx.ellipse(px, py, r * 1.15, r * 0.59, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawRing(item) {
    const { x, y, radius, state, time, id } = item;
    const isActive = state === 'active';
    const isDone = state === 'done';
    const pulse = 0.5 + 0.5 * Math.sin(time * 4.2 + id);
    const baseColor = isActive ? [255, 196, 72] : isDone ? [105, 178, 135] : [124, 217, 228];
    const alpha = isActive ? 0.95 : isDone ? 0.42 : 0.56;
    ctx.save();

    if (isActive) {
      const halo = ctx.createRadialGradient(x, y, radius * 0.28, x, y, radius * 1.9);
      halo.addColorStop(0, `rgba(255,194,71,${0.12 + pulse * 0.08})`);
      halo.addColorStop(0.56, `rgba(255,177,55,${0.18 + pulse * 0.12})`);
      halo.addColorStop(1, 'rgba(255,170,50,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(x, y, radius * 1.95, 0, TAU);
      ctx.fill();
    }

    ctx.lineCap = 'round';
    if (isDone) ctx.setLineDash([radius * 0.16, radius * 0.22]);
    ctx.strokeStyle = `rgba(${baseColor[0]},${baseColor[1]},${baseColor[2]},${alpha * 0.32})`;
    ctx.lineWidth = Math.max(2, radius * 0.24);
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = `rgba(${baseColor[0]},${baseColor[1]},${baseColor[2]},${alpha})`;
    ctx.lineWidth = Math.max(1.2, radius * (isActive ? 0.085 : 0.06));
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = isActive ? `rgba(255,246,199,${0.4 + pulse * 0.45})` : `rgba(236,246,229,${isDone ? 0.22 : 0.32})`;
    ctx.lineWidth = Math.max(1, radius * 0.028);
    ctx.beginPath();
    ctx.arc(x, y, radius * 0.77, 0, TAU);
    ctx.stroke();

    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      const r0 = radius * (i % 3 === 0 ? 0.88 : 0.93);
      const r1 = radius * 1.04;
      ctx.strokeStyle = `rgba(${baseColor[0]},${baseColor[1]},${baseColor[2]},${alpha * (i % 3 === 0 ? 0.82 : 0.42)})`;
      ctx.lineWidth = Math.max(1, radius * (i % 3 === 0 ? 0.036 : 0.022));
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
      ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
      ctx.stroke();
    }

    ctx.translate(x, y);
    ctx.rotate(-view.cameraRoll * 0.5);
    const labelSize = clamp(radius * 0.34, 8, 26);
    ctx.font = `800 ${labelSize}px ${FONT_DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let badgeH = 0;
    if (isActive) {
      const badgeW = Math.max(34, labelSize * 2.4);
      badgeH = Math.max(22, labelSize * 1.55);
      ctx.fillStyle = 'rgba(21,41,39,0.82)';
      ctx.strokeStyle = `rgba(255,217,129,${0.65 + pulse * 0.3})`;
      ctx.lineWidth = 1.5;
      roundRect(ctx, -badgeW * 0.5, -badgeH * 0.5, badgeW, badgeH, badgeH * 0.5);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = isActive ? '#fff3cb' : isDone ? 'rgba(184,229,192,0.8)' : 'rgba(225,248,238,0.94)';
    ctx.fillText(String(id).padStart(2, '0'), 0, labelSize * 0.05);
    if (isActive) {
      ctx.fillStyle = `rgba(255,212,120,${0.75 + pulse * 0.25})`;
      ctx.font = `700 ${Math.max(9, labelSize * 0.48)}px ${FONT_DISPLAY}`;
      ctx.fillText('NEXT', 0, badgeH * 0.5 + Math.max(9, labelSize * 0.7));
    }
    ctx.restore();
  }

  function roundRect(c, x, y, w, h, r) {
    const radius = Math.min(r, w * 0.5, h * 0.5);
    c.beginPath();
    c.moveTo(x + radius, y);
    c.arcTo(x + w, y, x + w, y + h, radius);
    c.arcTo(x + w, y + h, x, y + h, radius);
    c.arcTo(x, y + h, x, y, radius);
    c.arcTo(x, y, x + w, y, radius);
    c.closePath();
  }

  function drawWing(ctx, side, plane, time) {
    const dihedral = side * 6;
    const tipY = -16 - dihedral - plane.bank * 4 * side;
    ctx.fillStyle = side < 0 ? '#be3827' : '#d5442e';
    ctx.beginPath();
    ctx.moveTo(side * 24, -10);
    ctx.quadraticCurveTo(side * 92, -17 - dihedral * 0.5, side * 158, tipY + 2);
    ctx.quadraticCurveTo(side * 164, tipY - 3, side * 156, tipY - 6);
    ctx.quadraticCurveTo(side * 88, -27 - dihedral * 0.5, side * 22, -19);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f2d8a5';
    ctx.beginPath();
    ctx.moveTo(side * 56, -17 - dihedral * 0.2);
    ctx.lineTo(side * 126, -21 - dihedral * 0.75);
    ctx.lineTo(side * 126, -26 - dihedral * 0.75);
    ctx.lineTo(side * 56, -22 - dihedral * 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#8c2e22';
    ctx.beginPath();
    ctx.moveTo(side * 146, tipY - 9);
    ctx.lineTo(side * 158, tipY - 7);
    ctx.lineTo(side * 158, tipY + 2);
    ctx.lineTo(side * 144, tipY + 1);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(64,29,22,0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(side * 24, -9);
    ctx.quadraticCurveTo(side * 92, -16 - dihedral * 0.5, side * 158, tipY + 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,226,164,0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(side * 74, -21 - dihedral * 0.35);
    ctx.lineTo(side * 74, -8);
    ctx.stroke();
  }

  function drawPlane(plane, time, options = {}) {
    const title = options.title === true;
    const scale = (view.height / 720) * (title ? 0.98 : 1.34);
    const cx = title ? view.width * 0.5 : view.width * 0.5;
    const cy = title ? view.height * 0.63 : view.height * 0.655;
    const bank = title ? -0.11 + Math.sin(time * 0.55) * 0.025 : plane.bank;
    const pitch = title ? 0.04 + Math.sin(time * 0.7) * 0.018 : plane.pitch;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.rotate(-bank * 0.48);
    ctx.translate(0, -pitch * 34);

    const swayX = Math.sin(time * 0.9) * 2.5;
    const bobY = Math.sin(time * 1.8) * 2.2;
    ctx.translate(swayX, bobY);

    const propRpm = title ? 1400 : plane.propRpm;
    const blurAngle = title ? 0.6 + Math.sin(time * 2.5) * 0.16 : (plane.propAngle % 0.65) - 0.3;

    drawWing(ctx, -1, { bank: 0 }, time);
    drawWing(ctx, 1, { bank: 0 }, time);

    ctx.fillStyle = 'rgba(22,32,35,0.22)';
    ctx.beginPath();
    ctx.ellipse(0, 54, 56, 11, 0, 0, TAU);
    ctx.fill();

    const gear = title ? 0.82 : plane.gear;
    if (gear > 0.04) {
      const gY = lerp(44, 72, gear);
      const wheelR = lerp(4.2, 9.2, gear);
      ctx.strokeStyle = '#4b4540';
      ctx.lineWidth = 3.2;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * 22, 22);
        ctx.lineTo(side * 42, gY - wheelR * 0.55);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(-7, 24);
      ctx.lineTo(-7, gY);
      ctx.moveTo(7, 24);
      ctx.lineTo(7, gY);
      ctx.stroke();
      for (const side of [-1, 1]) {
        ctx.fillStyle = '#262a2a';
        ctx.beginPath();
        ctx.arc(side * 42, gY, wheelR, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(228,208,162,0.8)';
        ctx.beginPath();
        ctx.arc(side * 42, gY, wheelR * 0.36, 0, TAU);
        ctx.fill();
      }
      ctx.fillStyle = '#262a2a';
      ctx.beginPath();
      ctx.arc(0, gY + 2, wheelR * 0.78, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(233,214,170,0.55)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, gY + 2, wheelR * 0.86, 0, TAU);
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(66,65,61,0.88)';
      ctx.lineWidth = 2.8;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * 22, 23);
        ctx.lineTo(side * 34, 48);
        ctx.stroke();
        ctx.fillStyle = '#2a2d2c';
        ctx.beginPath();
        ctx.arc(side * 34, 48, 4.2, 0, TAU);
        ctx.fill();
      }
    }

    const fuselage = ctx.createLinearGradient(0, -30, 0, 36);
    fuselage.addColorStop(0, '#ffd596');
    fuselage.addColorStop(0.24, '#e8a94e');
    fuselage.addColorStop(0.72, '#cb6e2e');
    fuselage.addColorStop(1, '#9e4327');
    ctx.fillStyle = fuselage;
    ctx.beginPath();
    ctx.moveTo(0, -38);
    ctx.bezierCurveTo(21, -35, 32, -17, 31, 4);
    ctx.bezierCurveTo(30, 28, 15, 42, 0, 49);
    ctx.bezierCurveTo(-15, 42, -30, 28, -31, 4);
    ctx.bezierCurveTo(-32, -17, -21, -35, 0, -38);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(78,44,27,0.52)';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,239,196,0.46)';
    ctx.beginPath();
    ctx.ellipse(-10, -12, 9, 24, -0.16, 0, TAU);
    ctx.fill();

    const tailX = lerp(93, 116, clamp(-pitch * 1.8, -1, 1));
    const tailY = 27;
    ctx.fillStyle = '#be3d2b';
    ctx.beginPath();
    ctx.moveTo(-8, 13);
    ctx.lineTo(0, 20);
    ctx.lineTo(8, 13);
    ctx.lineTo(tailX - 29, tailY - 11);
    ctx.lineTo(tailX - 24, tailY + 11);
    ctx.lineTo(-4, 34);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(78,36,24,0.42)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#d74930';
    ctx.beginPath();
    ctx.moveTo(tailX - 26, tailY - 4);
    ctx.lineTo(tailX + 8, tailY - 19);
    ctx.lineTo(tailX + 16, tailY - 7);
    ctx.lineTo(tailX - 22, tailY + 11);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f6dfae';
    ctx.beginPath();
    ctx.moveTo(tailX - 11, tailY - 7);
    ctx.lineTo(tailX + 4, tailY - 13);
    ctx.lineTo(tailX + 7, tailY - 8);
    ctx.lineTo(tailX - 8, tailY - 2);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(46,53,52,0.96)';
    ctx.beginPath();
    ctx.ellipse(0, -15, 12.5, 17.5, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,211,135,0.68)';
    ctx.beginPath();
    ctx.ellipse(-4, -18, 5.5, 12.5, -0.15, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,247,221,0.52)';
    ctx.beginPath();
    ctx.ellipse(5, -11, 2.2, 8, 0.1, 0, TAU);
    ctx.fill();

    ctx.fillStyle = '#c73f2d';
    ctx.beginPath();
    ctx.ellipse(0, -34, 19, 11, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#f6dcab';
    ctx.beginPath();
    ctx.ellipse(0, -34, 12, 4.5, 0, 0, TAU);
    ctx.fill();

    ctx.save();
    ctx.translate(0, -35);
    ctx.rotate(blurAngle);
    ctx.fillStyle = 'rgba(48,39,32,0.35)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 34, 7.5, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,235,190,0.2)';
    ctx.beginPath();
    ctx.ellipse(0, -1.5, 31, 3.2, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#41342b';
    ctx.beginPath();
    ctx.ellipse(0, 0, 8.5, 3.1, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(56,42,34,0.46)';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 3; i++) {
      ctx.rotate((TAU / 3));
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -32);
      ctx.stroke();
    }
    ctx.restore();

    if (propRpm < 1200 && !title) {
      ctx.strokeStyle = 'rgba(255,233,187,0.16)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const a = (time * 13 + i * TAU / 3) % TAU;
        ctx.beginPath();
        ctx.arc(0, -35, 31, a, a + 0.35);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  function drawSpeedLines(plane, time, mode) {
    if (mode === 'title' || plane.airspeed < 96) return;
    const amount = clamp((plane.airspeed - 96) / 48, 0, 1);
    ctx.save();
    ctx.globalAlpha = 0.08 + amount * 0.1;
    ctx.strokeStyle = '#ffe5b2';
    ctx.lineWidth = 1.1;
    for (let i = 0; i < 9; i++) {
      const x = ((i * 197 + time * 80 * (i % 3 + 1)) % (view.width + 200)) - 100;
      const y = view.height * (0.42 + ((i * 37) % 42) / 100);
      const len = 22 + (i % 4) * 13;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len, y + len * 0.16);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawForegroundTexture(plane, time, mode) {
    const camX = view.cameraX;
    const camZ = view.cameraZ;
    const fwdX = Math.sin(view.cameraHeading);
    const fwdZ = Math.cos(view.cameraHeading);
    const rightX = Math.cos(view.cameraHeading);
    const rightZ = -Math.sin(view.cameraHeading);
    const horizon = view.cy - view.pitchOffset;
    const maxDist = mode === 'title' ? 290 : 245;
    const hash = (a, b) => {
      const n = Math.sin(a * 127.1 + b * 311.7 + world.seed * 0.013) * 43758.5453;
      return n - Math.floor(n);
    };
    const blocked = (wx, wz) => {
      if (distanceToRiver(wx, wz) < riverWidth(wz) * 0.58) return true;
      if (Math.abs(wx - AIRSTRIP.x) < AIRSTRIP.halfWidth + 4 && Math.abs(wz - AIRSTRIP.z) < AIRSTRIP.halfLength + 8) return true;
      return false;
    };

    ctx.save();
    ctx.lineCap = 'round';

    for (let lane = -8; lane <= 8; lane++) {
      const band = hash(lane * 1.7, 19);
      const lateral = lane * 24 + 6 * Math.sin(lane * 1.63);
      let prev = null;
      for (let d = 18; d <= maxDist; d += 14) {
        const wx = camX + fwdX * d + rightX * lateral + 3.5 * Math.sin(d * 0.052 + lane);
        const wz = camZ + fwdZ * d + rightZ * lateral + 3.5 * Math.cos(d * 0.047 + lane * 1.3);
        if (blocked(wx, wz)) { prev = null; continue; }
        const p = projectPoint(wx, terrainHeight(wx, wz) + 0.75, wz);
        if (!p || p.y < horizon + view.height * 0.025 || p.y > view.height + 90 || p.x < -70 || p.x > view.width + 70) {
          prev = null;
          continue;
        }
        if (prev) {
          const fade = clamp(1 - d / maxDist, 0.08, 1);
          const darkField = band > 0.38;
          const alpha = (darkField ? 0.25 : 0.18) * fade;
          ctx.strokeStyle = darkField ? `rgba(51,80,45,${alpha})` : `rgba(210,177,104,${alpha})`;
          ctx.lineWidth = clamp(p.scale * 0.045, 0.75, 2.3);
          ctx.beginPath();
          ctx.moveTo(prev.x, prev.y);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
        }
        prev = p;
      }
    }

    const grassTones = ['47,82,48', '63,99,51', '86,117,57', '124,135,65', '165,151,82', '193,166,98'];
    for (let row = 0; row < 21; row++) {
      const dBase = 15 + row * 11.5;
      if (dBase > maxDist) break;
      for (let col = -10; col <= 10; col++) {
        const r1 = hash(row * 3.1, col * 5.7);
        const r2 = hash(col * 4.3 + 8, row * 2.9 + 3);
        const r3 = hash(row * 9.2 + col, 42.4);
        const d = dBase + (r1 - 0.5) * 9;
        const lateral = col * 23 + (r2 - 0.5) * 18;
        const wx = camX + fwdX * d + rightX * lateral;
        const wz = camZ + fwdZ * d + rightZ * lateral;
        if (blocked(wx, wz)) continue;
        const p = projectPoint(wx, terrainHeight(wx, wz) + 0.5, wz);
        if (!p || p.y < horizon + view.height * 0.025 || p.y > view.height + 55 || p.x < -35 || p.x > view.width + 35) continue;
        const fade = clamp(1 - d / maxDist, 0.12, 1);
        const tone = grassTones[Math.floor(r3 * grassTones.length)];

        if (r3 > 0.9) {
          const bushW = clamp(p.scale * (2.1 + r1 * 1.8), 2.2, 22);
          const bushH = bushW * (0.42 + r2 * 0.16);
          ctx.fillStyle = `rgba(41,74,45,${0.34 * fade})`;
          ctx.beginPath();
          ctx.ellipse(p.x, p.y - bushH * 0.35, bushW, bushH, 0, 0, TAU);
          ctx.fill();
          ctx.fillStyle = `rgba(194,176,105,${0.18 * fade})`;
          ctx.beginPath();
          ctx.ellipse(p.x + bushW * 0.22, p.y - bushH * 0.62, bushW * 0.52, bushH * 0.5, 0, 0, TAU);
          ctx.fill();
          continue;
        }

        const bladeH = clamp(p.scale * (1.15 + r1 * 1.25), 1.4, 13);
        const bladeW = clamp(p.scale * 0.32, 0.7, 3.4);
        ctx.strokeStyle = `rgba(${tone},${(0.46 + r2 * 0.22) * fade})`;
        ctx.lineWidth = clamp(p.scale * 0.075, 0.7, 2.2);
        ctx.beginPath();
        for (let b = -1; b <= 1; b++) {
          const bx = p.x + b * bladeW;
          const lean = b * bladeW * (1.7 + r2 * 1.4);
          ctx.moveTo(bx, p.y);
          ctx.quadraticCurveTo(bx + lean * 0.35, p.y - bladeH * 0.62, bx + lean, p.y - bladeH * (0.86 + r1 * 0.3));
        }
        ctx.stroke();

        if (r1 > 0.82) {
          ctx.fillStyle = r3 > 0.55 ? `rgba(247,220,153,${0.7 * fade})` : `rgba(239,182,104,${0.68 * fade})`;
          ctx.beginPath();
          ctx.arc(p.x + bladeW * 0.8, p.y - bladeH * 0.92, clamp(p.scale * 0.11, 0.7, 2.1), 0, TAU);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  function drawMinimap(plane, mission, time) {
    const compact = view.width < 900 || view.height < 620;
    const mapW = compact ? 144 : 184;
    const mapH = compact ? 178 : 224;
    const x = view.width - mapW - (compact ? 14 : 22);
    const y = compact ? 92 : 112;
    ctx.save();
    ctx.fillStyle = 'rgba(14,36,39,0.78)';
    ctx.strokeStyle = 'rgba(248,225,178,0.24)';
    ctx.lineWidth = 1;
    roundRect(ctx, x, y, mapW, mapH, 16);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(242,224,185,0.72)';
    ctx.font = `700 ${compact ? 8 : 9}px ${FONT_DISPLAY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.letterSpacing = '1.2px';
    ctx.fillText('VALLEY NAV', x + 12, y + 10);
    ctx.letterSpacing = '0px';

    const plotX = x + 8;
    const plotY = y + 25;
    const plotW = mapW - 16;
    const plotH = mapH - 34;

    ctx.fillStyle = 'rgba(25,66,61,0.55)';
    roundRect(ctx, plotX, plotY, plotW, plotH, 10);
    ctx.fill();

    const riverPts = [];
    for (let z = -300; z <= 6900; z += 180) {
      const p = worldToMinimap(riverCenterX(z), z, plotW, plotH, 7);
      riverPts.push({ x: plotX + p.mx, y: plotY + p.my });
    }
    ctx.strokeStyle = 'rgba(112,191,202,0.82)';
    ctx.lineWidth = compact ? 3.2 : 3.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    riverPts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
    ctx.strokeStyle = 'rgba(238,194,122,0.44)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const stripA = worldToMinimap(AIRSTRIP.x, AIRSTRIP.z - AIRSTRIP.halfLength, plotW, plotH, 7);
    const stripB = worldToMinimap(AIRSTRIP.x, AIRSTRIP.z + AIRSTRIP.halfLength, plotW, plotH, 7);
    ctx.strokeStyle = 'rgba(246,225,174,0.86)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(plotX + stripA.mx, plotY + stripA.my);
    ctx.lineTo(plotX + stripB.mx, plotY + stripB.my);
    ctx.stroke();

    const village = worldToMinimap(world.village.x, world.village.z, plotW, plotH, 7);
    ctx.fillStyle = 'rgba(246,195,127,0.58)';
    ctx.beginPath();
    ctx.arc(plotX + village.mx, plotY + village.my, 3.2, 0, TAU);
    ctx.fill();

    if (mission) {
      for (const ring of mission.rings) {
        const rp = worldToMinimap(ring.x, ring.z, plotW, plotH, 7);
        const active = ring.index === mission.activeIndex && mission.phase === 'rings';
        ctx.fillStyle = ring.completed
          ? 'rgba(104,174,132,0.55)'
          : active ? `rgba(255,200,82,${0.75 + 0.25 * Math.sin(time * 5)})` : 'rgba(133,218,226,0.7)';
        ctx.beginPath();
        ctx.arc(plotX + rp.mx, plotY + rp.my, active ? 4.3 : ring.completed ? 2.2 : 2.8, 0, TAU);
        ctx.fill();
        if (active) {
          ctx.strokeStyle = 'rgba(255,224,148,0.8)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(plotX + rp.mx, plotY + rp.my, 7 + Math.sin(time * 5) * 1.4, 0, TAU);
          ctx.stroke();
        }
      }
    }

    if (plane) {
      const pp = worldToMinimap(plane.x, plane.z, plotW, plotH, 7);
      const px = plotX + pp.mx;
      const py = plotY + pp.my;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(plane.heading);
      ctx.fillStyle = '#fff3ce';
      ctx.strokeStyle = 'rgba(21,43,41,0.9)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -7.2);
      ctx.lineTo(5.2, 5.8);
      ctx.lineTo(0, 3.5);
      ctx.lineTo(-5.2, 5.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = 'rgba(244,228,190,0.62)';
    ctx.font = `600 ${compact ? 8 : 9}px ${FONT_DISPLAY}`;
    ctx.fillText('Airstrip', x + 12, y + mapH - 15);
    ctx.textAlign = 'right';
    ctx.fillText('N ↑', x + mapW - 12, y + mapH - 15);
    ctx.restore();
  }

  function render(frame) {
    if (!ctx) return;
    resize(false);
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    const { plane, mission, time, mode = 'flying' } = frame;
    drawSky(mode);
    drawDistantMountains();

    if (plane) {
      configureCamera(plane, time, { mode: mode === 'title' ? 'title' : 'flying', instant: true });
      buildTerrain();
      buildFields();
      buildRoads();
      buildAirstrip();
      buildAirstripGuide(mission, time);
      buildTrees();
      buildBuildings();
      buildBoats();
      buildPoles();
      buildClouds(time);
      buildRings(mission, plane, time);
      flushDrawList();
      drawForegroundTexture(plane, time, mode);
      drawSpeedLines(plane, time, mode);
      if (mode !== 'title') {
        drawPlane(plane, time, {
          title: false,
        });
      } else {
        drawPlane(plane, time, { title: true });
      }
      if (mode !== 'title') drawMinimap(plane, mission, time);
    }

    if (mode === 'title') {
      const vignette = ctx.createRadialGradient(view.width * 0.5, view.height * 0.5, view.height * 0.2, view.width * 0.5, view.height * 0.5, view.width * 0.75);
      vignette.addColorStop(0, 'rgba(11,27,31,0)');
      vignette.addColorStop(1, 'rgba(8,22,28,0.45)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, view.width, view.height);
    } else {
      const vignette = ctx.createRadialGradient(view.width * 0.5, view.height * 0.46, view.height * 0.3, view.width * 0.5, view.height * 0.5, view.width * 0.72);
      vignette.addColorStop(0, 'rgba(8,19,24,0)');
      vignette.addColorStop(1, 'rgba(8,19,24,0.34)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, view.width, view.height);
    }
  }

  resize(true);
  return { view, ctx, render, resize, projectPoint, configureCamera };
}
