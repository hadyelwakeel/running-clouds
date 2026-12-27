// RealisticRiverWaves.js — موج نهر واقعي خفيف لـ Three.js (WebGL2)
// Gerstner waves (7 موجات) + Fresnel + لمعة شمس + رغوة قمم وشط + Wake ورا القارب
// نفس معادلة الموج شغالة CPU (heightAt) عشان القارب يطفو على نفس الموجة بالظبط.
//
// الاستخدام:
//   import { createRealisticRiverWaves, applyBoatBuoyancy } from './RealisticRiverWaves.js';
//   const water = createRealisticRiverWaves(THREE, { width: 26, length: 220 });
//   scene.add(water.mesh);
//   // كل فريم:
//   water.update(elapsedSeconds, boatGroup.position, flowOffset);
//   applyBoatBuoyancy(water, boatGroup, elapsedSeconds, flowOffset, delta);
//
// flowOffset: المسافة اللي القارب مشيها (متر) — بيخلي الموج يعدي جنب القارب
// حتى لو القارب ثابت في مكانه والدنيا هي اللي بتتحرك (زي Running Clouds).

// طول الموجة (متر)، الارتفاع (متر)، الاتجاه (راديان، 0 = مع اتجاه الجريان -Z)، الحدة Q
// موج بطيء وقوي وباين: أطوال كبيرة وارتفاع إجمالي حوالي ±0.52 متر
export const WAVE_SPECTRUM = [
  { length: 26.0, amplitude: 0.170, direction:  0.08, steepness: 0.62 },
  { length: 16.0, amplitude: 0.130, direction: -0.18, steepness: 0.66 },
  { length: 10.5, amplitude: 0.095, direction:  0.30, steepness: 0.70 },
  { length:  6.8, amplitude: 0.060, direction: -0.42, steepness: 0.74 },
  { length:  4.4, amplitude: 0.036, direction:  0.55, steepness: 0.76 },
  { length:  2.8, amplitude: 0.020, direction: -0.72, steepness: 0.78 },
  { length:  1.8, amplitude: 0.011, direction:  0.95, steepness: 0.80 },
];
export const WAVE_SPEED_SCALE = 0.42; // أبطأ من الطبيعي عشان الحركة تبقى هادية
export const WAVE_FLOW_SCALE = 0.55;  // الموج يعدي جنب القارب ببطء

const GRAVITY = 9.81;

function prepareWaves(spectrum, amplitudeScale) {
  return spectrum.map((w) => {
    const k = (Math.PI * 2) / w.length;
    // اتجاه الجريان الأساسي -Z، والانحراف حوالينه
    const dx = Math.sin(w.direction);
    const dz = -Math.cos(w.direction);
    return {
      ...w,
      amplitude: w.amplitude * amplitudeScale,
      k,
      dx,
      dz,
      omega: Math.sqrt(GRAVITY * k) * WAVE_SPEED_SCALE, // سرعة بطيئة وهادية
      q: w.steepness / (k * w.amplitude * amplitudeScale * spectrum.length),
    };
  });
}

// ارتفاع المية عند نقطة (نفس اللي الشيدر بيرسمه)
export function waveHeightAt(waves, x, z, time) {
  let y = 0;
  for (const w of waves) {
    const phase = w.k * (w.dx * x + w.dz * z) - w.omega * time;
    y += w.amplitude * Math.sin(phase);
  }
  return y;
}

const VERT = /* glsl */ `
  uniform float uTime;
  uniform float uFlow;        // متر الجريان المتراكم (flowOffset)
  uniform vec4 uWavesA[7];    // k, amplitude, dx, dz
  uniform vec2 uWavesB[7];    // omega, q
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vCrest;       // 0..1 قرب القمة (للرغوة)
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec3 p = position;
    // الموج بيتحسب في إحداثيات "عالم النهر": z بيتحرك مع الجريان
    vec2 xz = vec2(p.x, p.z - uFlow);
    float y = 0.0;
    vec2 grad = vec2(0.0);
    vec2 horiz = vec2(0.0);
    float crest = 0.0;
    for (int i = 0; i < 7; i++) {
      float k = uWavesA[i].x;
      float a = uWavesA[i].y;
      vec2 d = uWavesA[i].zw;
      float omega = uWavesB[i].x;
      float q = uWavesB[i].y;
      float phase = k * dot(d, xz) - omega * uTime;
      float s = sin(phase);
      float c = cos(phase);
      y += a * s;
      grad += d * (k * a * c);
      horiz += d * (q * a * c);          // إزاحة أفقية = قمم حادة وقيعان واسعة
      crest += (s * 0.5 + 0.5) * a;
    }
    p.x += horiz.x;
    p.z += horiz.y;
    p.y += y;
    vCrest = crest / ${'TOTAL_AMP'};
    vNormal = normalize(vec3(-grad.x, 1.0, -grad.y));
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uFlow;
  uniform vec3 uDeepColor;
  uniform vec3 uShallowColor;
  uniform vec3 uSkyColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec2 uBoatPos;      // xz القارب في عالم المشهد
  uniform float uBoatSpeed;   // 0..1 قوة الـ wake
  uniform float uHalfWidth;   // نص عرض النهر بالمتر
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vCrest;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    return noise(p) * 0.55 + noise(p * 2.13) * 0.28 + noise(p * 4.41) * 0.17;
  }

  void main() {
    vec2 flowPos = vec2(vWorldPos.x, vWorldPos.z - uFlow);

    // تفاصيل صغيرة (ripples) فوق الموج الكبير — طبقتين بيتحركوا عكس بعض شوية
    float e = 0.14;
    vec2 nUv1 = flowPos * 1.35 + vec2(uTime * 0.22, -uTime * 0.45);
    vec2 nUv2 = flowPos * 3.10 + vec2(-uTime * 0.34, -uTime * 0.75);
    float hC = fbm(nUv1) + fbm(nUv2) * 0.6;
    float hX = fbm(nUv1 + vec2(e, 0.0)) + fbm(nUv2 + vec2(e, 0.0)) * 0.6;
    float hZ = fbm(nUv1 + vec2(0.0, e)) + fbm(nUv2 + vec2(0.0, e)) * 0.6;
    vec3 n = normalize(vNormal + vec3(-(hX - hC) * 0.85, 0.0, -(hZ - hC) * 0.85));

    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.0);
    fresnel = mix(0.04, 1.0, fresnel);

    // عمق تقريبي: غامق في النص، فاتح عند الشط
    float edge = 1.0 - smoothstep(0.55, 1.0, abs(vWorldPos.x) / uHalfWidth);
    vec3 waterCol = mix(uShallowColor, uDeepColor, edge);

    vec3 col = mix(waterCol, uSkyColor, fresnel * 0.72);

    // لمعة الشمس على الموج
    vec3 hv = normalize(viewDir + uSunDir);
    float spec = pow(max(dot(n, hv), 0.0), 340.0);
    float glitter = smoothstep(0.72, 0.98, noise(flowPos * 14.0 + uTime * 0.8));
    col += uSunColor * (spec * 1.6 + spec * glitter * 2.4);

    // رغوة القمم: بس على أعلى الموج ومتقطعة بنويز (مش نقط بيضا مرسومة)
    float foamNoise = fbm(flowPos * 2.6 + vec2(0.0, -uTime * 0.35));
    float crestFoam = smoothstep(0.66, 0.92, vCrest + (foamNoise - 0.5) * 0.16);

    // رغوة الشط: شريط بيتحرك رايح جاي عند الضفة
    float shoreDist = 1.0 - abs(vWorldPos.x) / uHalfWidth;   // 0 عند الشط
    float lap = sin(uTime * 0.65 - shoreDist * 26.0 + foamNoise * 5.0) * 0.5 + 0.5;
    float shoreFoam = (1.0 - smoothstep(0.0, 0.10, shoreDist)) * smoothstep(0.35, 0.85, lap + foamNoise * 0.35);

    // Wake ورا القارب: حرف V + رغوة حوالين جسم القارب
    vec2 rel = vWorldPos.xz - uBoatPos;      // القارب ماشي -Z، الـ wake وراه +Z
    float behind = rel.y;
    float wakeHalf = 0.55 + behind * 0.30;
    float vArm = 1.0 - smoothstep(0.0, 0.34, abs(abs(rel.x) - wakeHalf));
    float wakeFade = smoothstep(0.0, 1.2, behind) * (1.0 - smoothstep(4.0, 17.0, behind));
    float wakeNoise = fbm(vec2(rel.x * 3.0, rel.y * 1.4 - uTime * 1.1));
    float wake = vArm * wakeFade * smoothstep(0.32, 0.8, wakeNoise + wakeFade * 0.25);
    float hull = (1.0 - smoothstep(0.55, 1.35, length(rel * vec2(1.0, 0.55))))
               * smoothstep(0.45, 0.85, wakeNoise + 0.3);
    float boatFoam = clamp(wake + hull * 0.8, 0.0, 1.0) * uBoatSpeed;

    float foam = clamp(crestFoam * 0.75 + shoreFoam * 0.9 + boatFoam, 0.0, 1.0);
    col = mix(col, vec3(0.96, 0.99, 1.0), foam * 0.88);

    // ضباب خفيف مع البعد عشان آخر النهر ما يقطعش فجأة
    float dist = length(cameraPosition - vWorldPos);
    col = mix(col, uSkyColor, smoothstep(70.0, 210.0, dist) * 0.55);

    gl_FragColor = vec4(col, 0.94);
  }
`;

export function createRealisticRiverWaves(THREE, options = {}) {
  const {
    width = 26,            // عرض النهر بالمتر
    length = 240,          // طول قطعة المية بالمتر
    quality = 'high',      // 'high' | 'medium' | 'low' (للموبايل)
    amplitudeScale = 1.0,  // كبّر/صغّر ارتفاع الموج
    deepColor = 0x0b4a63,
    shallowColor = 0x2e8fa3,
    skyColor = 0xbfe3ee,
    sunDirection = new THREE.Vector3(-0.45, 0.75, -0.35).normalize(),
    sunColor = 0xfff2d8,
  } = options;

  const waves = prepareWaves(WAVE_SPECTRUM, amplitudeScale);
  const totalAmp = waves.reduce((s, w) => s + w.amplitude, 0);

  const seg = quality === 'high' ? [110, 300] : quality === 'medium' ? [72, 200] : [44, 120];
  const geometry = new THREE.PlaneGeometry(width, length, seg[0], seg[1]);
  geometry.rotateX(-Math.PI / 2);

  const uniforms = {
    uTime: { value: 0 },
    uFlow: { value: 0 },
    uWavesA: { value: waves.map((w) => new THREE.Vector4(w.k, w.amplitude, w.dx, w.dz)) },
    uWavesB: { value: waves.map((w) => new THREE.Vector2(w.omega, w.q)) },
    uDeepColor: { value: new THREE.Color(deepColor) },
    uShallowColor: { value: new THREE.Color(shallowColor) },
    uSkyColor: { value: new THREE.Color(skyColor) },
    uSunDir: { value: sunDirection },
    uSunColor: { value: new THREE.Color(sunColor) },
    uBoatPos: { value: new THREE.Vector2(0, 0) },
    uBoatSpeed: { value: 1 },
    uHalfWidth: { value: width / 2 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT.replace('TOTAL_AMP', totalAmp.toFixed(5)),
    fragmentShader: FRAG,
    transparent: true,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;

  return {
    mesh,
    waves,
    // time بالثواني، boatPos = boat.position، flowOffset = متر الجريان
    update(time, boatPos, flowOffset = 0, boatSpeed01 = 1) {
      uniforms.uTime.value = time;
      uniforms.uFlow.value = flowOffset * WAVE_FLOW_SCALE;
      if (boatPos) uniforms.uBoatPos.value.set(boatPos.x, boatPos.z);
      uniforms.uBoatSpeed.value = boatSpeed01;
    },
    heightAt(x, z, time, flowOffset = 0) {
      return waveHeightAt(waves, x, z - flowOffset * WAVE_FLOW_SCALE, time);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

// بيطفّي القارب على نفس الموجة: يطلع وينزل ويميل pitch/roll بنعومة
// boat = الـ Group الخارجي للقارب (مش اللي جواه دوران 90 درجة)
// baseY = ارتفاع القارب الطبيعي على مية هادية (خط المية بتاعه)
export function applyBoatBuoyancy(water, boat, time, flowOffset, delta, baseY = 0) {
  const p = boat.position;
  const bow = water.heightAt(p.x, p.z - 1.5, time, flowOffset);
  const stern = water.heightAt(p.x, p.z + 1.5, time, flowOffset);
  const port = water.heightAt(p.x - 0.8, p.z, time, flowOffset);
  const star = water.heightAt(p.x + 0.8, p.z, time, flowOffset);
  const targetY = baseY + (bow + stern + port + star) / 4;
  const targetPitch = Math.atan2(stern - bow, 3.0) * 0.9;
  const targetRoll = Math.atan2(star - port, 1.6) * 0.9;
  const s = Math.min(1, delta * 2.2); // تنعيم — مفيش نط ولا اهتزاز
  p.y += (targetY - p.y) * s;
  boat.rotation.x += (targetPitch - boat.rotation.x) * s;
  boat.rotation.z += (targetRoll - boat.rotation.z) * s;
}
