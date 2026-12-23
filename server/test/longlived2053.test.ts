// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2053: WHAT STAYS IN THE SERVER'S MEMORY WHEN EVERYBODY HAS GONE. A world runs for weeks, so a row
// that nobody takes away again is there until the next restart. Every Map and Set the server makes is watched from its
// birth (a list of names would not know the next one): N visits, each by the same character and with the same number of
// new creatures, must not leave N rows in any of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CellStore } from '../src/persist/cellstore';

type Box = { ref: WeakRef<{ size: number }>; at: string };
const boxes: Box[] = [];
const born = (o: { size: number }): void => {
  const lim = Error.stackTraceLimit;
  Error.stackTraceLimit = 6;
  const line = (new Error().stack ?? '').split('\n').slice(2).find((l) => l.includes('/src/'));
  Error.stackTraceLimit = lim;
  if (line) boxes.push({ ref: new WeakRef(o), at: /\/src\/([^)]+?:\d+)/.exec(line)?.[1] ?? line.trim() });
};
const RealMap = globalThis.Map, RealSet = globalThis.Set;
class WatchedMap<K, V> extends RealMap<K, V> { constructor(e?: Iterable<readonly [K, V]> | null) { super(e as never); born(this); } }
class WatchedSet<T> extends RealSet<T> { constructor(e?: Iterable<T> | null) { super(e as never); born(this); } }

/** `core/players.ts:573` -> `core/players.ts left`: the name the container has there. A line number would not outlive the next change. */
const named = (at: string): string => {
  const [file, line] = at.split(':'), text = readFileSync(join(import.meta.dirname, '..', 'src', file!), 'utf8').split('\n')[Number(line) - 1] ?? '';
  const name = /([A-Za-z_]\w*)\??(?::[^=]*)? = new /.exec(text)?.[1];
  return name ? `${file} ${name}` : at;
};

const PEER_PASS = 'peer-secret-1';
const CELL = '0,0';
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

test('finding 2053: N visits and N creatures leave no N rows behind', async (t) => {
  globalThis.Map = WatchedMap as never; globalThis.Set = WatchedSet as never;
  t.after(() => { globalThis.Map = RealMap; globalThis.Set = RealSet; });
  const { startServer } = await import('../src/server');
  const { TestClient, tmpDataDir } = await import('./helpers');
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, login: { resumeWindowSec: 1 }, limits: { loginPerMinPerIp: 1000, registerPerHourPerIp: 1000, maxConnsPerIp: 64 } } } as never);
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  peer.sendCellChange(CELL, 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant')).value as { epoch: number }).epoch;

  const visit = async (first: boolean): Promise<void> => {
    const c = await TestClient.connect(server.port);
    if (first) await c.joinAsNew('Walker'); else await c.joinExisting('Walker');
    await c.waitEvent('PlayerList');
    if (first) c.sendEvent('ChargenComplete', {}); // nothing attacks somebody who is still being made
    c.sendCellChange(CELL, 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    const id = server.roster.inWorld().find((p) => p.system !== true)!.id;
    // A creature a list rolled: it notices the player, says how it feels, and goes without having died.
    peer.sendEvent('ObjectSpawnRequest', { tempId: id, recordId: 'cliff racer', cellKey: CELL, x: 1, y: 2, z: 3, rotZ: 0, count: 1, actor: true });
    const net = ((await peer.waitEvent('ObjectSpawnAck')).value as { netId: number }).netId;
    peer.sendEvent('ActorDisposition', { net, cellKey: CELL, epoch, disposition: 40, ai: { fight: 90, flee: 10, alarm: 0 } });
    peer.sendEvent('ActorAI', { net, cellKey: CELL, epoch, combat: id });
    peer.sendEvent('ObjectEnabled', { net, cellKey: CELL, enabled: true });
    peer.sendEvent('MemberVarUpdate', { net, cellKey: CELL, name: 'isdead', value: 1, script: 'replenishammo' });
    c.sendEvent('ContainerOpen', { ref: { __refnum: { index: 77, contentFile: 0 } }, cellKey: CELL, contents: [{ id: 'iron_dagger', n: 1 }] });
    await c.waitEvent('ActorAI');
    peer.sendEvent('ObjectDelete', { net, cellKey: CELL });
    await c.waitEvent('ObjectDelete');
    c.close();
    await c.closed;
    await server.world.inQueue(() => undefined);
  };
  const sizes = (): Map<Box, number> => new RealMap(boxes.flatMap((b) => { const o = b.ref.deref(); return o ? [[b, o.size] as const] : []; }));

  for (let i = 0; i < 3; i++) await visit(i === 0); // whatever is made once is made now
  await pause(2_500);
  const before = sizes();
  const N = 12;
  for (let i = 0; i < N; i++) await visit(false);
  await pause(4_000); // the resume tickets and the passes of a second or two
  const grown = [...sizes()].map(([b, n]) => ({ at: named(b.at), by: before.has(b) ? n - before.get(b)! : 0 })).filter((g) => g.by >= N) // what is new since then is a message just read, not a store
    // Kept on purpose, with an end of their own (count or age), said beside each.
    .filter((g) => !KEPT.has(g.at));
  assert.deepEqual(Object.keys((server.world as unknown as { cells: CellStore }).cells.getCached(CELL)?.memberVars ?? {}).filter((k) => k.startsWith('n:')), [], 'the variables of creatures that are gone');
  assert.deepEqual(grown.map((g) => `${g.at} +${g.by}`), [], 'these keep a row for each visit or creature');
});

/** Containers that may hold a row for each visit, by file and name, and what ends it. */
const KEPT = new RealSet([
  'core/questplace.ts due', // a look some seconds after the login, then gone
  'core/resume.ts spent', // spent keys: SPENT_MS, at most SPENT_MAX
  'core/players.ts left', // the last 1024 sessions
  'core/worldstate.ts refWriters', // the last REF_WRITES_REFS refs
  'core/killeffects.ts targets', // pruned by age once it holds 4096
  'core/quests.ts peerMemberAt', // pruned by age at every 4096th write
]);

test('the character\'s file leaves the memory with them', async (t) => {
  const { startServer } = await import('../src/server');
  const { TestClient, tmpDataDir } = await import('./helpers');
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const ids: string[] = [];
  for (let i = 0; i < 4; i++) {
    const c = await TestClient.connect(server.port);
    await c.joinAsNew(`Guest${i}`);
    await c.waitEvent('PlayerList');
    c.sendCellChange(CELL, 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    ids.push(server.roster.inWorld().find((p) => p.name === `Guest${i}`)!.charId);
    c.close();
    await c.closed;
  }
  await server.flush();
  await pause(500);
  assert.deepEqual(ids.filter((id) => server.playerStore.getCached(id) !== undefined), []);
});
