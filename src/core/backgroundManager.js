// backgroundManager.js — holds the reference frame used for background
// subtraction.
//   frame — Uint8 greyscale snapshot from the last capture. Persists across
//           reloads via localStorage (base64 encoded; ~16 KB for 128×96).
//   model — Float32 working copy the motion engine diffs against and slowly
//           updates every sample (adaptive background). Re-seeded from
//           `frame` on every capture / load.

const STORAGE_KEY = 'wiggle.bgframe.v1';

export class BackgroundManager {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.size = width * height;
    this.frame = null; // Uint8ClampedArray of grayscale pixels, or null
    this.model = null; // Float32Array adaptive background, or null
    this.capturedAt = null;
    this._load();
  }

  /** Capture the current transformed frame as the new background reference. */
  capture(imageData) {
    if (!this.frame) this.frame = new Uint8ClampedArray(this.size);
    const data = imageData.data;
    for (let i = 0; i < this.size; i++) {
      const o = i * 4;
      this.frame[i] = (data[o] + data[o + 1] + data[o + 2]) * 0.3333;
    }
    this._seedModel();
    this.capturedAt = Date.now();
    this._save();
  }

  /** Capture from an already-computed greyscale buffer (length width×height). */
  captureGray(gray) {
    if (!this.frame) this.frame = new Uint8ClampedArray(this.size);
    if (!this.model) this.model = new Float32Array(this.size);
    for (let i = 0; i < this.size; i++) {
      this.frame[i] = gray[i];
      this.model[i] = gray[i];
    }
    this.capturedAt = Date.now();
    this._save();
  }

  _seedModel() {
    if (!this.model) this.model = new Float32Array(this.size);
    for (let i = 0; i < this.size; i++) this.model[i] = this.frame[i];
  }

  reset() {
    this.frame = null;
    this.model = null;
    this.capturedAt = null;
    try { localStorage.removeItem(STORAGE_KEY); } catch {}
  }

  isCaptured() {
    return this.frame !== null;
  }

  /**
   * Render the current (adaptive) background into the given 2D context (at
   * sample resolution). Returns true if drawn, false if no background captured.
   */
  drawInto(ctx) {
    if (!this.frame) return false;
    const src = this.model || this.frame;
    const imageData = ctx.getImageData(0, 0, this.width, this.height);
    const data = imageData.data;
    for (let i = 0; i < this.size; i++) {
      const o = i * 4;
      const v = src[i];
      data[o] = v;
      data[o + 1] = v;
      data[o + 2] = v;
      data[o + 3] = 255;
    }
    ctx.putImageData(imageData, 0, 0);
    return true;
  }

  _save() {
    try {
      // Base64-encode the byte array (small: 12288 → ~16KB encoded).
      let s = '';
      for (let i = 0; i < this.size; i++) s += String.fromCharCode(this.frame[i]);
      const payload = { w: this.width, h: this.height, t: this.capturedAt, data: btoa(s) };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (e) {
      console.warn('[bg] save failed', e);
    }
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed.w !== this.width || parsed.h !== this.height) return;
      const bin = atob(parsed.data);
      if (bin.length !== this.size) return;
      this.frame = new Uint8ClampedArray(this.size);
      for (let i = 0; i < this.size; i++) this.frame[i] = bin.charCodeAt(i);
      this._seedModel();
      this.capturedAt = parsed.t || null;
    } catch (e) {
      console.warn('[bg] load failed', e);
    }
  }
}
