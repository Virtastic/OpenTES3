// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2120: WHO IS SENT TO YOU SPEAKS TO YOU. Lucan Ostorius's second self is placed behind a player who did not deliver his
// weapons (lucan_ostorius: PlaceAtPC), greets by himself within 300 units (lucanScript2: ForceGreeting) and his greeting writes
// MV_ThiefTrader 90 and starts the fight. A party sees one body, so a friend's page ran the same greeting: a friend who had never met
// Lucan got stage 90, and he offers his work below 10 only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evs, questWorld, settle, type Body } from './questmpworld';

const CELL = '0,0', REC = 'lucan ostorius2';
let temp = 0;

for (const classes of [true, false]) test(`finding 2120: whose the greeting of somebody sent to a player is, script classes ${classes ? 'on' : 'off'}`, async (t) => {
  const w = await questWorld(t, {}, {
    content: { questAttacks: [[REC, REC, 'mv_thieftrader']] }, config: { sharing: { scriptClasses: classes } },
    tables: { 'script-classes.json': { lucanscript2: { run: 'client', attachedTo: [REC], analysis: { globalsRead: [], globalsWritten: [] } } } } });
  const a = await w.join('Ada');
  let b = await w.join('Bo');
  await w.party(a, b);
  await settle(300);
  type Who = typeof a;
  const at = (recordId: string) => ({ recordId, cellKey: CELL, x: 4100, y: 4100, z: 0, rotZ: 0, count: 1, actor: true });
  const ask = async (p: Who, recordId = REC): Promise<void> => { p.c.sendEvent('ObjectSpawnRequest', { ...at(recordId), tempId: ++temp }); await settle(120); };
  const named = async (p: Who, recordId = REC): Promise<number> => {
    const tempId = 1000 + ++temp;
    w.peer.sendEvent('ObjectSpawnRequest', { ...at(recordId), tempId, forId: p.id });
    const net = ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === tempId)).value as { netId: number }).netId;
    await settle(200);
    return net;
  };
  /** May this page run his greeting? After the body itself, or the page has nobody to hold. */
  const greets = (p: Who, net: number): boolean => {
    const all = p.c.inbox.events, said = all.map((e, i) => ({ i, e })).filter(({ e }) => e.name === 'ForcedGreeting' && (e.value as Body)['net'] === net);
    const placed = all.findIndex((e) => (e.name === 'ObjectPlace' && (e.value as Body)['netId'] === net)
      || (e.name === 'WorldCellState' && JSON.stringify((e.value as Body)['placed'] ?? []).includes(`"netId":${net},`)));
    assert.ok(placed >= 0, `${p.name} is shown him`);
    assert.ok(said.every(({ i }) => i > placed), `${p.name} hears of his greeting after he stands there`);
    return said.length === 0 || (said.at(-1)!.e.value as Body)['mine'] === true;
  };
  await ask(a);
  const net = await named(a);
  assert.deepEqual([greets(a, net), greets(b, net)], [true, false], 'he was sent to Ada; Bo never met him');

  w.peer.sendEvent('ActorFought', { net, cellKey: CELL, playerId: b.id, script: 'lucanscript2' });
  await settle(200);
  assert.deepEqual([greets(a, net), greets(b, net)], [true, false], 'Bo struck him first: he still has his word for Ada only');

  b.c.close();
  await settle(500);
  b = await w.join('Bo', true);
  await settle(300);
  assert.equal(greets(b, net), false, 'Bo comes back beside him');

  await ask(b); // both had left and come back: Bo's own script asks a moment after Ada's, and the one body serves both
  assert.equal(greets(b, net), true, 'he was sent to Bo as well');

  await ask(a, 'bandit');
  const other = await named(a, 'bandit');
  assert.deepEqual([greets(a, other), greets(b, other)], [true, true], 'anybody else is as before');
});
