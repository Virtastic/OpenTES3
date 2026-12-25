// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3528 (s2242): A TALK OVER THE LINE OF A CELL. The page names its player's own cell. Rolf Long-Tooth stands 72 units over the line, and whoever
// came back to him from the other side read "not here in the story you are in" at every click.
import test from 'node:test';
import assert from 'node:assert/strict';
import { movedWorld, KEY, R, type Body } from './movedworld';

const HOME = '-22,23', DEST = '-21,23', STAGE = 'bm_bearhunt1:25';
const wait = (ms = 700): Promise<void> => new Promise((r) => setTimeout(r, ms)); // two requests a second
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

async function woods(t: test.TestContext, home = HOME, dest = DEST) {
  const w = await movedWorld(t, home, dest, 'rolf long-tooth', STAGE);
  const world = w.server.world as Any;
  const player = (charId: string) => w.server.roster.inWorld().find((p) => p.charId === charId)!;
  /** The simulator has been told of both cells since the quest moved him. */
  const settled = async (): Promise<void> => { await wait(300); await w.sent(home); await w.sent(dest); };
  const holds = () => w.peer.inbox.events.filter((e) => e.name === 'ActorAI' && (e.value as Body)['hold'] !== undefined)
    .map((e) => e.value as Body).map((b) => [b['hold'], b['cellKey'], b['vphase'] ?? null]);
  const ask = async (who: { c: Any }, cellKey: string, want = true): Promise<string> => {
    who.c.inbox.events = who.c.inbox.events.filter((e: Any) => e.name !== 'DialogueLockResult');
    who.c.sendEvent('DialogueLock', { ref: R, cellKey, want });
    const got = (await who.c.waitEvent('DialogueLockResult')).value as Body;
    await wait();
    return got['granted'] === true ? 'granted' : String(got['reason'] ?? 'no');
  };
  const phase = (charId: string, cell: string): string => world.viewerPhaseKey(player(charId), cell);
  return { ...w, world, player, settled, holds, ask, phase };
}

test('s2242: alone, one click from the other side of the line: he answers, and it is their own Rolf who stands still', async (t) => {
  const w = await woods(t), a = await w.join('Ana', HOME);
  await w.sentAway(a); await w.settled();
  w.peer.inbox.events.length = 0;
  assert.equal(await w.ask(a, HOME), 'granted');
  assert.deepEqual(w.holds(), [[true, DEST, w.phase(a.charId, DEST)]]);
  await w.ask(a, HOME, false); // the page names its own cell here too
  assert.deepEqual(w.holds().at(-1), [false, DEST, w.phase(a.charId, DEST)]);
});

test('s2242: he walked back over the line on the second way, and they come from the side he left', async (t) => {
  const w = await woods(t), a = await w.join('Ana', DEST);
  await w.sentAway(a); await w.settled();
  const was = w.phase(a.charId, DEST), sim = w.server.roster.inWorld().find((p) => p.system)!;
  assert.equal(w.world.restCrossed(sim.id, DEST, KEY, was, HOME, { x: -172104, y: 193469, z: 452, rotZ: 0 }), true);
  await w.settled(); await w.hold(HOME);
  w.peer.inbox.events.length = 0;
  assert.equal(await w.ask(a, DEST), 'granted');
  assert.deepEqual(w.holds(), [[true, HOME, w.phase(a.charId, HOME)]]);
  await a.go('-19,23'); await wait(300); // gone from the cell they asked in: the talk is over
  assert.deepEqual(w.holds().at(-1), [false, HOME, w.phase(a.charId, HOME)]);
});

test('two friends, one on each side, and a stranger at his home', async (t) => {
  const w = await woods(t), a = await w.join('Ana', HOME), b = await w.join('Bo', DEST), s = await w.join('Stranger', HOME);
  await w.sentAway(a); await w.sentAway(b); await w.settled();
  w.peer.inbox.events.length = 0;
  assert.equal(await w.ask(a, HOME), 'granted');
  assert.equal(await w.ask(b, DEST), 'granted');
  await w.hold(HOME);
  assert.equal(await w.ask(s, HOME), 'granted');
  const own = w.phase(a.charId, DEST);
  assert.equal(w.phase(b.charId, DEST), own, 'one world for both');
  assert.deepEqual(w.holds().filter((h) => h[0] === true).map((h) => [h[1], h[2]]).filter(([c, v], i, l) => l.findIndex((x) => x[0] === c && x[1] === v) === i), [[DEST, own], [HOME, null]],
    'the stranger holds the one at home, and only that one');
  w.peer.inbox.events.length = 0;
  await w.ask(a, HOME, false);
  assert.deepEqual(w.holds().filter((h) => h[0] === false), [], 'the other friend still talks to him');
});

test('nothing more than that is granted', async (t) => {
  const w = await woods(t), a = await w.join('Ana', HOME);
  await w.sentAway(a); await w.settled();
  const next = (cell: string) => w.world.ownCopyNextDoor(w.player(a.charId), cell, KEY);
  assert.equal(next(HOME), DEST);
  assert.equal(next(DEST), undefined, 'he is in the cell they name: as ever');
  await a.go('-19,23');
  assert.equal(next('-19,23'), undefined, 'two cells away');
  assert.equal(next('-20,23'), undefined, 'the cell between named instead of their own');
  await a.go(HOME);
  const s = await w.join('Stranger', HOME);
  assert.equal(w.world.ownCopyNextDoor(w.player(s.charId), HOME, KEY), undefined, 'a stranger to the quest has none next door');
  await s.go('-20,23');
  assert.equal(w.world.ownCopyNextDoor(w.player(s.charId), '-20,23', KEY), undefined, 'nor from the other side of the copy');
  w.world.fileQuietly(a.charId, HOME, KEY, { t: 'dead' }); // he fell in their world
  await wait(300);
  assert.equal(next(HOME), undefined, 'dead in their world: nobody next door');
});

test('indoors a room next door is no neighbour', async (t) => {
  const w = await woods(t, "skaal village, shaman's hut", 'skaal village, the greathall'), a = await w.join('Ana', "skaal village, shaman's hut");
  await w.sentAway(a); await w.settled();
  assert.equal(await w.ask(a, "skaal village, shaman's hut"), 'absent_in_phase');
});
