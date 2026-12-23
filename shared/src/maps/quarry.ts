import { block, crate, type MapBox, type MapDef } from './types';

/**
 * Quarry: a limestone pit for ChikenBomb. North is -Z.
 *
 *   A site (north-west) ── chikenCT (north) ── B site (north-east)
 *      │ benches, long lane    │ mid       │ cut-block maze
 *      └────────────── chikenT (south) ────┘
 */
const HALF = 34;
const LIME = 0xe8dfcd;
const CUT = 0xd0c5ac;
const rock = (minX: number, maxX: number, minZ: number, maxZ: number, h: number, color = LIME, y = 0): MapBox =>
  ({ kind: 'concrete', x: (minX + maxX) / 2, y, z: (minZ + maxZ) / 2, w: maxX - minX, h, d: maxZ - minZ, color });

export const QUARRY: MapDef = {
  id: 'quarry',
  name: 'Quarry',
  about: 'A limestone pit. High benches west, a tight maze of cut stone east.',
  halfSize: HALF,
  ground: 'sand',
  sun: [-24, 38, 24],
  boxes: [
    // The pit walls.
    rock(-34, 34, -34, -33, 9), rock(-34, 34, 33, 34, 9), rock(-34, -33, -33, 33, 9), rock(33, 34, -33, 33, 9),
    // Two uncut masses with mid between them, each sawn through once (the cuts do not line up).
    rock(-14, -4, 5.5, 15, 7), rock(-14, -4, -8, 2.5, 5.5),
    rock(4, 14, 1.5, 15, 6), rock(4, 14, -8, -1.5, 7.5),
    // Head walls: neither spawn looks up mid.
    rock(-5, 5, 19, 20.6, 3.5), rock(-5, 5, -14.6, -13, 3.5),
    // West: two benches along the wall (jump up, 1.1 m each) over a long lane.
    rock(-30.5, -28, -10, 14, 1.1, CUT), rock(-33, -30.5, -10, 14, 2.2, CUT),
    rock(-24, -19, 4, 10, 4), rock(-20, -16.5, -8, -5, 2.6, CUT), rock(-27.5, -24.5, 16, 17.4, 1.3, CUT),
    // East: the cut-block maze.
    rock(17, 22, 10, 14, 2.6, CUT), rock(25, 33, 4, 7, 3.4, CUT), rock(17, 21, -1, 3, 2.6, CUT),
    rock(24, 29, -7, -4, 2.6, CUT), rock(24.5, 26.5, 16, 19, 1.3, CUT),
    // A site.
    rock(-27, -24, -18, -16.6, 1.3, CUT), rock(-20, -17, -27, -24.6, 2.6, CUT), crate(-28.5, -24), crate(-28.5, -22.8), crate(-28.5, -23.4, 1.2, 1.2), crate(-16.5, -17),
    // B site.
    rock(18, 21.4, -16, -14.6, 1.3, CUT), rock(26, 28.4, -27, -24, 2.6, CUT), crate(16.5, -22), crate(28.5, -17), crate(28.5, -18.2),
    // Lanes.
    crate(-2.6, 8), crate(2.6, -4), crate(-10, 24), crate(12, 23),
    // The derrick on the east mass: the landmark, out of reach.
    block('wood', 11, -5, 0.8, 9, 0.8, 7.5), block('wood', 5.6, -5, 10, 0.5, 0.5, 14),
  ],
  spawns: [-9, -6, -3, 0, 3, 6, 9].flatMap((x) => [{ x, z: 29, team: 1 as const }, { x, z: -29, team: 2 as const }]),
  loot: [],
  vehicles: [],
  flags: [{ team: 1, x: 0, z: 25 }, { team: 2, x: 0, z: -24 }],
  bombSites: [
    { id: 'A', x: -22.5, z: -21, radius: 6 },
    { id: 'B', x: 22.5, z: -21, radius: 6 },
  ],
  buyZones: [
    { team: 1, x: 0, z: 29, radius: 11 },
    { team: 2, x: 0, z: -29, radius: 11 },
  ],
  nav: [
    { x: -6, z: 29 }, { x: 6, z: 29 }, { x: 0, z: 25 }, { x: -8, z: 18 }, { x: 8, z: 18 }, { x: 0, z: 16.5 },
    // Mid and its two cuts.
    { x: 0, z: 10 }, { x: 0, z: 4 }, { x: 0, z: 0 }, { x: 0, z: -10.5 }, { x: -9, z: 4 }, { x: 9, z: 0 },
    // West lane to A.
    { x: -17, z: 25 }, { x: -22, z: 14 }, { x: -26, z: 13 }, { x: -26, z: 2 }, { x: -16, z: 12 }, { x: -16.5, z: 4 }, { x: -16.5, z: 0 }, { x: -23, z: -6 }, { x: -22.5, z: -13 }, { x: -22.5, z: -21 }, { x: -12, z: -11 }, { x: -13, z: -22 },
    // East lane to B.
    { x: 17, z: 25 }, { x: 23.5, z: 15 }, { x: 23.5, z: 8.5 }, { x: 15.5, z: 12 }, { x: 15.5, z: 5 }, { x: 15.5, z: 0 }, { x: 22.8, z: 5.5 }, { x: 22.5, z: 0 }, { x: 22.5, z: -10 }, { x: 31, z: 0 }, { x: 31, z: -10 }, { x: 22.5, z: -21 }, { x: 12, z: -11 }, { x: 13, z: -22 },
    { x: -6, z: -24 }, { x: 6, z: -24 }, { x: 0, z: -29 },
  ],
};
