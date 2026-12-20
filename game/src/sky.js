import { THREE, srgb, makeRng, makeGlowTexture, makeCloudTexture } from './utils.js';

export const SUN_DIR = new THREE.Vector3(0.55, 0.145, -0.82).normalize();

export class Environment {
  constructor(scene, seed) {
    this.scene = scene;
    this.seed = seed;
    this.sunDir = SUN_DIR.clone();

    scene.background = new THREE.Color(0xf09a6a);
    scene.fog = new THREE.Fog(0xf09a6a, 560, 3200);

    const skyGeo = new THREE.SphereGeometry(5000, 40, 24);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: false,
      uniforms: {
        uSunDir: { value: this.sunDir.clone() },
        uTime: { value: 0 }
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        uniform vec3 uSunDir;
        uniform float uTime;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 horizon = vec3(0.94, 0.60, 0.42);
          vec3 rose = vec3(0.82, 0.39, 0.42);
          vec3 violet = vec3(0.34, 0.30, 0.48);
          vec3 zenith = vec3(0.075, 0.135, 0.30);
          vec3 col = mix(horizon, rose, smoothstep(0.0, 0.18, h));
          col = mix(col, violet, smoothstep(0.13, 0.42, h));
          col = mix(col, zenith, smoothstep(0.32, 0.86, h));
          col = mix(col, vec3(0.23, 0.15, 0.20), smoothstep(0.0, -0.20, h));
          float sd = max(dot(d, normalize(uSunDir)), 0.0);
          col += vec3(1.0, 0.36, 0.12) * pow(sd, 8.0) * 0.46;
          col += vec3(1.0, 0.68, 0.30) * pow(sd, 64.0) * 0.62;
          col += vec3(1.0, 0.93, 0.72) * smoothstep(0.99938, 0.99972, sd) * 1.6;
          float band = sin(d.x * 19.0 + d.z * 11.0 + uTime * 0.012) * 0.5 + 0.5;
          float cirrus = smoothstep(0.69, 1.0, band) * smoothstep(0.08, 0.27, h) * (1.0 - smoothstep(0.32, 0.56, h));
          col = mix(col, vec3(1.0, 0.69, 0.57), cirrus * 0.20);
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    this.sky = new THREE.Mesh(skyGeo, this.skyMat);
    this.sky.renderOrder = -100;
    this.sky.frustumCulled = false;
    scene.add(this.sky);

    const glowTexture = makeGlowTexture(128);
    this.sunHalo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture,
      color: srgb('#ffd08a'),
      transparent: true,
      opacity: 0.66,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      toneMapped: false,
      fog: false
    }));
    this.sunHalo.scale.set(760, 760, 1);
    this.sunHalo.renderOrder = 2;
    scene.add(this.sunHalo);

    this.sunBloom = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture,
      color: srgb('#ff8a4a'),
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      toneMapped: false,
      fog: false
    }));
    this.sunBloom.scale.set(1900, 1900, 1);
    this.sunBloom.renderOrder = 1;
    scene.add(this.sunBloom);

    this.createClouds(scene, glowTexture);

    this.hemi = new THREE.HemisphereLight(srgb('#ffd9bd'), srgb('#5f3027'), 1.08);
    scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(srgb('#ffb26d'), 2.25);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.left = -145;
    this.sun.shadow.camera.right = 145;
    this.sun.shadow.camera.top = 145;
    this.sun.shadow.camera.bottom = -145;
    this.sun.shadow.camera.near = 20;
    this.sun.shadow.camera.far = 720;
    this.sun.shadow.bias = -0.00035;
    this.sun.shadow.normalBias = 0.035;
    scene.add(this.sun);
    scene.add(this.sun.target);

    this.fill = new THREE.DirectionalLight(srgb('#9db9ff'), 0.52);
    scene.add(this.fill);
    scene.add(this.fill.target);
  }

  createClouds(scene, glowTexture) {
    const cloudTexture = makeCloudTexture();
    const rng = makeRng(this.seed * 97 + 404);
    const palette = ['#ffe0ca', '#ffc8b4', '#e2bdd0', '#ffd5b8', '#d5b5cf'];
    for (let i = 0; i < 42; i++) {
      const width = 210 + rng() * 360;
      const material = new THREE.SpriteMaterial({
        map: cloudTexture,
        color: srgb(palette[Math.floor(rng() * palette.length)]),
        transparent: true,
        opacity: 0.28 + rng() * 0.36,
        depthWrite: false,
        depthTest: true,
        fog: true,
        rotation: (rng() - 0.5) * 0.16
      });
      const sprite = new THREE.Sprite(material);
      const x = -1750 + rng() * 3500;
      const z = -2900 + rng() * 3900;
      const y = 235 + rng() * 210;
      sprite.position.set(x, y, z);
      sprite.scale.set(width, width * (0.30 + rng() * 0.15), 1);
      scene.add(sprite);
    }
    // Low glowing banks near the sunset horizon.
    const horizonBanks = [
      [560, 205, -2520, 760, 0.42], [1030, 185, -2380, 620, 0.38],
      [-420, 230, -2680, 690, 0.34], [1450, 250, -2600, 820, 0.32],
      [170, 278, -2860, 540, 0.28]
    ];
    for (const [x, y, z, width, opacity] of horizonBanks) {
      const material = new THREE.SpriteMaterial({
        map: cloudTexture,
        color: srgb('#ffc4a4'),
        transparent: true,
        opacity,
        depthWrite: false,
        depthTest: true,
        fog: true
      });
      const sprite = new THREE.Sprite(material);
      sprite.position.set(x, y, z);
      sprite.scale.set(width, width * 0.25, 1);
      scene.add(sprite);
    }
    // A soft sun-side haze sheet.
    const haze = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture,
      color: srgb('#ff9a5c'),
      transparent: true,
      opacity: 0.13,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false
    }));
    haze.scale.set(2600, 820, 1);
    haze.position.set(850, 200, -2850);
    scene.add(haze);
  }

  update(camera, focus, time) {
    this.sky.position.copy(camera.position);
    this.skyMat.uniforms.uTime.value = time;
    this.sunHalo.position.copy(camera.position).addScaledVector(this.sunDir, 4600);
    this.sunBloom.position.copy(camera.position).addScaledVector(this.sunDir, 4580);
    this.sun.position.copy(focus).addScaledVector(this.sunDir, 310);
    this.sun.target.position.copy(focus);
    this.sun.target.updateMatrixWorld();
    this.fill.position.copy(focus).add(new THREE.Vector3(-this.sunDir.x * 150, 82, -this.sunDir.z * 150 + 45));
    this.fill.target.position.copy(focus);
    this.fill.target.updateMatrixWorld();
  }
}
