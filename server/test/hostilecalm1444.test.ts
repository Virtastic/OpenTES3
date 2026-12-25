// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1444: a quest actor that attacks everybody on sight (Fight 90 and more) and that one character's story calms:
// Gualtierus Spurius beside Saenus Lusius, his smugglers after the deal, Krish for whoever sides with him. The simulator's one
// actor stays hostile to strangers and leaves that character and their party alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { contentRef, eventsOf, groupWorld, GROUP_CELL as CELL, settle, until, type Body, type Friend, type GroupWorld } from './partygroup';

const SPURIUS = 18044, SMUGGLER = 18045, WORKER = 77, GUARD = 78, KRISH = 31053, SPRIGGAN = 31500;
const script = (reads: string[], journalRead?: string[], attachedTo: string[] = []) => ({ run: 'client', why: ['reads-player', ...(reads.length ? ['story-global'] : [])],
  attachedTo, analysis: { globalsRead: reads, readsPlayer: journalRead ? ['journal'] : [], ...(journalRead ? { journalRead } : {}) } });
const TABLES = { 'script-classes.json': {
  spuriousscript: script(['luciuschosen', 'smugdead'], ['bm_smugglers']), smugscript: script(['smugdead']),
  treesprigscript: script([], ['bm_trees'], ['bm_spriggan_st_unique']), krishscript: script(['krishcount', 'trollsdead'], ['bm_frostgiant1', 'bm_frostgiant2']), diseaseashchancrekw: script([], ['c3_destroydagoth'], ['kwama worker blighted']),
  mandasguards: script([], ['hr_madmilk'], ['dramis maryon', 'faver seran']) } };
const REFS = { [CELL]: { [`c:${SPURIUS}:0`]: { id: 'gualtierus spurius' }, [`c:${SMUGGLER}:0`]: { id: 'sorian' }, [`c:${KRISH}:0`]: { id: 'bm_riekling_krish_uniqu' } } };

async function cave(t: TestContext, classes = true): Promise<{ w: GroupWorld; a: Friend; b: Friend; s: Friend }> {
  const w = await groupWorld(t, { sharing: { scriptClasses: classes } }, REFS, TABLES);
  const [a, b, s] = [await w.join('Avis'), await w.join('Brannoc'), await w.join('Stranger')];
  w.party(a, b);
  for (const i of [SPURIUS, SMUGGLER, WORKER, GUARD]) w.peer.sendEvent('ActorDisposition', { ref: contentRef(i), cellKey: CELL, epoch: w.epoch, ai: { fight: 100, flee: 30, alarm: 0 } });
  await until(() => eventsOf(s.c, 'ActorDisposition').length >= 4, 'they are known to be hostile');
  return { w, a, b, s };
}
const effect = (f: Friend, index: number, name: string, kind: string, args: Body): void =>
  f.c.sendEvent('ScriptEffect', { ref: contentRef(index), cellKey: CELL, kind, args: { ...args, order: true }, script: name });
const setFight = (f: Friend, index: number, name: string, value = 30): void => effect(f, index, name, 'aisetting', { op: 'set', setting: 'fight', value });
const calms = (w: GroupWorld): Record<number, Record<string, number>> => Object.fromEntries(
  ((eventsOf(w.peer, 'AvatarCalms').at(-1)?.['calms'] ?? []) as { id: number; fight: Record<string, number> }[]).map((r) => [r.id, r.fight]));
const orders = (w: GroupWorld, kind: string): Body[] => eventsOf(w.peer, 'ScriptOrder').filter((o) => o['kind'] === kind);

test('1444: calmed by one character\'s script: calm toward them and their party, hostile to a stranger, and it is on the record', async (t) => {
  const { w, a, b, s } = await cave(t);
  setFight(a, SMUGGLER, 'smugScript');
  await until(() => calms(w)[a.id]?.['sorian'] === 30, 'the simulator hears it');
  assert.equal(calms(w)[b.id]?.['sorian'], 30);
  assert.equal(calms(w)[s.id], undefined);
  assert.deepEqual(orders(w, 'aisetting'), [], 'the shared smuggler is not touched');
  assert.equal(w.server.playerStore.getCached(a.charId)?.calms?.['sorian'], 30, 'on the record');
});

test('1444: in the middle of the fight: he leaves them and their friend, the calm first', async (t) => {
  const { w, a, b, s } = await cave(t);
  w.peer.sendEvent('ActorAI', { ref: contentRef(SPURIUS), cellKey: CELL, epoch: w.epoch, combat: a.id });
  await until(() => w.server.world.combatTargetOf(`c:${SPURIUS}:1`) === a.id, 'he fights');
  effect(a, SPURIUS, 'spuriousScript', 'combat', { on: false, target: 'player' });
  setFight(a, SPURIUS, 'spuriousScript');
  await until(() => new Set(orders(w, 'combat').map((o) => o['by'])).size === 2, 'both are left alone');
  assert.equal(calms(w)[a.id]?.['gualtierus spurius'], 30);
  assert.deepEqual(orders(w, 'aisetting'), []);
  assert.equal(orders(w, 'combat').some((o) => o['by'] === s.id), false);
  assert.equal(orders(w, 'combat').some((o) => o['by'] === b.id), true);
  const names = w.peer.inbox.events.map((e) => e.name);
  assert.ok(names.lastIndexOf('ScriptOrder') > names.indexOf('AvatarCalms'), 'the stop is said behind the calm');
});

for (const classes of [true, false]) {
  test(`1444: a line of the talk calms him, script classes ${classes ? 'on' : 'off'}: for the talker, not for the world; a refused deal ends it`, async (t) => {
    const { w, a, s } = await cave(t, classes);
    w.peer.sendEvent('ActorAI', { ref: contentRef(SPURIUS), cellKey: CELL, epoch: w.epoch, combat: a.id });
    await until(() => w.server.world.combatTargetOf(`c:${SPURIUS}:1`) === a.id, 'he fights');
    a.c.sendEvent('DialogueLock', { ref: contentRef(SPURIUS), cellKey: CELL, want: true, forced: true, rid: 'gualtierus spurius' });
    await a.c.waitEvent('DialogueLockResult', (v) => (v as { granted: boolean }).granted);
    const [toPeer, toStranger] = [eventsOf(w.peer, 'ActorDisposition').length, eventsOf(s.c, 'ActorDisposition').length];
    const say = (fight: number): void => a.c.sendEvent('ActorDisposition', { ref: contentRef(SPURIUS), cellKey: CELL, epoch: 0, disposition: 40, mod: 0, ai: { fight, flee: 30, alarm: 0 } });
    say(30);
    await until(() => calms(w)[a.id]?.['gualtierus spurius'] === 30, 'the simulator hears it');
    await until(() => orders(w, 'combat').some((o) => o['by'] === a.id), 'and he lets go of them');
    await settle(300);
    for (const [who, from] of [[w.peer, toPeer], [s.c, toStranger]] as const) {
      assert.deepEqual(eventsOf(who, 'ActorDisposition').slice(from).filter((e) => (e['ai'] as Body | undefined)?.['fight'] === 30), [], 'the shared one is not calmed');
    }
    say(100);
    await until(() => calms(w)[a.id]?.['gualtierus spurius'] === undefined, 'he is after them again');
  });
}

test('1444: a creature of a kind that lives in twenty mines is no quest\'s own: as before', async (t) => {
  const { w, a } = await cave(t);
  setFight(a, WORKER, 'diseaseAshChancreKW', 50);
  await until(() => orders(w, 'aisetting').length === 1, 'ordered on the shared one');
  assert.deepEqual(calms(w), {});
});

test('1444: no table names the one who is calmed (Mandas\' guards): it goes by who carries the script', async (t) => {
  const { w, a, s } = await cave(t);
  setFight(a, GUARD, 'mandasGuards');
  await until(() => calms(w)[a.id]?.['faver seran'] === 30, 'the simulator hears it');
  assert.equal(calms(w)[a.id]?.['dramis maryon'], 30);
  assert.equal(calms(w)[s.id], undefined);
  assert.deepEqual(orders(w, 'aisetting'), []);
});

test('1444: struck by the one he is calm toward, he fights, and nobody ends that fight; the calm goes with the party as it is now', async (t) => {
  const { w, a, b, s } = await cave(t);
  setFight(a, SPURIUS, 'spuriousScript');
  await until(() => calms(w)[b.id]?.['gualtierus spurius'] === 30, 'calm toward both');
  w.peer.sendEvent('ActorAI', { ref: contentRef(SPURIUS), cellKey: CELL, epoch: w.epoch, combat: a.id }); // the simulator: A struck him
  await until(() => w.server.world.combatTargetOf(`c:${SPURIUS}:1`) === a.id, 'he fights back');
  b.c.sendEvent('PartyLeave', {});
  await until(() => calms(w)[b.id] === undefined, 'the friend who left is a stranger to him');
  w.party(a, s);
  await until(() => calms(w)[s.id]?.['gualtierus spurius'] === 30, 'and the one who joined is not');
  await settle(2_500);
  assert.deepEqual(orders(w, 'combat'), [], 'no order ends the fight');
  assert.equal(w.server.world.combatTargetOf(`c:${SPURIUS}:1`), a.id);
});

test('1444: a blow is answered whatever the Fight says, calm or not (engine)', (t) => {
  const file = join(import.meta.dirname, '../../openmw/apps/openmw/mwmechanics/mechanicsmanagerimp.cpp');
  if (!existsSync(file)) return t.skip('engine sources absent');
  const src = readFileSync(file, 'utf8');
  const fn = src.slice(src.indexOf('bool MechanicsManager::actorAttacked('), src.indexOf('bool MechanicsManager::canCommitCrimeAgainst('));
  assert.match(fn, /startCombat\(target, attacker, &attackerAllies\)/);
  assert.doesNotMatch(fn, /avatarCalm|getFightTerm|isAggressive/);
});

test('1444: the simulator reads the calm for whoever goes with that character too', (t) => {
  const file = join(import.meta.dirname, '../../openmw/apps/openmw/mwmechanics/combat.cpp');
  if (!existsSync(file)) return t.skip('engine sources absent');
  const src = readFileSync(file, 'utf8');
  const fn = src.slice(src.indexOf('int getFightTerm('), src.indexOf('float getFightDispositionBias('));
  assert.match(fn, /getPlayerLeader\(target\)/);
});

// s1885 on 65b8c54f (24 December): the simulator says no creature's Fight (it goes with the disposition, which only an NPC has), so Krish's calm
// was never filed: B's own copy stood up five seconds after it and struck them ten times.
for (const [name, index, script, rec] of [['Krish', KRISH, 'krishScript', 'bm_riekling_krish_uniqu'], ['a spriggan of the grove', SPRIGGAN, 'treesprigscript', 'bm_spriggan_st_unique'],
  ['a smuggler, before the simulator has said anything', SMUGGLER, 'smugScript', 'sorian']] as const) {
  test(`1444: nobody has told the server that ${name} attacks on sight: calm toward them and their party all the same, before their copy stands up and after a relog`, async (t) => {
    const w = await groupWorld(t, { sharing: { scriptClasses: true } }, REFS, TABLES);
    const [a, b, s] = [await w.join('Avis'), await w.join('Brannoc'), await w.join('Stranger')];
    w.party(a, b);
    setFight(a, index, script);
    await until(() => calms(w)[a.id]?.[rec] === 30, 'the simulator hears it', 4000);
    assert.equal(calms(w)[b.id]?.[rec], 30, 'the friend too');
    assert.equal(calms(w)[s.id], undefined, 'not the stranger');
    assert.deepEqual(orders(w, 'aisetting'), [], 'the shared one stays as he is');
    if (index === KRISH) {
      effect(a, KRISH, 'krishScript', 'ai', { package: 'follow', target: 'player' });
      await until(() => w.server.world.variants.inCell(CELL).some((v) => v.refKey === `c:${KRISH}:1` && v.follow === a.id), 'their copy follows them', 4000);
      const names = w.peer.inbox.events.map((e) => e.name);
      assert.ok(names.indexOf('AvatarCalms') < names.lastIndexOf('WorldCellState'), 'the calm is there before the copy is');
    }
    a.c.close();
    await settle(400);
    const back = await w.join('Avis', true);
    await until(() => calms(w)[back.id]?.[rec] === 30, 'and after a new login', 6000);
  });
}

test('1444: a friend whose script says its calm while the party\'s copy stands has it on their own record: with the leader gone he is still calm toward them', async (t) => {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, REFS, TABLES);
  const [a, b] = [await w.join('Avis'), await w.join('Brannoc')], rec = 'bm_riekling_krish_uniqu';
  w.party(a, b);
  setFight(a, KRISH, 'krishScript');
  await until(() => calms(w)[a.id]?.[rec] === 30, 'calm toward the leader', 4000);
  effect(a, KRISH, 'krishScript', 'ai', { package: 'follow', target: 'player' });
  await until(() => w.server.world.variantRouteFor(b.me, CELL, `c:${KRISH}:1`) !== undefined, 'the friend is with the copy that follows the leader', 4000);
  setFight(b, KRISH, 'krishScript');
  await until(() => orders(w, 'aisetting').some((o) => o['by'] === b.id && o['vphase'] !== undefined), 'the copy hears it as before', 4000);
  assert.equal(w.server.playerStore.getCached(b.charId)?.calms?.[rec], 30, 'on the friend\'s own record');
  a.c.close();
  await until(() => calms(w)[a.id] === undefined, 'the leader is gone', 8000);
  assert.equal(calms(w)[b.id]?.[rec], 30, 'and he is calm toward the friend');
  setFight(b, KRISH, 'krishScript', 90);
  await until(() => calms(w)[b.id]?.[rec] === undefined, 'until their story turns him on them', 4000);
});

test('1444: krishScript turns him on them (the other side of the quest): the shared order, and no calm', async (t) => {
  const { w, a } = await cave(t);
  setFight(a, KRISH, 'krishScript', 90);
  await until(() => orders(w, 'aisetting').length === 1, 'ordered');
  assert.deepEqual(calms(w), {});
});
