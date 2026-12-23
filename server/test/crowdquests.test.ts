// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 510+: DO QUESTS SURVIVE STRANGERS? One questing character and 100 others in the
// same cell of the one shared world, wired through a real server and a scripted sim peer. The
// strangers do what random players do (kill, rob, talk, push, litter, log out); what is asserted
// is that each step of the questing character's quest still goes through and stays theirs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const CELL = '0,0';
const PEER_PASS = 'peer-secret-1';
export const STRANGERS = 100;
// Wire refs: Morrowind.esm is content file 1 (helpers.ts MANIFEST).
const R = (i: number) => ({ __refnum: { index: i, contentFile: 1 } });
const K = (i: number) => `c:${i}:1`;
type Body = Record<string, unknown>;
const evs = (c: TestClient, name: string) => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as Body);
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
/** Wait for an outcome, not for a time (this suite runs inside the peer image build, on a busy machine).
 *  Never throws: the assertion after it says what is missing. */
const until = async (pred: () => boolean, ms = 30_000): Promise<void> => {
  for (const end = Date.now() + ms; !pred() && Date.now() < end;) await settle(50);
};

async function crowdWorld(t: test.TestContext, opts: { strangers?: number; content?: Body; config?: Record<string, unknown>;
  phaseRefs?: Record<string, Record<string, { id: string }>>; storyKills?: Record<string, { quest: string; index: number }[]> } = {}) {
  const dataDir = tmpDataDir();
  writeFileSync(pathJoin(dataDir, 'content-table.json'), JSON.stringify(opts.content ?? {}));
  const saved = process.env.OMW_PHASE_TABLES;
  if (opts.phaseRefs) {
    writeFileSync(pathJoin(dataDir, 'phase-refs.json'), JSON.stringify(opts.phaseRefs));
    writeFileSync(pathJoin(dataDir, 'story-kills.json'), JSON.stringify(opts.storyKills ?? {}));
    process.env.OMW_PHASE_TABLES = dataDir;
  } else process.env.OMW_PHASE_TABLES = pathJoin(dataDir, 'no-tables');
  const server = await startServer({
    requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS, maxPlayers: 400 }, limits: { harness: true, maxConnsPerIp: 1000, loginPerMinPerIp: 100_000 }, time: { scale: 0 }, ...(opts.config ?? {}) },
  });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(async () => { await server.flush(); await server.close(); });
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === CELL)).value as { epoch: number }).epoch;
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CELL, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), `${name} arrived`);
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    return { c, charId: me.charId, id: me.id, name };
  };
  const strangers: Awaited<ReturnType<typeof join>>[] = [];
  const n = opts.strangers ?? STRANGERS;
  for (let i = 0; i < n; i += 10) {
    strangers.push(...await Promise.all(Array.from({ length: Math.min(10, n - i) }, (_, j) => join(`Stranger${String.fromCharCode(65 + Math.floor((i + j) / 26))}${String.fromCharCode(65 + (i + j) % 26)}`))));
  }
  const forkHit = (playerId: number, index: number, recordId: string) => peer.sendEvent('ActorForkRequest',
    { cellKey: CELL, epoch, ref: R(index), recordId, playerId, hp: { c: 70, b: 100 } });
  return { server, peer, epoch, join, strangers, forkHit };
}

test('finding 510: 100 strangers who each killed a different local do not take the questing character\'s own fight away', async (t) => {
  const { server, peer, epoch, join, strangers, forkHit } = await crowdWorld(t);
  // Every stranger has killed one villager of this town, each a different one: 100 different worlds.
  strangers.forEach((s, i) => server.phaseFacts.set(s.charId, CELL, K(1000 + i), { t: 'dead' }));
  const q = await join('Quester');
  // The quest: kill the outlaw (ref 50), who stands in the crowd.
  forkHit(q.id, 50, 'quest outlaw');
  await until(() => server.forks.size > 0 || evs(q.c, 'ChatMessage').some((e) => JSON.stringify(e).includes('srv.fork.refused')));
  assert.equal(evs(q.c, 'ChatMessage').filter((e) => JSON.stringify(e).includes('srv.fork.refused')).length, 0, 'not told the fight cannot start');
  assert.equal(server.forks.size, 1, 'the questing character got their own fight');
  const key = server.phases.keyOf(q.charId, CELL);
  assert.ok(key, 'and stands in their own world on the peer');
  peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch, vphase: key!, deathNo: 1, killedRecordId: 'quest outlaw' });
  await q.c.waitUntil(() => evs(q.c, 'WorldKillCount').length > 0, 'the kill counts for the quest');
  assert.deepEqual(evs(q.c, 'WorldKillCount').map((e) => e['refId']), ['quest outlaw']);
  assert.equal(strangers.filter((s) => evs(s.c, 'WorldKillCount').length > 0).length, 0, 'no stranger is credited');
  assert.equal(strangers.filter((s) => server.world.viewerFacts?.(s.charId, CELL)?.[K(50)] !== undefined).length, 0, 'the outlaw stays alive for every stranger');
});

test('finding 2089: sixteen private fights in one place: the 17th waits, and has theirs as soon as one of the sixteen has killed their man', async (t) => {
  const { server, peer, epoch, strangers, forkHit } = await crowdWorld(t, { strangers: 17 });
  const told = (c: TestClient) => evs(c, 'ChatMessage').filter((e) => JSON.stringify(e).includes('srv.fork.refused')).length;
  for (let i = 0; i < 16; i++) { forkHit(strangers[i]!.id, 50 + i, `villager ${i}`); await until(() => server.forks.size === i + 1); }
  assert.equal(server.forks.size, 16, 'sixteen fights, each in a world of its own');
  const last = strangers[16]!;
  forkHit(last.id, 90, 'villager 16');
  await until(() => told(last.c) > 0);
  assert.equal(server.forks.size, 16);
  assert.equal(server.phases.keyOf(last.charId, CELL), undefined, 'nothing of the refused fight is left on them');
  // A body does not keep the place, although the killer stays beside it.
  peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch, vphase: server.phases.keyOf(strangers[0]!.charId, CELL)!, deathNo: 1, killedRecordId: 'villager 0' });
  await until(() => server.forks.size === 15 && server.world.variants.inCell(CELL).length === 15);
  assert.equal(server.world.variants.inCell(CELL).length, 15);
  forkHit(last.id, 90, 'villager 16');
  await until(() => server.forks.size === 16);
  assert.ok(server.world.variants.inCell(CELL).some((v) => v.refKey === K(90)), 'the 17th fights');
});

test('finding 511: 100 characters with 100 different worlds over 20 places: the one peer holds every one of them', async (t) => {
  const { server, strangers } = await crowdWorld(t);
  const cellOf = (i: number) => `${3 * (i % 20)},3`;
  await Promise.all(strangers.map(async (s, i) => {
    server.phaseFacts.set(s.charId, cellOf(i), K(1000 + i), { t: 'dead' });
    s.c.sendCellChange(cellOf(i), (3 * (i % 20) + 0.5) * 8192, 3.5 * 8192, 0);
    await s.c.waitUntil(() => server.roster.inWorld().some((p) => p.charId === s.charId && p.cellKey === cellOf(i)), 'moved');
  }));
  await until(() => strangers.every((s, i) => server.phases.keyOf(s.charId, cellOf(i)) !== undefined));
  const asBase = strangers.filter((s, i) => server.phases.keyOf(s.charId, cellOf(i)) === undefined);
  assert.equal(asBase.length, 0, 'characters the peer simulates in a world that is not theirs');
});

test('finding 513: a boss 60 strangers and the questing character bring down together counts for every one of them', async (t) => {
  const { peer, epoch, join, strangers } = await crowdWorld(t, { strangers: 60 });
  const q = await join('Quester'); // the last to arrive: the highest player id
  peer.sendEvent('ActorDeath', { ref: R(60), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'smuggler boss',
    killerPlayerId: strangers[0]!.id, hitters: [...strangers.map((s) => s.id), q.id].sort((a, b) => a - b) });
  await until(() => [...strangers, q].every((p) => evs(p.c, 'WorldKillCount').length > 0));
  const uncounted = [...strangers, q].filter((p) => evs(p.c, 'WorldKillCount').length === 0).map((p) => p.name);
  assert.deepEqual(uncounted.length, 0, `${uncounted.length} fighters without the kill, e.g. ${uncounted.slice(0, 3).join(', ')}`);
});

test('finding 513: 100 strangers open the same chest at once; the questing character, 101st, sees what is in it and takes the quest item', async (t) => {
  const { peer, join, strangers } = await crowdWorld(t);
  const q = await join('Quester');
  const seed = { ref: R(70), cellKey: CELL, contents: [{ id: 'quest_ring', n: 1 }] };
  for (const s of [...strangers, q]) s.c.sendEvent('ContainerOpen', { ref: R(70), cellKey: CELL, contents: [] });
  await peer.waitEvent('ContainerSeedAsk');
  await settle(300);
  peer.sendEvent('ContainerOpen', seed);
  await until(() => [...strangers, q].every((p) => evs(p.c, 'ContainerState').length > 0));
  const blind = [...strangers, q].filter((p) => evs(p.c, 'ContainerState').length === 0).map((p) => p.name);
  assert.equal(blind.length, 0, `${blind.length} openers were never shown the chest, e.g. ${blind.slice(0, 3).join(', ')}`);
  const take = (p: typeof q, opId: number) => p.c.sendEvent('ContainerOpRequest', { ref: R(70), cellKey: CELL, opId, op: 'take', itemId: 'quest_ring', n: 1 });
  strangers.forEach((s, i) => take(s, i + 1));
  await until(() => strangers.every((s) => evs(s.c, 'ContainerOpResult').length > 0));
  take(q, 999);
  const res = (await q.c.waitEvent('ContainerOpResult', (v) => (v as Body)['opId'] === 999)).value as Body;
  assert.equal(res['ok'], true, JSON.stringify(res));
});

// ONE QUEST WITH EVERY KIND OF STEP, IN A CROWD. Refs of the quest: 10 the giver (talk, reward),
// 20 the single-copy item on the ground, 30 the target's chest, 40 the informer a script stands up,
// 50 the outlaw, 60 the captive to escort, 90 the giver's door.  Table keys: content 0 is Morrowind.esm.
const QUEST_REFS = { [CELL]: Object.fromEntries([[10, 'quest giver'], [40, 'quest informer'], [50, 'quest outlaw'], [60, 'quest captive']]
  .map(([i, id]) => [`c:${i}:0`, { id: id as string }])) };

test('every kind of quest step goes through, and stays the questing character\'s, among 100 strangers at every stage', async (t) => {
  const { server, peer, epoch, join, strangers, forkHit } = await crowdWorld(t, { phaseRefs: QUEST_REFS,
    content: { storyActors: { 'quest outlaw': ['q_main'], 'quest giver': ['q_main'] } } });
  const q = await join('Quester');
  server.world.reporterFrameMs = 0;
  const doc = (charId: string) => server.playerStore.getCached(charId)!;
  const talk = async (p: typeof q, index: number) => {
    p.c.inbox.events = p.c.inbox.events.filter((e) => e.name !== 'DialogueLockResult');
    p.c.sendEvent('DialogueLock', { ref: R(index), cellKey: CELL, want: true });
    return ((await p.c.waitEvent('DialogueLockResult')).value as Body);
  };
  const view = async (p: typeof q) => {
    p.c.inbox.events = p.c.inbox.events.filter((e) => e.name !== 'WorldCellState');
    p.c.sendEvent('ResyncRequest', { cellKey: CELL });
    return (await p.c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === CELL)).value as { disabled: string[]; enabled: string[]; deleted: string[]; locks: Record<string, unknown>; memberVars?: Record<string, Record<string, number>> };
  };

  // In the shared world the informer is hidden (their own script, on the peer).
  peer.sendEvent('ObjectEnabled', { ref: R(40), cellKey: CELL, enabled: false, script: 'informerscript' });

  // THE CROWD, first: every stranger is somewhere else in this quest or in another one.
  strangers.forEach((s, i) => {
    s.c.sendEvent('JournalEntry', { questId: 'q_main', index: 10 + (i % 10) * 10 });
    s.c.sendEvent('FactionUpdate', { factionId: 'thieves guild', rank: i % 3, reputation: i });
    s.c.sendEvent('CrimeUpdate', { bounty: 5 * (i + 1), kind: 'theft' });
    s.c.sendEvent('ObjectTakeRequest', { opId: 1, ref: R(20), cellKey: CELL });
    s.c.sendEvent('ObjectLock', { ref: R(90), cellKey: CELL, hand: true });
    s.c.sendEvent('MemberVarUpdate', { ref: R(10), cellKey: CELL, name: 'questState', value: 100 + i });
    // A third have finished it (the giver is gone from their world), a third killed a local.
    if (i % 3 === 0) s.c.sendEvent('ObjectEnabled', { ref: R(10), cellKey: CELL, enabled: false, script: '@dialogue:quest giver' });
    if (i % 3 === 1) server.phaseFacts.set(s.charId, CELL, K(1000 + i), { t: 'dead' });
    s.c.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: 'misc_junk', cellKey: CELL, x: 4096, y: 4096, z: 0, rotZ: 0, count: 1 });
  });
  // 900 messages at once: a loaded machine answers in more than a second, so wait for the answers, not for a time.
  for (let i = 0; i < 200 && strangers.some((s) => evs(s.c, 'ObjectTakeResult').length === 0); ++i) await settle(100);
  await until(() => strangers.every((s) => evs(s.c, 'ObjectTakeResult').length > 0));
  assert.equal(strangers.filter((s) => (evs(s.c, 'ObjectTakeResult')[0] ?? {})['ok'] !== true).length, 0, 'each stranger took their own copy of the item');

  // 1. TALK: the giver is there, talks although 100 others are talking to them, and the stage is q's.
  await Promise.all(strangers.map((s) => talk(s, 11).catch(() => undefined)));
  strangers.forEach((s) => s.c.sendEvent('DialogueLock', { ref: R(10), cellKey: CELL, want: true }));
  assert.equal((await talk(q, 10))['granted'], true, 'the giver talks to q');
  q.c.sendEvent('JournalEntry', { questId: 'q_main', index: 10 });
  q.c.sendEvent('MemberVarUpdate', { ref: R(10), cellKey: CELL, name: 'questState', value: 1 });
  await until(() => doc(q.charId).memberVars?.[CELL]?.[K(10)]?.['questState'] === 1);
  assert.deepEqual(doc(q.charId).journal, { q_main: 10 });
  assert.equal(doc(q.charId).memberVars?.[CELL]?.[K(10)]?.['questState'], 1, 'the giver remembers q\'s own state');

  // 2. FETCH: the one copy is still there for q, once; the door the strangers picked is locked for q.
  const before = await view(q);
  assert.ok(!before.deleted.includes(K(20)), 'the item lies there for q');
  assert.ok(!(K(90) in before.locks), 'nobody else\'s lockpick opened the door for q');
  assert.ok(!before.disabled.includes(K(10)), 'the giver did not leave with the strangers\' quests');
  q.c.sendEvent('ObjectTakeRequest', { opId: 2, ref: R(20), cellKey: CELL });
  assert.equal(((await q.c.waitEvent('ObjectTakeResult', (v) => (v as Body)['opId'] === 2)).value as Body)['ok'], true, 'q picks it up');
  q.c.sendEvent('ObjectTakeRequest', { opId: 3, ref: R(20), cellKey: CELL });
  assert.equal(((await q.c.waitEvent('ObjectTakeResult', (v) => (v as Body)['opId'] === 3)).value as Body)['ok'], false, 'once');

  // 3. SCRIPT-TRIGGERED: q's dialogue stands the informer up, for q only, and q can talk to them.
  q.c.sendEvent('ObjectEnabled', { ref: R(40), cellKey: CELL, enabled: true, script: '@dialogue:quest giver' });
  await q.c.waitUntil(() => server.world.viewerFacts?.(q.charId, CELL)?.[K(40)] !== undefined, 'the informer is q\'s');
  assert.equal(strangers.filter((s) => server.world.viewerFacts?.(s.charId, CELL)?.[K(40)] !== undefined).length, 0);
  assert.equal((await talk(q, 40))['granted'], true, 'the informer talks to q');

  // 4. KILL: q's own fight with the outlaw while strangers fight the same one.
  strangers.slice(0, 4).forEach((s) => forkHit(s.id, 50, 'quest outlaw'));
  forkHit(q.id, 50, 'quest outlaw');
  await until(() => server.world.viewerFacts?.(q.charId, CELL)?.[K(50)]?.t === 'forked');
  assert.equal(server.world.viewerFacts?.(q.charId, CELL)?.[K(50)]?.t, 'forked', 'q has their own fight');
  peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch, vphase: server.phases.keyOf(q.charId, CELL)!, deathNo: 1, killedRecordId: 'quest outlaw' });
  await q.c.waitUntil(() => evs(q.c, 'WorldKillCount').length > 0, 'q\'s kill counts');

  // 5. ESCORT: the captive follows q while others lead their own.
  const follow = (p: typeof q) => p.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: R(60), follow: p.id }); // the dialogue's AiFollow Player
  for (const s of strangers.slice(20, 24)) { await talk(s, 60); follow(s); }
  assert.equal((await talk(q, 60))['granted'], true);
  follow(q);
  await until(() => server.world.viewerFacts?.(q.charId, CELL)?.[K(60)]?.t === 'forked');
  assert.deepEqual(evs(q.c, 'ScriptOrderRefused'), []);
  assert.equal(server.world.viewerFacts?.(q.charId, CELL)?.[K(60)]?.t, 'forked', 'the captive follows q');

  // 6. TIMED: strangers rest for days; q's own calendar waits for q's own rest.
  strangers.slice(0, 50).forEach((s) => s.c.sendEvent('WorldTimeRequest', { reason: 'rest', advanceHours: 24 }));
  await until(() => strangers.slice(0, 50).every((s) => doc(s.charId).timeOffsetHours === 24));
  assert.equal(doc(strangers[0]!.charId).timeOffsetHours, 24);
  assert.equal(doc(q.charId).timeOffsetHours ?? 0, 0);
  q.c.sendEvent('WorldTimeRequest', { reason: 'rest', advanceHours: 24 });
  await q.c.waitUntil(() => doc(q.charId).timeOffsetHours === 24, 'q rests a day for "come back tomorrow"');

  // 7. LOG OUT mid-step and come back: everything q did is still q's, nothing of the crowd's.
  q.c.close();
  await until(() => !server.roster.inWorld().some((p) => p.charId === q.charId));
  const again = await TestClient.connect(server.port);
  t.after(() => again.close());
  await again.joinExisting('Quester');
  again.sendCellChange(CELL, 4096, 4096, 0);
  const back = { ...q, c: again };
  await again.waitUntil(() => server.roster.inWorld().some((p) => p.charId === q.charId && p.cellKey === CELL), 'back');
  const after = await view(back);
  assert.ok(after.deleted.includes(K(20)), 'the item q took is gone for q');
  assert.ok(after.enabled.includes(K(40)), 'the informer still stands');
  assert.ok(!after.disabled.includes(K(10)), 'the giver is still there for the reward');
  assert.equal(after.memberVars?.[K(10)]?.['questState'], 1);
  assert.equal((await talk(back, 10))['granted'], true, 'and talks');
  again.sendEvent('JournalEntry', { questId: 'q_main', index: 100 });
  again.sendEvent('FactionUpdate', { factionId: 'fighters guild', rank: 1, reputation: 5 });
  await until(() => doc(q.charId).factions?.['fighters guild'] !== undefined);
  const d = doc(q.charId);
  assert.deepEqual(d.journal, { q_main: 100 });
  assert.deepEqual(Object.keys(d.factions ?? {}), ['fighters guild'], 'only q\'s own guild');
  assert.equal(d.bounty ?? 0, 0, 'no stranger\'s crime');
  const mixed = strangers.filter((s, i) => doc(s.charId).journal?.['q_main'] !== 10 + (i % 10) * 10 || doc(s.charId).bounty !== 5 * (i + 1));
  assert.equal(mixed.length, 0, 'and every stranger is still at their own stage with their own bounty');
});

// THE THIEVES, THE LITTERERS, THE DUELLISTS. The quest item is in a living NPC's pocket: 100 strangers lift it
// first, all at once; then they kill that NPC in the shared world, strip the body, bury the cell in junk
// past its cap, duel each other and log out in the middle of it. Checked, no defect found.
test('a quest item in an NPC\'s pocket or on the body is still there for the questing character after 60 strangers picked the pocket and 40 others stripped the body', async (t) => {
  const { server, peer, epoch, join, strangers } = await crowdWorld(t, { config: { cellReset: { enabled: false } } });
  const q = await join('Quester');
  const ITEM = 'dwemer puzzle box';
  peer.sendEvent('ContainerOpen', { ref: R(80), cellKey: CELL, gold: 20, contents: [{ id: ITEM, n: 1 }] });
  q.c.sendEvent('ContainerOpen', { ref: R(80), cellKey: CELL, contents: [] });
  await until(() => evs(q.c, 'ContainerState').length > 0);
  const lift = (p: typeof q, opId: number, pick: boolean) => p.c.sendEvent('ContainerOpRequest',
    { ref: R(80), cellKey: CELL, opId, op: 'take', itemId: ITEM, n: 1, ...(pick ? { pick: true } : {}) });
  const got = async (p: typeof q, opId: number) => (await p.c.waitEvent('ContainerOpResult', (v) => (v as Body)['opId'] === opId, 15_000)).value as Body;
  // 1. PICKPOCKET, all at once; nobody answers the rolls in time (a busy peer), q comes last.
  const thieves = strangers.slice(0, 60), robbers = strangers.slice(60);
  thieves.forEach((s) => lift(s, 1, true));
  const lifted = await Promise.all(thieves.map((s) => got(s, 1)));
  assert.equal(lifted.filter((r) => r['ok'] !== true).length, 0, 'each stranger lifts their own copy');
  // 2. DUELS, LITTER past the cell's cap, and half of the crowd gone mid-step.
  for (let i = 0; i + 1 < strangers.length; i += 2) {
    strangers[i]!.c.sendEvent('DuelRequest', { name: strangers[i + 1]!.name });
    strangers[i + 1]!.c.sendEvent('DuelRequest', { name: strangers[i]!.name });
  }
  for (let k = 0; k < 6; k++) {
    for (const s of strangers) s.c.sendEvent('ObjectSpawnRequest', { tempId: 100 + k, recordId: 'misc_junk', cellKey: CELL, x: 4096 + k, y: 4096, z: 0, rotZ: 0, count: 1 });
    await settle(250);
  }
  const duelling = () => strangers.filter((s) => evs(s.c, 'ChatMessage').some((v) => JSON.stringify(v instanceof Map ? [...v] : v).includes('duel_begins')));
  await until(() => duelling().length >= 90);
  assert.ok(duelling().length >= 90, `${duelling().length} of 100 strangers are in a duel`);
  q.c.sendEvent('ResyncRequest', { cellKey: CELL });
  const ground = Object.keys(((await q.c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === CELL && Object.keys((v as { placed?: Body }).placed ?? {}).length > 0)).value as { placed: Body }).placed).length;
  assert.equal(ground, 500, 'the cell is at its litter cap');
  assert.equal((await (async () => { lift(q, 7, true); return got(q, 7); })())['ok'], true, 'the pocket still holds it for q');
  lift(q, 8, true);
  assert.equal((await got(q, 8))['ok'], false, 'once');
  // 3. THE BODY. The strangers kill the NPC, 40 who never picked the pocket strip the body and log out at
  // once; another character on the same quest, who comes last, still finds the item on it.
  const late = await join('Latecomer');
  peer.sendEvent('ActorDeath', { ref: R(80), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'some thief', hitters: strangers.slice(0, 40).map((s) => s.id) });
  await until(() => strangers.slice(0, 40).every((s) => evs(s.c, 'WorldKillCount').length > 0));
  robbers.forEach((s) => lift(s, 2, false));
  const stripped = await Promise.all(robbers.map((s) => got(s, 2)));
  assert.equal(stripped.filter((r) => r['ok'] !== true).length, 0, `each robber takes their own copy: ${JSON.stringify(stripped.find((r) => r['ok'] !== true))}`);
  robbers.forEach((s) => s.c.close());
  await until(() => !server.roster.inWorld().some((p) => robbers.some((s) => s.charId === p.charId)));
  lift(late, 9, false);
  assert.equal((await got(late, 9))['ok'], true, 'the body still holds it for someone who has not taken it');
  assert.ok(server.roster.inWorld().some((p) => p.charId === q.charId), 'q is still connected');
});
