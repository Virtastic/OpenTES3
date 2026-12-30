// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3565, finding 2264: DANDRAS VULES KILLED BY ONE BLOW. His script stands him up for his last words (dandrasScript: `resurrect`, `modHealth 100`, ForceGreeting; the
// greeting writes TR_DBHunt 100 and kills him). He attacks on sight, so he dies in the shared world, and there the order was refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, evs, questWorld, settle, type Body } from './questmpworld';

const DANDRAS = 80, NAME = 'dandras vules', CONTRACT = 'bk_dbcontract', OTHER = 81;
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;
const hideout = (t: test.TestContext) => questWorld(t, { [DANDRAS]: NAME, [OTHER]: 'quest_bandit' }, { content: { questItems: [CONTRACT], questCarriers: { [NAME]: [CONTRACT] } },
  config: { sharing: { questCorpseLootSeconds: 1 } } });
let n = 0;
const falls = async (w: World, by: Who[], index = DANDRAS): Promise<void> => {
  w.peer.sendEvent('ActorDeath', { ref: R(index), cellKey: CELL, epoch: w.epoch, deathNo: ++n, killedRecordId: index === DANDRAS ? NAME : 'quest_bandit', killerPlayerId: by[0]!.id, hitters: by.map((p) => p.id),
    x: 4000, y: 4100, z: 0, rotZ: 0 });
  await settle(400);
};
const says = (p: Who, kind: string, args: Record<string, string | number | boolean> = {}, index = DANDRAS): void =>
  p.c.sendEvent('ScriptEffect', { ref: R(index), cellKey: CELL, kind, args: { ...args, order: true }, script: 'dandrasscript' });
const orders = (w: World): Body[] => evs(w.peer, 'ScriptOrder');
/** The simulator carries out the order to rise and says so, as actors.lua does for a script's (`script`). */
const stands = async (w: World): Promise<void> => {
  await w.peer.waitUntil(() => orders(w).some((o) => o['kind'] === 'resurrect'), 'the order reaches the simulator');
  w.peer.sendEvent('ActorRevive', { ref: R(DANDRAS), cellKey: CELL, epoch: w.epoch, script: true });
  await settle(300);
};
const rises = (p: Who): number => evs(p.c, 'ActorRevive').filter((e) => e['script'] === true).length;
const contracts = (p: Who): number => evs(p.c, 'AdminGive').filter((e) => e['recordId'] === CONTRACT).length;
const lies = (w: World): boolean => (w.server.world as unknown as { cells: { getCached(c: string): { actorDeaths?: Record<string, Body> } | undefined } }).cells.getCached(CELL)?.actorDeaths?.[K(DANDRAS)] !== undefined;
const sees = (w: World, p: Who): boolean => w.server.world.refPresentFor(w.server.roster.get(p.id)!, CELL, K(DANDRAS));
/** His greeting's result on their page: SetHealth 0. */
const lastWords = async (p: Who): Promise<void> => { p.c.sendEvent('ScriptEffect', { ref: R(DANDRAS), cellKey: CELL, kind: 'kill', args: {}, script: '@dialogue:dandras vules' }); await settle(400); };

test('finding 2264: he stands up before his killer for his last words, dies of them, and pays his contract once', async (t) => {
  const w = await hideout(t);
  const a = await w.join('Ada');
  await falls(w, [a]);
  assert.deepEqual([w.fact(a, DANDRAS)?.t, lies(w)], ['dead', true]);
  says(a, 'resurrect');
  says(a, 'stat', { op: 'mod', stat: 'health', value: 100 });
  await stands(w);
  assert.deepEqual([w.fact(a, DANDRAS), lies(w), rises(a), sees(w, a)], [undefined, false, 1, true], 'he stands before her, and her script goes on where it was');
  assert.deepEqual(orders(w).map((o) => [o['kind'], o['vphase']]), [['resurrect', undefined], ['stat', undefined]], 'and his health with it');
  await lastWords(a);
  assert.equal(w.fact(a, DANDRAS)?.t, 'dead');
  await settle(1500);
  assert.equal(contracts(a), 1, 'the contract once, for two deaths');
  says(a, 'resurrect');
  await settle(400);
  assert.deepEqual([w.fact(a, DANDRAS)?.t, orders(w).length], ['dead', 2], 'and he rises once only');
});

test('finding 2264: two who killed him together, friends or strangers, each hear him', async (t) => {
  for (const friends of [true, false]) {
    const w = await hideout(t);
    const a = await w.join('Ada'), b = await w.join('Bo');
    if (friends) await w.party(a, b);
    for (const p of [a, b]) { const me = w.server.roster.get(p.id)!; me.lastInputAt = Date.now(); me.lastActivityAt = Date.now(); }
    await falls(w, [a, b]);
    assert.deepEqual([w.fact(a, DANDRAS)?.t, w.fact(b, DANDRAS)?.t], ['dead', 'dead']);
    says(a, 'resurrect');
    await stands(w);
    assert.deepEqual([w.fact(a, DANDRAS), w.fact(b, DANDRAS), rises(a), rises(b)], [undefined, undefined, 1, 1], friends ? 'friends' : 'strangers');
    await lastWords(a);
    assert.equal(w.fact(a, DANDRAS)?.t, 'dead');
    if (!friends) assert.equal(sees(w, b), true, 'he is there for Bo until Bo has heard him');
    await w.close();
  }
});

test('finding 2264: nobody else is raised out of a shared death, nor he by somebody who did not kill him', async (t) => {
  const w = await hideout(t);
  const a = await w.join('Ada'), c = await w.join('Cy');
  await falls(w, [a], OTHER);
  says(a, 'resurrect', {}, OTHER);
  await falls(w, [a]);
  says(c, 'resurrect');
  await settle(300);
  assert.deepEqual([w.fact(a, OTHER)?.t, w.fact(a, DANDRAS)?.t, w.fact(c, DANDRAS), lies(w)], ['dead', 'dead', undefined, true]);
  // The order for the bandit goes to the simulator as it did before (the forest's spriggans rise by such orders); her own story keeps him dead, which is what this mend must not touch.
  const about = (o: Body): number => (o['ref'] as unknown as { __refnum: { index: number } }).__refnum.index;
  assert.deepEqual(orders(w).filter((o) => about(o) === DANDRAS), [], 'who did not kill him has nobody stand up');
});
