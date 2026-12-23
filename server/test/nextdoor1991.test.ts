// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1991: a quest moves somebody for A only, into the exterior NEXT DOOR (ms_hentuspants 100: from -11,10 to
// -11,11). Somebody tagged who is met in a neighbouring exterior is judged by the cell that tags them (they may have wandered
// over the border): there A has them no more, so A, who stands beside them where the quest sent them, was refused the talk.
import test from 'node:test';
import assert from 'node:assert/strict';
import { movedWorld } from './movedworld';

const HOME = '-11,10', DEST = '-11,11';
const world = (t: test.TestContext) => movedWorld(t, HOME, DEST, 'hentus yansurnummu', 'ms_hentuspants:100');

for (const last of [HOME, DEST]) test(`finding 1991: moved next door for A: A talks to him there, B at home (the simulator was last sent ${last})`, async (t) => {
  const { join, talk, sent, sentAway } = await world(t);
  const a = await join('Mover', HOME), b = await join('Stranger', HOME);
  await sentAway(a);
  await a.go(DEST);
  await sent(last === HOME ? DEST : HOME);
  await sent(last);
  assert.equal(await talk(a, DEST), 'granted', 'refused where the quest sent him');
  assert.equal(await talk(b, HOME), 'granted');
  // At home he is no more for A.
  await a.go(HOME);
  assert.notEqual(await talk(a, HOME), 'granted');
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
