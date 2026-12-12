// audio.js — tiny Web Audio sfx, fully procedural (no asset files).
// Lazy-creates AudioContext on first interaction so mobile autoplay rules are respected.

export class Audio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.volume = 1; // scale on the normal master level (kids mode caps this)
  }

  _masterLevel() {
    return this.muted ? 0 : 0.6 * this.volume;
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master) this.master.gain.value = this._masterLevel();
  }

  enabled() {
    return !!this.ctx && !this.muted;
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master) this.master.gain.value = this._masterLevel();
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  ensure() {
    if (this.ctx) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this._masterLevel();
      this.master.connect(this.ctx.destination);
    } catch {
      this.ctx = null;
    }
  }

  _envelope(node, t0, attack, hold, release, peak = 1) {
    const g = node.gain;
    g.cancelScheduledValues(t0);
    g.setValueAtTime(0.0001, t0);
    g.exponentialRampToValueAtTime(peak, t0 + attack);
    g.setValueAtTime(peak, t0 + attack + hold);
    g.exponentialRampToValueAtTime(0.0001, t0 + attack + hold + release);
  }

  pop() {
    this.ensure();
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(800, t0);
    osc.frequency.exponentialRampToValueAtTime(180, t0 + 0.12);
    this._envelope(gain, t0, 0.005, 0.02, 0.1, 0.4);
    osc.connect(gain).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + 0.16);
  }

  sparkle() {
    this.ensure();
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime;
    const freqs = [880, 1320, 1760];
    freqs.forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      this._envelope(g, t0 + i * 0.04, 0.005, 0.01, 0.18, 0.2);
      o.connect(g).connect(this.master);
      o.start(t0 + i * 0.04);
      o.stop(t0 + 0.4 + i * 0.04);
    });
  }

  whoosh() {
    this.ensure();
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime;
    const bufSize = this.ctx.sampleRate * 0.3;
    const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufSize);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(400, t0);
    filter.frequency.exponentialRampToValueAtTime(2000, t0 + 0.25);
    const g = this.ctx.createGain();
    this._envelope(g, t0, 0.01, 0.05, 0.2, 0.25);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t0);
    src.stop(t0 + 0.3);
  }

  cheer() {
    this.ensure();
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime;
    const notes = [523, 659, 784, 1047];
    notes.forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.value = f;
      this._envelope(g, t0 + i * 0.08, 0.01, 0.06, 0.18, 0.3);
      o.connect(g).connect(this.master);
      o.start(t0 + i * 0.08);
      o.stop(t0 + 0.5 + i * 0.08);
    });
  }

  thud() {
    this.ensure();
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, t0);
    osc.frequency.exponentialRampToValueAtTime(40, t0 + 0.18);
    this._envelope(g, t0, 0.005, 0.02, 0.18, 0.5);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + 0.25);
  }

  /**
   * Play one musical note. instrument: 'marimba' | 'harp' | 'bell' | 'chime' | 'bubble'.
   * pan -1..1 (left..right), vel 0..1. Voices are capped so a crowd of
   * waving children can't pile up hundreds of oscillators.
   */
  note(freq, instrument = 'marimba', pan = 0, vel = 0.7) {
    this.ensure();
    if (!this.ctx || this.muted) return;
    if ((this._voices || 0) >= 12) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = 0.32 * Math.max(0.2, Math.min(1, vel));
    let dest = this.master;
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      p.connect(this.master);
      dest = p;
    }
    out.connect(dest);

    // [ratio, level, decay seconds, waveform]
    const PARTIALS = {
      marimba: [[1, 1, 0.55, 'sine'], [4, 0.25, 0.12, 'sine']],
      harp:    [[1, 1, 0.9, 'triangle'], [2, 0.3, 0.4, 'sine']],
      bell:    [[1, 1, 1.4, 'sine'], [2.76, 0.4, 0.7, 'sine'], [5.4, 0.2, 0.35, 'sine']],
      chime:   [[1, 1, 1.8, 'sine'], [2, 0.35, 1.0, 'sine'], [3, 0.15, 0.6, 'sine']],
      bubble:  [[1, 1, 0.22, 'sine']],
    };
    const parts = PARTIALS[instrument] || PARTIALS.marimba;
    let end = t0;
    for (const [ratio, level, decay, type] of parts) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      const f = freq * ratio;
      if (instrument === 'bubble') {
        // Rising "bloop".
        o.frequency.setValueAtTime(f * 0.55, t0);
        o.frequency.exponentialRampToValueAtTime(f * 1.25, t0 + 0.14);
      } else {
        o.frequency.value = f;
      }
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(level, t0 + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
      o.connect(g).connect(out);
      o.start(t0);
      o.stop(t0 + decay + 0.05);
      if (t0 + decay > end) end = t0 + decay;
      if (ratio === 1) {
        this._voices = (this._voices || 0) + 1;
        o.onended = () => { this._voices--; out.disconnect(); };
      }
    }
  }

  blip() {
    this.ensure();
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'square';
    o.frequency.value = 660;
    this._envelope(g, t0, 0.003, 0.01, 0.06, 0.15);
    o.connect(g).connect(this.master);
    o.start(t0);
    o.stop(t0 + 0.1);
  }
}

export const audio = new Audio();
