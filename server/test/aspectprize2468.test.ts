// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2468: THE PRIZE OF HIRCINE'S ASPECT WENT WITH ITS BODY. The aspect carries the key of the last gate and a prize. Its own script takes the
// body away 1.5 s after the player has the key: in the original the key comes from that body, so the prize is in the same open
// window. The server pays the key at the death, to each who is credited, so the body was gone before anybody could look.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { itemSources } from '../src/core/itemsource';
import { QuestLoot, type QuestLootDoc } from '../src/core/questloot';
import { ContentTable } from '../src/core/content-table';
import { TestClient, tmpDataDir } from './helpers';

const HALL = '0,0', PEER_PASS = 'peer-pass', X = 'c:63:1', KEY = 'key_hircine3', HIDE = 'ingred_scamp_skin_01';
const ASPECTS = [['bm_hircine_straspect', 'bm_amulstr1'], ['bm_hircine_spdaspect', 'bm_amulspd1'], ['bm_hircine_huntaspect', 'bm_hunterspear_unique']] as const;
const R = (i: number) => ({ __refnum: { index: i, contentFile: 1 } });
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
type Body = Record<string, unknown>;
const TABLE = { questItems: [KEY], questCarriers: Object.fromEntries(ASPECTS.map(([a]) => [a, [KEY]])), loneItems: ASPECTS.map(([, p]) => p) };

async function world(t: test.TestContext, aspect: string) {
  const dir = tmpDataDir();
  writeFileSync(pathJoin(dir, 'content-table.json'), JSON.stringify(TABLE));
  writeFileSync(pathJoin(dir, 'phase-refs.json'), JSON.stringify({ [HALL]: { 'c:63:0': { id: aspect, ops: ['disable', 'enable'] } } }));
  writeFileSync(pathJoin(dir, 'script-classes.json'), JSON.stringify({ aspect1script: { run: 'client' } }));
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, time: { scale: 0 }, sharing: { scriptClasses: true } } });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(async () => { await server.flush(); await server.close(); });
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(HALL, 4096, 4096, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === HALL)).value as { epoch: number }).epoch;
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(HALL, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === HALL), 'arrived');
    return { c, me: server.roster.inWorld().find((p) => p.name === name)! };
  };
  type Who = Awaited<ReturnType<typeof join>>;
  const evs = (c: TestClient, name: string) => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as Body);
  /** The hunt has brought it in for them. */
  const enable = (...who: Who[]) => { for (const w of who) assert.equal(server.phaseFacts.set(w.me.charId, HALL, X, { t: 'enabled' }), true); };
  let deathNo = 0, ask: Body = {};
  const kill = async (...hitters: Who[]) => {
    peer.inbox.events.length = 0;
    peer.sendEvent('ActorDeath', { ref: R(63), cellKey: HALL, epoch, deathNo: ++deathNo, killedRecordId: aspect, killerPlayerId: hitters[0]!.me.id, hitters: hitters.map((h) => h.me.id) });
    ask = (await peer.waitEvent('ContainerSeedAsk')).value as Body;
  };
  /** The simulator's answer: what it has on it. After the payment, as in the game (42 ms). */
  const seed = async (prize: string) => {
    peer.sendEvent('ContainerOpen', { ref: R(63), cellKey: HALL, corpse: ask['corpse'] as number, contents: [{ id: prize, n: 1 }, { id: KEY, n: 1 }, { id: HIDE, n: 1 }] });
    await settle(250);
  };
  const revived = () => peer.sendEvent('ActorRevive', { ref: R(63), cellKey: HALL, epoch });
  const paid = (who: Who, id: string): number => evs(who.c, 'AdminGive').filter((e) => e['recordId'] === id).reduce((n, e) => n + Number(e['count']), 0);
  let opId = 100;
  const take = async (who: Who, itemId: string): Promise<boolean> => {
    const id = ++opId;
    who.c.sendEvent('ContainerOpRequest', { ref: R(63), cellKey: HALL, opId: id, op: 'take', itemId, n: 1 });
    await who.c.waitUntil(() => evs(who.c, 'ContainerOpResult').some((v) => v['opId'] === id), 'answered');
    return evs(who.c, 'ContainerOpResult').find((v) => v['opId'] === id)!['ok'] === true;
  };
  return { server, peer, join, evs, enable, kill, seed, revived, paid, take };
}

for (const [aspect, prize] of ASPECTS) test(`finding 2468 wired: ${aspect}: two friends have the key and ${prize} once each, paid before the body is read; a stranger has nothing`, async (t) => {
  const w = await world(t, aspect);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), stranger = await w.join('Stranger');
  w.enable(a, b);
  await w.kill(a, b);
  for (const f of [a, b]) await f.c.waitUntil(() => w.paid(f, KEY) === 1, `${f.me.name} is paid the key`);
  await settle(100);
  assert.deepEqual([a, b, stranger].map((f) => [w.paid(f, KEY), w.paid(f, prize)]), [[1, 1], [1, 1], [0, 0]], 'the prize comes with the key');
  await w.seed(prize);
  for (const f of [a, b, stranger]) for (const id of [prize, KEY]) assert.equal(await w.take(f, id), false, `${f.me.name}: no second ${id} from the body`);
  assert.deepEqual([await w.take(a, HIDE), await w.take(b, HIDE), await w.take(stranger, HIDE)], [true, true, false], 'the body itself is open to both, and to nobody else');
  for (const f of [a, b]) assert.equal(itemSources.tally(f.me.charId)?.unexplained ?? 0, 0, 'the item checks know where it is from');
});

test('finding 2468 wired: one player alone; the next to kill it later has their own, and the first none again', async (t) => {
  const [aspect, prize] = ASPECTS[0];
  const w = await world(t, aspect);
  const a = await w.join('Avis');
  w.enable(a);
  await w.kill(a);
  await a.c.waitUntil(() => w.paid(a, prize) === 1, 'the prize');
  await w.seed(prize);
  assert.equal(await w.take(a, HIDE), true);
  assert.equal(await w.take(a, prize), false);
  w.revived();
  const b = await w.join('Brannoc');
  w.enable(b);
  await w.kill(b);
  await b.c.waitUntil(() => w.paid(b, prize) === 1, "B's prize");
  await settle(200);
  assert.deepEqual([a, b].map((f) => [w.paid(f, KEY), w.paid(f, prize)]), [[1, 1], [1, 1]]);
  assert.equal(w.server.playerStore.getCached(a.me.charId)?.questLootOwed, undefined, 'nothing is left to be paid at a login');
});

/** The table as the server reads it. */
const tableOf = (doc: Body): Promise<ContentTable> => { const dir = tmpDataDir(); writeFileSync(pathJoin(dir, 'content-table.json'), JSON.stringify(doc)); return ContentTable.load(dir, dir); };
async function ledger(old: Record<string, QuestLootDoc> = {}) {
  const table = await tableOf(TABLE), docs = new Map(Object.entries(old)), given: string[] = [], online = new Set(['A', 'B']);
  let now = 1_000;
  const timers: { at: number; fn: () => void }[] = [];
  const ql = new QuestLoot<string>({ enabled: () => true, graceMs: () => 180_000, items: (r) => table.questItemsCarriedBy(r), paidWith: (r, i) => table.paidWith(r, i),
    doc: (c) => docs.get(c), update: (c, fn) => { const d = docs.get(c) ?? {}; docs.set(c, d); fn(d); }, online: (c) => (online.has(c) ? c : undefined),
    give: (p, _c, _r, i) => { given.push(`${p} ${i}`); }, metric: () => {}, schedule: (fn, ms) => { timers.push({ at: now + ms, fn }); }, now: () => now });
  return { ql, docs, given, online, later: () => { now += 180_001; for (const x of timers.splice(0)) x.fn(); } };
}
const [ASPECT, PRIZE] = ASPECTS[0];

test('finding 2468: away at the death: key and prize at the next login, once', async () => {
  const h = await ledger();
  h.online.delete('A');
  h.ql.onDead(['A'], HALL, X, ASPECT, 'fork');
  assert.deepEqual(h.given, []);
  h.online.add('A');
  h.ql.settle('A'); h.ql.settle('A');
  assert.deepEqual(h.given, [`A ${KEY}`, `A ${PRIZE}`]);
});

test('finding 2468: who was paid the key before this version is paid no prize, whatever becomes of a friend\'s kill', async () => {
  const h = await ledger({ A: { questLoot: [`${HALL}|${X}|${KEY}`] } }); // the prize may have been taken from the body: nobody noted that
  h.ql.onDead(['A', 'B'], HALL, X, ASPECT, 'fork');
  assert.deepEqual(h.given, [`B ${KEY}`, `B ${PRIZE}`]);
});

test('finding 2468: a body everybody shares: what was taken from it is not paid again', async () => {
  const h = await ledger();
  h.ql.onDead(['A', 'B'], HALL, X, ASPECT, 'shared');
  h.ql.noteTaken('A', HALL, X, PRIZE); // the prize, and not the key
  h.ql.noteTaken('B', HALL, X, KEY); // the key: the prize was in the same window, as in the original
  h.later();
  assert.deepEqual(h.given, [`A ${KEY}`]);
});

test('finding 2468: only these three; a take of a prize is noted', async (t) => {
  const table = await tableOf({ ...TABLE, questCarriers: { ...TABLE.questCarriers, 'dagoth vemyn': ['sunder'] } });
  assert.deepEqual(table.questItemsCarriedBy('dagoth vemyn'), ['sunder']);
  assert.deepEqual((await tableOf({})).questItemsCarriedBy(ASPECT), [], 'no key paid, no prize either');
  for (const [a, p] of ASPECTS) assert.deepEqual(table.questItemsCarriedBy(a), [KEY, p]);
  const w = await world(t, ASPECT);
  for (const [, p] of ASPECTS) assert.equal(w.server.world.isArtifact!(p), true, `${p}: noted when it is taken`);
});
