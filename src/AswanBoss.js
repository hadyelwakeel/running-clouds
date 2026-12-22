import * as T from 'three';

/**
 * Final fire-breathing fat crocodile boss for the Aswan map (680 m).
 * Uses assets/fat-crocodile-boss/fatboss_01..20.png (directional poses)
 * and assets/fat-crocodile-fire/fire_01..08.png (small mouth-fire puff).
 * Difficulty follows the game's global setting: beginner / medium / hard.
 */
const PROFILES = {
  beginner: { hp: 60, walk: 0.9, warn: 1.0, chain: 1, cd: 2.2, fireEvery: 1, enrage: false },
  medium:   { hp: 100, walk: 1.35, warn: 0.5, chain: 2, cd: 1.3, fireEvery: 2, enrage: false },
  hard:     { hp: 160, walk: 1.9, warn: 0.25, chain: 3, cd: 0.7, fireEvery: 1, enrage: true },
};

// 0-based frame indices into body[] and fire[].
const POSE = {
  FRONT_IDLE: 0, BACK_IDLE: 1, LEFT_IDLE: 2, RIGHT_IDLE: 3,
  FRONT_WALK: [4, 5, 6, 7],
  BACK_WALK: [8, 9, 10, 11],
  RIGHT_WALK: [12, 13, 14, 15],
  LEFT_READY: 16,
  ROAR: 17, BITE_WIND: 18, BITE_LUNGE: 19,
};

export async function createAswanBoss({ root, loader, baseUrl, difficulty = 'medium', x = 0, z = -710, pathFn }) {
  const pad = (n) => String(n).padStart(2, '0');
  const bodyUrl = baseUrl.replace(/aswan\/?$/, '') + 'assets/fat-crocodile-boss/';
  const fireUrl = baseUrl.replace(/aswan\/?$/, '') + 'assets/fat-crocodile-fire/';
  const loadSeq = async (prefix, count, dirUrl) => {
    const out = [];
    for (let i = 1; i <= count; i++) {
      try {
        const t = await loader.loadAsync(dirUrl + prefix + pad(i) + '.png');
        t.colorSpace = T.SRGBColorSpace;
        out.push(t);
      } catch { out.push(null); }
    }
    return out;
  };
  const [body, fire] = await Promise.all([
    loadSeq('fatboss_', 20, bodyUrl),
    loadSeq('fire_', 8, fireUrl),
  ]);
  const fallback = body.find(Boolean) || null;

  // Normalize the fire frames' subject size/baseline to the body frames:
  // both packs are 1024^2 but the character occupies different amounts of canvas.
  const measure = (tex) => {
    try {
      const img = tex?.image;
      if (!img || !img.width || !img.height || typeof document === 'undefined') return null;
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const g = c.getContext('2d', { willReadFrequently: true });
      if (!g) return null;
      g.drawImage(img, 0, 0, 64, 64);
      const px = g.getImageData(0, 0, 64, 64).data;
      let minY = 64, maxY = -1;
      for (let y = 0; y < 64; y++) {
        for (let x = 0; x < 64; x++) {
          if (px[(y * 64 + x) * 4 + 3] > 16) { if (y < minY) minY = y; if (y > maxY) maxY = y; }
        }
      }
      if (maxY < minY) return null;
      return { height: (maxY - minY + 1) / 64, bottom: maxY / 64 };
    } catch { return null; }
  };
  const bodyMeasure = measure(body[POSE.FRONT_IDLE]) || { height: 0.85, bottom: 0.95 };
  const fireScale = fire.map((t) => {
    const m = measure(t);
    return m ? bodyMeasure.height / m.height : 0.88;
  });
  const fireFoot = fire.map((t) => {
    const m = measure(t);
    return m ? m.bottom - 0.5 : 0.45;
  });

  const scale = 4.3; // ~2x player height
  const mat = new T.SpriteMaterial({
    map: fallback, transparent: true, depthWrite: false, alphaTest: 0.02,
  });
  const sprite = new T.Sprite(mat);
  sprite.scale.set(scale, scale, 1);
  sprite.position.y = scale * 0.45;
  const group = new T.Group();
  group.position.set(x, 0, z);
  group.visible = false; // only appears when the player approaches 600 m
  group.add(sprite);
  root.add(group);

  const anchor = new T.Vector3(x, 0, z);
  const current = new T.Vector3(x, 1.1, z);
  let profile = PROFILES[difficulty] || PROFILES.medium;
  let diffKey = PROFILES[difficulty] ? difficulty : 'medium';
  let hp = profile.hp;
  const maxHp = () => profile.hp;

  const boss = {
    group, sprite, mat, body, fire, anchor, current,
    state: 'guard', stateT: 0, frameT: 0, frameI: 0, flip: 1,
    hp, get maxHp() { return maxHp(); },
    active: false, defeated: false, warning: false, attackActive: false,
    attackDidHit: false, hitCooldown: 0, chainLeft: 0,
    warningCount: 0, firePlaying: false, fireFrame: 0,
    fireActive: false, fireDidHit: false, flameOrigin: new T.Vector3(),
    walkPhase: 0, bobPhase: 0, patrolX: 0, patrolZ: 0,
    blockLineZ: z + 1.6, // player cannot pass the boss while it lives
    difficulty: diffKey,
    setDifficulty(d) {
      if (!PROFILES[d] || d === diffKey) return;
      const ratio = hp / profile.hp;
      diffKey = d;
      profile = PROFILES[d];
      hp = Math.max(1, Math.round(ratio * profile.hp));
      this.difficulty = d;
    },
    markHitPlayer() {
      this.attackDidHit = true;
      this.attackActive = false;
      this.state = 'recover';
      this.stateT = 0;
      this.firePlaying = false;
      this.fireActive = false;
      this.warning = false;
    },
    markFireHitPlayer() {
      this.fireDidHit = true;
      this.fireActive = false;
    },
    hit(amount = 20) {
      if (this.defeated || !this.active) return false;
      this.hp = Math.max(0, this.hp - amount);
      if (this.hp <= 0) {
        this.defeated = true;
        this.state = 'defeated';
        this.stateT = 0;
        this.attackActive = false;
        this.warning = false;
        this.firePlaying = false;
        this.fireActive = false;
      } else {
        this.state = 'flinch';
        this.stateT = 0;
        this.attackActive = false;
        this.warning = false;
        this.firePlaying = false;
        this.fireActive = false;
        this.hitCooldown = 0.55;
      }
      return true;
    },
    dispose() {
      group.removeFromParent();
      mat.dispose();
      for (const t of body) t?.dispose?.();
      for (const t of fire) t?.dispose?.();
    },
  };

  function setFrame(arr, idx, flip = boss.flip, fireIdx = -1) {
    const tex = arr[idx] || fallback;
    if (boss.frameI !== idx || boss.mat.map !== tex || boss.flip !== flip || boss.fireFrameShown !== fireIdx) {
      boss.frameI = idx;
      boss.flip = flip;
      boss.fireFrameShown = fireIdx;
      boss.mat.map = tex;
      boss.mat.needsUpdate = true;
      const s = fireIdx >= 0 ? scale * (fireScale[fireIdx] || 1) : scale;
      sprite.scale.set(s * flip, s, 1);
      sprite.position.y = fireIdx >= 0 ? s * (fireFoot[fireIdx] ?? 0.45) : scale * 0.45;
    }
  }

  function directionTo(player) {
    if (!player) return 'front';
    const dz = player.z - group.position.z; // positive = player behind (toward camera)
    const dx = player.x - group.position.x;
    if (Math.abs(dz) > Math.abs(dx) * 0.9) return dz >= 0 ? 'front' : 'back';
    return dx >= 0 ? 'right' : 'left';
  }

  function startWarning(player) {
    boss.state = 'warn';
    boss.stateT = 0;
    boss.frameT = 0;
    boss.warning = true;
    boss.attackActive = false;
    boss.fireActive = false;
    boss.fireDidHit = false;
    boss.warningCount += 1;
    boss.firePlaying = (boss.warningCount % profile.fireEvery) === 0;
    boss.fireFrame = 0;
    boss.chainLeft = profile.chain;
    boss.attackDidHit = false;
    if (player) boss.flip = (player.x - group.position.x) < -0.2 ? -1 : 1;
  }

  function enraged() { return profile.enrage && boss.hp <= profile.hp * 0.25; }
  function warnDuration() { return enraged() ? profile.warn * 0.8 : profile.warn; }
  function cooldownDuration() { return enraged() ? profile.cd * 0.7 : profile.cd; }
  function walkSpeed() { return enraged() ? profile.walk * 1.35 : profile.walk; }

  boss.update = function update(distance, time, dt, player) {
    if (dt <= 0) return;
    boss.active = distance >= 600 || boss.state === 'warn' || boss.state === 'attack' || boss.defeated;
    group.visible = boss.active && (!boss.defeated || boss.stateT < 2.2);
    if (!boss.active) return;

    boss.stateT += dt;
    boss.frameT += dt;
    boss.hitCooldown = Math.max(0, boss.hitCooldown - dt);
    mat.color.setHex(enraged() ? 0xffc0a8 : 0xffffff);
    mat.opacity = boss.defeated ? Math.max(0, 1 - boss.stateT / 2.0) : 1;

    const px = player ? player.x : anchor.x;
    const pz = player ? player.z : anchor.z;
    const dx = px - group.position.x;
    const dz = pz - group.position.z;
    const dist = Math.hypot(dx, dz);
    const dir = directionTo(player);
    const face = dx < -0.25 ? -1 : 1;
    const bob = Math.sin(time * 7 + boss.bobPhase) * 0.035;

    if (boss.state === 'defeated') {
      group.position.y = -Math.min(2.4, boss.stateT * 1.4);
      setFrame([fallback], 0);
      sprite.scale.x = scale;
      current.set(group.position.x, 1.1 + group.position.y, group.position.z);
      return;
    }

    if (boss.state === 'guard') {
      const idleIdx = dir === 'back' ? POSE.BACK_IDLE : dir === 'left' ? POSE.LEFT_IDLE : dir === 'right' ? POSE.RIGHT_IDLE : POSE.FRONT_IDLE;
      setFrame(body, idleIdx, dir === 'left' ? -1 : 1);
      // Gentle pacing around the 710 m anchor so directional walk poses are used.
      boss.patrolX = Math.sin(time * walkSpeed() * 0.45) * 1.35;
      boss.patrolZ = Math.sin(time * walkSpeed() * 0.3) * 0.55;
      const moving = Math.abs(Math.cos(time * walkSpeed() * 0.45)) > 0.25;
      if (moving) {
        const walkDir = Math.cos(time * walkSpeed() * 0.45) >= 0 ? 'right' : 'left';
        const idx = POSE.RIGHT_WALK[Math.floor(time * 7) % POSE.RIGHT_WALK.length];
        // Left walk uses 17 as the ready frame, then horizontally flipped 13-16.
        const frame = walkDir === 'right' ? idx : (idx === POSE.RIGHT_WALK[0] ? POSE.LEFT_READY : idx);
        setFrame(body, frame, walkDir === 'right' ? 1 : -1);
      } else {
        setFrame(body, idleIdx, dir === 'left' ? -1 : 1);
      }
      group.position.x += (anchor.x + boss.patrolX - group.position.x) * Math.min(1, dt * 2.5);
      group.position.z += (anchor.z + boss.patrolZ - group.position.z) * Math.min(1, dt * 2.5);
      group.position.y = bob * 0.5;
      boss.warning = false;
      boss.attackActive = false;
      boss.fireActive = false;
      if (dist < 11 && boss.hitCooldown <= 0) startWarning(player);
    }
    else if (boss.state === 'warn') {
      boss.warning = true;
      boss.attackActive = false;
      boss.flip = face;
      if (boss.firePlaying) {
        // Small mouth-fire puff: 8 frames @ 12 fps. Frames 3-6 carry the flame
        // and can hit the player; short range so it stays fair on all difficulties.
        boss.fireFrame = Math.min(7, Math.floor(boss.stateT * 12));
        boss.fireActive = !boss.fireDidHit && boss.fireFrame >= 2 && boss.fireFrame <= 5;
        boss.flameOrigin.set(
          group.position.x + face * 1.5,
          group.position.y + 1.4,
          group.position.z + 1.2,
        );
        setFrame(fire, boss.fireFrame, face, boss.fireFrame);
      } else {
        boss.fireActive = false;
        setFrame(body, POSE.ROAR, face);
      }
      if (boss.stateT >= warnDuration()) {
        boss.state = 'attack';
        boss.stateT = 0;
        boss.frameT = 0;
        boss.warning = false;
        boss.firePlaying = false;
        boss.fireActive = false;
      }
    }
    else if (boss.state === 'attack') {
      const step = Math.floor(boss.stateT / 0.24);
      if (step >= boss.chainLeft) {
        boss.state = 'recover';
        boss.stateT = 0;
        boss.attackActive = false;
        // A dodged chain tires the boss out, so running + jumping alone can win.
        if (!boss.attackDidHit && !boss.defeated) {
          boss.hp = Math.max(0, boss.hp - 10);
          if (boss.hp <= 0) {
            boss.defeated = true;
            boss.state = 'defeated';
            boss.stateT = 0;
          }
        }
      } else {
        boss.attackActive = boss.stateT % 0.24 < 0.18;
        const isLunge = (Math.floor((boss.stateT % 0.24) / 0.12) === 1);
        setFrame(body, isLunge ? POSE.BITE_LUNGE : POSE.BITE_WIND, face);
        // Short forward lunge toward the player, then back to anchor.
        const toward = boss.stateT % 0.24 < 0.14 ? 1 : -0.8;
        group.position.z = anchor.z + boss.patrolZ + toward * 0.45;
        group.position.x += (anchor.x + boss.patrolX - group.position.x) * Math.min(1, dt * 3);
        group.position.y = bob;
      }
    }
    else if (boss.state === 'flinch') {
      boss.attackActive = false;
      boss.warning = false;
      boss.fireActive = false;
      setFrame(body, POSE.ROAR, face);
      if (boss.stateT > 0.26) { boss.state = 'recover'; boss.stateT = 0; }
    }
    else if (boss.state === 'recover') {
      boss.attackActive = false;
      boss.warning = false;
      boss.fireActive = false;
      setFrame(body, POSE.FRONT_IDLE, face);
      group.position.x += (anchor.x - group.position.x) * Math.min(1, dt * 2);
      group.position.z += (anchor.z - group.position.z) * Math.min(1, dt * 2);
      if (boss.stateT >= cooldownDuration()) {
        boss.state = 'guard';
        boss.stateT = 0;
      }
    }

    current.set(group.position.x, group.position.y + 1.1, group.position.z);
  };

  boss.update(0, 0, 0, null);
  return boss;
}
