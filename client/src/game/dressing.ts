import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, type BoxKind, type MapBox, type MapDef } from '@game/shared';

/**
 * What makes a map of plain boxes look built: boxes a little darker at the foot, a soft shadow
 * where they meet the ground, a plinth and a coping on the walls, and something to see past the
 * edge. All of it is looks only (never more than a hand's width out from what you bump into) and
 * merged into a few draw calls per map.
 */

/** Darkest at the foot of a box, and every box a slightly different shade of its material. */
const FOOT = 0.78;
const VARIATION = 0.08;
/** Contact shadow: how far it reaches out from a wall, and how dark it starts. */
const SKIRT = { reach: 0.6, alpha: 0.34 };
/** Walls at least this tall get a plinth and a coping. */
const WALL_HEIGHT = 2.5;
const TRIM: Partial<Record<BoxKind, number>> = { brick: 0xcabda3, stone: 0x9d9686, sandstone: 0xcdb58a, concrete: 0xa9a294 };
const SNOW = 0xf1eee7;

/** Vertex colours for one box: `i` picks its shade. */
export function shadeBox(g: THREE.BufferGeometry, i: number): THREE.BufferGeometry {
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  const pos = g.getAttribute('position');
  const shade = 1 - VARIATION / 2 + VARIATION * ((i * 0.618) % 1);
  const colors = new Float32Array(pos.count * 3);
  for (let v = 0; v < pos.count; v++) {
    const up = (pos.getY(v) - min.y) / (max.y - min.y || 1);
    // Only what stands on the ground is dirty at the foot.
    colors.fill(shade * (min.y < 0.05 ? FOOT + (1 - FOOT) * up : 1), v * 3, v * 3 + 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** A soft dark edge on the ground round every box that stands on it. */
export function contactShadows(boxes: readonly MapBox[]): THREE.Mesh | null {
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  for (const b of boxes) {
    if (b.visible === false || (b.y ?? 0) > 0.05 || b.h < 0.3) continue;
    const [x, z] = [b.w / 2, b.d / 2];
    const r = Math.min(SKIRT.reach, b.h * 0.6);
    const at = positions.length / 3;
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      positions.push(b.x + sx * x, 0, b.z + sz * z, b.x + sx * (x + r), 0, b.z + sz * (z + r));
      colors.push(0, 0, 0, SKIRT.alpha, 0, 0, 0, 0);
    }
    for (let i = 0; i < 4; i++) {
      const a = at + i * 2, c = at + ((i + 1) % 4) * 2;
      index.push(a, c, a + 1, a + 1, c, c + 1);
    }
  }
  if (index.length === 0) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  g.setIndex(index);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  mesh.position.y = 0.014;
  mesh.renderOrder = 1;
  return mesh;
}

/** A box in one flat colour, for merged decoration. */
function slab(color: number, x: number, y: number, z: number, w: number, h: number, d: number, shade = 1): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
  return paint(g, new THREE.Color(color).multiplyScalar(shade));
}
function paint(g: THREE.BufferGeometry, c: THREE.Color): THREE.BufferGeometry {
  const n = g.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}

/** A plinth and a coping on the walls; in the snow, a white cap on everything flat instead. */
function trims(map: MapDef): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const snow = map.ground === 'snow';
  for (const b of map.boxes) {
    const y = b.y ?? 0;
    const top = y + b.h;
    if (snow && b.kind !== 'hay' && Math.min(b.w, b.d) > 0.3) out.push(slab(SNOW, b.x, top - 0.09, b.z, b.w + 0.08, 0.13, b.d + 0.08));
    const color = TRIM[b.kind];
    // (The quarry's boxes are rock, not walls.)
    if (color === undefined || y > 0.05 || b.h < WALL_HEIGHT || map.id === 'quarry') continue;
    out.push(slab(color, b.x, 0, b.z, b.w + 0.12, 0.25, b.d + 0.12, 0.72));
    if (!snow) out.push(slab(color, b.x, top - 0.12, b.z, b.w + 0.16, 0.124, b.d + 0.16));
  }
  return out;
}

/** What stands beyond the edge of the map. */
function surroundings(map: MapDef): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const rand = mulberry32(19);
  const edge = map.halfSize;
  /** `n` things on each of the four sides, `out` metres past the edge. */
  const sides = (n: number, place: (along: number, turn: (along: number, away: number) => [number, number], i: number) => void) => {
    for (let side = 0; side < 4; side++) {
      const [c, s] = [Math.round(Math.cos((side * Math.PI) / 2)), Math.round(Math.sin((side * Math.PI) / 2))];
      for (let i = 0; i < n; i++) place(-edge - 10 + ((i + 0.5) / n) * (edge * 2 + 20), (along, away) => [along * c - away * s, along * s + away * c], i);
    }
  };
  if (map.id === 'sandstown' || map.id === 'cloister') {
    // Flat roofs of the town around, some with a parapet and a stair head.
    for (const row of [0, 1]) {
      sides(7, (along, turn) => {
        const w = 8 + rand() * 7, d = 8 + rand() * 6, h = 4 + rand() * 4.5 + row * 2.5;
        const [x, z] = turn(along + rand() * 4, edge + 8 + row * 15 + rand() * 4);
        const shade = 0.78 + rand() * 0.2;
        out.push(slab(0xcbb086, x, 0, z, w, h, d, shade), slab(0xcbb086, x, h, z, w + 0.4, 0.5, d + 0.4, shade * 1.06));
        if (rand() < 0.45) out.push(slab(0xcbb086, x + w * 0.2, h, z - d * 0.15, 3, 2.4, 3, shade * 0.94));
      });
    }
  }
  if (map.id === 'sandstown') {
    // The minaret: the one thing you can steer by from anywhere (out of reach, on a roof).
    out.push(slab(0xd9c19a, -7, 6, -21, 4, 10, 4), slab(0xb59a70, -7, 16, -21, 5, 0.5, 5), slab(0xd9c19a, -7, 16.5, -21, 2.4, 3.4, 2.4));
    out.push(paint(new THREE.SphereGeometry(1.5, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(-7, 19.9, -21), new THREE.Color(0x8c6a42)));
  }
  if (map.id === 'quarry') {
    // Older benches step back from the pit.
    for (const [away, h] of [[6, 12], [15, 15.5], [26, 20]] as const) sides(4, (along, turn, i) => {
      const [x, z] = turn(along, edge + away);
      const long = (edge * 2 + 20) / 4 + 3 + rand() * 4;
      const across = Math.abs(turn(1, 0)[0]) > 0.5;
      out.push(slab(0xc9bda3, x, 0, z, across ? long : 11, h + rand() * 2 - (i % 2), across ? 11 : long, 0.8 + rand() * 0.16));
    });
  }
  if (map.id === 'harbor') {
    // A freighter at the quay, and sheds on the far side.
    const z = edge + 22;
    const hull = new THREE.CylinderGeometry(9, 7, 9, 4, 1).rotateY(Math.PI / 4).scale(5.4, 1, 0.9).translate(0, 3.5, z);
    out.push(paint(hull, new THREE.Color(0x6e3a2e)), slab(0x8a8578, 0, 8, z, 66, 0.5, 11), slab(0xd9d3c4, -24, 8.5, z, 11, 8, 9), slab(0x3a3833, -24, 13.5, z, 11.1, 1.3, 9.1), slab(0xb08a4e, -20, 16.5, z, 3, 4.5, 3));
    for (let i = 0; i < 9; i++) out.push(slab([0x9a4a38, 0x737a5e, 0x8a8578, 0xc9bfa8][i % 4]!, -10 + i * 4.6, 8.5, z, 4.2, 2.6 + (i % 3) * 2.6, 8, 0.9));
    for (let i = 0; i < 5; i++) out.push(slab(0x7d776a, -48 + i * 24, 0, -edge - 34, 20, 9 + (i % 2) * 3, 14, 0.85 + (i % 3) * 0.06));
  }
  if (map.id === 'factory') {
    // Roof trusses over the hall, open to the light between them.
    for (let i = -3; i <= 3; i++) {
      const x = (i / 3) * (edge - 4);
      out.push(slab(0x4a453c, x, 11.6, 0, 0.35, 0.3, edge * 2), slab(0x4a453c, x, 9.9, 0, 0.35, 0.25, edge * 2));
      for (let k = -6; k < 6; k++) {
        const web = new THREE.BoxGeometry(0.16, 0.16, 5.1).rotateX((k % 2 ? 1 : -1) * 0.35).translate(x, 10.85, ((k + 0.5) / 6) * edge);
        out.push(paint(web, new THREE.Color(0x4a453c)));
      }
    }
    for (const s of [-1, 1]) out.push(slab(0x4a453c, 0, 11.9, s * edge * 0.5, edge * 2, 0.2, 0.3), slab(0x4a453c, 0, 11.9, 0, edge * 2, 0.2, 0.3));
  }
  return out;
}

/** The merged trims and surroundings of a map (null: none). */
export function dressing(map: MapDef): THREE.Mesh | null {
  const parts = [...trims(map), ...surroundings(map)];
  if (parts.length === 0) return null;
  const mesh = new THREE.Mesh(mergeGeometries(parts)!, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }));
  for (const p of parts) p.dispose();
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
