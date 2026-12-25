// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: THE BOSSES, FOUGHT BY A PARTY OF TWO, FOUR AND SIX. For each: does everybody who fought have the kill, the right to
// its OnDeath stage and a body of their own to search; and what of the one who fell, the one who lost the connection and
// the one who came late? The rows are retail's (phase-refs.json, story-kills.json, script-classes.json), keyed to file 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TestClient } from './helpers';
import { eventsOf, groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', FAR = '9,9';
const NAMES = ['Avis', 'Bela', 'Cyra', 'Dorn', 'Edda', 'Falk'];
interface Boss { id: string; ops?: string[]; stages?: string[]; kill?: { quest: string; index: number; source: string }; script: string; journal?: string[]; onDeath?: boolean; counts?: boolean; loot: string[] }
const BOSSES: Boss[] = [
  { id: 'dagoth gares', ops: ['enable'], stages: ['a2_2_6thhouse:5'], kill: { quest: 'a2_2_6thhouse', index: 50, source: 'script:corprusonpc' }, script: 'corprusonpc', journal: ['a2_2_6thhouse'], onDeath: true, loot: ['amulet of 6th house', 'bk_a2_2_dagoth_message'] },
  { id: 'dagoth vemyn', ops: ['kill'], stages: ['c3_destroydagoth:20', 'c3_destroydagoth:50'], script: 'ashvampire', journal: ['c3_destroydagoth'], onDeath: true, loot: ['sunder', 'artifact_amulet of heartheal'] },
  { id: 'dagoth_ur_1', script: 'dagothurcreature1', onDeath: true, loot: ['gold_001'] },
  { id: 'dagoth_ur_2', ops: ['kill'], stages: ['c3_destroydagoth:20'], script: 'dagothurcreature2', loot: ['gold_001'] },
  { id: 'gaenor_b', ops: ['disable', 'enable', 'startcombat'], stages: ['ms_natural:25'], kill: { quest: 'ms_natural', index: 40, source: 'script:gaenor_bscript' }, script: 'gaenor_bscript', journal: ['ms_natural'], onDeath: true, loot: ['ebony longsword', 'amulet_gaenor'] },
  { id: 'imperfect', script: 'sothaimperfect', counts: true, loot: ['p_imperfect_elixir'] },
  { id: 'almalexia_warrior', ops: ['disable', 'enable'], stages: [], kill: { quest: 'tr_sothasil', index: 100, source: 'script:sotha_alma' }, script: 'sotha_alma', journal: ['tr_sothasil'], onDeath: true, loot: ['sword of almalexia', 'mazed_band_end'] },
  { id: 'bm_hircine_straspect', ops: ['disable', 'enable'], stages: [], kill: { quest: 'bm_wildhunt', index: 92, source: 'script:aspect1script' }, script: 'aspect1script', journal: ['bm_wildhunt'], onDeath: true, loot: ['bm_amulstr1', 'key_hircine3'] },
  { id: 'bm_udyrfrykte', ops: ['disable', 'enable'], stages: ['bm_meadhall:30'], kill: { quest: 'bm_meadhall', index: 40, source: 'script:udyrfryktedead' }, script: 'udyrfryktedead', journal: ['bm_meadhall'], onDeath: true, loot: ['bm nord leg', 'ingred_udyrfrykte_heart'] },
];

async function hall(t: test.TestContext, b: Boss, n: number): Promise<{ w: GroupWorld; all: Friend[] }> {
  const w = await groupWorld(t, { sharing: { scriptClasses: false } }, b.ops ? { [CELL]: { 'c:50:0': { id: b.id, ops: b.ops, stages: b.stages! } } } : { [CELL]: {} }, {
    'story-kills.json': b.kill ? { [b.id]: [b.kill] } : {},
    'script-classes.json': { [b.script]: { run: 'client', why: ['reads-player'], attachedTo: [b.id], analysis: { onDeath: b.onDeath === true, readsPlayer: ['journal'], journalRead: b.journal ?? [], globalsWritten: [], refWrites: [], ...(b.id === 'dagoth_ur_1' ? { otherRef: true } : {}) } },
      ...(b.counts ? { door: { run: 'client', why: ['reads-player'], attachedTo: ['a door'], analysis: { onActivate: true, deadCounts: [b.id], globalsWritten: [] } } } : {}) },
  });
  const all: Friend[] = [];
  for (const name of NAMES.slice(0, n)) all.push(await w.join(name));
  w.party(all[0]!, ...all.slice(1));
  await settle(300);
  return { w, all };
}
const fact = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X]?.t;
/** The boss stands as the quest has it: for the ones a script brings in, by each fighter's own quest. */
const byQuest = (b: Boss): boolean => b.ops?.includes('enable') === true && b.ops.includes('disable');
async function broughtIn(w: GroupWorld, b: Boss, all: Friend[]): Promise<void> {
  if (!byQuest(b)) return;
  for (const f of all) w.server.phaseFacts.set(f.charId, CELL, X, { t: 'enabled' });
  await settle(300);
  w.server.world.phaseStream.peerState(CELL, { [X]: [w.server.phases.keyOf(all[0]!.charId, CELL)!] }); // as the live peer tags it
}
/** The peer's side of the kill: the death, its own names for who struck, and the answer about the body. */
async function dies(w: GroupWorld, b: Boss, killer: Friend, hitters: Friend[], no = 1): Promise<void> {
  const v = w.server.world.variantRouteFor(killer.me, CELL, X);
  w.peer.inbox.events.length = 0;
  w.peer.sendEvent('ActorDeath', { ref: contentRef(50), cellKey: CELL, epoch: w.epoch, ...(v ? { vphase: v } : {}), deathNo: no, killedRecordId: b.id, killerPlayerId: killer.id, hitters: hitters.map((f) => f.id) });
  await settle(400);
  await answer(w, b);
}
async function answer(w: GroupWorld, b: Boss): Promise<void> {
  for (const e of w.peer.inbox.events.splice(0)) {
    if (e.name !== 'ContainerSeedAsk') continue;
    const ask = e.value as Body;
    w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: b.loot.map((id) => ({ id, n: 1 })), ...(ask['vphase'] ? { vphase: ask['vphase'] as string } : {}), ...(ask['corpse'] ? { corpse: ask['corpse'] as number } : {}) });
  }
  await settle(300);
}
let ops = 0;
async function takes(w: GroupWorld, b: Boss, f: Friend, itemId: string): Promise<string> {
  f.c.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: [] });
  await settle(250);
  await answer(w, b);
  const opId = ++ops;
  f.c.sendEvent('ContainerOpRequest', { ref: contentRef(50), cellKey: CELL, opId, op: 'take', itemId, n: 1 });
  const got = () => eventsOf(f.c, 'ContainerOpResult').find((r) => r['opId'] === opId);
  for (let i = 0; i < 40 && !got(); i++) await settle(50);
  const r = got();
  return r === undefined ? 'no answer' : r['ok'] === true ? 'ok' : String(r['reason']);
}
const kills = (b: Boss, f: Friend) => eventsOf(f.c, 'WorldKillCount').filter((e) => e['refId'] === b.id).pop()?.['count'];

// Every size with every boss takes about five minutes: BOSS_ALL=1. Without it each boss meets six friends, and one of each kind the rest.
const ALL = process.env['BOSS_ALL'] === '1';
const ONE_OF_EACH = new Set(['dagoth gares', 'imperfect', 'almalexia_warrior']); // a private fight, one a door counts, one a quest brings in
for (const b of BOSSES) for (const n of ALL || ONE_OF_EACH.has(b.id) ? [2, 4, 6] : [6]) {
  test(`${b.id}, ${n} friends: everybody has the kill and a body of their own`, async (t) => {
    const { w, all } = await hall(t, b, n);
    await broughtIn(w, b, all);
    await settle(300);
    w.blow(all[1]!, 50, b.id);
    await settle(500);
    await dies(w, b, all[1]!, all);
    const got = [];
    for (const f of all) got.push([f.name, fact(w, f), kills(b, f), await takes(w, b, f, b.loot[0]!)].join(' '));
    t.diagnostic(got.join(' | '));
    assert.deepEqual(got, all.map((f) => `${f.name} dead 1 ok`));
  });
}

for (const b of BOSSES.filter((x) => ALL || ONE_OF_EACH.has(x.id))) {
  test(`${b.id}, six friends: one falls, one loses the connection, one comes late`, async (t) => {
    const { w, all } = await hall(t, b, 6);
    const [a, s, c, fell, gone, late] = all as [Friend, Friend, Friend, Friend, Friend, Friend];
    await w.walk(late, FAR);
    await broughtIn(w, b, all);
    await settle(2_600);
    w.blow(s, 50, b.id);
    await settle(500);
    await w.walk(late, CELL);
    await w.walk(fell, FAR); // the respawn elsewhere
    gone.c.close();
    await settle(2_600);
    const back = await TestClient.connect(w.server.port);
    t.after(() => back.close());
    await back.joinExisting(gone.name);
    back.sendCellChange(CELL, 4096, 4096, 0);
    const me = () => w.server.roster.inWorld().find((p) => p.name === gone.name && p.cellKey === CELL);
    await until(() => me() !== undefined, 'back');
    const again: Friend = { ...gone, c: back, id: me()!.id, me: me()! };
    w.awake(again);
    await settle(1_000);
    const route = [a, s, c, again, late].map((f) => w.server.world.variantRouteFor(f.me, CELL, X));
    t.diagnostic(`routes ${JSON.stringify(route)}`);
    await dies(w, b, s, [a, s, c, fell, again, late]);
    const got = [];
    for (const f of [a, s, c, again, late]) got.push([f.name, fact(w, f), kills(b, f), await takes(w, b, f, b.loot[0]!)].join(' '));
    got.push([fell.name, fact(w, fell), kills(b, fell)].join(' '));
    t.diagnostic(got.join(' | '));
    assert.deepEqual(got.slice(0, 5), [a, s, c, again, late].map((f) => `${f.name} dead 1 ok`));
    assert.notEqual(fact(w, fell), 'dead', 'who fell and woke elsewhere may fight again');
  });
}

// A friend who is not on the quest yet helps the leader with theirs. The boss is still there when their own quest brings it in.
for (const b of BOSSES.filter(byQuest)) {
  test(`${b.id}: a friend whose own quest is not there yet helps, and later has a boss of their own`, async (t) => {
    const { w, all } = await hall(t, b, 2);
    const [a, f] = all as [Friend, Friend];
    await broughtIn(w, b, [a]);
    await settle(2_600);
    w.blow(f, 50, b.id);
    await settle(400);
    await dies(w, b, f, [a, f]);
    t.diagnostic(`after: leader ${fact(w, a)} friend ${fact(w, f)} kills ${kills(b, a)} ${kills(b, f)}`);
    assert.equal(fact(w, a), 'dead');
    assert.notEqual(fact(w, f), 'dead', 'not dead in the story of somebody it was not in');
    w.server.social.partyLeave(f.me.accountKey);
    await settle(400);
    w.server.phaseFacts.set(f.charId, CELL, X, { t: 'enabled' }); // their own quest gets there
    await settle(300);
    w.server.world.phaseStream.peerState(CELL, { [X]: [w.server.phases.keyOf(f.charId, CELL)!] });
    assert.equal(fact(w, f), 'enabled');
    w.peer.sendEvent('ActorRevive', { ref: contentRef(50), cellKey: CELL, epoch: w.epoch }); // the peer has stood its copy up again
    await settle(300);
    w.blow(f, 50, b.id);
    await settle(400);
    await dies(w, b, f, [f], 2);
    assert.equal(fact(w, f), 'dead');
    assert.equal(await takes(w, b, f, b.loot[1]!), 'ok', 'and a body with everything on it');
  });
}
