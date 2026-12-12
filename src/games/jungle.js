// Jungle — low-poly 3D scene of tropical leaves, a few trees, and small
// animals (monkey, parrot, frog, turtle) that wander and flee from motion.
// Step near a leaf to rustle it (small wobble + sparkle).

import * as THREE from 'three';
import { disposeScene } from '../core/threeRenderer.js';

const LEAF_COLORS = [0x2f8a2f, 0x3fa83f, 0x55b34a, 0x70c258];

export default class Jungle {
  static title = 'Jungle';
  static instrument = 'marimba'; // musical touch (see core/musicLayer.js)
  static hud = null;
  static rippleColor = '#9bff3d';
  static bgColor3D = '#5a8a3a'; // deep jungle floor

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
    const sun = new THREE.DirectionalLight(0xffffff, 0.9);
    sun.position.set(-1, 3, 1);
    this.scene.add(ambient, sun);

    // Floor leaves — many low-poly leaf shapes scattered
    this.leaves = [];
    this._spawnLeaves();

    // Trees — a few tall trunks with leaf canopies
    this._spawnTrees();

    // Animals — wander around, flee from motion
    this.animals = [];
    this._spawnAnimals();
  }

  _spawnLeaves() {
    const w = this.viewport.w;
    const h = this.viewport.h;
    // BIG leaf carpet — fill the jungle floor.
    const count = 260;
    // Two leaf shapes: pointed (cone) and round (flat ellipse) for variety.
    const pointedGeom = new THREE.ConeGeometry(18, 34, 5);
    const roundGeom = new THREE.IcosahedronGeometry(16, 0);
    const sharedMats = LEAF_COLORS.map(c => new THREE.MeshLambertMaterial({ color: c, flatShading: true }));
    for (let i = 0; i < count; i++) {
      const mat = sharedMats[(Math.random() * sharedMats.length) | 0];
      const usePointed = Math.random() < 0.65;
      const leaf = new THREE.Mesh(usePointed ? pointedGeom : roundGeom, mat);
      leaf.position.set(Math.random() * w, 4 + Math.random() * 4, Math.random() * h);
      leaf.rotation.y = Math.random() * Math.PI * 2;
      if (usePointed) leaf.rotation.x = Math.PI / 2 + (Math.random() - 0.5) * 0.4;
      else leaf.scale.set(1, 0.18, 0.85);
      leaf.scale.multiplyScalar(0.45 + Math.random() * 0.85);
      this.scene.add(leaf);
      this.leaves.push({
        mesh: leaf,
        baseY: leaf.position.y,
        baseRot: leaf.rotation.z,
        wobble: Math.random() * Math.PI * 2,
        x: leaf.position.x,
        z: leaf.position.z,
      });
    }
  }

  _spawnTrees() {
    const w = this.viewport.w;
    const h = this.viewport.h;
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x6b4a2e, flatShading: true });
    const canopyMat = new THREE.MeshLambertMaterial({ color: 0x2f7a2c, flatShading: true });
    const count = 6;
    for (let i = 0; i < count; i++) {
      const group = new THREE.Group();
      const trunkH = 90 + Math.random() * 50;
      const trunkR = 9 + Math.random() * 5;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(trunkR * 0.7, trunkR, trunkH, 6), trunkMat);
      trunk.position.y = trunkH / 2;
      group.add(trunk);
      // Canopy — a few overlapping icosahedrons
      for (let j = 0; j < 4; j++) {
        const r = 35 + Math.random() * 20;
        const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), canopyMat);
        blob.position.set((Math.random() - 0.5) * 30, trunkH + r * 0.5, (Math.random() - 0.5) * 30);
        blob.scale.set(1, 0.7, 1);
        group.add(blob);
      }
      group.position.set(Math.random() * w, 0, Math.random() * h);
      this.scene.add(group);
    }
  }

  _spawnAnimals() {
    const w = this.viewport.w;
    const h = this.viewport.h;
    const kinds = [
      { name: 'parrot', body: 0xff5d3d, accent: 0xffd23d, speed: 90, size: 14 },
      { name: 'monkey', body: 0xa07248, accent: 0xfff0d6, speed: 70, size: 16 },
      { name: 'frog', body: 0x3dc868, accent: 0xfff0d6, speed: 50, size: 14 },
      { name: 'turtle', body: 0x4f6b3a, accent: 0xc7b67a, speed: 35, size: 18 },
    ];
    for (const k of kinds) {
      for (let n = 0; n < 2; n++) {
        const group = new THREE.Group();
        const bodyMat = new THREE.MeshLambertMaterial({ color: k.body, flatShading: true });
        const accentMat = new THREE.MeshLambertMaterial({ color: k.accent, flatShading: true });
        const body = new THREE.Mesh(new THREE.IcosahedronGeometry(k.size, 0), bodyMat);
        body.scale.set(1.2, 0.55, 0.9);
        group.add(body);
        const head = new THREE.Mesh(new THREE.IcosahedronGeometry(k.size * 0.55, 0), bodyMat);
        head.position.set(k.size * 1.1, k.size * 0.2, 0);
        group.add(head);
        // accent (eye or shell pattern)
        const eye = new THREE.Mesh(new THREE.SphereGeometry(k.size * 0.12, 6, 6), new THREE.MeshBasicMaterial({ color: 0x000000 }));
        eye.position.set(k.size * 1.4, k.size * 0.35, k.size * 0.25);
        group.add(eye);
        const eye2 = eye.clone();
        eye2.position.z = -k.size * 0.25;
        group.add(eye2);
        // tail/back
        const tail = new THREE.Mesh(new THREE.ConeGeometry(k.size * 0.4, k.size, 4), accentMat);
        tail.rotation.z = -Math.PI / 2;
        tail.position.set(-k.size * 1.2, 0, 0);
        group.add(tail);
        group.position.set(Math.random() * w, k.size * 0.4, Math.random() * h);
        this.scene.add(group);
        this.animals.push({
          group, size: k.size, speed: k.speed,
          vx: (Math.random() - 0.5) * k.speed,
          vz: (Math.random() - 0.5) * k.speed,
          wanderT: 0, wanderX: Math.random(), wanderZ: Math.random(),
          bob: Math.random() * Math.PI * 2,
        });
      }
    }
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

    // Leaves rustle when motion is nearby
    for (const leaf of this.leaves) {
      const local = this.motion.getMotionAt(leaf.x / w, leaf.z / h, 0.06);
      if (local > 0.05) {
        leaf.mesh.position.y = leaf.baseY + Math.sin(leaf.wobble + t * 12) * 6 * local;
        leaf.mesh.rotation.z = Math.sin(leaf.wobble + t * 10) * 0.3 * local;
        if (Math.random() < dt * 6 * local) {
          this.particles.spawn({
            x: leaf.x + (Math.random() - 0.5) * 30,
            y: leaf.z + (Math.random() - 0.5) * 30,
            vx: (Math.random() - 0.5) * 40,
            vy: -30 - Math.random() * 40,
            life: 1,
            size: 2 + Math.random() * 2,
            color: '#9bff3d',
            additive: true,
            drag: 0.5,
            gravity: 30,
          });
        }
      } else {
        leaf.mesh.position.y = leaf.baseY + Math.sin(leaf.wobble + t * 1.5) * 0.5;
        leaf.mesh.rotation.z = leaf.baseRot;
      }
    }

    // Animals — wander + flee from motion
    for (const a of this.animals) {
      a.wanderT -= dt;
      if (a.wanderT <= 0) {
        a.wanderT = 2 + Math.random() * 3;
        a.wanderX = Math.random();
        a.wanderZ = Math.random();
      }
      const tx = a.wanderX * w;
      const tz = a.wanderZ * h;
      a.vx += (tx - a.group.position.x) * dt * 0.4;
      a.vz += (tz - a.group.position.z) * dt * 0.4;

      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        if (!p.alive) continue;
        const px = p.x * w;
        const pz = p.y * h;
        const dx = a.group.position.x - px;
        const dz = a.group.position.z - pz;
        const d = Math.sqrt(dx * dx + dz * dz) + 1;
        const range = 0.22 * minDim;
        if (d > range) continue;
        const force = p.intensity * (1 - d / range) * 3000;
        a.vx += (dx / d) * force * dt;
        a.vz += (dz / d) * force * dt;
      }

      a.vx *= 1 - dt * 0.5;
      a.vz *= 1 - dt * 0.5;
      const sp = Math.sqrt(a.vx * a.vx + a.vz * a.vz);
      const maxSp = a.speed * 4;
      if (sp > maxSp) { a.vx = (a.vx / sp) * maxSp; a.vz = (a.vz / sp) * maxSp; }

      a.group.position.x += a.vx * dt;
      a.group.position.z += a.vz * dt;

      // bounds
      if (a.group.position.x < a.size) { a.group.position.x = a.size; a.vx = Math.abs(a.vx); }
      if (a.group.position.x > w - a.size) { a.group.position.x = w - a.size; a.vx = -Math.abs(a.vx); }
      if (a.group.position.z < a.size) { a.group.position.z = a.size; a.vz = Math.abs(a.vz); }
      if (a.group.position.z > h - a.size) { a.group.position.z = h - a.size; a.vz = -Math.abs(a.vz); }

      // Face direction of motion
      if (sp > 5) {
        const targetHeading = Math.atan2(-a.vz, a.vx);
        const cur = a.group.rotation.y;
        let diff = ((targetHeading - cur + Math.PI) % (Math.PI * 2)) - Math.PI;
        a.group.rotation.y = cur + diff * Math.min(1, dt * 5);
      }
      a.bob += dt * 6;
      a.group.position.y = a.size * 0.4 + Math.sin(a.bob) * 2;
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
    this.leaves = null;
    this.animals = null;
  }
}
