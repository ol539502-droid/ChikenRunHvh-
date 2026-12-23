import { block, crate, hut, mirrored, type MapBox, type MapDef } from './types';

function car(x: number, z: number, alongZ: boolean, color: number): MapBox {
  return { kind: 'car', x, z, w: alongZ ? 2 : 4, h: 1.4, d: alongZ ? 4 : 2, color };
}

// Everything in the +X/+Z quadrant; the map is mirrored into the other three.
const quadrant: MapBox[] = [
  ...hut(11, 11, 8, 8, 3.2, ['w', 'n'], 'brick', 0.3, 1.6, 2.2),
  ...hut(24, 9, 7, 7, 3.2, ['n'], 'brick', 0.3, 1.6, 2.2),
  ...hut(10, 25, 7, 6, 3.2, ['w'], 'brick', 0.3, 1.6, 2.2),
  // Steps up to the roof of the second house.
  crate(29, 9, 2.4),
  crate(29, 10.8),
  car(5.5, 18, true, 0x8c4a38),
  car(18, 5.5, false, 0x737a5e),
  block('concrete', 20, 20, 3, 1, 0.6),
  block('metal', 30.5, 26, 2.4, 1.6, 1.4),
];

export const TOWN: MapDef = {
  id: 'town',
  name: 'Town',
  about: 'Four streets, vans to hide behind, and a way over the roofs.',
  halfSize: 34,
  ground: 'town',
  sun: [-22, 40, 26],
  boxes: [
    // Fountain in the central plaza.
    block('stone', 0, -2.25, 5, 0.8, 0.5),
    block('stone', 0, 2.25, 5, 0.8, 0.5),
    block('stone', -2.25, 0, 0.5, 0.8, 4),
    block('stone', 2.25, 0, 0.5, 0.8, 4),
    block('stone', 0, 0, 1, 2.2, 1),
    // Street cover.
    // Delivery vans, one in each arm on alternating sides: no street is open end to end.
    { ...car(-1.7, 12.5, true, 0xc9bfa8), w: 2.2, h: 2.2, d: 4.6 },
    { ...car(1.7, -12.5, true, 0xc9bfa8), w: 2.2, h: 2.2, d: 4.6 },
    { ...car(12.5, 1.7, false, 0xc9bfa8), w: 4.6, h: 2.2, d: 2.2 },
    { ...car(-12.5, -1.7, false, 0xc9bfa8), w: 4.6, h: 2.2, d: 2.2 },
    // Roof walks: from the climbable roof over the lane to a parapet above the plaza.
    ...[1, -1].flatMap((s) => [block('wood', s * 17.75, s * 10, 5.5, 0.2, 1.4, 3.3), block('brick', s * 7.15, s * 11, 0.3, 0.9, 8, 3.5)]),
    // The clock tower on a roof nobody can reach: one landmark, seen from every street.
    block('brick', 11, -11, 3, 5, 3, 3.5),
    block('roof', 11, -11, 3.6, 0.3, 3.6, 8.5),
    ...quadrant.flatMap((box) => mirrored(box)),
  ],
  spawns: [
    { x: 20, z: 30, team: 1 },
    { x: -20, z: 30, team: 1 },
    { x: 8, z: 31, team: 1 },
    { x: -8, z: 31, team: 1 },
    { x: 20, z: -30, team: 2 },
    { x: -20, z: -30, team: 2 },
    { x: 8, z: -31, team: 2 },
    { x: -8, z: -31, team: 2 },
    ...mirrored({ x: 31, z: 18 }),
  ],
  loot: [...mirrored({ x: 11, z: 11 }), ...mirrored({ x: 24, y: 3.5, z: 9 }), { x: 0, y: 2.2, z: 0 }],
  vehicles: [
    { x: 0, z: 24, yaw: 0 },
    { x: 0, z: -24, yaw: Math.PI },
  ],
  flags: [
    { team: 1, x: 0, z: 29 },
    { team: 2, x: 0, z: -29 },
  ],
};
