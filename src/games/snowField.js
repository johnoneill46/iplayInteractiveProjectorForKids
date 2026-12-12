// Snow Field — 3D low-poly winter scene. Snowflakes drift down across the
// floor, snowmen scattered, frosty pines. Step on the snow to stamp a
// glowing footprint and burst snowflakes outward.

import * as THREE from 'three';
import { disposeScene } from '../core/threeRenderer.js';

const SNOWMAN_COUNT = 4;
const PINE_COUNT = 8;
const FLAKE_COUNT = 110;

export default class SnowField {
  static title = 'Snow Field';
  static instrument = 'bell'; // musical touch (see core/musicLayer.js)
  static hud = null;
  static rippleColor = '#ffffff';
  static bgColor3D = '#e9f0fa'; // very light wintery sky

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

    const ambient = new THREE.AmbientLight(0xffffff, 0.7);
    const sun = new THREE.DirectionalLight(0xffeed8, 0.85);
    sun.position.set(1, 3, 1);
    this.scene.add(ambient, sun);

    // Snowy ground patches — slightly lighter blobs to texture the floor
    const patchMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 });
    for (let i = 0; i < 22; i++) {
      const g = new THREE.CircleGeometry(20 + Math.random() * 50, 12);
      const m = new THREE.Mesh(g, patchMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(Math.random() * this.viewport.w, 0.5, Math.random() * this.viewport.h);
      this.scene.add(m);
    }

    // Pines — tall blue-green cones, lightly snow-capped
    this._spawnPines();
    // Snowmen
    this.snowmen = [];
    this._spawnSnowmen();
    // Falling snowflakes
    this._spawnFlakes();
  }

  _spawnPines() {
    const w = this.viewport.w;
    const h = this.viewport.h;
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x5a3a25, flatShading: true });
    const pineMat = new THREE.MeshLambertMaterial({ color: 0x3a6a4a, flatShading: true });
    const snowMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
    for (let i = 0; i < PINE_COUNT; i++) {
      const group = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(5, 7, 30, 6), trunkMat);
      trunk.position.y = 15;
      group.add(trunk);
      // Three stacked cones
      const sizes = [40, 32, 24];
      const yPos = [40, 70, 95];
      for (let j = 0; j < 3; j++) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(sizes[j], 30, 6), pineMat);
        cone.position.y = yPos[j];
        group.add(cone);
        // Snow cap on each cone
        const cap = new THREE.Mesh(new THREE.ConeGeometry(sizes[j] * 0.55, sizes[j] * 0.45, 6), snowMat);
        cap.position.y = yPos[j] + sizes[j] * 0.3;
        group.add(cap);
      }
      group.position.set(Math.random() * w, 0, Math.random() * h);
      group.scale.setScalar(0.7 + Math.random() * 0.6);
      this.scene.add(group);
    }
  }

  _spawnSnowmen() {
    const w = this.viewport.w;
    const h = this.viewport.h;
    const bodyMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
    const buttonMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
    const noseMat = new THREE.MeshBasicMaterial({ color: 0xff7b3d });
    const hatMat = new THREE.MeshLambertMaterial({ color: 0x222233, flatShading: true });
    const scarfColors = [0xff5d8f, 0xff8b6c, 0xa78bff, 0x5cc8ff];

    for (let i = 0; i < SNOWMAN_COUNT; i++) {
      const group = new THREE.Group();
      // bottom ball
      const bottom = new THREE.Mesh(new THREE.IcosahedronGeometry(24, 1), bodyMat);
      bottom.position.y = 24;
      group.add(bottom);
      // middle ball
      const middle = new THREE.Mesh(new THREE.IcosahedronGeometry(18, 1), bodyMat);
      middle.position.y = 24 + 22 + 16;
      group.add(middle);
      // head
      const head = new THREE.Mesh(new THREE.IcosahedronGeometry(13, 1), bodyMat);
      head.position.y = 24 + 22 + 32 + 12;
      group.add(head);
      // hat — cylinder + brim
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(18, 18, 2, 12), hatMat);
      brim.position.y = head.position.y + 12;
      group.add(brim);
      const topHat = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 14, 10), hatMat);
      topHat.position.y = head.position.y + 20;
      group.add(topHat);
      // eyes
      const eyeGeom = new THREE.SphereGeometry(1.6, 6, 6);
      const eyeL = new THREE.Mesh(eyeGeom, buttonMat);
      eyeL.position.set(-4, head.position.y + 2, 11);
      group.add(eyeL);
      const eyeR = new THREE.Mesh(eyeGeom, buttonMat);
      eyeR.position.set(4, head.position.y + 2, 11);
      group.add(eyeR);
      // nose (carrot)
      const nose = new THREE.Mesh(new THREE.ConeGeometry(2, 8, 5), noseMat);
      nose.rotation.x = Math.PI / 2;
      nose.position.set(0, head.position.y - 2, 13);
      group.add(nose);
      // buttons
      const buttonGeom = new THREE.SphereGeometry(2, 6, 6);
      for (let b = 0; b < 3; b++) {
        const button = new THREE.Mesh(buttonGeom, buttonMat);
        button.position.set(0, middle.position.y + 6 - b * 6, 17);
        group.add(button);
      }
      // scarf
      const scarfColor = scarfColors[(Math.random() * scarfColors.length) | 0];
      const scarf = new THREE.Mesh(new THREE.TorusGeometry(15, 4, 6, 16),
        new THREE.MeshLambertMaterial({ color: scarfColor, flatShading: true }));
      scarf.rotation.x = Math.PI / 2;
      scarf.position.y = middle.position.y + 18;
      group.add(scarf);

      group.position.set(40 + Math.random() * (w - 80), 0, 80 + Math.random() * (h - 160));
      group.scale.setScalar(0.8 + Math.random() * 0.4);
      group.rotation.y = Math.random() * Math.PI * 2;
      this.scene.add(group);

      this.snowmen.push({ group, bob: Math.random() * Math.PI * 2 });
    }
  }

  _spawnFlakes() {
    const w = this.viewport.w;
    const h = this.viewport.h;
    this.flakes = [];
    const flakeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const flakeGeom = new THREE.SphereGeometry(2.5, 6, 6);
    for (let i = 0; i < FLAKE_COUNT; i++) {
      const flake = new THREE.Mesh(flakeGeom, flakeMat);
      flake.position.set(Math.random() * w, 50 + Math.random() * 300, Math.random() * h);
      flake.scale.setScalar(0.6 + Math.random() * 1.4);
      this.scene.add(flake);
      this.flakes.push({
        mesh: flake,
        vx: (Math.random() - 0.5) * 12,
        vy: -15 - Math.random() * 25,
        vz: (Math.random() - 0.5) * 8,
        swayPhase: Math.random() * Math.PI * 2,
      });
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

    // Snowflakes drift down
    for (const f of this.flakes) {
      f.swayPhase += dt * 2;
      f.mesh.position.x += (f.vx + Math.sin(f.swayPhase) * 6) * dt;
      f.mesh.position.z += f.vz * dt;
      f.mesh.position.y += f.vy * dt;
      // recycle when below floor
      if (f.mesh.position.y < 2) {
        f.mesh.position.set(Math.random() * w, 200 + Math.random() * 200, Math.random() * h);
      }
      if (f.mesh.position.x < -20) f.mesh.position.x = w + 20;
      if (f.mesh.position.x > w + 20) f.mesh.position.x = -20;
    }

    // Snowmen subtle bob + face the nearest motion (look-at)
    for (const s of this.snowmen) {
      s.bob += dt * 1.4;
      s.group.position.y = Math.sin(s.bob) * 1.5;
      // find nearest active motion point
      let bestD2 = Infinity;
      let bx = 0, bz = 0, found = false;
      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        if (!p.alive) continue;
        const dx = p.x * w - s.group.position.x;
        const dz = p.y * h - s.group.position.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) { bestD2 = d2; bx = dx; bz = dz; found = true; }
      }
      if (found) {
        const target = Math.atan2(bx, bz);
        const cur = s.group.rotation.y;
        let diff = ((target - cur + Math.PI) % (Math.PI * 2)) - Math.PI;
        s.group.rotation.y = cur + diff * Math.min(1, dt * 3);
      }
    }

    // Footprints + snow burst at each motion point (debounced)
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (!p.alive) continue;
      if (!this.motion.tryClick(p.x, p.y, 0.35, 0.08)) continue;
      const x = p.x * w;
      const y = p.y * h;
      this.audio.blip();
      // Burst of white snow particles outward
      this.particles.burst(22, () => ({
        x, y,
        vx: (Math.random() - 0.5) * 280,
        vy: (Math.random() - 0.5) * 280,
        life: 0.7 + Math.random() * 0.5,
        size: 3 + Math.random() * 4,
        color: '#ffffff',
        additive: true,
        drag: 0.7,
        gravity: -20,
      }));
      // small pale-blue sparkle ring
      this.particles.burst(8, (k, n) => {
        const a = (k / n) * Math.PI * 2;
        return {
          x, y,
          vx: Math.cos(a) * 180,
          vy: Math.sin(a) * 180,
          life: 0.5,
          size: 4,
          color: '#cfe9ff',
          additive: true,
          drag: 0.5,
        };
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
    this.snowmen = null;
    this.flakes = null;
  }
}
