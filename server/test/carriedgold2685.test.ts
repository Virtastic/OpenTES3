// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2685: MONEY THAT IS ONLY CARRIED. A friend credited with fetching Manwe's guild dues (MG_PayDues 50) had no dues to hand in,
// and one credited with the hand-in beside the leader paid nothing. Now the credit brings what the hand-in takes, and takes it again.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { creditServer } from './creditserver';
import { GOLD, Mover, play, start, tables as wired } from './everyplace';
import { contentRef, settle, until, GROUP_CELL } from './partygroup';
import { LINE_HOLD_MS } from '../src/core/owedgives';
import { Quests } from '../src/core/quests';
import { HelperRewards } from '../src/core/helperrewards';
import { buildEffectTables, type EffectTables } from '../src/phase/effectcheck';
// @ts-ignore -- a plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';

const cond = (type: string, cmp: string, name: string, value: number) => ({ type, fn: 'JX', cmp, name, value }); // cmp: 0 =, 2 >, 3 >=

test('2685: which gold is only carried', () => {
  type L = [actor: string | undefined, result: string, conds?: unknown[]];
  const rows = (...ls: L[]): unknown => (sq.carriedGold as (...a: unknown[]) => unknown)(
    ls.map(([actor, result, conds], i) => ({ from: `info:topic:${i}`, parsed: sq.parseScript(result), actor, result, conds: conds ?? [] })), { q: {} });
  const sends: L = ['Ranis', 'Journal Q 10'], gives: L = ['Manwe', 'Journal Q 50\r\nPlayer->AddItem Gold_001 2000\r\nRemoveItem Gold_001 2000'];
  const takes: L = ['Ranis', 'Journal Q 100\r\nPlayer->RemoveItem "gold_001" 1000'];
  assert.deepEqual(rows(sends, gives, takes), { q: { give: { 50: 1000 }, back: { 100: [] } } }, 'what the hand-in takes, not what was given');
  assert.deepEqual(rows(sends, gives, takes, ['Ranis', 'Journal Q 100', [cond('6', '2', 'Manwe', 0)]]), { q: { give: { 50: 1000 }, back: { 100: ['manwe'] } } }, 'nothing is taken for the dead');
  assert.deepEqual(rows(sends, gives, takes, ['Ranis', 'Journal Q 100', [cond('6', '0', 'Manwe', 0)]]), { q: { give: { 50: 1000 }, back: { 100: [] } } }, 'alive is not dead');
  assert.deepEqual(rows(sends, ['Manwe', 'Journal Q 50\r\nPlayer->AddItem Gold_001 100'], takes), { q: { give: { 50: 100 }, back: { 100: [] } } }, 'never more than was given');
  const other: L = ['Fevyn', 'Journal Q 10'];
  assert.deepEqual(rows(other, gives, ['Olcinius', 'Journal Q 100\r\nPlayer->RemoveItem Gold_001 2000']), { q: { give: { 50: 2000 }, back: { 100: [] } } }, 'to somebody who sent nobody, but it is the very sum');
  assert.deepEqual(rows(gives, ['Zabamund', 'Journal Q 100\r\nPlayer->RemoveItem Gold_001 2000'], ['Zabamund', 'Journal Q 100']), {}, 'given along with the order: for the way');
  assert.deepEqual(rows(other, gives, ['Olcinius', 'Journal Q 100\r\nPlayer->RemoveItem Gold_001 150']), {}, 'another sum for another thing');
  assert.deepEqual(rows(sends, gives), {}, 'a reward');
  assert.deepEqual(rows(sends, gives, ['Manwe', 'Journal Q 100\r\nPlayer->RemoveItem Gold_001 1000']), {}, 'back to whoever gave it');
  assert.deepEqual(rows(sends, ['Ranis', 'Journal Q 40\r\nPlayer->RemoveItem Gold_001 1000'], gives), {}, 'paid before it was given');
  assert.deepEqual(rows(sends, gives, ['Manwe', 'Journal Q 50'], takes), {}, 'another line reaches the stage and gives nothing');
  assert.deepEqual(rows(sends, gives, [undefined, 'Journal Q 50'], takes), {}, 'so does a script');
});
test('2685: a table that is not one is not read', () => {
  const read = (carried: unknown): unknown => buildEffectTables({ stages: {} }, { Q: { stages: [10, 50], carried } }).carriedGold!.get('q');
  assert.deepEqual(read({ give: { 50: 1000, x: 5, 60: -3, 70: 1.5, 80: 1e9 }, back: { 100: ['Manwe', 7], y: [] } }), { give: { 50: 1000 }, back: { 100: ['manwe'] } });
  for (const bad of [undefined, null, [], 'x', { give: { 50: 1000 } }, { give: {}, back: { 100: [] } }, { give: { 50: '1000' }, back: { 100: [] } }]) assert.equal(read(bad), undefined, JSON.stringify(bad));
});

const skip = MW === undefined || !existsSync(join(MW, 'Bloodmoon.esm')) ? 'no retail Data Files' : false;
let read: Promise<{ quests: Record<string, { carried?: unknown }>; tables: EffectTables }> | undefined;
const retail = () => (read ??= (async () => {
  // @ts-ignore -- a plain .mjs tool, no types
  const { defaultContentList } = await import('../tools/content-args.mjs') as { defaultContentList(d: string): string[] };
  const scanned = sq.scan(defaultContentList(MW!)) as { quests: Record<string, { carried?: unknown }> };
  return { quests: scanned.quests, tables: buildEffectTables(scanned as never, scanned.quests as never) };
})());
/** From -> the fetching -> the hand-in, and what is carried. */
const ERRANDS: [quest: string, from: number, fetch: number, handIn: number, n: number][] = [
  ['mg_paydues', 10, 50, 100, 1000], ['ic14_ponius', 30, 45, 50, 1000], ['eb_invisible', 50, 90, 100, 400], ['fg_deseledebt', 10, 70, 100, 200],
  ['ic9_argonian_alms', 1, 10, 50, 100], ['ic9_argonian_alms', 1, 20, 60, 200], ['hh_rentcollector', 10, 65, 100, 100], ['hh_rentcollector', 10, 70, 100, 100],
  ['hr_taxcollector', 10, 50, 100, 60],
];
test('2685: in the three games these are the seven errands', { skip }, async () => {
  const { quests } = await retail();
  assert.deepEqual(Object.fromEntries(Object.entries(quests).filter(([, q]) => q.carried).map(([id, q]) => [id, q.carried])), {
    mg_paydues: { give: { 50: 1000 }, back: { 100: ['manwe'] } },
    ic14_ponius: { give: { 45: 1000 }, back: { 50: [] } },
    eb_invisible: { give: { 90: 400 }, back: { 100: [] } },
    fg_deseledebt: { give: { 70: 200 }, back: { 100: ['helviane desele'] } },
    ic9_argonian_alms: { give: { 10: 100, 20: 200 }, back: { 50: [], 60: [] } },
    hh_rentcollector: { give: { 65: 100, 70: 100 }, back: { 100: [], 110: [] } },
    hr_taxcollector: { give: { 50: 60 }, back: { 70: [], 100: [] } },
  });
});

type S = ReturnType<typeof creditServer>;
const gold = (seen: Record<string, { items: Record<string, number> }>, who: string): number => seen[who]!.items[GOLD] ?? 0;
const purse = (s: S, who: string, n: number): void => { s.docOf(who).inventory = [{ id: GOLD, n }]; };
const note = (s: S, who: string): unknown => s.docOf(who).carried;
const party = (tables: EffectTables, q: string, from: number, names = ['leads', 'beside', 'third']): S => {
  const s = creditServer(names, tables);
  for (const who of names) s.setJournal(who, q, from);
  return s;
};
for (const [q, from, fetch, handIn, n] of ERRANDS) test(`2685: ${q} ${fetch}, ${handIn}: two friends beside the leader carry ${n} each, and have nothing of it left`, { skip }, async (t) => {
  const { tables } = await retail();
  const s = party(tables, q, from);
  const fetched = s.write('leads', q, fetch);
  assert.deepEqual([s.stageOf('beside', q), s.stageOf('third', q)], [fetch, fetch], 'both are credited with the fetching');
  assert.deepEqual(['leads', 'beside', 'third'].map((w) => gold(fetched, w)), [0, n, n], 'the leader has it from the line');
  for (const who of ['beside', 'third']) purse(s, who, n + 7);
  const done = s.write('leads', q, handIn);
  if (s.stageOf('beside', q) !== handIn) { // an answer of one's own (sixty drakes or fifty): theirs to give, with their money
    t.diagnostic(`${q} ${handIn} is each one's own answer`);
    assert.deepEqual(['beside', 'third'].map((w) => gold(done, w)), [0, 0]);
    const own = s.write('beside', q, handIn);
    assert.equal(gold(own, 'beside'), 0, 'their own line takes it, not the server');
    assert.equal(note(s, 'beside'), undefined);
    return;
  }
  assert.deepEqual(['leads', 'beside', 'third'].map((w) => gold(done, w)), [0, -n, -n], 'and it is handed in for them');
  assert.deepEqual(['leads', 'beside', 'third'].map((w) => note(s, w)), [undefined, undefined, undefined]);
});

// The rest by one errand, on tables written here.
const DUES = buildEffectTables({ stages: {} }, { dues: { stages: [10, 40, 50, 65, 100], carried: { give: { 50: 1000, 65: 1000 }, back: { 100: ['manwe'] } } } } as never);
test('2685: a friend who comes to the hand-in alone has the money for it, and the leader who stayed away hands in theirs', () => {
  const s = party(DUES, 'dues', 10);
  assert.equal(gold(s.write('leads', 'dues', 50), 'beside'), 1000);
  s.by('beside').cellKey = 'balmora, guild of mages'; // she goes on by herself
  const seen = s.write('beside', 'dues', 100);
  assert.deepEqual([gold(seen, 'leads'), gold(seen, 'beside'), gold(seen, 'third')], [0, 0, 0], 'her own line took hers; the others are not there');
  assert.deepEqual([note(s, 'beside'), note(s, 'leads'), note(s, 'third')], [undefined, { dues: { n: 1000 } }, { dues: { n: 1000 } }]);
  purse(s, 'leads', 2000); purse(s, 'third', 1000);
  const last = s.write('third', 'dues', 100);
  assert.deepEqual([gold(last, 'leads'), gold(last, 'third')], [-1000, 0], 'the one who fetched it pays what was carried when a friend hands it in, as at the desk');
});
test('2685: not to somebody who fetched it themselves, and never twice', () => {
  const s = party(DUES, 'dues', 10);
  s.write('beside', 'dues', 50); // beside fetches: the leader and the third are credited
  assert.deepEqual([note(s, 'leads'), note(s, 'beside'), note(s, 'third')], Array(3).fill({ dues: { n: 1000 } }));
  const again = s.write('leads', 'dues', 65); // another giver of the same errand
  assert.equal(s.stageOf('beside', 'dues'), 65);
  assert.deepEqual(['leads', 'beside', 'third'].map((w) => gold(again, w)), [0, 0, 0], 'one sum for one errand');
  const old = party(DUES, 'dues', 10, ['leads', 'beside']);
  old.setJournal('beside', 'dues', 50);
  old.docOf('beside').journalLog = [{ q: 'Dues', i: 50, d: 1, m: 1, dm: 1 }]; // fetched before this build: no note
  assert.equal(gold(old.write('leads', 'dues', 65), 'beside'), 0);
  purse(old, 'beside', 500);
  assert.equal(gold(old.write('leads', 'dues', 100), 'beside'), 0, 'and nothing is asked of them');
});
test('2685: spent, or half spent: what is left is taken, nobody goes below zero and the errand is over', () => {
  for (const left of [0, 1, 999]) {
    const s = party(DUES, 'dues', 10, ['leads', 'beside']);
    s.write('leads', 'dues', 50);
    purse(s, 'beside', left);
    assert.equal(gold(s.write('leads', 'dues', 100), 'beside') + left, 0);
    assert.deepEqual([s.stageOf('beside', 'dues'), note(s, 'beside')], [100, undefined], `${left} left`);
  }
});
test('2685: Manwe is dead: the leader\'s line takes nothing, and nothing is taken from the friend', () => {
  const s = party(DUES, 'dues', 10, ['leads', 'beside']);
  s.write('leads', 'dues', 50);
  purse(s, 'beside', 1000);
  s.docOf('leads').kills = { Manwe: 1 };
  assert.equal(gold(s.write('leads', 'dues', 100), 'beside'), 0);
  assert.equal(note(s, 'beside'), undefined);
  const never = party(DUES, 'dues', 10, ['leads', 'beside']); // killed before she paid: no money was ever carried
  purse(never, 'beside', 1000);
  never.docOf('leads').kills = { manwe: 1 };
  assert.deepEqual(gold(never.write('leads', 'dues', 100), 'beside'), 0);
  const refused = party(DUES, 'dues', 10, ['leads', 'beside']); // or she was never asked, and the leader paid out of his own purse
  purse(refused, 'beside', 1000);
  assert.equal(gold(refused.write('leads', 'dues', 100), 'beside'), 0, 'who carried nothing pays nothing');
});

// ON THE SERVER, with pages that hold a pack: the gold is there once, in the record and on the page, whatever happens in between.
Quests.MISSED_AFTER_MS = 50;
HelperRewards.prototype.reward = () => 0; // the 40 for a friend's help are another matter
const TOLD = LINE_HOLD_MS + 300;
const over = (m: Mover): Promise<void> => until(() => m.rec()?.carried === undefined, `${m.name} has nothing left to hand in`);
/** The page does what it is told to take (global.lua MP_TradeApply). */
class Purse extends Mover {
  override hear(): void {
    const due = this.c.inbox.events.slice(this.read).filter((e) => e.name === 'TradeApply').map((e) => e.value as { id: number; remove: { id: string; n: number }[] });
    super.hear();
    for (const d of due) {
      for (const r of d.remove) { const n = Math.min(r.n, this.have(r.id)); if (n < r.n) this.log.push(`short of ${r.id}: ${r.n - n}`); this.add(r.id, -n); }
      this.c.sendEvent('TradeApplied', { id: d.id, short: {} });
    }
    if (due.length > 0) this.declare();
  }
  /** Their own line of the errand. */
  async says(index: number, change: number): Promise<void> {
    this.add(GOLD, change);
    this.one('JournalEntry', { questId: 'dues', index });
    if (change > 0) this.one('PlayerItemAcquired', { id: GOLD, n: change, script: true });
    this.declare();
    await this.answers();
  }
}
async function errand(t: TestContext, names: string[]): Promise<Purse[]> {
  const q = wired['phase-quests.json'] as Record<string, unknown>;
  q['dues'] = { name: 'D', stages: [10, 50, 100], carried: { give: { 50: 1000 }, back: { 100: ['manwe'] } } };
  t.after(() => { delete q['dues']; });
  const rules = { warmMoves: true, opFirst: true }, pack = [{ id: GOLD, n: 100 }];
  const { w, c } = await start(t, 'Host', rules, { pack, chest: [] });
  c.close();
  const all: Purse[] = [];
  for (const name of names) { const m = new Purse(w, name, rules); await m.first(pack); all.push(m); }
  const P = (x: Mover) => w.server.roster.inWorld().find((p) => p.name === x.name)!;
  for (const m of all.slice(1)) w.party({ me: P(all[0]!) } as never, { me: P(m) } as never);
  for (const m of all) m.one('JournalEntry', { questId: 'dues', index: 10 });
  await until(() => all.every((m) => m.rec()?.journal?.['dues'] === 10), 'all have the errand');
  await settle(300);
  return all;
}
const at = async (index: number, ...ms: Mover[]): Promise<void> => until(() => ms.every((m) => m.rec()?.journal?.['dues'] === index), `all at ${index}`);
const golds = (m: Mover): number[] => [(m.rec()?.inventory ?? []).reduce((n, i) => n + (i.id.toLowerCase() === GOLD ? i.n : 0), 0), m.have(GOLD)];
/** The page hears, declares, and hears again, until nothing is on its way. */
const rest = async (t: TestContext, ...ms: Mover[]): Promise<void> => { for (let i = 0; i < 3; i++) for (const m of ms) { m.hear(); await play(t, m, 'declare; settle; declare'); } };
const talks = async (m: Mover, want = true): Promise<void> => {
  m.c.sendEvent('DialogueLock', { ref: contentRef(777), cellKey: GROUP_CELL, want } as never);
  await m.answers();
};

for (const names of [['Leads', 'Beside'], ['Leads', 'Beside', 'Third']]) test(`2685 on the server: ${names.length} friends go together, fetch it and hand it in: nobody is a coin richer or poorer`, async (t) => {
  const all = await errand(t, names), [leads, ...others] = all as [Purse, ...Purse[]];
  await leads.says(50, 1000); await at(50, ...all); await rest(t, ...all);
  for (const m of all) assert.deepEqual(golds(m), [1100, 1100], `${m.name} carries it`);
  await leads.says(100, -1000); await at(100, ...all); await rest(t, ...all);
  for (const m of all) { assert.deepEqual(golds(m), [100, 100], `${m.name} has handed it in`); assert.equal(m.rec()?.carried, undefined); assert.deepEqual(m.log, []); }
  await rest(t, ...others);
  for (const m of others) assert.deepEqual(golds(m), [100, 100], 'once');
  for (const m of all) m.c.close();
});
test('2685 on the server: the friend logs in again between the two, and is handed in for all the same', async (t) => {
  const [leads, beside] = await errand(t, ['Leads', 'Beside']) as [Purse, Purse];
  await leads.says(50, 1000); await at(50, leads, beside); await rest(t, leads, beside);
  await play(t, beside, 'lose; back new'); await rest(t, beside);
  assert.deepEqual([golds(beside), beside.rec()?.carried], [[1100, 1100], { dues: { n: 1000 } }]);
  const P = beside.w.server.roster.inWorld().find((p) => p.name === 'Beside')!;
  P.lastInputAt = P.lastActivityAt = Date.now();
  await settle(300);
  await leads.says(100, -1000); await at(100, leads, beside); await rest(t, leads, beside);
  assert.deepEqual(golds(beside), [100, 100]);
  leads.c.close(); beside.c.close();
});
test('2685 on the server: gone before the gold came, or before it was taken: the next page has it right', async (t) => {
  const [leads, beside] = await errand(t, ['Leads', 'Beside']) as [Purse, Purse];
  beside.line = 'deaf';
  await leads.says(50, 1000); await at(50, leads, beside);
  await play(t, beside, 'lose; back new'); await rest(t, leads, beside);
  assert.deepEqual(golds(beside), [1100, 1100], 'given, once');
  const P = beside.w.server.roster.inWorld().find((p) => p.name === 'Beside')!;
  P.lastInputAt = P.lastActivityAt = Date.now();
  await settle(300);
  await talks(beside); // talking: the server waits before it takes
  await leads.says(100, -1000); await at(100, leads, beside);
  assert.deepEqual(beside.rec()?.carried, { dues: { n: 1000, back: true } }, 'still to be taken');
  await play(t, beside, 'lose; back new; declare'); // with the first pack this page declares
  await over(beside); await rest(t, beside);
  assert.deepEqual(golds(beside), [100, 100], 'taken, once');
  leads.c.close(); beside.c.close();
});
test('2685 on the server: their own line paid and the connection dropped before the server heard of it: not a second time with the first pack of the next', async (t) => {
  const [leads, beside] = await errand(t, ['Leads', 'Beside']) as [Purse, Purse];
  await leads.says(50, 1000); await at(50, leads, beside); await rest(t, leads, beside);
  await talks(beside);
  await leads.says(100, -1000); await at(100, leads, beside);
  await play(t, beside, 'lose; back new');
  beside.add(GOLD, -1000); beside.declare(); await beside.answers(); // the pack first
  await beside.says(100, 0); // the repeated stage after
  await settle(TOLD); await rest(t, beside);
  assert.deepEqual([golds(beside), beside.rec()?.carried, beside.log], [[100, 100], undefined, []]);
  leads.c.close(); beside.c.close();
});
test('2685 on the server: both say the fetching line in the same moment: each has the money of their own line, and no more', async (t) => {
  const [leads, beside] = await errand(t, ['Leads', 'Beside']) as [Purse, Purse];
  await talks(beside);
  beside.line = 'deaf';
  await leads.says(50, 1000); await at(50, leads, beside);
  await beside.says(50, 1000);
  beside.line = 'live'; beside.hear(); await settle(TOLD); await rest(t, beside);
  assert.deepEqual([golds(beside), beside.rec()?.carried], [[1100, 1100], { dues: { n: 1000 } }]);
  leads.c.close(); beside.c.close();
});
// Paid by their own line at the same desk: their page says the stage, or had the credit already and says nothing but the pack. The question stays open on
// their page after the credit: whoever needs three seconds to answer it pays by the answer, and not to the server before.
for (const how of ['says the stage', 'only pays', 'only pays, three seconds later', 'does nothing'] as const) test(`2685 on the server: at the desk in the same moment, the friend's own page ${how}: paid once`, async (t) => {
  const [leads, beside] = await errand(t, ['Leads', 'Beside']) as [Purse, Purse];
  await leads.says(50, 1000); await at(50, leads, beside); await rest(t, leads, beside);
  await talks(beside);
  beside.line = 'deaf';
  await leads.says(100, -1000); await at(100, leads, beside);
  if (how === 'says the stage') await beside.says(100, -1000);
  const pays = async (): Promise<void> => { beside.add(GOLD, -1000); beside.declare(); await beside.answers(); };
  if (how === 'only pays') await pays();
  beside.line = 'live'; beside.hear(); await settle(TOLD); await rest(t, beside);
  if (how === 'only pays, three seconds later') {
    await settle(3_000 - TOLD); await rest(t, beside);
    assert.deepEqual(golds(beside), [1100, 1100], 'nothing is taken while the question is open');
    await pays();
  }
  if (how === 'does nothing') assert.deepEqual(golds(beside), [1100, 1100], 'they may still answer');
  await talks(beside, false);
  await over(beside); await rest(t, beside);
  assert.deepEqual(golds(beside), [100, 100]);
  assert.deepEqual(beside.log, [], 'the page was never asked for what it had not');
  leads.c.close(); beside.c.close();
});
test('2685 on the server: the money is spent before the hand-in: zero, not less, and the errand is over', async (t) => {
  const [leads, beside] = await errand(t, ['Leads', 'Beside']) as [Purse, Purse];
  await leads.says(50, 1000); await at(50, leads, beside); await rest(t, leads, beside);
  beside.add(GOLD, -800); beside.declare(); await beside.answers(); await rest(t, beside); // a trainer
  assert.deepEqual(golds(beside), [300, 300]);
  await leads.says(100, -1000); await at(100, leads, beside); await rest(t, beside);
  assert.deepEqual([golds(beside), beside.rec()?.carried], [[0, 0], undefined]);
  leads.c.close(); beside.c.close();
});
