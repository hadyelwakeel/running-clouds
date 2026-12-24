import { storageGet, storageSet } from './utils.js';

/** Tiny procedural soundscape + optional map music track. */
export function createAudio() {
  let ctx = null;
  let master = null;
  let ambienceGain = null;
  let ambienceStarted = false;
  let muted = storageGet('rc_muted', '0') === '1';

  // Optional looping background music (per-map).
  let music = null;
  let musicSrc = '';
  let musicBaseVolume = 0.45;
  let musicWanted = false;

  // Optional looping ambience layer (e.g. birds) mixed with map music.
  let ambienceTrack = null;
  let ambienceSrc = '';
  let ambienceBaseVolume = 0.22;
  let ambienceWanted = false;

  // Optional low-level multi-track music mix (Giza): looping layers, soft crossfades.
  let mixLayers = [];
  let mixWanted = false;
  let mixVolumeScale = 1;
  let mixStep = 0;
  let mixTickTimer = null;
  let mixRotateTimer = null;
  let paused = false;
  const MIX_EMPHASIS = [
    [1.0, 0.55, 0.22], // melody forward, drums & keep underneath
    [0.72, 1.0, 0.30], // war drums forward
    [0.68, 0.46, 1.0], // forgotten-keep forward
  ];
  const MIX_FADE_RATE = 0.14; // per 120ms tick => ~1.5s smooth crossfade
  const MIX_STEP_MS = 13000;
  const MIX_TICK_MS = 120;
  // Per-context weight pattern. Defaults to Giza's rotating emphasis; maps that
  // want a fixed blend pass their own pattern with rotateMs: 0.
  let mixPattern = MIX_EMPHASIS;
  let mixRotateMs = MIX_STEP_MS;

  // Looping run SFX (footsteps).
  let runLoop = null;
  let runLoopSrc = '';
  let runLoopWanted = false;
  let runLoopVolume = 0.35;

  function setRunLoop(src, opts = {}) {
    runLoopSrc = src || '';
    runLoopVolume = typeof opts.volume === 'number' ? opts.volume : 0.35;
    if (!runLoopSrc) { stopRunLoop(); return; }
    if (!runLoop) { runLoop = new Audio(); runLoop.preload = 'auto'; }
    const abs = new URL(runLoopSrc, window.location.href).href;
    if (runLoop.src !== abs) runLoop.src = runLoopSrc;
    runLoop.loop = true;
    runLoop.volume = runLoopVolume;
    runLoop.muted = muted;
  }
  function startRunLoop() {
    if (!runLoop || !runLoopSrc) return;
    runLoopWanted = true;
    runLoop.muted = muted;
    runLoop.volume = runLoopVolume;
    const p = runLoop.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  }
  function stopRunLoop() {
    if (!runLoop) { runLoopWanted = false; return; }
    runLoopWanted = false;
    runLoop.pause();
    try { runLoop.currentTime = 0; } catch {}
  }

  // One-shot SFX clips (mp3).
  const sfxCache = new Map();
  function playSfx(src, { volume = 0.8 } = {}) {
    if (!src) return;
    ensure();
    try {
      let base = sfxCache.get(src);
      if (!base) {
        base = new Audio(src);
        base.preload = 'auto';
        sfxCache.set(src, base);
      }
      const inst = base.cloneNode();
      inst.volume = volume;
      inst.muted = muted;
      const p = inst.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {}
  }
  function playTrackedSfx(src, { volume = 0.8 } = {}) {
    if (!src) return null;
    ensure();
    try {
      let base = sfxCache.get(src);
      if (!base) {
        base = new Audio(src);
        base.preload = 'auto';
        sfxCache.set(src, base);
      }
      const inst = base.cloneNode();
      inst.volume = Math.max(0, Math.min(1, volume));
      inst.muted = muted;
      const p = inst.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
      return inst;
    } catch {
      return null;
    }
  }

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
    } catch {
      return null;
    }
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.72;
    master.connect(ctx.destination);
    return ctx;
  }

  function now() {
    return ctx ? ctx.currentTime : 0;
  }

  function tone({ freq, to, type = 'sine', dur = 0.2, gain = 0.08, delay = 0, attack = 0.008, curve = 'exp', pan = 0 }) {
    if (!ctx || muted) return;
    const t0 = now() + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (to && to !== freq) {
      if (curve === 'exp') osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
      else osc.frequency.linearRampToValueAtTime(to, t0 + dur);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let last = g;
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p);
      last = p;
    }
    osc.connect(g);
    last.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  function noiseBurst({ dur = 0.2, gain = 0.05, freq = 1200, q = 0.7, type = 'bandpass', delay = 0 }) {
    if (!ctx || muted) return;
    const t0 = now() + delay;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(t0);
  }

  function startAmbient() {
    if (!ensure() || ambienceStarted) return;
    ambienceStarted = true;

    ambienceGain = ctx.createGain();
    ambienceGain.gain.value = 0.0001;
    ambienceGain.connect(master);
    ambienceGain.gain.exponentialRampToValueAtTime(0.6, now() + 2.5);

    // Wind: two layers of filtered noise with a slow breathing LFO.
    const windBuffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const wd = windBuffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < wd.length; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.985 + white * 0.015;
      wd[i] = white * 0.35 + last * 1.8;
    }

    const wind = ctx.createBufferSource();
    wind.buffer = windBuffer;
    wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 420;
    windFilter.Q.value = 0.45;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.1;
    wind.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(ambienceGain);
    wind.start();

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.09;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.045;
    lfo.connect(lfoGain);
    lfoGain.connect(windGain.gain);
    lfo.start();

    const air = ctx.createBufferSource();
    air.buffer = windBuffer;
    air.loop = true;
    air.playbackRate.value = 1.7;
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'highpass';
    airFilter.frequency.value = 1800;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.018;
    air.connect(airFilter);
    airFilter.connect(airGain);
    airGain.connect(ambienceGain);
    air.start();

    // Warm D-major pad drifting underneath.
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 780;
    padFilter.Q.value = 0.4;
    const padGain = ctx.createGain();
    padGain.gain.value = 0.6;
    padFilter.connect(padGain);
    padGain.connect(ambienceGain);

    const chord = [
      [73.42, 0.032],
      [110.0, 0.028],
      [185.0, 0.022],
      [220.0, 0.018],
      [277.18, 0.014],
      [329.63, 0.011],
    ];
    chord.forEach(([freq, level], i) => {
      const osc = ctx.createOscillator();
      osc.type = i < 2 ? 'sine' : 'triangle';
      osc.frequency.value = freq;
      osc.detune.value = (i % 2 ? 1 : -1) * 4;
      const g = ctx.createGain();
      g.gain.value = level;
      const swell = ctx.createOscillator();
      swell.frequency.value = 0.05 + i * 0.013;
      const swellGain = ctx.createGain();
      swellGain.gain.value = level * 0.45;
      swell.connect(swellGain);
      swellGain.connect(g.gain);
      osc.connect(g);
      g.connect(padFilter);
      osc.start();
      swell.start();
    });
  }

  function syncMusic() {
    if (!music) return;
    music.muted = muted;
    music.volume = musicBaseVolume;
    if (musicWanted) {
      const p = music.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  }

  // ————————————————————————— Multi-track music mix —————————————————————————
  function applyMixTargets() {
    const weights = mixPattern[mixStep % mixPattern.length] || [];
    mixLayers.forEach((layer, i) => {
      layer.target = Math.max(0, Math.min(1, layer.base * weights[i % weights.length] * mixVolumeScale));
      layer.el.muted = muted;
    });
  }

  function clearMixTimer() {
    if (mixTickTimer !== null) { clearInterval(mixTickTimer); mixTickTimer = null; }
    if (mixRotateTimer !== null) { clearInterval(mixRotateTimer); mixRotateTimer = null; }
  }

  function startMixRotateTimer() {
    if (mixRotateTimer !== null) { clearInterval(mixRotateTimer); mixRotateTimer = null; }
    if (mixRotateMs <= 0 || mixPattern.length <= 1) return;
    mixRotateTimer = setInterval(() => {
      mixStep = (mixStep + 1) % mixPattern.length;
      applyMixTargets();
    }, mixRotateMs);
  }

  function mixTick() {
    for (const layer of mixLayers) {
      const next = layer.el.volume + (layer.target - layer.el.volume) * MIX_FADE_RATE;
      layer.el.volume = Math.abs(next - layer.target) < 0.002 ? layer.target : next;
      layer.el.muted = muted;
    }
  }

  function startMix() {
    if (!mixLayers.length || paused) return;
    mixWanted = true;
    applyMixTargets();
    for (const layer of mixLayers) {
      layer.el.loop = true;
      layer.el.muted = muted;
      const p = layer.el.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
    clearMixTimer();
    mixTickTimer = setInterval(mixTick, MIX_TICK_MS);
    startMixRotateTimer();
  }

  function pauseMix() {
    mixWanted = false;
    clearMixTimer();
    for (const layer of mixLayers) layer.el.pause();
  }

  function stopMix() {
    pauseMix();
    for (const layer of mixLayers) {
      try { layer.el.currentTime = 0; } catch {}
      layer.el.volume = 0;
      layer.target = 0;
    }
    mixStep = 0;
  }

  function clearMusicMix() {
    stopMix();
    mixLayers = [];
    mixPattern = MIX_EMPHASIS;
    mixRotateMs = MIX_STEP_MS;
    mixStep = 0;
  }

  function setMusicMix(tracks, opts = {}) {
    if (!Array.isArray(tracks) || !tracks.length) {
      clearMusicMix();
      return;
    }
    mixVolumeScale = typeof opts.volume === 'number' ? Math.max(0, Math.min(1, opts.volume)) : 1;
    mixPattern = Array.isArray(opts.pattern) && opts.pattern.length ? opts.pattern : MIX_EMPHASIS;
    mixRotateMs = typeof opts.rotateMs === 'number' ? opts.rotateMs : MIX_STEP_MS;
    const old = mixLayers;
    const next = [];
    for (let i = 0; i < tracks.length; i++) {
      const t = tracks[i];
      if (!t || !t.src) continue;
      let layer = old.find((l) => l.src === t.src);
      if (!layer) {
        const el = new Audio();
        el.preload = 'auto';
        el.crossOrigin = 'anonymous';
        el.src = t.src;
        el.loop = true;
        el.volume = 0;
        el.muted = muted;
        layer = { el, src: t.src, base: 0, target: 0 };
      }
      layer.base = typeof t.volume === 'number' ? Math.max(0, Math.min(1, t.volume)) : 0.2;
      next.push(layer);
    }
    for (const layer of old) {
      if (!next.includes(layer)) {
        layer.el.pause();
        layer.el.volume = 0;
      }
    }
    mixLayers = next;
    mixStep = 0;
    applyMixTargets();
    // Avoid doubling with the legacy single-track music element.
    if (music) { music.pause(); musicWanted = false; }
    if (mixWanted) startMix();
  }

  function setMixVolume(volume) {
    mixVolumeScale = typeof volume === 'number' ? Math.max(0, Math.min(1, volume)) : 1;
    applyMixTargets();
    if (mixTickTimer === null && mixWanted && !paused) mixTickTimer = setInterval(mixTick, MIX_TICK_MS);
  }

  function syncAmbienceTrack() {
    if (!ambienceTrack) return;
    ambienceTrack.muted = muted;
    ambienceTrack.volume = ambienceBaseVolume;
    if (ambienceWanted) {
      const p = ambienceTrack.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  }

  function setMusic(src, opts = {}) {
    const next = src || '';
    const vol = typeof opts.volume === 'number' ? opts.volume : 0.45;
    const loop = opts.loop !== false;
    musicBaseVolume = vol;
    clearMusicMix();
    if (!next) {
      stopMusic();
      musicSrc = '';
      return;
    }
    if (!music) {
      music = new Audio();
      music.preload = 'auto';
      music.crossOrigin = 'anonymous';
    }
    const abs = new URL(next, window.location.href).href;
    if (music.src !== abs) {
      music.src = next;
    }
    music.loop = loop;
    music.volume = musicBaseVolume;
    music.muted = muted;
    musicSrc = next;
  }

  function playMusic() {
    if (mixLayers.length) { startMix(); return; }
    if (!music || !musicSrc) return;
    musicWanted = true;
    syncMusic();
  }

  function pauseMusic() {
    if (mixLayers.length) pauseMix();
    if (!music) return;
    musicWanted = false;
    music.pause();
  }

  function stopMusic() {
    stopMix();
    if (!music) return;
    musicWanted = false;
    music.pause();
    try { music.currentTime = 0; } catch {}
  }

  function setAmbienceTrack(src, opts = {}) {
    const next = src || '';
    const vol = typeof opts.volume === 'number' ? opts.volume : 0.22;
    const loop = opts.loop !== false;
    ambienceBaseVolume = vol;
    if (!next) {
      stopAmbienceTrack();
      ambienceSrc = '';
      return;
    }
    if (!ambienceTrack) {
      ambienceTrack = new Audio();
      ambienceTrack.preload = 'auto';
      ambienceTrack.crossOrigin = 'anonymous';
    }
    const abs = new URL(next, window.location.href).href;
    if (ambienceTrack.src !== abs) {
      ambienceTrack.src = next;
    }
    ambienceTrack.loop = loop;
    ambienceTrack.volume = ambienceBaseVolume;
    ambienceTrack.muted = muted;
    ambienceSrc = next;
  }

  function playAmbienceTrack() {
    if (!ambienceTrack || !ambienceSrc) return;
    ambienceWanted = true;
    syncAmbienceTrack();
  }

  function pauseAmbienceTrack() {
    if (!ambienceTrack) return;
    ambienceWanted = false;
    ambienceTrack.pause();
  }

  function stopAmbienceTrack() {
    if (!ambienceTrack) return;
    ambienceWanted = false;
    ambienceTrack.pause();
    try { ambienceTrack.currentTime = 0; } catch {}
  }

  function setPaused(isNowPaused) {
    paused = !!isNowPaused;
    if (mixLayers.length) {
      if (paused) clearMixTimer();
      for (const layer of mixLayers) {
        if (paused) layer.el.pause();
        else if (mixWanted) {
          layer.el.muted = muted;
          const p = layer.el.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      }
      if (!paused && mixWanted && mixTickTimer === null) {
        mixTickTimer = setInterval(mixTick, MIX_TICK_MS);
        startMixRotateTimer();
      }
    }
    if (ctx && ambienceGain) {
      const t = now();
      ambienceGain.gain.cancelScheduledValues(t);
      ambienceGain.gain.setTargetAtTime(paused ? 0.0001 : 0.6, t, 0.25);
    }
    if (music) {
      if (paused) music.pause();
      else if (musicWanted) syncMusic();
    }
    if (ambienceTrack) {
      if (paused) ambienceTrack.pause();
      else if (ambienceWanted) syncAmbienceTrack();
    }
    if (runLoop) {
      if (paused) runLoop.pause();
      else if (runLoopWanted) { const p = runLoop.play(); if (p && p.catch) p.catch(() => {}); }
    }
  }

  function setMuted(value) {
    muted = !!value;
    storageSet('rc_muted', muted ? '1' : '0');
    if (ctx && master) {
      master.gain.cancelScheduledValues(now());
      master.gain.setTargetAtTime(muted ? 0 : 0.72, now(), 0.05);
    }
    ensure();
    if (music) music.muted = muted;
    for (const layer of mixLayers) layer.el.muted = muted;
    if (ambienceTrack) ambienceTrack.muted = muted;
    if (runLoop) runLoop.muted = muted;
    return muted;
  }

  function toggleMuted() {
    return setMuted(!muted);
  }

  function jump() {
    tone({ freq: 260, to: 460, type: 'sine', dur: 0.17, gain: 0.075, curve: 'exp' });
    tone({ freq: 520, to: 760, type: 'triangle', dur: 0.1, gain: 0.025, delay: 0.02 });
    noiseBurst({ dur: 0.1, gain: 0.025, freq: 900, q: 0.5 });
  }

  function collect(streak = 0) {
    const notes = [587.33, 659.25, 739.99, 880.0, 987.77, 1174.66, 1318.51, 1479.98];
    const f = notes[Math.min(notes.length - 1, streak % notes.length)];
    tone({ freq: f, type: 'sine', dur: 0.34, gain: 0.085 });
    tone({ freq: f * 2, type: 'sine', dur: 0.24, gain: 0.032, delay: 0.012 });
    tone({ freq: f * 3, type: 'triangle', dur: 0.16, gain: 0.012, delay: 0.03 });
    noiseBurst({ dur: 0.16, gain: 0.018, freq: 5200, q: 1.2, type: 'highpass', delay: 0.01 });
  }

  function hit() {
    tone({ freq: 170, to: 48, type: 'sawtooth', dur: 0.32, gain: 0.12, curve: 'exp' });
    tone({ freq: 90, to: 40, type: 'sine', dur: 0.36, gain: 0.16 });
    noiseBurst({ dur: 0.24, gain: 0.06, freq: 320, q: 0.6, type: 'lowpass' });
  }

  function respawn() {
    tone({ freq: 392, to: 587.33, type: 'sine', dur: 0.38, gain: 0.055, delay: 0.02 });
    noiseBurst({ dur: 0.45, gain: 0.035, freq: 1100, q: 0.5 });
  }

  function startRun() {
    // Procedural ambient bed intentionally disabled when map music/ambience tracks are used.
    tone({ freq: 293.66, type: 'sine', dur: 0.5, gain: 0.055 });
    tone({ freq: 369.99, type: 'sine', dur: 0.55, gain: 0.045, delay: 0.08 });
    tone({ freq: 440.0, type: 'sine', dur: 0.65, gain: 0.045, delay: 0.16 });
    tone({ freq: 587.33, type: 'triangle', dur: 0.75, gain: 0.035, delay: 0.25 });
    noiseBurst({ dur: 0.6, gain: 0.035, freq: 700, q: 0.4 });
    playMusic();
    playAmbienceTrack();
  }

  function win() {
    const seq = [587.33, 739.99, 880.0, 1174.66, 1479.98, 1760.0];
    seq.forEach((f, i) => {
      tone({ freq: f, type: 'sine', dur: 0.7, gain: 0.065, delay: i * 0.11 });
      tone({ freq: f * 0.5, type: 'triangle', dur: 0.8, gain: 0.028, delay: i * 0.11 });
    });
    tone({ freq: 293.66, type: 'sine', dur: 2.0, gain: 0.045, delay: 0.1 });
    tone({ freq: 440.0, type: 'sine', dur: 2.0, gain: 0.035, delay: 0.1 });
    noiseBurst({ dur: 1.1, gain: 0.028, freq: 4200, q: 0.8, type: 'highpass', delay: 0.2 });
  }

  function click() {
    ensure();
    tone({ freq: 720, to: 560, type: 'sine', dur: 0.07, gain: 0.035 });
  }

  function checkpoint() {
    tone({ freq: 523.25, type: 'sine', dur: 0.22, gain: 0.025 });
    tone({ freq: 783.99, type: 'sine', dur: 0.28, gain: 0.018, delay: 0.05 });
  }

  function fallCry(heroId = 'girl') {
    ensure();
    if (heroId === 'bobo' || heroId === 'bakkar') {
      // Comedic deep "boo-hoo" sobs for Bobo.
      const sobs = [
        { t: 0.0, f: 260, to: 170 },
        { t: 0.22, f: 240, to: 150 },
        { t: 0.46, f: 280, to: 160 },
        { t: 0.72, f: 220, to: 130 },
      ];
      sobs.forEach((s, i) => {
        tone({ freq: s.f, to: s.to, type: 'triangle', dur: 0.28, gain: 0.085, delay: s.t, curve: 'exp' });
        tone({ freq: s.f * 1.5, to: s.to * 1.4, type: 'sine', dur: 0.2, gain: 0.03, delay: s.t + 0.01, curve: 'exp' });
        // wobble
        tone({ freq: 38 + i * 2, to: 28, type: 'sine', dur: 0.2, gain: 0.02, delay: s.t + 0.02 });
      });
      noiseBurst({ dur: 0.35, gain: 0.03, freq: 700, q: 0.8, delay: 0.05 });
    } else {
      // Cartoon girl "waah-waah" cry.
      const sobs = [
        { t: 0.0, f: 760, to: 420 },
        { t: 0.18, f: 820, to: 460 },
        { t: 0.38, f: 700, to: 380 },
        { t: 0.6, f: 860, to: 440 },
        { t: 0.82, f: 640, to: 340 },
      ];
      sobs.forEach((s) => {
        tone({ freq: s.f, to: s.to, type: 'sine', dur: 0.24, gain: 0.07, delay: s.t, curve: 'exp' });
        tone({ freq: s.f * 2.01, to: s.to * 2.0, type: 'triangle', dur: 0.16, gain: 0.018, delay: s.t + 0.01, curve: 'exp' });
      });
      noiseBurst({ dur: 0.25, gain: 0.02, freq: 2200, q: 1.2, delay: 0.02, type: 'bandpass' });
    }
  }

  function victoryLaugh(heroId = 'girl') {
    ensure();
    if (heroId === 'bobo' || heroId === 'bakkar') {
      // Deep belly laugh "ho ho ho".
      const has = [0, 0.16, 0.32, 0.5, 0.7, 0.9];
      has.forEach((t, i) => {
        const f = i % 2 === 0 ? 220 : 260;
        tone({ freq: f, to: f * 0.72, type: 'triangle', dur: 0.16, gain: 0.085, delay: t, curve: 'exp' });
        tone({ freq: f * 2, to: f * 1.2, type: 'sine', dur: 0.1, gain: 0.025, delay: t + 0.01, curve: 'exp' });
      });
      noiseBurst({ dur: 0.18, gain: 0.03, freq: 900, q: 0.6, delay: 0.05 });
    } else {
      // Bright cartoon giggle/laugh.
      const has = [0, 0.12, 0.24, 0.38, 0.54, 0.7, 0.86, 1.02];
      has.forEach((t, i) => {
        const f = 520 + (i % 3) * 90;
        tone({ freq: f, to: f * 0.75, type: 'sine', dur: 0.12, gain: 0.065, delay: t, curve: 'exp' });
        tone({ freq: f * 2, to: f * 1.4, type: 'triangle', dur: 0.08, gain: 0.02, delay: t + 0.01, curve: 'exp' });
      });
      noiseBurst({ dur: 0.12, gain: 0.015, freq: 2800, q: 1.0, delay: 0.04, type: 'bandpass' });
    }
  }

  return {
    ensure,
    startAmbient,
    setPaused,
    toggleMuted,
    isMuted: () => muted,
    jump,
    collect,
    hit,
    respawn,
    startRun,
    win,
    click,
    checkpoint,
    fallCry,
    victoryLaugh,
    setMusic,
    setMusicMix,
    setMixVolume,
    clearMusicMix,
    playMusic,
    pauseMusic,
    stopMusic,
    setAmbienceTrack,
    playAmbienceTrack,
    pauseAmbienceTrack,
    stopAmbienceTrack,
    playSfx,
    playTrackedSfx,
    setRunLoop,
    startRunLoop,
    stopRunLoop,
  };
}
