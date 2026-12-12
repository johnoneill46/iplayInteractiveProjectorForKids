// Fish Swim — origami / paper-fish style. Flat layered shapes (body + accent
// outline + eye) drawn with MeshBasicMaterial so they read as cut-paper from
// above, regardless of lighting. Fish flee from detected motion points.

import * as THREE from 'three';
import { disposeScene } from '../core/threeRenderer.js';

const FISH_COUNT = 14;
const PALETTES = [
  { body: 0xff7eb6, accent: 0xff3d8b }, // pink
  { body: 0xffd16a, accent: 0xffa730 }, // yellow
  { body: 0x6fd0f5, accent: 0x3da8d8 }, // blue
  { body: 0xb38eee, accent: 0x8b5cdf }, // purple
  { body: 0x6fe0a0, accent: 0x2dbe6f }, // mint
  { body: 0xff9d7f, accent: 0xff6b3a }, // coral
  { body: 0xffffff, accent: 0xb0c4d8 }, // white
  { body: 0xfff3a8, accent: 0xffd23d }, // cream
];

function makePaperFishShape(size) {
  const shape = new THREE.Shape();
  shape.moveTo(size, 0);                       // head tip
  shape.lineTo(size * 0.35, size * 0.42);      // forehead
  shape.lineTo(-size * 0.25, size * 0.45);     // back top
  shape.lineTo(-size * 0.78, size * 0.68);     // upper tail tip
  shape.lineTo(-size * 0.5, 0);                // tail notch
  shape.lineTo(-size * 0.78, -size * 0.68);    // lower tail tip
  shape.lineTo(-size * 0.25, -size * 0.45);    // back bottom
  shape.lineTo(size * 0.35, -size * 0.42);     // jaw
  shape.closePath();
  return shape;
}

function makePaperFishGeom(size, depth) {
  return new THREE.ExtrudeGeometry(makePaperFishShape(size), {
    depth,
    bevelEnabled: false,
    curveSegments: 1,
  });
}

export default class FishSwim {
  static title = 'Paper Fish';
  static instrument = 'bubble'; // musical touch (see core/musicLayer.js)
  static hud = null;
  static rippleColor = '#a4eaff';
  static bgColor3D = '#5eb7d8'; // bright aqua

  constructor({ ctx, motion, particles, audio, three, viewport }) {
    this.ctx = ctx;
    this.motion = motion;
    this.particles = particles;
    this.audio = audio;
    this.three = three;
    this.viewport = viewport;
  }

  init() {
    this.scene = new THREE.Scene();
    this.camera = this.three.makeOrthoCamera(this.viewport.w, this.viewport.h);

    // Faint ripple rings on the water surface (decorative)
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xc9eaf6, transparent: true, opacity: 0.4 });
    for (let i = 0; i < 6; i++) {
      const r0 = 40 + i * 28;
      const ringGeom = new THREE.RingGeometry(r0, r0 + 4, 32, 1);
      const ring = new THREE.Mesh(ringGeom, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(Math.random() * this.viewport.w, 0.5, Math.random() * this.viewport.h);
      this.scene.add(ring);
    }

    // Faint paper-texture bubbles scattered (white circles)
    const bubbleMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4 });
    for (let i = 0; i < 18; i++) {
      const bg = new THREE.CircleGeometry(3 + Math.random() * 6, 12);
      const b = new THREE.Mesh(bg, bubbleMat);
      b.rotation.x = -Math.PI / 2;
      b.position.set(Math.random() * this.viewport.w, 0.6, Math.random() * this.viewport.h);
      this.scene.add(b);
    }

    this.fish = [];
    for (let i = 0; i < FISH_COUNT; i++) this.fish.push(this._makeFish());
    this.bubbleTimer = 0;
  }

  _makeFish() {
    const palette = PALETTES[(Math.random() * PALETTES.length) | 0];
    const minDim = Math.min(this.viewport.w, this.viewport.h);
    const size = minDim * (0.055 + Math.random() * 0.035);

    const group = new THREE.Group();

    // Accent outline — slightly larger underlay so the body has a paper-edge feel.
    const outlineGeom = makePaperFishGeom(size * 1.12, 1);
    const outlineMat = new THREE.MeshBasicMaterial({ color: palette.accent });
    const outline = new THREE.Mesh(outlineGeom, outlineMat);
    outline.rotation.x = -Math.PI / 2;
    outline.position.y = 2;
    group.add(outline);

    // Body — flat top paper
    const bodyGeom = makePaperFishGeom(size, 1);
    const bodyMat = new THREE.MeshBasicMaterial({ color: palette.body });
    const body = new THREE.Mesh(bodyGeom, bodyMat);
    body.rotation.x = -Math.PI / 2;
    body.position.y = 4;
    group.add(body);

    // A small triangular fin atop — extra paper-fold detail
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(-size * 0.35, size * 0.05);
    finShape.lineTo(-size * 0.2, size * 0.3);
    finShape.closePath();
    const finGeom = new THREE.ExtrudeGeometry(finShape, { depth: 1, bevelEnabled: false, curveSegments: 1 });
    const finMat = new THREE.MeshBasicMaterial({ color: palette.accent });
    const fin = new THREE.Mesh(finGeom, finMat);
    fin.rotation.x = -Math.PI / 2;
    fin.position.set(size * 0.05, 6, -size * 0.05);
    group.add(fin);

    // Eye dot
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });
    const eye = new THREE.Mesh(new THREE.CircleGeometry(size * 0.085, 16), eyeMat);
    eye.rotation.x = -Math.PI / 2;
    eye.position.set(size * 0.55, 7, -size * 0.18);
    group.add(eye);

    group.position.set(Math.random() * this.viewport.w, 0, 40 + Math.random() * (this.viewport.h - 80));
    this.scene.add(group);

    return {
      group, size, palette,
      vx: (Math.random() < 0.5 ? -1 : 1) * (100 + Math.random() * 60),
      vz: (Math.random() - 0.5) * 80,
      wanderT: 0,
      wanderX: Math.random(),
      wanderZ: Math.random(),
    };
  }

  resize() {
    if (!this.scene) return;
    this.three.updateOrthoCamera(this.camera, this.viewport.w, this.viewport.h);
  }

  update(dt, t) {
    const w = this.viewport.w;
    const h = this.viewport.h;
    const points = this.motion.signal.points;
    const minDim = Math.min(w, h);

    for (const f of this.fish) {
      f.wanderT -= dt;
      if (f.wanderT <= 0) {
        f.wanderT = 2 + Math.random() * 3;
        f.wanderX = Math.random();
        f.wanderZ = Math.random();
      }
      const tx = f.wanderX * w;
      const tz = f.wanderZ * h;
      f.vx += (tx - f.group.position.x) * dt * 0.5;
      f.vz += (tz - f.group.position.z) * dt * 0.5;

      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        if (!p.alive) continue;
        const px = p.x * w;
        const pz = p.y * h;
        const dx = f.group.position.x - px;
        const dz = f.group.position.z - pz;
        const d = Math.sqrt(dx * dx + dz * dz) + 1;
        const range = 0.28 * minDim;
        if (d > range) continue;
        const force = p.intensity * (1 - d / range) * 3200;
        f.vx += (dx / d) * force * dt;
        f.vz += (dz / d) * force * dt;
      }

      f.vx *= 1 - dt * 0.35;
      f.vz *= 1 - dt * 0.35;
      const sp = Math.sqrt(f.vx * f.vx + f.vz * f.vz);
      const minSp = 70;
      const maxSp = 360;
      if (sp > maxSp) { f.vx = (f.vx / sp) * maxSp; f.vz = (f.vz / sp) * maxSp; }
      else if (sp < minSp && sp > 0) { f.vx = (f.vx / sp) * minSp; f.vz = (f.vz / sp) * minSp; }

      f.group.position.x += f.vx * dt;
      f.group.position.z += f.vz * dt;

      if (f.group.position.x < -60) f.group.position.x = w + 60;
      if (f.group.position.x > w + 60) f.group.position.x = -60;
      if (f.group.position.z < 30) { f.group.position.z = 30; f.vz = Math.abs(f.vz); }
      if (f.group.position.z > h - 30) { f.group.position.z = h - 30; f.vz = -Math.abs(f.vz); }

      // Face direction of travel — paper fish only rotate around Y (yaw).
      // No body roll (paper is rigid).
      const targetHeading = Math.atan2(-f.vz, f.vx);
      const cur = f.group.rotation.y;
      let diff = ((targetHeading - cur + Math.PI) % (Math.PI * 2)) - Math.PI;
      f.group.rotation.y = cur + diff * Math.min(1, dt * 5);
    }

    // Bubble — 2D overlay
    this.bubbleTimer -= dt;
    if (this.bubbleTimer <= 0) {
      this.bubbleTimer = 0.2 + Math.random() * 0.25;
      const f = this.fish[(Math.random() * this.fish.length) | 0];
      this.particles.spawn({
        x: f.group.position.x,
        y: f.group.position.z,
        vx: (Math.random() - 0.5) * 12,
        vy: -25 - Math.random() * 25,
        life: 1.6,
        size: 2 + Math.random() * 2,
        color: 'rgba(255, 255, 255, 0.85)',
        additive: true,
        drag: 0.3,
      });
    }

    this.particles.update(dt);
  }

  render3D(three) {
    if (!this.scene) return;
    three.render(this.scene, this.camera);
  }

  render(ctx) {
    this.particles.render(ctx);
  }

  destroy() {
    if (this.scene) disposeScene(this.scene);
    this.scene = null;
    this.camera = null;
    this.fish = null;
  }
}
