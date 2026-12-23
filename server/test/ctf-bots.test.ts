import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAPS, MODES, SIM_DT, createCollisionWorld, findPath, gridNav, reachableCount, walkable, type MapId, type ModeId } from '@game/shared';
import { createRoom } from '../src/rooms/modes';
import { addPlayer, fakeIo, stepRoom } from './helpers';

/** Runs a room of bots for `seconds` of match time, as fast as the machine can. */
function play(mode: ModeId, map: MapId, bots: number, seconds: number, each?: (room: ReturnType<typeof createRoom>) => boolean) {
  const { io, events } = fakeIo();
  const room = createRoom(io, { id: 'b', code: 'BOTSX', name: 'Bots', mode, map, private: true, bots }, {});
  // Someone has to be there for the bots to come; they stand in a corner, out of the match.
  const watcher = addPlayer(room, 'Watcher');
  let now = performance.now();
  stepRoom(room, now);
  room.startNow();
  watcher.shieldUntil = Infinity;
  for (let i = 0; i < seconds / SIM_DT; i++) {
    for (const p of room.players.values()) p.takeInputToken = () => true;
    stepRoom(room, (now += SIM_DT * 1000));
    if (each?.(room)) break;
  }
  room.close();
  return events;
}

describe('Capture the Flag bots', () => {
  it('go for the enemy flag and bring it home', (t) => {
    // Blue stands still and nobody can be hurt: this is about the running, not who wins the duels.
    const events = play('ctf', 'farm', 7, 90, (room) => {
      for (const p of room.players.values()) {
        p.shieldUntil = Infinity;
        p.frozen = p.info.team === 2;
      }
      return false;
    });
    const kinds = events.filter((e) => e.event === 'flag').map((e) => (e.args[0] as { kind: string }).kind);
    t.diagnostic(kinds.join(' '));
    assert.ok(kinds.includes('taken'), 'a bot takes a flag');
    assert.ok(kinds.includes('captured'), 'a bot brings one home');
  });
});

describe('bots find their way', () => {
  for (const id of ['farm', 'town', 'frostbite', 'factory', 'cloister', 'vineyard', 'quarry'] as const) {
    it(`${MAPS[id].name}: every spawn reaches every other through the waypoint grid`, () => {
      const map = MAPS[id];
      const world = createCollisionWorld(map);
      const graph = gridNav(map.spawns, world, map.halfSize);
      assert.equal(reachableCount(graph), graph.points.length, 'one connected grid');
      const [a, b] = [map.spawns[0]!, map.spawns.at(-1)!];
      const route = [a, ...findPath(graph, a, b, world)];
      for (let i = 1; i < route.length; i++) assert.ok(walkable(route[i - 1]!, route[i]!, world), `leg ${i}`);
    });
  }
});

it('quick play fills team matches to at least 4 vs 4', () => {
  for (const id of ['tdm', 'ctf'] as const) assert.ok(MODES[id].fillBots! >= 8, id);
});
