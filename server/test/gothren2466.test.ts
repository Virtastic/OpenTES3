// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2466: GOTHREN'S DEATH IS HIS VOTE. Avis kills him for House Telvanni's Hortator vote, Brannoc stands beside.
// CountTelvanniHortator counts him by GetDeadCount only. The rows below are those of the retail files (scan-quests.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, retail } from './sideplan';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', FAR = '40,40';
const TABLES = {
  'story-kills.json': Object.fromEntries(['gothren', 'neloth'].map((id) => [id, [{ quest: 'mg_killtelvanni', index: 100, source: 't', asks: 10 }]])),
  'story-talk.json': {
    gothren: [['b7_aryonhort', 0, 0], ['b7_gothrenhort', 0, 29], ['b7_gothrenhort', 30, 59], ['ht_archmagister', 0, 0]],
    neloth: [['b7_nelothhort', 0, 49]], // he can still give his vote by a word
  },
  'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
  'phase-quests.json': Object.fromEntries(['b7_gothrenhort', 'b7_nelothhort', 'b7_telvannihort', 'mg_killtelvanni'].map((q) => [q, { name: q, kind: 'main', stages: [10, 30, 50, 60, 70, 100], branches: [] }])),
};
const own = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X];
const count = (f: Friend, id: string) => eventsOf(f.c, 'WorldKillCount').filter((v) => v['refId'] === id).at(-1)?.['count'];
async function kill(w: GroupWorld, who: Friend, id: string): Promise<void> {
  w.blow(who, 50, id);
  await until(() => w.server.forks.size === 1, 'the fight started');
  w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: w.server.forks.all()[0]!.phase, deathNo: 1,
    killerPlayerId: w.server.roster.inWorld().find((p) => p.system === true)!.id, killedRecordId: id, hitters: [who.id] });
  await until(() => w.server.forks.size === 0, 'the fight is over');
  await settle(200);
}

for (const [where, stages] of [['both ask the councillors', { a2_6_incarnate: 50 }], ['the friend has been put off by him', { a2_6_incarnate: 50, b7_gothrenhort: 30 }], ['the friend is not that far yet', {}]] as const) {
  test(`finding 2466: the friend who stood by has Gothren's vote too: ${where}`, async (t) => {
    const w = await groupWorld(t, {}, { [CELL]: { [X]: { id: 'gothren' } } }, TABLES);
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    // Before the party, so that no stage is credited.
    a.c.sendEvent('JournalEntry', { questId: 'a2_6_incarnate', index: 50 });
    for (const [questId, index] of Object.entries(stages)) b.c.sendEvent('JournalEntry', { questId, index });
    await settle(200);
    w.party(a, b);
    await kill(w, a, 'gothren');
    assert.deepEqual([count(a, 'gothren'), count(b, 'gothren')], [1, 1], 'GetDeadCount on both pages');
    await w.walk(a, FAR); await w.walk(b, FAR);
    await settle(4500); // two sweeps
    assert.deepEqual([own(w, a), own(w, b)], [{ t: 'dead' }, { t: 'dead' }], 'for good');
  });
}

test('finding 2466: a councillor who can still say yes stays with the friend, as before (1180)', async (t) => {
  const w = await groupWorld(t, {}, { [CELL]: { [X]: { id: 'neloth' } } }, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  a.c.sendEvent('JournalEntry', { questId: 'mg_killtelvanni', index: 10 });
  b.c.sendEvent('JournalEntry', { questId: 'b7_nelothhort', index: 10 });
  await settle(200);
  w.party(a, b);
  await kill(w, a, 'neloth');
  assert.deepEqual([count(a, 'neloth'), count(b, 'neloth')], [1, undefined]);
  await w.walk(b, FAR);
  await until(() => own(w, b) === undefined, 'he lives for Brannoc');
  assert.deepEqual(own(w, a), { t: 'dead' });
});

test('finding 2466: nobody loses anything by his death: over the retail files his lines only put people off, and no line that gives something asks for him alive', { skip: MW ? false : 'no retail Morrowind.esm under play/mwdata' }, async () => {
  const { db } = await retail();
  const bare = (s: string) => s.split(/\r?\n/).map((l) => l.replace(/;.*$/, '').trim()).filter(Boolean);
  let his = 0;
  const gives: string[] = [], alive: string[] = [];
  for (const [topic, d] of db.dials) for (const i of d.infos.values()) {
    const lines = bare(i.result);
    if (i.actor?.toLowerCase() === 'gothren') {
      his++;
      for (const l of lines) if (!/^(Journal,?\s+"?B7_GothrenHort"?,?\s+(30|50|60)|ModDisposition,?\s+-\d+|Goodbye|Choice\b.*)$/i.test(l)) gives.push(`${topic}: ${l}`);
    }
    if (i.conds.some((c) => /^gothren$/i.test(c.name) && c.cmp === '0' && c.value === 0)) for (const l of lines) alive.push(l);
  }
  assert.ok(his >= 8, `${his} lines of his`);
  assert.deepEqual(gives, []);
  assert.deepEqual([...new Set(alive)].sort(), ['Journal B7_AryonHort 40', 'ShowMap "Tel Aruhn"'], '40 is said at 50 or later: it writes nothing back');
  const count = bare(db.scripts.get('counttelvannihortator') ?? '');
  assert.ok(count.some((l) => /GetDeadCount "?Gothren/i.test(l)) && !count.some((l) => /B7_GothrenHort/i.test(l)), 'his vote is his death and nothing else');
});
