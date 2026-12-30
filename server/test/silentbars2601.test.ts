// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3519 (finding 2601): what a potion or a cast did to the bars on a line that was already dead comes with the reconnect: once,
// on top of what the simulator says then, and never into another life. The page's half is in the Lua runner ("finding 2601").
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { MANIFEST, TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-1';
type Json = Record<string, unknown>;
type Bar = { c?: number; g?: number };
type T = { after(fn: () => unknown): void };
const settle = (ms = 400): Promise<void> => new Promise((r) => setTimeout(r, ms));
const bars = (hp: number, mp = 50) => ({ hp: { c: hp, b: 100 }, mp: { c: mp, b: 50 }, ft: { c: 80, b: 100 } });

async function boot(t: T) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 }, rules: { respawnDelaySeconds: 0 } as never } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  /** In the world with an outbox and driving; the simulator says nothing of the body until `report`. */
  const enter = async (known: boolean) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    c.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST, simulatesActors: true, outbox: 1 });
    await c.waitJson('SessionHelloOk');
    if (known) c.login('Drelas', 'hunter22'); else c.register('Drelas', 'hunter22');
    const w = await c.waitJson('SessionWelcome');
    c.playerId = w['playerId'] as number;
    c.sendJson({ t: 'SessionReady' });
    await c.waitEvent('PlayerList');
    if (!known) c.sendEvent('PlayerAppearance', { race: 'nord', head: 'h1', hair: 'r1', class: 'warrior', name: 'Drelas', isMale: true });
    c.sendCellChange('0,0', 10, 20, 30);
    if (!known) c.sendEvent('PlayerStatsDynamic', bars(100));
    await peer.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === c.playerId);
    let seq = 0;
    const drive = setInterval(() => { if (!c.isClosed) c.sendInput({ move: 1 }, ++seq); }, 100);
    t.after(() => clearInterval(drive));
    const say = async (hp: number, mp = 50): Promise<void> => {
      c.inbox.events = c.inbox.events.filter((e) => e.name !== 'SelfStats');
      peer.sendEvent('AvatarStatsBatch', { entries: [{ id: c.playerId, ...bars(hp, mp) }] });
      await c.waitEvent('SelfStats', (v) => (v as { hp?: Bar }).hp?.c === hp);
    };
    const restores = (): { hp?: Bar; mp?: Bar }[] => peer.inbox.events
      .filter((e) => e.name === 'AvatarRestore' && (e.value as { id?: number }).id === c.playerId).map((e) => e.value as { hp?: Bar; mp?: Bar });
    return { c, say, restores, told: (w['playerRecord'] as Json | null)?.['barClaims'] as { heard: number; life: number } | undefined };
  };
  return { peer, enter };
}

test('2601: the change nobody heard is asked for by its number and lands once, on top of the blows taken meanwhile', async (t) => {
  const { enter } = await boot(t);
  const a = await enter(false);
  await settle(200);
  await a.say(42);
  a.c.sendEvent('PlayerStatsDynamic', { hp: { c: 52, b: 100, d: 10 }, n: 1 }); // heard
  await settle();
  assert.equal(a.restores().length, 1);
  a.c.close(); await a.c.closed; // numbers 2 (+20 health) and 3 (-15 magicka) never left the page

  const b = await enter(true);
  assert.deepEqual(b.told, { heard: 1, life: 0 });
  b.c.sendEvent('PlayerBarsOwed', { hp: 20, mp: -15, life: 0, oseq: 1 });
  await settle();
  assert.equal(b.restores().length, 0, 'nothing before the simulator has reported the new body');
  await b.say(30); // a blow of 22 while the line was silent
  await settle();
  const got = b.restores();
  assert.equal(got.length, 1);
  assert.deepEqual([got[0]!.hp?.c, got[0]!.hp?.g, got[0]!.mp?.c, got[0]!.mp?.g], [50, 20, 35, -15]);
  b.c.sendEvent('PlayerBarsOwed', { hp: 20, mp: -15, life: 0, oseq: 1 }); // the answer to it was lost
  await b.say(50, 35);
  await settle();
  assert.equal(b.restores().length, 1, 'said again it is the same one');
});

test('2601: health of the life before is not given to the one after a respawn', async (t) => {
  const { enter } = await boot(t);
  const a = await enter(false);
  await settle(200);
  await a.say(42);
  await a.say(0);
  a.c.sendEvent('PlayerDeath', { n: 1 });
  const up = (await a.c.waitEvent('PlayerResurrect', () => true, 5000)).value as { life?: number };
  assert.equal(up.life, 1, 'the page is told which life this is');
  await settle(2_200); // past RESPAWN_CLAIM_GRACE_MS, which refuses every gain for its own reason
  await a.say(60);
  const before = a.restores().length;
  a.c.sendEvent('PlayerBarsOwed', { hp: 30, life: 0, oseq: 1 });
  await a.say(60);
  await settle();
  assert.equal(a.restores().length, before, 'drunk before the death');
  a.c.sendEvent('PlayerBarsOwed', { hp: 30, life: 1, oseq: 2 }); // and this life's is given: nothing else stood in the way
  await settle();
  assert.equal(a.restores().at(-1)?.hp?.g, 30);
});

test('2601: more than the maximum is not given', async (t) => {
  const { enter } = await boot(t);
  const a = await enter(false);
  await settle(200);
  await a.say(90);
  a.c.sendEvent('PlayerBarsOwed', { hp: 5000, life: 0, oseq: 1 });
  await settle();
  assert.deepEqual(a.restores().map((r) => r.hp?.g), [10]);
});

test('2601: who died while the line was silent stays dead: no potion of before gives the body health', async (t) => {
  const { enter } = await boot(t);
  const a = await enter(false);
  await settle(200);
  await a.say(12);
  await a.say(0); // the simulator saw the blow; the page never heard, and still has a potion to say
  a.c.close(); await a.c.closed;

  const b = await enter(true);
  b.c.sendEvent('PlayerBarsOwed', { hp: 60, life: 0, oseq: 1 });
  await settle();
  assert.equal(b.restores().length, 0, 'dead: nothing is given');
  await settle(2_200);
  await b.say(50); // stood up, or a body built anew: another life
  await settle();
  assert.equal(b.restores().filter((r) => (r.hp?.g ?? 0) > 0).length, 0, 'and it is not kept for the next one');
});

test('2601: a page that says it again and again gets no more than any claim of health does', async (t) => {
  const { enter } = await boot(t);
  const a = await enter(false);
  await settle(200);
  for (let i = 1; i <= 8; i++) { // each time beaten down to 1 and "owed" everything
    await a.say(1);
    a.c.sendEvent('PlayerBarsOwed', { hp: 1e308, ft: -50, life: 0, oseq: i });
    await settle(60);
  }
  await settle();
  const given = a.restores().reduce((n, r) => n + (r.hp?.g ?? 0), 0);
  assert.ok(given > 0 && given <= 400, `4 times the maximum in 10 s, the budget of PlayerStatsDynamic; got ${given}`);
  assert.ok(a.restores().every((r) => r.hp === undefined || (r.hp.c ?? 0) <= 100));
});
