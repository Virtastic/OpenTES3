// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 723: THE PAINTED WORLD MAP COMES BACK. A save game keeps the overlay picture of
// the cells a character walked through; online only their names were kept, so every login blanked it.
// The client sends each explored cell's small picture once (WorldMapTiles) and asks for them all
// after a login (WorldMapTilesGet). They are the character's own, in their own table.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { MAX_TILES_PER_MSG, TILE_CHARS } from '../src/core/maptiles';
import { Connection } from '../src/net/connection';
import { TestClient, tmpDataDir } from './helpers';

const settle = (ms: number) => new Promise((r) => setTimeout(r, ms));
const px = (c: string) => c.repeat(TILE_CHARS);
type Tiles = { tiles?: { cellKey: string; px: string }[]; last?: boolean };

async function boot(t: { after(fn: () => unknown): void }) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16 } } as never });
  t.after(() => server.close());
  const join = async (name: string, again = false) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    if (again) await c.joinExisting(name); else await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    return c;
  };
  return { join };
}
/** Asks for the character's tiles and gathers every part up to the last one. */
async function askTiles(c: TestClient): Promise<{ parts: number; tiles: Record<string, string> }> {
  c.inbox.events.length = 0;
  c.sendEvent('WorldMapTilesGet', {});
  const last = await c.waitEvent('WorldMapTiles', (v) => (v as Tiles).last === true, 3000); // taken out of the inbox
  const got = [...c.inbox.events.filter((e) => e.name === 'WorldMapTiles').map((e) => e.value as Tiles), last.value as Tiles];
  const tiles: Record<string, string> = {};
  for (const g of got) for (const x of Array.isArray(g.tiles) ? g.tiles : []) tiles[x.cellKey] = x.px;
  return { parts: got.length, tiles };
}
const fence = async (c: TestClient, text: string) => { c.sendEvent('ChatSend', { text }); await c.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text); };

test('finding 723: the pictures of the cells a character explored come back at the next login, to them alone', async (t) => {
  const { join } = await boot(t);
  let a = await join('Alessia');
  assert.deepEqual((await askTiles(a)).tiles, {}, 'a new character has no painted map');
  a.sendEvent('WorldMapExplored', { cellKeys: ['-2,-9', '-3,-9', 'Balmora, Guild of Mages'] });
  a.sendEvent('WorldMapTiles', { tiles: [{ cellKey: '-2,-9', px: px('A') }, { cellKey: '-3,-9', px: px('B') }] });
  a.sendEvent('WorldMapTiles', { tiles: [{ cellKey: '-2,-9', px: px('C') }] }); // seen again later: the newer picture
  await fence(a, 'sent');
  a.close(); await a.closed;
  a = await join('Alessia', true);
  assert.deepEqual((await askTiles(a)).tiles, { '-2,-9': px('C'), '-3,-9': px('B') });
  const b = await join('Bosmer');
  assert.deepEqual((await askTiles(b)).tiles, {}, 'another character\'s map is their own');
});

test('finding 723: only pictures of explored exterior cells, of the right size, are kept', async (t) => {
  const { join } = await boot(t);
  const a = await join('Alessia');
  a.sendEvent('WorldMapExplored', { cellKeys: ['1,1', 'Balmora, Guild of Mages'] });
  for (const tiles of [
    [{ cellKey: '5,5', px: px('A') }],                       // never explored
    [{ cellKey: 'Balmora, Guild of Mages', px: px('A') }],   // a room is not on the world map
    [{ cellKey: '1,1', px: 'AAAA' }],                        // too short
    [{ cellKey: '1,1', px: px('<') }],                       // not a picture
    Array.from({ length: MAX_TILES_PER_MSG + 1 }, () => ({ cellKey: '1,1', px: px('A') })),
    [],
  ]) a.sendEvent('WorldMapTiles', { tiles });
  a.sendEvent('WorldMapTiles', {});
  await fence(a, 'junk');
  assert.deepEqual((await askTiles(a)).tiles, {});
  a.sendEvent('WorldMapTiles', { tiles: [{ cellKey: '1,1', px: px('D') }] });
  await fence(a, 'good');
  assert.deepEqual((await askTiles(a)).tiles, { '1,1': px('D') }, 'and the session goes on');
});

test('finding 723: a well-travelled map arrives in parts', async (t) => {
  const { join } = await boot(t);
  const a = await join('Alessia');
  const keys = Array.from({ length: 90 }, (_, i) => `${i % 10},${Math.floor(i / 10)}`);
  a.sendEvent('WorldMapExplored', { cellKeys: keys });
  for (let i = 0; i < keys.length; i += MAX_TILES_PER_MSG) {
    a.sendEvent('WorldMapTiles', { tiles: keys.slice(i, i + MAX_TILES_PER_MSG).map((cellKey) => ({ cellKey, px: px('E') })) });
  }
  await fence(a, 'walked');
  const got = await askTiles(a);
  assert.equal(Object.keys(got.tiles).length, 90);
  assert.ok(got.parts > 1, `one message of ${90 * TILE_CHARS} characters`);
});

// Finding 707: the whole map of a much-travelled character (1,400 cells: 1.3 MB) was handed to the socket at
// once. Past 1 MB unread the session is dropped (BACKLOG), and the client asks again after the redial.
test('finding 707: a map goes out as fast as the line takes it, not all at once', async (t) => {
  let unread = 0;
  Connection.bufferedAmountReader = (conn) => (conn.player?.name === 'Alessia' ? unread : undefined);
  t.after(() => { Connection.bufferedAmountReader = undefined; });
  const { join } = await boot(t);
  const a = await join('Alessia');
  const keys = Array.from({ length: 400 }, (_, i) => `${i % 20},${Math.floor(i / 20)}`);
  a.sendEvent('WorldMapExplored', { cellKeys: keys });
  for (let i = 0; i < keys.length; i += MAX_TILES_PER_MSG) {
    a.sendEvent('WorldMapTiles', { tiles: keys.slice(i, i + MAX_TILES_PER_MSG).map((cellKey) => ({ cellKey, px: px('F') })) });
  }
  await fence(a, 'walked');
  unread = 300_000; // over the soft limit: the line is behind
  a.inbox.events.length = 0;
  a.sendEvent('WorldMapTilesGet', {});
  await settle(600);
  const parts = () => a.inbox.events.filter((e) => e.name === 'WorldMapTiles').length;
  assert.ok(parts() <= 1, `${parts()} parts on a line that is behind`);
  unread = 0;
  await a.waitUntil(() => a.inbox.events.some((e) => e.name === 'WorldMapTiles' && (e.value as Tiles).last === true), 'the rest, once it drains');
  const got = a.inbox.events.filter((e) => e.name === 'WorldMapTiles').flatMap((e) => Object.values((e.value as Tiles).tiles ?? {}).map((x) => x.cellKey));
  assert.equal(new Set(got).size, 400, 'every cell');
  assert.equal(got.length, 400, 'once');
});
