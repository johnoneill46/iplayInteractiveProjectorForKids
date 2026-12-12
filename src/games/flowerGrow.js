// Flower Garden — low-poly 3D. Six flowers scattered randomly on a meadow.
// Each flower grows independently when stepped on, with its own GROW/BLOOM/WILT loop.

import * as THREE from 'three';
import { disposeScene } from '../core/threeRenderer.js';

const FLOWER_COUNT = 6;
const PETAL_COLORS = [0xff5d8f, 0xffd56b, 0xa78bff, 0x3dffa1, 0x5cc8ff, 0xff8b6c, 0xff3dd6];

export default class FlowerGrow {
  static title = 'Flower Garden';
  static instrument = 'harp'; // musical touch (see core/musicLayer.js)
  static hud = null;
  static rippleColor = '#ffb6e1';
  static bgColor3D = '#bce97a'; // bright meadow — contrast for dark-head detection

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

    const ambient = new THREE.AmbientLight(0xffffff, 0.55);
    const sun = new THREE.DirectionalLight(0xffffff, 0.95);
    sun.position.set(1, 2.5, 1);
    this.scene.add(ambient, sun);

    // Procedural grass tufts scattered for depth
    this._grass = [];
    const tuftGeom = new THREE.ConeGeometry(6, 16, 4);
    const tuftMat = new THREE.MeshLambertMaterial({ color: 0x6fb14a, flatShading: true });
    for (let i = 0; i < 70; i++) {
      const m = new THREE.Mesh(tuftGeom, tuftMat);
      m.position.set(Math.random() * this.viewport.w, 4, Math.random() * this.viewport.h);
      m.rotation.y = Math.random() * Math.PI;
      this.scene.add(m);
      this._grass.push(m);
    }

    this.flowers = [];
    for (let i = 0; i < FLOWER_COUNT; i++) this.flowers.push(this._makeFlower());
    this._layout();
  }

  _makeFlower() {
    const group = new THREE.Group();
    const petalColor = PETAL_COLORS[(Math.random() * PETAL_COLORS.length) | 0];
    const innerColor = lightenHex(petalColor, 0.35);
    const petalCount = 8 + (Math.random() * 6) | 0;

    // Stem — taller and thicker for richer look
    const stemMat = new THREE.MeshLambertMaterial({ color: 0x4cae4c, flatShading: true });
    const stemGeom = new THREE.CylinderGeometry(4, 6, 90, 6);
    const stem = new THREE.Mesh(stemGeom, stemMat);
    stem.position.y = 45;
    group.add(stem);

    // Two leaves on the stem for richer look
    const leafGeom = new THREE.IcosahedronGeometry(28, 0);
    const leaf1 = new THREE.Mesh(leafGeom, stemMat);
    leaf1.scale.set(1.4, 0.32, 0.7);
    leaf1.position.set(0, 32, 20);
    leaf1.rotation.z = -0.45;
    group.add(leaf1);
    const leaf2 = new THREE.Mesh(leafGeom, stemMat);
    leaf2.scale.set(1.4, 0.32, 0.7);
    leaf2.position.set(0, 56, -22);
    leaf2.rotation.z = 0.45;
    leaf2.rotation.y = Math.PI;
    group.add(leaf2);

    // Outer petal ring
    const petalGroup = new THREE.Group();
    petalGroup.position.y = 92;
    const petalMat = new THREE.MeshLambertMaterial({ color: petalColor, flatShading: true });
    const petalGeom = new THREE.IcosahedronGeometry(28, 1);
    const petals = [];
    for (let i = 0; i < petalCount; i++) {
      const a = (i / petalCount) * Math.PI * 2;
      const petal = new THREE.Mesh(petalGeom, petalMat);
      petal.position.set(Math.cos(a) * 34, 0, Math.sin(a) * 34);
      petal.scale.set(1, 0.5, 0.85);
      petal.rotation.y = -a;
      petalGroup.add(petal);
      petals.push(petal);
    }
    // Inner petal ring — half size, offset rotation, lighter color
    const innerMat = new THREE.MeshLambertMaterial({ color: innerColor, flatShading: true });
    const innerCount = Math.max(5, (petalCount / 2) | 0);
    for (let i = 0; i < innerCount; i++) {
      const a = (i / innerCount) * Math.PI * 2 + Math.PI / innerCount;
      const petal = new THREE.Mesh(petalGeom, innerMat);
      petal.position.set(Math.cos(a) * 22, 4, Math.sin(a) * 22);
      petal.scale.set(0.75, 0.45, 0.6);
      petal.rotation.y = -a;
      petalGroup.add(petal);
      petals.push(petal);
    }
    group.add(petalGroup);

    // Core
    const coreMat = new THREE.MeshLambertMaterial({ color: 0xffd56b, flatShading: true });
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(18, 0), coreMat);
    core.position.y = 102;
    core.scale.set(1, 0.65, 1);
    group.add(core);
    // Core dots — small darker spheres on top
    const dotMat = new THREE.MeshLambertMaterial({ color: 0xff9230, flatShading: true });
    const dotGeom = new THREE.SphereGeometry(2.5, 6, 6);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const dot = new THREE.Mesh(dotGeom, dotMat);
      dot.position.set(Math.cos(a) * 7, 108, Math.sin(a) * 7);
      group.add(dot);
    }

    this.scene.add(group);

    return {
      group, petalGroup, core, stem, petals,
      petalColor,
      growth: 0.05 + Math.random() * 0.1,
      phase: 'grow',
      phaseT: 0,
      x: 0, z: 0,
      swayPhase: Math.random() * Math.PI * 2,
      swaySpeed: 1 + Math.random() * 1.2,
      rotSpeed: (Math.random() - 0.5) * 0.4,
    };
  }

  _layout() {
    this._marginX = 60;
    this._marginZ = 60;
    for (const f of this.flowers) this._placeRandomly(f);
  }

  resize() {
    if (!this.scene) return;
    this.three.updateOrthoCamera(this.camera, this.viewport.w, this.viewport.h);
    this._layout();
  }

  _placeRandomly(target) {
    const w = this.viewport.w;
    const h = this.viewport.h;
    const minDist2 = 160 * 160;
    let x = w / 2;
    let z = h / 2;
    for (let tries = 0; tries < 40; tries++) {
      x = this._marginX + Math.random() * (w - this._marginX * 2);
      z = this._marginZ + Math.random() * (h - this._marginZ * 2);
      let ok = true;
      for (const other of this.flowers) {
        if (other === target) continue;
        const dx = other.x - x;
        const dz = other.z - z;
        if (dx * dx + dz * dz < minDist2) { ok = false; break; }
      }
      if (ok) break;
    }
    target.x = x;
    target.z = z;
    target.group.position.set(x, 0, z);
  }

  update(dt) {
    const w = this.viewport.w;
    const h = this.viewport.h;

    for (const f of this.flowers) {
      const local = this.motion.getMotionAt(f.x / w, f.z / h, 0.13);

      f.phaseT += dt;
      if (f.phase === 'grow') {
        f.growth = Math.min(1, f.growth + local * dt * 0.9 + dt * 0.02);
        if (f.growth >= 0.999) {
          f.phase = 'bloom';
          f.phaseT = 0;
          this._burstAt(f);
        }
      } else if (f.phase === 'bloom') {
        f.growth = 1;
        if (f.phaseT > 3 + Math.random() * 1.5) {
          f.phase = 'wilt';
          f.phaseT = 0;
        }
      } else if (f.phase === 'wilt') {
        f.growth = Math.max(0, 1 - f.phaseT * 0.55);
        if (f.growth <= 0.05) {
          this._placeRandomly(f);
          const newColor = PETAL_COLORS[(Math.random() * PETAL_COLORS.length) | 0];
          f.petalColor = newColor;
          // Outer petals get the new color; inner petals get a lighter shade.
          const inner = lightenHex(newColor, 0.35);
          for (let pi = 0; pi < f.petals.length; pi++) {
            const m = f.petals[pi].material;
            // First half are outer, second half are inner (per construction order).
            if (pi < f.petals.length / 2) m.color.setHex(newColor);
            else m.color.setHex(inner);
          }
          f.growth = 0.05;
          f.phase = 'grow';
          f.phaseT = 0;
        }
      }

      f.swayPhase += dt * f.swaySpeed;
      f.group.rotation.y += f.rotSpeed * dt * (0.5 + f.growth);
      const sway = Math.sin(f.swayPhase) * 0.05;
      f.group.rotation.z = sway * 0.5;

      // Apply growth — base scale is bigger so flowers feel huge when bloomed.
      const s = 0.25 + f.growth * 1.5;
      f.group.scale.set(s, s, s);
    }

    // No per-frame particle emission at motion points — the flowers themselves
    // react by growing. Particles fire only on bloom celebration (see _burstAt).
    this.particles.update(dt);
  }

  _burstAt(f) {
    this.audio.sparkle();
    const cx = f.x;
    const cy = f.z;
    this.particles.burst(30, (i, n) => {
      const a = (i / n) * Math.PI * 2;
      return {
        x: cx, y: cy,
        vx: Math.cos(a) * (140 + Math.random() * 180),
        vy: Math.sin(a) * (140 + Math.random() * 180),
        life: 1.6,
        size: 3 + Math.random() * 3,
        color: '#' + f.petalColor.toString(16).padStart(6, '0'),
        additive: true,
        drag: 0.6,
      };
    });
  }

  render3D(three) {
    if (!this.scene) return;
    three.render(this.scene, this.camera);
  }

  render(ctx) {
    // 2D overlay only
    this.particles.render(ctx);
  }

  destroy() {
    if (this.scene) disposeScene(this.scene);
    this.scene = null;
    this.camera = null;
    this.flowers = null;
    this._grass = null;
  }
}

function lightenHex(hex, amt) {
  const r = (hex >> 16) & 0xff;
  const g = (hex >> 8) & 0xff;
  const b = hex & 0xff;
  const mix = (c) => Math.min(255, Math.round(c + (255 - c) * amt));
  return (mix(r) << 16) | (mix(g) << 8) | mix(b);
}
