// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2197 (OT3-1063 finding 941): A SLAVE FREED BEFORE FINDING 641 STANDS AGAIN. Until then "go free" hid the
// slave in the shared row of the cell: for everybody, for good. Since 641 and 651 a player's hide is their own fact, so
// such a row on an object that hides itself after a conversation (slaveScript) is a leftover and nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer } from '../src/server';
import { recentLogs } from '../src/log';
import { emptyCellDoc } from '../src/persist/cellstore';
import { TestClient, tmpDataDir } from './helpers';

const DOME = 'hlormaren, dome', PASS = 'peer-secret-941';
const SLAVE = 'c:777:1', KILLED = 'c:778:1', CRATE = 'c:900:1', SHOWN = 'c:779:1', LOOSE = 'c:950:1';
type State = { cellKey: string; disabled?: string[]; enabled?: string[]; deaths?: unknown };

test('finding 941: the leftover hides of freed slaves go when the cell loads; every other hidden object stays', async (t) => {
  const tables = join(tmpDataDir(), 'phase-tables'), dataDir = tmpDataDir();
  mkdirSync(tables, { recursive: true });
  const w = (f: string, v: unknown) => writeFileSync(join(tables, f), JSON.stringify(v));
  w('phase-refs.json', { [DOME]: {
    'c:777:0': { id: "s'vandra", ops: ['aifollow', 'disable'], stages: [] }, 'c:778:0': { id: 'dahnara', ops: ['aifollow', 'disable'], stages: [] },
    'c:779:0': { id: 'meer', ops: ['aifollow', 'disable'], stages: [] }, 'c:900:0': { id: 'quest_crate', ops: ['disable'], stages: ['q:10'] } } });
  w('phase-ref-effects.json', {}); w('phase-quests.json', {});
  w('script-classes.json', {
    slavescript: { run: 'client', why: ['reads-player'], attachedTo: ["s'vandra", 'dahnara', 'meer'], analysis: { readsPlayer: ['player-ref', 'talk-gate'] } },
    cratescript: { run: 'client', why: ['reads-player'], attachedTo: ['quest_crate'], analysis: { readsPlayer: ['player-ref'] } } });
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = tables;
  t.after(() => { if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev; });
  let starts = 0;
  const start = async () => {
    const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PASS }, time: { scale: 0 }, limits: { harness: true } } as never });
    let open = true;
    const stop = async () => { if (!open) return; open = false; peer?.close(); await server.close(); };
    t.after(stop);
    server.config.simPeer.enabled = true;
    let peer: TestClient | undefined = undefined;
    if (starts++ === 0) peer = await TestClient.simPeer(server.port, PASS);
    else { // the peer's account is there since the first start
      peer = await TestClient.connect(server.port);
      peer.system = true;
      peer.hello();
      await peer.waitJson('SessionHelloOk');
      peer.sendJson({ t: 'SessionLoginRequest', account: 'simpeer-world', password: PASS, serverPassword: PASS });
      await peer.waitJson('SessionWelcome');
      peer.sendJson({ t: 'SessionReady' });
    }
    peer.sendCellChange('0,0', 0, 0, 0);
    await peer.waitEvent('ActorAuthorityGrant');
    return { server, stop };
  };
  const stored = (): { enabled?: Record<string, boolean>; actorDeaths?: Record<string, unknown> } => {
    const db = new DatabaseSync(join(dataDir, 'world', 'world.db'));
    try { return JSON.parse((db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(DOME) as { doc: string }).doc) as never; } finally { db.close(); }
  };
  const enter = async (port: number, name: string, fresh: boolean): Promise<State> => {
    const c = await TestClient.connect(port);
    try {
      if (fresh) await c.joinAsNew(name); else await c.joinExisting(name);
      c.sendCellChange(DOME, 0, 0, 0);
      return (await c.waitEvent('WorldCellState', (v) => (v as State).cellKey === DOME)).value as State;
    } finally { c.close(); }
  };

  // The world as the live build left it: its content list is known, and the cell holds the shared rows.
  const first = await start();
  await enter(first.server.port, 'Ann', true);
  await first.stop();
  {
    const db = new DatabaseSync(join(dataDir, 'world', 'world.db'));
    const row = db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(DOME) as { doc: string } | undefined;
    const doc = { ...emptyCellDoc(), ...(row ? JSON.parse(row.doc) as object : {}),
      enabled: { [SLAVE]: false, [KILLED]: false, [SHOWN]: true, [CRATE]: false, [LOOSE]: false }, actorDeaths: { [KILLED]: { deathNo: 1, atH: 1 } } };
    db.prepare('INSERT INTO cells (cellKey, doc) VALUES (?, ?) ON CONFLICT(cellKey) DO UPDATE SET doc = excluded.doc').run(DOME, JSON.stringify(doc));
    db.close();
  }

  const second = await start();
  const seen = await enter(second.server.port, 'Bob', true);
  await second.stop();
  assert.deepEqual([...(seen.disabled ?? [])].sort(), [CRATE, LOOSE], 'Bob meets the slaves; what something else hid stays hidden');
  assert.deepEqual(stored().enabled, { [SHOWN]: true, [CRATE]: false, [LOOSE]: false }, 'and the stored cell says so too');
  const line = recentLogs(2000, 'world.freed_slaves_shown').at(-1);
  assert.deepEqual([line?.['cellKey'], line?.['refs']], [DOME, 2], 'logged once, by cell and count');

  const before = recentLogs(2000, 'world.freed_slaves_shown').length;
  const third = await start();
  await enter(third.server.port, 'Bob', false);
  await third.stop();
  assert.equal(recentLogs(2000, 'world.freed_slaves_shown').length, before, 'a second start has nothing to do');
});
