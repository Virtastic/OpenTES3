// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// A ROUTE OF QUEST STEPS PLAYED BY TWO FRIENDS, one of them a step behind, with a reload at every step, on the tables of the
// retail files (OT3-1063 passes 204 and 205; firsthours.test.ts, vivecerrands.test.ts). The one ahead does each step; the
// friend beside them is credited, or does it themselves where credit is not given. Both pages go in turn, the friend's
// sometimes the moment a gift was sent. After every step both have the stage, its topics, every thing it hands over and
// every point it raises exactly once, and each page is told all of it when it comes back.
import type test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { TestClient, tmpDataDir } from './helpers';
import { groupWorld, until, eventsOf, GROUP_CELL, type Friend } from './partygroup';

export type Route = [string, number[]][];
type Pack = Record<string, number>;
interface Quest { stages: number[]; items?: Record<string, Pack>; topics?: Record<string, string[]>; raises?: Record<string, Pack> }

export async function playRoute(t: test.TestContext, ROUTE: Route): Promise<{ step: number; own: number }> {
  const dir = tmpDataDir();
  execFileSync(process.execPath, [join(import.meta.dirname, '..', 'tools', 'scan-quests.mjs'), '--out-dir', dir, join(MW!, 'Morrowind.esm')], { stdio: 'ignore' });
  const tables = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => [f, JSON.parse(readFileSync(join(dir, f), 'utf8'))]));
  const table = tables['phase-quests.json'] as Record<string, Quest>;
  const w = await groupWorld(t, { limits: { harness: false, maxConnsPerIp: 32, loginPerMinPerIp: 1000 } }, undefined, tables) /* a reload a second */;
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  const doc = (f: Friend) => w.server.playerStore.getCached(f.charId)!;
  const packOf = (f: Friend): Pack => {
    const out: Pack = {};
    for (const i of doc(f).inventory ?? []) if (i.n > 0) out[i.id.toLowerCase()] = (out[i.id.toLowerCase()] ?? 0) + i.n;
    return out;
  };
  const engine = new Map<Friend, Pack>([[a, {}], [b, {}]]); // what each page's pack holds
  const nums = new Map<Friend, Pack>([[a, {}], [b, {}]]); // the reputation and the skills on each page
  const START: Pack = { reputation: 1, 'skills:mercantile': 30, 'skills:axe': 30, 'attributes:strength': 40 };
  const numsOf = (f: Friend): Pack => ({ reputation: doc(f).stats?.reputation ?? -1, 'skills:mercantile': doc(f).stats?.skills?.['mercantile'] ?? -1,
    'skills:axe': doc(f).stats?.skills?.['axe'] ?? -1, 'attributes:strength': doc(f).stats?.attributes?.['strength'] ?? -1 });
  const tell = (f: Friend) => {
    const n = nums.get(f)!;
    f.c.sendEvent('PlayerAttributes', { strength: n['attributes:strength']! });
    f.c.sendEvent('PlayerSkills', { mercantile: n['skills:mercantile']!, axe: n['skills:axe']! });
    f.c.sendEvent('PlayerLevel', { level: 1, reputation: n['reputation']! });
  };
  for (const f of [a, b]) { nums.set(f, { ...START }); tell(f); await until(() => JSON.stringify(numsOf(f)) === JSON.stringify(START), `${f.name}'s numbers`); }
  const wantNums: Pack = { ...START };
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
    nums.set(f, numsOf(f)); // and its numbers
    tell(f);
  };
  let step = 0, own = 0;
  for (const [quest, route] of ROUTE) for (const stage of route) {
    const what = `${quest} ${stage}`, row = table[quest]!;
    assert.ok(row.stages.includes(stage), `${what} is a stage of the game`);
    const gives = row.items?.[String(stage)] ?? {}, ups = row.raises?.[String(stage)] ?? {};
    add(wantNums, ups);
    w.awake(a); w.awake(b);
    add(engine.get(a)!, gives); add(nums.get(a)!, ups); // the line's own result, on the page that talks
    a.c.sendEvent('JournalEntry', { questId: quest, index: stage });
    declare(a); tell(a);
    want.journal[quest] = stage;
    add(want.items, gives);
    await until(() => doc(a).journal?.[quest] === stage, `${what}: Avis`);
    if (doc(b).journal?.[quest] !== stage) { // not given with the friend's step: it is there to be done
      own++;
      add(engine.get(b)!, gives); add(nums.get(b)!, ups);
      b.c.sendEvent('JournalEntry', { questId: quest, index: stage });
      declare(b); tell(b);
      await until(() => doc(b).journal?.[quest] === stage, `${what}: Brannoc, by themselves`);
    } else {
      await until(() => eventsOf(b.c, 'JournalEntry').some((e) => e['questId'] === quest && e['index'] === stage), `${what}: Brannoc is told`);
      if (step % 2 === 1) { // the gift lands and is declared; else the page goes with it still on its way
        for (const [id, n] of Object.entries(gives)) await until(() => eventsOf(b.c, 'AdminGive').some((e) => e['recordId'] === id && e['count'] === n), `${what}: ${id}`);
        add(engine.get(b)!, gives); add(nums.get(b)!, ups);
        declare(b); tell(b);
      }
    }
    if (Object.keys(gives).length > 0) await until(() => JSON.stringify(questItems(packOf(a))) === JSON.stringify(questItems(want.items)), `${what}: Avis's pack`).catch(() => assert.deepEqual(questItems(packOf(a)), questItems(want.items), `${what}: Avis's pack`));
    await reload(b);
    if (step % 3 === 0) await reload(a);
    for (const f of [a, b]) {
      assert.equal(doc(f).journal?.[quest], stage, `${what}: ${f.name}'s journal`);
      assert.deepEqual(questItems(packOf(f)), questItems(want.items), `${what}: ${f.name} has each thing once`);
      assert.deepEqual(numsOf(f), wantNums, `${what}: ${f.name} has each point once`);
    }
    step++;
  }
  t.diagnostic(`${step} steps, ${own} done by the friend themselves`);
  return { step, own };
}
