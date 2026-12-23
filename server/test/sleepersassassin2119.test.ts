// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2119: "AN ATTEMPT WAS MADE ON MY LIFE AS I TRIED TO REST" IS THE SLEEPER'S. Findings 166 and 167 keep the party's
// credit from an awake friend; the assassin's own script (db_assassinScript, OnDeath: Journal TR_DBAttack 10) ran on the
// friend's page all the same, because a party shares its kills. Real server, a scripted sim peer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, evs, questWorld, settle, type Body } from './questmpworld';

const REC = 'db_assassin1', SCRIPT = 'db_assassinscript';
let temp = 0;
const tables = (classes: boolean) => ({
  storyKills: { [REC]: [{ quest: 'tr_dbattack', index: 10, source: `script:${SCRIPT}` } as never], bandit: [{ quest: 'q', index: 10, source: 'script:banditscript' } as never] },
  tables: {
    'script-classes.json': {
      [SCRIPT]: { run: 'client', attachedTo: [REC], analysis: { onDeath: true, globalsRead: [], globalsWritten: [] } },
      banditscript: { run: 'client', attachedTo: ['bandit'], analysis: { onDeath: true, globalsRead: [], globalsWritten: [] } } },
    'phase-ref-effects.json': {}, 'phase-quests.json': { tr_dbattack: { name: 'x', stages: [10, 20, 100], dreams: [10, 20] }, q: { name: 'q', stages: [10] } } },
  config: { sharing: { scriptClasses: classes, killEffectCheck: 'observe' } },
});

for (const classes of [true, false]) test(`finding 2119: whose the assassin's death is, script classes ${classes ? 'on' : 'off'}`, async (t) => {
  const w = await questWorld(t, {}, tables(classes));
  const a = await w.join('Ada'), b = await w.join('Bo');
  await w.party(a, b);
  await settle(300);
  type Who = typeof a;
  const ask = async (p: Who, recordId: string): Promise<void> => {
    p.c.sendEvent('ObjectSpawnRequest', { recordId, cellKey: CELL, x: 4100, y: 4100, z: 0, rotZ: 0, count: 1, actor: true, tempId: ++temp });
    await settle(120);
  };
  const named = async (p: Who, recordId: string): Promise<number> => {
    const tempId = 1000 + ++temp;
    w.peer.sendEvent('ObjectSpawnRequest', { recordId, cellKey: CELL, x: 4100, y: 4100, z: 0, rotZ: 0, count: 1, actor: true, tempId, forId: p.id });
    return ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === tempId)).value as { netId: number }).netId;
  };
  /** Whose page reads the death: Ada, Bo (Cy's has no such actor). */
  const kill = async (net: number, recordId: string, by: Who[]): Promise<boolean[]> => {
    await settle(150);
    const all = [a, b], from = all.map((p) => p.c.inbox.events.length);
    for (const p of all) w.server.roster.get(p.id)!.lastActivityAt = Date.now();
    w.peer.sendEvent('ActorDeath', { net, cellKey: CELL, epoch: w.epoch, deathNo: 1, killedRecordId: recordId, killerPlayerId: by[0]!.id, hitters: by.map((p) => p.id) });
    await settle(300);
    return all.map((p, i) => {
      const since = p.c.inbox.events.slice(from[i]);
      if (classes) return since.some((e) => e.name === 'ActorOnDeath');
      return since.some((e) => e.name === 'ActorDeath' && (e.value as Body)['mute'] !== true);
    });
  };
  await ask(a, 'bandit');
  assert.deepEqual(await kill(await named(a, 'bandit'), 'bandit', [a]), [true, true], 'any other kill is the party\'s, as before');

  await ask(a, REC);
  assert.deepEqual(await kill(await named(a, REC), REC, [a, b]), [true, false], 'Ada slept; Bo was awake and helped');

  w.server.world['recentScriptSpawns'].clear(); // five seconds later
  await ask(a, REC);
  assert.deepEqual(await kill(await named(a, REC), REC, [b]), [true, false], 'Bo alone struck him: still Ada\'s');

  w.server.world['recentScriptSpawns'].clear();
  await ask(a, REC);
  await ask(b, REC);
  assert.equal(evs(w.peer, 'QuestSpawn').filter((v) => v['forId'] === b.id).length, 0, 'one body for the two of them');
  assert.deepEqual(await kill(await named(a, REC), REC, [a]), [true, true], 'both slept, and both were woken by him');

  w.server.world['recentScriptSpawns'].clear();
  await ask(b, REC);
  assert.deepEqual(await kill(await named(b, REC), REC, [a, b]), [false, true], 'the leader was awake when he came for Bo');
});

test('finding 2119: who helped to kill a friend\'s assassin is still owed their own', async (t) => {
  const w = await questWorld(t, {}, tables(true));
  const a = await w.join('Ada');
  let b = await w.join('Bo');
  await w.party(a, b);
  await settle(300);
  const come = async (p: typeof a): Promise<number> => {
    const at = { recordId: REC, cellKey: CELL, x: 4100, y: 4100, z: 0, rotZ: 0, count: 1, actor: true };
    w.server.world['recentScriptSpawns'].clear();
    p.c.sendEvent('ObjectSpawnRequest', { ...at, tempId: ++temp });
    await settle(120);
    const tempId = 1000 + ++temp;
    w.peer.sendEvent('ObjectSpawnRequest', { ...at, tempId, forId: p.id });
    return ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === tempId)).value as { netId: number }).netId;
  };
  const again = (p: typeof a): number => evs(w.peer, 'QuestSpawn').filter((v) => v['forId'] === p.id).length;
  const net = await come(a);
  for (const p of [a, b]) w.server.roster.get(p.id)!.lastActivityAt = Date.now();
  w.peer.sendEvent('ActorDeath', { net, cellKey: CELL, epoch: w.epoch, deathNo: 1, killedRecordId: REC, killerPlayerId: b.id, hitters: [a.id, b.id] });
  await settle(300);
  assert.equal(w.server.playerStore.getCached(b.charId)?.kills?.[REC], 1, 'the kill counts for Bo as well');
  a.c.sendEvent('JournalEntry', { questId: 'TR_DBAttack', index: 10 });
  w.server.social.partyLeave(w.server.roster.get(b.id)!.accountKey);
  await settle(300);
  await come(b); // Bo's own, whom he does not kill: he leaves the game
  b.c.close();
  await settle(500);
  b = await w.join('Bo', true);
  for (let i = 0; i < 3; i++) { w.server.world.sweepPrivateSpawns(); await settle(150); }
  assert.equal(again(b), 1, 'he waits where he came');
  assert.equal(again(a), 1, 'Ada\'s is over');
});
