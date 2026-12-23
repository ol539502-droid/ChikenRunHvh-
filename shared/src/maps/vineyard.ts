import { block, crate, hut, mirrored, type MapBox, type MapDef } from './types';

/**
 * Vineyard: vine rows run east-west, the teams start north and south. Rows hide you but do not stop
 * bullets, and every gap you cross looks down a long alley.
 */
const VINE = 0x6c8c7c;
const FIELDSTONE = 0xa89a80;
const stone = (b: MapBox): MapBox => ({ ...b, color: FIELDSTONE });
const row = (z: number, spans: readonly (readonly [number, number])[]): MapBox[] =>
  spans.map(([a, b]) => ({ ...block('hay', (a + b) / 2, z, b - a, 1.7, 0.8), color: VINE }));
const ODD = [[-24, -14.2], [-11.8, -1.2], [1.2, 11.8], [14.2, 24]] as const;
const EVEN = [[-24, -20.2], [-17.8, -8.2], [-5.8, 5.8], [8.2, 17.8], [20.2, 24]] as const;

export const VINEYARD: MapDef = {
  id: 'vineyard',
  name: 'Vineyard',
  about: 'Rows of vines you can shoot through, and a press house in the middle.',
  halfSize: 28,
  ground: 'grass',
  sun: [30, 26, 20],
  boxes: [
    ...[-1, 1].flatMap((s) => [...row(s * 8, ODD), ...row(s * 12, EVEN), ...row(s * 16, ODD), ...row(s * 20, EVEN)]),
    // The press house, its roof reached by crates at two opposite corners.
    ...hut(0, 0, 10, 7, 3.2, ['n', 's', 'e', 'w'], 'stone').map((b) => (b.kind === 'stone' ? stone(b) : b)),
    crate(6.2, -2.3, 2.4),
    crate(6.8, -4.1),
    crate(-6.2, 2.3, 2.4),
    crate(-6.8, 4.1),
    // The dovecote (landmark) west, the well and a field wall east.
    stone(block('stone', -19, 0, 4, 7, 4)),
    block('roof', -19, 0, 4.8, 0.3, 4.8, 7),
    stone(block('stone', 19, 0, 2, 1, 2)),
    stone(block('stone', 14, 2.8, 5, 1.1, 0.6)),
    stone(block('stone', 23.5, -2.8, 5, 1.1, 0.6)),
    block('wood', -12.5, -3, 3.4, 1.3, 1.6),
    // Stops at the alley ends, so no alley is a full 56 m.
    ...mirrored(stone(block('stone', 26, 10, 2.4, 1.8, 0.8))),
    ...mirrored(stone(block('stone', 26, 18, 2.4, 1.8, 0.8))),
  ],
  spawns: [
    ...[-20, -13, -6, 6, 13, 20].flatMap((x) => [{ x, z: 25, team: 1 as const }, { x, z: -25, team: 2 as const }]),
    ...mirrored({ x: 25.5, z: 5.5 }),
  ],
  loot: [{ x: 0, y: 3.5, z: 0 }, { x: 0, z: 0 }, { x: 19, y: 1, z: 0 }, { x: -23, z: 0 }],
  vehicles: [],
  flags: [{ team: 1, x: 0, z: 24 }, { team: 2, x: 0, z: -24 }],
};
