// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2589: THE PRICE LIST LAY IN MY FRIEND'S CHEST ONLY. Mevure Hlen asks who sets the prices (EB_TradeSpy 30), and the same line
// lays the letter into J'Zhirr's chest: the one copy in the game, and her last line (50) asks for it. The friend who stood beside was
// credited with 30, had no letter in the chest, and could not be asked again (she asks below 20 only): their errand stopped for good.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { ContentTable } from '../src/core/content-table';
import { buildEffectTables } from '../src/phase/effectcheck';
import { stageActRefs } from '../src/phase/stageenable';
import { TestClient, tmpDataDir } from './helpers';

const OFFICE = 'the office', HALL = 'the company hall', LETTER = 'bk_letterfromllaalam2';
const CHEST = 'c:440299:1', FACTOR = 'c:440300:1'; // the scanner's c:<n>:0 as the wire and the facts name it
const R = (n: number) => ({ __refnum: { index: n, contentFile: 1 } });
const put = (item: string, target: string, line: number) => ({ op: 'additem', cmd: 'additem', args: [item, '1'], source: 'info:bureaucracy:1', site: `info:bureaucracy:1:${line}`, target });
const EFFECTS = { stages: { 'eb_tradespy:30': [put(LETTER, 'jzhirr_chest', 2), put('handed_over', 'factor', 3)] }, writers: { 'eb_tradespy:30': ['info:bureaucracy:1'] } };
const REFS = { [HALL]: { 'c:440299:0': { id: 'jzhirr_chest', ops: ['additem'], stages: ['eb_tradespy:30'] }, 'c:440300:0': { id: 'factor', ops: ['additem'], stages: ['eb_tradespy:30'] } } };
const QUESTS = { eb_tradespy: { stages: [10, 20, 30, 35, 40, 50], branches: [40, 50], choices: [[30, 40]], unwritten: [35] } };
const TABLES: Record<string, unknown> = { 'phase-refs.json': REFS, 'phase-ref-effects.json': EFFECTS, 'phase-quests.json': QUESTS, 'actor-homes.json': { [HALL]: { 'c:440300:0': 1 } } };

test('finding 2589: a friend credited with the errand finds in the chest what the line laid there, once', async (t) => {
  const dir = join(tmpDataDir(), 'phase-tables');
  mkdirSync(dir, { recursive: true });
  for (const [f, v] of Object.entries(TABLES)) writeFileSync(join(dir, f), JSON.stringify(v));
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1', configOverride: { limits: { harness: true }, rules: { partyCredit: 'adjacent' } } as never });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(() => server.close());
  const go = async (c: TestClient, name: string, cell: string) => {
    c.sendCellChange(cell, 0, 0, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === cell), `${name} in ${cell}`);
    return server.roster.inWorld().find((p) => p.name === name)!;
  };
  const arrive = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    const me = await go(c, name, OFFICE);
    me.lastInputAt = Date.now(); // at the keyboard: party credit asks for it
    return { c, me, stage: () => server.playerStore.getCached(me.charId)?.journal?.['EB_TradeSpy'], write: (i: number) => c.sendEvent('JournalEntry', { questId: 'EB_TradeSpy', index: i }),
      hall: () => server.world.viewerFacts?.(me.charId, HALL) ?? {} };
  };
  const a = await arrive('Asker'), b = await arrive('Friend'), other = await arrive('Stranger');
  assert.equal(server.social.partyInvite(a.me, b.me.accountKey), 'ok');
  assert.equal(server.social.partyAccept(b.me, a.me.accountKey), 'ok');
  for (const w of [a, b, other]) { w.write(20); await w.c.waitUntil(() => w.stage() === 20, '20'); }
  a.write(30); // "I'd like to know who is setting the prices"
  await b.c.waitUntil(() => b.stage() === 30, 'the friend is credited with 30');
  await b.c.waitUntil(() => b.hall()[CHEST] !== undefined, 'the letter is in the friend\'s chest');
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(b.hall(), { [CHEST]: { t: 'invDelta', items: { [LETTER]: 1 } } }, 'the chest has one, and nothing for the pack of whoever the writer gave a thing to');
  assert.deepEqual(a.hall(), {}, 'the writer\'s own page says what its line did');
  assert.deepEqual([other.stage(), other.hall()], [20, {}], 'a stranger in the room is not concerned');

  // The party is over: the friend goes to the hall alone, and takes it out.
  b.c.sendEvent('PartyLeave', {});
  await go(b.c, 'Friend', HALL);
  b.c.sendEvent('ContainerOpen', { ref: R(440299), cellKey: HALL, contents: [{ id: LETTER, n: 1 }] });
  await b.c.waitEvent('ContainerState', (v) => (v as { items: { id: string; n: number }[] }).items.some((i) => i.id === LETTER && i.n === 1));
  const take = async (opId: number) => {
    b.c.sendEvent('ContainerOpRequest', { ref: R(440299), cellKey: HALL, opId, op: 'take', itemId: LETTER, n: 1 });
    return ((await b.c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean }).ok;
  };
  assert.deepEqual([await take(501), await take(502)], [true, false], 'one letter');
  assert.deepEqual(b.hall(), {}, 'and the chest is as it was');
});

const MW = process.env.OMW_MWDATA;
const retail = MW && existsSync(join(MW, 'Bloodmoon.esm')) ? {} : { skip: 'no retail masters (OMW_MWDATA)' };
test('finding 2589 on the retail masters: what the lines of the three games lay into a chest, and the two of them that are not a quest\'s first step', retail, async () => {
  const { scan } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[]) => { refEffects: never; quests: Record<string, { stages: number[] }>; refs: never; actors: never } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const s = scan(defaultContentList(MW!)), tables = buildEffectTables(s.refEffects, s.quests as never), table = ContentTable.defaults();
  table.setPhaseRefs(s.refs); table.setActorHomes(s.actors);
  const laid = [...tables.stageActs.keys()].flatMap((k) => { const at = k.lastIndexOf(':'); return stageActRefs(tables, (id) => table.phaseRefsOf(id), k.slice(0, at), Number(k.slice(at + 1))); })
    .filter((r) => r.op === 'additem' && table.actorHome(r.refKey) === undefined).map((r) => `${r.stage} ${(r.to as { item: string }).item}`).sort();
  assert.deepEqual(laid, ['eb_tradespy:30 bk_letterfromllaalam2', 'tg_cookbookalchemy:10 bk_dispelrecipe_tgca', 'tg_lootaldruhnmg:10 devil_tanto_tgamg', 'tg_vintagebrandy:10 p_vintagecomberrybrandy1', 'tt_puzzlecanal:50 silver longsword']);
  const first = (q: string) => Math.min(...Object.entries(s.quests).find(([k]) => k.toLowerCase() === q)![1].stages);
  assert.deepEqual(laid.map((x) => x.split(' ')[0]!).filter((x) => first(x.split(':')[0]!) !== Number(x.split(':')[1])), ['eb_tradespy:30', 'tg_vintagebrandy:10'],
    'credit never begins a quest for anybody; a second brandy stands in the manor, and Habasi says her line again');
});
