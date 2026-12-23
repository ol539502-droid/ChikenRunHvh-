import * as THREE from 'three';
import type { MapId } from '@game/shared';
/**
 * How the level looks: colour tints for every surface, sky, fog and light. Purely visual and
 * local (the developer menu's World tab edits it); white tints mean "unchanged".
 */
export interface WorldLook {
  grass: string;
  /** Town pavement and the Sandbox grid. */
  ground: string;
  road: string;
  crate: string;
  hay: string;
  stone: string;
  brick: string;
  wood: string;
  roof: string;
  concrete: string;
  metal: string;
  /** Sandstown walls. */
  sandstone: string;
  fence: string;
  trees: string;
  zenith: string;
  horizon: string;
  /** 0 = clear sky, 1 = normal, up to 2 = overcast. */
  clouds: number;
  /** Multiplier on how far you can see before the fog. */
  fog: number;
  sunColor: string;
  sunIntensity: number;
  /** Multiplier on ambient (sky) light. */
  ambient: number;
  exposure: number;
  wireframe: boolean;
  /** The colour of the light bounced up off the ground (default: grass). */
  bounce?: string;
}

export const SURFACES = ['grass', 'ground', 'road', 'crate', 'hay', 'stone', 'brick', 'wood', 'roof', 'concrete', 'metal', 'sandstone', 'fence', 'trees'] as const;
export type Surface = (typeof SURFACES)[number];

/** Each map's own light: a muted sky, how warm and strong the sun is, and what the ground bounces back. */
const LIGHT: Partial<Record<MapId, Partial<WorldLook>>> = {
  farm: { zenith: '#9db0ac', horizon: '#eadfc6', sunColor: '#ffe9c9', sunIntensity: 2.6 },
  flat: { zenith: '#9db0ac', horizon: '#eadfc6', sunColor: '#ffe9c9', sunIntensity: 2.6 },
  town: { zenith: '#9db0ac', horizon: '#eadfc6', sunColor: '#ffe9c9', sunIntensity: 2.6 },
  vineyard: { zenith: '#a4b0a4', horizon: '#eedfbf', sunColor: '#ffe2b8', sunIntensity: 2.8 },
  sandstown: { zenith: '#a9b5ae', horizon: '#e3d6bd', sunColor: '#ffe3b8', sunIntensity: 3, bounce: '#a08c66' },
  cloister: { zenith: '#a9b5ae', horizon: '#e3d6bd', sunColor: '#ffe3b8', sunIntensity: 2.9, bounce: '#a08c66' },
  quarry: { zenith: '#b0b7ae', horizon: '#e6dcc8', sunColor: '#fff0d6', sunIntensity: 2.7, bounce: '#a69a80' },
  harbor: { zenith: '#a3aba6', horizon: '#d9d6cc', sunColor: '#fff1de', sunIntensity: 2.1 },
  frostbite: { zenith: '#b4bab6', horizon: '#e9e6df', sunColor: '#ffe7c8', sunIntensity: 2.1, bounce: '#b8b2a6', clouds: 1.4, fog: 0.8 },
  factory: { zenith: '#a6a9a1', horizon: '#dad3c4', sunColor: '#fff0d8', sunIntensity: 2.3 },
};

/** What a map looks like by itself. */
export function mapLook(id: MapId): WorldLook {
  if (id === 'night') return nightLook();
  if (id === 'mirage') return desertLook();
  if (id === 'lobby') return menuLook();
  return { ...defaultLook(), ...LIGHT[id] };
}

/** The Graveyard (Zombie Apocalypse): a dark, foggy night. */
export function nightLook(): WorldLook {
  return {
    ...defaultLook(),
    grass: '#6a8078',
    ground: '#6a7078',
    road: '#5a5e66',
    crate: '#8b8f9a',
    hay: '#8b8f9a',
    stone: '#9aa3b5',
    brick: '#8b8f9a',
    wood: '#7d7568',
    roof: '#5b6070',
    concrete: '#80858f',
    metal: '#8089a0',
    sandstone: '#8b8f9a',
    fence: '#6b7080',
    trees: '#4d5a58',
    // Moonless and misty: the fog starts at 12 m and hides everything past 35 m, except
    // lanterns and zombie eyes.
    zenith: '#020308',
    horizon: '#0b0f17',
    clouds: 0,
    fog: 0.2,
    sunColor: '#6f82b8',
    sunIntensity: 0.35,
    ambient: 0.32,
    exposure: 1,
  };
}

/** The title screen and shop: low warm sun, and soft grey light everywhere else. */
export function menuLook(): WorldLook {
  return { ...defaultLook(), zenith: '#dedcd6', horizon: '#e9e5dc', bounce: '#a8a49a', clouds: 0, sunColor: '#ffedd4', sunIntensity: 2.5, ambient: 0.85, exposure: 1 };
}

/** Mirage: hard desert sun, a weaker sky fill (it washed the stone out) and a long view. */
export function desertLook(): WorldLook {
  return {
    ...defaultLook(),
    zenith: '#5d97c4',
    horizon: '#e3d6bd',
    clouds: 0.5,
    fog: 2.2,
    sunColor: '#ffe3b8',
    sunIntensity: 3.1,
    ambient: 0.42,
    exposure: 0.95,
  };
}

export function defaultLook(): WorldLook {
  return {
    grass: '#ffffff',
    ground: '#ffffff',
    road: '#ffffff',
    crate: '#ffffff',
    hay: '#ffffff',
    stone: '#ffffff',
    brick: '#ffffff',
    wood: '#ffffff',
    roof: '#ffffff',
    concrete: '#ffffff',
    metal: '#ffffff',
    sandstone: '#ffffff',
    fence: '#ffffff',
    trees: '#ffffff',
    zenith: '#669fae',
    horizon: '#f1debb',
    clouds: 1,
    fog: 1,
    sunColor: '#fff0d8',
    sunIntensity: 2.6,
    ambient: 1,
    exposure: 1.15,
    wireframe: false,
  };
}

/**
 * The Blood Moon (Zombie Apocalypse): the night bled crimson. `amount` 0 to 1 blends from `look`
 * (it rises slowly, never flashing).
 */
export function bloodMoonLook(look: WorldLook, amount: number): WorldLook {
  const mix = (a: string, b: string) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), amount).getHexString();
  return {
    ...look,
    zenith: mix(look.zenith, '#1a0204'),
    horizon: mix(look.horizon, '#3a0a0c'),
    sunColor: mix(look.sunColor, '#ff3a2a'),
    sunIntensity: look.sunIntensity + 0.25 * amount,
    grass: mix(look.grass, '#7a4a44'),
    ground: mix(look.ground, '#6e4442'),
  };
}
