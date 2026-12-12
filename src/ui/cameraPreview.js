// cameraPreview.js — bottom-left PiP camera view + discreet long-press toggle.
// Shows exactly what the motion detector sees (camera rotation / flip settings
// applied, no extra selfie mirroring).

import { CameraTransform } from '../core/cameraTransform.js';

const STORAGE_KEY = 'wiggle.previewHidden';
const LONG_PRESS_MS = 1500;

export class CameraPreview {
  constructor({ wrap, canvas, toggleZone, video, storage }) {
    this.wrap = wrap;
    this.canvas = canvas;
    this.toggleZone = toggleZone;
    this.video = video;
    this.storage = storage || defaultStorage();
    this.ctx = canvas.getContext('2d');
    this._raf = null;
    this._running = false;
    this._hidden = false;
    this._pressTimer = null;
    this._pressStart = 0;
    this._sized = false;

    this._onDown = this._onDown.bind(this);
    this._onUp = this._onUp.bind(this);
    this._onMove = this._onMove.bind(this);
    this._draw = this._draw.bind(this);
  }

  async init() {
    this._hidden = (await this.storage.get(STORAGE_KEY)) === '1';
    this.wrap.classList.toggle('hidden', this._hidden);

    this.toggleZone.addEventListener('pointerdown', this._onDown);
    this.toggleZone.addEventListener('pointerup', this._onUp);
    this.toggleZone.addEventListener('pointercancel', this._onUp);
    this.toggleZone.addEventListener('pointerleave', this._onUp);
    this.toggleZone.addEventListener('pointermove', this._onMove);
  }

  start() {
    if (this._running) return;
    this._running = true;
    this._draw();
  }

  pause() {
    this._running = false;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = null;
  }

  resume() {
    if (!this._running) this.start();
  }

  destroy() {
    this.pause();
    this.toggleZone.removeEventListener('pointerdown', this._onDown);
    this.toggleZone.removeEventListener('pointerup', this._onUp);
    this.toggleZone.removeEventListener('pointercancel', this._onUp);
    this.toggleZone.removeEventListener('pointerleave', this._onUp);
    this.toggleZone.removeEventListener('pointermove', this._onMove);
  }

  toggle() {
    this._hidden = !this._hidden;
    this.wrap.classList.toggle('hidden', this._hidden);
    this.storage.set(STORAGE_KEY, this._hidden ? '1' : '0');
  }

  _onDown(e) {
    this._pressStart = performance.now();
    this._pressX = e.clientX;
    this._pressY = e.clientY;
    if (this._pressTimer) clearTimeout(this._pressTimer);
    this._pressTimer = setTimeout(() => {
      this.toggle();
      this._pressTimer = null;
    }, LONG_PRESS_MS);
  }

  _onMove(e) {
    if (!this._pressTimer) return;
    const dx = Math.abs(e.clientX - this._pressX);
    const dy = Math.abs(e.clientY - this._pressY);
    if (dx > 16 || dy > 16) {
      clearTimeout(this._pressTimer);
      this._pressTimer = null;
    }
  }

  _onUp() {
    if (this._pressTimer) {
      clearTimeout(this._pressTimer);
      this._pressTimer = null;
    }
  }

  _resizeCanvas() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    this._sized = true;
  }

  _draw() {
    if (!this._running) return;
    if (!this._hidden && this.video && this.video.readyState >= 2) {
      if (!this._sized || this.canvas.clientWidth === 0) {
        this._resizeCanvas();
      }
      if (this.canvas.width > 0) {
        CameraTransform.draw(this.ctx, this.video, this.canvas.width, this.canvas.height);
      }
    }
    this._raf = requestAnimationFrame(this._draw);
  }
}

function defaultStorage() {
  // Falls back to localStorage on the web; Capacitor Preferences plugin can be wired in main.js.
  return {
    get(k) {
      try {
        return Promise.resolve(localStorage.getItem(k));
      } catch {
        return Promise.resolve(null);
      }
    },
    set(k, v) {
      try {
        localStorage.setItem(k, v);
      } catch {}
      return Promise.resolve();
    },
  };
}
