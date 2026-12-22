// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 pass 204: THE FIRST HOURS OF A NEW PLAYER WITH A FRIEND ONE STEP BEHIND, A RELOAD AT EVERY STEP. Seyda Neen, Balmora, the
// first orders of three guilds and the first two for Caius (Arkngthand, the Andrano tomb), on the tables of the retail files. The
// one ahead does each step; the friend beside them is credited, or does it themselves where credit is not given. Both pages
// go in turn, the friend's sometimes the moment a gift was sent. After every step both have the stage, its topics and
// every thing the stage hands over exactly once, and each page is told all of it when it comes back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { TestClient, tmpDataDir } from './helpers';
import { groupWorld, until, eventsOf, GROUP_CELL, type Friend } from './partygroup';

const EVENING: [string, number[]][] = [
  ['ms_fargothring', [10, 100]], ['ms_lookout', [10, 20, 40, 100]], ['a1_1_findspymaster', [1, 2, 10, 14]],
  ['fg_rathunt', [10, 50, 100]], ['fg_egg_poachers', [1, 10, 100]], ['mg_bcshrooms', [10, 100]], ['mg_sabotage', [10, 100]],
  ['mg_flowers', [10, 100]], ['mg_stolenreport', [10, 100]], ['tg_diamonds', [10, 100]], ['tg_manorkey', [10, 30, 50, 100]],
  ['mv_banditvictim', [10, 20, 50, 100]], ['a1_1_findspymaster', [18]], ['a1_2_antabolisinformant', [1, 5, 7, 10, 15, 20]],
  ['a1_4_muzgobinformant', [1, 10, 12, 15, 20, 25]],
];
type Pack = Record<string, number>;
interface Quest { stages: number[]; items?: Record<string, Pack>; topics?: Record<string, string[]> }

test('the first hours, a friend one step behind, a reload at every step', { skip: MW === undefined }, async (t) => {
  const dir = tmpDataDir();
  execFileSync(process.execPath, [join(import.meta.dirname, '..', 'tools', 'scan-quests.mjs'), '--out-dir', dir, join(MW!, 'Morrowind.esm')], { stdio: 'ignore' });
  const tables = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => [f, JSON.parse(readFileSync(join(dir, f), 'utf8'))]));
  const table = tables['phase-quests.json'] as Record<string, Quest>;
  const w = await groupWorld(t, {}, undefined, tables);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  const doc = (f: Friend) => w.server.playerStore.getCached(f.charId)!;
  const packOf = (f: Friend): Pack => {
    const out: Pack = {};
    for (const i of doc(f).inventory ?? []) if (i.n > 0) out[i.id.toLowerCase()] = (out[i.id.toLowerCase()] ?? 0) + i.n;
    return out;
  };
  const engine = new Map<Friend, Pack>([[a, {}], [b, {}]]); // what each page's pack holds
  const want = { journal: {} as Record<string, number>, items: {} as Pack, topics: new Set<string>() };
  const add = (p: Pack, more: Pack) => { for (const [id, n] of Object.entries(more)) p[id.toLowerCase()] = (p[id.toLowerCase()] ?? 0) + n; };
  const questItems = (p: Pack): Pack => Object.fromEntries(Object.entries(p).filter(([id]) => id !== 'gold_001').sort());
  const declare = (f: Friend) => f.c.sendEvent('PlayerInventory', { items: Object.entries(engine.get(f)!).map(([id, n]) => ({ id, n })) });
  const reload = async (f: Friend): Promise<void> => {
    f.c.close();
    await until(() => !w.server.roster.inWorld().some((p) => p.name === f.name), `${f.name} is gone`);
    f.c = await TestClient.connect(w.server.port);
    t.after(() => f.c.close());
    await f.c.joinExisting(f.name);
    f.c.sendCellChange(GROUP_CELL, 4096, 4096, 0);
    await until(() => w.server.roster.inWorld().some((p) => p.name === f.name && p.cellKey === GROUP_CELL), `${f.name} is back`);
    f.me = w.server.roster.inWorld().find((p) => p.name === f.name)!;
    f.id = f.me.id;
    const sync = (await f.c.waitEvent('JournalSync')).value as { quests: Record<string, number>; topics: string[] };
    for (const [q, i] of Object.entries(want.journal)) assert.equal(sync.quests[q], i, `${f.name} is told ${q} ${i} at the join`);
    for (const topic of doc(f).topics ?? []) assert.ok(sync.topics.includes(topic), `${f.name} is told the topic ${topic}`);
    engine.set(f, packOf(f)); // the page builds the pack of the record
    declare(f);
  };
  let step = 0, own = 0;
  for (const [quest, route] of EVENING) for (const stage of route) {
    const what = `${quest} ${stage}`, row = table[quest]!;
    assert.ok(row.stages.includes(stage), `${what} is a stage of the game`);
    const gives = row.items?.[String(stage)] ?? {};
    w.awake(a); w.awake(b);
    add(engine.get(a)!, gives); // the line's own result, on the page that talks
    a.c.sendEvent('JournalEntry', { questId: quest, index: stage });
    declare(a);
    want.journal[quest] = stage;
    add(want.items, gives);
    await until(() => doc(a).journal?.[quest] === stage, `${what}: Avis`);
    if (doc(b).journal?.[quest] !== stage) { // not given with the friend's step: it is there to be done
      own++;
      add(engine.get(b)!, gives);
      b.c.sendEvent('JournalEntry', { questId: quest, index: stage });
      declare(b);
      await until(() => doc(b).journal?.[quest] === stage, `${what}: Brannoc, by themselves`);
    } else {
      await until(() => eventsOf(b.c, 'JournalEntry').some((e) => e['questId'] === quest && e['index'] === stage), `${what}: Brannoc is told`);
      if (step % 2 === 1) { // the gift lands and is declared; else the page goes with it still on its way
        for (const [id, n] of Object.entries(gives)) await until(() => eventsOf(b.c, 'AdminGive').some((e) => e['recordId'] === id && e['count'] === n), `${what}: ${id}`);
        add(engine.get(b)!, gives);
        declare(b);
      }
    }
    if (Object.keys(gives).length > 0) await until(() => JSON.stringify(questItems(packOf(a))) === JSON.stringify(questItems(want.items)), `${what}: Avis's pack`).catch(() => assert.deepEqual(questItems(packOf(a)), questItems(want.items), `${what}: Avis's pack`));
    await reload(b);
    if (step % 3 === 0) await reload(a);
    for (const f of [a, b]) {
      assert.equal(doc(f).journal?.[quest], stage, `${what}: ${f.name}'s journal`);
      assert.deepEqual(questItems(packOf(f)), questItems(want.items), `${what}: ${f.name} has each thing once`);
    }
    step++;
  }
  assert.ok(own < step / 2, `${own} of ${step} steps had to be done by the friend as well`);
  t.diagnostic(`${step} steps, ${own} done by the friend themselves`);
});
