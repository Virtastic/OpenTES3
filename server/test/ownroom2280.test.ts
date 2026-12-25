// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2280, the part its page called not covered: A PAGE RELOADED IN THE VERY ROOM. Its session is resumed, so the server knows the room, left it
// out of what goes out with the login, and sent the room's state right after RestoreDone. The page still waits in the boot room then and drops what is
// said about things it has not loaded; what comes when it is home may be later than the first frames of the scripts there. A new login never had this.
import test from 'node:test';
import assert from 'node:assert/strict';
import { questWorld, settle, type Body } from './questmpworld';
import type { TestClient } from './helpers';

const ROOM = 'balmora, hlaalu council manor', BOOK = 'c:300:1', BELL = 'c:301:1';
const analysis = { readsPlayer: ['journal'], globalsRead: [], globalsWritten: [], refWrites: [], onActivate: true, onDeath: false };
type Vars = Record<string, Record<string, number>>;

/** What the login said about the room, in the order it was said. */
const told = (c: TestClient): string[] => c.inbox.events.flatMap((e) => {
  const v = e.value as { members?: Record<string, Vars>; memberVars?: Vars; cellKey?: string };
  if (e.name === 'RestoreDone') return ['RestoreDone'];
  if (e.name === 'PhaseView' && v.members?.[ROOM]) return [`login ${JSON.stringify(v.members[ROOM])}`];
  if (e.name === 'WorldCellState' && v.cellKey === ROOM) return [`room ${JSON.stringify(v.memberVars?.[BOOK] ?? null)}`];
  return [];
});

for (const classes of [true, false]) {
  test(`finding 2280: a page reloaded in the room knows what its scripts did before they run, script classes ${classes ? 'on' : 'off'}`, async (t) => {
    const w = await questWorld(t, { 200: 'nileno dorvayn' }, { cell: ROOM, config: { sharing: { scriptClasses: classes }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 200 } },
      tables: { 'client-local-refs.json': { [ROOM]: { 'c:300:0': 'bookscript', 'c:301:0': 'bellscript' } },
        'script-classes.json': { bookscript: { run: 'client', why: ['reads-player'], attachedTo: ['book'], analysis: { ...analysis, actsFromZero: ['doonce'] } }, bellscript: { run: 'client', why: ['reads-player'], attachedTo: ['bell'], analysis } } } });
    const enter = async (p: Awaited<ReturnType<typeof w.join>>) => { p.c.sendCellChange(ROOM, 100, 100, 0); await p.c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === ROOM); await settle(); };
    let a = await w.join('Avis');
    const b = await w.join('Brannoc');
    await enter(a); await enter(b);
    w.server.playerStore.update(a.charId, (d) => { d.memberVars = { [ROOM]: { [BOOK]: { doOnce: 1 }, [BELL]: { doOnce: 1 } } }; });
    const mine = `login ${JSON.stringify({ [BOOK]: { doOnce: 1 } })}`;
    a.c.close(); await a.c.closed; await settle();
    a = await w.join('Avis', false, a.token); // SessionResume: F5, a crash, a lost GPU
    await settle();
    assert.deepEqual(told(a.c).slice(0, 2), [mine, 'RestoreDone'], 'resumed: the book with the login, before the scripts are let go; the bell may wait for its room');
    assert.ok(told(a.c).slice(2).some((x) => x === 'room {"doOnce":1}'), 'and the room says the same again');
    a.c.close(); await a.c.closed; await settle();
    a = await w.join('Avis', true);
    await settle();
    assert.deepEqual(told(a.c).slice(0, 2), [mine, 'RestoreDone'], 'signed in again: as it always was');
    b.c.close(); await b.c.closed; await settle();
    const again = await w.join('Brannoc', false, b.token);
    await settle();
    assert.deepEqual(told(again.c).filter((x) => x.startsWith('login')), [], 'the friend beside them hears nothing of it');
  });
}
