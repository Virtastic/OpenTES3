// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2807: THE DEATH REPORT THAT MET THE RESPAWN. The page repeats its report every 5 s while the body lies there,
// the wait is a minute: the twelfth is on its way when the respawn goes out. It was answered with a second respawn, worked out anew
// 0.3 s after the first: whole where the first was at half bars, and not always to the same place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { respawn, respawnAgain, respawnNow } from '../src/plugins/builtin/respawn';
import type { PluginApi, PluginPlayer } from '../src/plugins/api';
import { DeathWait } from '../src/core/deathwait';
import type { Player } from '../src/core/players';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const FALLER: PluginPlayer = { id: 1, name: 'Faller', rank: 0 };

function plugin() {
  const sent: Record<string, unknown>[] = [];
  const at = { cellKey: '3,3', x: 25000, y: 25000, z: 900 };
  const api = {
    config: { rules: { respawnCellKey: '', respawnX: 0, respawnY: 0, respawnZ: 0 } },
    log: () => undefined, chat: () => undefined, players: () => [], partyOnline: () => [], levelOfPlayer: () => 20,
    posOfPlayer: () => ({ ...at }), maxHealthOf: () => 80,
    sendEvent: (_t: unknown, name: string, body: Record<string, unknown>) => { if (name === 'PlayerResurrect') sent.push(body); },
  } as unknown as PluginApi;
  return { api, sent, at };
}

test('finding 2807: on the wire: the report that crosses the respawn gets no second one; one that comes later gets the same again', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { rules: { respawnDelaySeconds: 1 } as never, limits: { cellLoadsPer10s: 0 } } });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Drelas');
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 10, 20, 30);
  c.sendEvent('PlayerDeath', { n: 1 });
  const first = (await c.waitEvent('PlayerResurrect', () => true, 4000)).value as { life: number };
  c.inbox.events.length = 0;
  c.sendEvent('PlayerDeath', { n: 1 });
  await pause(500);
  assert.equal(c.inbox.events.filter((e) => e.name === 'PlayerResurrect' || e.name === 'PlayerDeathWait').length, 0, 'a second respawn, or a second wait');
  c.sendMove({ x: 400, y: 20, z: 30 });
  await pause(2800);
  c.sendEvent('PlayerDeath', { n: 1 });
  // The bars are filled once more, so what the page did to them before is not this life's (finding 2601): the count goes up.
  assert.deepEqual((await c.waitEvent('PlayerResurrect', () => true, 2000)).value, { ...first, life: first.life + 1 }, 'still lying there: the same one');
});

test('finding 2807: the repeated respawn is the first: half bars stay half, and the place stays the place', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const { api, sent, at } = plugin();
  respawnNow(api, FALLER);
  t.mock.timers.tick(70_000);
  respawnNow(api, FALLER); // the second death within five minutes
  assert.equal(sent[1]!.weakened, true);
  t.mock.timers.tick(5_000);
  Object.assign(at, { x: 100, y: 100 }); // the simulator has moved the body; the page has not said so
  respawnAgain(api, FALLER);
  assert.deepEqual(sent[2], sent[1]);
});

test('finding 2808: raised by a friend\'s heal: the report under way is no new death, the next death is', () => {
  let now = 1_000_000; const again: number[] = [], waits: number[] = [];
  const store = new Map<string, { at: number; until: number }>();
  const p = { id: 1, name: 'Faller', charId: 'c1', deathSeq: 3 } as unknown as Player;
  const w = new DeathWait(60_000, { now: () => now, setTimer: () => 1, clearTimer: () => undefined, byId: () => p, load: (c) => store.get(c),
    save: (c, r) => { if (r) store.set(c, r); else store.delete(c); }, send: () => void waits.push(now), respawn: () => assert.fail('to town'), again: () => void again.push(now) });
  assert.equal(w.onDeathReport(p), 'new');
  w.begin(p, 'death');
  now += 10_000;
  assert.equal(w.cancel(p), true);
  now += 150;
  assert.equal(w.onDeathReport(p), 'raced', 'a new minute of lying dead for somebody who stands');
  now += 5_000;
  assert.equal(w.onDeathReport(p), 'again', 'the body lies on: raised once more');
  assert.deepEqual([again.length, waits.length], [1, 1]);
  p.deathSeq = 4;
  assert.equal(w.onDeathReport(p), 'new', 'struck down again');
});

test('finding 2808: raised once more is raised where they lie, not sent to town', () => {
  const { api, sent } = plugin();
  Object.assign(api, { partyOnline: () => [2], deathWait: { isWaiting: () => true, cancel: () => true } });
  assert.equal(respawn.onPlayerRevive!(api, { id: 2, name: 'Healer', rank: 0 }, 1), true);
  respawnAgain(api, FALLER);
  assert.equal(sent[0]!.standUp, true);
  assert.deepEqual(sent[1], sent[0]);
});
