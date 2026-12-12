// settingsPanel.js — debug + settings overlay.
// Press S (or long-press top centre) to toggle.
//
// Sections:
//   • Background — capture / reset / save reference frame + 3 previews
//                  (raw + transformed + mask)
//   • Camera    — rotate (0/90/180/270), flip H/V
//   • Detection — all blob-detection tunables + live overlay preview
//   • Interaction — click/ripple debounce
//   • Calibration — 4 source corners + reset, optional grid overlay
//   • Shadow    — blue detection layer settings
//   • Display   — debug toggles + sound

import { settings } from '../core/settings.js';

export class SettingsPanel {
  constructor({ container, motion, audio, onCalibrate, sceneTitles = [] }) {
    this.sceneTitles = sceneTitles;
    this.container = container;
    this.motion = motion;
    this.audio = audio;
    this.onCalibrate = onCalibrate;
    this.open = false;
    this._raf = null;
    this._build();
  }

  _build() {
    this.el = document.createElement('div');
    this.el.className = 'settings-overlay';
    this.el.hidden = true;

    this.el.innerHTML = `
      <div class="settings-backdrop"></div>
      <div class="settings-card">
        <div class="settings-header">
          <h2>Settings &amp; Debug</h2>
          <button class="settings-close-btn" type="button" aria-label="Close">×</button>
        </div>
        <div class="settings-scroll">
          <!-- BACKGROUND -->
          <section class="settings-section">
            <h3>Background</h3>
            <div class="settings-row">
              <div class="prev-grid prev-grid-3">
                <div class="prev-cell"><canvas class="prev-canvas" data-prev="background"></canvas><div class="prev-label">Background (live)</div></div>
                <div class="prev-cell"><canvas class="prev-canvas" data-prev="transformed"></canvas><div class="prev-label">Current frame</div></div>
                <div class="prev-cell"><canvas class="prev-canvas" data-prev="mask"></canvas><div class="prev-label">Motion mask</div></div>
              </div>
              <div class="prev-grid">
                <div class="prev-cell"><canvas class="prev-canvas" data-prev="raw"></canvas><div class="prev-label">Raw camera</div></div>
                <div class="prev-cell"><canvas class="prev-canvas" data-prev="detection"></canvas><div class="prev-label">Detection overlay</div></div>
              </div>
            </div>
            <div class="settings-buttons">
              <button class="btn-primary" data-act="capture-bg" type="button">Capture Background (B)</button>
              <button class="btn-secondary" data-act="reset-bg" type="button">Reset Background</button>
              <span class="bg-status" data-bg-status></span>
            </div>
            <div class="help">Capture is taken AFTER camera rotation/flip is applied. Stand outside the picture when capturing. The background then keeps learning slowly (see Adaptive background); the mask shows dark red outside the projected area.</div>
          </section>

          <!-- STATS -->
          <section class="settings-section">
            <h3>Stats</h3>
            <div class="stats" data-stats></div>
          </section>

          <!-- Other parameter sections inserted dynamically -->
          <div class="settings-sections"></div>

          <!-- CALIBRATION -->
          <section class="settings-section">
            <h3>Calibration</h3>
            <div class="help">Press <kbd>C</kbd> (or the button) and click the 4 corners of the projected picture in the camera image. The sliders below are for fine adjustment of the 4 source corners (0,0 is top-left of the camera frame).</div>
            <div class="settings-buttons">
              <button class="btn-primary" data-act="calibrate" type="button">Click-to-calibrate (C)</button>
            </div>
            <div class="corners-grid" data-corners></div>
            <div class="settings-buttons">
              <button class="btn-secondary" data-act="reset-cal" type="button">Reset Calibration</button>
            </div>
          </section>
        </div>
        <div class="settings-footer">
          <span class="settings-hint"><kbd>S</kbd> settings · <kbd>C</kbd> calibrate · <kbd>B</kbd> background · <kbd>K</kbd> kids · <kbd>F</kbd> full screen · <kbd>A</kbd> auto-cycle · <kbd>←</kbd><kbd>→</kbd> <kbd>1</kbd>–<kbd>9</kbd> scenes</span>
          <button class="settings-reset-btn" type="button" data-act="reset-all">Reset all settings</button>
        </div>
      </div>
    `;
    this.container.appendChild(this.el);

    // Dynamic param sections
    const sectionsHost = this.el.querySelector('.settings-sections');
    const grouped = {};
    for (const p of settings.params()) {
      (grouped[p.kind] || (grouped[p.kind] = [])).push(p);
    }
    const order = ['kids', 'camera', 'detection', 'background', 'interaction', 'shadow', 'display'];
    const labels = { kids: 'Kids mode & scenes', camera: 'Camera', detection: 'Detection', background: 'Adaptive background', interaction: 'Interaction', shadow: 'Blue shadow', display: 'Display' };
    for (const kind of order) {
      const items = grouped[kind];
      if (!items) continue;
      const sec = document.createElement('section');
      sec.className = 'settings-section';
      const h3 = document.createElement('h3');
      h3.textContent = labels[kind];
      sec.appendChild(h3);
      for (const param of items) sec.appendChild(this._buildControl(param));
      sectionsHost.appendChild(sec);
    }

    // Wire buttons + canvases
    this.previews = {};
    this.el.querySelectorAll('.prev-canvas').forEach(c => { this.previews[c.dataset.prev] = c; });

    this.el.querySelector('.settings-close-btn').addEventListener('click', () => this.close());
    this.el.querySelector('.settings-backdrop').addEventListener('click', () => this.close());
    this.el.addEventListener('click', (e) => {
      const t = e.target;
      if (!t.dataset || !t.dataset.act) return;
      const act = t.dataset.act;
      if (act === 'capture-bg') {
        const ok = this.motion.captureBackground();
        this._refreshBgStatus();
        if (!ok) alert('Camera not ready yet.');
      } else if (act === 'reset-bg') {
        this.motion.resetBackground();
        this._refreshBgStatus();
      } else if (act === 'calibrate') {
        this.close();
        this.onCalibrate && this.onCalibrate();
      } else if (act === 'reset-cal') {
        this.motion.calibrator.reset();
        this._renderCornerControls();
      } else if (act === 'reset-all') {
        settings.reset();
        this._refreshControls();
        this.motion.calibrator.reset();
        this._renderCornerControls();
        this.audio && this.audio.setMuted(!settings.get('sound'));
      }
    });

    this._renderCornerControls();
    this._refreshBgStatus();
    // Keep controls in sync with keyboard shortcuts (K, A, …) while open.
    settings.subscribe(() => { if (this.open) this._refreshControls(); });
  }

  _buildControl(param) {
    const row = document.createElement('div');
    row.className = 'settings-row';
    const val = settings.get(param.key);
    if (param.type === 'scenes') {
      row.innerHTML = `
        <div class="row-head"><span class="label">${param.label}</span></div>
        <div class="scene-checks" data-scenes="${param.key}"></div>
        ${param.help ? `<div class="help">${param.help}</div>` : ''}
      `;
      const host = row.querySelector('.scene-checks');
      for (const title of this.sceneTitles) {
        const label = document.createElement('label');
        label.className = 'bool-row';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.dataset.scene = title;
        input.checked = Array.isArray(val) && val.includes(title);
        const span = document.createElement('span');
        span.className = 'label';
        span.textContent = title;
        label.append(input, span);
        host.appendChild(label);
        input.addEventListener('change', () => {
          const cur = (settings.get(param.key) || []).filter(t => t !== title);
          if (input.checked) cur.push(title);
          settings.set(param.key, cur);
        });
      }
    } else if (param.type === 'camera') {
      row.innerHTML = `
        <div class="row-head"><span class="label">${param.label}</span><span class="value" data-camera-active></span></div>
        <select class="settings-select" data-key="${param.key}"></select>
        ${param.help ? `<div class="help">${param.help}</div>` : ''}
      `;
      const select = row.querySelector('select');
      select.addEventListener('change', () => settings.set(param.key, select.value));
      this._cameraSelect = select;
      this._cameraActive = row.querySelector('[data-camera-active]');
      this._renderCameraOptions();
      this.motion.onCamerasChanged(() => this._renderCameraOptions());
    } else if (param.type === 'bool') {
      row.innerHTML = `
        <label class="bool-row">
          <input type="checkbox" data-key="${param.key}" ${val ? 'checked' : ''} />
          <span class="label">${param.label}</span>
        </label>
        ${param.help ? `<div class="help">${param.help}</div>` : ''}
      `;
      const input = row.querySelector('input');
      input.addEventListener('change', () => {
        settings.set(param.key, input.checked);
        if (param.key === 'sound' && this.audio) this.audio.setMuted(!input.checked);
      });
    } else {
      row.innerHTML = `
        <div class="row-head">
          <span class="label">${param.label}</span>
          <span class="value" data-value="${param.key}">${formatVal(val)}</span>
        </div>
        <input type="range" data-key="${param.key}" min="${param.min}" max="${param.max}" step="${param.step}" value="${val}" />
        ${param.help ? `<div class="help">${param.help}</div>` : ''}
      `;
      const input = row.querySelector('input');
      const valEl = row.querySelector('.value');
      input.addEventListener('input', () => {
        const v = parseFloat(input.value);
        settings.set(param.key, v);
        valEl.textContent = formatVal(v);
      });
    }
    return row;
  }

  _renderCameraOptions() {
    const select = this._cameraSelect;
    if (!select) return;
    const saved = settings.get('cameraDeviceId');
    const cams = this.motion.cameras;
    select.innerHTML = '';
    const auto = document.createElement('option');
    auto.value = '';
    auto.textContent = 'Auto (prefer USB camera)';
    select.appendChild(auto);
    for (const c of cams) {
      const o = document.createElement('option');
      o.value = c.deviceId;
      o.textContent = c.label;
      select.appendChild(o);
    }
    if (saved && !cams.some(c => c.deviceId === saved)) {
      const o = document.createElement('option');
      o.value = saved;
      o.textContent = 'Saved camera (not connected)';
      select.appendChild(o);
    }
    select.value = saved;
    const active = cams.find(c => c.deviceId === this.motion.currentCameraId());
    if (this._cameraActive) this._cameraActive.textContent = active ? `using: ${active.label}` : '';
  }

  _renderCornerControls() {
    const host = this.el.querySelector('[data-corners]');
    host.innerHTML = '';
    const labels = ['TL', 'TR', 'BR', 'BL'];
    for (let i = 0; i < 4; i++) {
      const c = this.motion.calibrator.getCorner(i);
      const card = document.createElement('div');
      card.className = 'corner-card';
      card.innerHTML = `
        <div class="row-head"><span class="label">${labels[i]}</span></div>
        <label><span>X</span><input type="range" data-corner="${i}" data-axis="0" min="0" max="1" step="0.005" value="${c[0]}" /><span class="value" data-cval="${i}-0">${c[0].toFixed(2)}</span></label>
        <label><span>Y</span><input type="range" data-corner="${i}" data-axis="1" min="0" max="1" step="0.005" value="${c[1]}" /><span class="value" data-cval="${i}-1">${c[1].toFixed(2)}</span></label>
      `;
      host.appendChild(card);
    }
    host.querySelectorAll('input[data-corner]').forEach(input => {
      input.addEventListener('input', () => {
        const i = +input.dataset.corner;
        const axis = +input.dataset.axis;
        const v = parseFloat(input.value);
        const cur = this.motion.calibrator.getCorner(i);
        const x = axis === 0 ? v : cur[0];
        const y = axis === 1 ? v : cur[1];
        this.motion.calibrator.setCorner(i, x, y);
        this.el.querySelector(`[data-cval="${i}-${axis}"]`).textContent = v.toFixed(2);
      });
    });
  }

  _refreshControls() {
    this._renderCameraOptions();
    const scenes = settings.get('kidsScenes') || [];
    this.el.querySelectorAll('input[data-scene]').forEach(i => { i.checked = scenes.includes(i.dataset.scene); });
    for (const param of settings.params()) {
      const input = this.el.querySelector(`input[data-key="${param.key}"]`);
      if (!input) continue;
      const v = settings.get(param.key);
      if (param.type === 'bool') input.checked = v;
      else {
        input.value = v;
        const valEl = this.el.querySelector(`[data-value="${param.key}"]`);
        if (valEl) valEl.textContent = formatVal(v);
      }
    }
  }

  _refreshBgStatus() {
    const el = this.el.querySelector('[data-bg-status]');
    if (!el) return;
    if (this.motion.background.isCaptured()) {
      const t = this.motion.background.capturedAt;
      const ago = t ? Math.max(0, Math.round((Date.now() - t) / 1000)) : 0;
      el.textContent = `✓ captured ${ago}s ago`;
      el.className = 'bg-status ok';
    } else {
      el.textContent = '✗ no background';
      el.className = 'bg-status warn';
    }
  }

  toggle() { this.open ? this.close() : this._open(); }
  _open() {
    this.open = true;
    this.el.hidden = false;
    this._refreshBgStatus();
    this._renderCornerControls(); // calibration may have changed via click-to-calibrate
    this._refreshControls();
    this._startPreview();
  }
  close() {
    this.open = false;
    this.el.hidden = true;
    this._stopPreview();
  }

  _resizeCanvas(c) {
    const rect = c.getBoundingClientRect();
    const w = Math.max(2, Math.floor(rect.width));
    const h = Math.max(2, Math.floor(rect.height));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  }

  _startPreview() {
    const draw = () => {
      if (!this.open) return;
      this._raf = requestAnimationFrame(draw);
      this._drawPreviews();
      this._drawStats();
    };
    draw();
  }

  _stopPreview() {
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = null;
  }

  _drawPreviews() {
    const v = this.motion.videoElement;
    const previews = this.previews;

    // RAW
    if (previews.raw && v && v.readyState >= 2) {
      const c = previews.raw;
      this._resizeCanvas(c);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(v, 0, 0, c.width, c.height);
    }

    // TRANSFORMED
    if (previews.transformed) {
      const c = previews.transformed;
      this._resizeCanvas(c);
      const ctx = c.getContext('2d');
      ctx.drawImage(this.motion.getSampleCanvas(), 0, 0, c.width, c.height);
    }

    // BACKGROUND
    if (previews.background) {
      const c = previews.background;
      this._resizeCanvas(c);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height);
      if (this.motion.background.isCaptured()) {
        // Render the stored grayscale frame at native sample size then upscale.
        const tmp = this._bgTmp || (this._bgTmp = document.createElement('canvas'));
        tmp.width = this.motion.background.width;
        tmp.height = this.motion.background.height;
        const tctx = tmp.getContext('2d', { willReadFrequently: true });
        this.motion.background.drawInto(tctx);
        ctx.drawImage(tmp, 0, 0, c.width, c.height);
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.font = '12px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText('not captured', c.width / 2, c.height / 2);
      }
    }

    // MASK
    if (previews.mask) {
      const c = previews.mask;
      this._resizeCanvas(c);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(this.motion.getMaskCanvas(), 0, 0, c.width, c.height);
    }

    // DETECTION OVERLAY — transformed frame + bbox + crosshair
    if (previews.detection) {
      const c = previews.detection;
      this._resizeCanvas(c);
      const ctx = c.getContext('2d');
      ctx.drawImage(this.motion.getSampleCanvas(), 0, 0, c.width, c.height);

      const w = c.width, h = c.height;
      const showBoxes = settings.get('showBlobBoxes');
      const showCenters = settings.get('showCenterPoints');
      ctx.lineWidth = 2;
      ctx.font = 'bold 10px ui-monospace, monospace';
      ctx.textAlign = 'left';
      const points = this.motion.signal.points;
      let alive = 0;
      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        if (!p.alive) continue;
        alive++;
        if (showBoxes) {
          ctx.strokeStyle = '#7bf0c8';
          ctx.fillStyle = 'rgba(123, 240, 200, 0.18)';
          const x = p.bx0 * w, y = p.by0 * h;
          const bw = (p.bx1 - p.bx0) * w, bh = (p.by1 - p.by0) * h;
          ctx.fillRect(x, y, bw, bh);
          ctx.strokeRect(x, y, bw, bh);
        }
        if (showCenters) {
          ctx.fillStyle = '#ffe680';
          ctx.beginPath(); ctx.arc(p.rawX * w, p.rawY * h, 5, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#000';
          ctx.fillText(`#${p.id}`, p.rawX * w + 6, p.rawY * h - 4);
        }
      }
      // calibration grid
      if (settings.get('showCalibrationGrid')) {
        ctx.strokeStyle = 'rgba(255, 230, 110, 0.85)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        const corners = [0, 1, 2, 3].map(i => this.motion.calibrator.getCorner(i));
        for (let i = 0; i < 4; i++) {
          const a = corners[i];
          const b = corners[(i + 1) % 4];
          if (i === 0) ctx.moveTo(a[0] * w, a[1] * h);
          ctx.lineTo(b[0] * w, b[1] * h);
        }
        ctx.stroke();
        const tags = ['TL', 'TR', 'BR', 'BL'];
        ctx.fillStyle = '#ffe680';
        corners.forEach((c, i) => {
          ctx.beginPath(); ctx.arc(c[0] * w, c[1] * h, 6, 0, Math.PI * 2); ctx.fill();
          ctx.fillText(tags[i], c[0] * w + 8, c[1] * h - 6);
        });
      }
      // status pill
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(0, h - 20, 200, 20);
      ctx.fillStyle = '#fff';
      ctx.font = '11px ui-monospace, monospace';
      ctx.fillText(`heads:${alive}  level:${this.motion.signal.level.toFixed(2)}`, 6, h - 6);
    }
  }

  _drawStats() {
    const el = this.el.querySelector('[data-stats]');
    if (!el) return;
    this._refreshBgStatus(); // auto-recaptures happen in the background
    const v = this.motion.videoElement;
    const res = v && v.videoWidth ? `${v.videoWidth}×${v.videoHeight}` : '—';
    const alive = this.motion.signal.points.filter(p => p.alive).length;
    const bg = this.motion.background.isCaptured() ? 'captured' : 'none';
    const st = this.motion.stats;
    const calId = this.motion.calibrator.isIdentity() ? 'identity (default)' : 'custom';
    const cam = this.motion.cameras.find(c => c.deviceId === this.motion.currentCameraId());
    const camLabel = cam ? escapeHtml(cam.label) : '—';
    el.innerHTML = `
      <div class="stat"><span>Camera</span><b>${camLabel}</b></div>
      <div class="stat"><span>Camera res</span><b>${res}</b></div>
      <div class="stat"><span>Detected</span><b>${alive}</b></div>
      <div class="stat"><span>Background</span><b>${bg}</b></div>
      <div class="stat"><span>Calibration</span><b>${calId}</b></div>
      <div class="stat"><span>Brightness gain</span><b>${st.gain.toFixed(2)}</b></div>
      <div class="stat"><span>Active in picture</span><b>${(st.activeFrac * 100).toFixed(1)}%${st.settling ? ' (settling)' : ''}</b></div>
      <div class="stat"><span>Rotation</span><b>${settings.get('cameraRotation')}°  flip ${settings.get('cameraFlipH') ? 'H' : ''}${settings.get('cameraFlipV') ? 'V' : ''}</b></div>
    `;
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function formatVal(v) {
  if (typeof v !== 'number') return String(v);
  if (Number.isInteger(v)) return String(v);
  return v.toFixed(2);
}
