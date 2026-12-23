import { ARMS_LADDER } from './arms';
import type { HuntEventId } from './events';
import type { MapId, Team } from './maps/types';
import type { WeaponId } from './weapons';

export type ModeId = 'ffa' | 'tdm' | 'duel' | 'ctf' | 'sandbox' | 'hvh' | 'knife' | 'bomb' | 'arms' | 'face' | 'squad' | 'zombie' | 'backrooms' | 'training';

export interface ModeDef {
  id: ModeId;
  name: string;
  description: string;
  teams: boolean;
  maxPlayers: number;
  /** Kills (or captures in CTF) needed to win; 0 = no limit. */
  scoreLimit: number;
  /** 0 = no time limit. */
  timeLimitMs: number;
  respawnMs: number;
  /** Players needed before a match starts. */
  minPlayers: number;
  maps: readonly MapId[];
  /** Sandbox: free building, no scoring. */
  building: boolean;
  /** Drivable buggies on the map. */
  vehicles: boolean;
  /** Every kill scores a point for the killer's team. */
  teamKills?: boolean;
  /** Everyone sees enemy chickens through walls (HvH). */
  wallhack?: boolean;
  /** Bullets go through boxes (crates, hay, wood) with less damage. */
  wallbang?: boolean;
  /** CS2's arsenal only: special guns can't be bought, carried, given or fired (see weaponAllowed). */
  csOnly?: boolean;
  /** Everyone starts with only these weapons, and there are no free grenades or egg pickups. */
  weapons?: readonly WeaponId[];
  /** Team names instead of Red / Blue (ChikenBomb: chikenT / chikenCT). */
  teamNames?: readonly [string, string];
  /** No random bonus pickups where chickens die (they'd break a buy-menu economy). */
  noDrops?: boolean;
  /** Rounds, bomb, money and the buy menu (ChikenBomb). */
  bomb?: boolean;
  /** Every kill gives you the next weapon on the ladder (Arms Race). */
  armsRace?: boolean;
  /** Free for all: spawn anywhere open on the map, away from and out of sight of enemies. */
  spreadSpawns?: boolean;
  /** Spawn protection, if not the usual PLAYER.spawnProtectionMs. */
  spawnProtectionMs?: number;
  /** Quick play tops the room up with bots to this many players (default 4, 2 in duels). */
  fillBots?: number;
  /** Zombie Apocalypse: waves of zombies (server-run bots), a shop, expiring builds. */
  zombies?: boolean;
  /** Most people in the room, when `maxPlayers` also has to fit the zombies. */
  maxHumans?: number;
  /** Real players only: never any bots (not even in practice or quick-play rooms). */
  noBots?: boolean;
  /**
   * Ranked (FaceChiken): the only mode that moves your level. Real players only (no bots,
   * registered accounts), matchmaking only (no private rooms), developer tools off.
   */
  ranked?: boolean;
  /**
   * Training: you alone (your own private room) with practice targets. Any gun or knife from the
   * B menu, infinite ammo, you can't be hurt, no clock, no score, and nothing is recorded.
   */
  training?: boolean;
  /**
   * Player versus environment (zombies, targets): chicken upgrades count here. In every other
   * mode everyone has the same stats.
   */
  pve?: boolean;
  /**
   * A Zombie Apocalypse room that is just one story event (the Backrooms mode): it starts inside
   * the event, there are no waves, and the event's end is the end of the run.
   */
  huntOnly?: HuntEventId;
}

const DEFS: ModeDef[] = [
  {
    id: 'ffa', name: 'Against All', description: 'Everyone for themselves. First to 25 kills wins.',
    teams: false, maxPlayers: 12, scoreLimit: 25, timeLimitMs: 5 * 60_000, respawnMs: 3000, minPlayers: 2,
    maps: ['mirage', 'farm', 'town', 'sandstown', 'harbor', 'frostbite', 'factory', 'vineyard', 'quarry'], building: false, vehicles: true, wallbang: true,
    spreadSpawns: true, fillBots: 8,
  },
  {
    id: 'tdm', name: 'Team Fight', description: 'Red vs Blue, 5 vs 5. First team to 40 kills wins.',
    teams: true, maxPlayers: 10, scoreLimit: 40, timeLimitMs: 6 * 60_000, respawnMs: 3000, minPlayers: 2,
    maps: ['mirage', 'farm', 'town', 'sandstown', 'harbor', 'frostbite', 'factory', 'vineyard', 'quarry'], building: false, vehicles: true, teamKills: true, wallbang: true, fillBots: 10,
  },
  {
    id: 'squad', name: 'Squad Up', description: 'Team Fight with real players only, no bots. Waits until 4 people join, then starts. First team to 40 kills.',
    teams: true, maxPlayers: 10, scoreLimit: 40, timeLimitMs: 6 * 60_000, respawnMs: 3000, minPlayers: 4,
    maps: ['mirage', 'farm', 'town', 'sandstown', 'harbor', 'frostbite', 'factory', 'vineyard', 'quarry'], building: false, vehicles: true, teamKills: true, wallbang: true, noBots: true,
  },
  {
    id: 'zombie', name: 'Zombie Apocalypse', description: 'Survive wave after wave of zombies on a dark graveyard map. Kill them for money, then shop in the 10 seconds between waves. Bosses every 5 waves. C builds a wall that lasts 10 seconds.',
    teams: true, maxPlayers: 40, maxHumans: 4, scoreLimit: 0, timeLimitMs: 0, respawnMs: 3600_000, minPlayers: 1,
    maps: ['night'], building: false, vehicles: false, teamNames: ['Survivors', 'Zombies'], noDrops: true, zombies: true, pve: true, noBots: true, weapons: ['pistol', 'knife'], spawnProtectionMs: 0,
  },
  {
    id: 'backrooms', name: 'The Backrooms', description: 'Lost in endless yellow rooms. 300 of the 500 purple crystals open the portal: find them with your phone map, then escape. The monkeys hear you, hunt in packs and get faster every 50 crystals. Red crystals show them through walls. Up to 4 together.',
    teams: true, maxPlayers: 40, maxHumans: 4, scoreLimit: 0, timeLimitMs: 0, respawnMs: 3600_000, minPlayers: 1,
    maps: ['night'], building: false, vehicles: false, teamNames: ['Survivors', 'Monkeys'], noDrops: true, zombies: true, pve: true, noBots: true, weapons: ['rifle', 'pistol', 'knife'], spawnProtectionMs: 0, huntOnly: 'backrooms',
  },
  {
    id: 'hvh', name: 'HvH', description: 'Red vs Blue, 5 vs 5, and everyone sees enemies through walls. First to 40 kills.',
    teams: true, maxPlayers: 10, scoreLimit: 40, timeLimitMs: 6 * 60_000, respawnMs: 3000, minPlayers: 2,
    maps: ['mirage', 'farm', 'town', 'sandstown', 'harbor', 'frostbite', 'factory', 'vineyard', 'quarry'], building: false, vehicles: false, teamKills: true, wallhack: true, wallbang: true,
  },
  {
    id: 'bomb', name: 'ChikenBomb', description: 'Plant or defuse in 30-round matches. First to 16; sides switch after 15.',
    teams: true, maxPlayers: 10, scoreLimit: 16, timeLimitMs: 0, respawnMs: 2000, minPlayers: 2,
    maps: ['mirage', 'sandstown', 'harbor', 'quarry'], building: false, vehicles: false, wallbang: true, fillBots: 10,
    weapons: ['pistol', 'knife'], teamNames: ['chikenT', 'chikenCT'], noDrops: true, bomb: true, csOnly: true,
  },
  {
    id: 'face', name: 'FaceChiken', description: 'Ranked 5 vs 5 bomb. Real players only, anti-cheat on, no bots, no dev tools. The only mode that moves your level.',
    teams: true, maxPlayers: 10, scoreLimit: 16, timeLimitMs: 0, respawnMs: 2000, minPlayers: 4,
    maps: ['mirage', 'sandstown', 'harbor', 'quarry'], building: false, vehicles: false, wallbang: true,
    weapons: ['pistol', 'knife'], teamNames: ['chikenT', 'chikenCT'], noDrops: true, bomb: true, ranked: true, csOnly: true,
  },
  {
    id: 'arms', name: 'Arms Race', description: `Every kill gives you the next gun, ${ARMS_LADDER.length} in all. First kill with the Golden Knife wins.`,
    teams: false, maxPlayers: 12, scoreLimit: 0, timeLimitMs: 10 * 60_000, respawnMs: 1000, minPlayers: 2,
    maps: ['mirage', 'factory', 'farm', 'town', 'sandstown', 'harbor', 'frostbite', 'cloister', 'vineyard', 'quarry'], building: false, vehicles: false, wallbang: true, fillBots: 6, noDrops: true, armsRace: true,
    spreadSpawns: true, spawnProtectionMs: 2500,
  },
  {
    id: 'knife', name: 'Knife Fight', description: 'Red vs Blue, 3 vs 3, knives only. Bunny hop in fast. First team to 15 kills.',
    teams: true, maxPlayers: 6, scoreLimit: 15, timeLimitMs: 5 * 60_000, respawnMs: 2500, minPlayers: 2,
    maps: ['mirage', 'factory', 'farm', 'town', 'sandstown', 'frostbite', 'cloister', 'vineyard'], building: false, vehicles: false, teamKills: true, weapons: ['knife'], fillBots: 6,
  },
  {
    id: 'duel', name: 'Duel', description: 'One on one. First to 10 kills wins.',
    teams: false, maxPlayers: 2, scoreLimit: 10, timeLimitMs: 5 * 60_000, respawnMs: 2000, minPlayers: 2,
    maps: ['mirage', 'factory', 'farm', 'town', 'sandstown', 'frostbite', 'cloister', 'vineyard'], building: false, vehicles: false, wallbang: true,
  },
  {
    id: 'ctf', name: 'Capture the Flag', description: 'Steal the enemy flag and bring it home. 3 captures win.',
    teams: true, maxPlayers: 10, scoreLimit: 3, timeLimitMs: 8 * 60_000, respawnMs: 4000, minPlayers: 2,
    maps: ['mirage', 'farm', 'town', 'frostbite', 'vineyard', 'quarry'], building: false, vehicles: true, wallbang: true, fillBots: 10,
  },
  {
    id: 'sandbox', name: 'Sandbox', description: 'Build anything with blocks. No score, no rules.',
    teams: false, maxPlayers: 16, scoreLimit: 0, timeLimitMs: 0, respawnMs: 1500, minPlayers: 1,
    maps: ['mirage', 'flat', 'farm', 'town'], building: true, vehicles: true, wallbang: true,
  },
  {
    id: 'training', name: 'Training', description: 'Just you and practice targets. Any gun or knife (press B), infinite ammo, no clock, nothing counts.',
    teams: false, maxPlayers: 12, maxHumans: 1, scoreLimit: 0, timeLimitMs: 0, respawnMs: 3000, minPlayers: 1,
    maps: ['mirage', 'flat', 'farm', 'town'], building: false, vehicles: false, wallbang: true, noBots: true, noDrops: true, spawnProtectionMs: 0, training: true, pve: true,
  },
];

export const MODES = Object.fromEntries(DEFS.map((m) => [m.id, m])) as Record<ModeId, ModeDef>;
export const MODE_IDS = DEFS.map((m) => m.id);

export function isModeId(value: unknown): value is ModeId {
  return typeof value === 'string' && value in MODES;
}

export const MATCH = {
  /** Countdown once enough players are present. */
  countdownMs: 5000,
  /** How long the results screen shows before the next match. */
  resultsMs: 10000,
} as const;

export const TEAM_NAMES: Record<Team, string> = { 0: 'None', 1: 'Red', 2: 'Blue' };

/** A team's name in a mode (Red / Blue, or e.g. chikenT / chikenCT). */
export function teamName(mode: ModeDef, team: Team): string {
  return team !== 0 && mode.teamNames ? mode.teamNames[team - 1]! : TEAM_NAMES[team];
}
/**
 * Why a mode doesn't let you switch team (M), or null if it does. FaceChiken is ranked and its
 * teams are random, so they stay as they are; in Zombie Apocalypse everyone is on one side.
 */
export function teamSwitchBlocked(mode: ModeDef): string | null {
  if (!mode.teams) return 'This mode has no teams.';
  if (mode.ranked) return `${mode.name} is ranked: teams are random and can't be changed.`;
  if (mode.zombies) return 'Everyone is on the same side against the zombies.';
  return null;
}
export const TEAM_COLORS: Record<Team, number> = { 0: 0xffffff, 1: 0xe53935, 2: 0x1e88e5 };

export const COINS = {
  perMatch: 10,
  perKill: 4,
  win: 30,
  /** Upper bound per match, so long matches can't be farmed. */
  max: 150,
} as const;
