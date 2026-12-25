// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2380, the other half: WHO HOLDS THE DEAD, THE LOOT AND THE STEP. The leader is indoors, the friend outside goes on seeing the
// leader's world and gets into a private fight. The leader stays in, comes out in the middle of it, or after it, with and without a third
// friend indoors. Whatever happens, it is counted as it was before the friend could go on following: every case here gives
// the same on the server without finding 2380.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, contentRef, settle, until, eventsOf, type Friend } from './partygroup';

const YARD = '0,0', HALL = 'Rethan Manor', BOSS = 'c:50:1', GEAR = [{ id: 'ebony_broadsword', n: 1 }];
const TABLES = { 'story-kills.json': { boss: [{ quest: 'fg_kill', index: 100, source: 't' }] } };
const refs = { [YARD]: { 'c:20:0': { id: 'front_door', ops: ['enable', 'disable'], stages: [] }, 'c:50:0': { id: 'boss', ops: ['enable', 'disable'], stages: ['tg_job:10'] } } };

type When = 'beside' | 'stays in' | 'out in the fight' | 'out after the kill';
/** Letters of names. `dead` / `loot` / `step`: whose record has him dead, who finds the sword on him, whose quest says 100. `lies`: for whom he is dead in the world they see. */
async function play(t: test.TestContext, when: When, third: boolean) {
  const w = await groupWorld(t, {}, refs, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), all: Friend[] = [a, b];
  if (third) all.push(await w.join('Cyra'));
  b.c.sendEvent('ObjectEnabled', { ref: contentRef(20), cellKey: YARD, enabled: false, script: 'Strong1_Complete' });
  await settle(250);
  w.party(a, ...all.slice(1));
  for (const f of all) f.c.sendEvent('JournalEntry', { questId: 'fg_kill', index: 10 });
  await settle(600);
  const inside = all.filter((f) => f !== b);
  // Longer than Quests.LEFT_MS: whoever left the yard within the last five seconds still counts as beside them for a step (finding 2202).
  if (when !== 'beside') { for (const f of inside) await w.walk(f, HALL); await settle(5500); }
  for (const f of all) w.awake(f);
  w.blow(b, 50, 'boss');
  await until(() => w.server.forks.all().length === 1, 'the fight');
  await settle(500);
  const comeOut = async (): Promise<void> => { for (const f of inside) await w.walk(f, YARD); await settle(2500); };
  if (when === 'out in the fight') await comeOut();
  assert.equal(w.server.forks.all().length, 1, 'one fight, and it goes on');
  for (const f of all) w.awake(f);
  const phase = w.server.forks.all()[0]!.phase;
  w.copyDies(phase, 50, b, 'boss');
  await w.peer.waitEvent('ContainerSeedAsk');
  w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: YARD, vphase: phase, contents: GEAR });
  await settle(300);
  b.c.sendEvent('JournalEntry', { questId: 'fg_kill', index: 100 });
  await settle(800);
  if (when === 'out after the kill') await comeOut();
  const opened = async (f: Friend): Promise<boolean> => {
    f.c.inbox.events.length = 0;
    f.c.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: YARD, contents: [] });
    await settle(300);
    return ((eventsOf(f.c, 'ContainerState').pop()?.['items'] as { id: string }[] | undefined) ?? []).some((i) => i.id === 'ebony_broadsword');
  };
  const W = w.server.world as unknown as { viewerFacts(c: string, k: string): Record<string, { t: string }> | undefined };
  const who = async (is: (f: Friend) => boolean | Promise<boolean>): Promise<string> => { let s = ''; for (const f of all) if (await is(f)) s += f.name[0]; return s; };
  const doc = (f: Friend) => w.server.playerStore.getCached(f.charId);
  const r = {
    dead: await who((f) => doc(f)?.facts?.[YARD]?.[BOSS]?.t === 'dead'),
    lies: await who((f) => { const p = w.server.partyPhase.anchorCharOf(f.me) ?? f.charId; return W.viewerFacts(p, YARD)?.[BOSS]?.t === 'dead'; }),
    loot: await who((f) => f.me.cellKey === YARD ? opened(f) : false),
    step: await who((f) => doc(f)?.journal?.['fg_kill'] === 100),
    fights: w.server.forks.all().length,
  };
  return r;
}

for (const third of [false, true]) for (const when of ['beside', 'stays in', 'out in the fight', 'out after the kill'] as const) {
  test(`finding 2380: the friend's private fight, the leader ${when === 'beside' ? 'beside them' : when}${third ? ', a third friend with the leader' : ''}`, async (t) => {
    const r = await play(t, when, third), all = third ? 'ABC' : 'AB';
    // The leader is there at the death: everybody's. Still indoors: the friend's alone, as at any house a leader goes into.
    const shared = when === 'beside' || when === 'out in the fight';
    assert.equal(r.dead, shared ? all : 'B', 'whose record has him dead');
    assert.equal(r.step, shared ? all : 'B', 'whose quest goes on');
    assert.equal(r.fights, 0);
    // Out after the kill: the friend follows the leader again, for whom he lives. Their own record keeps him dead (findings 1140, 1180).
    assert.equal(r.lies, shared ? all : when === 'stays in' ? 'B' : '', 'who sees him dead');
    assert.equal(r.loot, shared ? all : when === 'stays in' ? 'B' : '', 'who may open the body');
  });
}

for (const inside of [false, true]) test(`finding 2380: a step the friend's talk brings, the leader ${inside ? 'indoors' : 'beside them'}`, async (t) => {
  const w = await groupWorld(t, {}, refs, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  b.c.sendEvent('ObjectEnabled', { ref: contentRef(20), cellKey: YARD, enabled: false, script: 'Strong1_Complete' });
  await settle(250);
  w.party(a, b);
  for (const f of [a, b]) f.c.sendEvent('JournalEntry', { questId: 'q_talk', index: 10 });
  await settle(600);
  if (inside) { await w.walk(a, HALL); await settle(5500); } // longer than Quests.LEFT_MS, as above
  for (const f of [a, b]) w.awake(f);
  b.c.sendEvent('JournalEntry', { questId: 'q_talk', index: 20, actorRefId: 'boss' });
  await settle(600);
  const step = (f: Friend) => w.server.playerStore.getCached(f.charId)?.journal?.['q_talk'];
  assert.equal(step(b), 20);
  assert.equal(step(a), inside ? 10 : 20, 'the leader has it when they are there, as at any house');
});
