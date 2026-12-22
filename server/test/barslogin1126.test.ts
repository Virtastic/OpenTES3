// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2285 (sp-with-friends 1126): the points a running Fortify or Drain holds of a bar were saved in
// the bar, and the effect went on again after the login: they counted twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PlayerStore, type DynamicStatDoc, type PlayerDoc } from '../src/persist/playerstore';
import { avatarStateBody } from '../src/core/playerstate';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-1';
type Bars = Record<'hp' | 'mp' | 'ft', DynamicStatDoc>;
const FULL: Bars = { hp: { c: 60, b: 60 }, mp: { c: 60, b: 60 }, ft: { c: 180, b: 180 } };
const attributes = { strength: 50, intelligence: 60, willpower: 40, agility: 40, speed: 40, endurance: 50, personality: 40, luck: 40 };

/** spelleffects.cpp / stat.cpp: the effect put on a bar (a Fortify adds, a Drain takes). */
const effectOn = (d: DynamicStatDoc, points: number) => d.c + points;

async function relog(bars: Partial<Bars>): Promise<Bars> {
  const dir = tmpDataDir();
  const store = new PlayerStore(dir);
  store.update('c1126', (d: PlayerDoc) => { d.stats = { level: 8, attributes, dynamic: { ...FULL, ...bars } } as PlayerDoc['stats']; });
  await store.close();
  const again = new PlayerStore(dir);
  const doc = await again.get('c1126');
  await again.close();
  return doc!.stats!.dynamic!;
}

test('a worn Fortify Health 50, hurt to 90 of 60+50: 90 after the login, and after ten of them', async () => {
  let c = 90;
  for (let k = 0; k < 10; k++) c = effectOn((await relog({ hp: { c, b: 60, e: 50 } })).hp, 50);
  assert.equal(c, 90);
});

test('under a Drain Health 30 a character at 30 of 60 logs in alive, at 30', async () => {
  assert.equal(effectOn((await relog({ hp: { c: 30, b: 60, e: -30 } })).hp, -30), 30);
});

test('magicka and fatigue keep their points the same way, and what the maximum has no room for is not given', async () => {
  const d = await relog({ mp: { c: 70, b: 60, e: 40 }, ft: { c: 170, b: 180, e: -40 } });
  assert.equal(effectOn(d.mp, 40), 70);
  assert.equal(d.ft.c, 180, 'a drain gives back up to the maximum, as its end does');
});

test('a bar the Fortify alone still held is not a death at the login, and a dead character stays dead', async () => {
  assert.equal((await relog({ hp: { c: 20, b: 60, e: 50 } })).hp.c, 1);
  assert.equal((await relog({ hp: { c: 0, b: 60, e: -30 } })).hp.c, 0);
});

test('without a running effect nothing changes, and the points are not kept past the login', async () => {
  const d = await relog({ hp: { c: 31, b: 60 }, mp: { c: 60, b: 60, e: 10 } });
  assert.deepEqual(d.hp, { c: 31, b: 60 });
  assert.equal(d.mp.e, undefined);
});

test('a body the peer builds again gets the bar without the effect; a refresh carries no bar', () => {
  const doc = { stats: { level: 8, dynamic: { ...FULL, hp: { c: 90, b: 60, e: 50 } } } } as unknown as PlayerDoc;
  const seed = avatarStateBody(1, doc, 0, { bars: true }) as unknown as { stats: { dynamic: Bars } };
  assert.deepEqual(seed.stats.dynamic.hp, { c: 40, b: 60 });
  assert.equal(doc.stats!.dynamic!.hp.c, 90, 'the record itself is as it was');
});

test('live: the peer says how much of a bar is the effect, a claim keeps it, a rejoin gets the bar without it', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  a.playerId = (await a.joinAsNew('Runner'))['playerId'] as number;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  peer.sendEvent('AvatarStatsBatch', { entries: [{ id: a.playerId,
    hp: { c: 90, b: 60, m: 110, e: 50 }, mp: { c: 100, b: 60, m: 100, e: 40 }, ft: { c: 180, b: 180 } }] });
  await a.waitEvent('SelfStats', (v) => (v as { hp?: { c?: number } })?.hp?.c === 90);
  a.sendEvent('PlayerStatsDynamic', { mp: { c: 90, b: 60, d: -10 } });
  await peer.waitEvent('AvatarRestore', (v) => (v as { mp?: { c?: number } })?.mp?.c === 90);
  // A second peer-side body (a restarted peer) is seeded from the live record.
  peer.close();
  const next = await TestClient.simPeer(server.port, PASS, 'Peer2');
  t.after(() => next.close());
  const seed = await next.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === a.playerId);
  const dyn = (seed.value as { stats: { dynamic: Bars } }).stats.dynamic;
  assert.equal(dyn.hp.c, 40, '90 of which 50 is the Fortify');
  assert.equal(dyn.mp.c, 50, '90 after the cast, of which 40 is the Fortify');
});
