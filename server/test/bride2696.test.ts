// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2696 (OT3-3734): THE BRIDE DIES ON THE ROAD. Falura Llervu (B3_ZainabBride, the main quest), Nartise Arobar (HR_ArobarKidnap) and
// Frelene Acques (HR_Stronghold) walk with the player, the original has no line for their death, and here is no saved game to load. They stand again after
// two game hours, for whoever is on that step and did not kill them. The last tests are staff's way (docs/PLAYTEST-OPS.md) for a death the server does not mend.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { Player } from '../src/core/players';
import { loadConfig } from '../src/config';
import { onLog } from '../src/log';
import { setFact } from '../src/phase/facts';
import { COMEBACKS, ownHand, rises, type Tale } from '../src/phase/comeback';
import { until } from './partygroup';
import { tmpDataDir } from './helpers';
import { CELL, K, R, evs, questWorld, settle } from './questmpworld';

const row = (who: string) => COMEBACKS.find((r) => r.who === who)!;
const FALURA = row('falura llervu'), NARTISE = row('nartise arobar'), FRELENE = row('frelene acques');
const BRIDE = 'b3_zainabbride', NPC = 72, X = K(NPC);

/** Her in a cell the test's simulator holds, and Ada at `stage` of her quest. */
async function road(t: TestContext, stage: number, o: { who?: string; quest?: string; rules?: Record<string, unknown>; tables?: Record<string, unknown>; again?: { dataDir: string; peerName: string } } = {}) {
  const who = o.who ?? FALURA.who, quest = o.quest ?? BRIDE;
  const w = await questWorld(t, { [NPC]: who }, { ...o.again, config: o.rules ? { rules: o.rules } : {},
    tables: { 'phase-refs.json': { [CELL]: { [`c:${NPC}:0`]: { id: who, stages: [`${quest}:20`, `${quest}:45`], ops: ['aifollow', 'enable'] } } }, ...o.tables } });
  const a = await w.join('Ada', o.again !== undefined);
  const doc = (p = a) => w.server.playerStore.getCached(p.charId)!;
  if (!o.again) w.server.playerStore.update(a.charId, (d) => { (d.journal ??= {})[quest] = stage; }, 'soon');
  let no = 0;
  const phase = () => w.server.world.playerPhaseKey!(a.charId, CELL);
  return { w, a, doc, fact: (p = a) => w.fact(p, NPC), said: () => JSON.stringify([doc().facts, doc().respawnDue, doc().escortWaits, doc().fell, doc().journal]),
    walks: async () => { assert.equal(w.server.world.onEscortOrder?.(w.server.roster.get(a.id)!, CELL, CELL, X), 'forked'); await settle(300); },
    fights: async (whom: Record<string, unknown>) => { w.peer.sendEvent('ActorAI', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase: phase(), combat: false, ...whom } as never); await settle(200); },
    /** The simulator: she fell; no `hitters`: a beast. */
    falls: async (...hitters: number[]) => {
      const p = phase();
      assert.ok(p, 'a copy of her own');
      w.peer.sendEvent('ActorDeath', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase: p, deathNo: ++no, killedRecordId: who, ...(hitters.length ? { hitters } : {}) });
      await until(() => w.fact(a, NPC)?.t === 'dead', `she is dead for them: ${JSON.stringify(doc().facts)}`);
      await settle(2600);
    },
    hours: async (n: number) => { w.server.api.world.advanceTime(n); await settle(2600); } };
}

for (const [r, quest, stage, comes] of [[FALURA, BRIDE, 45, false], [NARTISE, 'hr_arobarkidnap', 50, false], [FRELENE, 'hr_stronghold', 141, true]] as const) {
  test(`${r.who} falls on the way, by a beast: after two hours she is there again${comes ? ' and comes along' : ', to be asked anew'}`, async (t) => {
    const g = await road(t, stage, { who: r.who, quest });
    await g.walks();
    await g.falls();
    await g.hours(1.8);
    assert.equal(g.fact()?.t, 'dead', `not before the two hours: ${g.said()}`);
    await g.hours(0.3);
    await until(() => g.fact() !== undefined && g.fact()!.t !== 'dead', `she is back, and shown as her quest had her: ${g.said()}`, 20_000);
    await settle(2600);
    assert.equal(g.doc().escortWaits?.[X] !== undefined, comes, g.said());
    if (!comes) assert.deepEqual(g.fact(), { t: 'enabled' }, 'at home, and nobody is with her');
    assert.equal(g.doc().journal?.[quest], stage);
    assert.deepEqual(evs(g.a.c, 'JournalEntry').filter((e) => e['questId'] === quest), [], 'no stage is touched');
  });
}

test('a friend who only came along, and a stranger: she is not dead for them, nothing rises, she is as hidden as before', async (t) => {
  const g = await road(t, 45), b = await g.w.join('Bea'), s = await g.w.join('Sten');
  await g.w.party(g.a, b);
  g.w.server.roster.get(b.id)!.lastInputAt = Date.now(); // at the keyboard: only then they walk along
  await g.walks();
  assert.ok(g.doc(b).escortGuests?.[X], `Bea set out with them: ${JSON.stringify(g.doc(b))}`);
  await g.falls();
  await g.hours(2.1);
  await until(() => g.fact()?.t === 'enabled', `back for Ada: ${g.said()}`, 20_000);
  b.c.sendCellChange('40,40', 40 * 8192 + 4096, 40 * 8192 + 4096, 0); // while she stands there she sees the body
  await until(() => g.fact(b) === undefined, `not dead for Bea: ${JSON.stringify(g.doc(b).facts)}`, 20_000);
  for (const p of [b, s]) {
    assert.equal(g.fact(p), undefined, `${p.name}: ${JSON.stringify(g.doc(p).facts)}`);
    assert.deepEqual([g.doc(p).respawnDue, g.doc(p).escortWaits], [undefined, undefined], p.name);
  }
});

test('struck down by the player: she stays dead for them, as in the original', async (t) => {
  const g = await road(t, 45);
  assert.equal(await g.w.blow(g.a, NPC), 'forked');
  await g.falls(g.a.id);
  assert.deepEqual(g.doc().fell, { [FALURA.who]: 'own' }, g.said());
  await g.hours(5);
  assert.equal(g.fact()?.t, 'dead', g.said());
  assert.equal(g.doc().respawnDue?.[X], undefined, 'and no hours run');
});

test('a friend beside the leader, for whom she had died before: the leader\'s death says nothing about theirs', async (t) => {
  const g = await road(t, 45), b = await g.w.join('Bea');
  const store = g.w.server.playerStore, die = (hitters: number[], player?: number) => g.w.server.world.onKill!({ recordId: FALURA.who, cellKey: CELL, refKey: X, witnesses: [g.a.id, b.id], holders: [g.a.id, b.id],
    ...(hitters.length ? { hitters } : {}), fights: { on: player !== undefined, ...(player !== undefined ? { player } : {}) } });
  store.update(g.a.charId, (d) => { delete d.fell; });
  assert.ok(setFact(store, b.charId, CELL, X, { t: 'dead' }));
  for (const word of ['own', 'other', undefined] as const) {
    store.update(b.charId, (d) => { if (word) d.fell = { [FALURA.who]: word }; else delete d.fell; });
    die([]);
    assert.equal(g.doc(b).fell?.[FALURA.who], word, 'a beast had the leader\'s');
    die([b.id], b.id);
    assert.equal(g.doc(b).fell?.[FALURA.who], word, 'they struck the leader\'s down');
    assert.equal(g.doc().fell?.[FALURA.who], 'other', `and the leader has a word of it: ${g.said()}`);
  }
});

test('a blow of theirs went astray while she fought a beast on the way: she rises', async (t) => {
  const g = await road(t, 45);
  await g.walks();
  await g.fights({ foeRef: R(90) });
  await g.falls(g.a.id);
  assert.deepEqual(g.doc().fell, { [FALURA.who]: 'other' }, g.said());
  await g.hours(2.1);
  await until(() => g.fact()?.t === 'enabled', `back: ${g.said()}`, 20_000);
});

test('dead since before this build, and two restarts: the hours run on, she rises once, one line says so without a name; a new death is a new one', async (t) => {
  const risen: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (e.event === 'comeback.risen') risen.push(e); }));
  const told = () => risen.map(({ ts: _, level: _l, event: _e, ...rest }) => rest);
  let n = 0;
  const restart = async (g: Awaited<ReturnType<typeof road>>) => {
    g.a.c.close(); g.w.peer.close();
    await g.w.close();
    return road(t, 45, { again: { dataDir: g.w.dataDir, peerName: `simpeer-${++n}` } });
  };
  const old = await road(t, 45, { rules: { secondTry: false } });
  assert.ok(setFact(old.w.server.playerStore, old.a.charId, CELL, X, { t: 'dead' }), 'as an older build left it: no word of whose hand');
  assert.equal(old.doc().fell, undefined);
  let g = await restart(old);
  await until(() => g.doc().respawnDue?.[X] !== undefined, `the server's next pass notes the hour: ${g.said()}`); // the two hours run from here
  await g.hours(1.2);
  assert.equal(g.fact()?.t, 'dead', `the record is as it was until she stands: ${g.said()}`);
  assert.ok(g.doc().respawnDue?.[X], `only the hour is noted: ${g.said()}`);
  assert.deepEqual(told(), []);
  g = await restart(g);
  await settle(2600);
  assert.equal(g.fact()?.t, 'dead', `the restart took nothing: ${g.said()}`);
  await g.hours(1);
  await until(() => g.fact()?.t === 'enabled', `after the two hours in all: ${g.said()}`, 20_000);
  assert.deepEqual(told(), [{ who: FALURA.who, older: true }]);
  assert.deepEqual([g.doc().respawnDue, g.doc().fell], [undefined, undefined], g.said());
  await g.hours(5);
  g = await restart(g);
  await g.hours(5);
  assert.deepEqual(g.fact(), { t: 'enabled' }, g.said());
  assert.equal(told().length, 1, 'once');
  await g.walks();
  await g.falls();
  await g.hours(2.1);
  await until(() => g.fact()?.t === 'enabled', `she fell again and is back again: ${g.said()}`, 20_000);
  assert.deepEqual(told(), [{ who: FALURA.who, older: true }, { who: FALURA.who, older: false }]);
});

test('past her step, and before it, nobody rises', async (t) => {
  const g = await road(t, 47);
  await g.walks();
  await g.falls();
  await g.hours(5);
  assert.equal(g.fact()?.t, 'dead', g.said());
});

test('on which steps, and not for whoever killed her; whose hand it was', () => {
  const tale = (at: Record<string, number>, slain: string[] = []): Tale => ({ at: (q: string) => at[q] ?? 0, global: () => 0, dead: () => false, slain: (id: string) => slain.includes(id) }) as unknown as Tale;
  assert.deepEqual([0, 19, 20, 22, 40, 45, 46, 47, 50].filter((n) => rises(FALURA, tale({ [BRIDE]: n }))), [20, 22, 40, 45, 46]);
  assert.deepEqual([0, 10, 50, 69, 70, 100].filter((n) => rises(NARTISE, tale({ hr_arobarkidnap: n }))), [10, 50, 69]);
  assert.deepEqual([0, 110, 130, 141, 144, 145].filter((n) => rises(FRELENE, tale({ hr_stronghold: n }))), [130, 141]);
  assert.equal(rises(FALURA, tale({ [BRIDE]: 45 }, [FALURA.who])), false);
  const calm = { struck: true, fightsThem: false, fights: false, walks: false };
  assert.equal(ownHand(calm), true, 'she stood in peace');
  assert.equal(ownHand({ ...calm, fights: true, fightsThem: true, walks: true }), true, 'they went on striking until she fought them');
  assert.equal(ownHand({ ...calm, walks: true }), false, 'the game forgives whoever walks with somebody three blows');
  assert.equal(loadConfig(tmpDataDir()).rules.secondTry, true, 'on by default');
});

// The way for staff in docs/PLAYTEST-OPS.md, step by step. `before`: the stage at which the giver says the line again that shows her (without: they say it at any stage
// she can have died at). `after`: the stage the player is put to then.
for (const w of [
  { r: FALURA, quest: BRIDE, at: 45, shows: [20, 22], before: 5, line: 22, giver: 'nerevarine', after: 45 },
  { r: NARTISE, quest: 'hr_arobarkidnap', at: 50, shows: [10], line: 10, giver: 'greeting 5' },
  { r: FRELENE, quest: 'hr_stronghold', at: 141, shows: [130], line: 130, giver: 'hire guards', after: 130 },
] as { r: typeof FALURA; quest: string; at: number; shows: number[]; before?: number; line: number; giver: string; after?: number }[]) {
  test(`staff, where the server does not raise ${w.r.who}: the saved death is cleared, the player hears the line again that shows her, and she stands there for them only`, async (t) => {
    const g = await road(t, w.at, { who: w.r.who, quest: w.quest, rules: { secondTry: false }, tables: {
      'phase-refs.json': { [CELL]: { [`c:${NPC}:0`]: { id: w.r.who, stages: [...new Set([...w.shows, w.at])].map((n) => `${w.quest}:${n}`), ops: ['aifollow', 'enable'] } } },
      'phase-ref-effects.json': { stages: Object.fromEntries(w.shows.map((n) => [`${w.quest}:${n}`, [{ op: 'enable', target: w.r.who, source: `info:${w.giver}:1`, site: `info:${w.giver}:1:2` }]])) },
      'phase-quests.json': { [w.quest]: { name: w.quest, stages: [5, ...w.shows, w.at, 200] } } } });
    const shows = async (p: { c: typeof g.a.c }) => { p.c.sendEvent('ObjectEnabled', { ref: R(NPC), cellKey: CELL, enabled: true, script: `@dialogue:${w.giver}` }); await settle(300); };
    g.w.peer.sendEvent('ObjectEnabled', { ref: R(NPC), cellKey: CELL, enabled: false, script: 'Startup' }); // as the original begins: hidden
    await settle(300);
    await shows(g.a);
    assert.deepEqual(g.fact(), { t: 'enabled' }, `shown the first time: ${g.said()}`);
    await g.walks();
    await g.falls();
    await g.hours(5);
    assert.equal(g.fact()?.t, 'dead', `with the switch off she stays dead: ${g.said()}`);
    await g.w.server.playerStore.flushKey(g.a.charId);
    g.a.c.close();
    await until(() => !g.w.server.roster.inWorld().some((p) => p.name === 'Ada'), 'gone');
    await settle(300);
    const a = await g.w.join('Ada', true), b = await g.w.join('Bea');
    assert.equal(g.fact(a)?.t, 'dead', 'the death was saved');
    await until(() => g.w.server.roster.get(a.id)?.journalSyncAt !== undefined, 'the server has sent them their journal');
    const staff = { id: -5, name: 'Staff', accountKey: 'staff', rank: 2 } as Player;
    const quest = (stage: number, ...more: string[]) => g.w.server.admin.exec(staff, 'quest', ['set', 'Ada', w.quest, String(stage), ...more, 'live']);
    const cleared = await g.w.server.admin.exec(staff, 'facts', ['Ada', 'clear', CELL, X, '--', 'she', 'died', 'on', 'the', 'road']);
    assert.equal(g.fact(a), undefined, `no longer dead, but hidden, as before the line: ${cleared}`);
    const set = await quest(w.at, 'effects');
    assert.equal(g.fact(a), undefined, `the stage alone does not show her: ${set}`); // quest-effects.ts undoes a recorded hide only: hence the line
    if (w.before !== undefined) { await quest(w.before); assert.equal(g.doc(a).journal?.[w.quest], w.before); }
    a.c.sendEvent('JournalEntry', { questId: w.quest, index: w.line });
    await shows(a);
    assert.deepEqual(g.fact(a), { t: 'enabled' }, `the line shows her: ${JSON.stringify(g.doc(a).facts)}`);
    const back = w.after !== undefined ? await quest(w.after) : '';
    assert.deepEqual(g.fact(a), { t: 'enabled' }, `and she stays: ${back}`);
    assert.equal(g.doc(a).journal?.[w.quest], w.after ?? w.at);
    assert.ok(g.w.server.roster.get(a.id)?.inWorld, 'no disconnect');
    assert.equal(g.fact(b), undefined, `not for Bea: ${JSON.stringify(g.doc(b).facts)}`);
  });
}
