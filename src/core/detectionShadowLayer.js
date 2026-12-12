// detectionShadowLayer.js — soft blue glow under every detected person/blob.
// Renders on the 2D canvas, between the 3D scene and the games' interactive
// effects. Smooths position + alpha to avoid jitter; one shadow slot per
// motion point. Size optionally scales with blob area.

import { settings } from './settings.js';

const MAX_SHADOWS = 8;

export class DetectionShadowLayer {
  constructor({ motion, viewport }) {
    this.motion = motion;
    this.viewport = viewport;
    this.forceVisible = false; // calibration check view shows the shadow regardless of settings
    this.shadows = new Array(MAX_SHADOWS);
    for (let i = 0; i < MAX_SHADOWS; i++) {
      this.shadows[i] = {
        active: false, id: -1,
        x: 0, y: 0, targetX: 0, targetY: 0,
        alpha: 0, targetAlpha: 0,
        size: 80, targetSize: 80,
      };
    }
  }

  update(dt) {
    if (!this.forceVisible && !settings.get('showShadow')) {
      for (const s of this.shadows) { s.targetAlpha = 0; s.alpha *= 1 - Math.min(1, dt * settings.get('shadowFadeSpeed')); }
      return;
    }
    const points = this.motion.signal.points;
    const baseSize = settings.get('shadowSize');
    const useBlobSize = settings.get('shadowUseBlobSize');
    const w = this.viewport.w;
    const h = this.viewport.h;
    const fadeRate = settings.get('shadowFadeSpeed');
    const smoothK = Math.min(1, dt * 12);
    const fadeK = Math.min(1, dt * fadeRate);

    // Match shadows to points by id (so smoothing follows the same person).
    const usedSlot = new Array(MAX_SHADOWS).fill(false);
    const assign = new Array(points.length).fill(-1);
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (!p.alive) continue;
      let slot = -1;
      // try to match by id
      for (let j = 0; j < MAX_SHADOWS; j++) {
        if (usedSlot[j]) continue;
        if (this.shadows[j].id === p.id) { slot = j; break; }
      }
      // else first unused
      if (slot === -1) {
        for (let j = 0; j < MAX_SHADOWS; j++) {
          if (!usedSlot[j]) { slot = j; break; }
        }
      }
      if (slot !== -1) {
        usedSlot[slot] = true;
        assign[i] = slot;
      }
    }

    for (let i = 0; i < points.length; i++) {
      const slot = assign[i];
      if (slot === -1) continue;
      const p = points[i];
      const s = this.shadows[slot];
      const sz = useBlobSize ? baseSize * (0.5 + Math.min(2.5, p.size * 100)) : baseSize;
      s.id = p.id;
      s.targetX = p.x * w;
      s.targetY = p.y * h;
      s.targetSize = sz;
      s.targetAlpha = 1;
      s.active = true;
    }
    // Decay un-matched slots
    for (let j = 0; j < MAX_SHADOWS; j++) {
      if (!usedSlot[j]) {
        this.shadows[j].targetAlpha = 0;
        if (this.shadows[j].alpha < 0.02) {
          this.shadows[j].active = false;
          this.shadows[j].id = -1;
        }
      }
    }

    // Smooth toward targets
    for (const s of this.shadows) {
      s.x += (s.targetX - s.x) * smoothK;
      s.y += (s.targetY - s.y) * smoothK;
      s.size += (s.targetSize - s.size) * smoothK;
      s.alpha += (s.targetAlpha - s.alpha) * fadeK;
    }
  }

  render(ctx) {
    if (!this.forceVisible && !settings.get('showShadow')) return;
    const color = settings.get('shadowColor');
    const opacity = settings.get('shadowOpacity');

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (const s of this.shadows) {
      if (s.alpha < 0.02) continue;
      const r = s.size;
      const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, r);
      g.addColorStop(0, withAlpha(color, opacity * s.alpha));
      g.addColorStop(0.55, withAlpha(color, opacity * s.alpha * 0.45));
      g.addColorStop(1, withAlpha(color, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  clear() {
    for (const s of this.shadows) {
      s.alpha = 0;
      s.targetAlpha = 0;
      s.active = false;
      s.id = -1;
    }
  }
}

function withAlpha(color, a) {
  // Accept "#rrggbb" or rgb()
  if (color && color.startsWith('#')) {
    const r = parseInt(color.slice(1, 3), 16);
    const g = parseInt(color.slice(3, 5), 16);
    const b = parseInt(color.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${a})`;
  }
  return color;
}
