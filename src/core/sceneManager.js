// sceneManager.js — owns the current game, handles tear-down + load.

export class SceneManager {
  constructor({ canvas, ctx, motion, particles, audio, hud, ripples, three, viewport, music = null }) {
    this.music = music;
    this.canvas = canvas;
    this.ctx = ctx;
    this.motion = motion;
    this.particles = particles;
    this.audio = audio;
    this.hud = hud;
    this.ripples = ripples;
    this.three = three;
    this.viewport = viewport;
    this.current = null;
    this.factories = [];
    this.index = 0;
    this.onLoad = null; // optional (index, Factory) callback after a scene loads
    this.kidsMode = false; // passed to games: no scores / timers / round ends wanted
  }

  registerGames(factories) {
    this.factories = factories;
  }

  count() {
    return this.factories.length;
  }

  /**
   * Load game at index. direction = 'right' (next) | 'left' (prev) | null (initial).
   */
  load(index, direction = null) {
    if (!this.factories.length) return;
    const len = this.factories.length;
    const idx = ((index % len) + len) % len;
    this.index = idx;

    // Tear down current
    if (this.current) {
      try {
        this.current.destroy && this.current.destroy();
      } catch {}
      this.current = null;
    }
    this.particles.clear();

    // Reset transforms & global state
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#0a0e1a';
    c.fillRect(0, 0, this.viewport.w, this.viewport.h);

    const Factory = this.factories[idx];
    if (this.ripples) {
      this.ripples.clear();
      this.ripples.setThemeColor(Factory.rippleColor || null);
    }
    // Set the 3D clear color to whatever this game wants. 2D games can
    // also use it — the 2D canvas above is cleared to transparent so the
    // 3D clear color shows through as the background.
    if (this.three && Factory.bgColor3D) this.three.setClearColor(Factory.bgColor3D);
    else if (this.three) this.three.setClearColor('#101220');

    const game = new Factory({
      canvas: this.canvas,
      ctx: this.ctx,
      motion: this.motion,
      particles: this.particles,
      audio: this.audio,
      hud: this.hud,
      ripples: this.ripples,
      three: this.three,
      viewport: this.viewport,
      kidsMode: this.kidsMode,
      music: this.music,
    });

    game.init && game.init();
    this.current = game;

    if (this.hud) {
      this.hud.setTitle(Factory.title || 'Wiggle');
      this.hud.configure(Factory.hud || null);
    }

    if (direction === 'right') this._slide('slide-in-right');
    else if (direction === 'left') this._slide('slide-in-left');

    if (this.onLoad) {
      try { this.onLoad(idx, Factory); } catch (e) { console.error(e); }
    }
  }

  _slide(cls) {
    this.canvas.classList.remove('slide-in-right', 'slide-in-left');
    // force reflow so animation restarts
    void this.canvas.offsetWidth;
    this.canvas.classList.add(cls);
    setTimeout(() => this.canvas.classList.remove(cls), 380);
  }

  next() {
    this.load(this.index + 1, 'right');
  }

  prev() {
    this.load(this.index - 1, 'left');
  }

  resize(w, h) {
    this.viewport.w = w;
    this.viewport.h = h;
    if (this.current && this.current.resize) this.current.resize(w, h);
  }

  update(dt, t) {
    if (this.current && this.current.update) this.current.update(dt, t);
  }

  render3D() {
    if (this.current && this.current.render3D) {
      this.current.render3D(this.three);
    } else if (this.three) {
      // No 3D scene from this game — just clear the 3D canvas to its bg color.
      this.three.clear();
    }
  }

  render(t) {
    if (this.current && this.current.render) this.current.render(this.ctx, t);
  }

  destroy() {
    if (this.current && this.current.destroy) this.current.destroy();
    this.current = null;
    this.particles.clear();
  }
}
