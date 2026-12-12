// settings.js — central tunable store. Persists to localStorage.
// Pub/sub so any module can react to changes live.

const STORAGE_KEY = 'wiggle.settings.v1';

export const DEFAULTS = {
  // ---- Camera ----
  cameraDeviceId: '',       // '' = auto (prefer an external/USB camera)
  cameraRotation: 0,        // 0 / 90 / 180 / 270 degrees
  cameraFlipH: false,
  cameraFlipV: false,

  // ---- Detection mode ----
  useBackgroundSubtraction: true, // false → fall back to dark-blob detection

  // ---- Detection (legacy + blob) ----
  darknessThreshold: 90,    // used only when bg subtraction is OFF
  motionThreshold: 26,      // 0..255 absolute pixel diff vs background
  minBlobArea: 80,          // pixels in the 128×96 mask
  maxBlobArea: 4000,        // pixels (rejects giant shadows / full-frame light flips)
  blobSmoothing: 0.55,      // 0..1, exponential smoothing on blob centroid
  maxHeads: 6,              // max concurrent detection points
  sampleRate: 18,           // Hz, camera sample rate
  // Legacy shape filters (unused by blob detector; left for safety)
  minHeadCells: 2,
  maxHeadCells: 14,
  minAspectRatio: 0.3,
  minCompactness: 0.35,

  // ---- Adaptive background ----
  bgLearnRate: 0.03,        // per sample (~18 Hz) where nobody is
  bgLearnInBlobs: 0.002,    // per sample inside / near blobs (~30 s to absorb a still child)
  lightChangeFraction: 0.35,// >this fraction of the picture active at once = lighting change
  autoRecaptureOnSceneChange: true,

  // ---- Interaction ----
  clickCooldown: 0.8,
  clickRadius: 0.1,
  rippleCooldown: 1.2,
  rippleRadius: 0.12,

  // ---- Blue shadow detection layer ----
  showShadow: true,
  shadowSize: 110,          // base radius in projector pixels
  shadowOpacity: 0.55,
  shadowFadeSpeed: 6,
  shadowColor: '#5cc8ff',
  shadowUseBlobSize: true,

  // ---- Kids mode / scene control ----
  kidsMode: false,          // turned on automatically the first time you calibrate
  kidsScenes: ['Paper Fish', 'Magic Sparkle Trail', 'Paint Splash', 'Snow Field', 'Flower Garden', 'Jungle'],
  kidsVolume: 0.6,          // fraction of normal volume while in kids mode
  musicalTouch: true,       // every touch plays a note (scale where any notes sound nice together)
  autoCycle: false,         // A key
  autoCycleMinutes: 4,

  // ---- Display ----
  showDebugOverlay: false,  // draw projector-space grid + points on the stage
  showCalibrationGrid: false,
  showBlobBoxes: true,      // boxes inside debug preview
  showCenterPoints: true,   // crosshair on centroids in debug preview
  showMaskPreview: true,    // motion-mask preview generation
  showCamera: true,
  sound: true,
};

const PARAMS = [
  // CAMERA
  { key: 'cameraDeviceId', label: 'Camera', kind: 'camera', type: 'camera', help: 'Auto prefers an external USB camera (e.g. Logitech) over the built-in FaceTime camera.' },
  { key: 'cameraRotation', label: 'Camera rotation', min: 0, max: 270, step: 90, kind: 'camera', help: 'Rotates the webcam frame in 90° steps before detection.' },
  { key: 'cameraFlipH',    label: 'Flip horizontal', kind: 'camera', type: 'bool' },
  { key: 'cameraFlipV',    label: 'Flip vertical',   kind: 'camera', type: 'bool' },

  // DETECTION
  { key: 'useBackgroundSubtraction', label: 'Background subtraction', kind: 'detection', type: 'bool', help: 'Use captured background reference for motion detection. Falls back to dark-blob if OFF or no background captured.' },
  { key: 'motionThreshold',  label: 'Motion threshold',  min: 8,    max: 80,    step: 1,    kind: 'detection', help: 'Pixel diff vs background. Lower = more sensitive.' },
  { key: 'darknessThreshold',label: 'Darkness threshold (fallback)', min: 30, max: 180, step: 1, kind: 'detection' },
  { key: 'minBlobArea',      label: 'Min blob area (px)', min: 8,    max: 2000,  step: 4,    kind: 'detection', help: 'Smaller blobs are ignored as noise.' },
  { key: 'maxBlobArea',      label: 'Max blob area (px)', min: 200,  max: 12000, step: 50,   kind: 'detection', help: 'Larger blobs are ignored (e.g. light flips).' },
  { key: 'blobSmoothing',    label: 'Smoothing',          min: 0,    max: 0.95,  step: 0.05, kind: 'detection', help: 'Exponential smoothing on centroids. Higher = less jitter.' },
  { key: 'maxHeads',         label: 'Max detection points', min: 1,  max: 8,     step: 1,    kind: 'detection' },
  { key: 'sampleRate',       label: 'Sample rate (Hz)',   min: 8,    max: 30,    step: 1,    kind: 'detection' },

  // ADAPTIVE BACKGROUND
  { key: 'bgLearnRate',        label: 'Learn rate (empty areas)', min: 0, max: 0.2, step: 0.005, kind: 'background', help: 'How fast the background absorbs changes where nobody is. 0 = fixed snapshot.' },
  { key: 'bgLearnInBlobs',     label: 'Learn rate (under people)', min: 0, max: 0.02, step: 0.001, kind: 'background', help: 'Very slow, so someone standing still fades into the background after ~30 s.' },
  { key: 'lightChangeFraction',label: 'Light-change guard', min: 0.1, max: 0.9, step: 0.05, kind: 'background', help: 'If more than this fraction of the picture changes at once, ignore it and relearn quickly.' },
  { key: 'autoRecaptureOnSceneChange', label: 'Recapture on scene change', kind: 'background', type: 'bool', help: 'After switching scene, wait ~1.2 s then recapture the background once things are quiet.' },

  // INTERACTION
  { key: 'clickCooldown',  label: 'Click cooldown (s)',  min: 0.1, max: 3.0, step: 0.05, kind: 'interaction', help: 'Time after a hit before the same spot can fire again.' },
  { key: 'clickRadius',    label: 'Click radius (norm)', min: 0.03, max: 0.3, step: 0.01, kind: 'interaction' },
  { key: 'rippleCooldown', label: 'Ripple cooldown (s)', min: 0.2, max: 4.0, step: 0.05, kind: 'interaction' },
  { key: 'rippleRadius',   label: 'Ripple radius (norm)',min: 0.03, max: 0.3, step: 0.01, kind: 'interaction' },

  // SHADOW
  { key: 'showShadow',         label: 'Enable blue shadow', kind: 'shadow', type: 'bool' },
  { key: 'shadowSize',         label: 'Shadow base size',  min: 30,  max: 300, step: 5,    kind: 'shadow' },
  { key: 'shadowOpacity',      label: 'Shadow opacity',    min: 0.1, max: 1.0, step: 0.05, kind: 'shadow' },
  { key: 'shadowFadeSpeed',    label: 'Fade speed',        min: 1,   max: 15,  step: 0.5,  kind: 'shadow' },
  { key: 'shadowUseBlobSize',  label: 'Scale with blob size', kind: 'shadow', type: 'bool' },

  // KIDS MODE
  { key: 'kidsMode',         label: 'Kids mode (K)', kind: 'kids', type: 'bool', help: 'Hides titles, HUD, arrows, camera preview and the cursor; cycles only the scenes ticked below; caps the volume.' },
  { key: 'kidsScenes',       label: 'Scenes in kids mode', kind: 'kids', type: 'scenes', help: 'Order = order you ticked them in. Scored / timed games are best left out.' },
  { key: 'kidsVolume',       label: 'Kids volume', min: 0, max: 1, step: 0.05, kind: 'kids', help: 'Fraction of normal volume while kids mode is on.' },
  { key: 'musicalTouch',     label: 'Musical touch', kind: 'kids', type: 'bool', help: 'Each child plays notes as they move: higher on the wall = higher note. Each scene has its own instrument.' },
  { key: 'autoCycle',        label: 'Auto-cycle scenes (A)', kind: 'kids', type: 'bool' },
  { key: 'autoCycleMinutes', label: 'Auto-cycle every (min)', min: 1, max: 30, step: 1, kind: 'kids' },

  // DISPLAY
  { key: 'showDebugOverlay',    label: 'Debug overlay on stage',     kind: 'display', type: 'bool', help: 'Draws the projector-space activity grid and detection points on the projected picture.' },
  { key: 'showCalibrationGrid', label: 'Show calibration grid',      kind: 'display', type: 'bool' },
  { key: 'showBlobBoxes',       label: 'Show blob boxes (preview)',  kind: 'display', type: 'bool' },
  { key: 'showCenterPoints',    label: 'Show centers (preview)',     kind: 'display', type: 'bool' },
  { key: 'showMaskPreview',     label: 'Compute mask preview',       kind: 'display', type: 'bool' },
  { key: 'showCamera',          label: 'Show camera preview (PiP)',  kind: 'display', type: 'bool' },
  { key: 'sound',               label: 'Sound effects',              kind: 'display', type: 'bool' },
];

class Settings {
  constructor() {
    this.values = { ...DEFAULTS };
    this._subs = new Set();
    this._load();
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      for (const k of Object.keys(DEFAULTS)) {
        if (parsed[k] !== undefined) this.values[k] = parsed[k];
      }
    } catch {}
  }

  _save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.values)); } catch {}
  }

  get(key) { return this.values[key]; }

  set(key, value) {
    if (this.values[key] === value) return;
    this.values[key] = value;
    this._save();
    for (const cb of this._subs) {
      try { cb(key, value, this.values); } catch (e) { console.error(e); }
    }
  }

  reset() {
    this.values = { ...DEFAULTS };
    this._save();
    for (const cb of this._subs) {
      try { cb('*', null, this.values); } catch (e) { console.error(e); }
    }
  }

  subscribe(cb) { this._subs.add(cb); return () => this._subs.delete(cb); }
  params() { return PARAMS; }
}

export const settings = new Settings();
