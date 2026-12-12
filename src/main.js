// main.js — bootstrap: splash, motion engine, scene manager, loops, UI.

import { MotionEngine } from './motion/motionEngine.js';
import { GameLoop } from './core/gameLoop.js';
import { ParticlePool } from './core/particlePool.js';
import { SceneManager } from './core/sceneManager.js';
import { audio } from './core/audio.js';
import { RippleLayer } from './core/rippleLayer.js';
import { settings } from './core/settings.js';
import { ThreeRenderer } from './core/threeRenderer.js';
import { DetectionShadowLayer } from './core/detectionShadowLayer.js';
import { drawProjectorGrid } from './core/debugOverlay.js';
import { SettingsPanel } from './ui/settingsPanel.js';
import { CameraPreview } from './ui/cameraPreview.js';
import { NavArrows } from './ui/navArrows.js';
import { HUD } from './ui/hud.js';
import { CalibrationView } from './ui/calibrationView.js';

import FlowerGrow from './games/flowerGrow.js';
import FishSwim from './games/fishSwim.js';
import BalloonPop from './games/balloonPop.js';
import CandleBlow from './games/candleBlow.js';
import FireflyCatch from './games/fireflyCatch.js';
import WhackCritter from './games/whackCritter.js';
import SoccerStriker from './games/soccerStriker.js';
import SparkleTrail from './games/sparkleTrail.js';
import PaintSplash from './games/paintSplash.js';
import Jungle from './games/jungle.js';
import SnowField from './games/snowField.js';

const GAMES = [
  FlowerGrow,
  FishSwim,
  BalloonPop,
  CandleBlow,
  FireflyCatch,
  WhackCritter,
  SoccerStriker,
  SparkleTrail,
  PaintSplash,
  Jungle,
  SnowField,
];

const $ = (id) => document.getElementById(id);

const splash = $('splash');
const splashError = $('splash-error');
const splashGrant = $('splash-grant');
const stage = $('stage');
const canvas = $('game-canvas');
const canvas3d = $('game-3d-canvas');
const titleEl = $('game-title');
const hudEl = $('hud');
const labelEl = $('game-label');
const previewWrap = $('preview-wrap');
const previewCanvas = $('preview-canvas');
const previewToggleZone = $('preview-toggle-zone');
const navLeft = $('nav-left');
const navRight = $('nav-right');
const settingsZone = $('settings-zone');

// alpha:true is the default — important so the 3D layer behind shows through.
const ctx = canvas.getContext('2d');

const viewport = { w: 0, h: 0, dpr: 1 };
const motion = new MotionEngine();
const particles = new ParticlePool(600);
const loop = new GameLoop();
const hud = new HUD({ titleEl, hudEl, labelEl });
const ripples = new RippleLayer({ motion, viewport });
const three = new ThreeRenderer(canvas3d);
const detectionShadow = new DetectionShadowLayer({ motion, viewport });
const scene = new SceneManager({
  canvas,
  ctx,
  motion,
  particles,
  audio,
  hud,
  ripples,
  three,
  viewport,
});
scene.registerGames(GAMES);
// A new scene changes what the camera sees on the wall: let the motion engine
// settle and recapture its background instead of reading the change as motion.
scene.onLoad = () => motion.noteSceneChange();

// Dev-only console handle: window.__wiggle.motion.signal etc.
if (import.meta.env && import.meta.env.DEV) window.__wiggle = { motion, scene, settings };

let preview = null;
let navArrows = null;
let settingsPanel = null;
let calibrationView = null;

// Post-calibration "check" overlay: projector-space grid + forced blue shadow.
const CHECK_SECONDS = 10;
let checkUntil = 0;

let toastEl = null;
let toastTimer = null;
function toast(text) {
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.className = 'toast';
    document.body.appendChild(toastEl);
  }
  toastEl.textContent = text;
  toastEl.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1600);
}

function recaptureBackground() {
  toast(motion.captureBackground() ? 'Background captured' : 'Camera not ready');
}

function openCalibration() {
  if (!calibrationView || calibrationView.isOpen) return;
  if (settingsPanel && settingsPanel.open) settingsPanel.close();
  calibrationView.open();
}

function onCalibrationSaved(corners) {
  motion.calibrator.setCorners(corners);
  // Show the check grid straight away so it is part of the captured background,
  // capture the background a second later, then keep the check up for 10 s.
  checkUntil = performance.now() + 1000 + CHECK_SECONDS * 1000;
  detectionShadow.forceVisible = true;
  setTimeout(() => { motion.captureBackground(); }, 1000);
}

function resizeCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  viewport.dpr = dpr;
  viewport.w = rect.width;
  viewport.h = rect.height;
  canvas.width = Math.floor(rect.width * dpr);
  canvas.height = Math.floor(rect.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  three.resize(rect.width, rect.height);
  scene.resize(rect.width, rect.height);
}

function showError(msg) {
  splashError.textContent = msg;
  splashError.hidden = false;
  splashGrant.textContent = 'Try Again';
}

async function startApp() {
  splashError.hidden = true;
  splashGrant.disabled = true;
  splashGrant.textContent = 'Starting…';
  console.log('[wiggle] startApp');

  try {
    audio.ensure();
    audio.resume();
    console.log('[wiggle] requesting camera…');
    await motion.start();
    console.log('[wiggle] camera ready');
  } catch (err) {
    console.error('[wiggle] motion.start failed', err);
    splashGrant.disabled = false;
    splashGrant.textContent = 'Try Again';
    showError(err.message || 'Failed to start camera.');
    return;
  }

  splash.hidden = true;
  stage.hidden = false;

  requestAnimationFrame(() => {
    resizeCanvas();
    boot();
  });
}

let booted = false;
function boot() {
  if (booted) return;
  booted = true;

  preview = new CameraPreview({
    wrap: previewWrap,
    canvas: previewCanvas,
    toggleZone: previewToggleZone,
    video: motion.videoElement,
  });
  preview.init().then(() => {
    preview.start();
    applyShowCamera();
  });

  settingsPanel = new SettingsPanel({
    container: document.body,
    motion,
    audio,
    onCalibrate: openCalibration,
  });

  calibrationView = new CalibrationView({
    motion,
    onSave: onCalibrationSaved,
  });

  // Apply initial settings
  audio.setMuted(!settings.get('sound'));
  settings.subscribe((key) => {
    if (key === 'sound' || key === '*') audio.setMuted(!settings.get('sound'));
    if (key === 'showCamera' || key === '*') applyShowCamera();
  });

  navArrows = new NavArrows({
    leftEl: navLeft,
    rightEl: navRight,
    motion,
    // Force a full resize after every scene switch — guarantees the new game
    // sees current canvas dimensions and transforms.
    onPrev: () => { scene.prev(); resizeCanvas(); },
    onNext: () => { scene.next(); resizeCanvas(); },
  });

  // Load first game, then force a full resize so the new game sees current dims.
  scene.load(0);
  resizeCanvas();

  // Start render loop. Per-frame errors in one game must not freeze the loop —
  // log and keep going so the user can still navigate to a different scene.
  loop.start((dt, t, fps) => {
    // Defensive size check — guaranteed to keep the canvas at the right size
    // even when ResizeObserver / window.resize miss an event (devtools toggling,
    // mobile address-bar collapsing, DPR change, etc.).
    const r = canvas.getBoundingClientRect();
    if (Math.abs(r.width - viewport.w) > 1 || Math.abs(r.height - viewport.h) > 1) {
      resizeCanvas();
    }

    particles.setDegradeFromFps(fps);
    try { navArrows.update(dt); } catch (e) { console.error('[wiggle] nav err', e); }
    try { scene.update(dt, t); } catch (e) { console.error('[wiggle] update err', e); }
    try { ripples.update(dt); } catch (e) { console.error('[wiggle] ripple update err', e); }
    try { detectionShadow.update(dt); } catch (e) { console.error('[wiggle] shadow update err', e); }
    // 3D pass first (renders behind), then 2D overlay (HUD/particles/ripples)
    try { scene.render3D(); } catch (e) { console.error('[wiggle] 3d err', e); }
    // Clear 2D canvas so the 3D layer behind shows through.
    ctx.clearRect(0, 0, viewport.w, viewport.h);
    // Layer order on the 2D canvas: blue shadow → game scene → ripples
    try { detectionShadow.render(ctx); } catch (e) { console.error('[wiggle] shadow render err', e); }
    try { scene.render(t); } catch (e) { console.error('[wiggle] render err', e); }
    try { ripples.render(ctx); } catch (e) { console.error('[wiggle] ripple render err', e); }
    const checking = checkUntil > 0 && performance.now() < checkUntil;
    if (!checking && detectionShadow.forceVisible) { detectionShadow.forceVisible = false; checkUntil = 0; }
    if (checking || settings.get('showDebugOverlay')) {
      const label = checking
        ? `Calibration check — wave! The blue glow should follow your hand (${Math.ceil((checkUntil - performance.now()) / 1000)}s)`
        : null;
      try { drawProjectorGrid(ctx, motion, viewport.w, viewport.h, { label }); } catch (e) { console.error('[wiggle] debug overlay err', e); }
    }
  });

  // Background pause
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('orientationchange', () => setTimeout(resizeCanvas, 200));

  // ResizeObserver catches every size change including ones that don't fire a
  // window resize event (devtools docking, OS scaling change, container reflow).
  // This was the root of the "not full screen" issue.
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => resizeCanvas());
    ro.observe(canvas);
  }

  // S key — settings panel
  document.addEventListener('keydown', (e) => {
    if (e.key === 's' || e.key === 'S') {
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      e.preventDefault();
      settingsPanel.toggle();
    } else if (e.key === 'c' || e.key === 'C') {
      e.preventDefault();
      openCalibration();
    } else if (e.key === 'b' || e.key === 'B') {
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      e.preventDefault();
      recaptureBackground();
    } else if (e.key === 'Escape' && settingsPanel.open) {
      settingsPanel.close();
    }
  });

  // Long-press top-centre as an alternative way to open settings (mobile).
  let settingsTimer = null;
  settingsZone.addEventListener('pointerdown', () => {
    if (settingsTimer) clearTimeout(settingsTimer);
    settingsTimer = setTimeout(() => { settingsPanel.toggle(); settingsTimer = null; }, 700);
  });
  const cancelSettingsTimer = () => { if (settingsTimer) { clearTimeout(settingsTimer); settingsTimer = null; } };
  settingsZone.addEventListener('pointerup', cancelSettingsTimer);
  settingsZone.addEventListener('pointercancel', cancelSettingsTimer);
  settingsZone.addEventListener('pointerleave', cancelSettingsTimer);

  window.addEventListener('beforeunload', () => {
    motion.stop();
    loop.stop();
  });
}

function onVisibility() {
  if (document.hidden) {
    motion.pause();
    loop.pause();
    if (preview) preview.pause();
  } else {
    motion.resume();
    loop.resume();
    if (preview) preview.resume();
  }
}

function applyShowCamera() {
  if (!preview) return;
  const want = settings.get('showCamera');
  // CameraPreview toggle uses an internal hidden flag. Force-align it.
  const isHidden = previewWrap.classList.contains('hidden');
  if (want && isHidden) preview.toggle();
  else if (!want && !isHidden) preview.toggle();
}

splashGrant.addEventListener('click', startApp);

// Allow the user to start by pressing Enter on the splash, too.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !splash.hidden) startApp();
});
