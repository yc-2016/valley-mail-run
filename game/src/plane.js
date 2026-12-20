import { THREE, srgb, damp, makeGlowTexture } from './utils.js';

function addMesh(parent, geometry, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  parent.add(mesh);
  return mesh;
}

function strutBetween(a, b, radius, material, segments = 8) {
  const direction = new THREE.Vector3().subVectors(b, a);
  const length = direction.length();
  const geometry = new THREE.CylinderGeometry(radius, radius, length, segments);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(a).addScaledVector(direction, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  return mesh;
}

export class Plane {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.rotation.order = 'YXZ';
    this.root.name = 'MailPlane';
    scene.add(this.root);

    this.gearAmount = 0;
    this.propAngle = 0;
    this.discOpacity = 0.08;
    this.gearGroups = [];
    this.wheels = [];
    this.beaconSprites = [];
    this.navSprites = [];

    this.materials = this.createMaterials();
    this.buildFuselage();
    this.buildCockpit();
    this.buildWings();
    this.buildTail();
    this.buildGear();
    this.buildPropeller();
    this.buildLights();

    this.root.traverse((object) => {
      if (object.isMesh && !object.userData.noShadow) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    this.applyGear();
  }

  createMaterials() {
    return {
      cream: new THREE.MeshStandardMaterial({ color: srgb('#f6e6c7'), roughness: 0.42, metalness: 0.12 }),
      creamDim: new THREE.MeshStandardMaterial({ color: srgb('#d9c6a5'), roughness: 0.58, metalness: 0.08 }),
      red: new THREE.MeshStandardMaterial({ color: srgb('#d9462c'), roughness: 0.4, metalness: 0.14 }),
      orange: new THREE.MeshStandardMaterial({ color: srgb('#ff873f'), roughness: 0.38, metalness: 0.12 }),
      dark: new THREE.MeshStandardMaterial({ color: srgb('#1c282f'), roughness: 0.5, metalness: 0.35 }),
      steel: new THREE.MeshStandardMaterial({ color: srgb('#8e989b'), roughness: 0.32, metalness: 0.72 }),
      tire: new THREE.MeshStandardMaterial({ color: srgb('#14191c'), roughness: 0.86, metalness: 0.05 }),
      leather: new THREE.MeshStandardMaterial({ color: srgb('#573726'), roughness: 0.8 }),
      skin: new THREE.MeshStandardMaterial({ color: srgb('#d49b6d'), roughness: 0.76 }),
      glass: new THREE.MeshPhysicalMaterial({
        color: srgb('#72aebe'), roughness: 0.06, metalness: 0.1,
        transparent: true, opacity: 0.56, clearcoat: 1, clearcoatRoughness: 0.06,
        side: THREE.DoubleSide, depthWrite: false
      }),
      glassTrim: new THREE.MeshStandardMaterial({ color: srgb('#26373f'), roughness: 0.38, metalness: 0.5 }),
      blade: new THREE.MeshStandardMaterial({ color: srgb('#20282d'), roughness: 0.4, metalness: 0.55 }),
      propTip: new THREE.MeshStandardMaterial({ color: srgb('#ffb044'), roughness: 0.36, metalness: 0.18 }),
      propDisc: new THREE.MeshBasicMaterial({
        color: srgb('#ffd9a0'), transparent: true, opacity: 0.08, side: THREE.DoubleSide,
        depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
      }),
      propRing: new THREE.MeshBasicMaterial({
        color: srgb('#fff0cf'), transparent: true, opacity: 0.2, side: THREE.DoubleSide,
        depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
      })
    };
  }

  buildFuselage() {
    const m = this.materials;
    const body = new THREE.Group();
    body.position.y = 0.2;
    this.root.add(body);

    const profile = [
      [0.10, -4.75], [0.35, -4.05], [0.52, -4.2], [0.82, -3.35], [1.10, -2.15],
      [1.22, -0.75], [1.2, 0.45], [1.04, 1.8], [0.72, 3.2], [0.36, 4.1], [0.08, 4.65]
    ];
    // Clean monotonic profile from tail (+Z) to nose (-Z).
    const points = [
      new THREE.Vector2(0.08, -4.68), new THREE.Vector2(0.36, -4.08), new THREE.Vector2(0.52, -4.15),
      new THREE.Vector2(0.84, -3.38), new THREE.Vector2(1.10, -2.16), new THREE.Vector2(1.22, -0.76),
      new THREE.Vector2(1.20, 0.42), new THREE.Vector2(1.04, 1.82), new THREE.Vector2(0.72, 3.18),
      new THREE.Vector2(0.36, 4.05), new THREE.Vector2(0.08, 4.62)
    ];
    // Remove accidental duplicate/backtracking points for a smooth lathe surface.
    const clean = [points[0], points[1], points[3], points[4], points[5], points[6], points[7], points[8], points[9], points[10]];
    const fuselageGeo = new THREE.LatheGeometry(clean, 28);
    fuselageGeo.rotateX(-Math.PI / 2);
    const fuselage = addMesh(body, fuselageGeo, m.cream);
    fuselage.name = 'Fuselage';

    // Painted bands and nose cowling.
    const bandGeo = (frontR, rearR, length) => {
      const g = new THREE.CylinderGeometry(frontR, rearR, length, 28, 1, false);
      g.rotateX(-Math.PI / 2);
      return g;
    };
    addMesh(body, bandGeo(0.67, 0.94, 0.78), m.red, 0, 0, -3.78);
    addMesh(body, bandGeo(0.94, 1.0, 0.22), m.orange, 0, 0, -3.29);
    addMesh(body, bandGeo(1.155, 1.13, 0.4), m.red, 0, 0, -2.14);
    addMesh(body, bandGeo(1.19, 1.185, 0.28), m.orange, 0, 0, 1.1);
    addMesh(body, bandGeo(1.15, 1.12, 0.2), m.red, 0, 0, 1.36);
    // Cream trim between the red nose and the prop.
    addMesh(body, bandGeo(0.52, 0.68, 0.28), m.cream, 0, 0, -4.3);

    // Cargo hatch with an airmail envelope badge on the visible right flank.
    addMesh(body, new THREE.BoxGeometry(0.085, 0.7, 1.05), m.orange, 1.15, 0.15, 0.05);
    addMesh(body, new THREE.BoxGeometry(0.035, 0.3, 0.44), m.cream, 1.202, 0.16, 0.05);
    addMesh(body, new THREE.BoxGeometry(0.038, 0.035, 0.34), m.red, 1.206, 0.16, 0.05, 0.64, 0, 0);
    addMesh(body, new THREE.BoxGeometry(0.038, 0.035, 0.34), m.red, 1.206, 0.16, 0.05, -0.64, 0, 0);

    // Exhaust stacks and small belly antenna.
    for (const side of [-1, 1]) {
      const pipe = addMesh(body, new THREE.CylinderGeometry(0.075, 0.09, 1.25, 8), m.dark, side * 1.03, -0.28, -2.45, Math.PI / 2, 0, side * 0.1);
      pipe.userData.noShadow = true;
    }
    addMesh(body, new THREE.BoxGeometry(0.07, 0.6, 0.07), m.creamDim, 0, -1.24, 0.2);
  }

  buildCockpit() {
    const m = this.materials;
    const cockpit = new THREE.Group();
    this.root.add(cockpit);

    // Dark interior tub so the canopy reads as glass, not a solid bubble.
    const tub = addMesh(cockpit, new THREE.SphereGeometry(1, 20, 12), m.dark, 0, 0.98, -0.42, 0, 0, 0);
    tub.scale.set(0.61, 0.35, 1.25);
    tub.userData.noShadow = true;
    const seat = addMesh(cockpit, new THREE.BoxGeometry(0.72, 0.82, 0.34), m.leather, 0, 1.18, 0.08);
    seat.userData.noShadow = true;
    const torso = addMesh(cockpit, new THREE.SphereGeometry(0.4, 14, 10), m.leather, 0, 1.17, -0.18, 0, 0, 0);
    torso.scale.set(0.9, 0.85, 0.72);
    torso.userData.noShadow = true;
    const head = addMesh(cockpit, new THREE.SphereGeometry(0.31, 16, 12), m.skin, 0, 1.42, -0.38);
    head.userData.noShadow = true;
    const cap = addMesh(cockpit, new THREE.SphereGeometry(0.335, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), m.red, 0, 1.5, -0.38, -0.15, 0, 0);
    cap.userData.noShadow = true;
    const goggles = addMesh(cockpit, new THREE.BoxGeometry(0.42, 0.11, 0.09), m.glassTrim, 0, 1.47, -0.65);
    goggles.userData.noShadow = true;

    const canopy = addMesh(cockpit, new THREE.SphereGeometry(1, 28, 18), m.glass, 0, 1.16, -0.52);
    canopy.scale.set(0.76, 0.69, 1.56);
    canopy.userData.noShadow = true;
    canopy.renderOrder = 4;

    // Canopy frames: front/rear bows plus a dorsal spine.
    const frontBow = addMesh(cockpit, new THREE.TorusGeometry(0.6, 0.045, 6, 26), m.glassTrim, 0, 1.18, -1.35);
    frontBow.scale.set(1.0, 0.88, 1.0);
    frontBow.userData.noShadow = true;
    const rearBow = addMesh(cockpit, new THREE.TorusGeometry(0.71, 0.045, 6, 26), m.glassTrim, 0, 1.18, 0.28);
    rearBow.scale.set(1.0, 0.93, 1.0);
    rearBow.userData.noShadow = true;
    const spine = addMesh(cockpit, new THREE.BoxGeometry(0.07, 0.065, 2.55), m.cream, 0, 1.815, -0.52);
    spine.userData.noShadow = true;
    const brow = addMesh(cockpit, new THREE.BoxGeometry(1.42, 0.11, 0.18), m.cream, 0, 1.72, -1.36);
    brow.userData.noShadow = true;
  }

  buildWings() {
    const m = this.materials;
    const wingRoot = new THREE.Group();
    wingRoot.position.set(0, 1.5, -0.84);
    this.root.add(wingRoot);
    this.wingRoot = wingRoot;

    for (const side of [-1, 1]) {
      const half = new THREE.Group();
      half.position.set(side * 0.38, 0, 0);
      half.rotation.z = side * 0.045;
      wingRoot.add(half);

      addMesh(half, new THREE.BoxGeometry(5.12, 0.2, 2.22), m.cream, side * 2.56, 0, 0);
      addMesh(half, new THREE.BoxGeometry(0.44, 0.228, 2.24), m.orange, side * 4.22, 0, 0);
      addMesh(half, new THREE.BoxGeometry(0.96, 0.236, 2.26), m.red, side * 5.55, 0, 0);
      // A thin trailing-edge strip adds definition against the sky.
      addMesh(half, new THREE.BoxGeometry(5.1, 0.08, 0.2), m.creamDim, side * 2.56, -0.02, 1.15);
    }

    // Classic high-wing cabin struts, doubled for a convincing silhouette.
    for (const side of [-1, 1]) {
      const frontA = new THREE.Vector3(side * 0.93, -1.62, 0.68);
      const frontB = new THREE.Vector3(side * 3.18, -0.08, 0.26);
      wingRoot.add(strutBetween(frontA, frontB, 0.075, m.cream, 8));
      const rearA = new THREE.Vector3(side * 0.9, -1.48, 1.46);
      const rearB = new THREE.Vector3(side * 2.72, -0.06, 0.59);
      wingRoot.add(strutBetween(rearA, rearB, 0.058, m.creamDim, 8));
    }
    // Small fuel caps / wing root fairing detail.
    addMesh(wingRoot, new THREE.BoxGeometry(1.4, 0.26, 1.65), m.cream, 0, 0.08, 0.05);
    addMesh(wingRoot, new THREE.BoxGeometry(0.62, 0.07, 0.62), m.orange, 0, 0.23, -0.35);
  }

  buildTail() {
    const m = this.materials;
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(2.36, 0);
    finShape.lineTo(2.04, 2.72);
    finShape.lineTo(0.7, 2.72);
    finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.17, bevelEnabled: false });
    finGeo.rotateY(-Math.PI / 2);
    finGeo.translate(0.085, 0, 0);
    addMesh(this.root, finGeo, m.red, 0, 0.56, 2.04);
    addMesh(this.root, new THREE.BoxGeometry(0.195, 0.34, 1.18), m.orange, 0, 3.12, 3.42);
    addMesh(this.root, new THREE.BoxGeometry(0.195, 0.26, 1.25), m.cream, 0, 2.05, 3.36);

    for (const side of [-1, 1]) {
      addMesh(this.root, new THREE.BoxGeometry(2.42, 0.16, 1.16), m.cream, side * 1.24, 0.58, 3.82, 0, 0, side * 0.028);
      addMesh(this.root, new THREE.BoxGeometry(0.56, 0.185, 1.18), m.red, side * 2.42, 0.64, 3.82, 0, 0, side * 0.028);
    }
    addMesh(this.root, new THREE.BoxGeometry(0.46, 0.25, 1.25), m.cream, 0, 0.58, 3.84);
  }

  buildGear() {
    const m = this.materials;
    for (const side of [-1, 1]) {
      const gear = new THREE.Group();
      gear.position.set(side * 1.43, -0.56, -0.34);
      this.root.add(gear);
      addMesh(gear, new THREE.CylinderGeometry(0.072, 0.085, 1.28, 8), m.steel, 0, -0.64, 0);
      addMesh(gear, new THREE.BoxGeometry(0.19, 0.62, 0.46), m.cream, 0, -0.34, 0.08);
      addMesh(gear, new THREE.BoxGeometry(0.12, 0.16, 0.62), m.dark, 0, -0.12, 0.02);
      const wheelGeo = new THREE.CylinderGeometry(0.43, 0.43, 0.27, 18);
      wheelGeo.rotateZ(Math.PI / 2);
      const wheel = addMesh(gear, wheelGeo, m.tire, 0, -1.3, 0.02);
      const hubGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.295, 12);
      hubGeo.rotateZ(Math.PI / 2);
      addMesh(gear, hubGeo, m.cream, 0, -1.3, 0.02);
      this.gearGroups.push({ group: gear, side });
      this.wheels.push(wheel);
    }
    const tailGear = new THREE.Group();
    tailGear.position.set(0, -0.46, 3.82);
    this.root.add(tailGear);
    addMesh(tailGear, new THREE.CylinderGeometry(0.06, 0.075, 0.7, 8), m.steel, 0, -0.34, 0);
    const tailWheelGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.16, 14);
    tailWheelGeo.rotateZ(Math.PI / 2);
    const tailWheel = addMesh(tailGear, tailWheelGeo, m.tire, 0, -0.76, 0);
    this.tailGear = tailGear;
    this.wheels.push(tailWheel);
  }

  buildPropeller() {
    const m = this.materials;
    const prop = new THREE.Group();
    prop.position.set(0, 0.2, -4.78);
    this.root.add(prop);

    const spinnerGeo = new THREE.ConeGeometry(0.39, 0.9, 18);
    spinnerGeo.rotateX(-Math.PI / 2);
    addMesh(prop, spinnerGeo, m.orange, 0, 0, -0.38);
    const spinnerBase = addMesh(prop, new THREE.CylinderGeometry(0.4, 0.4, 0.16, 18), m.cream, 0, 0, 0.02, Math.PI / 2, 0, 0);
    spinnerBase.userData.noShadow = true;

    this.bladeGroup = new THREE.Group();
    prop.add(this.bladeGroup);
    for (let i = 0; i < 2; i++) {
      const blade = new THREE.Group();
      blade.rotation.z = i * Math.PI / 2;
      addMesh(blade, new THREE.BoxGeometry(0.21, 2.86, 0.075), m.blade, 0, 0, -0.06, 0, 0, 0);
      addMesh(blade, new THREE.BoxGeometry(0.235, 0.36, 0.085), m.propTip, 0, 1.28, -0.06, 0, 0, 0);
      addMesh(blade, new THREE.BoxGeometry(0.235, 0.36, 0.085), m.propTip, 0, -1.28, -0.06, 0, 0, 0);
      this.bladeGroup.add(blade);
    }
    addMesh(prop, new THREE.CylinderGeometry(0.17, 0.17, 0.25, 12), m.steel, 0, 0, 0.08, Math.PI / 2, 0, 0);

    const disc = addMesh(prop, new THREE.CircleGeometry(1.58, 40), m.propDisc, 0, 0, -0.045);
    disc.userData.noShadow = true;
    disc.renderOrder = 3;
    this.disc = disc;
    const ring = addMesh(prop, new THREE.RingGeometry(1.43, 1.58, 40), m.propRing, 0, 0, -0.04);
    ring.userData.noShadow = true;
    ring.renderOrder = 3;
    this.propRing = ring;
  }

  buildLights() {
    const glow = makeGlowTexture(96);
    const makeLight = (position, color, scale, isBeacon = false) => {
      const colorLinear = srgb(color);
      const sphereMat = new THREE.MeshBasicMaterial({ color: colorLinear, toneMapped: false });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.125, 10, 8), sphereMat);
      bulb.position.copy(position);
      bulb.userData.noShadow = true;
      this.root.add(bulb);
      const spriteMat = new THREE.SpriteMaterial({
        map: glow, color: colorLinear, transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true, toneMapped: false, fog: false
      });
      const sprite = new THREE.Sprite(spriteMat);
      sprite.position.copy(position);
      sprite.scale.set(scale, scale, 1);
      this.root.add(sprite);
      if (isBeacon) this.beaconSprites.push({ sprite, material: spriteMat });
      else this.navSprites.push({ sprite, material: spriteMat });
    };
    makeLight(new THREE.Vector3(-6.5, 1.83, -0.86), '#ff3b2e', 2.1);
    makeLight(new THREE.Vector3(6.5, 1.83, -0.86), '#45ff86', 2.1);
    makeLight(new THREE.Vector3(0, 0.7, 4.62), '#fff4da', 1.7);
    makeLight(new THREE.Vector3(0, 3.36, 3.46), '#ff8b36', 1.9, true);
  }

  applyGear() {
    for (const { group, side } of this.gearGroups) {
      group.rotation.z = side * (1 - this.gearAmount) * 1.46;
    }
    if (this.tailGear) this.tailGear.rotation.x = (1 - this.gearAmount) * 1.18;
  }

  setGearInstant(down) {
    this.gearAmount = down ? 1 : 0;
    this.applyGear();
  }

  updateVisual(dt, flight, time, state) {
    this.root.position.copy(flight.pos);
    this.root.rotation.x = flight.pitch;
    this.root.rotation.y = flight.yaw;
    this.root.rotation.z = -flight.bank;

    if (state !== 'paused') {
      const target = flight.gearDown ? 1 : 0;
      this.gearAmount = damp(this.gearAmount, target, 4.2, dt);
      if (Math.abs(this.gearAmount - target) < 0.002) this.gearAmount = target;
      this.applyGear();
      for (const wheel of this.wheels) wheel.rotation.x -= flight.speed * dt * 1.05;
      const spinRate = state === 'crash' ? 1.5 : state === 'success' ? 9 : 7 + flight.throttle * 48;
      this.propAngle += spinRate * dt;
      this.bladeGroup.rotation.z = this.propAngle;
      const targetOpacity = state === 'success' || state === 'crash' ? 0.035 : 0.045 + flight.throttle * 0.095;
      this.discOpacity = damp(this.discOpacity, targetOpacity, 5, dt);
      this.materials.propDisc.opacity = this.discOpacity;
      this.materials.propRing.opacity = this.discOpacity * 2.1;
    }

    const blink = Math.sin(time * 6.4) > 0.15 ? 1 : 0.14;
    for (const beacon of this.beaconSprites) {
      beacon.material.opacity = 0.16 + blink * 0.44;
      const pulse = 1.45 + blink * 0.55;
      beacon.sprite.scale.set(pulse, pulse, 1);
    }
    const navPulse = 0.84 + Math.sin(time * 2.2) * 0.08;
    for (const nav of this.navSprites) nav.material.opacity = navPulse;
  }
}
