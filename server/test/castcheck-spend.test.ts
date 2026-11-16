// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-627: an honest cast is never counted unpaid, whichever path its magicka claim takes.
// castCheck (core/castcheck.ts) pairs a CombatCast with a magicka spend claimed within
// UNPAID_WINDOW_MS. The spend was heard only while the peer ruled the player's bars, so a cast
// whose claim landed on the client-ruled path read as unpaid. The worst case is the Recall
// (s452): cast in a held cell, land in a cell the peer does not hold, and the claim, which
// identity.lua still sends as a partial `{mp: {c, b, d}}`, was dropped whole.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { metrics } from '../src/metrics';
import { UNPAID_WINDOW_MS } from '../src/core/castcheck';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-cast';
const count = (kind: string): number => metrics.castCheck.get({ kind }) ?? 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function world(t: { after(fn: () => unknown): void }, withPeer: boolean) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } },
  });
  t.after(() => server.close());
  let peer: TestClient | undefined;
  if (withPeer) {
    peer = await TestClient.simPeer(server.port, PEER_PASS);
    peer.sendCellChange('0,0', 0, 0, 0); // the peer holds 0,0 only
    await peer.waitEvent('ActorAuthorityGrant');
    t.after(() => peer!.close());
  }
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const welcome = await a.joinAsNew('Mage');
  a.playerId = welcome['playerId'] as number;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  // The full triple once, as identity.lua's first snapshot: the doc has bars to spend from.
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 100, b: 100 }, mp: { c: 50, b: 50 }, ft: { c: 80, b: 100 } });
  await sleep(200);
  return { server, peer, a };
}

// The judge runs on the server's 2 s tick once a cast's window has closed.
async function judged(before: { paid: number; unpaid: number }, n: number): Promise<{ paid: number; unpaid: number }> {
  const until = Date.now() + UNPAID_WINDOW_MS + 6_000;
  for (;;) {
    const d = { paid: count('paid') - before.paid, unpaid: count('unpaid') - before.unpaid };
    if (d.paid + d.unpaid >= n || Date.now() > until) return d;
    await sleep(200);
  }
}
const snap = () => ({ paid: count('paid'), unpaid: count('unpaid') });
const cast = (a: TestClient, spellId: string) =>
  a.sendEvent('CombatCast', { spellId, casterId: a.playerId!, kind: 'spell' });

test('an honest Recall out of a held cell into an unheld one is paid, not unpaid', async (t) => {
  const { peer, a } = await world(t, true);
  // The player drives and the peer reports their avatar: the peer rules the bars.
  let seq = 0;
  const input = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(input));
  const reporter = setInterval(() => peer!.sendEvent('AvatarStatsBatch', {
    entries: [{ id: a.playerId, hp: { c: 100, b: 100 }, mp: { c: 50, b: 50 }, ft: { c: 80, b: 100 } }],
  }), 100);
  t.after(() => clearInterval(reporter));
  await a.waitEvent('SelfStats');

  const before = snap();
  cast(a, 'recall');
  // The Recall lands in a cell the peer does not hold, before the client's spend claim goes
  // out; its next report there drops the freshness mark (playerstate.ts holderOf).
  a.sendCellChange('9,9', 9 * 8192 + 100, 9 * 8192 + 100, 0);
  await sleep(400);
  // identity.lua: its own peer clock is still fresh, so it sends only what it changed.
  a.sendEvent('PlayerStatsDynamic', { mp: { c: 32, b: 50, d: -18 } });
  const d = await judged(before, 1);
  assert.deepEqual(d, { paid: 1, unpaid: 0 }, 'the Recall paid 18 magicka: it is not an unpaid cast');
});

test('a cast whose spend lands on the client-ruled path is paid; a cast with no spend is still unpaid', async (t) => {
  const { a } = await world(t, false); // nobody reports the avatar: the client's bars rule
  const b0 = snap();
  cast(a, 'fireball');
  await sleep(300);
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 100, b: 100 }, mp: { c: 35, b: 50, d: -15 }, ft: { c: 80, b: 100 } });
  assert.deepEqual(await judged(b0, 1), { paid: 1, unpaid: 0 }, 'a spend claimed with d is a paid cast');

  // An older client without `d`: the drop against the stored bar is the spend.
  const b1 = snap();
  cast(a, 'fireball');
  await sleep(300);
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 100, b: 100 }, mp: { c: 20, b: 50 }, ft: { c: 80, b: 100 } });
  assert.deepEqual(await judged(b1, 1), { paid: 1, unpaid: 0 }, 'a magicka drop with no d is a paid cast');

  // A free cast (a modified client): no spend at all, or a claim that only raises the bar.
  const b2 = snap();
  cast(a, 'fireball');
  await sleep(300);
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 100, b: 100 }, mp: { c: 30, b: 50, d: 10 }, ft: { c: 80, b: 100 } });
  assert.deepEqual(await judged(b2, 1), { paid: 0, unpaid: 1 }, 'a cast with no magicka spent is still counted unpaid');
});
