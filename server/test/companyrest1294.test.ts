// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1294: ONE SLEEPS A MONTH OR SITS IN JAIL, THE OTHER IS BUSY. A rest moves the rester's own clock: the friend who
// has somebody to lead, a private fight and a talk going keeps all three, their own hour and their record as it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, contentRef, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const LED = 'c:50:1', FOE = 'c:51:1', Q = 'pilgrimage', PRISON = 'Imperial Prison Ship';
const REFS = { [CELL]: { 'c:50:0': { id: 'lost pilgrim', stages: [`${Q}:10`, `${Q}:70`] }, 'c:51:0': { id: 'townsman', stages: [`${Q}:10`] }, 'c:52:0': { id: 'clerk' } } };
const doc = (w: GroupWorld, f: Friend): Record<string, unknown> => {
  const { lastSeen: _l, positions: _p, ...d } = JSON.parse(JSON.stringify(w.server.playerStore.getCached(f.charId))) as Record<string, unknown>;
  return d;
};
const changed = (a: Record<string, unknown>, b: Record<string, unknown>): string[] =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
const copies = (w: GroupWorld) => w.server.world.variants.inCell(CELL).filter((v) => v.state === 'live');
const names = (w: GroupWorld): string[] => copies(w).map((v) => `${v.refKey} ${v.follow === undefined ? 'fights' : 'walks'}`).sort();
const foe = (w: GroupWorld, f: Friend) => (w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[FOE] as Body | undefined)?.['t'];

for (const who of ['the leader', 'the friend']) for (const jail of [false, true]) {
  test(`finding 1294: ${who} ${jail ? 'goes to jail for' : 'sleeps'} thirty days, the other leads somebody, fights and talks: nothing of it is touched`, async (t) => {
    const w = await groupWorld(t, {}, REFS);
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    for (const f of [a, b]) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})[Q] = 10; }, 'soon');
    w.party(a, b);
    await settle(300);
    const out = who === 'the leader' ? a : b, stays = out === a ? b : a;
    w.server.world.onEscortOrder?.(stays.me, CELL, CELL, LED);
    await settle(300);
    w.blow(stays, 51);
    await settle(500);
    stays.c.sendEvent('DialogueLock', { ref: contentRef(52), cellKey: CELL, want: true });
    await settle(2600);
    const before = doc(w, stays), had = names(w), hour = (): string => JSON.stringify(w.server.world['cells'].worldM7().time), sky = hour();
    assert.deepEqual(had.length, 2, `somebody to lead and a fight: ${had.join()}`);
    out.c.sendEvent('WorldTimeRequest', { advanceHours: 720, reason: 'rest', slept: 720 });
    await settle(300);
    if (jail) await w.walk(out, PRISON);
    await settle(2500);
    assert.equal(w.server.playerStore.getCached(out.charId)?.timeOffsetHours, 720, 'thirty days for one of them');
    assert.equal(hour(), sky, 'none for the world');
    assert.deepEqual(changed(before, doc(w, stays)), [], 'and nothing in the record of the other');
    assert.deepEqual(names(w), had, 'the walk and the fight stand');
    assert.equal(w.server.quests?.isDialogueHolder?.('c:52:1', stays.id), true, 'and so does the talk');
    w.copyDies(copies(w).find((v) => v.refKey === FOE)!.phase, 51, stays);
    await settle(600);
    assert.equal(foe(w, stays), 'dead', 'the fight is won');
    assert.equal(foe(w, out), jail ? undefined : 'dead', 'also for a friend who stood there, not for one in jail');
    assert.equal(copies(w).some((v) => v.refKey === LED), true, 'and the walk goes on');
  });
}
