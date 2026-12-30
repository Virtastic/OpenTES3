// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-268: a phase-only variant of a content actor. The registry, the peer's view (the original
// retagged "every active phase but K", a `variants` row), routing of requests from K viewers to
// the variant, the per-phase relay of the peer's reports about it, teardown, a re-read peer
// rebuilding it, and no change at all when no variant exists.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VariantRegistry, withPeerVariants, variantTagSets, variantPhaseOf, withoutVariantField, NO_PHASE,
  MAX_VARIANTS_PER_CELL, type Variant, type VariantDeath } from '../src/phase/variants';
import { PhaseStreamState } from '../src/phase/stream';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import type { ActorEntry } from '../src/proto/movement';

// ------------------------------------------------------------------ pure: the registry

test('pure: registry request / refuse / route / death / retire', () => {
  const r = new VariantRegistry();
  assert.equal(r.route('c', 'c:1:0', 'K'), undefined, 'empty: nothing routes');
  assert.deepEqual(r.request('c', 'n:5', 'K'), { ok: false, reason: 'not_content_ref' }, 'content actors only');
  assert.deepEqual(r.request('c', 'c:1:0', ''), { ok: false, reason: 'bad_phase' });
  assert.deepEqual(r.request('c', 'c:1:0', 'a+b'), { ok: false, reason: 'bad_phase' }, 'a tag set is not a phase');
  assert.deepEqual(r.request('c', 'c:1:0', NO_PHASE), { ok: false, reason: 'bad_phase' });
  const a = r.request('c', 'c:1:0', 'K', { now: 1 });
  assert.ok(a.ok && a.created);
  const again = r.request('c', 'c:1:0', 'K', { combat: 7 });
  assert.ok(again.ok && !again.created && again.variant.combat === 7, 'a repeat refreshes, never doubles');
  assert.equal(r.size, 1);
  assert.equal(r.route('c', 'c:1:0', 'K'), 'K', 'a K viewer is routed to the variant');
  assert.equal(r.route('c', 'c:1:0', undefined), undefined, 'a base viewer reaches the original');
  assert.equal(r.route('c', 'c:1:0', 'J'), undefined);
  assert.equal(r.route('d', 'c:1:0', 'K'), undefined, 'per cell');
  r.request('c', 'c:1:0', 'base');
  assert.equal(r.route('c', 'c:1:0', undefined), 'base', 'a base variant routes the base viewers');
  assert.equal(r.noteDeath('c', 'c:1:0', 'K', 1), true);
  assert.equal(r.noteDeath('c', 'c:1:0', 'K', 1), false, 'duplicate');
  assert.equal(r.get('c', 'c:1:0', 'K')!.state, 'dead');
  assert.equal(r.noteDeath('c', 'c:9:0', 'K', 1), false, 'unknown');
  assert.ok(r.retire('c', 'c:1:0', 'K'));
  assert.equal(r.retire('c', 'c:1:0', 'K'), undefined);
  assert.equal(r.size, 1);
  for (let i = 0; i < MAX_VARIANTS_PER_CELL - 1; i++) assert.ok(r.request('c', `c:${100 + i}:0`, 'K').ok);
  assert.deepEqual(r.request('c', 'c:999:0', 'K'), { ok: false, reason: 'cell_full' });
  const keys = r.inCell('c').map((v) => v.refKey);
  assert.deepEqual(keys, [...keys].sort(), 'stable (lexical) order');
});

const V = (refKey: string, phase: string, extra: Partial<Variant> = {}): Variant =>
  ({ cellKey: 'c', refKey, phase, state: 'live', since: 0, ...extra });

test('OT3-540/547 pure: a blow variant carries struck + a one-shot replay (with the crime) until the holder reports on it', () => {
  const r = new VariantRegistry();
  assert.ok(r.request('1,1', 'c:5:0', 'K', { combat: 3, struck: 3, crime: true }).ok);
  assert.ok(r.request('1,1', 'c:5:0', 'K', { combat: 3, struck: 9 }).ok, 'a repeat request is the same fight');
  const body: Record<string, unknown> = {};
  withPeerVariants(body, r.inCell('1,1'), ['K']);
  assert.deepEqual(body['variants'], [{ ref: 'c:5:0', phase: 'K', combat: 3, struck: 3, blow: true, crime: true }]);
  r.noteStood('1,1', 'c:5:0', 'K');
  const again: Record<string, unknown> = {};
  withPeerVariants(again, r.inCell('1,1'), ['K']);
  assert.deepEqual(again['variants'], [{ ref: 'c:5:0', phase: 'K', combat: 3, struck: 3 }], 'replayed once: a re-read never reports the assault twice');
  assert.ok(r.request('1,1', 'c:6:0', 'K', { combat: 3 }).ok);
  const scripted: Record<string, unknown> = {};
  withPeerVariants(scripted, r.inCell('1,1').filter((v) => v.refKey === 'c:6:0'), ['K']);
  assert.deepEqual(scripted['variants'], [{ ref: 'c:6:0', phase: 'K', combat: 3 }], 'a script\'s fight: no struck, no replay');
  assert.ok(r.request('1,1', 'c:7:0', 'K', { combat: 3, struck: 3 }).ok);
  const quiet: Record<string, unknown> = {};
  withPeerVariants(quiet, r.inCell('1,1').filter((v) => v.refKey === 'c:7:0'), ['K']);
  assert.deepEqual(quiet['variants'], [{ ref: 'c:7:0', phase: 'K', combat: 3, struck: 3, blow: true }], 'crime off: the replay, no crime');
});

test('pure: the peer view retags the original and lists live variants; none = untouched', () => {
  const base = () => ({ cellKey: 'c', enabled: ['c:2:0'], disabled: ['c:3:0'], deaths: ['c:4:0'], placed: [] }) as Record<string, unknown>;
  const b0 = base();
  assert.deepEqual(withPeerVariants(b0, [], ['K']), []);
  assert.deepEqual(b0, base(), 'no variants: byte-identical body (no phaseRefs, no variants key)');
  assert.equal('phaseRefs' in b0 || 'variants' in b0, false);

  // Untagged original, active phases base + K + J: the original goes to base+J, the variant row out.
  const b1 = base();
  const f1 = withPeerVariants(b1, [V('c:1:0', 'K', { combat: 3, stats: { hp: { c: 5, b: 9 } } })], ['K', 'J']);
  assert.equal(f1.length, 1);
  assert.deepEqual(b1['phaseRefs'], { 'c:1:0': ['J', 'base'] });
  assert.deepEqual(b1['variants'], [{ ref: 'c:1:0', phase: 'K', combat: 3, seed: { hp: { c: 5, b: 9 } } }]);

  // An original the overlays already tag: its own set minus K.
  const b2 = { ...base(), phaseRefs: { 'c:1:0': ['K', 'base'], 'c:7:0': ['K'] } } as Record<string, unknown>;
  withPeerVariants(b2, [V('c:1:0', 'K')], ['K', 'J']);
  assert.deepEqual(b2['phaseRefs'], { 'c:1:0': ['base'], 'c:7:0': ['K'] });

  // Every phase has its own variant: the original is present nowhere.
  const b3 = base();
  withPeerVariants(b3, [V('c:1:0', 'K'), V('c:1:0', 'base')], ['K']);
  assert.deepEqual(b3['phaseRefs'], { 'c:1:0': [NO_PHASE] });
  assert.equal((b3['variants'] as unknown[]).length, 2);

  // Not in force: K inactive, the original absent in K, dead or disabled in the shared cell.
  const b4 = { ...base(), phaseRefs: { 'c:5:0': ['base'] } } as Record<string, unknown>;
  const f4 = withPeerVariants(b4, [V('c:1:0', 'Gone'), V('c:5:0', 'K'), V('c:4:0', 'K'), V('c:3:0', 'K')], ['K']);
  assert.deepEqual(f4, []);
  assert.deepEqual(b4['phaseRefs'], { 'c:5:0': ['base'] }, 'untouched');
  assert.equal('variants' in b4, false);

  // A dead variant keeps the original out of K (the corpse is K's) but is not stood up again.
  const b5 = base();
  const f5 = withPeerVariants(b5, [V('c:1:0', 'K', { state: 'dead' })], ['K']);
  assert.equal(f5.length, 1);
  assert.deepEqual(b5['phaseRefs'], { 'c:1:0': ['base'] });
  assert.equal('variants' in b5, false);

  assert.deepEqual(variantTagSets([V('c:1:0', 'K'), V('c:2:0', 'K'), V('c:2:0', 'A')]), [['A'], ['K']]);
  assert.equal(variantPhaseOf({ vphase: 'K' }), 'K');
  assert.equal(variantPhaseOf({ vphase: 3 }), undefined);
  assert.equal(variantPhaseOf({}), undefined);
  assert.deepEqual(withoutVariantField({ a: 1, vphase: 'K' }), { a: 1 });
});

test('pure: the stream names a variant\'s [K] set even when no content ref carries it', () => {
  const s = new PhaseStreamState();
  const r = s.peerState('c', { 'c:1:0': ['base'] }, [['K']])!;
  assert.deepEqual(r.sets, { K: 1, base: 2 });
  assert.equal(s.present('c', 'c:1:0', 'K'), false, 'the original is out of K');
  assert.deepEqual(s.peerState('c2', undefined, []), undefined, 'no extra sets: unchanged behaviour');
});

// ---------------------------------------------------------------------------- wired

const PEER_PASS = 'peer-secret-1';
const CELL = '0,0';
const ORIG = 'c:50:0';
const R = (i: number) => ({ __refnum: { index: i, contentFile: 0 } });
const entry = (i: number): ActorEntry => ({ ref: { index: i, contentFile: 0 }, pose: { x: 100, y: 100, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 } });
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
// Polls a condition over several clients (TestClient.waitUntil only wakes on its own socket).
async function until(pred: () => boolean, what: string, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!pred()) {
    if (Date.now() > deadline) assert.fail(`timeout waiting for: ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}
const TAG = 16777216;
type Body = Record<string, unknown>;

async function world(t: test.TestContext) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  const grant = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  const epoch = (grant.value as { epoch: number }).epoch;
  const join = async (name: string, cellKey = CELL, x = 4096, y = 4096) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(cellKey, x, y, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === cellKey), 'arrived');
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    return { c, charId: me.charId, id: me.id, name };
  };
  /** The peer's latest copy of the cell, after `act` makes the server send one. */
  const peerState = async (act: () => void): Promise<{ state: Body; sets?: Record<string, number> }> => {
    peer.inbox.events.length = 0;
    act();
    const ev = await peer.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
    await settle(50);
    const ps = peer.inbox.events.find((e) => e.name === 'ActorPhaseSets');
    return { state: ev.value as Body, sets: ps ? (ps.value as { sets: Record<string, number> }).sets : undefined };
  };
  const resync = () => peerState(() => peer.sendEvent('ResyncRequest', { cellKey: CELL }));
  return { server, peer, epoch, join, peerState, resync };
}

const refsIn = (c: TestClient) => c.inbox.actorBatches.flatMap((b) => b.batch.entries.map((e) => e.ref.index));
const evs = (c: TestClient, name: string) => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as Body);

test('wired: request -> the peer stands it up; hits, claims, reports, stream and death stay in their phase', async (t) => {
  const { server, peer, epoch, join, peerState, resync } = await world(t);
  const a = await join('Avis');     // phase K (a fact in this cell)
  const b = await join('Brannoc');  // base
  server.phaseFacts.set(a.charId, CELL, 'c:43:0', { t: 'enabled' });
  await settle();
  const K = server.phases.keyOf(a.charId, CELL)!;
  assert.ok(K);
  const before = await resync();
  assert.equal(JSON.stringify(before.state).includes('variants'), false, 'no variant: no row');

  const { state, sets } = await peerState(() => assert.deepEqual(server.world.requestVariant(CELL, ORIG, K, { combat: a.id }), { ok: true }));
  assert.deepEqual(state['variants'], [{ ref: ORIG, phase: K, combat: a.id }], 'the request reaches the holder as a cell state row');
  assert.deepEqual((state['phaseRefs'] as Record<string, string[]>)[ORIG], ['base'], 'the original: every active phase but K');
  assert.ok(sets && sets[K] !== undefined && sets['base'] !== undefined, JSON.stringify(sets));
  const kId = sets![K]!;
  const baseId = sets!['base']!;

  // Routing: the same hit on the original's ref reaches the variant from A, the original from B.
  peer.inbox.events.length = 0;
  const hit = (who: typeof a, extra: Body = {}) => who.c.sendEvent('CombatHit', {
    target: { ref: R(50), cellKey: CELL, epoch }, damage: { health: 5 }, strength: 1, sourceType: 'melee', successful: true, ...extra });
  hit(a);
  hit(b, { vphase: K }); // a forged variant name is dropped
  await peer.waitUntil(() => evs(peer, 'CombatHit').length === 2, 'both hits reach the holder');
  const byAttacker = new Map(evs(peer, 'CombatHit').map((h) => [h['attackerId'], h['vphase']]));
  assert.equal(byAttacker.get(a.id), K, 'K viewer -> the variant');
  assert.equal(byAttacker.get(b.id), undefined, 'base viewer -> the original (a client cannot pick a variant)');

  // Talking to the NPC: the K viewer is not refused (it is the variant in their world).
  a.c.sendEvent('DialogueLock', { ref: R(50), cellKey: CELL, want: true });
  assert.equal(((await a.c.waitEvent('DialogueLockResult')).value as { granted: boolean }).granted, true);
  a.c.sendEvent('DialogueLock', { ref: R(50), cellKey: CELL, want: false });

  // A human claim (crime combat) from A on the original's ref goes to the holder as the variant, not to B.
  peer.inbox.events.length = 0; b.c.inbox.events.length = 0;
  a.c.sendEvent('ActorAI', { ref: R(50), cellKey: CELL, epoch, combat: a.id, crime: true });
  const claim = () => evs(peer, 'ActorAI').find((e) => e['combat'] !== undefined);
  await peer.waitUntil(() => claim() !== undefined, 'claim reaches the holder');
  assert.equal(claim()!['vphase'], K);
  await settle();
  assert.equal(evs(b.c, 'ActorAI').length, 0, 'the base viewer never hears about the variant');

  // The peer's reports: variant -> A only (without the variant's name); original -> B only.
  a.c.inbox.events.length = 0; b.c.inbox.events.length = 0;
  peer.sendEvent('ActorStatsDynamic', { ref: R(50), cellKey: CELL, epoch, vphase: K, hp: { c: 11, b: 60 }, mp: { c: 0, b: 0 }, ft: { c: 1, b: 1 } });
  peer.sendEvent('ActorStatsDynamic', { ref: R(50), cellKey: CELL, epoch, hp: { c: 60, b: 60 }, mp: { c: 0, b: 0 }, ft: { c: 1, b: 1 } });
  await a.c.waitUntil(() => evs(a.c, 'ActorStatsDynamic').length > 0 && evs(b.c, 'ActorStatsDynamic').length > 0, 'bars arrive');
  await settle();
  assert.deepEqual(evs(a.c, 'ActorStatsDynamic').map((e) => (e['hp'] as Body)['c']), [11], 'A sees the variant\'s health only');
  assert.deepEqual(evs(b.c, 'ActorStatsDynamic').map((e) => (e['hp'] as Body)['c']), [60], 'B sees the original\'s health only');
  assert.equal('vphase' in evs(a.c, 'ActorStatsDynamic')[0]!, false, 'a client never learns a variant exists');

  // OT3-562: the copy's combat memory and target (GetAttacked / GetTarget for the phase's
  // client-class scripts) reach phase K only, bounded, and touch no shared disposition.
  a.c.inbox.events.length = 0; b.c.inbox.events.length = 0;
  peer.sendEvent('ActorDisposition', { ref: R(50), cellKey: CELL, epoch, vphase: K,
    cm: { fh: 9, att: true, al: false }, ap: { t: 1, tp: a.id } });
  await a.c.waitUntil(() => evs(a.c, 'ActorDisposition').length > 0, 'the K viewer gets the copy\'s mind');
  await settle();
  const mind = evs(a.c, 'ActorDisposition')[0]!;
  assert.equal('vphase' in mind, false, 'stripped of the variant\'s name');
  assert.deepEqual([(mind['cm'] as Body)['att'], (mind['cm'] as Body)['fh'], (mind['ap'] as Body)['tp']], [true, 4, a.id]);
  assert.equal('disposition' in mind, false, 'no shared disposition rides it');
  assert.equal(evs(b.c, 'ActorDisposition').length, 0, 'the base viewer\'s original was never attacked');

  // The pose stream: the peer sends the variant under the original's ref in K's batch.
  for (const x of [a, b]) x.c.inbox.actorBatches.length = 0;
  for (let i = 0; i < 6; i++) {
    peer.sendActorMoveBatch(epoch + kId * TAG, [entry(50)]);
    peer.sendActorMoveBatch(epoch + baseId * TAG, [entry(50)]);
  }
  // OT3-674: waited for, not slept for. `settle(500)` and then "exactly 6" failed whenever the
  // twelve relays took longer than half a second (a loaded machine); the pause left is only for
  // a batch that should NOT come.
  const solidOf = (c: TestClient) => c.inbox.actorBatches.filter((x) => x.batch.entries.every((e) => e.ref.contentFile !== -2));
  await until(() => a.c.inbox.actorBatches.length >= 6 && solidOf(b.c).length >= 6, 'both viewers have their six batches');
  await settle();
  assert.equal(a.c.inbox.actorBatches.length, 6, 'A gets K\'s batches only (byte-relayed)');
  // OT3-274: A is fighting the variant, so B (base) also gets K's batch as GHOST copies (net-addressed).
  const solid = solidOf(b.c);
  assert.equal(solid.length, 6, 'B gets the original\'s only (plus ghost copies)');

  // Death: A sees it and is credited; B does not; the shared cell doc is untouched.
  const deaths: VariantDeath[] = [];
  const kills: number[][] = [];
  server.world.onVariantDeath = (d) => deaths.push(d);
  server.world.onKill = (k) => kills.push(k.witnesses);
  a.c.inbox.events.length = 0; b.c.inbox.events.length = 0; peer.inbox.events.length = 0;
  // Finding 2905: the blow a copy died of goes with its death, bounded as a bar report's is.
  peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch, vphase: K, deathNo: 1, killedRecordId: 'smuggler', hit: { x: 1.4, y: 2, z: 3, extra: 'x' }, arm: 'Thunderclap' });
  peer.sendEvent('ActorDeath', { ref: R(50), cellKey: CELL, epoch, vphase: K, deathNo: 1, killedRecordId: 'smuggler' }); // duplicate
  await a.c.waitUntil(() => evs(a.c, 'ActorDeath').length > 0, 'the K viewer sees the death');
  await settle();
  assert.equal(evs(a.c, 'ActorDeath').length, 1);
  assert.deepEqual([evs(a.c, 'ActorDeath')[0]!['hit'], evs(a.c, 'ActorDeath')[0]!['arm']], [{ x: 1, y: 2, z: 3 }, undefined], 'finding 2905');
  assert.equal(evs(b.c, 'ActorDeath').length, 0, 'the original still stands in B\'s world');
  assert.equal(evs(b.c, 'WorldKillCount').length, 0);
  // OT3-549: the holder's engine counted the copy's death; the world's tally (the peer's) did not move.
  await peer.waitUntil(() => evs(peer, 'WorldKillCount').length > 0, 'the holder is told the world tally');
  assert.deepEqual(evs(peer, 'WorldKillCount').map((e) => [e['refId'], e['count']]), [['smuggler', 0]],
    'the peer is held to the world tally (0), once: a private kill is not the world\'s GetDeadCount');
  // Finding 1465: the number names the body: the copy to its holder, to its player the one actor they see.
  assert.deepEqual([peer, a.c].map((c) => evs(c, 'WorldKillCount').map((e) => [e['ref'], e['vphase']])), [[[R(50), K]], [[R(50), undefined]]]);
  assert.deepEqual(deaths.map((d) => [d.refKey, d.phase, d.recordId, d.witnesses]), [[ORIG, K, 'smuggler', [a.id]]], 'exposed as original refKey + phase');
  assert.deepEqual(kills, [[a.id]]);
  const after = await resync();
  assert.equal(((after.state['deaths'] as string[]) ?? []).includes(ORIG), false, 'not recorded dead in the shared cell');
  assert.equal('variants' in after.state, false, 'a dead variant is not stood up again');
  assert.deepEqual((after.state['phaseRefs'] as Record<string, string[]>)[ORIG], ['base'], 'its corpse keeps K away from the original');

  // A report about a variant the server no longer has is dropped, never relayed as the original.
  server.world.retireVariant(CELL, ORIG, K);
  await settle();
  b.c.inbox.events.length = 0;
  peer.sendEvent('ActorStatsDynamic', { ref: R(50), cellKey: CELL, epoch, vphase: K, hp: { c: 1, b: 60 }, mp: { c: 0, b: 0 }, ft: { c: 1, b: 1 } });
  await settle();
  assert.equal(evs(b.c, 'ActorStatsDynamic').length, 0);
});

test('wired: teardown when phase K empties; a re-read (restarted) peer rebuilds it with its last bars', async (t) => {
  const { server, peer, epoch, join, peerState, resync } = await world(t);
  const a = await join('Avis');
  await join('Brannoc');
  server.phaseFacts.set(a.charId, CELL, 'c:43:0', { t: 'enabled' });
  await settle();
  const K = server.phases.keyOf(a.charId, CELL)!;

  await peerState(() => server.world.requestVariant(CELL, ORIG, K));
  peer.sendEvent('ActorStatsDynamic', { ref: R(50), cellKey: CELL, epoch, vphase: K, hp: { c: 17, b: 60 }, mp: { c: 2, b: 5 }, ft: { c: 3, b: 9 } });
  await settle();
  // A restarted peer re-reads the cell (its grant asks: ResyncRequest) and gets the variant back.
  const rebuilt = await resync();
  assert.deepEqual(rebuilt.state['variants'], [{ ref: ORIG, phase: K, seed: { hp: { c: 17, b: 60 }, mp: { c: 2, b: 5 }, ft: { c: 3, b: 9 } } }]);

  assert.equal(server.world.sweepVariants(), 0, 'K still has a member here');
  // A walks far away: nobody in K is in or beside the cell any more.
  a.c.sendCellChange('20,20', 20 * 8192 + 100, 20 * 8192 + 100, 0);
  await a.c.waitUntil(() => server.roster.inWorld().some((p) => p.name === 'Avis' && p.cellKey === '20,20'), 'moved');
  let swept = -1;
  const { state } = await peerState(() => { swept = server.world.sweepVariants(); });
  assert.equal(swept, 1);
  assert.equal('variants' in state, false, 'torn down: the holder is sent the cell without it');
  assert.equal(((state['phaseRefs'] as Record<string, string[]> | undefined) ?? {})[ORIG], undefined, 'the original is back in every phase');
  assert.equal(server.world.variants.size, 0);
});

test('finding 864 pure: a copy its own script raised can die again on a new peer, which counts its deaths from 1', () => {
  const r = new VariantRegistry();
  r.request('c', 'c:1:0', 'K');
  assert.equal(r.noteDeath('c', 'c:1:0', 'K', 1), true);
  assert.equal(r.noteRevive('c', 'c:1:0', 'K'), true);
  assert.equal(r.noteDeath('c', 'c:1:0', 'K', 1), true, 'its second life ends: the kill counts');
  assert.equal(r.noteDeath('c', 'c:1:0', 'K', 1), false, 'said twice');
});

test('finding 864 wired: a new peer stands a private copy up where it was, as it was, against whom it was fighting', async (t) => {
  const { server, peer, epoch, join, peerState, resync } = await world(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  for (const c of [a, b]) server.phaseFacts.set(c.charId, CELL, 'c:43:0', { t: 'enabled' });
  await settle();
  const K = server.phases.keyOf(a.charId, CELL)!;
  assert.equal(server.phases.keyOf(b.charId, CELL), K, 'two friends in one private fight');
  await peerState(() => server.world.requestVariant(CELL, ORIG, K, { combat: a.id }));
  const row = async () => ((await resync()).state['variants'] as Body[])[0]!;
  const say = (body: Body) => peer.sendEvent('ActorAI', { ref: R(50), cellKey: CELL, epoch, vphase: K, ...body } as never);
  assert.equal((await row())['fight'], undefined, 'nothing reported yet: the fight it was forked for');

  const fx = [{ id: 'paralysis', effects: [0], mags: [1], elapsed: 3 }];
  const copy = { ref: R(50), vphase: K, x: 900, y: 800, z: 70, rotZ: 1.5, ai: { fight: 100, flee: 0, alarm: 0 }, disp: 12, fx };
  a.c.sendEvent('ActorSnapshot', { cellKey: CELL, epoch, actors: [], copies: [{ ...copy, x: 1 }] } as never); // not a player's to say
  peer.sendEvent('ActorSnapshot', { cellKey: CELL, epoch, actors: [], copies: [copy, { ...copy, vphase: 'nobody' }, { ...copy, x: 'far' }, 7] } as never);
  say({ combat: b.id }); // it turned on the friend
  await settle();
  const r1 = await row();
  assert.deepEqual(r1['pose'], { x: 900, y: 800, z: 70, rotZ: 1.5 });
  assert.deepEqual([r1['ai'], r1['disp'], r1['fx']], [{ fight: 100, flee: 0, alarm: 0 }, 12, fx]);
  assert.equal(r1['fight'], b.id, 'it goes on with the friend, not with who struck first');
  say({ combat: false }); // calmed
  await settle();
  assert.equal((await row())['fight'], false, 'a calmed copy does not attack again');
});

test('wired: no variant anywhere = the peer\'s cell state is byte-identical with and without the registry consulted', async (t) => {
  const { server, join, resync } = await world(t);
  const a = await join('Avis');
  server.phaseFacts.set(a.charId, CELL, 'c:43:0', { t: 'enabled' });
  await settle();
  const one = JSON.stringify((await resync()).state);
  const K = server.phases.keyOf(a.charId, CELL)!;
  server.world.requestVariant(CELL, ORIG, K);
  await settle();
  server.world.retireVariant(CELL, ORIG, K);
  await settle();
  const two = JSON.stringify((await resync()).state);
  assert.equal(two, one, 'request + retire leaves no trace');
});

// OT3-679: the holder reports a copy's fight as ActorAI with the original's ref + vphase (actors.lua
// noteCombat). Its phase sees it (a Combat package on their copy: rest refused, battle music), and
// when the copy is retired the server says combat=false to whoever was shown the fight: at once if
// they still hear the cell, else after their next cell state of it.
test('OT3-679 wired: a copy\'s fight reaches its phase only; a retire calms it now, or on the next entry', async (t) => {
  const { server, peer, epoch, join } = await world(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  server.phaseFacts.set(a.charId, CELL, 'c:43:0', { t: 'enabled' });
  await settle();
  const K = server.phases.keyOf(a.charId, CELL)!;
  assert.deepEqual(server.world.requestVariant(CELL, ORIG, K, { combat: a.id }), { ok: true });
  await settle();

  const fight = () => peer.sendEvent('ActorAI', { ref: R(50), cellKey: CELL, epoch, vphase: K, combat: a.id });
  const calmOf = (c: TestClient) => evs(c, 'ActorAI').filter((e) => e['combat'] === false);
  a.c.inbox.events.length = 0; b.c.inbox.events.length = 0;
  fight();
  await a.c.waitUntil(() => evs(a.c, 'ActorAI').some((e) => e['combat'] === a.id), 'A sees the copy fight');
  await settle();
  assert.equal('vphase' in evs(a.c, 'ActorAI')[0]!, false, 'without the variant\'s name');
  assert.equal(evs(b.c, 'ActorAI').length, 0, 'B (base) never hears the copy\'s fight');

  // 1. retired while A stands there: calm at once, to A only.
  a.c.inbox.events.length = 0; b.c.inbox.events.length = 0;
  assert.equal(server.world.retireVariant(CELL, ORIG, K, 'test'), true);
  await a.c.waitUntil(() => calmOf(a.c).length === 1, 'A is told the original is calm');
  const calm = calmOf(a.c)[0]!;
  assert.deepEqual(calm['ref'], { __refnum: { index: 50, contentFile: 0 } });
  assert.equal(calm['cellKey'], CELL);
  await settle();
  assert.equal(evs(b.c, 'ActorAI').length, 0, 'B was never shown the fight: nothing to calm');

  // 2. a fight A walks away from: the calm waits for A's next cell state of the cell.
  assert.deepEqual(server.world.requestVariant(CELL, ORIG, K, { combat: a.id }), { ok: true });
  await settle();
  fight();
  await a.c.waitUntil(() => evs(a.c, 'ActorAI').some((e) => e['combat'] === a.id), 'the second fight');
  a.c.sendCellChange('20,20', 20 * 8192 + 4096, 20 * 8192 + 4096, 0);
  await a.c.waitUntil(() => server.roster.inWorld().some((p) => p.id === a.id && p.cellKey === '20,20'), 'A far away');
  a.c.inbox.events.length = 0;
  server.world.retireVariant(CELL, ORIG, K, 'test'); // (or the sweep already did: phase_empty)
  await settle(300);
  assert.equal(calmOf(a.c).length, 0, 'not to a client that has no copy loaded');
  a.c.sendCellChange(CELL, 4096, 4096, 0);
  await a.c.waitUntil(() => calmOf(a.c).length === 1, 'calm on the way back in');
  const order = a.c.inbox.events.map((e) => e.name);
  assert.ok(order.indexOf('WorldCellState') < order.indexOf('ActorAI'), 'after the cell state, never before it');
  await settle();
  assert.equal(calmOf(a.c).length, 1, 'once');

  // 3. a calm (combat=false) from the holder ends it: nothing owed after a retire.
  assert.deepEqual(server.world.requestVariant(CELL, ORIG, K, { combat: a.id }), { ok: true });
  await settle();
  a.c.inbox.events.length = 0;
  fight();
  await a.c.waitUntil(() => evs(a.c, 'ActorAI').some((e) => e['combat'] === a.id), 'the third fight');
  peer.sendEvent('ActorAI', { ref: R(50), cellKey: CELL, epoch, vphase: K, combat: false });
  await a.c.waitUntil(() => calmOf(a.c).length === 1, 'the holder\'s own calm is relayed');
  server.world.retireVariant(CELL, ORIG, K, 'test');
  await settle(300);
  assert.equal(calmOf(a.c).length, 1, 'no second calm: the copy was not fighting when it went');
});

test('OT3-720 wired: a copy\'s Say, combat voice, AI-done, travel and feelings reach its phase only; the original\'s shared base is untouched', async (t) => {
  const { server, peer, epoch, join } = await world(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  server.phaseFacts.set(a.charId, CELL, 'c:43:0', { t: 'enabled' });
  await settle();
  const K = server.phases.keyOf(a.charId, CELL)!;
  assert.deepEqual(server.world.requestVariant(CELL, ORIG, K, { combat: a.id }), { ok: true });
  await settle();
  // The original's own beat sets the shared base first.
  peer.sendEvent('ActorDisposition', { ref: R(50), cellKey: CELL, epoch, disposition: 40, ai: { fight: 30, flee: 30, alarm: 0 } });
  await b.c.waitUntil(() => evs(b.c, 'ActorDisposition').length > 0, 'B gets the original\'s beat');
  assert.equal(server.world.sharedDispositionOf(ORIG), 40);

  a.c.inbox.events.length = 0; b.c.inbox.events.length = 0;
  peer.sendEvent('ActorSay', { ref: R(50), cellKey: CELL, epoch, vphase: K, file: 'vo\\d\\m\\atk_dm001.mp3', text: 'Die!' });
  peer.sendEvent('ActorSay', { ref: R(50), cellKey: CELL, epoch, vphase: K, file: 'vo\\d\\m\\hlo_dm001.mp3', text: 'x', voice: true });
  peer.sendEvent('ActorAI', { ref: R(50), cellKey: CELL, epoch, vphase: K, done: true });
  peer.sendEvent('ActorAI', { ref: R(50), cellKey: CELL, epoch, vphase: K, travel: { x: 10, y: 20, z: 0 } });
  peer.sendEvent('ActorDisposition', { ref: R(50), cellKey: CELL, epoch, vphase: K, disposition: 5, ai: { fight: 90, flee: 0, alarm: 100 } });
  await a.c.waitUntil(() => evs(a.c, 'ActorSay').length === 2 && evs(a.c, 'ActorAI').length === 2 && evs(a.c, 'ActorDisposition').length === 1,
    'the K viewer gets every note about the copy');
  await settle();
  for (const name of ['ActorSay', 'ActorAI', 'ActorDisposition']) {
    for (const e of evs(a.c, name)) {
      assert.equal('vphase' in e, false, `${name}: without the variant's name`);
      assert.deepEqual(e['ref'], R(50), `${name}: as the original, the K viewer's object for the copy`);
    }
    assert.equal(evs(b.c, name).length, 0, `${name}: the base viewer never hears the copy`);
  }
  assert.deepEqual(evs(a.c, 'ActorSay').map((e) => [e['text'], e['voice'] === true]), [['Die!', false], ['x', true]]);
  assert.deepEqual(evs(a.c, 'ActorAI').map((e) => e['done'] === true || (e['travel'] as Body | undefined)?.['x'] === 10), [true, true]);
  const feel = evs(a.c, 'ActorDisposition')[0]!;
  assert.equal(feel['disposition'], 5, 'the copy\'s disposition, for its phase');
  assert.equal((feel['ai'] as Body)['fight'], 90);
  assert.equal(server.world.sharedDispositionOf(ORIG), 40, 'the original\'s shared base is not the copy\'s');

  // The original's own beats still set its shared base.
  b.c.inbox.events.length = 0;
  peer.sendEvent('ActorDisposition', { ref: R(50), cellKey: CELL, epoch, disposition: 41 });
  await b.c.waitUntil(() => evs(b.c, 'ActorDisposition').length > 0, 'B gets the original\'s next beat');
  assert.equal(server.world.sharedDispositionOf(ORIG), 41);

  // A copy the server no longer has: its notes go nowhere.
  server.world.retireVariant(CELL, ORIG, K, 'test');
  await settle();
  a.c.inbox.events.length = 0; b.c.inbox.events.length = 0;
  peer.sendEvent('ActorSay', { ref: R(50), cellKey: CELL, epoch, vphase: K, file: 'f', text: 'late' });
  await settle(300);
  assert.equal(evs(a.c, 'ActorSay').length + evs(b.c, 'ActorSay').length, 0, 'a stale copy\'s line is never relayed as the original');
});
