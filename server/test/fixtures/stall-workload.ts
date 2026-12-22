// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-954: child process for test/persiststall.test.ts. Run under LD_PRELOAD=slowsync.so (every
// fsync/fdatasync sleeps OMW_SLOW_SYNC_MS and is logged to OMW_SYNC_LOG with its thread), it
// does what a busy world does to the persist layer -- item moves through commitTogether, the
// write-behind sweeps of both stores -- while a 5 ms timer measures how late the event loop
// runs. Prints one JSON line: the loop's worst lateness, the syncs the MAIN thread made while
// it was measured, and what the files hold after a clean close.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PlayerStore, readFullDoc } from '../../src/persist/playerstore';
import { CellStore } from '../../src/persist/cellstore';
import { Atomic } from '../../src/persist/atomic';

const dir = process.argv[2]!;
const CELL = 'Seyda Neen';
const CHEST = 'c:100:1';
const MOVES = 8;
const syncLog = process.env.OMW_SYNC_LOG;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const logSize = (): number => { try { return syncLog ? statSync(syncLog).size : 0; } catch { return 0; } };

const p = new PlayerStore(dir, 'w');
const c = new CellStore(dir);
await c.ready();
p.update('hero', (d) => { d.inventory = [{ id: 'iron dagger', n: MOVES }]; }, 'now');
const cell = await c.get(CELL);
cell.containers[CHEST] = { items: [], stateSeq: 1 };
c.markDirty(CELL);
await p.flushAll();
await c.flushAll();
const a = new Atomic(p, c);
// Warm-up: the first write of a fresh WAL syncs its header (SQLite's own rule), once per file.
p.update('hero', (d) => { d.spells = ['warm-up']; }, 'now');
await sleep(200);

const from = logSize();
let maxLate = 0;
let last = performance.now();
const tick = setInterval(() => { const now = performance.now(); maxLate = Math.max(maxLate, now - last - 5); last = now; }, 5);
const move = (): void => {
  // A drop into the chest, as worldstate + server.ts make it: both sides in memory, then one commit.
  const doc = c.getCached(CELL) ?? cell;
  const items = doc.containers[CHEST]!.items;
  const at = items.find((i) => i.id === 'iron dagger');
  if (at) at.n++; else items.push({ id: 'iron dagger', n: 1 });
  c.markDirty(CELL);
  p.update('hero', (d) => { d.inventory!.find((i) => i.id === 'iron dagger')!.n--; }, 'sweep');
  a.commitTogether({ players: ['hero'], cells: [CELL], why: 'item_move' });
};
for (let i = 0; i < MOVES / 2; i++) { move(); await sleep(40); }
// The 45 s write-behind sweeps of both stores.
await p.flushAll();
await c.flushAll();
await sleep(40);
for (let i = 0; i < MOVES / 2; i++) { move(); await sleep(40); }
await sleep(1_500); // long enough for any deferred (off-loop) work of the moves to finish
clearInterval(tick);
const lines = syncLog ? readFileSync(syncLog, 'utf8').slice(from).split('\n').filter(Boolean) : [];
const mainSyncs = lines.filter((l) => l.startsWith('main ')).map((l) => l.split(' ').slice(1).join(' ').replace(dir, '<dir>'));
const offSyncs = lines.filter((l) => l.startsWith('off ')).length;

await (a as unknown as { drain?: () => Promise<void> }).drain?.();
await p.close();
await c.close();
const pdb = new DatabaseSync(join(dir, 'players.db'));
const prow = pdb.prepare('SELECT doc FROM players WHERE key = ?').get('hero') as { doc: string };
const pack = readFullDoc(pdb, 'hero', prow.doc).inventory?.find((i) => i.id === 'iron dagger')?.n ?? 0;
const hasRedo = pdb.prepare("SELECT 1 FROM sqlite_master WHERE name = 'cell_redo'").get() !== undefined;
const redo = hasRedo ? (pdb.prepare('SELECT count(*) AS n FROM cell_redo').get() as { n: number }).n : 0;
pdb.close();
const wdb = new DatabaseSync(join(dir, 'world', 'world.db'));
const wdoc = JSON.parse((wdb.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(CELL) as { doc: string }).doc) as { containers: Record<string, { items: { id: string; n: number }[] }> };
const chest = wdoc.containers[CHEST]?.items.find((i) => i.id === 'iron dagger')?.n ?? 0;
const intents = (wdb.prepare('SELECT count(*) AS n FROM intent').get() as { n: number }).n;
wdb.close();
console.log(JSON.stringify({ maxLateMs: Math.round(maxLate), mainSyncs, offSyncs, pack, chest, intents, redo }));
