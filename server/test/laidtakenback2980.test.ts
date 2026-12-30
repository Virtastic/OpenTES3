// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2980 (OT3-3842): laid down, back in the pack before the server's answer (a window was open: the game takes it at once), and gone again. The page can ask
// for the first one only when the answer has told it the number (objects.lua askUnackedTake), and by then the pack has been told, or paid for the next drop.
// The record had it once more, and a session that ended there kept it.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { GOLD, RING, SHIELD, everywhere, play, start, sum, type Mover } from './everyplace';

const BEFORE = { pack: [{ id: GOLD, n: 100 }, { id: RING, n: 2 }, { id: SHIELD, n: 1 }], chest: [{ id: RING, n: 2 }] };
type Start = 'silent' | 'told' | 'fresh';
const starts: Start[] = ['silent', 'told', 'fresh'];
const SAID = { silent: 'no pack told yet, ', told: '', fresh: 'come a moment ago, ' };
async function mover(t: TestContext, how: Start, n = 1): Promise<{ m: Mover; tell: () => void }> {
  const fresh = how === 'fresh', pack = BEFORE.pack.map((i) => (i.id === SHIELD ? { ...i, n } : i));
  const m = await start(t, 'Unacked', { warmMoves: true, opFirst: true }, fresh ? { ...BEFORE, pack: BEFORE.pack.slice(0, 2) } : { ...BEFORE, pack });
  if (fresh) { m.add(SHIELD, n); await play(t, m, 'declare'); } // it has come, and no message says from where
  if (how === 'told') await play(t, m, 'declare');
  const tell = m.declare.bind(m);
  m.declare = () => {};
  m.rush = true;
  return { m, tell };
}
const back = (m: Mover, report = true): void => { m.add(SHIELD, 1); if (report) m.one('PlayerItemAcquired', { id: SHIELD, n: 1 }); };
/** The answers are heard, and the page asks for the `nth` of what it laid down. */
async function ask(m: Mover, nth = 0, opId = 900): Promise<void> {
  m.rush = false;
  await m.answers();
  const net = [...m.floor.keys()].sort((a, b) => a - b)[nth]!;
  assert.ok(net !== undefined, `the drop was answered: ${m.log.join('; ')}`);
  m.floor.delete(net);
  m.one('ObjectTakeRequest', { opId, cellKey: m.cell, net, native: true, itemId: SHIELD, n: 1 });
  await m.answers();
}
/** Now, and after the session has ended without another word. */
async function ends(t: TestContext, m: Mover, want: { all: number; pack: number }): Promise<void> {
  await play(t, m, 'settle');
  const at = (await everywhere(m, [SHIELD]))[SHIELD]!;
  await play(t, m, 'lose; back new');
  const later = (await everywhere(m, [SHIELD]))[SHIELD]!, page = m.have(SHIELD);
  m.c.close();
  assert.deepEqual({ all: sum(at), later: sum(later), pack: later['pack'], page }, { all: want.all, later: want.all, pack: want.pack, page: want.pack }, m.log.join('; '));
}

const flags = [false, true];
// (Two packs told between the first drop and the second move, all within one answer of the server: the first drop uses up what came back, and the second move
// is refused as before this finding. A thing laid down goes back into the pack; for one put away nothing here is said.)
for (const how of ['drop', 'put'] as const) for (const from of starts) for (const told0 of flags) for (const told1 of flags) for (const told2 of flags) for (const after of flags)
  if (!(how === 'put' && told0 && told1)) test(`2980: ${SAID[from]}laid down${told0 ? ' (told)' : ''}, back at once${told1 ? ' (told)' : ''}, ${how === 'drop' ? 'laid down' : 'put away'} again${told2 ? ' (told)' : ''}, then asked for${after ? ', told' : ''}: there once`, async (t) => {
    const { m, tell } = await mover(t, from);
    await m.drop(SHIELD, 1);
    if (told0) tell();
    back(m);
    if (told1) tell();
    if (how === 'drop') await m.drop(SHIELD, 1); else await m.put(301, SHIELD, 1);
    if (told2) tell();
    await ask(m);
    if (after) tell();
    await ends(t, m, { all: 1, pack: told0 && told1 ? 1 : 0 });
  });

for (const from of starts) for (const told0 of flags) for (const told of flags) for (const late of flags)
  test(`2980: ${SAID[from]}laid down${told0 ? ' (told)' : ''}, back at once${told ? ' (told)' : ''}, asked for${late ? ' before it is reported' : ''}: it is in the pack`, async (t) => {
    const { m, tell } = await mover(t, from);
    await m.drop(SHIELD, 1);
    if (told0) tell();
    back(m, !late);
    if (told && !late) tell();
    await ask(m);
    if (late) m.one('PlayerItemAcquired', { id: SHIELD, n: 1 });
    if (told && late) tell();
    await ends(t, m, { all: 1, pack: 1 });
  });

for (const first of [0, 1]) for (const told of flags) test(`2980: two laid down, both back, one of them laid down again${told ? ' (told)' : ''}, asked for in ${first ? 'the other' : 'their'} order: one lies there, one is in the pack`, async (t) => {
  const { m, tell } = await mover(t, 'told', 2);
  await m.drop(SHIELD, 1); await m.drop(SHIELD, 1);
  back(m); back(m);
  await m.drop(SHIELD, 1);
  if (told) tell();
  await ask(m, first, 900); await ask(m, 0, 901);
  await ends(t, m, { all: 2, pack: 1 });
});

test('2980: twice over: laid down and back, laid down and back, both asked for: it is in the pack', async (t) => {
  const { m } = await mover(t, 'told');
  for (let i = 0; i < 2; i++) { await m.drop(SHIELD, 1); back(m); }
  await ask(m, 0, 900); await ask(m, 0, 901);
  await ends(t, m, { all: 1, pack: 1 });
});

test('2980: one laid down long before and taken with a window open, another of its kind come and gone meanwhile: both are where they are', async (t) => {
  const { m, tell } = await mover(t, 'told');
  m.rush = false;
  await m.drop(SHIELD, 1);
  const old = [...m.floor.keys()][0]!;
  m.rush = true;
  back(m); // another one, reported
  await m.drop(SHIELD, 1);
  m.rush = false;
  await m.answers();
  m.declare = tell;
  await m.grab({ net: old });
  await ends(t, m, { all: 2, pack: 1 });
});
