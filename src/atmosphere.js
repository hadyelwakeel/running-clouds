import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { createGlowTexture, mulberry32, clamp, lerp, smoothstep } from './utils.js';

/** Builds the sky, golden-hour lighting, environment reflections and cloud layers. */
export function createAtmosphere(scene, renderer, quality) {
  const isLow = quality === 'low';
  const sunDir = new THREE.Vector3(-0.82, 0.2, -0.53).normalize();

  // ——— Physically based sky with volumetric cloud slab (three r188 Sky) ———
  const sky = new Sky();
  sky.scale.setScalar(450000);
  sky.frustumCulled = false;
  const u = sky.material.uniforms;
  u.sunPosition.value.copy(sunDir);
  // Note: the legacy `turbidity` uniform is deprecated in r188 — its effect is folded into mieCoefficient.
  u.rayleigh.value = 3.0;
  u.mieCoefficient.value = 0.006;
  u.mieDirectionalG.value = 0.83;
  u.mieDirectionalGSpread.value = 0.16;
  u.absorptionScale.value = 1.0;
  u.sunSize.value = 1.1;
  u.cloudScale.value = 0.00021;
  u.cloudSpeed.value = 0.000018;
  u.cloudCoverage.value = isLow ? 0.48 : 0.52;
  u.cloudDensity.value = 0.95;
  u.cloudElevation.value = 0.36;
  u.showSunDisc.value = 1;
  scene.add(sky);

  // ——— Environment map baked from a hand-tuned sky gradient ———
  // (Baking the raw HDR sky washed every surface in blue-white light, so the
  // reflection/ambient probe uses controlled colours instead.)
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const envMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uSunDir: { value: sunDir },
        uZenith: { value: new THREE.Color('#5d86c2') },
        uHorizon: { value: new THREE.Color('#f0c19b') },
        uGround: { value: new THREE.Color('#8a7682') },
        uSun: { value: new THREE.Color('#ffd6a2') },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir;
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uGround;
        uniform vec3 uSun;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 col = mix(uHorizon, uZenith, pow(clamp(d.y, 0.0, 1.0), 0.55));
          col = mix(col, uGround, smoothstep(0.0, -0.4, d.y));
          float s = max(dot(d, normalize(uSunDir)), 0.0);
          col += uSun * (pow(s, 5.0) * 0.45 + pow(s, 42.0) * 0.8);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const envGeo = new THREE.SphereGeometry(50, 32, 16);
    envScene.add(new THREE.Mesh(envGeo, envMat));
    const envRT = pmrem.fromScene(envScene, 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.5;
    envMat.dispose();
    envGeo.dispose();
    pmrem.dispose();
  } catch (err) {
    console.warn('Environment bake skipped:', err);
  }

  // ——— Lighting ———
  const hemi = new THREE.HemisphereLight('#a3c4ff', '#d6a077', 0.78);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight('#ffc487', 4.1);
  sun.castShadow = true;
  const shadowSize = isLow ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  const sc = sun.shadow.camera;
  sc.left = -26;
  sc.right = 26;
  sc.top = 26;
  sc.bottom = -26;
  sc.near = 1;
  sc.far = 120;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.045;
  sun.shadow.radius = isLow ? 2 : 3;
  scene.add(sun);
  scene.add(sun.target);

  // Cool sky bounce from the camera side so faces stay readable when backlit.
  const fill = new THREE.DirectionalLight('#9dbcff', 0.45);
  fill.position.set(6, 9, 11);
  scene.add(fill);

  const fogColor = new THREE.Color('#ecc09a');
  scene.fog = new THREE.FogExp2(fogColor, 0.0017);

  // ——— Soft sun halo sprite (cheap, no post-processing required) ———
  const glowTex = createGlowTexture(128);
  const sunHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: '#ffd7a1',
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    }),
  );
  sunHalo.scale.setScalar(260);
  scene.add(sunHalo);

  // ——— Rolling sea of clouds far below the islands ———
  const cloudSeaMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uShadow: { value: new THREE.Color('#6d7fae') },
      uLit: { value: new THREE.Color('#fff3e3') },
      uWarm: { value: new THREE.Color('#ffc690') },
      uHorizon: { value: fogColor.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uShadow;
      uniform vec3 uLit;
      uniform vec3 uWarm;
      uniform vec3 uHorizon;
      varying vec3 vWorldPos;

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 5; i++) {
          v += a * noise(p);
          p = rot * p * 2.03 + 17.1;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 p = vWorldPos.xz * 0.0042;
        vec2 drift = vec2(uTime * 0.006, uTime * 0.0025);
        float base = fbm(p + drift + fbm(p * 0.65 - drift * 0.6) * 0.9);
        float billow = fbm(p * 3.3 - drift * 1.4 + base * 1.7);
        float density = smoothstep(0.34, 0.78, base + billow * 0.22);
        float tops = smoothstep(0.45, 0.95, billow + base * 0.45);

        vec3 col = mix(uShadow, uLit, clamp(density * 0.85 + tops * 0.35, 0.0, 1.0));
        col = mix(col, uWarm, tops * 0.34 * smoothstep(0.35, 0.9, base));

        // fade to the horizon haze
        vec3 toFrag = vWorldPos - cameraPosition;
        float dist = length(toFrag);
        float fogF = 1.0 - exp(-pow(dist * 0.00155, 2.0));
        col = mix(col, uHorizon, clamp(fogF, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    depthWrite: false,
  });
  const cloudSea = new THREE.Mesh(new THREE.PlaneGeometry(2800, 2800, 1, 1), cloudSeaMat);
  cloudSea.rotation.x = -Math.PI / 2;
  cloudSea.position.y = -27;
  cloudSea.renderOrder = -5;
  cloudSea.frustumCulled = false;
  scene.add(cloudSea);

  // ——— Hand-painted billboard cumulus banks for parallax and scale ———
  const cloudTextures = [0, 1, 2, 3].map((i) => createCloudTexture(101 + i * 37));
  const cloudBanks = [];
  const rand = mulberry32(9317);
  const bankCount = isLow ? 20 : 30;
  for (let i = 0; i < bankCount; i++) {
    const mat = new THREE.SpriteMaterial({
      map: cloudTextures[Math.floor(rand() * cloudTextures.length)],
      transparent: true,
      opacity: lerp(0.68, 0.94, rand()),
      depthWrite: false,
      fog: true,
      color: '#fff9f1',
    });
    const sprite = new THREE.Sprite(mat);
    const side = rand() < 0.5 ? -1 : 1;
    const width = lerp(34, 92, rand());
    sprite.scale.set(width, width * 0.5, 1);
    sprite.position.set(
      side * lerp(18, 175, Math.pow(rand(), 0.85)),
      lerp(-17, 26, rand()) - (rand() < 0.55 ? 8 : 0),
      lerp(40, -760, rand()),
    );
    sprite.userData.speed = lerp(0.35, 1.05, rand()) * (rand() < 0.5 ? -1 : 1);
    sprite.userData.baseY = sprite.position.y;
    sprite.userData.phase = rand() * Math.PI * 2;
    scene.add(sprite);
    cloudBanks.push(sprite);
  }

  const _tmp = new THREE.Vector3();

  function setBackdrop(active) {
    sky.visible = !active;
    sunHalo.visible = !active;
    cloudSea.visible = !active;
    for (const sprite of cloudBanks) sprite.visible = !active;
  }

  function update(dt, elapsed, camera, focusPos) {
    u.time.value = elapsed;
    cloudSeaMat.uniforms.uTime.value = elapsed;

    // Keep the dome and the far cloud sea centered on the camera.
    sky.position.copy(camera.position);
    cloudSea.position.x = camera.position.x;
    cloudSea.position.z = camera.position.z;
    _tmp.copy(camera.position).addScaledVector(sunDir, 900);
    sunHalo.position.copy(_tmp);

    // Move the shadow frustum with the runner.
    sun.target.position.set(focusPos.x, focusPos.y + 0.2, focusPos.z);
    sun.position.copy(sun.target.position).addScaledVector(sunDir, 62);
    sun.target.updateMatrixWorld();

    // Shift the cool fill light from the camera side as well.
    fill.position.set(focusPos.x + 7, focusPos.y + 10, focusPos.z + 12);
    fill.target.position.set(focusPos.x, focusPos.y + 1, focusPos.z);
    fill.target.updateMatrixWorld();

    for (const sprite of cloudBanks) {
      sprite.position.x += sprite.userData.speed * dt;
      if (sprite.position.x > 195) sprite.position.x = -195;
      if (sprite.position.x < -195) sprite.position.x = 195;
      sprite.position.y = sprite.userData.baseY + Math.sin(elapsed * 0.11 + sprite.userData.phase) * 0.9;
    }
  }

  return { sky, sun, sunDir, hemi, fill, update, setBackdrop, glowTex };
}

/** Procedural painted cumulus sprite: soft billows lit from above by warm sun. */
function createCloudTexture(seed) {
  const rand = mulberry32(seed);
  const W = 256;
  const H = 128;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(W, H);

  const lobes = [];
  const lobeCount = 9 + Math.floor(rand() * 4);
  for (let i = 0; i < lobeCount; i++) {
    const t = i / (lobeCount - 1);
    const central = 1 - Math.abs(t - 0.5) * 2;
    lobes.push({
      x: 0.5 + (t - 0.5) * 0.64 + (rand() - 0.5) * 0.05,
      y: 0.58 - central * (0.08 + rand() * 0.08) + (rand() - 0.5) * 0.05,
      rx: 0.055 + rand() * 0.045 + central * 0.035,
      ry: 0.09 + rand() * 0.07 + central * 0.1,
    });
  }
  // A few small crown turrets.
  for (let i = 0; i < 4; i++) {
    lobes.push({
      x: 0.35 + rand() * 0.3,
      y: 0.36 + rand() * 0.1,
      rx: 0.055 + rand() * 0.035,
      ry: 0.07 + rand() * 0.04,
    });
  }

  // Value noise helper for edge break-up (32×32 periodic lattice).
  const lattice = new Float32Array(32 * 32);
  for (let i = 0; i < lattice.length; i++) lattice[i] = rand();
  const vnoise = (x, y, period) => {
    const fx = (x / 32) * period;
    const fy = (y / 32) * period;
    const x0 = Math.floor(fx) % 32;
    const y0 = Math.floor(fy) % 32;
    const x1 = (x0 + 1) % 32;
    const y1 = (y0 + 1) % 32;
    const tx = fx - Math.floor(fx);
    const ty = fy - Math.floor(fy);
    const ux = tx * tx * (3 - 2 * tx);
    const uy = ty * ty * (3 - 2 * ty);
    const v = (ix, iy) => lattice[((iy + 32) % 32) * 32 + ((ix + 32) % 32)];
    return lerp(lerp(v(x0, y0), v(x1, y0), ux), lerp(v(x0, y1), v(x1, y1), ux), uy);
  };

  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      const nx = (px + 0.5) / W;
      const ny = (py + 0.5) / H;
      const aspect = W / H;

      let n = 0;
      let height = 0;
      for (const lobe of lobes) {
        const dx = (nx - lobe.x) * aspect;
        const dy = ny - lobe.y;
        const d = Math.sqrt((dx / (aspect * lobe.rx * 2.05)) ** 2 + (dy / (lobe.ry * 2.05)) ** 2);
        const f = 1 - d;
        if (f > 0) {
          n += f * f * (0.65 + lobe.ry * 2.2);
          height += f * (lobe.y - ny + lobe.ry);
        }
      }

      const edgeNoise = vnoise(px, py, 8) * 0.55 + vnoise(px * 2, py * 2, 16) * 0.3 + vnoise(px * 4, py * 4, 32) * 0.15;
      const density = n * 1.25 + (edgeNoise - 0.5) * 0.55;
      let alpha = smoothstep(0.2, 0.62, density);
      alpha *= smoothstep(0.0, 0.07, nx) * smoothstep(1.0, 0.93, nx);
      alpha *= smoothstep(0.03, 0.13, ny) * smoothstep(0.99, 0.84, ny);

      // Warm sunlit crown, lavender-blue cool belly.
      const innerNoise = vnoise(px * 3, py * 3, 32);
      const shade = clamp(0.62 + (0.68 - ny) * 1.05 + height * 1.9 + (innerNoise - 0.5) * 0.38, 0, 1);
      const belly = clamp((ny - 0.55) * 1.7 + (0.45 - density) * 0.6, 0, 1);

      const litR = 1.0, litG = 0.975, litB = 0.94;
      const shadeR = 0.57, shadeG = 0.64, shadeB = 0.8;
      const warm = clamp((0.55 - ny) * 1.4 + shade * 0.25, 0, 1) * 0.62;

      let r = lerp(shadeR, litR, shade);
      let g = lerp(shadeG, litG, shade);
      let b = lerp(shadeB, litB, shade);
      r = lerp(r, 1.0, warm);
      g = lerp(g, 0.84, warm);
      b = lerp(b, 0.69, warm);
      // extra cool tint deep in the belly
      r = lerp(r, 0.48, belly * 0.34);
      g = lerp(g, 0.57, belly * 0.34);
      b = lerp(b, 0.78, belly * 0.34);

      const idx = (py * W + px) * 4;
      img.data[idx] = Math.round(clamp(r, 0, 1) * 255);
      img.data[idx + 1] = Math.round(clamp(g, 0, 1) * 255);
      img.data[idx + 2] = Math.round(clamp(b, 0, 1) * 255);
      img.data[idx + 3] = Math.round(clamp(alpha, 0, 1) * 255);
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
