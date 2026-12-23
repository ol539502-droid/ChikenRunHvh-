import { block, type MapBox, type MapDef } from './types';

/** Cloister: a small walled garden with a covered walk around it. Turned a quarter, it is the same map. */
const HEDGE = 0x6c8c7c;
const turn = (b: MapBox): MapBox => ({ ...b, x: -b.z, z: b.x, w: b.d, d: b.w });
/** A box and its three quarter turns about the centre. */
const four = (b: MapBox): MapBox[] => [b, turn(b), turn(turn(b)), turn(turn(turn(b)))];

export const CLOISTER: MapDef = {
  id: 'cloister',
  name: 'Cloister',
  about: 'A small walled garden with a covered walk. Made for one on one.',
  halfSize: 15,
  ground: 'sand',
  sun: [20, 38, -16],
  boxes: [
    block('sandstone', 0, -14.5, 30, 5, 1),
    block('sandstone', 0, 14.5, 30, 5, 1),
    block('sandstone', -14.5, 0, 1, 5, 28),
    block('sandstone', 14.5, 0, 1, 5, 28),
    // The walk's roof, resting on the columns (out of reach).
    block('roof', 0, -11.85, 28, 0.3, 4.3, 3.2),
    block('roof', 0, 11.85, 28, 0.3, 4.3, 3.2),
    block('roof', -11.85, 0, 4.3, 0.3, 19.4, 3.2),
    block('roof', 11.85, 0, 4.3, 0.3, 19.4, 3.2),
    ...[-5, -1.6, 1.6, 5, 10].flatMap((x) => four(block('sandstone', x, 10, 0.6, 3.2, 0.6))),
    // Low walls between some columns: crouch behind, or hop over.
    ...four(block('sandstone', 7.5, 10, 4.4, 0.95, 0.4)),
    ...four(block('sandstone', -3.3, 10, 2.8, 0.95, 0.4)),
    // A buttress narrows each walk to 2.2 m.
    ...four(block('sandstone', 3.6, 13.25, 1, 3.2, 1.5)),
    // The garden: a tree in a stone bed, and tall hedges (bullets pass, eyes do not).
    block('stone', 0, 0, 3, 0.8, 3),
    block('wood', 0, 0, 0.7, 2.8, 0.7, 0.8),
    ...four({ ...block('hay', -1.6, 5.8, 6, 1.7, 0.9), color: HEDGE }),
  ],
  spawns: [
    ...[-12.5, -4.5, 5, 12.5].map((z) => ({ x: -12.2, z, team: 1 as const })),
    ...[12.5, 4.5, -5, -12.5].map((z) => ({ x: 12.2, z, team: 2 as const })),
  ],
  loot: [],
  vehicles: [],
  flags: [],
};
