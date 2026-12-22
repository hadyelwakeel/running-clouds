# Fat Crocodile Boss — Aswan 630 m Design Sheet Spec

**Project:** Running Clouds · Chapter II: Aswan
**Role:** Final boss blocking the route at **630 m** (visible from 620 m, finish at 720 m stays locked until defeated)
**Deliverables:** `fat-crocodile-boss-aswan-630.html` (interactive sheet), `fat-crocodile-boss-aswan-630-sheet.png` (printable 28-frame contact sheet), this spec.
**Assets:** `assets/fat-crocodile-boss/fatboss_01.png` … `fatboss_20.png`, `assets/fat-crocodile-fire/fire_01.png` … `fire_08.png` (all 1024×1024 RGBA; mirrored into `public/assets/` for Vite runtime).

## 1. Character design
Heavy olive-green armored crocodile with triangular dorsal spikes, segmented cream-to-amber belly, amber eyes, ivory teeth and claws, stubby clawed legs and a thick counterbalancing tail. Roughly **2× player height**. Movement is weighty: slow alternating steps, belly bounce, tail sway, wide roar and short lunging bite. No sliding/stretching — the frame set already carries the step weight.

Palette: olive hide `#6F8F45`, dark scales `#3C5528`, cream belly `#E8D6A8`, amber belly shade `#C89445`, amber eyes `#C87A22`, ivory `#F4EBD2`, flame `#FF8A2B`.

## 2. Directional pose map (20 body frames)

| Group | Frames | Direction / Flip | Cycle & FPS | Description |
|---|---|---|---|---|
| Idle / Turnaround | `01, 04, 02, 03` | front, right, back, left | 2–3 fps + 2% bob | 01 front idle; 02 back (spiked ridge + tail right); 03 left profile; 04 right profile |
| Walk toward camera | `05 → 06 → 07 → 08` | front (no flip) | 7 fps | Alternating lifted feet, belly sway |
| Walk away | `09 → 10 → 11 → 12` | back (no flip) | 7 fps | Tail sweeps left/right across the 4 frames |
| Walk right | `13 → 14 → 15 → 16` | right profile | 7 fps | Heavy side stride, belly shift |
| Walk left | `17` + flipped `13–16` | 17 = left-facing ready; F = horizontal flip | 7 fps | Use 17 as turn/left-ready frame; flipped 13–16 complete the left cycle |
| Roar / Warning | `18` | right 3/4 (flip for left) | hold 1.0 / 0.5 / 0.25 s | Wide-open jaws, head tilted back; pairs with small fire puff |
| Bite lunge | `19 → 20` | right 3/4 (flip for left) | 0.12 s + 0.24 s hold | 19 wind-up, 20 open-jaw strike |

Directional selection by player position: front → `01 / 05–08`, behind → `02 / 09–12`, right → `04 / 13–16`, left → `03 / 17 + flipped 13–16`. Attack and fire frames use right 3/4 orientation and flip horizontally when facing left.

## 3. Small mouth-fire breath (8 frames)
`fire_01 → fire_08` @ **12 fps (~0.67 s)**, single non-looping playback per tell.
- `fire_01–02`: inhale, puffed cheeks, tiny ember
- `fire_03–06`: short orange flame from the mouth (small amount, not a long flamethrower)
- `fire_07–08`: smoke wisp and settle

Rules:
- Full-sprite swap using the same foot anchor as the body frames; flame points right, flip `scale.x = -1` when facing left.
- Keep flame length ≤ 0.8× head length (~0.5–0.8 m); decorative telegraph only — contact damage comes from the bite hitbox.
- Fire frames include the whole body; `fire_01–02` show inflated cheeks and a brighter belly. Grade slightly toward the boss palette or start the tell at `fire_03` with a cross-fade from `18`.
- **Scale normalization:** the 8 fire frames were rendered at inconsistent subject sizes inside their 1024² canvases. Crop to alpha bounds, align to a shared foot baseline, and normalize rendered height to the body sprite before playback, otherwise the boss visibly changes size during the puff.

Fire cadence per difficulty: Easy = one short puff with each warning; Medium = one puff on every second warning; Hard = puff before every chain, plus a rapid double puff while enraged.

## 4. Difficulty levels (follows the existing game selector)

| Parameter | Easy (`beginner`) | Medium (`medium`, default) | Hard (`hard`) |
|---|---|---|---|
| Boss HP | 60 (3 hits × 20) | 100 (5 hits × 20) | 160 (8 hits × 20) |
| Patrol / approach speed | 0.9 m/s (slow, heavy) | 1.35 m/s | 1.9 m/s, closes on player |
| Warning (`18` + fire) | 1.0 s | 0.5 s | 0.25 s |
| Attack chain | 1 bite (`19 → 20`) | 2 bites in a row | 3 hits: bite + lunge + tail swipe |
| Cooldown between chains | 2.2 s | 1.3 s | 0.7 s |
| Contact damage | 1 heart | 1 heart | 2 hearts* |
| Enrage (≤25% HP) | — | — | speed ×1.35, cooldown ×0.7, red-eye tint |
| Player invulnerability | 2.1 s (existing) | 1.7 s (existing) | 1.4 s (existing) |

*Balance callout:* the current game sets player `maxHp = 2` on Hard, so 2-heart boss damage is an instant loss on one hit. Either use 1-heart boss damage on Hard (with the shorter 1.4 s invulnerability) or raise Hard player HP to 3 for this encounter. The table preserves the originally requested 2-heart damage.

## 5. Behavior state flow
1. **Idle / Guard (630 m)** — directional idle 01–04, gentle bob; HUD boss health bar visible from 620 m.
2. **Patrol** — short back-and-forth walk in front of the finish line using the directional walk set at 7 fps; no long sliding patrol.
3. **Face player** — turn to the side facing the player on engagement; choose flips accordingly.
4. **Warning** — roar `18` held for the difficulty's warning time + small mouth-fire puff as a readable tell.
5. **Strike** — `19 → 20` bite/lunge chain (repeat per difficulty, tail swipe on Hard); short forward burst then return to the 630 m anchor.
6. **Recover / Defeat** — cooldown per difficulty; contact triggers the existing player fall, heart loss and protection window. At 0 HP the boss collapses onto its side, fades out, the road opens and the victory celebration plays. Retreating past 600 m returns the boss to idle at 630 m.

## 6. Runtime integration notes (no changes to other game systems)
- Preload all 28 PNGs once at Aswan load, share textures/material; no per-frame allocations.
- Foot-anchored billboard; `texture.colorSpace = SRGBColorSpace`, `material.toneMapped = false`, `transparent = true`, `depthWrite = false`. Keep ~5% padding so snout, claws, spikes and tail never clip.
- Tick boss animation and AI only when player distance ≥ 600 m and the boss is on screen.
- Keep the boss health bar above the player HUD without covering the player's face.
- Do not alter Skyway, existing Aswan guards, controls, camera, music, saves or other chapters.
