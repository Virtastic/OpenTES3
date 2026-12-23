// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1990: a quest moved somebody for A only, while a stranger stands beside the same person at home. The server
// remembers for ten minutes in which cells the simulator streams a person, by the person alone: seen at home (for B), whoever
// says they stand elsewhere was refused as a false claim. So A, who walks in where the quest sent them, could not talk to them,
// hit them or have their script heard until the next sample from there; and B could not at home, once A had been seen with them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import type { ActorEntry } from '../src/proto/movement';
import { metrics } from '../src/metrics';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-1', HOME = "ald-ruhn, venim manor private quarters", DEST = 'vivec, arena pit', OTHER = 'balmora, council club';
const INDEX = 249942, KEY = `c:${INDEX}:1`, R = { __refnum: { index: INDEX, contentFile: 1 } }, TAG = 16777216;
type Body = Record<string, unknown>;
const evs = (c: TestClient, name: string) => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as Body);
const step = (): ActorEntry => ({ ref: { index: INDEX, contentFile: 1 }, pose: { x: 100, y: 100, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 } });

async function world(t: test.TestContext) {
  const dataDir = tmpDataDir();
  writeFileSync(pathJoin(dataDir, 'phase-refs.json'), JSON.stringify({
    [HOME]: { [`c:${INDEX}:0`]: { id: 'bolvyn venim', ops: ['move'], stages: ['b5_venimhort:30'] } },
    [DEST]: { [`c:${INDEX}:0`]: { id: 'bolvyn venim', ops: ['move'], stages: ['b5_venimhort:30'], home: HOME } },
  }));
  writeFileSync(pathJoin(dataDir, 'actor-homes.json'), JSON.stringify({ [HOME]: { [`c:${INDEX}:0`]: 1 } }));
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dataDir;
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { harness: true }, time: { scale: 0 } } as never });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(async () => { await server.flush(); await server.close(); });
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  const epochs = new Map<string, number>();
  const hold = async (cellKey: string): Promise<number> => {
    if (!epochs.has(cellKey)) {
      peer.sendCellChange(cellKey, 100, 100, 0);
      epochs.set(cellKey, ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === cellKey)).value as { epoch: number }).epoch);
    }
    return epochs.get(cellKey)!;
  };
  const join = async (name: string, cellKey: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    const who = { c, name, charId: '', go: async (to: string) => {
      c.sendCellChange(to, 100, 100, 0);
      await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === to), `in ${to}`);
    } };
    await who.go(cellKey);
    who.charId = server.roster.inWorld().find((p) => p.name === name)!.charId;
    return who;
  };
  type Who = Awaited<ReturnType<typeof join>>;
  const talk = async (who: Who, cellKey: string): Promise<boolean> => {
    who.c.inbox.events = who.c.inbox.events.filter((e) => e.name !== 'DialogueLockResult');
    who.c.sendEvent('DialogueLock', { ref: R, cellKey, want: true });
    return ((await who.c.waitEvent('DialogueLockResult')).value as Body)['granted'] === true;
  };
  /** Twenty steps: the sample the server remembers is one batch in twenty. */
  const walk = async (cellKey: string, set?: number): Promise<void> => {
    const epoch = await hold(cellKey);
    for (let i = 0; i < 20; i++) peer.sendActorMoveBatch(epoch + (set ?? 0) * TAG, [step()]);
    await peer.waitUntil(() => server.world.actorStreamedIn(cellKey, KEY), `seen in ${cellKey}`);
  };
  /** b5_venimhort 30 on A's page: PositionCell. */
  const sentAway = async (who: Who): Promise<void> => {
    who.c.sendEvent('ScriptEffect', { ref: R, cellKey: HOME, kind: 'move', args: { x: 80, y: 100, z: 140, rotZ: 0, destCellKey: DEST }, script: 'bolvyn' });
    await who.c.waitUntil(() => server.world.viewerFacts?.(who.charId, HOME)?.[KEY]?.t === 'moved', 'the moved fact');
  };
  const copyIn = async (cellKey: string): Promise<number> => {
    await hold(cellKey);
    peer.inbox.events.length = 0;
    peer.sendEvent('ResyncRequest', { cellKey });
    const s = (await peer.waitEvent('ActorPhaseSets', (v) => (v as Body)['cellKey'] === cellKey)).value as { sets: Record<string, number> };
    const row = (evs(peer, 'WorldCellState').at(-1)!['variants'] as { ref: string; phase: string }[]).find((v) => v.ref === KEY)!;
    return s.sets[row.phase]!;
  };
  const refusals = (): number => metrics.wireChecks.get({ check: 'ref_cell', result: 'refused' }) ?? 0;
  return { server, peer, join, hold, talk, walk, sentAway, copyIn, refusals };
}

test('finding 1990: sent to the arena for A while B stands beside him at home: A talks to him there the moment they walk in', async (t) => {
  const { server, join, talk, walk, sentAway, refusals } = await world(t);
  const a = await join('Mover', HOME), b = await join('Stranger', HOME), c = await join('Third', DEST);
  await walk(HOME); // both see him at home
  await sentAway(a);
  await a.go(DEST);
  const before = refusals();
  assert.equal(await talk(a, DEST), true, 'refused: he is streamed at home, for others');
  assert.equal(server.world.actorStreamedElsewhere(DEST, KEY, server.roster.inWorld().find((p) => p.name === 'Mover')), false, 'nor does a blow miss him');
  assert.equal(refusals(), before, 'counted as a false claim');
  assert.equal(await talk(b, HOME), true);
  // Who has no such story has him at home: a claim that he stands in the arena stays refused.
  assert.equal(await talk(c, DEST), false);
});

test('finding 1990: only A has been seen with him lately, in the arena: B, who comes to his house, talks to him', async (t) => {
  const { server, join, talk, walk, sentAway, copyIn, refusals } = await world(t);
  const a = await join('Mover', HOME);
  await sentAway(a);
  await a.go(DEST);
  await walk(DEST, await copyIn(DEST));
  assert.equal(await talk(a, DEST), true);
  const b = await join('Stranger', HOME), before = refusals();
  assert.equal(await talk(b, HOME), true, 'refused: he is streamed in the arena, for A');
  assert.equal(server.world.actorStreamedElsewhere(HOME, KEY, server.roster.inWorld().find((p) => p.name === 'Stranger')), false);
  assert.equal(refusals(), before);
  // A made-up place is still refused, for either.
  await b.go(OTHER);
  assert.equal(await talk(b, OTHER), false);
  await a.go(OTHER);
  assert.equal(await talk(a, OTHER), false);
});

// The simulator finds a body by its number wherever it is loaded: a blow that does not say whose copy it is for lands on the one at home.
for (const room of [true, false]) for (const event of ['CombatHit', 'CombatSpellHit']) test(`finding 1990: ${event} in the arena while ${room ? 'the copy is on its way' : 'there is no room for a copy'}: never on the one beside B`, async (t) => {
  const { server, peer, join, hold, walk, sentAway } = await world(t);
  if (!room) (server.world as unknown as { variants: { request: () => unknown } }).variants.request = () => ({ ok: false, reason: 'cell_full' });
  const a = await join('Mover', HOME); await join('Stranger', HOME); await join('Third', DEST);
  await walk(HOME);
  a.c.sendEvent('PlayerInventory', { items: [{ id: 'sc_fireball', n: 2 }], isrc: 1 } as never);
  await a.c.waitUntil(() => server.playerStore.getCached(a.charId)?.inventory?.[0]?.id === 'sc_fireball', 'the scroll');
  await sentAway(a);
  await hold(DEST);
  peer.inbox.events.length = 0;
  await a.go(DEST);
  const strike = (): void => a.c.sendEvent(event, event === 'CombatHit'
    ? { target: { ref: R, cellKey: DEST }, damage: { health: 5 }, attack: { type: 'chop' }, successful: true, strength: 1, sourceType: 'melee', weapon: 'iron_dagger' }
    : { target: { ref: R, cellKey: DEST }, spellId: 'sc_fireball', casterId: 1, effects: [{ id: 'firedamage', magnitude: 5, duration: 1 }] });
  strike();
  await new Promise((r) => setTimeout(r, 150)); strike();
  a.c.sendEvent('DialogueLock', { ref: R, cellKey: DEST, want: true }); // behind the blows on the same line
  await a.c.waitEvent('DialogueLockResult');
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(evs(peer, event).filter((h) => h['vphase'] === undefined), []);
});
