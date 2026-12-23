// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2031: a stronghold's building site has 146 stones, each hidden or shown by its own script
// from its player's journal. Every stone is a fact, and with every fact the simulator was sent the whole cell.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { RetagBurst } from '../src/phase/retagburst';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-1', CELL = '0,0';
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const ref = (i: number) => `c:${i}:0`;
type Body = { cellKey: string; phaseRefs?: Record<string, string[]> };

async function world(t: test.TestContext) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(t), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { harness: true } } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS, 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body).cellKey === CELL);
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Avis');
  a.sendCellChange(CELL, 4096, 4096, 0);
  await a.waitUntil(() => server.roster.inWorld().some((p) => p.name === 'Avis' && p.cellKey === CELL), 'arrived');
  server.world.peerHolds = (ck) => ck === CELL;
  await settle();
  peer.inbox.events.length = 0;
  const charId = server.roster.inWorld().find((p) => p.name === 'Avis')!.charId;
  const states = () => peer.inbox.events.filter((e) => e.name === 'WorldCellState' && (e.value as Body).cellKey === CELL).map((e) => e.value as Body);
  const tags = () => peer.inbox.events.filter((e) => e.name === 'AvatarPhase').map((e) => (e.value as { phase: string }).phase);
  return { server, peer, charId, states, tags };
}

test('finding 2031: sixty stones switched one after the other are a handful of cell states, and the last holds all', async (t) => {
  const { server, charId, states, tags } = await world(t);
  const from = Date.now();
  for (let i = 1; i <= 60; i++) { server.phaseFacts.set(charId, CELL, ref(i), { t: 'disabled' }); await settle(15); }
  const took = Date.now() - from;
  await settle(700);
  const all = states();
  // 100, 200, 400 and then every 500 ms, the first at once and the last after the row.
  assert.ok(all.length >= 2 && all.length <= 6 + Math.ceil(took / 500), `${all.length} cell states in ${took} ms for 60 switches`);
  const last = Object.entries(all.at(-1)!.phaseRefs ?? {});
  assert.equal(last.length, 60, 'the last one names every stone');
  assert.equal(tags().at(-1), server.phases.keyOf(charId, CELL), 'and the body wears the key of the same moment');
  assert.ok(last.every(([, k]) => !k.includes(tags().at(-1)!)), 'hidden from the one who hid them');
});

test('finding 2031: one switch still goes at once, and a death does not wait behind a row', async (t) => {
  const { server, charId, states } = await world(t);
  server.phaseFacts.set(charId, CELL, ref(1), { t: 'disabled' });
  await settle(60);
  assert.equal(states().length, 1, 'the first is not held back');
  server.phaseFacts.set(charId, CELL, ref(2), { t: 'disabled' });
  server.phaseFacts.set(charId, CELL, ref(3), { t: 'dead' });
  await settle(30);
  assert.equal(states().length, 2, 'the death went at once');
  assert.deepEqual(Object.keys(states().at(-1)!.phaseRefs ?? {}).sort(), [1, 2, 3].map(ref), 'and took the switch with it');
  await settle(300);
  assert.equal(states().length, 2, 'nothing was left waiting');
});

test('finding 2031: the gaps grow to half a second, and a quiet second starts afresh', () => {
  let now = 0;
  const sent: number[] = [];
  let timer: { at: number; fn: () => void } | undefined;
  const b = new RetagBurst({ now: () => now, send: () => { sent.push(now); }, after: (ms, fn) => { timer = { at: now + ms, fn }; return () => { timer = undefined; }; } });
  const step = (to: number, every: boolean) => { for (; now < to; now += 10) { if (timer && timer.at <= now) { const f = timer.fn; timer = undefined; f(); } if (every) b.gather('c'); } };
  step(2500, true);
  assert.deepEqual(sent, [0, 100, 300, 700, 1200, 1700, 2200]);
  step(4000, false);
  assert.deepEqual(sent.slice(7), [2700], 'the last switch is sent, then nothing');
  b.gather('c');
  assert.equal(sent.at(-1), 4000);
  b.gather('c');
  assert.equal(b.waits('c'), true);
  b.close();
  assert.equal(timer, undefined);
});
