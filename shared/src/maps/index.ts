import { CollisionWorld } from '../collision';
import { FACTORY } from './factory';
import { FARM } from './farm';
import { FLAT } from './flat';
import { FROSTBITE } from './frostbite';
import { HARBOR } from './harbor';
import { LOBBY } from './lobby';
import { CLOISTER } from './cloister';
import { VINEYARD } from './vineyard';
import { QUARRY } from './quarry';
import { MIRAGE } from './mirage';
import { NIGHT } from './night';
import { SANDSTOWN } from './sandstown';
import { TOWN } from './town';
import { boxToAabb, type MapDef, type MapId } from './types';

export * from './types';

export const MAPS: Record<MapId, MapDef> = { mirage: MIRAGE, farm: FARM, town: TOWN, sandstown: SANDSTOWN, harbor: HARBOR, frostbite: FROSTBITE, factory: FACTORY, flat: FLAT, night: NIGHT, lobby: LOBBY, cloister: CLOISTER, vineyard: VINEYARD, quarry: QUARRY };
export const MAP_IDS = Object.keys(MAPS) as MapId[];

export function isMapId(value: unknown): value is MapId {
  return typeof value === 'string' && Object.hasOwn(MAPS, value);
}

/** A fresh collision world for a map (each room gets its own, since Sandbox adds blocks to it). */
export function createCollisionWorld(map: MapDef): CollisionWorld {
  const world = new CollisionWorld(map.halfSize, map.boxes.map(boxToAabb));
  map.boxes.forEach((box, id) => box.clip && world.seeThrough.add(id));
  world.ladders = map.ladders ?? [];
  return world;
}
