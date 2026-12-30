// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1604: LOST BY CREDIT ALONE. Two steps of Bloodmoon shut another quest that a player alone has always done by then. Credited to
// a friend who has not, they cost them that quest. With [rules] partyHoldSteps such a step waits for the friend. The real server, a leader and three friends.
import test from 'node:test';
import assert from 'node:assert/strict';
import { questWorld, settle } from './questmpworld';

const row = (...stages: number[]) => ({ name: 'q', stages, branches: [] });
const TABLES = { 'phase-quests.json': { bm_draugr: row(80, 85, 100, 110), bm_cariusgone: row(10, 30, 100, 105), bm_cursedcaptain: row(10, 30, 40, 50), bm_sadseer: row(10, 40, 100), ic27_oracle: row(1, 50, 55), ic27_oracle_a: row(10, 40, 45, 50) }, 'phase-ref-effects.json': { targets: {}, stages: {} } };
const CASES = [['BM_Draugr', 85, 100, 110, 'BM_CariusGone', 30, 100], ['BM_CursedCaptain', 30, 40, 50, 'BM_SadSeer', 10, 40]] as const;

for (const rule of ['adjacent', 'any'] as const) for (const hold of [true, false]) for (const [quest, before, step, next, other, short, past] of CASES) {
  test(`1604: ${quest} ${step}, ${hold ? 'held' : 'as before'}, credit ${rule}`, async (t) => {
    const w = await questWorld(t, {}, { tables: TABLES, config: { sharing: { partyQuestCredit: true }, limits: { harness: true, loginPerMinPerIp: 60 }, rules: { partyCredit: rule, ...(hold ? { partyHoldSteps: true } : {}) } } });
    const lead = await w.join('lead'), done = await w.join('done'), short1 = await w.join('short'), never = await w.join('never'), all = [lead, done, short1, never];
    const write = (p: typeof lead, questId: string, index: number): void => { p.c.sendEvent('JournalEntry', { questId, index }); };
    for (const p of all) write(p, quest, before);
    for (const p of [lead, done]) write(p, other, past);
    write(short1, other, short);
    await settle(400);
    for (const p of [done, short1, never]) await w.party(lead, p);
    const awake = (): void => { for (const p of w.server.roster.inWorld()) p.lastActivityAt = Date.now(); };
    const at = (): (number | undefined)[] => all.map((p) => w.server.playerStore.getCached(p.charId)?.journal?.[quest]);
    awake();
    write(lead, quest, step);
    await settle(400);
    assert.deepEqual(at(), hold ? [step, step, before, before] : [step, step, step, step]);
    write(lead, quest, next);
    await settle(400);
    assert.deepEqual(at(), hold ? [next, next, before, before] : [next, next, next, next], 'and nobody is carried over it');
    if (!hold) return;
    awake();
    write(short1, other, past); // the other quest first: then a friend's step is theirs too
    await settle(200);
    write(never, quest, step); // or straight on by their own word, as alone
    await settle(400);
    assert.deepEqual(at(), [next, next, step, step]);
  });
}

// OT3-3430: Adusamsi's goodbye, for a friend whom Lalatia has not sent.
for (const rule of ['adjacent', 'any'] as const) for (const hold of [true, false]) for (const step of [40, 45]) test(`3430: IC27_Oracle_A ${step}, ${hold ? 'held' : 'as before'}, credit ${rule}`, async (t) => {
  const w = await questWorld(t, {}, { tables: TABLES, config: { sharing: { partyQuestCredit: true }, limits: { harness: true, loginPerMinPerIp: 60 }, rules: { partyCredit: rule, ...(hold ? { partyHoldSteps: true } : {}) } } });
  const lead = await w.join('lead'), sent = await w.join('sent'), unsent = await w.join('unsent'), all = [lead, sent, unsent];
  const write = (p: typeof lead, questId: string, index: number): void => { p.c.sendEvent('JournalEntry', { questId, index }); };
  const at = (q: string): (number | undefined)[] => all.map((p) => w.server.playerStore.getCached(p.charId)?.journal?.[q]);
  for (const p of all) write(p, 'IC27_Oracle_A', 10);
  for (const p of [lead, sent]) write(p, 'IC27_Oracle', 1);
  await settle(400);
  for (const p of [sent, unsent]) await w.party(lead, p);
  for (const p of w.server.roster.inWorld()) p.lastActivityAt = Date.now();
  write(lead, 'IC27_Oracle_A', step);
  await settle(400);
  // (45 has 40 before it: under "adjacent" only a friend who stood level with the writer passes over it.)
  assert.deepEqual(at('IC27_Oracle_A'), [step, step, hold ? 10 : step]);
  write(lead, 'IC27_Oracle', 50);
  await settle(400);
  assert.deepEqual(at('IC27_Oracle')[2], undefined, 'not begun, not credited: Lalatia can still send them');
  if (!hold) return;
  write(unsent, 'IC27_Oracle', 1);
  await settle(200);
  write(unsent, 'IC27_Oracle_A', step);
  await settle(400);
  assert.deepEqual(at('IC27_Oracle_A'), [step, step, step], 'their own word');
});
