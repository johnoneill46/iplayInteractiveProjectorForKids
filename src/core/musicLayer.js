// musicLayer.js — "musical touch": every child on the wall plays notes as
// they move. Pitch follows height (higher on the wall = higher note), stereo
// pan follows left/right, and the scale is major pentatonic so any jumble of
// notes from two excited toddlers still sounds pleasant.
//
// Each scene can pick its instrument with `static instrument = 'bubble'` etc.
// (see audio.note). Runs on the render loop; plays nothing while settings
// 'musicalTouch' is off.

import { settings } from './settings.js';

// C major pentatonic, C4 … E6
const SCALE_MIDI = [60, 62, 64, 67, 69, 72, 74, 76, 79, 81, 84, 86, 88];
const SCALE = SCALE_MIDI.map(m => 440 * Math.pow(2, (m - 69) / 12));

const PER_POINT_GAP = 0.26;  // s between notes from the same child
const GLOBAL_GAP = 0.08;     // s between any two notes (keeps it musical, not noise)
const MOVE_DIST = 0.05;      // normalised distance a child must move for a new note

export class MusicLayer {
  constructor({ motion, audio }) {
    this.motion = motion;
    this.audio = audio;
    this.instrument = 'harp';
    this._state = new Map(); // point id → { t, x, y, seen }
    this._lastNote = 0;
    this._time = 0;
  }

  setInstrument(name) {
    this.instrument = name || 'harp';
    this._state.clear();
  }

  update(dt) {
    this._time += dt;
    if (!settings.get('musicalTouch')) return;
    const now = this._time;
    const points = this.motion.signal.points;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (!p.alive) continue;
      let st = this._state.get(p.id);
      if (!st) {
        st = { t: -1, x: p.x, y: p.y, seen: now };
        this._state.set(p.id, st);
      }
      st.seen = now;
      const dx = p.x - st.x, dy = p.y - st.y;
      const moved = dx * dx + dy * dy > MOVE_DIST * MOVE_DIST;
      const fresh = st.t < 0;
      if (!(fresh || moved) || now - st.t < PER_POINT_GAP || now - this._lastNote < GLOBAL_GAP) continue;
      this.play(p.x, p.y, 0.45 + p.intensity * 0.5);
      st.t = now; st.x = p.x; st.y = p.y;
    }
    // Forget children we haven't seen for a while.
    if (this._state.size > 16) {
      for (const [id, st] of this._state) if (now - st.seen > 2) this._state.delete(id);
    }
  }

  /** Play the note for projector-space (x, y). Scenes may call this for their own events. */
  play(x, y, vel = 0.7, instrument = this.instrument) {
    const idx = Math.max(0, Math.min(SCALE.length - 1, Math.round((1 - y) * (SCALE.length - 1))));
    this.audio.note(SCALE[idx], instrument, (x * 2 - 1) * 0.8, vel);
    this._lastNote = this._time;
  }
}
