// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (findings 680 on): N FRIENDS IN ONE CELL. A test helper, not a test. Most wired
// multiplayer tests join two players; a party of three to six is where members differ (whose
// world, who is present, who came late), so this one joins as many as a test names, puts them
// in one party and speaks for the sim peer that holds the cell.
import type { TestContext } from 'node:test';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, type RunningServer } from '../src/server';
import type { Player } from '../src/core/players';
import { TestClient, tmpDataDir } from './helpers';

export const GROUP_CELL = '0,0';
const PEER_PASS = 'peer-secret-1';
let restarts = 0; // a world started again more than once: each time a simulator with an account of its own
export type Body = Record<string, unknown>;
export interface Friend { c: TestClient; id: number; name: string; charId: string; me: Player }

/** Wire refs: Morrowind.esm is content file 1 (helpers.ts MANIFEST). */
export const contentRef = (index: number) => ({ __refnum: { index, contentFile: 1 } });
export const settle = (ms = 200) => new Promise<void>((r) => setTimeout(r, ms));
/** Waits for `pred` (the 2 s sweeps, the party's grace window), however loaded the machine is. */
export const until = async (pred: () => boolean, what: string, ms = 15_000): Promise<void> => {
  const end = Date.now() + ms;
  while (!pred()) { if (Date.now() > end) throw new Error(`timed out: ${what}`); await settle(50); }
};
export const eventsOf = (c: TestClient, name: string): Body[] => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as Body);

/** With the server stopped: the character's record says it was last written `min` minutes ago. */
export function lastPlayed(dataDir: string, charId: string, min: number): void {
  const db = new DatabaseSync(pathJoin(dataDir, 'players.db'));
  const row = db.prepare('SELECT doc FROM players WHERE key = ?').get(charId) as { doc: string };
  const doc = JSON.parse(row.doc) as { positions: Record<string, { at?: string }> };
  for (const p of Object.values(doc.positions)) p.at = new Date(Date.now() - min * 60_000).toISOString();
  db.prepare('UPDATE players SET doc = ? WHERE key = ?').run(JSON.stringify(doc), charId);
  db.close();
}

export interface GroupWorld {
  dataDir: string;
  server: RunningServer;
  peer: TestClient;
  epoch: number;
  /** Stops the server (again: nothing); a groupWorld with its `dataDir` as `again` is the restart. */
  stop: () => Promise<void>;
  /** `cell`: where the page says it stands (a reconnect goes on where it was). */
  join: (name: string, existing?: boolean, cell?: string) => Promise<Friend>;
  /** Walks a friend to another cell (its centre when an exterior). */
  walk: (f: Friend, cellKey: string) => Promise<void>;
  /** The first friend leads; everyone else is invited and accepts. */
  party: (leader: Friend, ...rest: Friend[]) => void;
  /** Real keyboard input just now (party credit's presence rule); `awake(f, false)` = AFK. */
  awake: (f: Friend, on?: boolean) => void;
  /** The peer withheld `who`'s first blow on content actor `index` and asks for the fork. */
  blow: (who: Friend, index?: number, recordId?: string) => void;
  /** The copy of `index` fighting in `phase` died, `killer` struck last. */
  copyDies: (phase: string, index: number, killer: Friend, recordId?: string) => void;
}

/** `phaseRefs`: a phase-refs.json (home cell -> refKey -> {id}), for quest NPCs. `tables`: any other phase
 *  table by file name (story-kills.json, story-talk.json, ...). */
export async function groupWorld(t: TestContext, extraConfig: Record<string, unknown> = {}, phaseRefs?: Record<string, Record<string, { id: string; stages?: string[]; ops?: string[] }>>,
  tables: Record<string, unknown> = {}, again?: string): Promise<GroupWorld> {
  const dataDir = again ?? tmpDataDir();
  writeFileSync(pathJoin(dataDir, 'content-table.json'), JSON.stringify({ storyActors: {} }));
  const saved = process.env.OMW_PHASE_TABLES;
  if (phaseRefs) writeFileSync(pathJoin(dataDir, 'phase-refs.json'), JSON.stringify(phaseRefs));
  for (const [file, table] of Object.entries(tables)) writeFileSync(pathJoin(dataDir, file), JSON.stringify(table));
  process.env.OMW_PHASE_TABLES = phaseRefs || Object.keys(tables).length > 0 ? dataDir : pathJoin(dataDir, 'no-tables');
  const server = await startServer({
    requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true, maxConnsPerIp: 32, loginPerMinPerIp: 60 }, time: { scale: 0 }, ...extraConfig },
  });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  let closed = false;
  const stop = async (): Promise<void> => { if (!closed) { closed = true; await server.flush(); await server.close(); } };
  t.after(stop);
  const peer = await TestClient.simPeer(server.port, PEER_PASS, again === undefined ? 'simpeer-world' : `simpeer-again${restarts++ || ''}`);
  t.after(() => peer.close());
  peer.sendCellChange(GROUP_CELL, 4096, 4096, 0);
  const grant = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === GROUP_CELL);
  const epoch = (grant.value as { epoch: number }).epoch;
  const awake = (f: Friend, on = true): void => {
    f.me.lastInputAt = on ? Date.now() : Date.now() - 3_600_000;
    f.me.lastActivityAt = f.me.lastInputAt;
  };
  let deaths = 0;
  return {
    dataDir, server, peer, epoch, awake, stop,
    join: async (name, existing = false, cell = GROUP_CELL) => {
      const c = await TestClient.connect(server.port);
      t.after(() => c.close());
      if (existing) await c.joinExisting(name); else await c.joinAsNew(name);
      // As every page past creation does on each connection. Without it the next login of this character counts as one
      // still in creation (no mark, no journal), and nobody in creation is credited or follows a party (finding 1586).
      c.sendEvent('ChargenComplete', {});
      if (cell === GROUP_CELL) c.sendCellChange(GROUP_CELL, 4096, 4096, 0); else c.sendCellChange(cell, 0, 0, 0);
      await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === cell), `${name} arrived`);
      const me = server.roster.inWorld().find((p) => p.name === name)!;
      const f = { c, id: me.id, name, charId: me.charId, me };
      awake(f);
      return f;
    },
    walk: async (f, cellKey) => {
      const [x, y] = /^-?\d+,-?\d+$/.test(cellKey) ? cellKey.split(',').map((n) => Number(n) * 8192 + 4096) : [0, 0];
      f.c.sendCellChange(cellKey, x, y, 0);
      await f.c.waitUntil(() => f.me.cellKey === cellKey, `${f.name} in ${cellKey}`);
      awake(f);
    },
    party: (leader, ...rest) => {
      for (const f of rest) {
        const i = server.social.partyInvite(leader.me, f.me.accountKey);
        const a = server.social.partyAccept(f.me, leader.me.accountKey);
        if (i !== 'ok' || a !== 'ok') throw new Error(`party ${f.name}: invite ${String(i)}, accept ${String(a)}`);
      }
    },
    blow: (who, index = 50, recordId = 'townsman') => peer.sendEvent('ActorForkRequest',
      { cellKey: GROUP_CELL, epoch, ref: contentRef(index), recordId, playerId: who.id, hp: { c: 70, b: 100 } }),
    copyDies: (phase, index, killer, recordId = 'townsman') => peer.sendEvent('ActorDeath',
      { cellKey: GROUP_CELL, epoch, ref: contentRef(index), vphase: phase, deathNo: ++deaths, killerPlayerId: killer.id, killedRecordId: recordId }),
  };
}
