// motionEngine.js
// Multi-person motion detection pipeline:
//   1. Get webcam frame
//   2. Apply camera rotation / flip
//   3. Diff against captured background (fallback: dark-blob when no bg captured)
//   4. Clean motion mask (threshold + small erosion via min-neighbour pass)
//   5. Connected-component blob detection
//   6. Filter by min/max area
//   7. Compute centroid, bounding box, area, intensity
//   8. Apply projection calibration (webcam normalized → projector normalized)
//   9. Track IDs across frames by nearest-centroid matching
//
// Output API (unchanged for backward compat with all 11 games):
//   signal.points[i] — { alive, x, y, intensity, cells, aspect, compactness,
//                        bx0, by0, bx1, by1, id, size, rawX, rawY, timestamp }
// Where x,y are PROJECTOR-space normalized 0..1 (post-mapping). rawX/rawY are
// the source webcam coords for debug.
//   signal.grid / level / centroid, getMotionAt(), getMotionInRect() are also
// in PROJECTOR space: each sample pixel is routed through a lookup table
// (rebuilt when the calibration changes) and pixels outside the projected
// picture are ignored.

import { settings } from '../core/settings.js';
import { CameraTransform } from '../core/cameraTransform.js';
import { BackgroundManager } from '../core/backgroundManager.js';
import { ProjectionCalibrator } from '../core/projectionCalibrator.js';

const SAMPLE_W = 128;
const SAMPLE_H = 96;
const GRID_W = 16;
const GRID_H = 12;
const BLOB_MARGIN = 0.05; // blobs mapped this far outside the projection are still kept

export class MotionEngine {
  constructor() {
    this.sampleRate = settings.get('sampleRate');
    this.sampleInterval = 1000 / this.sampleRate;

    this.video = document.createElement('video');
    this.video.autoplay = true;
    this.video.playsInline = true;
    this.video.muted = true;
    this.video.setAttribute('playsinline', '');
    this.video.setAttribute('muted', '');
    this.video.style.cssText =
      'position:fixed;left:-9999px;top:-9999px;width:2px;height:2px;opacity:0;pointer-events:none;';
    if (document.body) document.body.appendChild(this.video);
    else document.addEventListener('DOMContentLoaded',
      () => document.body.appendChild(this.video), { once: true });

    // Sample canvas — receives the camera-transformed frame.
    this.canvas = document.createElement('canvas');
    this.canvas.width = SAMPLE_W;
    this.canvas.height = SAMPLE_H;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });

    // Mask canvas — exposes the binary motion mask for debug preview.
    this.maskCanvas = document.createElement('canvas');
    this.maskCanvas.width = SAMPLE_W;
    this.maskCanvas.height = SAMPLE_H;
    this.maskCtx = this.maskCanvas.getContext('2d', { willReadFrequently: true });

    this.background = new BackgroundManager(SAMPLE_W, SAMPLE_H);
    this.calibrator = new ProjectionCalibrator();

    this.gridW = GRID_W;
    this.gridH = GRID_H;
    this.grid = new Float32Array(GRID_W * GRID_H);
    this._cellAccum = new Float32Array(GRID_W * GRID_H);

    // Projector-space lookup tables, rebuilt whenever the calibration changes.
    // pixelToCell[i] = grid cell the sample pixel's centre maps into, or -1 if
    // it falls outside the projected picture. _cellNorm[c] = 1 / (#pixels
    // feeding cell c), so perspective doesn't make near cells read hotter.
    this._pixelToCell = new Int16Array(SAMPLE_W * SAMPLE_H);
    this._pixMapX = new Float32Array(SAMPLE_W * SAMPLE_H);
    this._pixMapY = new Float32Array(SAMPLE_W * SAMPLE_H);
    this._cellNorm = new Float32Array(GRID_W * GRID_H);
    this._projPixels = 0;
    this._mapTmp = { x: 0, y: 0 };
    this._buildProjectionLUT();
    this.calibrator.onChange(() => this._buildProjectionLUT());

    // Mask + visited buffers reused per frame.
    this.mask = new Uint8Array(SAMPLE_W * SAMPLE_H);
    this._visited = new Uint8Array(SAMPLE_W * SAMPLE_H);
    this._bfs = new Int32Array(SAMPLE_W * SAMPLE_H);

    this._maxPoints = 8;
    this._points = new Array(this._maxPoints);
    for (let i = 0; i < this._maxPoints; i++) {
      this._points[i] = {
        alive: false, id: -1,
        x: 0.5, y: 0.5,        // mapped projector-normalized
        rawX: 0.5, rawY: 0.5,   // raw webcam-normalized
        intensity: 0,
        cells: 0, aspect: 0, compactness: 0,
        size: 0,
        bx0: 0, by0: 0, bx1: 0, by1: 0,
        timestamp: 0,
        // smoothing state
        _smX: 0.5, _smY: 0.5,
      };
    }
    this._nextId = 1;
    this._prevBlobs = []; // for id matching

    this.signal = {
      level: 0,
      centroid: { x: 0.5, y: 0.5 },
      grid: this.grid,
      gridW: GRID_W,
      gridH: GRID_H,
      delta: { x: 0, y: 0 },
      points: this._points,
    };

    this._lastCentroid = { x: 0.5, y: 0.5 };
    this._running = false;
    this._paused = false;
    this._timer = null;
    this._stream = null;
    this._ready = false;

    // Click debounce history
    this._clickHistorySize = 16;
    this._clickHistory = new Array(this._clickHistorySize);
    for (let i = 0; i < this._clickHistorySize; i++) this._clickHistory[i] = { x: 0, y: 0, expiresAt: -1 };
    this._clickCursor = 0;

    settings.subscribe((key) => {
      if (key === 'sampleRate' || key === '*') {
        this.sampleRate = settings.get('sampleRate');
        this.sampleInterval = 1000 / this.sampleRate;
      }
      if (key === 'cameraDeviceId' || key === '*') {
        const want = this._resolveCameraId();
        if (this._running && (!want || want !== this.currentCameraId())) this._restartStream();
      }
    });
  }

  get videoElement() { return this.video; }

  async start() {
    if (this._running) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Camera API not available in this browser.');
    }
    try {
      this._stream = await this._openStream(settings.get('cameraDeviceId'));
    } catch (err) {
      throw new Error(this._friendlyError(err));
    }
    this.video.srcObject = this._stream;
    this.video.play().catch(() => {});
    await this._waitForVideo(2500);
    this._running = true;
    this._ready = true;
    this._tick();

    // Labels are only available once permission is granted, so pick the
    // preferred camera now and switch to it if the first stream was another one.
    await this.refreshCameras();
    const want = this._resolveCameraId();
    if (want && want !== this.currentCameraId()) this._restartStream();

    if (!this._deviceListener && navigator.mediaDevices.addEventListener) {
      this._deviceListener = () => this._onDeviceChange();
      navigator.mediaDevices.addEventListener('devicechange', this._deviceListener);
    }
  }

  // ---- Camera selection ----

  /** Video inputs from the last enumeration: [{ deviceId, label }]. */
  get cameras() { return this._cameras || []; }

  /** deviceId of the camera feeding the current stream, or ''. */
  currentCameraId() {
    const track = this._stream && this._stream.getVideoTracks()[0];
    if (!track || !track.getSettings) return '';
    return track.getSettings().deviceId || '';
  }

  /** Subscribe to camera-list / active-camera changes. Returns an unsubscribe fn. */
  onCamerasChanged(cb) {
    (this._cameraSubs || (this._cameraSubs = new Set())).add(cb);
    return () => this._cameraSubs.delete(cb);
  }

  _emitCamerasChanged() {
    if (!this._cameraSubs) return;
    for (const cb of this._cameraSubs) { try { cb(this.cameras); } catch (e) { console.error(e); } }
  }

  async refreshCameras() {
    if (!navigator.mediaDevices.enumerateDevices) return this.cameras;
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      this._cameras = all
        .filter(d => d.kind === 'videoinput')
        .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Camera ${i + 1}` }));
    } catch (e) {
      console.warn('[motion] enumerateDevices failed', e);
    }
    this._emitCamerasChanged();
    return this.cameras;
  }

  /**
   * The camera we should be using: the saved one if it is plugged in, else the
   * preferred external camera. Returns '' when there is nothing better than
   * whatever the default constraints picked (e.g. phones: keep the front cam).
   */
  _resolveCameraId() {
    const cams = this.cameras;
    const saved = settings.get('cameraDeviceId');
    if (saved && cams.some(c => c.deviceId === saved)) return saved;
    const external = cams.find(c => /logitech|usb/i.test(c.label));
    if (external) return external.deviceId;
    const BUILT_IN = /facetime|built-in|integrated/i;
    const VIRTUAL = /virtual|obs|snap|continuity|iphone|desk view|ndi|screen/i;
    if (cams.some(c => BUILT_IN.test(c.label))) {
      const other = cams.find(c => !BUILT_IN.test(c.label) && !VIRTUAL.test(c.label));
      if (other) return other.deviceId;
    }
    return '';
  }

  _baseConstraints() {
    return { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } };
  }

  async _openStream(deviceId) {
    if (deviceId) {
      try {
        return await navigator.mediaDevices.getUserMedia({
          video: { ...this._baseConstraints(), deviceId: { exact: deviceId } },
          audio: false,
        });
      } catch (err) {
        console.warn('[motion] could not open camera', deviceId, err);
      }
    }
    return navigator.mediaDevices.getUserMedia({
      video: { ...this._baseConstraints(), facingMode: 'user' },
      audio: false,
    });
  }

  /** Stop the current tracks and reopen with the resolved camera. No page reload. */
  async _restartStream() {
    if (!this._running) return;
    const token = (this._restartToken = (this._restartToken || 0) + 1);
    this._ready = false;
    if (this._stream) { this._stream.getTracks().forEach(t => t.stop()); this._stream = null; }
    let stream;
    try {
      stream = await this._openStream(this._resolveCameraId());
    } catch (err) {
      console.error('[motion] camera restart failed', err);
      return;
    }
    if (token !== this._restartToken || !this._running) {
      stream.getTracks().forEach(t => t.stop());
      return;
    }
    this._stream = stream;
    this.video.srcObject = stream;
    this.video.play().catch(() => {});
    await this._waitForVideo(2500);
    if (token !== this._restartToken) return;
    // The old background belongs to a different camera.
    this.background.reset();
    this._prevBlobs.length = 0;
    this._ready = true;
    this._emitCamerasChanged();
  }

  async _onDeviceChange() {
    await this.refreshCameras();
    const current = this.currentCameraId();
    const stillPresent = this.cameras.some(c => c.deviceId === current);
    const want = this._resolveCameraId();
    if (!stillPresent || (want && want !== current)) this._restartStream();
  }

  _friendlyError(err) {
    const name = err && err.name;
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') return 'Camera permission was denied.';
    if (name === 'NotFoundError') return 'No camera found.';
    if (name === 'NotReadableError') return 'Camera is in use by another app.';
    return 'Could not access the camera.';
  }

  _waitForVideo(timeoutMs = 2500) {
    return new Promise(resolve => {
      let done = false;
      const finish = () => { if (done) return; done = true; this.video.play().catch(() => {}); resolve(); };
      if (this.video.readyState >= 2) return finish();
      this.video.addEventListener('loadedmetadata', finish, { once: true });
      this.video.addEventListener('loadeddata', finish, { once: true });
      this.video.addEventListener('canplay', finish, { once: true });
      setTimeout(finish, timeoutMs);
    });
  }

  pause() { this._paused = true; if (this._timer) { clearTimeout(this._timer); this._timer = null; } }
  resume() { if (!this._running || !this._paused) return; this._paused = false; this._tick(); }
  stop() {
    this._running = false;
    this._restartToken = (this._restartToken || 0) + 1;
    if (this._deviceListener && navigator.mediaDevices.removeEventListener) {
      navigator.mediaDevices.removeEventListener('devicechange', this._deviceListener);
      this._deviceListener = null;
    }
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    if (this._stream) { this._stream.getTracks().forEach(t => t.stop()); this._stream = null; }
    this.video.srcObject = null;
  }

  /** Capture current transformed frame as the background reference. */
  captureBackground() {
    if (!this._ready || this.video.readyState < 2) return false;
    this._drawTransformedFrame();
    const img = this.ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H);
    this.background.capture(img);
    return true;
  }

  resetBackground() { this.background.reset(); }

  /** Returns the mask canvas (for debug preview). */
  getMaskCanvas() { return this.maskCanvas; }

  /** Returns the transformed sample canvas (for debug preview). */
  getSampleCanvas() { return this.canvas; }

  _tick() {
    if (!this._running || this._paused) return;
    try { this._sample(); } catch (e) { console.warn('[motion] tick error', e); }
    this._timer = setTimeout(() => this._tick(), this.sampleInterval);
  }

  _buildProjectionLUT() {
    const counts = new Uint32Array(GRID_W * GRID_H);
    const tmp = this._mapTmp;
    let inside = 0;
    for (let y = 0; y < SAMPLE_H; y++) {
      for (let x = 0; x < SAMPLE_W; x++) {
        const i = y * SAMPLE_W + x;
        this.calibrator.mapInto((x + 0.5) / SAMPLE_W, (y + 0.5) / SAMPLE_H, tmp);
        this._pixMapX[i] = tmp.x;
        this._pixMapY[i] = tmp.y;
        if (tmp.x >= 0 && tmp.x < 1 && tmp.y >= 0 && tmp.y < 1) {
          const cell = ((tmp.y * GRID_H) | 0) * GRID_W + ((tmp.x * GRID_W) | 0);
          this._pixelToCell[i] = cell;
          counts[cell]++;
          inside++;
        } else {
          this._pixelToCell[i] = -1;
        }
      }
    }
    // Cells fed by only a pixel or two are too noisy to trust; leave them at 0.
    for (let c = 0; c < counts.length; c++) this._cellNorm[c] = counts[c] >= 3 ? 1 / counts[c] : 0;
    this._projPixels = inside;
  }

  _drawTransformedFrame() {
    CameraTransform.draw(this.ctx, this.video, SAMPLE_W, SAMPLE_H);
  }

  _sample() {
    if (!this._ready || this.video.readyState < 2) return;

    this._drawTransformedFrame();
    const img = this.ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H);
    const data = img.data;
    const len = SAMPLE_W * SAMPLE_H;

    // Build motion mask.
    const threshold = settings.get('motionThreshold');
    const useBg = settings.get('useBackgroundSubtraction') && this.background.isCaptured();
    const darkness = Math.max(20, 140 - settings.get('darknessThreshold') * 0.6); // fallback mode

    let totalActive = 0;
    let sumX = 0, sumY = 0;
    const cellAccum = this._cellAccum;
    for (let i = 0; i < cellAccum.length; i++) cellAccum[i] = 0;
    const lut = this._pixelToCell;
    const mapX = this._pixMapX;
    const mapY = this._pixMapY;

    // grid / level / centroid are in PROJECTOR space: each active pixel is
    // routed through the calibration LUT; pixels outside the projection are
    // ignored (but stay in the mask for blob detection).
    for (let i = 0; i < len; i++) {
      const o = i * 4;
      const gray = (data[o] + data[o + 1] + data[o + 2]) * 0.3333;
      let active = 0;
      if (useBg) {
        const diff = gray - this.background.frame[i];
        if ((diff < -threshold) || (diff > threshold)) active = 1;
      } else {
        if (gray < darkness) active = 1;
      }
      this.mask[i] = active;
      if (active) {
        const cell = lut[i];
        if (cell >= 0) {
          cellAccum[cell]++;
          totalActive++;
          sumX += mapX[i];
          sumY += mapY[i];
        }
      }
    }

    // Fill mask canvas (visible blue pixels for debug preview).
    const showMask = settings.get('showMaskPreview');
    if (showMask) {
      const maskImg = this.maskCtx.getImageData(0, 0, SAMPLE_W, SAMPLE_H);
      const md = maskImg.data;
      for (let i = 0; i < len; i++) {
        const o = i * 4;
        if (this.mask[i]) { md[o] = 110; md[o+1] = 200; md[o+2] = 255; md[o+3] = 220; }
        else { md[o] = 0; md[o+1] = 0; md[o+2] = 0; md[o+3] = 60; }
      }
      this.maskCtx.putImageData(maskImg, 0, 0);
    }

    // Normalize grid intensities by how many camera pixels feed each cell.
    const cellNorm = this._cellNorm;
    for (let i = 0; i < cellAccum.length; i++) {
      this.grid[i] = Math.min(1, cellAccum[i] * cellNorm[i] * 1.4);
    }

    const level = this._projPixels > 0 ? Math.min(1, totalActive / (this._projPixels * 0.18)) : 0;
    let cx = 0.5, cy = 0.5;
    if (totalActive > 30) {
      cx = sumX / totalActive;
      cy = sumY / totalActive;
    }
    cx = this._lastCentroid.x * 0.5 + cx * 0.5;
    cy = this._lastCentroid.y * 0.5 + cy * 0.5;
    const dx = cx - this._lastCentroid.x;
    const dy = cy - this._lastCentroid.y;
    this._lastCentroid.x = cx;
    this._lastCentroid.y = cy;

    this.signal.level = level;
    this.signal.centroid.x = cx;
    this.signal.centroid.y = cy;
    this.signal.delta.x = dx * 6;
    this.signal.delta.y = dy * 6;

    // Find blobs via connected-component flood fill.
    this._findBlobs();
  }

  _findBlobs() {
    const minA = settings.get('minBlobArea');
    const maxA = settings.get('maxBlobArea');
    const maxPts = Math.min(this._maxPoints, settings.get('maxHeads'));
    const smoothing = settings.get('blobSmoothing');

    const visited = this._visited;
    visited.fill(0);
    const mask = this.mask;
    const bfs = this._bfs;
    const w = SAMPLE_W;
    const h = SAMPLE_H;

    const found = [];
    for (let y = 0; y < h && found.length < this._maxPoints * 3; y++) {
      for (let x = 0; x < w; x++) {
        const start = y * w + x;
        if (!mask[start] || visited[start]) continue;

        let qStart = 0, qEnd = 0;
        bfs[qEnd++] = start;
        visited[start] = 1;
        let minX = x, maxX = x, minY = y, maxY = y;
        let sumX = 0, sumY = 0, area = 0;

        while (qStart < qEnd) {
          const idx = bfs[qStart++];
          const cy2 = (idx / w) | 0;
          const cx2 = idx - cy2 * w;
          area++;
          sumX += cx2; sumY += cy2;
          if (cx2 < minX) minX = cx2;
          if (cx2 > maxX) maxX = cx2;
          if (cy2 < minY) minY = cy2;
          if (cy2 > maxY) maxY = cy2;

          // 4-connected
          if (cx2 > 0)     { const n = idx - 1; if (mask[n] && !visited[n]) { visited[n] = 1; bfs[qEnd++] = n; } }
          if (cx2 < w - 1) { const n = idx + 1; if (mask[n] && !visited[n]) { visited[n] = 1; bfs[qEnd++] = n; } }
          if (cy2 > 0)     { const n = idx - w; if (mask[n] && !visited[n]) { visited[n] = 1; bfs[qEnd++] = n; } }
          if (cy2 < h - 1) { const n = idx + w; if (mask[n] && !visited[n]) { visited[n] = 1; bfs[qEnd++] = n; } }
        }

        if (area >= minA && area <= maxA) {
          const rawX = (sumX / area) / w;
          const rawY = (sumY / area) / h;
          // Drop blobs whose mapped centre is off the projected picture.
          const m = this.calibrator.mapInto(rawX, rawY, this._mapTmp);
          if (m.x < -BLOB_MARGIN || m.x > 1 + BLOB_MARGIN || m.y < -BLOB_MARGIN || m.y > 1 + BLOB_MARGIN) continue;
          const bbW = maxX - minX + 1;
          const bbH = maxY - minY + 1;
          const aspect = Math.min(bbW, bbH) / Math.max(bbW, bbH);
          const compact = area / (bbW * bbH);
          found.push({
            rawX,
            rawY,
            bx0: minX / w, by0: minY / h, bx1: (maxX + 1) / w, by1: (maxY + 1) / h,
            area, aspect, compact,
          });
        }
      }
    }

    // Sort by area desc and cap to maxPts
    found.sort((a, b) => b.area - a.area);
    if (found.length > maxPts) found.length = maxPts;

    // Match to previous blobs by nearest centroid for ID stability.
    const used = new Array(this._prevBlobs.length).fill(false);
    const assignments = new Array(found.length).fill(-1);
    for (let i = 0; i < found.length; i++) {
      let best = -1;
      let bestD2 = 0.04 * 0.04; // matching radius (normalized)
      for (let j = 0; j < this._prevBlobs.length; j++) {
        if (used[j]) continue;
        const p = this._prevBlobs[j];
        const dx = p.rawX - found[i].rawX;
        const dy = p.rawY - found[i].rawY;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2) { bestD2 = d2; best = j; }
      }
      if (best !== -1) { used[best] = true; assignments[i] = best; }
    }

    const now = performance.now() * 0.001;
    for (let i = 0; i < this._maxPoints; i++) {
      const p = this._points[i];
      if (i >= found.length) { p.alive = false; continue; }
      const blob = found[i];
      const mapped = this.calibrator.mapInto(blob.rawX, blob.rawY, this._mapTmp);
      // Blobs within the margin are kept but clamped onto the picture.
      mapped.x = mapped.x < 0 ? 0 : mapped.x > 1 ? 1 : mapped.x;
      mapped.y = mapped.y < 0 ? 0 : mapped.y > 1 ? 1 : mapped.y;

      // Continue ID from previous frame if matched
      let id;
      let smX = mapped.x, smY = mapped.y;
      if (assignments[i] !== -1) {
        const prev = this._prevBlobs[assignments[i]];
        id = prev.id;
        // smoothing
        const s = 1 - smoothing;
        smX = prev._smX * smoothing + mapped.x * s;
        smY = prev._smY * smoothing + mapped.y * s;
      } else {
        id = this._nextId++;
      }

      p.alive = true;
      p.id = id;
      p.rawX = blob.rawX;
      p.rawY = blob.rawY;
      p.x = smX;
      p.y = smY;
      p._smX = smX;
      p._smY = smY;
      p.bx0 = blob.bx0;
      p.by0 = blob.by0;
      p.bx1 = blob.bx1;
      p.by1 = blob.by1;
      p.size = blob.area / (SAMPLE_W * SAMPLE_H); // 0..1 fraction of frame
      p.cells = blob.area; // legacy field name (was grid cells, now pixel count)
      p.aspect = blob.aspect;
      p.compactness = blob.compact;
      p.intensity = Math.min(1, blob.area / 400);
      p.timestamp = now;
    }

    // Store current blobs for next frame's ID matching
    this._prevBlobs.length = 0;
    for (let i = 0; i < found.length; i++) {
      const p = this._points[i];
      this._prevBlobs.push({
        rawX: p.rawX, rawY: p.rawY,
        _smX: p._smX, _smY: p._smY,
        id: p.id,
      });
    }
  }

  // ---- Click debounce ----
  tryClick(normX, normY, cooldown, radius) {
    cooldown = cooldown != null ? cooldown : settings.get('clickCooldown');
    radius = radius != null ? radius : settings.get('clickRadius');
    if (!this.isClickReady(normX, normY, radius)) return false;
    this._recordClick(normX, normY, cooldown);
    return true;
  }

  isClickReady(normX, normY, radius) {
    radius = radius != null ? radius : settings.get('clickRadius');
    const now = performance.now() * 0.001;
    const r2 = radius * radius;
    for (let i = 0; i < this._clickHistorySize; i++) {
      const c = this._clickHistory[i];
      if (c.expiresAt < now) continue;
      const dx = normX - c.x;
      const dy = normY - c.y;
      if (dx * dx + dy * dy < r2) return false;
    }
    return true;
  }

  _recordClick(normX, normY, cooldown) {
    const slot = this._clickCursor;
    this._clickCursor = (this._clickCursor + 1) % this._clickHistorySize;
    const c = this._clickHistory[slot];
    c.x = normX; c.y = normY; c.expiresAt = performance.now() * 0.001 + cooldown;
  }

  // ---- Sampling helpers (unchanged API) ----
  getMotionAt(normX, normY, radius = 0.1) {
    if (normX < 0 || normX > 1 || normY < 0 || normY > 1) return 0;
    const minGx = Math.max(0, Math.floor((normX - radius) * GRID_W));
    const maxGx = Math.min(GRID_W - 1, Math.ceil((normX + radius) * GRID_W));
    const minGy = Math.max(0, Math.floor((normY - radius) * GRID_H));
    const maxGy = Math.min(GRID_H - 1, Math.ceil((normY + radius) * GRID_H));
    let total = 0, weight = 0;
    for (let gy = minGy; gy <= maxGy; gy++) {
      for (let gx = minGx; gx <= maxGx; gx++) {
        const cx = (gx + 0.5) / GRID_W;
        const cy = (gy + 0.5) / GRID_H;
        const dx = cx - normX;
        const dy = cy - normY;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d <= radius) {
          const w = 1 - d / radius;
          total += this.grid[gy * GRID_W + gx] * w;
          weight += w;
        }
      }
    }
    return weight > 0 ? total / weight : 0;
  }

  getMotionInRect(x0, y0, x1, y1) {
    const minGx = Math.max(0, Math.floor(x0 * GRID_W));
    const maxGx = Math.min(GRID_W - 1, Math.ceil(x1 * GRID_W) - 1);
    const minGy = Math.max(0, Math.floor(y0 * GRID_H));
    const maxGy = Math.min(GRID_H - 1, Math.ceil(y1 * GRID_H) - 1);
    let total = 0, cells = 0;
    for (let gy = minGy; gy <= maxGy; gy++) {
      for (let gx = minGx; gx <= maxGx; gx++) {
        total += this.grid[gy * GRID_W + gx];
        cells++;
      }
    }
    return cells > 0 ? total / cells : 0;
  }
}
