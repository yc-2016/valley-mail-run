import { clamp, TAU } from './math.js';

export class Camera {
  constructor() {
    this.x = 0;
    this.y = 55;
    this.z = -30;
    this.yaw = 0;
    this.pitch = -0.04;
    this.roll = 0;
    this.fov = 1.05;
    this.aspect = 16 / 9;
    this.width = 1600;
    this.height = 900;
    this.focal = 1150;
    this.horizonY = 450;
    this.near = 0.9;
    this.far = 5200;
    this.fx = 0; this.fy = 0; this.fz = 1;
    this.rx = 1; this.ry = 0; this.rz = 0;
    this.ux = 0; this.uy = 1; this.uz = 0;
    this.setViewport(1600, 900);
  }

  setViewport(width, height) {
    this.width = width;
    this.height = height;
    this.aspect = width / height;
    this.focal = Math.max(520, Math.min(width * 0.73, height * 1.28));
    this.updateBasis();
  }

  updateBasis() {
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const sp = Math.sin(this.pitch), cp = Math.cos(this.pitch);
    const sr = Math.sin(this.roll), cr = Math.cos(this.roll);
    this.fx = sy * cp;
    this.fy = sp;
    this.fz = cy * cp;
    const r0x = cy, r0y = 0, r0z = -sy;
    const u0x = -sy * sp, u0y = cp, u0z = -cy * sp;
    this.rx = r0x * cr - u0x * sr;
    this.ry = r0y * cr - u0y * sr;
    this.rz = r0z * cr - u0z * sr;
    this.ux = u0x * cr + r0x * sr;
    this.uy = u0y * cr + r0y * sr;
    this.uz = u0z * cr + r0z * sr;
    this.horizonY = this.height * 0.5 + Math.tan(this.pitch) * this.focal + 10;
  }

  project(x, y, z) {
    const dx = x - this.x, dy = y - this.y, dz = z - this.z;
    const cz = dx * this.fx + dy * this.fy + dz * this.fz;
    if (cz <= this.near) return null;
    const cx = dx * this.rx + dy * this.ry + dz * this.rz;
    const cyv = dx * this.ux + dy * this.uy + dz * this.uz;
    const scale = this.focal / cz;
    return {
      x: this.width * 0.5 + cx * scale,
      y: this.height * 0.5 - cyv * scale,
      scale,
      depth: cz,
      visible: true,
    };
  }

  projectRaw(x, y, z) {
    const dx = x - this.x, dy = y - this.y, dz = z - this.z;
    const cz = dx * this.fx + dy * this.fy + dz * this.fz;
    const cx = dx * this.rx + dy * this.ry + dz * this.rz;
    const cyv = dx * this.ux + dy * this.uy + dz * this.uz;
    const scale = this.focal / Math.max(cz, 0.01);
    return {
      x: this.width * 0.5 + cx * scale,
      y: this.height * 0.5 - cyv * scale,
      scale,
      depth: cz,
    };
  }

  depthOf(x, y, z) {
    return (x - this.x) * this.fx + (y - this.y) * this.fy + (z - this.z) * this.fz;
  }

  projectDirection(dx, dy, dz) {
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len; dy /= len; dz /= len;
    const cz = dx * this.fx + dy * this.fy + dz * this.fz;
    const cx = dx * this.rx + dy * this.ry + dz * this.rz;
    const cyv = dx * this.ux + dy * this.uy + dz * this.uz;
    if (cz <= 0.05) return { x: this.width * 0.5 + cx * 700, y: this.height * 0.5 - cyv * 700, depth: cz, scale: 1, visible: false };
    const scale = this.focal / cz;
    return { x: this.width * 0.5 + cx * scale, y: this.height * 0.5 - cyv * scale, scale, depth: cz, visible: true };
  }

  projectToScreen(x, y, z) {
    const p = this.projectRaw(x, y, z);
    return p;
  }
}

export function clipNear(points, near = 0.9) {
  const out = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const ain = a.depth >= near;
    const bin = b.depth >= near;
    if (ain) out.push(a);
    if (ain !== bin) {
      const t = (near - a.depth) / (b.depth - a.depth || 1);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, depth: near });
    }
  }
  return out;
}

export function projectPoly(camera, worldPts) {
  const pts = [];
  for (let i = 0; i < worldPts.length; i++) {
    const p = worldPts[i];
    const dx = p.x - camera.x, dy = p.y - camera.y, dz = p.z - camera.z;
    const depth = dx * camera.fx + dy * camera.fy + dz * camera.fz;
    const cx = dx * camera.rx + dy * camera.ry + dz * camera.rz;
    const cy = dx * camera.ux + dy * camera.uy + dz * camera.uz;
    pts.push({ cx, cy, depth });
  }
  const clipped = clipNear(pts, camera.near);
  if (clipped.length < 3) return null;
  const result = [];
  for (let i = 0; i < clipped.length; i++) {
    const p = clipped[i];
    const s = camera.focal / p.depth;
    result.push({ x: camera.width * 0.5 + p.cx * s, y: camera.height * 0.5 - p.cy * s, depth: p.depth });
  }
  return result;
}

export function polygonBounds(poly) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

export function tracePoly(ctx, poly) {
  ctx.beginPath();
  ctx.moveTo(poly[0].x, poly[0].y);
  for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
  ctx.closePath();
}

export function toCameraLocal(camera, wx, wy, wz) {
  const dx = wx - camera.x, dy = wy - camera.y, dz = wz - camera.z;
  return {
    x: dx * camera.rx + dy * camera.ry + dz * camera.rz,
    y: dx * camera.ux + dy * camera.uy + dz * camera.uz,
    z: dx * camera.fx + dy * camera.fy + dz * camera.fz,
  };
}

export function cameraRelativePoint(camera, lx, ly, lz) {
  return {
    x: camera.x + camera.rx * lx + camera.ux * ly + camera.fx * lz,
    y: camera.y + camera.ry * lx + camera.uy * ly + camera.fy * lz,
    z: camera.z + camera.rz * lx + camera.uz * ly + camera.fz * lz,
  };
}
