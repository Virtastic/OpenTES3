// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1389: an item somebody handed over in talk is not on their body: Sigvatr gives Pinetear, is killed, and a
// second one was paid; Kolfinna's last line asks for exactly one. The one who had it from them, in any way it went since,
// gets no other; who never had it gets theirs from the body, once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { tmpDataDir } from './helpers';
import { GROUP_CELL, contentRef, groupWorld, settle, until, eventsOf, type Friend, type GroupWorld } from './partygroup';
// @ts-expect-error -- an untyped .mjs tool
import { handOversOf } from '../tools/dialogue-fights.mjs';

const GEM = 'ingred_emerald_pinetear', WHO = 'sigvatr the strong', GOLD = 'gold_001';
const tables = {
  'content-table.json': { storyActors: {}, questCarriers: { [WHO]: [GEM] }, handsOver: { [WHO]: { [GEM]: ['retribution:50'] } } },
  'phase-quests.json': { retribution: { name: 'R', stages: [30, 50, 100], items: { 50: { [GEM]: 1 } } } },
  'phase-ref-effects.json': { stages: {}, writers: { 'retribution:50': ['info:1'] } },
};
const doc = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)!;
const paid = (f: Friend) => eventsOf(f.c, 'AdminGive').filter((e) => e['recordId'] === GEM).length;
const stage = (f: Friend, index: number, more: Record<string, boolean> = {}) => f.c.sendEvent('JournalEntry', { questId: 'retribution', index, ...more });
const pack = (f: Friend, gems: number) => f.c.sendEvent('PlayerInventory', { items: [{ id: GOLD, n: 40 }, ...(gems ? [{ id: GEM, n: gems }] : [])] });
async function world(t: test.TestContext, content: Record<string, unknown> = {}) {
  const w = await groupWorld(t, {}, undefined, { ...tables, 'content-table.json': { ...tables['content-table.json'], ...content } });
  const a = await w.join('Avis');
  pack(a, 0); stage(a, 30);
  await until(() => doc(w, a).journal?.['retribution'] === 30 && doc(w, a).inventory?.length === 1, 'on the quest');
  return { w, a };
}
/** Kills him in a fight of `f`'s own; returns when what is on the body was dealt with. */
async function kill(w: GroupWorld, f: Friend) {
  w.blow(f, 50, WHO);
  await until(() => w.server.forks.all().length === 1, 'the fight');
  w.copyDies(w.server.forks.all()[0]!.phase, 50, f, WHO);
  await until(() => (doc(w, f).questLoot ?? []).some((k) => k.startsWith(`${GROUP_CELL}|`) && k.endsWith(`|${GEM}`)), 'the body is dealt with');
  await new Promise((r) => setTimeout(r, 200)); // what was sent has come
}

test('1389: handed over, then killed: no second one', async (t) => {
  const { w, a } = await world(t);
  stage(a, 50); pack(a, 1);
  await until(() => doc(w, a).inventory?.length === 2, 'the gem is declared');
  await kill(w, a);
  assert.equal(paid(a), 0);
});

test('1389: ...nor when it was used up, sold or handed in since', async (t) => {
  const { w, a } = await world(t);
  stage(a, 50); pack(a, 1);
  await until(() => doc(w, a).inventory?.length === 2, 'the gem is declared');
  pack(a, 0);
  await until(() => doc(w, a).inventory?.length === 1, 'and gone');
  await kill(w, a);
  assert.equal(paid(a), 0);
});

test('1389: ...nor when the stage came from a page that had closed', async (t) => {
  const { w, a } = await world(t);
  stage(a, 50, { stored: true });
  await until(() => doc(w, a).journal?.['retribution'] === 50, 'the stage');
  await kill(w, a);
  assert.equal(paid(a), 0);
});

test('1389: ...however the page spells the quest', async (t) => {
  const { w, a } = await world(t);
  a.c.sendEvent('JournalEntry', { questId: 'ReTribution', index: 50 }); pack(a, 0);
  await until(() => doc(w, a).journal?.['ReTribution'] === 50, 'the stage');
  await kill(w, a);
  assert.equal(paid(a), 0);
});

test('1389: killed without the talk: paid, once', async (t) => {
  const { w, a } = await world(t);
  await kill(w, a);
  await until(() => paid(a) === 1, 'the gem of the body');
  assert.equal(paid(a), 1);
});

test('1389: a friend credited with the talk has theirs from it and none from the body', async (t) => {
  const { w, a } = await world(t);
  const b = await w.join('Brannoc');
  pack(b, 0); stage(b, 30);
  await until(() => doc(w, b).journal?.['retribution'] === 30, 'the friend is on it too');
  w.party(a, b); w.awake(a); w.awake(b);
  stage(a, 50);
  await until(() => paid(b) === 1, 'the friend is given the gem of the talk');
  await kill(w, b);
  assert.equal(paid(b), 1);
});

test('1389: a line that can take it back, or a pair with no stage: what the pack holds decides', async (t) => {
  const { w, a } = await world(t, { handsOver: { [WHO]: { [GEM]: [] } } });
  stage(a, 50); pack(a, 1);
  await until(() => doc(w, a).inventory?.length === 2, 'the gem is declared');
  pack(a, 0); // given back to him
  await until(() => doc(w, a).inventory?.length === 1, 'given back');
  await kill(w, a);
  await until(() => paid(a) === 1, 'it was on his body');
});

// The second part: a stage that is written without the item too, or a thing that can go back, says nothing. The line's own report does.
const REFS = { [GROUP_CELL]: { 'c:50:0': { id: WHO } } }; // in the tables' own order of the files: c:50:1 here
async function talking(t: test.TestContext) {
  const w = await groupWorld(t, {}, REFS, { ...tables, 'content-table.json': { ...tables['content-table.json'], handsOver: { [WHO]: { [GEM]: [] } } } });
  const a = await w.join('Avis');
  pack(a, 0);
  await until(() => doc(w, a).inventory?.length === 1, 'the pack');
  const talk = async (want: boolean): Promise<void> => {
    a.c.sendEvent('DialogueLock', { ref: contentRef(50), cellKey: GROUP_CELL, want });
    await until(() => w.server.quests.isDialogueHolder('c:50:1', a.id) || !want, 'they talk');
  };
  const line = async (): Promise<void> => {
    await talk(true);
    a.c.sendEvent('PlayerItemAcquired', { id: GEM, n: 1, script: true });
    pack(a, 1);
    await until(() => doc(w, a).inventory?.length === 2, 'the gem is declared');
  };
  return { w, a, talk, line };
}
const noted = (w: GroupWorld, f: Friend): boolean => (doc(w, f).questLoot ?? []).includes(`talk|${WHO}|${GEM}`);

test('1389: a line gave it, and it was sold elsewhere: none from the body', async (t) => {
  const { w, a, talk, line } = await talking(t);
  await line();
  assert.equal(noted(w, a), true);
  a.me.lastTalkKey = 'c:51:1'; // with somebody else now
  pack(a, 0);
  await until(() => doc(w, a).inventory?.length === 1, 'sold');
  assert.equal(noted(w, a), true);
  await talk(false);
  await kill(w, a);
  assert.equal(paid(a), 0);
});

test('1389: a line gave it, and they gave it back to him: it is on his body', async (t) => {
  const { w, a, talk, line } = await talking(t);
  await line();
  pack(a, 0);
  await until(() => doc(w, a).inventory?.length === 1, 'given back');
  assert.equal(noted(w, a), false);
  await talk(false);
  await kill(w, a);
  await until(() => paid(a) === 1, 'it was on his body');
});

test('1389: a report from no talk, or from a talk with somebody else, is no note', async (t) => {
  const { w, a, talk } = await talking(t);
  a.c.sendEvent('PlayerItemAcquired', { id: GEM, n: 1, script: true });
  pack(a, 1);
  await until(() => doc(w, a).inventory?.length === 2, 'the gem is declared');
  assert.equal(noted(w, a), false);
  await talk(true);
  pack(a, 0);
  await until(() => doc(w, a).inventory?.length === 1, 'gone');
  assert.equal(noted(w, a), false);
});

test('1389: a body that lies there for everybody: not for who had it in talk, but for the friend beside them', async (t) => {
  const w = await groupWorld(t, {}, undefined, { ...tables, 'story-kills.json': { [WHO]: [{ quest: 'retribution', index: 100 }] } }); // a death that counts for its killers
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  pack(b, 0); stage(a, 30); stage(a, 50); pack(a, 0);
  await until(() => doc(w, a).journal?.['retribution'] === 50 && doc(w, b).inventory?.length === 1, 'the talk');
  w.peer.sendEvent('ActorDeath', { ref: contentRef(50), cellKey: GROUP_CELL, epoch: w.epoch, deathNo: 1, killedRecordId: WHO, hitters: [a.id, b.id], x: 4100, y: 4096, z: 0, rotZ: 0 });
  w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: GROUP_CELL, contents: [{ id: GEM, n: 1 }, { id: GOLD, n: 5 }] });
  await settle(300);
  const open = async (f: Friend): Promise<string[]> => {
    const n = eventsOf(f.c, 'ContainerState').length;
    f.c.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: GROUP_CELL, contents: [] });
    await until(() => eventsOf(f.c, 'ContainerState').length > n, 'the body is open');
    return (eventsOf(f.c, 'ContainerState').at(-1)!['items'] as { id: string }[]).map((i) => i.id).sort();
  };
  assert.deepEqual(await open(a), [GOLD]);
  assert.deepEqual(await open(b), [GOLD, GEM].sort());
});

test('1389: the lines: taken from the speaker and given to the player, with the stages they write', () => {
  const line = '"sigvatr the strong"->removeitem "ingred_emerald_pinetear" 1 \r\nPlayer->AddItem "ingred_emerald_pinetear" 1\r\nJournal "BM_Retribution" 50\r\nGoodbye';
  assert.deepEqual(handOversOf(line, WHO), { over: [[WHO, GEM, ['bm_retribution:50']]], back: [] });
  assert.deepEqual(handOversOf('RemoveItem "ring_x", 1\nplayer->additem ring_x 1', 'brallion'), { over: [['brallion', 'ring_x', []]], back: [] });
  // Trebonius gives a potion and keeps his own: his body has one.
  assert.deepEqual(handOversOf('Player->AddItem "p_cure_common_unique" 1\nJournal MS_Apologies 10', 'trebonius artorius'), { over: [], back: [] });
  assert.deepEqual(handOversOf('Player->RemoveItem "bk_code" 1\nAddItem "bk_code" 1', 'sottilde'), { over: [], back: [['sottilde', 'bk_code']] });
  assert.deepEqual(handOversOf(';RemoveItem ring_x 1\nPlayer->AddItem ring_x 1', 'brallion'), { over: [], back: [] });
});

test('1389: on the retail files: 44 people; Sottilde may have hers back', { skip: MW === undefined }, () => {
  const out = join(tmpDataDir(), 'content-table.json');
  execFileSync(process.execPath, [join(import.meta.dirname, '..', 'tools', 'gen-content-table.mjs'), '--out', out,
    ...['Morrowind', 'Tribunal', 'Bloodmoon'].map((f) => join(MW!, `${f}.esm`))], { stdio: 'ignore' });
  const { handsOver } = JSON.parse(readFileSync(out, 'utf8')) as { handsOver: Record<string, Record<string, string[]>> };
  assert.equal(Object.keys(handsOver).length, 44);
  assert.deepEqual(handsOver[WHO], { [GEM]: ['bm_retribution:50'] });
  assert.deepEqual(handsOver['sottilde'], { bk_sottildescodebook: [] });
  assert.deepEqual(handsOver['brallion'], { exquisite_ring_brallion: ['tg_ss_greedyslaver:30'] });
  assert.equal(handsOver['trebonius artorius']?.['p_cure_common_unique'], undefined);
});
