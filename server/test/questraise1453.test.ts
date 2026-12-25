// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1453: SetFight 100, SAID ONCE BY A QUEST'S SCRIPT, IS A FIGHT WITH ITS PLAYER. Almalexia in the Clockwork City
// stands there by each character's own quest, on the one body of the sim peer: raised for good, it struck the next player in
// her speech, their controls held. And the Talos traitors of Gnisis, private copies, stood calm after one had left them.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { contentRef, eventsOf, groupWorld, settle, until, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const ALMA = 'c:50:1', FAR = '6,6';
const script = (carriers: string[], journalRead: string[] = []) => ({ run: 'client', why: ['reads-player'], attachedTo: carriers, analysis: { journalRead, refWrites: ['setfight'] } });
const clan = Array.from({ length: 12 }, (_, i) => `vampire ${i}`);
const world = (t: TestContext): Promise<GroupWorld> => groupWorld(t, { sharing: { scriptClasses: true } }, { [CELL]: {
  'c:50:0': { id: 'almalexia_warrior', ops: ['disable', 'enable'], stages: [] },
  'c:51:0': { id: 'oritius maro', ops: ['startcombat'], stages: ['il_talostreason:20'] },
  'c:53:0': { id: 'vampire 1', ops: ['startcombat'], stages: ['va_vampcult:90'] },
} }, { 'script-classes.json': { sotha_alma: script(['almalexia_warrior'], ['tr_sothasil']), talostraitorscript: script(['oritius maro', 'arius rulician']),
  sothaimperfect: script(['imperfect']), vampire_aundae: script(clan, ['va_vamphunter']) } });
const raise = (f: Friend, n: number, by: string) =>
  f.c.sendEvent('ScriptEffect', { ref: contentRef(n), cellKey: CELL, kind: 'aisetting', args: { op: 'set', setting: 'fight', value: 100, order: true }, script: by });
const orders = (w: GroupWorld, n: number, kind: string) => eventsOf(w.peer, 'ScriptOrder')
  .filter((e) => e['kind'] === kind && (e['ref'] as { __refnum: { index: number } }).__refnum.index === n);
const kept = (w: GroupWorld, f: Friend) => Object.keys(w.server.playerStore.getCached(f.charId)?.calledOut ?? {});
const stage = (w: GroupWorld, f: Friend, n: number) => w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})['tr_sothasil'] = n; });
function shown(w: GroupWorld, ...all: Friend[]): void {
  for (const f of all) { stage(w, f, 60); w.server.phaseFacts.set(f.charId, CELL, ALMA, { t: 'enabled' }); }
}

test('finding 1453: Almalexia fights the player whose speech is over, and the body everybody shares is not raised', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  shown(w, a, b); // two strangers, both on the quest
  await settle(300);
  raise(a, 50, 'sotha_alma');
  stage(w, a, 70); // the script's Journal, beside it
  await until(() => orders(w, 50, 'combat').length === 1, 'the fight');
  assert.equal(orders(w, 50, 'combat')[0]!['by'], a.id);
  assert.equal(orders(w, 50, 'aisetting').length, 0, 'the next player finds her as the game made her');
  await settle(2_300);
  await w.walk(a, FAR); // they fall, and wake at the city's first hall
  await settle(2_300);
  assert.equal(orders(w, 50, 'combat').length, 1);
  await w.walk(a, CELL);
  await until(() => orders(w, 50, 'combat').length === 2, 'she fights them again');
  assert.equal(orders(w, 50, 'combat')[1]!['by'], a.id, 'and never the stranger');
});

test('finding 1453: a friend who sees her too is in the fight', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis'), c = await w.join('Cyra'), s = await w.join('Dorn');
  w.party(a, c);
  shown(w, a, c, s);
  await settle(300);
  raise(a, 50, 'sotha_alma');
  await until(() => orders(w, 50, 'combat').length === 2, 'both');
  assert.deepEqual(orders(w, 50, 'combat').map((e) => e['by']).sort(), [a.id, c.id].sort());
});

test('finding 1453: a private copy raised by its own script fights again after a return; a clan is not remembered', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis');
  raise(a, 51, 'talostraitorscript');
  await until(() => orders(w, 51, 'aisetting').length === 1, 'the raise');
  assert.equal(typeof orders(w, 51, 'aisetting')[0]!['vphase'], 'string', 'on their own copy');
  assert.deepEqual(kept(w, a), ['c:51:1']);
  raise(a, 53, 'vampire_aundae');
  raise(a, 52, 'sothaimperfect');
  await until(() => orders(w, 52, 'aisetting').length === 1 && orders(w, 53, 'aisetting').length === 1, 'the others, as before');
  assert.deepEqual(kept(w, a), ['c:51:1']);
  await w.walk(a, FAR);
  await until(() => w.server.forks.size === 0, 'the copies go with them');
  await settle(2_300);
  await w.walk(a, CELL);
  await until(() => orders(w, 51, 'combat').length === 1, 'he fights them again');
});
