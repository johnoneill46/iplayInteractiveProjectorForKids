// calibrationView.js — full-screen click-to-calibrate view (key C).
//
// Flow: the projector flashes a white test pattern, we snapshot the camera
// while it is up (so the projected rectangle is clearly visible and the
// camera view doesn't feed back on itself), then show that frozen camera frame
// scaled to fit. Click the four corners of the bright projected picture in
// order TL, TR, BR, BL. Points can be dragged afterwards to fine-tune.
//
// Keys:  Enter save · Esc cancel · Backspace undo · R reset to identity
//        Space re-flash pattern + new snapshot · L live camera view
//        A automatic (projects a white square in each corner in turn)
//
// Coordinates are normalised 0..1 in the TRANSFORMED camera frame (after
// rotation / flip, stretched to the 4:3 sample aspect) — the same space the
// motion engine's sample canvas and ProjectionCalibrator corners use.

import { CameraTransform } from '../core/cameraTransform.js';
import { solveHomography, applyHomography } from '../core/projectionCalibrator.js';

const SNAP_W = 640;
const SNAP_H = 480;
const AUTO_W = 320;
const AUTO_H = 240;
const FLASH_MS = 1100;   // let webcam auto-exposure settle on the white frame
const AUTO_STEP_MS = 900;
const CORNER_NAMES = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
const CORNER_COLORS = ['#ff5c7a', '#5cc8ff', '#7bf0c8', '#ffd25c'];

export class CalibrationView {
  constructor({ motion, onSave, onClose }) {
    this.motion = motion;
    this.onSave = onSave;
    this.onClose = onClose;
    this.isOpen = false;
    this.points = [];
    this.mode = 'frame';     // 'pattern' | 'frame' | 'auto'
    this.live = false;
    this.message = '';
    this._autoStep = null;   // { kind: 'black' } | { kind: 'square', corner }
    this._token = 0;
    this._drag = -1;

    this.el = document.createElement('div');
    this.el.className = 'calib-overlay';
    this.el.hidden = true;
    this.canvas = document.createElement('canvas');
    this.el.appendChild(this.canvas);
    document.body.appendChild(this.el);
    this.ctx = this.canvas.getContext('2d');

    this.snap = document.createElement('canvas');
    this.snap.width = SNAP_W;
    this.snap.height = SNAP_H;
    this.snapCtx = this.snap.getContext('2d');
    this._hasSnap = false;

    this.autoCanvas = document.createElement('canvas');
    this.autoCanvas.width = AUTO_W;
    this.autoCanvas.height = AUTO_H;
    this.autoCtx = this.autoCanvas.getContext('2d', { willReadFrequently: true });

    this._onKey = this._onKey.bind(this);
    this._onDown = this._onDown.bind(this);
    this._onMove = this._onMove.bind(this);
    this._onUp = this._onUp.bind(this);
    this._frame = this._frame.bind(this);
    this.canvas.addEventListener('pointerdown', this._onDown);
    this.canvas.addEventListener('pointermove', this._onMove);
    this.canvas.addEventListener('pointerup', this._onUp);
    this.canvas.addEventListener('pointercancel', this._onUp);
  }

  open() {
    if (this.isOpen) return;
    this.isOpen = true;
    this.el.hidden = false;
    this.points = [];
    this.live = false;
    this.message = '';
    window.addEventListener('keydown', this._onKey, true);
    this._raf = requestAnimationFrame(this._frame);
    this._flash();
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this._token++;
    this.el.hidden = true;
    window.removeEventListener('keydown', this._onKey, true);
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = null;
    this.onClose && this.onClose();
  }

  // ---- Snapshot / pattern ----

  async _flash() {
    const token = ++this._token;
    this.mode = 'pattern';
    await wait(FLASH_MS);
    if (token !== this._token) return;
    this._snapshot();
    this.mode = 'frame';
  }

  _videoReady() {
    const v = this.motion.videoElement;
    return v && v.readyState >= 2;
  }

  _snapshot() {
    if (!this._videoReady()) return;
    CameraTransform.draw(this.snapCtx, this.motion.videoElement, SNAP_W, SNAP_H);
    this._hasSnap = true;
  }

  // ---- Automatic calibration ----

  async _runAuto() {
    if (!this._videoReady()) { this.message = 'Camera not ready.'; return; }
    const token = ++this._token;
    this.mode = 'auto';
    this.message = '';
    this._autoStep = { kind: 'black' };
    await wait(AUTO_STEP_MS + 300);
    if (token !== this._token) return;
    const dark = this._grabGray();

    const found = [];
    for (let k = 0; k < 4; k++) {
      this._autoStep = { kind: 'square', corner: k };
      await wait(AUTO_STEP_MS);
      if (token !== this._token) return;
      const c = findBrightest(this._grabGray(), dark, AUTO_W, AUTO_H);
      if (!c) {
        this._autoStep = null;
        this.message = `Auto: couldn't see the ${CORNER_NAMES[k]} square. Click the corners instead.`;
        await this._flash();
        return;
      }
      found.push(c);
    }

    // We know where each square's centre sits in projector space, so solve the
    // projector→camera homography from the 4 centres and map the true corners.
    const { sx, sy } = this._squareFrac();
    const proj = [[sx / 2, sy / 2], [1 - sx / 2, sy / 2], [1 - sx / 2, 1 - sy / 2], [sx / 2, 1 - sy / 2]];
    const H = solveHomography(proj, found);
    this._autoStep = null;
    if (!H) {
      this.message = 'Auto: the corners it found were degenerate. Click them instead.';
    } else {
      this.points = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => {
        const p = applyHomography(H, x, y);
        return [clamp01(p.x), clamp01(p.y)];
      });
      this.message = 'Auto found the corners. Drag to adjust, then press Enter to save.';
    }
    await this._flash();
  }

  _squareFrac() {
    const w = window.innerWidth, h = window.innerHeight;
    const s = Math.min(w, h) * 0.16;
    return { sx: s / w, sy: s / h, s };
  }

  _grabGray() {
    CameraTransform.draw(this.autoCtx, this.motion.videoElement, AUTO_W, AUTO_H);
    const d = this.autoCtx.getImageData(0, 0, AUTO_W, AUTO_H).data;
    const g = new Float32Array(AUTO_W * AUTO_H);
    for (let i = 0; i < g.length; i++) {
      const o = i * 4;
      g[i] = (d[o] + d[o + 1] + d[o + 2]) * 0.3333;
    }
    return g;
  }

  // ---- Input ----

  _onKey(e) {
    const k = e.key;
    const handled = ['Enter', 'Escape', 'Backspace', ' ', 'r', 'R', 'a', 'A', 'l', 'L', 'c', 'C'];
    // The view is modal: no key reaches the app underneath while it is open.
    e.stopPropagation();
    if (!handled.includes(k)) return;
    e.preventDefault();
    if (k === 'Escape') { this.close(); return; }
    if (this.mode === 'auto') return; // ignore everything but Esc while auto runs
    if (k === 'Enter') {
      if (this.points.length !== 4) { this.message = `Click all 4 corners first (${this.points.length}/4).`; return; }
      const corners = this.points.map(p => [p[0], p[1]]);
      this.close();
      this.onSave && this.onSave(corners);
    } else if (k === 'Backspace') {
      this.points.pop();
      this.message = '';
    } else if (k === ' ') {
      this.live = false;
      this._flash();
    } else if (k === 'r' || k === 'R') {
      this.motion.calibrator.reset();
      this.points = [];
      this.message = 'Calibration reset to identity (camera = picture).';
    } else if (k === 'a' || k === 'A') {
      this.live = false;
      this._runAuto();
    } else if (k === 'l' || k === 'L') {
      this.live = !this.live;
    }
  }

  _toNorm(e) {
    const r = this._imgRect;
    if (!r) return null;
    const rect = this.canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left - r.x) / r.w;
    const y = (e.clientY - rect.top - r.y) / r.h;
    return [clamp01(x), clamp01(y)];
  }

  _onDown(e) {
    if (this.mode !== 'frame') return;
    const n = this._toNorm(e);
    if (!n) return;
    const r = this._imgRect;
    // Grab an existing point if the press is near one.
    for (let i = 0; i < this.points.length; i++) {
      const dx = (this.points[i][0] - n[0]) * r.w;
      const dy = (this.points[i][1] - n[1]) * r.h;
      if (dx * dx + dy * dy < 22 * 22) {
        this._drag = i;
        this.canvas.setPointerCapture(e.pointerId);
        return;
      }
    }
    if (this.points.length < 4) {
      this.points.push(n);
      this.message = '';
    }
  }

  _onMove(e) {
    if (this._drag < 0) return;
    const n = this._toNorm(e);
    if (n) this.points[this._drag] = n;
  }

  _onUp() { this._drag = -1; }

  // ---- Render ----

  _frame() {
    if (!this.isOpen) return;
    this._raf = requestAnimationFrame(this._frame);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth, h = window.innerHeight;
    if (this.canvas.width !== Math.floor(w * dpr) || this.canvas.height !== Math.floor(h * dpr)) {
      this.canvas.width = Math.floor(w * dpr);
      this.canvas.height = Math.floor(h * dpr);
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (this.mode === 'pattern') return this._drawPattern(ctx, w, h);
    if (this.mode === 'auto') return this._drawAuto(ctx, w, h);
    this._drawFrame(ctx, w, h);
  }

  _drawPattern(ctx, w, h) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    // Thick corner brackets so the corners are unmistakable in the camera image.
    const L = Math.min(w, h) * 0.18;
    const T = Math.max(14, Math.min(w, h) * 0.035);
    for (let i = 0; i < 4; i++) {
      const sx = i === 1 || i === 2 ? -1 : 1;
      const sy = i >= 2 ? -1 : 1;
      const x0 = sx > 0 ? 0 : w;
      const y0 = sy > 0 ? 0 : h;
      ctx.fillStyle = CORNER_COLORS[i];
      ctx.fillRect(sx > 0 ? x0 : x0 - L, sy > 0 ? y0 : y0 - T, L, T);
      ctx.fillRect(sx > 0 ? x0 : x0 - T, sy > 0 ? y0 : y0 - L, T, L);
    }
    ctx.fillStyle = '#333';
    ctx.font = `bold ${Math.round(Math.min(w, h) * 0.05)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Calibrating — taking a camera snapshot…', w / 2, h / 2);
  }

  _drawAuto(ctx, w, h) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    const step = this._autoStep;
    if (step && step.kind === 'square') {
      const { s } = this._squareFrac();
      const c = step.corner;
      const x = c === 1 || c === 2 ? w - s : 0;
      const y = c >= 2 ? h - s : 0;
      ctx.fillStyle = '#fff';
      ctx.fillRect(x, y, s, s);
    }
  }

  _drawFrame(ctx, w, h) {
    ctx.fillStyle = '#05070d';
    ctx.fillRect(0, 0, w, h);

    // Fit the 4:3 camera frame below the instruction band.
    const top = 110, pad = 24;
    const availW = w - pad * 2, availH = h - top - pad;
    let iw = availW, ih = iw * 0.75;
    if (ih > availH) { ih = availH; iw = ih / 0.75; }
    const r = this._imgRect = { x: (w - iw) / 2, y: top + (availH - ih) / 2, w: iw, h: ih };

    if (this.live && this._videoReady()) {
      ctx.save();
      ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
      ctx.translate(r.x, r.y);
      CameraTransform.draw(ctx, this.motion.videoElement, r.w, r.h);
      ctx.restore();
    } else if (this._hasSnap) {
      ctx.drawImage(this.snap, r.x, r.y, r.w, r.h);
    } else {
      ctx.fillStyle = '#222';
      ctx.fillRect(r.x, r.y, r.w, r.h);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(r.x, r.y, r.w, r.h);

    // Current saved calibration, faint + dashed, for reference.
    const cal = this.motion.calibrator;
    if (!cal.isIdentity()) {
      ctx.save();
      ctx.setLineDash([8, 8]);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i <= 4; i++) {
        const c = cal.getCorner(i % 4);
        const px = r.x + c[0] * r.w, py = r.y + c[1] * r.h;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Clicked points + quad
    const pts = this.points;
    if (pts.length > 1) {
      ctx.strokeStyle = '#ffe680';
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const px = r.x + pts[i][0] * r.w, py = r.y + pts[i][1] * r.h;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      if (pts.length === 4) ctx.closePath();
      ctx.stroke();
      if (pts.length === 4) {
        ctx.fillStyle = 'rgba(255, 230, 128, 0.12)';
        ctx.fill();
      }
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < pts.length; i++) {
      const px = r.x + pts[i][0] * r.w, py = r.y + pts[i][1] * r.h;
      ctx.fillStyle = CORNER_COLORS[i];
      ctx.beginPath(); ctx.arc(px, py, 16, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#000';
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.fillText(String(i + 1), px, py + 1);
    }

    // Instructions
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 30px system-ui, sans-serif';
    const head = pts.length < 4
      ? `Click corner ${pts.length + 1}: ${CORNER_NAMES[pts.length].toUpperCase()} of the projected picture`
      : 'All 4 corners set. Press ENTER to save.';
    ctx.fillText(head, w / 2, 46);
    ctx.font = '17px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillText(
      'Enter save · Backspace undo · drag to adjust · Space re-flash · A auto · L live view · R reset · Esc cancel',
      w / 2, 78,
    );
    if (this.message) {
      ctx.fillStyle = '#ffd25c';
      ctx.font = 'bold 17px system-ui, sans-serif';
      ctx.fillText(this.message, w / 2, 100);
    }
    if (this.live) {
      ctx.fillStyle = '#ff5c7a';
      ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('● LIVE', r.x + 10, r.y + 22);
    }
  }
}

/** Centroid (normalised) of the brightest region in `g` relative to `dark`, or null. */
function findBrightest(g, dark, W, H) {
  let max = 0, maxI = -1;
  for (let i = 0; i < g.length; i++) {
    const d = g[i] - dark[i];
    if (d > max) { max = d; maxI = i; }
  }
  if (max < 25 || maxI < 0) return null;
  const thr = max * 0.5;
  // Flood fill from the brightest pixel so stray reflections don't pull the centroid.
  const seen = new Uint8Array(g.length);
  const q = new Int32Array(g.length);
  let qs = 0, qe = 0, sx = 0, sy = 0, sw = 0;
  q[qe++] = maxI; seen[maxI] = 1;
  while (qs < qe) {
    const i = q[qs++];
    const y = (i / W) | 0, x = i - y * W;
    const wgt = g[i] - dark[i];
    sx += (x + 0.5) * wgt; sy += (y + 0.5) * wgt; sw += wgt;
    const n = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
    for (const j of n) {
      if (j < 0 || seen[j]) continue;
      if (g[j] - dark[j] >= thr) { seen[j] = 1; q[qe++] = j; }
    }
  }
  if (sw <= 0 || qe < 4) return null;
  return [sx / sw / W, sy / sw / H];
}

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function wait(ms) { return new Promise(r => setTimeout(r, ms)); }
