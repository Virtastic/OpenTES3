// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2648 (finding 1431): SOMEBODY ELSE'S LINE GIVES THEM TO YOU. "Rabinna"->AiFollowCell Player stands in Relam Arinith's
// answer: the talk was with Relam, so "Rabinna follows me" was refused and she never left Fatleg's Drop Off. Four retail lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';
import { TestClient } from './helpers';
import { HandOvers } from '../src/core/handovers';
import { SLAVE_SALES } from '../src/core/stuckrepair';
import { MW } from './esmfacts';

const GIVES = [
  { speaker: 'relam arinith', actor: 'rabinna', stage: 'mv_slavemule:30', held: ['mv_slavemule:65', 'mv_slavemule:75', 'mv_slavemule:100', 'mv_slavemule:111'] },
  { speaker: 'llovyn andus', actor: 'guar_llovyn_unique' },
  { speaker: 'hlormar wine-sot', actor: 'sosia caristiana' },
  { speaker: 'baladas demnevanni', actor: 'centurion_shock_baladas', stage: 'ht_dahrkmezalf:100' },
];
// Speakers c:50.., the given c:60.., a bystander c:70 whose line gives nobody.
const REFS = { [CELL]: Object.fromEntries(GIVES.map((g, i) => [`c:${60 + i}:0`, { id: g.actor, ops: ['aifollow'], stages: g.stage ? [g.stage] : [] }])) };
const TABLES = { 'follow-gifts.json': { gives: GIVES, speakers: { [CELL]: Object.fromEntries(GIVES.map((g, i) => [`c:${50 + i}:0`, g.speaker])) } } };
const RAB = 'c:60:1', NEXT = '0,1', FAR = '6,6';

const talk = (f: Friend, index: number, want = true) => f.c.sendEvent('DialogueLock', { ref: contentRef(index), cellKey: CELL, want });
const claim = (f: Friend, index: number, cellKey = CELL) => f.c.sendEvent('ActorAI', { cellKey, epoch: 0, ref: contentRef(index), follow: f.id });
const live = (w: GroupWorld, index: number, cell = CELL) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === `c:${index}:1` && v.state === 'live');
const doc = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)!;
async function ask(f: Friend, index: number): Promise<void> {
  const n = eventsOf(f.c, 'DialogueLockResult').length;
  talk(f, index);
  await until(() => eventsOf(f.c, 'DialogueLockResult').length > n, `${f.name} talks to ${index}`);
  await settle(600); // two locks a second at most
}
async function back(t: { after(fn: () => unknown): void }, w: GroupWorld, f: Friend, cell: string): Promise<void> {
  f.c.ws.terminate();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === f.charId), `${f.name} is gone`);
  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  await c.joinExisting(f.name);
  const [x, y] = cell.split(',').map((n) => Number(n) * 8192 + 4096) as [number, number];
  c.sendCellChange(cell, x, y, 0);
  await until(() => w.server.roster.inWorld().some((p) => p.charId === f.charId && p.cellKey === cell), `${f.name} is back`);
  f.c = c; f.me = w.server.roster.inWorld().find((p) => p.charId === f.charId)!; f.id = f.me.id;
  w.awake(f);
}
const quick = (t: { after(fn: () => unknown): void }): void => {
  const was = HandOvers.ARRIVE_MS;
  HandOvers.ARRIVE_MS = [100, 600];
  t.after(() => { HandOvers.ARRIVE_MS = was; });
};

test('finding 1431: all four come along once the one who gives them away was talked to, and nobody comes without that talk', async (t) => {
  const w = await groupWorld(t, { phases: { maxPerCell: 8 } }, REFS, TABLES);
  const a = await w.join('Avis');
  for (const [i, g] of GIVES.entries()) {
    claim(a, 60 + i);
    await settle(200);
    assert.equal(live(w, 60 + i).length, 0, `${g.actor}: a claim out of the blue`);
    await ask(a, 50 + ((i + 1) % GIVES.length));
    claim(a, 60 + i);
    await settle(200);
    assert.equal(live(w, 60 + i).length, 0, `${g.actor}: another giver's conversation gives them nobody else's`);
    await ask(a, 50 + i);
    claim(a, 60 + i);
    await until(() => live(w, 60 + i)[0]?.follow === a.id, `${g.actor} follows Avis, on ${g.speaker}'s word`);
    talk(a, 50 + i, false);
    await settle(600);
  }
  assert.deepEqual([...doc(w, a).given ?? []].sort(), GIVES.map((g) => g.actor).sort());
  assert.equal(eventsOf(a.c, 'ScriptOrderRefused').length, 0);
});

test('finding 1431: two strangers ask Relam at once, and a third later: each has their own Rabinna', async (t) => {
  const w = await groupWorld(t, {}, REFS, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  await Promise.all([ask(a, 50), ask(b, 50)]);
  claim(a, 60); claim(b, 60);
  await until(() => live(w, 60).length === 2, 'two of her');
  assert.deepEqual(live(w, 60).map((v) => v.follow).sort(), [a.id, b.id].sort());
  await w.walk(a, FAR); await w.walk(b, FAR);
  await ask(c, 50);
  claim(c, 60);
  await until(() => live(w, 60).some((v) => v.follow === c.id), 'Cyra finds her there, and has her too');
});

test('finding 1431: a friend in the party walks with the same one, and may ask as well', async (t) => {
  const w = await groupWorld(t, {}, REFS, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(b, a);
  for (const f of [a, b]) f.c.sendEvent('JournalEntry', { questId: 'mv_slavemule', index: 20 });
  await settle(300);
  await ask(a, 50); await ask(b, 50);
  claim(a, 60);
  await until(() => live(w, 60)[0]?.follow === a.id, 'she follows Avis');
  claim(b, 60);
  await settle(500);
  assert.equal(live(w, 60).length, 1, 'one Rabinna between them');
  assert.equal(live(w, 60)[0]!.follow, a.id);
  assert.equal(w.server.world.avatarPhaseKey(b.me, CELL), w.server.world.avatarPhaseKey(a.me, CELL), 'and both see her');
});

for (const how of ['walks back in', 'signs in']) {
  test(`finding 1431: a character whose report was refused or lost gets her when they come back (${how}), once`, async (t) => {
    quick(t);
    const w = await groupWorld(t, {}, REFS, TABLES);
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    for (const i of [10, 20, 30]) a.c.sendEvent('JournalEntry', { questId: 'MV_SlaveMule', index: i });
    for (const i of [10, 20]) b.c.sendEvent('JournalEntry', { questId: 'MV_SlaveMule', index: i });
    await until(() => Object.values(doc(w, a).journal ?? {}).includes(30), 'Avis said yes to Relam');
    if (how === 'signs in') a.c.sendEvent('JournalEntry', { questId: 'MV_SlaveMule', index: 100 }); // "a deal is a deal": still theirs to bring
    await settle(300);
    if (how === 'signs in') await back(t, w, a, CELL); else { await w.walk(a, FAR); await w.walk(a, CELL); }
    await w.walk(b, FAR); await w.walk(b, CELL);
    await until(() => live(w, 60)[0]?.follow === a.id, 'she comes with Avis', 6000);
    await settle(900);
    assert.deepEqual(live(w, 60).map((v) => v.follow), [a.id], 'and not with Brannoc, who has not agreed');
    assert.deepEqual(doc(w, a).given, ['rabinna']);
    // She goes home for them (say staff put her back): it was once.
    w.server.world.onEscortOrderEnd?.(a.me, RAB, true);
    w.server.playerStore.update(a.charId, (d) => { delete d.facts?.[CELL]?.[RAB]; delete d.escortWaits; });
    await until(() => live(w, 60).length === 0, 'she is home', 8000);
    await w.walk(a, FAR); await w.walk(a, CELL);
    await settle(1200);
    assert.equal(live(w, 60).length, 0);
  });
}

test('finding 1431: on their return nobody gets the dead, nor somebody of a stage past the hand-over', async (t) => {
  quick(t);
  const w = await groupWorld(t, {}, REFS, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  for (const f of [a, b]) for (const i of [20, 30]) f.c.sendEvent('JournalEntry', { questId: 'mv_slavemule', index: i });
  b.c.sendEvent('JournalEntry', { questId: 'mv_slavemule', index: 113 });
  await until(() => doc(w, b).journal?.['mv_slavemule'] === 113 && doc(w, a).journal?.['mv_slavemule'] === 30, 'the stages');
  w.server.playerStore.update(a.charId, (d) => { ((d.facts ??= {})[CELL] ??= {})[RAB] = { t: 'dead' }; });
  for (const f of [a, b]) { await w.walk(f, FAR); await w.walk(f, CELL); }
  await settle(1200);
  assert.equal(live(w, 60).length, 0);
});

test('finding 1431: Baladas\' centurion waits outside: where his script put him, not at home', async (t) => {
  quick(t);
  const w = await groupWorld(t, {}, REFS, TABLES);
  const a = await w.join('Avis');
  a.c.sendEvent('JournalEntry', { questId: 'ht_dahrkmezalf', index: 100 });
  await until(() => doc(w, a).journal?.['ht_dahrkmezalf'] === 100, 'the ring is his');
  w.server.playerStore.update(a.charId, (d) => { ((d.facts ??= {})[CELL] ??= {})['c:63:1'] = { t: 'moved', cell: NEXT, pos: [4096, 12000, 0], rot: [0, 0, 0] }; });
  await w.walk(a, FAR); await w.walk(a, NEXT);
  await until(() => live(w, 63, NEXT)[0]?.follow === a.id, 'he follows Avis from there', 6000);
});

test('finding 1431: the scanner finds the four in the retail data, and where the givers stand', { skip: MW === undefined && 'no retail data' }, async () => {
  const { load, followGifts } = await import('../tools/scan-quests.mjs' as string) as { load: (f: string[]) => { placed: unknown; dials: unknown; scripts: unknown }; followGifts: (...a: unknown[]) => { gives: typeof GIVES; speakers: Record<string, Record<string, string>> } };
  const db = load(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => `${MW}/${f}`));
  const g = followGifts(db.placed, db.dials, db.scripts);
  const by = (r: { actor: string }, s: { actor: string }) => r.actor.localeCompare(s.actor);
  assert.deepEqual(g.gives.map((x) => ({ ...x, ...(x.held ? { held: [...x.held].sort() } : {}) })).sort(by), GIVES.map((x) => ({ ...x, ...(x.held ? { held: [...x.held].sort() } : {}) })).sort(by));
  assert.deepEqual(Object.values(g.speakers).flatMap((r) => Object.values(r)).sort(), GIVES.map((x) => x.speaker).sort());
});

// Finding 709: who paid for a slave and never got them. 80: his; 81: a slave still for sale.
const SLAVES = { [CELL]: { 'c:80:0': { id: 'manilian scerius', ops: ['positioncell'] }, 'c:81:0': { id: 'davina', ops: ['positioncell'] } } };
test('finding 709: a slave who was paid for and stayed behind comes along at the buyer\'s next visit, once', async (t) => {
  quick(t);
  const w = await groupWorld(t, {}, SLAVES);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  const MAN = 'c:80:1', DAV = 'c:81:1', spot = { t: 'moved', cell: CELL, pos: [1030, -2660, 180], rot: [0, 0, 3.1] };
  const visit = async (): Promise<void> => { for (const f of [a, b]) { await w.walk(f, FAR); await w.walk(f, CELL); } await settle(1000); };
  const status = (f: Friend, ref: string, slaveStatus: number, doOnce: number) => w.server.playerStore.update(f.charId, (d) => {
    ((d.memberVars ??= {})[CELL] ??= {})[ref] = { slaveStatus, doOnce };
    ((d.facts ??= {})[CELL] ??= {})[ref] = { ...spot } as never;
  });
  status(a, MAN, 2, 0); // bought, and his script has not said it yet: it will, by itself
  status(b, MAN, 3, 1); // bought and set free
  status(a, DAV, 1, 0);
  await visit();
  assert.equal(live(w, 80).filter((v) => v.follow !== undefined).length, 0, 'nobody is given what is not owed');
  status(a, MAN, 2, 1);
  await visit();
  assert.deepEqual(live(w, 80).map((v) => v.follow).filter((x) => x !== undefined), [a.id], 'he walks with the one who paid');
  assert.equal(live(w, 81).filter((v) => v.follow !== undefined).length, 0);
  assert.deepEqual(doc(w, a).given, ['manilian scerius']);
  assert.equal(doc(w, b).given, undefined);
  w.server.world.onEscortOrderEnd?.(a.me, MAN, true);
  await visit();
  assert.equal(live(w, 80).filter((v) => v.follow !== undefined).length, 0, 'told to stay, he stays');
});

test('finding 709: wherever the bought slave stands with nobody to walk with, he comes along: nothing in the game tells him to wait', async (t) => {
  quick(t);
  for (const [where, fact] of [
    ['his place was never recorded', undefined],
    ['in the pit, further on', { t: 'moved', cell: CELL, pos: [1400, -2300, 180], rot: [0, 0, 1], here: true }],
    ['where the sale set him down', { t: 'moved', cell: CELL, pos: [1030, -2660, 180], rot: [0, 0, 3.1] }],
  ] as const) {
    const w = await groupWorld(t, {}, SLAVES), a = await w.join('Avis'), MAN = 'c:80:1';
    w.server.playerStore.update(a.charId, (d) => {
      ((d.memberVars ??= {})[CELL] ??= {})[MAN] = { slaveStatus: 2, doOnce: 1 };
      if (fact) ((d.facts ??= {})[CELL] ??= {})[MAN] = fact as never;
    });
    await w.walk(a, FAR); await w.walk(a, CELL);
    await settle(1000);
    assert.deepEqual(live(w, 80).map((v) => v.follow).filter((x) => x !== undefined), [a.id], where);
    assert.deepEqual(doc(w, a).given, ['manilian scerius'], where);
  }
});

test('finding 709: in the retail files no line can tell a bought slave to wait', { skip: MW === undefined && 'no retail data' }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (f: string[]) => { dials: Map<string, { infos: Map<string, { actor?: string; result?: string }> }> } };
  const db = load(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => `${MW}/${f}`));
  const walks = [...db.dials.entries()].flatMap(([topic, d]) => [...d.infos.values()].filter((i) => /\bai(?:wander|follow|escort)/i.test(i.result ?? '')).map((i) => ({ topic, actor: (i.actor ?? '').toLowerCase() })));
  assert.ok(walks.length > 50, String(walks.length));
  assert.deepEqual(walks.filter((l) => l.actor === '' || l.actor in SLAVE_SALES).slice(0, 5), []);
});
