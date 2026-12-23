import * as THREE from 'three';
import { mulberry32 } from '@game/shared';

/**
 * The menu's own little scene: a bare plaster wall and a stone floor in low sun, with the shade
 * of a palm that stands somewhere behind you. Nothing to download, so the menu is there at once.
 */

/** The wall stands this far behind the chicken. */
const WALL_Z = -1.5;
/** One plaster picture covers this much wall (more than fits on screen, so it never repeats in view). */
const TILE = 9;

/** Wind, about -1..1: long uneven gusts with calm in between, and a little flutter on top. */
export function windAt(t: number): number {
  const gust = noise(t * 0.16) * noise(t * 0.07 + 40);
  return Math.min(1, gust * 2.2) * (0.75 + 0.25 * Math.sin(t * 1.9)) - 0.25 + 0.12 * (noise(t * 0.9 + 9) - 0.5);
}
function noise(x: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const at = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
  const k = f * f * (3 - 2 * f);
  return at(i) + (at(i + 1) - at(i)) * k;
}

export class MenuStage {
  readonly root = new THREE.Group();
  private readonly disposables: { dispose(): void }[] = [];
  private readonly sway = { value: new THREE.Vector2() };
  private t = 0;
  /** The wind the chicken feels: the same gust, a moment after it reaches the palm. */
  wind = 0;
  /** prefers-reduced-motion: the palm holds still. */
  still = false;

  constructor(anisotropy: number) {
    const plaster = this.track(plasterTexture());
    plaster.anisotropy = anisotropy;
    const wall = this.track(new THREE.MeshStandardMaterial({ map: plaster, color: 0xb9b6b0, roughness: 1 }));
    this.shade(wall);
    const back = new THREE.Mesh(this.track(new THREE.PlaneGeometry(TILE * 4, TILE)), wall);
    scaleUv(back.geometry, 4, 1);
    back.position.set(0, TILE / 2, WALL_Z);
    const floor = this.track(new THREE.MeshStandardMaterial({ map: plaster, color: 0x97948d, roughness: 1 }));
    const ground = new THREE.Mesh(this.track(new THREE.PlaneGeometry(TILE * 4, TILE * 2)), floor);
    scaleUv(ground.geometry, 5, 2.5);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, 0, WALL_Z + TILE);
    for (const m of [back, ground]) {
      m.receiveShadow = true;
      this.root.add(m);
    }
  }

  update(dt: number): void {
    this.t += dt;
    const w = this.still ? 0 : windAt(this.t);
    this.wind = this.still ? 0 : windAt(this.t - 0.2);
    this.sway.value.set(w * 0.07, (this.still ? 0 : windAt(this.t * 1.07 + 31)) * 0.09);
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const d of this.disposables) d.dispose();
  }

  private track<T extends { dispose(): void }>(thing: T): T {
    this.disposables.push(thing);
    return thing;
  }

  /**
   * The palm's shade. It takes sunlight away inside the lighting itself, like a real shadow: it
   * leaves the ambient light alone and never doubles up where the chicken's own shadow falls.
   */
  private shade(material: THREE.MeshStandardMaterial): void {
    const frond = this.track(frondTexture());
    material.onBeforeCompile = (shader) => {
      shader.uniforms.frond = { value: frond };
      shader.uniforms.sway = this.sway;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vWall;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvWall = position.xy + vec2(0.0, ${(TILE / 2).toFixed(2)});`);
      const lights = THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', '$& directLight.color *= sunlit;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec2 vWall;
          uniform sampler2D frond;
          uniform vec2 sway;
          // One frond: hinged at \`base\`, leaning by \`angle\`, bending more towards its tip.
          float leaf(vec2 base, float angle, float bend, float size) {
            vec2 p = vWall - base;
            float a = angle + bend * (0.35 + length(p) / size);
            p = mat2(cos(a), -sin(a), sin(a), cos(a)) * p / size;
            vec2 uv = vec2(p.x, p.y + 0.5);
            if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
            // Softer away from the stem: the tips hang further from the wall.
            return texture2D(frond, uv, 0.4 + uv.x * 1.4).r;
          }`)
        .replace('#include <lights_fragment_begin>', `
          float cover = max(leaf(vec2(3.5, 2.5), 2.95, sway.x, 2.6), max(leaf(vec2(3.6, 2.1), 3.45, sway.y, 2.3), leaf(vec2(2.6, 3.6), 3.75, sway.x * 0.8 + sway.y * 0.3, 2.2)));
          float sunlit = 1.0 - 0.75 * cover;
          ${lights}`);
    };
  }
}

function scaleUv(g: THREE.BufferGeometry, x: number, y: number): void {
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * x, uv.getY(i) * y);
}

function canvas(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c.getContext('2d')!;
}

/** Hand-trowelled plaster, light grey (tinted by the material): broad soft patches, trowel sweeps, fine grit. */
function plasterTexture(): THREE.CanvasTexture {
  const size = 2048;
  const ctx = canvas(size, size);
  const rand = mulberry32(7);
  ctx.fillStyle = '#e6e6e6';
  ctx.fillRect(0, 0, size, size);
  // Drawn across the edges too, so the tile wraps.
  const wrapped = (x: number, y: number, r: number, draw: (x: number, y: number) => void) => {
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) if (x + dx > -r && x + dx < size + r && y + dy > -r && y + dy < size + r) draw(x + dx, y + dy);
  };
  for (let i = 0; i < 90; i++) {
    const r = 120 + rand() * 380;
    const light = rand() > 0.5;
    const alpha = 0.03 + rand() * 0.05;
    wrapped(rand() * size, rand() * size, r, (x, y) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, light ? `rgba(255,255,255,${alpha})` : `rgba(120,120,120,${alpha})`);
      g.addColorStop(1, 'rgba(180,180,180,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    });
  }
  // Trowel sweeps: wide, very faint, feathered.
  ctx.filter = 'blur(9px)';
  for (let i = 0; i < 150; i++) {
    const r = 160 + rand() * 420;
    const a = rand() * Math.PI * 2;
    ctx.strokeStyle = rand() > 0.5 ? `rgba(255,255,255,${0.02 + rand() * 0.04})` : `rgba(90,90,90,${0.01 + rand() * 0.025})`;
    ctx.lineWidth = 14 + rand() * 40;
    wrapped(rand() * size, rand() * size, r * 2, (x, y) => {
      ctx.beginPath();
      ctx.arc(x, y, r, a, a + 0.3 + r / 900);
      ctx.stroke();
    });
  }
  ctx.filter = 'none';
  const px = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < px.data.length; i += 4) {
    const n = (rand() - 0.5) * 5;
    px.data[i]! += n;
    px.data[i + 1]! += n;
    px.data[i + 2]! += n;
  }
  ctx.putImageData(px, 0, 0);
  const t = new THREE.CanvasTexture(ctx.canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** A palm frond's silhouette, stem from the left edge to the right (white = shade). */
function frondTexture(): THREE.CanvasTexture {
  const size = 512;
  const ctx = canvas(size, size);
  const rand = mulberry32(12);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = ctx.fillStyle = '#fff';
  // The stem droops a little towards the tip.
  const stem = (u: number) => ({ x: 6 + u * (size - 40), y: size / 2 - Math.sin(u * 1.7) * 34 + u * u * 62 });
  ctx.lineWidth = 5;
  ctx.beginPath();
  for (let u = 0; u <= 1; u += 0.02) ctx.lineTo(stem(u).x, stem(u).y);
  ctx.stroke();
  for (let i = 0; i < 46; i++) {
    const u = 0.1 + (i / 46) * 0.9;
    const p = stem(u);
    for (const side of [-1, 1]) {
      const long = Math.sin(Math.min(1, u * 1.15) * Math.PI) ** 0.6 * 168 * (0.85 + rand() * 0.25) + 14;
      const a = side * (1.02 - u * 0.5 + (rand() - 0.5) * 0.12);
      const tip = { x: p.x + Math.cos(a) * long, y: p.y + Math.sin(a) * long + long * 0.09 };
      const mid = { x: p.x + Math.cos(a * 0.9) * long * 0.5, y: p.y + Math.sin(a * 0.9) * long * 0.5 };
      const w = 4.6 - u * 1.8;
      const [nx, ny] = [-Math.sin(a) * w, Math.cos(a) * w];
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.quadraticCurveTo(mid.x + nx, mid.y + ny, tip.x, tip.y);
      ctx.quadraticCurveTo(mid.x - nx, mid.y - ny, p.x, p.y);
      ctx.fill();
    }
  }
  // The leaves hang well off the wall, so their shade is soft.
  const soft = canvas(size, size);
  soft.filter = 'blur(3px)';
  soft.drawImage(ctx.canvas, 0, 0);
  const t = new THREE.CanvasTexture(soft.canvas);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
