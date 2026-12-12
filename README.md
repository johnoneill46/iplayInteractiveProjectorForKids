# Wiggle: interactive wall projector for kids

Turn a laptop, a cheap mini projector and a USB webcam into an interactive play wall. Children wave, dance or stand in front of the projected picture and the scene reacts right where they are: flowers bloom, fish scatter, paint splashes, snow gets stamped, and every movement plays a note.

- **11 playful scenes**, all procedural art, plus a **musical touch** layer (higher on the wall = higher note).
- **One motion engine**: background subtraction plus blob tracking, mapped into projector space by a four-corner calibration.
- **Kids mode**: no menus, scores, arrows or cursor; just the gentle scenes, optionally auto-cycling.
- Vanilla JS, Canvas 2D and three.js. No ML or vision libraries, no backend, nothing leaves the browser.

This is a fork of [seancreative/iplay](https://github.com/seancreative/iplay) (a floor-projection / phone motion-games project), adapted for a **wall projector in a home playroom**. See [What changed from upstream](#what-changed-from-upstream).

## What you need

| | Tested with | Notes |
|---|---|---|
| Computer | MacBook, Chrome | Any machine with a recent Chrome/Edge should work. Safari/Firefox untested. |
| Projector | HY300-class mini projector (1280×720, ~200 ANSI lumens, HDMI) | Anything you can run as a second display. Brighter is better. |
| Webcam | Logitech 720p USB webcam | Any USB webcam. The built-in laptop camera only works if it can see the wall. |
| Software | Node.js 18+ and npm | Only needed to run the dev server or build. |

A dim room helps a lot (see [Wall projector setup](#wall-projector-setup)).

## Quick start

```bash
npm install
npm run dev
```

Open `http://localhost:5173` in Chrome. The camera works on `localhost` and on HTTPS hosts. Plain `http://<lan-ip>` will not get camera permission.

Once camera permission has been granted, reloading the page skips the splash screen and goes straight back to the scene. Sound starts on the first key press or click (browsers block audio until then).

To run it without the dev server, `npm run build` and serve `dist/` from any static host over HTTPS (or `npm run preview` locally).

## Wall projector setup

Takes about two minutes once the hardware is in place.

1. **Projector.** Plug it into the Mac by HDMI. In *System Settings → Displays*, use **Extend** (not mirror). Drag the Chrome window onto the projector display.
2. **Keystone, then lock it.** Use the projector's keystone/zoom to get a clean rectangle on the wall, then **turn auto keystone off**. If the projected picture moves later, the calibration goes stale.
3. **Webcam.** Put the USB webcam right beside the projector lens, pointing at the same wall, and **tape it down**. The whole projected picture should be in view, with a little margin. Any bump means recalibrating.
4. **Room.** Dim the room. The projector is only ~200 lumens, and steady, dim light makes detection far more reliable than daylight that changes.
5. **Keep the Mac awake.** Plug in the charger and turn off display sleep, or run `caffeinate -d` in Terminal while it's playing.
6. **Open the app** and allow the camera. It picks the external USB camera (e.g. Logitech) automatically. To change it, open **Settings (`S`) → Camera**.
7. **Full screen:** press **`F`**.
8. **Calibrate:** press **`C`**. The projector flashes white, the camera takes a snapshot, and you click the four corners of the bright projected picture in order: **top-left, top-right, bottom-right, bottom-left**. Then press **Enter**. Or press **`A`** in the calibration view to let it find the corners itself.
   After saving, the background is recaptured, and for 10 s a grid and the blue glow show what the camera sees. Wave at the wall and check the glow follows your hand.
9. **Background:** stand out of the picture and press **`B`** whenever you want a fresh background. It also recaptures by itself after calibration, after a camera change and after each scene switch.
10. **Kids mode:** switches on automatically after your first calibration. Toggle it with **`K`**. It hides every title, arrow, score and the cursor, and only cycles through the kid-friendly scenes. Press **`A`** to auto-cycle scenes every 4 minutes.

If the reaction isn't quite where the child is, open **`S` → Calibration** and nudge the corner sliders. Turn on *Display → Debug overlay on stage* to see the activity grid live on the wall.

## Keyboard shortcuts

| Key | Action |
|---|---|
| `F` | Toggle full screen |
| `C` | Click-to-calibrate view |
| `B` | Recapture the background (stand out of the picture) |
| `K` | Toggle kids mode |
| `A` | Toggle auto-cycling scenes (every *Auto-cycle every (min)*, default 4) |
| `←` / `→` | Previous / next scene (within the kids list in kids mode) |
| `1`–`9` | Jump to scene *n* of the current list |
| `S` | Settings and debug panel |
| `Esc` | Close the settings panel |
| `Shift` + mouse | *(dev server only)* the mouse acts as a child at that spot, for testing scenes without standing at the wall |

In the calibration view (`C`):

| Key | Action |
|---|---|
| Click | Place the next corner (TL → TR → BR → BL); drag a placed corner to adjust it |
| `Enter` | Save |
| `Backspace` | Undo the last corner |
| `Space` | Flash the white pattern again and take a new snapshot |
| `A` | Automatic: projects a white square in each corner and finds them |
| `L` | Toggle a live camera view instead of the snapshot |
| `R` | Reset the calibration to identity |
| `Esc` | Cancel |

On a touch device: long-press the top centre for settings, and long-press the bottom-left corner to show or hide the camera preview. The arrows in the top corners switch scenes. Arrows are click/tap only and never triggered by motion.

## The 11 scenes

Kids-mode defaults are marked ★. Change the list in **Settings → Kids mode & scenes**.

1. **Flower Garden** ★: step near a flower and it grows and blooms.
2. **Paper Fish** ★: a calm origami pond; fish dart away from movement.
3. **Pop the Balloons**: wave over balloons to pop them. Score and combos.
4. **Blow Out the Candles**: stay near a cake to blow its candles out.
5. **Catch the Fireflies**: scatter fireflies towards the jar. Score.
6. **Whack-a-Critter**: 30-second timed round.
7. **Soccer**: kick the ball into the goal. Score and rounds.
8. **Magic Sparkle Trail** ★: paint sparkles with movement.
9. **Paint Splash** ★: paint splats fill the wall wherever someone is.
10. **Jungle** ★: leaves rustle and animals flee from movement.
11. **Snow Field** ★: stamp in the snow, snowmen and falling flakes.

The scored and timed scenes are left out of kids mode for now.

### Musical touch

On by default (*Settings → Kids mode & scenes → Musical touch*). Every tracked child plays notes as they move: height on the wall sets the pitch, left/right sets the stereo pan. Notes come from a C major pentatonic scale, so any jumble of notes from several excited toddlers still sounds pleasant. Each scene picks its own instrument with `static instrument = 'harp' | 'marimba' | 'bubble' | 'chime' | 'bell'` (see `src/core/musicLayer.js` and `audio.note`).

## How detection works

`src/motion/motionEngine.js` is the only camera consumer. It samples at ~18 Hz on a 128×96 canvas:

1. Draw the webcam frame with rotation and flip applied (`cameraTransform.js`).
2. **Brightness normalisation:** scale the frame so its mean matches the background over pixels where nobody is. This absorbs the webcam's auto-exposure, which macOS won't let us turn off.
3. **Background subtraction** against an adaptive Float32 background gives a binary motion mask.
4. **Light-change guard:** if more than ~35% of the picture changes at once (lights, curtains, the projector switching scene), that sample produces nothing and the background relearns quickly.
5. **Slow learning:** the background blends towards the current frame, quickly where nobody is and very slowly under people. A child who stands still fades out after ~30 s.
6. **Projector-space grid:** every sample pixel goes through a lookup table, rebuilt when the calibration changes, into a 16×12 projector-space grid. Pixels outside the projected picture are ignored. Each cell is normalised by how many camera pixels feed it.
7. **Blobs:** connected components on the mask in camera space, filtered by area. A blob is dropped if its centre maps outside the picture. Its centre is mapped through the homography and tracked by ID across samples.
8. **Scene switches:** for ~1.2 s the engine emits nothing and learns fast. Then it recaptures the background once the picture is quiet frame-to-frame.

The output API is the same for every game:

- `signal.points[]`: `{ alive, id, x, y, rawX, rawY, intensity, size, cells, aspect, compactness, bx0, by0, bx1, by1, timestamp }`. `x, y` are projector-space 0..1.
- `signal.grid` (`gridW` × `gridH`), `signal.level`, `signal.centroid`, `signal.delta`: projector space.
- `getMotionAt(x, y, r)`, `getMotionInRect(x0, y0, x1, y1)`, `tryClick(x, y, cooldown, radius)`: projector space.

### Other modules

- `src/core/projectionCalibrator.js`: four-corner homography, camera → projector. Change listener; persisted to localStorage.
- `src/core/backgroundManager.js`: Uint8 snapshot (persisted) plus the Float32 adaptive model.
- `src/ui/calibrationView.js`: click-to-calibrate and auto-calibration.
- `src/core/settings.js`: every tunable (`DEFAULTS` + `PARAMS`), persisted, shown in the settings panel.
- `src/core/sceneManager.js`: owns the active game; full teardown on switch; `onLoad` hook.
- `src/core/musicLayer.js`: musical touch (notes per tracked child, per-scene instrument).
- `src/core/detectionShadowLayer.js`: the soft blue glow under each detected child.
- `src/core/debugOverlay.js`: projector-space grid drawn on stage (debug overlay and calibration check).
- `src/core/gameLoop.js`, `particlePool.js`, `rippleLayer.js`, `threeRenderer.js`, `audio.js`: render loop, pooled particles, ripples, the 3D layer, and procedural Web Audio sound effects.
- `src/ui/*`: settings panel, camera PiP, nav arrows, HUD.
- `src/games/*.js`: one file per scene. Each implements `init/update/render/destroy/resize` and receives `{ motion, particles, audio, hud, ripples, three, viewport, kidsMode, … }`.

### Performance budget (targets)

| Metric | Target | Floor |
|---|---|---|
| Cold load | < 3 s | 5 s |
| Frame rate | 60 fps | 30 fps |
| JS heap | < 90 MB | 130 MB |
| Motion sample cost | < 4 ms | 8 ms |
| Gzipped bundle | < 400 KB | 700 KB |

The motion sample loop is allocation-free: all buffers and lookup tables are preallocated and only rebuilt when the calibration changes. The particle pool sweeps a flat array.

## Troubleshooting

- **It's using the FaceTime camera.** Settings → Camera: pick the USB camera, or leave it on *Auto*. A camera plugged in after start-up is picked up automatically.
- **Phantom ripples when nobody is there.** Press `B` with the picture clear. If it persists, raise *Detection → Motion threshold* a little. Check the *Motion mask* preview in settings: speckle there means noise or light changes.
- **Reacts in the wrong place.** Recalibrate with `C`, then use the 10 s check (or the debug overlay) to confirm.
- **A child standing still stops being detected after a while.** That's the slow learning (*Adaptive background → Learn rate (under people)*). Lower it to make it take longer.
- **The blue glow seems to chase itself.** The camera can see the projected glow. Lower *Blue shadow → Shadow opacity*.
- **No camera permission prompt.** You must be on `localhost` or HTTPS. On macOS also check *System Settings → Privacy & Security → Camera* allows your browser.
- **No sound.** Press any key or click once; browsers only start audio after a user gesture. Check *Settings → Sound* and the kids volume.

## Adding a scene

1. Create `src/games/myScene.js` with a default-exported class. Its constructor receives the game context (`{ ctx, motion, particles, audio, hud, ripples, three, viewport, kidsMode, … }`); implement `init()`, `update(dt)`, `render(ctx)`, `destroy()` and optionally `resize()`, and set `static title = 'My Scene'`. `sparkleTrail.js` is a small one to copy.
2. Read input from `ctx.motion` in projector space (`signal.points`, `getMotionAt`, `getMotionInRect`). Never touch the camera directly.
3. Optionally set `static instrument = '…'` for musical touch.
4. Import it and add it to the `GAMES` array in `src/main.js`. To include it in kids mode, tick it in *Settings → Kids mode & scenes*.
5. Test without standing at the wall: run `npm run dev` and hold `Shift` to drive the scene with the mouse.

## Android APK (Capacitor)

Inherited from upstream and not tested on this fork. The project is still preconfigured for Capacitor. Install the optional deps and run:

```bash
npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/preferences
npm run build
npx cap add android
npx cap copy android
npx cap open android
```

Then build the APK in Android Studio as usual. You will need to:

- Add `<uses-permission android:name="android.permission.CAMERA" />` to `android/app/src/main/AndroidManifest.xml`.
- Lock the activity to portrait: `android:screenOrientation="portrait"` on the main `<activity>`.
- (Optional) Wire `@capacitor/preferences` into `cameraPreview.js` and the per-game `readBest/writeBest` helpers.

## What changed from upstream

Upstream ([seancreative/iplay](https://github.com/seancreative/iplay)) targets a ceiling camera over a floor projection, or a phone held up to the player. This fork adds, in order (one commit each):

1. **Camera picker**: prefers an external USB webcam, dropdown in settings, hot-plug support.
2. **Projector-space activity grid**: `grid`, `getMotionAt` and friends now respect the calibration, so every scene reacts in the right place.
3. **Click-to-calibrate** (`C`) with optional automatic corner detection.
4. **Adaptive background**: brightness normalisation, slow learning, light-change guard, recapture on scene switch.
5. **Kids mode and projector keyboard controls**, plus a dev-only Shift + mouse input.
6. **Camera preview** shows what the detector sees rather than a selfie mirror.
7. **Musical touch.**

The original design brief for these changes is in [`docs/wall-projector-brief.md`](docs/wall-projector-brief.md).

## Safety

This drives a projector and a camera around small children. Keep cables taped down and out of reach, mount the projector and webcam where they can't be pulled over, and never let a child look straight into the projector lens. Everything runs locally in the browser; no camera images are stored or sent anywhere (the background snapshot and calibration are kept in `localStorage`).

## Contributing

Issues and pull requests are welcome. Keep to the ground rules the project was built with:

- Vanilla JS, no new runtime dependencies.
- Don't change the public motion API (`signal.points[]`, `signal.grid`, `getMotionAt`, `getMotionInRect`, `tryClick`) without updating every scene.
- Keep the motion sample loop allocation-free.
- New tunables go in `src/core/settings.js` (`DEFAULTS` + `PARAMS`) so they persist and appear in the settings panel.
- Run `npm run build` before opening a PR.

## Licence

The upstream project does not include a licence, so this fork doesn't either: the code is shared for viewing and personal experimentation, but all rights remain with the original author(s) for their parts. If you want to reuse it beyond that, ask upstream first. All art and sound are procedural and live in the source code.
