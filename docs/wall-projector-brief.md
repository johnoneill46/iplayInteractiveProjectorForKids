# Wiggle: wall projector changes

> **Historical design brief.** This is the original task list used to adapt upstream [iplay](https://github.com/seancreative/iplay) for a wall projector. All six changes are implemented; see the [README](../README.md) for how the app works today. (The note below about a private fork predates the fork being shared publicly.)

## Context

I'm adapting this repo (Wiggle) into an interactive wall projector for young kids. The setup:

- MacBook running the app in Chrome, full screen on the projector as a second display
- LQWELL mini projector (HY300-class: 1280x720, roughly 200 ANSI lumens, HDMI) pointing at a wall in a dim room
- Logitech 720p USB webcam next to the projector lens, pointing at the same wall. The MacBook also has its built-in FaceTime camera.

The kids move, wave and stand in front of the projected picture, and the scene reacts where they are. Nothing needs to be polished. It does need to be forgiving, react in the right place, and run without me fiddling with it once it's set up.

The repo already does most of this: four-corner homography (`src/core/projectionCalibrator.js`), background subtraction plus blob tracking (`src/motion/motionEngine.js`), a settings panel (`S`), a blue shadow layer and 11 games. This brief is a list of targeted changes. **Don't rewrite or restructure the app.**

## Ground rules

- Keep the existing public motion API exactly as it is (`signal.points[]` fields, `signal.grid`, `getMotionAt`, `getMotionInRect`, `tryClick`), so none of the games need changing for the engine work.
- Vanilla JS, no new runtime dependencies.
- The motion sample loop must stay allocation-free. Precompute lookup tables when the calibration changes, not every frame.
- New settings go in `src/core/settings.js` (`DEFAULTS` + `PARAMS`) so they persist and show in the settings panel.
- Make one commit per change below, in the order given, with the app working after each one.
- Leave the mobile/Capacitor path alone. Don't break it, but don't spend time on it either.
- There's no licence on this repo, so this stays a private fork.

## Changes (do them in this order)

### 1. Camera picker

Problem: `MotionEngine.start()` asks for `facingMode: 'user'` and has no device selection, so on the MacBook it picks the built-in FaceTime camera instead of the Logitech.

- Add a `cameraDeviceId` setting (default `''`).
- Once permission is granted, use `navigator.mediaDevices.enumerateDevices()` to list video inputs. If no device is saved yet, prefer one whose label isn't the built-in camera (e.g. matches /logitech|usb/i, or doesn't match /facetime|built-in/i), otherwise use the first one.
- Request with `deviceId: { exact: id }` when a device is set. Fall back to the current constraints if that fails.
- Add a camera dropdown to the settings panel (Camera section). Changing it stops the current tracks and restarts the stream without reloading the page.
- Listen for `devicechange` so a camera plugged in after start-up shows in the list.
- Clear the captured background when the camera changes (the old background belongs to a different camera).

### 2. Put the activity grid in projector space

Problem: blob points go through `calibrator.map()`, but `signal.grid`, `signal.centroid`, `signal.level`, `getMotionAt()` and `getMotionInRect()` all use raw camera coordinates. After calibration, Flower Garden, Jungle and Blow Out the Candles (which use `getMotionAt`) react in the wrong place.

- When the calibration changes (and at start-up), build a lookup table `pixelToCell: Int16Array(SAMPLE_W*SAMPLE_H)`. For each sample pixel, map its centre through the calibrator. If the mapped point is inside [0,1]x[0,1], store its grid cell index, otherwise -1.
- Also precompute how many camera pixels feed each cell, and normalise each cell's value by that count instead of `cellW*cellH`. Otherwise perspective makes some cells read hotter than others.
- In `_sample()`, accumulate the mask into `grid` with the lookup table. Ignore pixels outside the projected area for `grid`, `level` and `centroid`. Compute `centroid` from the mapped coordinates.
- Blob detection can stay in camera space as it is now. Additionally, drop blobs whose mapped centroid falls outside the projection (with a small margin, e.g. 5%).
- `ProjectionCalibrator` needs a simple change listener (or the engine rebuilds the table inside `setCorner`/`reset`).
- The debug overlay (`showDebugOverlay`) should draw the projector-space grid on stage, so I can check it lines up.

### 3. Click-to-calibrate

Problem: calibrating means dragging eight sliders.

- Press `C` (or a button in the settings panel) for a full-screen calibration view on the projector display. It shows the live camera image (after rotation/flip, i.e. what the detector sees) scaled to fit, with big instructions.
- I click the four corners of the projected picture as they appear in the camera image, in the order top-left, top-right, bottom-right, bottom-left. Show a numbered marker on each click and draw the quad once all four are set.
- So that the corners are visible in the camera image while calibrating, flash the projected output as a bright white frame with a thick border in each corner for a moment (or alternate between the camera view and a white test pattern with `Space`). Keep it simple. If the camera view itself is projected, it will feed back and look odd, which is fine as long as the corners can be clicked.
- `Enter` saves (via `calibrator.setCorner`), `Esc` cancels, `R` resets to identity, `Backspace` undoes the last point.
- After saving, automatically capture a new background (see change 4) a second later, then show a 10-second "check" overlay: the projector-space grid plus the blue shadow, so I can wave and see it follow my hand.
- Keep the existing sliders as fine adjustment.
- Nice to have (only if it's quick): automatic calibration. Project a white square in each corner on a black background in turn, find the brightest blob in the camera frame each time, and use those four centroids as the corners.

### 4. Adaptive background

Problem: the background is a single fixed snapshot. On a wall, the projected scene is part of what the camera sees, so fish moving, scenes changing and the webcam's auto exposure all show up as false blobs.

- Store the background as `Float32Array` alongside the existing `Uint8` frame (keep save/load for the `Uint8` version).
- **Brightness normalisation:** each sample, compute the mean brightness of the frame and the background over pixels outside the current mask (or every 4th pixel for speed). Scale the frame's grey value by `bgMean / frameMean` (clamped to 0.7–1.4) before diffing. This absorbs the webcam's auto-exposure drift, which macOS won't let us turn off.
- **Slow learning:** after building the mask, update `bg += alpha * (gray - bg)` for pixels that aren't in the mask and aren't within a few pixels of a current blob (dilate the mask by 2–3 px). New settings: `bgLearnRate` (default about 0.03 per sample at 18 Hz, range 0–0.2) and `bgLearnInBlobs` (very small, default 0.002, so someone standing still for a long time gets absorbed after about 30 s instead of never).
- **Light-change guard:** if more than about 35% of the in-projection pixels are active in one sample (a lighting change, the projector changing scene, someone opening the curtains), emit no blobs for that sample and learn quickly (alpha 0.3) for the next ~0.5 s.
- **Recapture on scene switch:** after `SceneManager.load()`, wait about 1.2 s, then capture the background again, but only if overall activity is low. Otherwise keep learning and try again shortly after. Expose this as `autoRecaptureOnSceneChange` (default on).
- **Manual recapture:** key `B`, plus the existing settings panel button.
- **Optional, only if the above isn't enough:** let a game expose `selfMotionMask()` returning projector-space regions it is animating strongly. The engine inverse-maps them and ignores those pixels. Skip this unless testing shows it's needed.
- Update the mask preview so I can see the background, the current frame and the mask side by side in the settings panel.

### 5. Kids mode and projector controls

- `F` toggles full screen (`document.documentElement.requestFullscreen()`).
- `K` toggles **kids mode** (persisted, default on once calibrated). Kids mode:
  - hides the game title, game label, HUD, nav arrows, camera PiP, settings long-press zone and the mouse cursor
  - only cycles through an allow-list of scenes, default: Paper Fish, Magic Sparkle Trail, Paint Splash, Snow Field, Flower Garden, Jungle. Make the allow-list editable as checkboxes in the settings panel.
  - turns off scoring, combos and timers in any scene that has them (pass a `kidsMode` flag in the game context; Balloons, Whack-a-Critter, Soccer and Fireflies can show nothing on the HUD and never "end" a round), or simply leaves them out of the allow-list. Leaving them out is fine for v1.
  - caps the master volume (setting `kidsVolume`, default 0.6)
- Keyboard scene control on the Mac: `←`/`→` previous/next, `1`–`9` jump to a scene in the current list, `A` toggles auto-cycling every N minutes (setting `autoCycleMinutes`, default 4).
- Make sure no visible UI element can be triggered by motion in kids mode (the kids will wave everywhere).
- Add a dev-only **mouse input**: holding `Shift` makes the mouse position a synthetic blob point in projector space, so I can test scenes without standing in front of the camera.

### 6. README

- Fix the out-of-date bits (it's 11 games, and it uses background subtraction plus blob tracking, not plain frame differencing).
- Add a "Wall projector setup" section: plug in by HDMI and extend the display, pick the camera, keystone the projector then turn auto keystone off, put the webcam beside the lens and tape it down, calibrate with `C`, background with `B`, kids mode with `K`, full screen with `F`. Also: dim the room and stop the Mac sleeping.
- List all the keyboard shortcuts.

## Done means

- With the Logitech plugged in, the app uses it without me touching Chrome settings.
- From a cold start I can go from opening the page to calibrated with the pond running full screen in kids mode in under 2 minutes.
- Waving in front of any part of the picture gets a reaction at that spot in every allow-listed scene, including Flower Garden and Jungle.
- With nobody in front of the wall, Paper Fish runs for 5 minutes with no more than the odd phantom ripple, and switching scenes doesn't produce a burst of false triggers.
- No visible menus, scores or arrows in kids mode.

## Out of scope for now

Floor mode changes, Raspberry Pi support, Arduino buttons, new games. A new game can come afterwards as its own task.
