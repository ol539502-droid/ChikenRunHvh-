import type { MapDef } from './types';

/**
 * Behind the menu: a bare wall in low sun (drawn by the client's MenuStage). No game mode uses
 * it, so nobody can pick it.
 */
export const LOBBY: MapDef = {
  id: 'lobby',
  name: 'Menu',
  halfSize: 10,
  ground: 'sand',
  // From the left of the camera and low, so the chicken's shadow lands on the wall.
  sun: [-0.574, 0.33, 0.819],
  boxes: [],
  // Never used by a mode, but a map needs somewhere to stand.
  spawns: [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: -4, z: 0 }, { x: 0, z: 4 }],
  loot: [],
  vehicles: [],
  flags: [],
};
