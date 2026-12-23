import { round, type FlagEventKind, type FlagState } from '@game/shared';
import type { GameServer } from '../types';
import { GameRoom, type BotGoal, type RoomHooks, type RoomOptions } from './GameRoom';
import type { ServerPlayer } from './ServerPlayer';

const TOUCH_RADIUS = 1.6;
const CAPTURE_RADIUS = 2.2;
/** A dropped flag goes home by itself after this long. */
const AUTO_RETURN_MS = 25_000;
const CAPTURE_SCORE = 300;
const RETURN_SCORE = 50;
/** Bots: one in this many stays home to guard the flag. */
const DEFENDER_EVERY = 3;
/** Bots stop trading shots and just run for a flag this close. */
const GRAB_RANGE = 10;

interface Flag {
  team: 1 | 2;
  baseX: number;
  baseY: number;
  baseZ: number;
  x: number;
  y: number;
  z: number;
  carrier: ServerPlayer | null;
  atBase: boolean;
  droppedAt: number;
}

/** Capture the Flag: grab the enemy flag and bring it to your own (while yours is home). */
export class CtfRoom extends GameRoom {
  private readonly flags: Flag[];

  constructor(io: GameServer, options: RoomOptions, hooks: RoomHooks) {
    super(io, options, hooks);
    this.flags = this.map.flags.map((f) => ({ team: f.team, baseX: f.x, baseY: f.y ?? 0, baseZ: f.z, x: f.x, y: f.y ?? 0, z: f.z, carrier: null, atBase: true, droppedAt: 0 }));
  }

  protected override joinExtras(_player: ServerPlayer) {
    return { blocks: [], flags: this.states() };
  }

  protected override onMatchStart(_now: number): void {
    for (const f of this.flags) this.home(f);
    for (const p of this.players.values()) p.carryingFlag = 0;
    this.emitFlag('returned', 1, 0);
  }

  protected override onPlayerDeath(victim: ServerPlayer, now: number): void {
    super.onPlayerDeath(victim, now);
    this.drop(victim, now);
  }

  protected override onPlayerLeave(player: ServerPlayer): void {
    this.drop(player, performance.now());
  }

  protected override fixedUpdate(now: number): void {
    super.fixedUpdate(now);
    if (!this.flags) return;
    const playing = this.phase === 'playing';
    for (const flag of this.flags) {
      if (flag.carrier) {
        const c = flag.carrier;
        flag.x = c.state.x;
        flag.y = c.state.y;
        flag.z = c.state.z;
        const own = this.flags.find((f) => f.team === c.info.team);
        if (playing && own?.atBase && Math.hypot(c.state.x - own.baseX, c.state.z - own.baseZ) < CAPTURE_RADIUS) this.capture(c, flag, now);
        continue;
      }
      if (!flag.atBase && now - flag.droppedAt > AUTO_RETURN_MS) {
        this.home(flag);
        this.emitFlag('returned', flag.team, 0);
        continue;
      }
      if (!playing) continue;
      for (const p of this.players.values()) {
        if (!p.alive || Math.hypot(p.state.x - flag.x, p.state.z - flag.z) > TOUCH_RADIUS || Math.abs(p.state.y - flag.y) > 2) continue;
        if (p.info.team !== flag.team && !p.carryingFlag && !p.vehicle) {
          flag.carrier = p;
          flag.atBase = false;
          p.carryingFlag = flag.team;
          p.shieldUntil = 0;
          this.emitFlag('taken', flag.team, p.pid);
          break;
        }
        if (p.info.team === flag.team && !flag.atBase) {
          this.home(flag);
          p.info.score += RETURN_SCORE;
          this.emitFlag('returned', flag.team, p.pid);
          this.emitScores();
          break;
        }
      }
    }
  }

  /**
   * Bots: whoever has the flag runs it home. The rest fetch their own flag when it's lying about,
   * chase its thief, escort their carrier or go for the enemy flag; one in three guards the base.
   */
  override botGoal(p: ServerPlayer): BotGoal | null {
    if (this.phase !== 'playing') return null;
    const own = this.flags.find((f) => f.team === p.info.team);
    const enemy = this.flags.find((f) => f.team !== p.info.team);
    if (!own || !enemy) return null;
    const away = (f: Flag) => Math.hypot(f.x - p.state.x, f.z - p.state.z);
    const to = (f: Flag): BotGoal => ({ x: f.x, z: f.z, run: away(f) < GRAB_RANGE });
    if (enemy.carrier === p) return { x: own.baseX, z: own.baseZ, run: true };
    const defender = p.pid % DEFENDER_EVERY === 0;
    if (!own.atBase && (defender || !enemy.atBase || away(own) < away(enemy))) return to(own);
    // Around a spot, moving on every few seconds: guards patrol and escorts don't bunch up.
    const around = (x: number, z: number, r: number): BotGoal => {
      const a = p.pid * 2.4 + Math.floor(performance.now() / 4000) * 1.9;
      return { x: x + Math.cos(a) * r, z: z + Math.sin(a) * r };
    };
    if (defender) return around(own.baseX, own.baseZ, 6);
    return enemy.carrier ? around(enemy.x, enemy.z, 3) : to(enemy);
  }

  private capture(carrier: ServerPlayer, flag: Flag, now: number): void {
    this.home(flag);
    carrier.carryingFlag = 0;
    carrier.info.score += CAPTURE_SCORE;
    this.addTeamScore(carrier.info.team, 1);
    this.emitFlag('captured', flag.team, carrier.pid);
    this.checkScoreLimit(now);
  }

  private drop(p: ServerPlayer, now: number): void {
    const flag = this.flags?.find((f) => f.carrier === p);
    p.carryingFlag = 0;
    if (!flag) return;
    flag.carrier = null;
    flag.atBase = false;
    flag.droppedAt = now;
    flag.x = p.state.x;
    flag.y = p.state.y;
    flag.z = p.state.z;
    this.emitFlag('dropped', flag.team, p.pid);
  }

  private home(flag: Flag): void {
    if (flag.carrier) flag.carrier.carryingFlag = 0;
    flag.carrier = null;
    flag.atBase = true;
    flag.x = flag.baseX;
    flag.y = flag.baseY;
    flag.z = flag.baseZ;
  }

  private states(): FlagState[] {
    return this.flags.map((f) => ({ team: f.team, x: round(f.x, 2), y: round(f.y, 2), z: round(f.z, 2), carrier: f.carrier?.pid ?? 0, atBase: f.atBase }));
  }

  private emitFlag(kind: FlagEventKind, team: 1 | 2, pid: number): void {
    this.io.to(this.channel).emit('flag', { kind, team, pid, flags: this.states() });
  }
}
