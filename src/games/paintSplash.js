// Paint Splash — wherever a head is detected, splash a colorful paint blob.
// Splats accumulate on an offscreen canvas so the floor fills up with color.
// Slow auto-fade so the floor never saturates completely.

const PALETTE = [
  '#ff3d8b', '#ff8b6c', '#ffd23d', '#9bff3d',
  '#3dffa1', '#3dc8ff', '#8b3dff', '#ff3dd6',
  '#ffffff',
];

export default class PaintSplash {
  static title = 'Paint Splash';
  static instrument = 'marimba'; // musical touch (see core/musicLayer.js)
  static hud = null;
  static rippleColor = null;

  constructor({ ctx, motion, particles, audio, viewport }) {
    this.ctx = ctx;
    this.motion = motion;
    this.particles = particles;
    this.audio = audio;
    this.viewport = viewport;
  }

  init() {
    // Offscreen paint canvas — paints accumulate here.
    this.paint = document.createElement('canvas');
    this.paint.width = this.viewport.w | 0;
    this.paint.height = this.viewport.h | 0;
    this.paintCtx = this.paint.getContext('2d');
    // start with a pale background so the floor isn't black before any paint.
    this.paintCtx.fillStyle = '#1c1f2e';
    this.paintCtx.fillRect(0, 0, this.paint.width, this.paint.height);
    this._fadeT = 0;
  }

  resize() {
    if (!this.paint) return;
    // Copy existing paint to new size
    const old = this.paint;
    const newC = document.createElement('canvas');
    newC.width = this.viewport.w | 0;
    newC.height = this.viewport.h | 0;
    const nctx = newC.getContext('2d');
    nctx.fillStyle = '#1c1f2e';
    nctx.fillRect(0, 0, newC.width, newC.height);
    nctx.drawImage(old, 0, 0, newC.width, newC.height);
    this.paint = newC;
    this.paintCtx = nctx;
  }

  update(dt) {
    const w = this.viewport.w;
    const h = this.viewport.h;
    const minDim = Math.min(w, h);
    const points = this.motion.signal.points;

    // For each motion point, splash a paint blob with debounce.
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (!p.alive) continue;
      if (!this.motion.tryClick(p.x, p.y, 0.25, 0.06)) continue;
      this._splash(p.x * w, p.y * h, minDim * (0.08 + Math.random() * 0.08));
    }

    // Very slow auto-fade — every ~3 s, draw a near-transparent dark over everything.
    this._fadeT += dt;
    if (this._fadeT > 3) {
      this._fadeT = 0;
      this.paintCtx.save();
      this.paintCtx.globalAlpha = 0.06;
      this.paintCtx.fillStyle = '#1c1f2e';
      this.paintCtx.fillRect(0, 0, this.paint.width, this.paint.height);
      this.paintCtx.restore();
    }

    this.particles.update(dt);
  }

  _splash(x, y, baseSize) {
    const color = PALETTE[(Math.random() * PALETTE.length) | 0];
    const ctx = this.paintCtx;

    // Main blob
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, baseSize, 0, Math.PI * 2);
    ctx.fill();

    // Irregular drips around the blob — a few overlapping circles
    const drips = 6 + (Math.random() * 6) | 0;
    for (let i = 0; i < drips; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = baseSize * (0.6 + Math.random() * 0.9);
      const r = baseSize * (0.25 + Math.random() * 0.45);
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Tiny speckles further out
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = baseSize * (1.4 + Math.random() * 1.2);
      const r = baseSize * (0.04 + Math.random() * 0.1);
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, r, 0, Math.PI * 2);
      ctx.fill();
    }

    this.audio.blip();

    // Sparkle particles on top
    this.particles.burst(12, () => ({
      x, y,
      vx: (Math.random() - 0.5) * 240,
      vy: (Math.random() - 0.5) * 240,
      life: 0.5 + Math.random() * 0.3,
      size: 2 + Math.random() * 3,
      color: '#ffffff',
      additive: true,
      drag: 0.7,
    }));
  }

  render(ctx) {
    // Composite the accumulated paint onto the 2D canvas.
    ctx.drawImage(this.paint, 0, 0, this.viewport.w, this.viewport.h);
    this.particles.render(ctx);
  }

  destroy() {
    this.paint = null;
    this.paintCtx = null;
  }
}
