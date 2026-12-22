// OT3-2218 (sp-with-friends 1123): the health maximum a level-up gives has tenths (Endurance x 0.1). The
// client declares them now (identity.lua snapDynamic, Lua runner); this pins the server's half: the claim
// under the sim peer and the next login keep them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleStateEvent, type StateCtx } from '../src/core/playerstate';
import { PlayerStore, type PlayerDoc } from '../src/persist/playerstore';
import type { Player } from '../src/core/players';
import { jsToL } from '../src/proto/lser';
import { tmpDataDir } from './helpers';

test('a level-up under the sim peer: 45 + 4.3 health is stored, sent to the avatar and read back as 49.3', async () => {
  const dir = tmpDataDir();
  const store = new PlayerStore(dir);
  await store.get('c1123');
  store.update('c1123', (d: PlayerDoc) => {
    d.stats = { level: 2, attributes: { strength: 47, endurance: 43, willpower: 40, agility: 40, intelligence: 40 },
      dynamic: { hp: { c: 45, b: 45 }, mp: { c: 40, b: 40 }, ft: { c: 170, b: 170 } } } as PlayerDoc['stats'];
  });
  const sent: { name: string; body: { hp?: { b: number } } }[] = [];
  const peer = { peer: { sendEvent: (name: string, body: never) => sent.push({ name, body }) } };
  const ctx = { store, roster: { viewersAndPeers: () => {}, interest: { near: () => {} } }, peerFor: () => peer, noteAnomaly: () => {} } as unknown as StateCtx;
  const player = { id: 9, name: 'v', accountKey: 'acct-1123', charId: 'c1123', cellKey: '0,0', inWorld: true, peerStatsAt: Date.now(),
    peer: { sendEvent: () => {} } } as unknown as Player;
  handleStateEvent(ctx, player, 'PlayerStatsDynamic', jsToL({ hp: { c: 49, b: 49.3, d: 4.3 } }) as never);
  assert.equal(store.getCached('c1123')?.stats?.dynamic?.hp?.b, 49.3);
  assert.equal(sent.find((e) => e.name === 'AvatarRestore')?.body.hp?.b, 49.3, 'the avatar');
  await store.close();
  const again = new PlayerStore(dir);
  assert.equal((await again.get('c1123'))?.stats?.dynamic?.hp?.b, 49.3, 'the next login');
  await again.close();
});

// Finding 1124: two level-ups seconds apart (enough skill increases for both, two short rests) are honest
// (finding 039 lets both levels in), and the second one's health was refused as base_step: one step per
// ten seconds, whatever its size. The budget is the points, so a ramp to 2000 is still refused.
test('finding 1124: the health of a second level-up seconds later is taken; a ramp is not', () => {
  const doc = { stats: { level: 3, attributes: { strength: 47, endurance: 43 }, dynamic: { hp: { c: 45, b: 45 }, mp: { c: 40, b: 40 }, ft: { c: 170, b: 170 } } } };
  const anomalies: string[] = [];
  const ctx = { store: { getCached: () => doc, update: (_c: string, f: (d: typeof doc) => void) => f(doc) },
    roster: { viewersAndPeers: () => {}, interest: { near: () => {} } }, peerFor: () => undefined, noteAnomaly: (_a: string, k: string) => anomalies.push(k) } as unknown as StateCtx;
  const player = { id: 9, name: 'v', accountKey: 'acct-1124', charId: 'c1124', cellKey: '0,0', inWorld: true, peerStatsAt: Date.now(), peer: { sendEvent: () => {} } } as unknown as Player;
  const claim = (b: number, d: number) => handleStateEvent(ctx, player, 'PlayerStatsDynamic', jsToL({ hp: { c: Math.floor(b), b, d } }) as never);
  claim(49.3, 4.3);
  claim(53.6, 4.3);
  assert.equal(doc.stats.dynamic.hp.b, 53.6);
  assert.deepEqual(anomalies, []);
  claim(100, 46);
  claim(150, 50);
  assert.equal(doc.stats.dynamic.hp.b, 100, 'sixty points in ten seconds, as before');
  assert.deepEqual(anomalies, ['base_step']);
});
