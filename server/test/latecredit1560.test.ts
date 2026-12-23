// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1560: a friend whose page reloads is handed the steps they missed when they are back. What they get has to be what they would
// have got beside the leader: for every stage of every quest, and the one after it, the record and every message to the page
// are the same both ways. A credit that reads something of the moment (who is talking, a menu, a local) shows here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Quests } from '../src/core/quests';
import { buildEffectTables } from '../src/phase/effectcheck';
import { inWorldOrder, tableCtx } from './creditserver';
import { retail } from './sideplan';
import { storySkip } from './storyreplay';

type P = { id: number; name: string; accountKey: string; charId: string; inWorld: boolean; cellKey: string; lastInputAt: number };
const FACTIONS = ['fighters guild', 'mages guild', 'thieves guild', 'temple', 'imperial legion', 'imperial cult', 'morag tong', 'telvanni', 'redoran', 'hlaalu', 'east empire company', 'skaal'];

test('a friend who was reloading gets of every step what one who was there gets', { skip: storySkip() }, async (t) => {
  const { files } = await retail();
  const { scan } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[]) => { refEffects: never; quests: never } };
  const s = scan(files), tables = inWorldOrder(buildEffectTables(s.refEffects, s.quests));
  let now = 1_800_000_000_000; t.mock.method(Date, 'now', () => now);
  const calls: string[] = [], docs = new Map<string, Record<string, unknown>>();
  const plain = (x: unknown): string => JSON.stringify(x, (k, v: unknown) => (k === 'at' || k === 'k' ? undefined : v instanceof Map ? [...v] : v)); // times and random keys differ
  const list: P[] = ['a', 'b'].map((n, i) => ({ id: i + 1, name: n, accountKey: n, charId: n, rank: 0, inWorld: true, cellKey: '0,0', lastInputAt: 0,
    peer: { sendEvent: (e: string, b: unknown) => { if (n === 'b') calls.push(`${e} ${plain(b)}`); } } }));
  const [a, b] = list as [P, P];
  const note = (f: string) => (...args: unknown[]): void => { calls.push(`${f} ${plain(args.map((x) => (x as P | undefined)?.charId ?? x))}`); };
  const play = (q: string, have: number, seq: number[], late: boolean): { stage: number; doc: string; calls: string } => {
    now += 3_600_000; calls.length = 0;
    for (const p of list) {
      p.inWorld = true; p.lastInputAt = now;
      docs.set(p.charId, { journal: { [q]: have }, factions: Object.fromEntries(FACTIONS.map((f) => [f, { rank: 2, reputation: 5 }])), globals: {}, topics: [] });
    }
    const quests = new Quests({ ...tableCtx(tables), regressAllowed: () => false, partyMembers: () => ['a', 'b'], partyCreditRule: () => 'adjacent',
      roster: { inWorld: () => list.filter((p) => p.inWorld), activeForAccount: (k: string) => list.find((p) => p.inWorld && p.accountKey === k) },
      cells: { worldM7: () => ({ time: { day: 1, month: 1, year: 427, hour: 9 } }) },
      players: { getCached: (id: string) => docs.get(id), update: (id: string, fn: (d: unknown) => void) => fn(docs.get(id)) },
      helperReward: note('helper'), creditItem: note('item'), creditSpells: note('spells'), creditSky: note('sky'), stageReached: note('reached'), stepsCaughtUp: () => undefined,
    } as unknown as ConstructorParameters<typeof Quests>[0]);
    if (late) { b.inWorld = false; quests.onCharacterLeft(b as never); }
    for (const idx of seq) {
      now += 5_000; for (const p of list) if (p.inWorld) p.lastInputAt = now;
      for (const l of tables.stageLocals?.get(`${q}:${idx}`) ?? []) {
        const [local, ref] = l.split('@'), [, index, contentFile] = (ref?.startsWith('c:') ? ref : 'c:4242:1').split(':').map(Number); // the tables are in the world's order already
        quests.handleEvent(a as never, 'MemberVarUpdate', new Map<string, unknown>([['ref', { __refnum: { index, contentFile } }], ['cellKey', '0,0'], ['name', local], ['value', idx]]) as never);
      }
      quests.handleEvent(a as never, 'JournalEntry', new Map<string, unknown>([['questId', q], ['index', idx], ['actor', 'giver']]) as never);
    }
    now += 60_000;
    if (late) { b.inWorld = true; quests.onCharacterBack(b as never); quests.creditMissed(b as never); }
    const doc = docs.get('b')!; delete doc['lastActivityAt'];
    return { stage: (doc['journal'] as Record<string, number>)[q]!, doc: plain(doc), calls: [...calls].sort().join('\n') };
  };
  let credited = 0, refused = 0, own = 0; const bad: string[] = [];
  for (const [q, stages] of tables.questStages) for (const i of stages.keys()) {
    const seq = stages.slice(i, i + 2), have = stages[i - 1] ?? 0, there = play(q, have, seq, false), late = play(q, have, seq, true);
    if (there.stage === have) refused++; else credited++;
    // Finding 2200: who missed her scene at 70 and her death at 100 stays before both, and has the fight and the Mazed Band themselves (almalexia2200.test.ts).
    if (q === 'tr_sothasil' && have < 70 && seq.join() === '70,100') { assert.equal(late.stage, have, 'Almalexia still comes for them'); own++; continue; }
    if (there.doc !== late.doc || there.calls !== late.calls) bad.push(`${q} ${have} -> ${seq.join(', ')}: ${there.stage} there, ${late.stage} late`);
  }
  assert.equal(bad.length, 0, `${bad.length} differ:\n${bad.slice(0, 10).join('\n')}`);
  assert.equal(own, 1, 'the end of Sotha Sil is in the tables');
  assert.ok(credited > 2000 && refused > 100, `${credited} credited, ${refused} refused`);
});
