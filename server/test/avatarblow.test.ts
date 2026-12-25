// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1093: a player's melee swing at a peer-held actor was rolled twice -- by the owner's engine on
// its puppet (cosmetic) and by the avatar on the peer (the one that lands) -- and the owner saw
// only the first: a predicted connect that never landed, or nothing at all for a miss. The peer
// now says how its roll went (AvatarBlow {id, ok}); the owner gets SelfBlow {ok} and plays
// vanilla's miss cue (combat.lua / puppet.lua). World peer only, the owner only, bounded.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';

async function world(t: { after(fn: () => unknown): void }) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const welcome = await a.joinAsNew('Swinger');
  a.playerId = welcome['playerId'] as number;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  return { server, peer, a };
}

const settle = () => new Promise((r) => setTimeout(r, 300));

test('the peer\'s roll on an avatar\'s blow reaches its owner, a miss and a hit alike; forgeries do not', async (t) => {
  const { server, peer, a } = await world(t);
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  const wb = await b.joinAsNew('Forger');
  b.playerId = wb['playerId'] as number;
  await b.waitEvent('PlayerList');

  peer.sendEvent('AvatarBlow', { id: a.playerId, ok: false });
  assert.deepEqual((await a.waitEvent('SelfBlow')).value, { ok: false });
  peer.sendEvent('AvatarBlow', { id: a.playerId, ok: true });
  assert.deepEqual((await a.waitEvent('SelfBlow')).value, { ok: true });

  b.sendEvent('AvatarBlow', { id: a.playerId, ok: false }); // not the peer: a client cannot make A hear a miss
  peer.sendEvent('AvatarBlow', { id: a.playerId, ok: 'no' }); // not a verdict
  peer.sendEvent('AvatarBlow', { id: a.playerId }); // no verdict at all
  peer.sendEvent('AvatarBlow', { id: 9999, ok: false }); // nobody
  await settle();
  await assert.rejects(a.waitEvent('SelfBlow', () => true, 200), 'nothing else must be forwarded');
  // ...and the verdict goes to the avatar's owner only, never to the player who sent it nor a bystander.
  await assert.rejects(b.waitEvent('SelfBlow', () => true, 200), 'a bystander hears no verdict');
});

test('finding 1918: the verdict says whom the blow struck, and only that', async (t) => {
  const { peer, a } = await world(t);
  const said = async (body: Record<string, unknown>) => {
    peer.sendEvent('AvatarBlow', { id: a.playerId, ...body } as never);
    return (await a.waitEvent('SelfBlow')).value;
  };
  const ref = { __refnum: { index: 4711, contentFile: 0 } };
  assert.deepEqual(await said({ ok: false, ref }), { ok: false, ref });
  assert.deepEqual(await said({ ok: true, net: 77 }), { ok: true, net: 77 });
  assert.deepEqual(await said({ ok: false, pid: a.playerId }), { ok: false, pid: a.playerId });
  assert.deepEqual(await said({ ok: false, pid: 9999 }), { ok: false }, 'nobody by that number');
  assert.deepEqual(await said({ ok: false, net: 'x', more: 1 }), { ok: false }, 'nothing else is passed on');
});

test('finding 2061: a critical blow is told with the verdict on the blow that landed', async (t) => {
  const { peer, a } = await world(t);
  const said = async (body: Record<string, unknown>) => {
    peer.sendEvent('AvatarBlow', { id: a.playerId, ...body } as never);
    return (await a.waitEvent('SelfBlow')).value;
  };
  assert.deepEqual(await said({ ok: true, net: 77, crit: 3 }), { ok: true, net: 77, crit: 3 });
  assert.deepEqual(await said({ ok: true, crit: 2 }), { ok: true, crit: 2 }, 'an arrow: the sound alone');
  assert.deepEqual(await said({ ok: false, crit: 3 }), { ok: false }, 'a miss is never one');
  assert.deepEqual(await said({ ok: true, crit: 9 }), { ok: true });
});

test('the per-owner budget caps a flood of verdicts at 10 per second', async (t) => {
  const { peer, a } = await world(t);
  for (let i = 0; i < 30; i++) peer.sendEvent('AvatarBlow', { id: a.playerId, ok: false });
  await settle();
  let n = 0;
  for (;;) {
    try { await a.waitEvent('SelfBlow', () => true, 100); n++; } catch { break; }
  }
  assert.equal(n, 10);
});
