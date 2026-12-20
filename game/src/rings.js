import {
  THREE, srgb, clamp, lerp, makeGlowTexture, makeRingNumberTexture
} from './utils.js';
import {
  terrainHeight, riverX, STRIP_Y, STRIP_THRESHOLD_Z
} from './terrain.js';

export const RING_RADIUS = 13.5;
export const RING_TUBE = 1.15;
export const RING_PASS_RADIUS = 11.8;
export const CENTER_RADIUS = 4.6;

const RING_DEFS = [
  { z: 360, dx: -5, y: 80 },
  { z: 185, dx: 38, y: 90 },
  { z: 5, dx: -28, y: 64 },
  { z: -175, dx: -38, y: 60 },
  { z: -355, dx: 22, y: 76 },
  { z: -535, dx: 44, y: 58 },
  { z: -715, dx: -18, y: 74 },
  { z: -895, dx: -35, y: 96 },
  { z: -1075, dx: 18, y: 68 },
  { z: -1255, dx: 42, y: 58 },
  { z: -1435, dx: -24, y: 50 },
  { z: -1615, dx: -56, y: 44 }
];

const Z_AXIS = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);

export class Course {
  constructor(scene, seed) {
    this.scene = scene;
    this.seed = seed;
    this.nextIndex = 0;
    this.bursts = [];
    this.glowTexture = makeGlowTexture(128);
    this.runwayTarget = new THREE.Vector3(0, STRIP_Y + 3, STRIP_THRESHOLD_Z);
    this.rings = [];
    this.buildCourse();

    this.pointLight = new THREE.PointLight(srgb('#57fff0'), 0, 135, 2);
    this.pointLight.position.set(0, 0, 0);
    scene.add(this.pointLight);
    this.updateStyles();
  }

  buildCourse() {
    const positions = RING_DEFS.map((def) => {
      const x = riverX(def.z) + def.dx;
      const floorClearance = terrainHeight(x, def.z) + 27;
      return new THREE.Vector3(x, Math.max(def.y, floorClearance), def.z);
    });
    const normals = positions.map((_, index) => {
      const previous = positions[Math.max(0, index - 1)];
      const next = positions[Math.min(positions.length - 1, index + 1)];
      return new THREE.Vector3().subVectors(next, previous).normalize();
    });

    const torusGeo = new THREE.TorusGeometry(RING_RADIUS, RING_TUBE, 12, 56);
    const haloGeo = new THREE.TorusGeometry(RING_RADIUS + 0.25, RING_TUBE * 2.15, 8, 56);
    const beamGeo = new THREE.CylinderGeometry(0.48, 0.48, 190, 10, 1, true);
    const beamOuterGeo = new THREE.CylinderGeometry(2.3, 2.3, 190, 12, 1, true);

    positions.forEach((position, index) => {
      const normal = normals[index];
      const group = new THREE.Group();
      group.position.copy(position);
      group.quaternion.setFromUnitVectors(Z_AXIS, normal);
      this.scene.add(group);

      const torusMat = new THREE.MeshStandardMaterial({
        color: srgb('#6a5446'), emissive: srgb('#ffae6a'), emissiveIntensity: 0.4,
        roughness: 0.24, metalness: 0.28, transparent: true, opacity: 0.42
      });
      const torus = new THREE.Mesh(torusGeo, torusMat);
      torus.frustumCulled = false;
      group.add(torus);

      const haloMat = new THREE.MeshBasicMaterial({
        color: srgb('#62fff0'), transparent: true, opacity: 0.0,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        toneMapped: false, fog: false
      });
      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.frustumCulled = false;
      group.add(halo);

      const glowMat = new THREE.SpriteMaterial({
        map: this.glowTexture,
        color: srgb('#62fff0'), transparent: true, opacity: 0.0,
        blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true,
        toneMapped: false, fog: false
      });
      const glow = new THREE.Sprite(glowMat);
      glow.position.copy(position);
      glow.scale.set(36, 36, 1);
      glow.renderOrder = 2;
      this.scene.add(glow);

      const beamMat = new THREE.MeshBasicMaterial({
        color: srgb('#62fff0'), transparent: true, opacity: 0.0,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        toneMapped: false, fog: false
      });
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(position.x, position.y + 6, position.z);
      beam.frustumCulled = false;
      this.scene.add(beam);

      const beamOuterMat = beamMat.clone();
      const beamOuter = new THREE.Mesh(beamOuterGeo, beamOuterMat);
      beamOuter.position.copy(beam.position);
      beamOuter.frustumCulled = false;
      this.scene.add(beamOuter);

      const numberLabel = String(index + 1).padStart(2, '0');
      const labelMat = new THREE.SpriteMaterial({
        map: makeRingNumberTexture(numberLabel),
        color: srgb('#ffe2bd'), transparent: true, opacity: 0.3,
        depthWrite: false, depthTest: true, toneMapped: false, fog: false
      });
      const label = new THREE.Sprite(labelMat);
      label.position.set(position.x, position.y + RING_RADIUS + 8.8, position.z);
      label.scale.set(14.2, 8.9, 1);
      this.scene.add(label);

      this.rings.push({
        index, position, normal, group, torus, halo, beam, beamOuter, label,
        glow, torusMat, haloMat, glowMat, beamMat, beamOuterMat, labelMat, state: 'upcoming'
      });
    });
  }

  get count() {
    return this.rings.length;
  }

  getNextRing() {
    return this.nextIndex < this.rings.length ? this.rings[this.nextIndex] : null;
  }

  getTarget() {
    const ring = this.getNextRing();
    if (ring) {
      return {
        pos: ring.position,
        name: `RING ${String(ring.index + 1).padStart(2, '0')}`,
        isRunway: false
      };
    }
    return { pos: this.runwayTarget, name: 'RUNWAY 18', isRunway: true };
  }

  forceProgress(nextIndex) {
    this.nextIndex = clamp(Math.floor(nextIndex), 0, this.rings.length);
    this.updateStyles();
  }

  reset() {
    this.forceProgress(0);
    for (const burst of this.bursts) this.scene.remove(burst.sprite);
    this.bursts.length = 0;
  }

  markPassed(index) {
    if (index === this.nextIndex && this.nextIndex < this.rings.length) {
      this.nextIndex++;
      this.updateStyles();
    }
  }

  updateStyles() {
    const cyan = srgb('#00e7cf');
    const halo = srgb('#2cf5df');
    const white = srgb('#e6f0ed');
    const green = srgb('#46d577');
    const dimRock = srgb('#626b68');
    const darkTeal = srgb('#065864');
    const deepGreen = srgb('#164b35');
    for (const ring of this.rings) {
      const state = ring.index < this.nextIndex ? 'passed' : ring.index === this.nextIndex ? 'next' : 'upcoming';
      ring.state = state;
      ring.group.scale.setScalar(1);
      ring.torusMat.transparent = true;
      if (state === 'next') {
        ring.torusMat.color.copy(darkTeal);
        ring.torusMat.emissive.copy(cyan);
        ring.torusMat.emissiveIntensity = 1.55;
        ring.torusMat.opacity = 1;
        ring.haloMat.color.copy(halo);
        ring.haloMat.opacity = 0.12;
        ring.glowMat.color.copy(halo);
        ring.glowMat.opacity = 0.14;
        ring.beamMat.color.copy(cyan);
        ring.beamMat.opacity = 0.15;
        ring.beamOuterMat.color.copy(halo);
        ring.beamOuterMat.opacity = 0.035;
        ring.labelMat.color.copy(srgb('#d5fffa'));
        ring.labelMat.opacity = 1;
      } else if (state === 'passed') {
        ring.torusMat.color.copy(deepGreen);
        ring.torusMat.emissive.copy(green);
        ring.torusMat.emissiveIntensity = 0.48;
        ring.torusMat.opacity = 0.38;
        ring.haloMat.color.copy(green);
        ring.haloMat.opacity = 0;
        ring.glowMat.color.copy(green);
        ring.glowMat.opacity = 0;
        ring.beamMat.color.copy(green);
        ring.beamMat.opacity = 0.02;
        ring.beamOuterMat.color.copy(green);
        ring.beamOuterMat.opacity = 0;
        ring.labelMat.color.copy(srgb('#9fe0b2'));
        ring.labelMat.opacity = 0.30;
      } else {
        ring.torusMat.color.copy(dimRock);
        ring.torusMat.emissive.copy(white);
        ring.torusMat.emissiveIntensity = 0.24;
        ring.torusMat.opacity = 0.26;
        ring.haloMat.color.copy(white);
        ring.haloMat.opacity = 0;
        ring.glowMat.color.copy(white);
        ring.glowMat.opacity = 0;
        ring.beamMat.color.copy(white);
        ring.beamMat.opacity = 0;
        ring.beamOuterMat.color.copy(white);
        ring.beamOuterMat.opacity = 0;
        ring.labelMat.color.copy(white);
        ring.labelMat.opacity = 0.24;
      }
    }
    const next = this.getNextRing();
    if (next) {
      this.pointLight.position.copy(next.position);
      this.pointLight.intensity = 1.6;
      this.pointLight.visible = true;
    } else {
      this.pointLight.intensity = 0;
      this.pointLight.visible = false;
    }
  }

  checkPass(previous, current) {
    const ring = this.getNextRing();
    if (!ring) return null;
    const relPrev = new THREE.Vector3().subVectors(previous, ring.position);
    const relCurr = new THREE.Vector3().subVectors(current, ring.position);
    const d0 = relPrev.dot(ring.normal);
    const d1 = relCurr.dot(ring.normal);
    if (!(d0 < 0 && d1 >= 0)) return null;
    const t = d0 / (d0 - d1);
    const hitPoint = new THREE.Vector3().lerpVectors(previous, current, t);
    const relHit = new THREE.Vector3().subVectors(hitPoint, ring.position);
    const along = relHit.dot(ring.normal);
    const radialSq = Math.max(0, relHit.lengthSq() - along * along);
    const radial = Math.sqrt(radialSq);
    if (radial <= RING_PASS_RADIUS) {
      return { hit: true, miss: false, center: radial <= CENTER_RADIUS, radial, index: ring.index, point: hitPoint };
    }
    return { hit: false, miss: true, center: false, radial, index: ring.index, point: hitPoint };
  }

  triggerBurst(position, center = false) {
    const count = center ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const material = new THREE.SpriteMaterial({
        map: this.glowTexture,
        color: srgb(center ? '#c9fff9' : '#65ffef'),
        transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending,
        depthWrite: false, depthTest: true, toneMapped: false, fog: false
      });
      const sprite = new THREE.Sprite(material);
      sprite.position.copy(position);
      sprite.scale.set(18, 18, 1);
      this.scene.add(sprite);
      this.bursts.push({ sprite, material, age: -i * 0.08, duration: 0.72, maxScale: center ? 68 : 48 });
    }
  }

  update(time, dt) {
    const next = this.getNextRing();
    if (next) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 4.6);
      const scale = 1 + 0.018 * Math.sin(time * 4.6);
      next.group.scale.setScalar(scale);
      next.haloMat.opacity = 0.09 + pulse * 0.11;
      next.glowMat.opacity = 0.10 + pulse * 0.09;
      const glowScale = 33 + pulse * 4;
      next.glow.scale.set(glowScale, glowScale, 1);
      next.beamMat.opacity = 0.10 + pulse * 0.085;
      next.beamOuterMat.opacity = 0.022 + pulse * 0.022;
      next.torusMat.emissiveIntensity = 1.35 + pulse * 0.55;
      next.label.position.y = next.position.y + RING_RADIUS + 8.8 + Math.sin(time * 2.1) * 0.35;
      next.labelMat.opacity = 0.9 + pulse * 0.1;
      this.pointLight.intensity = 1.0 + pulse * 0.65;
    }
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const burst = this.bursts[i];
      burst.age += dt;
      if (burst.age < 0) continue;
      const t = burst.age / burst.duration;
      if (t >= 1) {
        this.scene.remove(burst.sprite);
        burst.material.dispose();
        this.bursts.splice(i, 1);
        continue;
      }
      const eased = 1 - Math.pow(1 - t, 3);
      const size = lerp(18, burst.maxScale, eased);
      burst.sprite.scale.set(size, size, 1);
      burst.material.opacity = (1 - t) * 0.86;
    }
  }
}
