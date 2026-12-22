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
import { MANIFEST, TestClient, tmpDataDir } from './helpers';
import { groupWorld, until, eventsOf, GROUP_CELL, type Friend } from './partygroup';

export type Route = [string, number[]][];
type Pack = Record<string, number>;
interface Quest { stages: number[]; items?: Record<string, Pack>; topics?: Record<string, string[]>; raises?: Record<string, Pack> }

/** A THIRD FRIEND ON A BAD LINE (pass 206): one page from the first step to the last, whose line dies at every step. The friend's
 *  gift goes into the dead line, or it lands and the word of it does not, or both do and only the pack is missing. All the
 *  while they play on: they sell and pay with the gold they hold. The page is a model of the game's own rules at a warm resume
 *  (global.lua restoreTick, reconcile.lateGives, identity.lua lateRaises, the outbox). */
interface BadLine { f: Friend; token: string; pack: Pack; nums: Pack; had: Set<string>; seq: number; unacked: { seq: number; name: string; body: Record<string, unknown> }[]; read: number; gold: number }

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
  // ---- the third friend
  const c: BadLine = { f: await w.join('Cael'), token: '', pack: { gold_001: 300 }, nums: { ...START }, had: new Set(), seq: 0, unacked: [], read: 0, gold: 300 };
  const say = (name: string, body: Record<string, unknown>, heard: boolean): void => {
    const seq = ++c.seq;
    c.unacked.push({ seq, name, body });
    if (heard) c.f.c.sendEvent(name, { ...body, oseq: seq });
  };
  const gain = (id: string, n: number, heard: boolean): void => { add(c.pack, { [id]: n }); say('PlayerItemAcquired', { id, n }, heard); };
  /** The page takes what lies on its line: AdminGive and SelfRaise. */
  const hear = (heard: boolean): void => {
    for (const e of c.f.c.inbox.events.slice(c.read)) {
      const v = e.value as { k: string; recordId: string; count: number; add: Pack };
      if (e.name === 'AdminGive') { c.had.add(v.k); gain(v.recordId.toLowerCase(), v.count, heard); }
      if (e.name === 'SelfRaise') { c.had.add(v.k); add(c.nums, v.add); }
    }
    c.read = c.f.c.inbox.events.length;
  };
  const given = new Set<string>(); // every gold the server ever sent, seen or not
  const goldSent = (): void => {
    for (const e of eventsOf(c.f.c, 'AdminGive') as { k: string; recordId: string; count: number }[])
      if (e.recordId.toLowerCase() === 'gold_001' && !given.has(e.k)) { given.add(e.k); c.gold += e.count; }
  };
  const redial = async (cold = false): Promise<void> => {
    goldSent();
    const conn = await TestClient.connect(w.server.port);
    t.after(() => conn.close());
    conn.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST, simulatesActors: true, outbox: 1 });
    await conn.waitJson('SessionHelloOk');
    if (c.token) conn.sendJson({ t: 'SessionResume', token: c.token }); else conn.login('Cael', 'hunter22');
    const hi = await conn.waitJson('SessionWelcome');
    conn.sendJson({ t: 'SessionReady' });
    conn.sendCellChange(GROUP_CELL, 4096, 4096, 0);
    await until(() => w.server.roster.inWorld().some((p) => p.id === hi['playerId'] && p.cellKey === GROUP_CELL), 'Cael is back');
    const me = w.server.roster.inWorld().find((p) => p.id === hi['playerId'])!;
    goldSent(); // what came on the old line since
    c.f.c = conn; c.f.id = me.id; c.f.me = me; c.token = hi['sessionToken'] as string; c.read = 0;
    w.awake(c.f);
    const r = (hi['playerRecord'] ?? { invSrv: [] }) as { inventory?: { id: string; n: number }[]; invSrv: string[]; gives?: { k?: string; id: string; n: number; line?: boolean }[]; raises?: { k: string; add: Pack }[] };
    if (cold) { c.pack = Object.fromEntries((r.inventory ?? []).map((i) => [i.id.toLowerCase(), i.n])); c.nums = numsOf(c.f); }
    for (const id of r.invSrv) c.pack[id] = r.inventory?.find((i) => i.id.toLowerCase() === id)?.n ?? 0;
    const applied = (hi['serverFlags'] as { oseq?: number } | undefined)?.oseq ?? me.oseqApplied ?? 0;
    c.unacked = c.unacked.filter((e) => e.seq > applied);
    for (const e of c.unacked) conn.sendEvent(e.name, { ...e.body, oseq: e.seq });
    for (const g of r.gives ?? []) if (g.k && !c.had.has(g.k)) { c.had.add(g.k); if (!cold && !r.invSrv.includes(g.id.toLowerCase())) gain(g.id.toLowerCase(), g.n, true); }
    for (const u of r.raises ?? []) if (!c.had.has(u.k)) { c.had.add(u.k); if (!cold) add(c.nums, u.add); }
  };
  const declareC = async (what: string): Promise<void> => {
    c.f.c.sendEvent('PlayerInventory', { items: Object.entries(c.pack).filter(([, n]) => n > 0).map(([id, n]) => ({ id, n })) });
    const n = c.nums;
    c.f.c.sendEvent('PlayerAttributes', { strength: n['attributes:strength']! });
    c.f.c.sendEvent('PlayerSkills', { mercantile: n['skills:mercantile']!, axe: n['skills:axe']! });
    c.f.c.sendEvent('PlayerLevel', { level: 1, reputation: n['reputation']! });
    const mine = JSON.stringify(Object.entries(c.pack).filter(([, k]) => k > 0).sort());
    await until(() => JSON.stringify(Object.entries(packOf(c.f)).sort()) === mine, `${what}: Cael's pack is told`)
      .catch(() => assert.deepEqual(packOf(c.f), c.pack, `${what}: Cael's pack is told`));
  };
  c.f.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.name === 'Cael'), 'the first page is gone');
  await redial();
  w.party(a, c.f);
  await declareC('the start');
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
    // Cael: credited beside them, or does it later; the line dies in one of four ways, and the gold moves meanwhile.
    const way = step % 4;
    if (doc(c.f).journal?.[quest] === stage) {
      await until(() => eventsOf(c.f.c, 'JournalEntry').some((e) => e['questId'] === quest && e['index'] === stage), `${what}: Cael is told`);
      for (const [id, n] of Object.entries(gives)) await until(() => eventsOf(c.f.c, 'AdminGive').some((e) => e['recordId'] === id && e['count'] === n), `${what}: Cael's ${id}`);
    } else {
      add(c.nums, ups);
      say('JournalEntry', { questId: quest, index: stage }, way > 1);
      for (const [id, n] of Object.entries(gives)) gain(id.toLowerCase(), n, way > 1);
    }
    if (way > 0) hear(way > 1); // 1: it landed, and the word of it is lost. 0: it never landed.
    const paid = step % 3 === 0 ? Math.min(35, c.pack['gold_001'] ?? 0) : 0;
    if (paid) { c.pack['gold_001']! -= paid; c.gold -= paid; } // a trainer: the server hears of it with the pack
    if (step % 3 === 1) { gain('gold_001', 25, way > 1); c.gold += 25; }
    if (way === 3) await declareC(what);
    await redial();
    if (step % 5 === 4) await redial(); // and once more before the pack
    await until(() => doc(c.f).journal?.[quest] === stage, `${what}: Cael's stage`);
    hear(true);
    await declareC(what);
    goldSent();
    assert.deepEqual(questItems(packOf(c.f)), questItems(want.items), `${what}: Cael has each thing once`);
    assert.equal(packOf(c.f)['gold_001'] ?? 0, c.gold, `${what}: Cael's gold`);
    await until(() => JSON.stringify(numsOf(c.f)) === JSON.stringify(wantNums), `${what}: Cael's points`).catch(() => assert.deepEqual(numsOf(c.f), wantNums, `${what}: Cael has each point once`));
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
