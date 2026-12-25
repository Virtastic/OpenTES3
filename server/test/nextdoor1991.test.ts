// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1991: a quest moves somebody for A only, into the exterior NEXT DOOR (ms_hentuspants 100: from -11,10 to
// -11,11). Somebody tagged who is met in a neighbouring exterior is judged by the cell that tags them (they may have wandered
// over the border): there A has them no more, so A, who stands beside them where the quest sent them, was refused the talk.
import test from 'node:test';
import assert from 'node:assert/strict';
import { movedWorld, R, type Body } from './movedworld';

const HOME = '-11,10', DEST = '-11,11';
const world = (t: test.TestContext) => movedWorld(t, HOME, DEST, 'hentus yansurnummu', 'ms_hentuspants:100');

for (const last of [HOME, DEST]) test(`finding 1991: moved next door for A: A talks to him there, B at home (the simulator was last sent ${last})`, async (t) => {
  const { server, peer, hold, join, talk, sent, sentAway } = await world(t);
  const open = async (who: Awaited<ReturnType<typeof join>>, cellKey: string): Promise<string> => { // and not ended
    who.c.inbox.events = who.c.inbox.events.filter((e) => e.name !== 'DialogueLockResult');
    who.c.sendEvent('DialogueLock', { ref: R, cellKey, want: true });
    const got = (await who.c.waitEvent('DialogueLockResult')).value as Body;
    return got['granted'] === true ? 'granted' : String(got['reason'] ?? 'no');
  };
  const holds = async (n: number): Promise<unknown[][]> => {
    const all = (): unknown[][] => peer.inbox.events.filter((e) => e.name === 'ActorAI' && (e.value as Body)['hold'] !== undefined)
      .map((e) => e.value as Body).map((v) => [v['hold'], v['cellKey'], v['vphase'] ?? null]);
    await peer.waitUntil(() => all().length >= n, `${n} held`);
    return all();
  };
  const a = await join('Mover', HOME), b = await join('Stranger', HOME);
  await sentAway(a);
  await a.go(DEST);
  await sent(last === HOME ? DEST : HOME);
  await sent(last);
  assert.equal(await talk(a, DEST), 'granted', 'refused where the quest sent him');
  assert.equal(await talk(b, HOME), 'granted');
  // A back at home, naming home: the page always names its player's own cell (OT3-3528). It is A's own copy next door that
  // is talked to and held; the one at home is nobody's but B's, who talks to him while A's talk still runs.
  await a.go(HOME);
  const person = server.roster.inWorld().find((p) => p.charId === a.charId)!;
  const own = (server.world as unknown as { viewerPhaseKey(p: unknown, c: string): string }).viewerPhaseKey(person, DEST);
  peer.inbox.events.length = 0;
  assert.equal(await open(a, HOME), 'granted');
  assert.deepEqual(await holds(1), [[true, DEST, own]], 'not A\'s own copy next door, or somebody else as well');
  await hold(HOME); // the stand-in has the cell it entered last
  peer.inbox.events.length = 0;
  assert.equal(await open(b, HOME), 'granted');
  assert.deepEqual(await holds(1), [[true, HOME, null]], 'B does not have the one at home');
});

test('finding 1991: the moment he is moved, before the simulator was sent A\'s world', async (t) => {
  const { join, talk, sent, sentAway } = await world(t);
  const first = await join('Before', HOME); // somebody else's world has him tagged at home already
  await sentAway(first);
  await sent(HOME);
  const a = await join('Mover', DEST);
  await sentAway(a);
  assert.equal(await talk(a, DEST), 'granted');
});

test('finding 1991: moved further than next door: at his old home there is no talk with him for A', async (t) => {
  const { join, talk, sent, sentAway } = await movedWorld(t, HOME, '-11,13', 'hentus yansurnummu', 'ms_hentuspants:100');
  const a = await join('Mover', HOME), b = await join('Stranger', HOME);
  await sentAway(a);
  await sent('-11,13');
  await sent(HOME);
  assert.equal(await talk(a, HOME), 'absent_in_phase');
  assert.equal(await talk(b, HOME), 'granted');
});
