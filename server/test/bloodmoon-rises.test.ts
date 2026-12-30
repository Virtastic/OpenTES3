// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 630: AN ACTOR WHOSE OWN SCRIPT STANDS IT UP AGAIN. Bloodmoon's quest spriggans
// (ColonySpriggan1-4, treesprigScript) die three times, the Rite of the Wolf Giver's innocent
// (RitualTransform) twice, and the quest goes on only after the last death. The first death is the
// character's own `dead` fact, so the script's Resurrect was refused as absent from their world.
// Here: she rises for the character (and the friend who shares the death), as their own copy; a
// stranger's stays as it was; each later death counts; the death's late hide does not take her; and
// nobody can raise an actor no script of the game raises.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { WorldState } from '../src/core/worldstate';
import { TestClient, tmpDataDir } from './helpers';

const CELL = '0,0', PEER_PASS = 'peer-pass';
const R = (i: number) => ({ __refnum: { index: i, contentFile: 1 } });
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
type Body = Record<string, unknown>;
type Who = { c: TestClient; charId: string; id: number; name: string };
const evs = (c: TestClient, name: string) => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as Body);
const SPRIG = 'c:63:1', PLAIN = 'c:64:1';
const REFS = {
  'c:63:0': { id: 'bm_spriggan_co1', ops: ['disable', 'enable', 'resurrect', 'startcombat'] },
  'c:64:0': { id: 'quest_bandit', ops: ['disable', 'enable'] },
  'c:65:0': { id: 'bm_spriggan_co4', ops: ['disable', 'enable', 'resurrect', 'startcombat'] },
  'c:66:0': { id: 'bm_spriggan_st_unique', ops: ['disable', 'enable', 'resurrect'] }, // the seed grove's (treesprigScript)
};

async function rig(t: test.TestContext) {
  const dir = tmpDataDir();
  writeFileSync(pathJoin(dir, 'content-table.json'), JSON.stringify({}));
  writeFileSync(pathJoin(dir, 'phase-refs.json'), JSON.stringify({ [CELL]: REFS }));
  writeFileSync(pathJoin(dir, 'script-classes.json'), JSON.stringify({ colonyspriggan1: { run: 'client' }, treesprigscript: { run: 'client' }, spriggan: { run: 'client' } }));
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, time: { scale: 0 }, sharing: { scriptClasses: true } } });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(async () => { await server.flush(); await server.close(); });
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  const grant = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  const epoch = (grant.value as { epoch: number }).epoch;
  const join = async (name: string): Promise<Who> => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CELL, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    return { c, charId: me.charId, id: me.id, name };
  };
  const fact = (who: Who, key = SPRIG) =>
    (server.world as unknown as { viewerFacts?: (c: string, k: string) => Record<string, { t: string }> | undefined }).viewerFacts?.(who.charId, CELL)?.[key]?.t;
  const order = (who: Who, kind: string, args: Record<string, string | number | boolean> = {}, i = 63) =>
    who.c.sendEvent('ScriptEffect', { ref: R(i), cellKey: CELL, kind, args: { ...args, order: true }, script: 'colonyspriggan1' });
  let n = 0;
  const vphaseOf = (who: Who) => server.world.variantRouteFor(server.roster.get(who.id)!, CELL, SPRIG);
  /** The peer's report that she fell (the character's own copy when they have one). */
  const die = async (who: Who, others: Who[] = [], i = 63) => {
    const vphase = i === 63 ? vphaseOf(who) : undefined;
    const before = evs(who.c, 'ActorDeath').length;
    peer.sendEvent('ActorDeath', { ref: R(i), cellKey: CELL, epoch, deathNo: ++n, killedRecordId: i === 63 ? 'bm_spriggan_co1' : 'quest_bandit',
      killerPlayerId: who.id, hitters: [who.id, ...others.map((o) => o.id)], ...(vphase ? { vphase } : {}) });
    await who.c.waitUntil(() => evs(who.c, 'ActorDeath').length > before, 'the death is shown');
    await settle(150);
  };
  /** The disable-then-enable of her own script leaves no fact, and the base holds her (OT3-817). */
  const tally = (who: Who) => Math.max(0, ...evs(who.c, 'WorldKillCount').filter((v) => v['refId'] === 'bm_spriggan_co1').map((v) => Number(v['count'])));
  return { server, peer, epoch, join, fact, order, die, vphaseOf, tally };
}
/** The enabled:true / revive events that stood `ref` up on a screen after event index `from`. */
const stoodUp = (c: TestClient, from: number) => c.inbox.events.slice(from).filter((e) => e.name === 'ObjectEnabled'
  && (e.value as Body)['enabled'] === true && (e.value as Body)['revive'] === true).length;

test('finding 630 wired: she rises twice for her killer, each time as their own copy, and the third death is the last', async (t) => {
  const { peer, join, fact, order, die, vphaseOf, tally } = await rig(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  const from = b.c.inbox.events.length;
  await die(a);
  assert.equal(fact(a), 'dead', 'her first death is A\'s own');
  for (const life of [2, 3]) {
    const at = a.c.inbox.events.length;
    peer.inbox.events.length = 0;
    order(a, 'resurrect');
    order(a, 'combat', { on: true, target: 'player' });
    order(a, 'stat', { op: 'mod', stat: 'health', value: life });
    await a.c.waitUntil(() => stoodUp(a.c, at) === 1, `life ${life}: A's screen stands her up`);
    assert.equal(fact(a), 'forked', `life ${life} is A's own copy`);
    const v = vphaseOf(a);
    assert.ok(v, `life ${life}: A's blows reach the copy`);
    await peer.waitUntil(() => evs(peer, 'ScriptOrder').some((o) => o['kind'] === 'stat'), 'the orders after it');
    assert.deepEqual([...new Set(evs(peer, 'ScriptOrder').map((o) => o['vphase']))], [v], 'every order after it names the copy, never the shared body');
    await die(a);
    assert.equal(fact(a), 'dead', `life ${life} ends in A's world`);
    assert.equal(tally(a), life, `GetDeadCount ${life}`);
  }
  assert.equal(fact(b), undefined, 'the stranger beside A holds nothing');
  assert.equal(b.c.inbox.events.slice(from).filter((e) => e.name === 'ActorDeath').length, 0, 'and saw no death of theirs');
});

test('finding 630 wired: a friend who shares the death shares the rise; both orders make one copy', async (t) => {
  const { server, join, fact, order, die, vphaseOf } = await rig(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  const me = (w: Who) => server.roster.get(w.id)!;
  assert.equal(server.social.partyInvite(me(a), me(b).accountKey), 'ok');
  assert.equal(server.social.partyAccept(me(b), me(a).accountKey), 'ok');
  for (const w of [a, b]) me(w).lastActivityAt = Date.now(); // awake (party credit is not for the AFK)
  await settle(400);
  await die(a, [b]);
  assert.equal(fact(a), 'dead');
  assert.equal(fact(b), 'dead', 'the friend shares the first death');
  order(a, 'resurrect');
  await settle(300);
  assert.equal(fact(a), 'forked');
  assert.equal(fact(b), 'forked', 'she rises for the friend too');
  order(b, 'resurrect'); // B's engine runs the same script
  await settle(300);
  assert.equal(vphaseOf(a), vphaseOf(b), 'one copy for the two of them');
  await die(a, [b]);
  assert.equal(fact(a), 'dead');
  assert.equal(fact(b), 'dead');
});

test('finding 630 wired: the first death\'s late hide does not take the body of a second death', async (t) => {
  const { join, order, die } = await rig(t);
  const a = await join('Avis');
  const saved = WorldState.DEATH_SHOW_MS;
  WorldState.DEATH_SHOW_MS = 1_500;
  t.after(() => { WorldState.DEATH_SHOW_MS = saved; });
  await die(a);
  order(a, 'resurrect');
  await settle(500);
  await die(a);
  const at = a.c.inbox.events.length;
  await settle(1_600); // past the first death's hide
  assert.equal(a.c.inbox.events.slice(at).filter((e) => e.name === 'ObjectEnabled' && (e.value as Body)['enabled'] === false).length, 0,
    'her second death is still on screen: OnDeath needs the body enabled');
});

test('finding 630 wired: only an actor the game\'s scripts resurrect rises; a living one is left alone', async (t) => {
  const { join, fact, order, die } = await rig(t);
  const a = await join('Avis');
  await die(a, [], 64);
  assert.equal(fact(a, PLAIN), 'dead');
  order(a, 'resurrect', {}, 64);
  await settle(300);
  assert.equal(fact(a, PLAIN), 'dead', 'a made-up order raises nobody');
  order(a, 'resurrect');
  await settle(300);
  assert.equal(fact(a), undefined, 'nothing to take back');
});

// Finding 2424: killed again within ten seconds of her rise. Her script says the same things after each death, once each, with some of
// the same values; the order that equals one of the last ten seconds was dropped as a repeat, and she lay there for good.
const FIGHT = { on: true, target: 'player' }, RESIST = { op: 'mod', stat: 'resistparalysis', value: 100 };
for (const [who, i, rec, script] of [['of Raven Rock', 63, 'bm_spriggan_co1', 'colonyspriggan1'], ['of the seed grove', 66, 'bm_spriggan_st_unique', 'treesprigscript'],
  ['of the forest lists, whose death is everybody\'s', 67, 'bm_spriggan', 'spriggan']] as const) {
  test(`finding 2424 wired: a spriggan ${who} is killed again at once: two friends' scripts raise her once for each death, and no life is skipped`, async (t) => {
    const { server, peer, epoch, join } = await rig(t);
    const a = await join('Avis'), b = await join('Brannoc');
    const me = (w: Who) => server.roster.get(w.id)!;
    assert.equal(server.social.partyInvite(me(a), me(b).accountKey), 'ok');
    assert.equal(server.social.partyAccept(me(b), me(a).accountKey), 'ok');
    for (const w of [a, b]) me(w).lastActivityAt = Date.now();
    await settle(400);
    const shared = i === 67;
    const say = (w: Who, kind: string, args: Record<string, string | number | boolean> = {}, ref: number = i, by: string = script): void =>
      w.c.sendEvent('ScriptEffect', { ref: R(ref), cellKey: CELL, kind, args: { ...args, order: true }, script: by });
    const copyOf = (w: Who): string | undefined => server.world.variantRouteFor(me(w), CELL, `c:${i}:1`);
    const heard = (): string[] => evs(peer, 'ScriptOrder').filter((o) => (o['ref'] as { __refnum?: { index?: number } } | undefined)?.__refnum?.index === i).map((o) => String(o['kind']));
    if (!shared) { // another one is in the same private fight and outlives her, so her deaths stay inside it
      say(a, 'combat', FIGHT);
      say(a, 'combat', FIGHT, 65, 'colonyspriggan4');
      await a.c.waitUntil(() => copyOf(a) !== undefined && copyOf(a) === copyOf(b), 'one private copy for the two of them');
      await settle(300);
    }
    let n = 100;
    for (const life of [1, 2]) {
      const vphase = copyOf(a), seen = evs(a.c, 'ActorDeath').length;
      peer.sendEvent('ActorDeath', { ref: R(i), cellKey: CELL, epoch, deathNo: ++n, killedRecordId: rec, killerPlayerId: a.id, hitters: [a.id, b.id], ...(vphase ? { vphase } : {}) });
      await a.c.waitUntil(() => evs(a.c, 'ActorDeath').length > seen, `death ${life} is shown`);
      peer.inbox.events.length = 0;
      for (const w of [a, b]) { say(w, 'resurrect'); say(w, 'stat', RESIST); }
      await settle(300);
      assert.deepEqual(heard(), ['resurrect', 'stat'], `after death ${life} the simulator hears each order, and hears it once`);
      say(a, 'resurrect');
      say(b, 'resurrect');
      await settle(200);
      assert.equal(heard().length, 2, 'said again without a death in between: still a repeat');
      peer.sendEvent('ActorRevive', { ref: R(i), cellKey: CELL, epoch, script: true, ...(copyOf(a) ? { vphase: copyOf(a)! } : {}) });
      await settle(200);
    }
  });
}

// Finding 2598: each page counts her deaths in her script's own variable. Whoever is away while she rises is told on coming back that it was her script
// that raised her; else the page takes her for somebody the world forgot, and the count begins anew.
test('finding 2598 wired: a friend who left after her death and comes back is told that her script raised her, for as long as she stands', async (t) => {
  const { server, peer, epoch, join } = await rig(t);
  const a = await join('Avis'), b = await join('Brannoc'), far = await join('Cosades');
  const me = (w: Who) => server.roster.get(w.id)!;
  assert.equal(server.social.partyInvite(me(a), me(b).accountKey), 'ok');
  assert.equal(server.social.partyAccept(me(b), me(a).accountKey), 'ok');
  for (const w of [a, b]) me(w).lastActivityAt = Date.now();
  await settle(400);
  const copyOf = (w: Who): string | undefined => server.world.variantRouteFor(me(w), CELL, SPRIG);
  const say = (kind: string, args: Record<string, string | number | boolean> = {}, i = 63, script = 'colonyspriggan1'): void =>
    a.c.sendEvent('ScriptEffect', { ref: R(i), cellKey: CELL, kind, args: { ...args, order: true }, script });
  say('combat', FIGHT);
  say('combat', FIGHT, 65, 'colonyspriggan4'); // she outlives the first one, so the deaths stay inside the fight
  await a.c.waitUntil(() => copyOf(a) !== undefined && copyOf(a) === copyOf(b), 'one private copy for the two of them');
  await settle(300);
  let n = 100;
  const falls = async (): Promise<void> => {
    const seen = evs(a.c, 'ActorDeath').length;
    peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: ++n, killedRecordId: 'bm_spriggan_co1', killerPlayerId: a.id, hitters: [a.id, b.id], vphase: copyOf(a)! });
    await a.c.waitUntil(() => evs(a.c, 'ActorDeath').length > seen, 'she falls');
    await settle(200);
  };
  const rises = async (script: boolean): Promise<void> => {
    if (script) say('resurrect');
    await settle(200);
    peer.sendEvent('ActorRevive', { ref: R(63), cellKey: CELL, epoch, ...(script ? { script: true } : {}), vphase: copyOf(a)! });
    await settle(300);
  };
  /** They leave, `while_` happens, and they are given the cell anew. */
  const back = async (w: Who, while_: () => Promise<void>): Promise<Body> => {
    w.c.sendCellChange('30,30', 246_000, 246_000, 0);
    await settle(300);
    await while_();
    const had = evs(w.c, 'WorldCellState').filter((s) => s['cellKey'] === CELL).length;
    w.c.sendCellChange(CELL, 4096, 4096, 0);
    await w.c.waitUntil(() => evs(w.c, 'WorldCellState').filter((s) => s['cellKey'] === CELL).length > had, 'the cell state');
    await settle(200);
    return evs(w.c, 'WorldCellState').filter((s) => s['cellKey'] === CELL).at(-1)!;
  };
  const says = (s: Body): [unknown, boolean] => [s['raised'], ((s['deaths'] as string[] | undefined) ?? []).includes(SPRIG)];
  await falls();
  assert.deepEqual(says(await back(b, () => rises(true))), [[SPRIG], false], 'raised by her script while B was away');
  assert.equal(says(await back(far, () => Promise.resolve()))[0], undefined, 'nothing of it to a stranger, for whom she never died');
  assert.equal(says(await back(b, falls))[0], undefined, 'she has fallen again: no longer');
  assert.equal(says(await back(b, () => rises(false)))[0], undefined, 'raised, and not by her script: she begins anew');
});
