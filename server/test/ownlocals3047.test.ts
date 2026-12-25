// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3047 (s2066): A PAGE IS NOT TOLD ITS OWN NUMBERS. The marker that leads the Ristaag (trackerScript) stands in one cell, the hunt goes on in the
// next. The page files the script's locals only from the marker's own cell, so what the script did meanwhile is news to the server; back in the cell it
// got the old numbers, "Rolf and Grerid have arrived" among them, and the second walk was over before it began.
import test from 'node:test';
import assert from 'node:assert/strict';
import { questWorld, settle, type Body } from './questmpworld';

const MARKER = '-22,23', HUNT = '-21,23', TRACKER = 300, PUBLIC = 301;
const R = (i: number) => ({ __refnum: { index: i, contentFile: 1 } });
const K = (i: number) => `c:${i}:1`;

async function hunt(t: test.TestContext, classes = true, script = 'trackerscript') {
  const w = await questWorld(t, { 200: 'rolf long-tooth' }, {
    cell: HUNT, config: { sharing: { scriptClasses: classes }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 200 } },
    tables: {
      'client-local-refs.json': { [MARKER]: { [`c:${TRACKER}:0`]: script } },
      'script-classes.json': { [script]: { run: 'client', attachedTo: ['active_bm_tracker1'], why: ['player'] }, worldscript: { run: 'world', attachedTo: ['lamp'], why: ['ambient'] } },
    } });
  const go = async (p: Awaited<ReturnType<typeof w.join>>, cell: string, ref = TRACKER): Promise<Record<string, number>> => {
    const [x, y] = cell.split(',').map(Number) as [number, number];
    p.c.inbox.events.length = 0;
    p.c.sendCellChange(cell, x * 8192 + 4000, y * 8192 + 4000, 0);
    const st = (await p.c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === MARKER)).value as { memberVars?: Record<string, Record<string, number>> };
    return st.memberVars?.[K(ref)] ?? {};
  };
  const file = async (p: Awaited<ReturnType<typeof w.join>>, vals: Record<string, number>, ref = TRACKER) => {
    for (const [name, value] of Object.entries(vals)) p.c.sendEvent('MemberVarUpdate', { ref: R(ref) as never, cellKey: MARKER, name, value });
    await settle(120);
  };
  return { ...w, go, file };
}

test('s2066: back at the marker, the page does not get the first walk\'s numbers again', async (t) => {
  const w = await hunt(t);
  const b = await w.join('Bo');
  await w.go(b, MARKER);
  await w.file(b, { moving: 10, sattirdone: 1, greriddone: 1, rolfdone: 1 });
  await w.go(b, HUNT); // the script goes on there and clears them; the page files nothing of it
  assert.deepEqual(await w.go(b, MARKER), {}, 'what this login filed itself is not said to it again');
  assert.deepEqual(w.server.playerStore.getCached(b.charId)?.memberVars?.[MARKER]?.[K(TRACKER)], { moving: 10, sattirdone: 1, greriddone: 1, rolfdone: 1 }, 'the server keeps them');
});

test('a new login gets all of them: a page that starts again, and one whose session goes on', async (t) => {
  const w = await hunt(t);
  let b = await w.join('Bo');
  await w.go(b, MARKER);
  await w.file(b, { state: 20, moving: 10 });
  b.c.close(); await b.c.closed; await settle(200);
  b = await w.join('Bo', false, b.token); // SessionResume
  assert.deepEqual(await w.go(b, MARKER), { state: 20, moving: 10 }, 'resumed');
  b.c.close(); await b.c.closed; await settle(200);
  b = await w.join('Bo', true);
  assert.deepEqual(await w.go(b, MARKER), { state: 20, moving: 10 }, 'signed in again');
});

test('what somebody else wrote since goes out, the same number too; the rest stays home', async (t) => {
  const w = await hunt(t);
  const b = await w.join('Bo');
  await w.go(b, MARKER);
  await w.file(b, { state: 20, moving: 10, paused: 1 });
  await w.go(b, HUNT);
  const q = w.server.quests as unknown as { mirrorLocal(m: object, cell: string, ref: object, name: string, value: number, body: object): void };
  const me = w.server.roster.get(b.id)!, ref = { kind: 'ref', key: K(TRACKER), index: TRACKER, contentFile: 1 };
  q.mirrorLocal(me, MARKER, ref, 'state', 30, {}); // a friend's credit, another value
  q.mirrorLocal(me, MARKER, ref, 'moving', 10, {}); // ... and the value it had already
  assert.deepEqual(await w.go(b, MARKER), { state: 30, moving: 10 });
  await w.file(b, { state: 40 }); // from here on it is the page's own again
  await w.go(b, HUNT);
  assert.deepEqual(await w.go(b, MARKER), { moving: 10 });
});

test('a friend gets none of it, and an object of no such script is told as before', async (t) => {
  const w = await hunt(t);
  const a = await w.join('Ana'), b = await w.join('Bo');
  await w.go(a, MARKER); await w.go(b, MARKER);
  await w.file(b, { state: 20 }); await w.file(b, { talked: 1 }, PUBLIC);
  await w.go(a, HUNT); await w.go(b, HUNT);
  assert.deepEqual(await w.go(a, MARKER), {});
  assert.deepEqual(await w.go(b, MARKER, PUBLIC), { talked: 1 }, 'the page takes every replay of that one, and the simulator runs it too');
});

test('with the script classes off: only the scripts the page was told are its own', async (t) => {
  for (const [script, back] of [['trackerscript', {}], ['someotherscript', { moving: 10 }]] as const) {
    const w = await hunt(t, false, script);
    const b = await w.join('Bo');
    await w.go(b, MARKER);
    await w.file(b, { moving: 10 });
    await w.go(b, HUNT);
    assert.deepEqual(await w.go(b, MARKER), back, script);
  }
});

test('what the closed page set, and the next one tells right after its login, goes out to it', async (t) => {
  const w = await hunt(t);
  w.server.world.contentRefCell = (k) => (k === K(TRACKER) ? MARKER : undefined);
  const b = await w.join('Bo');
  b.c.sendEvent('MemberVarUpdate', { key: K(TRACKER), name: 'state', value: 30, cellKey: MARKER });
  await settle(120);
  assert.deepEqual(await w.go(b, MARKER), { state: 30 }, 'this engine has not run the script yet');
});
