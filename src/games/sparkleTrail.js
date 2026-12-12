// Magic Sparkle Trail — emit at each motion point. Pure black.

export default class SparkleTrail {
  static title = 'Magic Sparkle Trail';
  static instrument = 'chime'; // musical touch (see core/musicLayer.js)
  static hud = null;
  static rippleColor = null; // ripple layer cycles its own hue

  constructor({ ctx, motion, particles, viewport }) {
    this.ctx = ctx;
    this.motion = motion;
    this.particles = particles;
    this.viewport = viewport;
  }

  init() {
    this.hue = 280;
    this.bgHue = 200;
  }

  update(dt) {
    const w = this.viewport.w;
    const h = this.viewport.h;
    const points = this.motion.signal.points;
    this.hue = (this.hue + dt * 30) % 360;
    this.bgHue = (this.bgHue + dt * 6) % 360;

    // BIG colorful bursts at every motion point. Each particle gets its own
    // saturated random hue + occasional star-shaped sparkles.
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (!p.alive) continue;
      const n = Math.min(20, 6 + (p.intensity * 22) | 0);
      const cx = p.x * w;
      const cy = p.y * h;
      for (let k = 0; k < n; k++) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * 50;
        const speed = 80 + Math.random() * 140;
        const isStar = Math.random() < 0.18;
        this.particles.spawn({
          x: cx + Math.cos(a) * r,
          y: cy + Math.sin(a) * r,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          life: 1.8 + Math.random() * 1.2,
          size: isStar ? 5 + Math.random() * 5 : 4 + Math.random() * 5,
          color: `hsl(${(Math.random() * 360) | 0}, 100%, 70%)`,
          additive: true,
          drag: 0.3,
          gravity: 12,
          shape: isStar ? 'star' : 'circle',
          spin: (Math.random() - 0.5) * 8,
        });
      }
    }

    this.particles.update(dt);
  }

  render(ctx) {
    const w = this.viewport.w;
    const h = this.viewport.h;
    // Bright slow-shifting pastel gradient — contrast for dark-blob detection.
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, `hsl(${this.bgHue}, 70%, 80%)`);
    bg.addColorStop(1, `hsl(${(this.bgHue + 60) % 360}, 70%, 75%)`);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    this.particles.render(ctx);
  }

  destroy() {}
}
