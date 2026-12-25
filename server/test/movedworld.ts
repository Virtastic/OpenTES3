// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 1991 and 1992: one person whom a quest moves from one cell to another for whoever is on its stage, a real
// server and a stand-in for the simulator that holds both cells.
import type test from 'node:test';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-1';
const INDEX = 249942;
export const KEY = `c:${INDEX}:1`, R = { __refnum: { index: INDEX, contentFile: 1 } };
export type Body = Record<string, unknown>;
const mid = (cell: string): [number, number] => (/^-?\d+,-?\d+$/.test(cell) ? cell.split(',').map((n) => Number(n) * 8192 + 4096) : [100, 100]) as [number, number];

export async function movedWorld(t: test.TestContext, HOME: string, DEST: string, id: string, STAGE: string) {
  const dataDir = tmpDataDir();
  writeFileSync(pathJoin(dataDir, 'phase-refs.json'), JSON.stringify({
    [HOME]: { [`c:${INDEX}:0`]: { id, ops: ['move'], stages: [STAGE] } },
    [DEST]: { [`c:${INDEX}:0`]: { id, ops: ['move'], stages: [STAGE], home: HOME } },
  }));
  writeFileSync(pathJoin(dataDir, 'actor-homes.json'), JSON.stringify({ [HOME]: { [`c:${INDEX}:0`]: 1 } }));
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dataDir;
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { harness: true }, time: { scale: 0 }, sharing: { scriptClasses: true } } as never });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(async () => { await server.flush(); await server.close(); });
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  const hold = async (cell: string): Promise<void> => {
    peer.sendCellChange(cell, ...mid(cell), 0);
    await peer.waitUntil(() => (server.world as unknown as { authority: { holderOf(c: string): number | undefined } }).authority.holderOf(cell) !== undefined, `held: ${cell}`);
  };
  await hold(HOME);
  await hold(DEST); // of two interiors it holds the one it entered last
  const join = async (name: string, cell: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    const go = async (to: string): Promise<void> => {
      c.sendCellChange(to, ...mid(to), 0);
      await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === to), `in ${to}`);
    };
    await go(cell);
    return { c, go, charId: server.roster.inWorld().find((p) => p.name === name)!.charId };
  };
  type Who = Awaited<ReturnType<typeof join>>;
  const talk = async (who: Who, cellKey: string): Promise<string> => {
    who.c.inbox.events = who.c.inbox.events.filter((e) => e.name !== 'DialogueLockResult');
    who.c.sendEvent('DialogueLock', { ref: R, cellKey, want: true });
    const got = (await who.c.waitEvent('DialogueLockResult')).value as Body;
    who.c.sendEvent('DialogueLock', { ref: R, cellKey, want: false });
    return got['granted'] === true ? 'granted' : String(got['reason']);
  };
  /** The simulator is sent this cell once more: it is now the last that named him. */
  const sent = async (cellKey: string): Promise<void> => {
    peer.inbox.events.length = 0;
    peer.sendEvent('ResyncRequest', { cellKey });
    await peer.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === cellKey);
  };
  const sentAway = async (who: Who): Promise<void> => {
    const [x, y] = mid(DEST);
    who.c.sendEvent('ScriptEffect', { ref: R, cellKey: HOME, kind: 'move', args: { x, y, z: 0, rotZ: 0, destCellKey: DEST }, script: 'mover' });
    await who.c.waitUntil(() => server.world.viewerFacts?.(who.charId, HOME)?.[KEY]?.t === 'moved', 'the moved fact');
  };
  return { server, peer, hold, join, talk, sent, sentAway };
}
