// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 558 (OT3-2133): A PLACE MARKED ON YOUR MAP STAYS MARKED. "I have marked it on your
// map" is ShowMap: the engine puts the name on this page's world map, and a save game kept it. Online
// only the cells the player walked into were kept, so the mark was gone at the next login, and the
// line that made it is mostly said once. The client reports the names (MapShown), the record brings
// them back, and a friend credited the stage beside a ShowMap gets the same places.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { MAX_MAP_SHOWN } from '../src/core/mapshown';
import { buildEffectTables } from '../src/phase/effectcheck';
// @ts-expect-error -- plain-JS build tool, no types
import { parseScript } from '../tools/scan-quests.mjs';
import { TestClient, tmpDataDir } from './helpers';

const fence = async (c: TestClient, text: string) => { c.sendEvent('ChatSend', { text }); await c.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text); };
async function boot(t: { after(fn: () => unknown): void }) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16 } } as never });
  t.after(() => server.close());
  return server;
}
async function create(server: { port: number }, name: string) {
  const c = await TestClient.connect(server.port);
  await c.joinAsNew(name);
  await c.waitEvent('PlayerList');
  c.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'h', hair: 'x', isMale: true, class: 'warrior', name });
  c.sendEvent('ChargenComplete', {});
  return c;
}
async function recordOf(server: { port: number }, name: string) {
  const c = await TestClient.connect(server.port);
  const w = await c.joinExisting(name);
  c.close(); await c.closed;
  return (w['playerRecord'] ?? {}) as { mapShown?: string[]; explored?: string[] };
}

test('finding 558: the places ShowMap marked come back with the record, to their own character', async (t) => {
  const server = await boot(t);
  const a = await create(server, 'Alessia');
  const b = await create(server, 'Bosmer');
  a.sendEvent('MapShown', { names: ['Ald Sotha', 'Tel Fyr'] });
  a.sendEvent('MapShown', { names: ['tel fyr', "Hrothmund's Bane"] });
  await fence(a, 'told');
  for (const c of [a, b]) { c.close(); await c.closed; }
  const rec = await recordOf(server, 'Alessia');
  assert.deepEqual(rec.mapShown, ['ald sotha', 'tel fyr', "hrothmund's bane"]);
  assert.equal(rec.explored, undefined, 'a marked place is not one the player has been to');
  assert.equal((await recordOf(server, 'Bosmer')).mapShown, undefined);
});

test('finding 558: junk is refused, the list is bounded, the session goes on', async (t) => {
  const server = await boot(t);
  const a = await create(server, 'Alessia');
  for (const body of [{}, { names: [] }, { names: [7] }, { names: [''] }, { names: ['x'.repeat(65)] }, { names: Array.from({ length: 65 }, (_, i) => `p${i}`) }]) {
    a.sendEvent('MapShown', body as never);
  }
  for (let i = 0; i < MAX_MAP_SHOWN + 10; i += 50) a.sendEvent('MapShown', { names: Array.from({ length: 50 }, (_, k) => `place ${i + k}`) });
  await fence(a, 'told');
  a.close(); await a.closed;
  const rec = await recordOf(server, 'Alessia');
  assert.equal(rec.mapShown?.length, MAX_MAP_SHOWN);
  assert.equal(rec.mapShown?.some((n) => n === '' || n === 'p0'), false);
});

test('finding 558: a stage lists the places its own lines mark', () => {
  const parsed = parseScript(['Journal B7_TelvanniBook 1', 'ShowMap "Tel Aruhn"', 'ShowMap, "Tel Vos"', 'if ( PCRank > 3 )', '\tShowMap Berandas', 'endif', 'showmap "Tel Mora" ; note'].join('\n'));
  assert.deepEqual(parsed.maps, [
    { quest: 'b7_telvannibook', index: 1, name: 'tel aruhn' },
    { quest: 'b7_telvannibook', index: 1, name: 'tel vos' },
    { quest: 'b7_telvannibook', index: 1, name: 'tel mora' }]);
  const tables = buildEffectTables({}, { b7_telvannibook: { stages: [1], maps: { 1: ['tel aruhn', 'tel vos'], junk: ['a'], 2: [3] } } });
  assert.deepEqual(tables.stageMaps?.get('b7_telvannibook:1'), ['tel aruhn', 'tel vos']);
  assert.equal(tables.stageMaps?.size, 1);
});
