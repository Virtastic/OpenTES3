// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-444: what the world holds on disk, as one JSON line. Run INSIDE the server container
// (run-playtest-soak.sh docker cp's it in and execs it before and after each step); read by
// bots/measure.ts growth. Read-only: it opens every database with readOnly and never writes.
//
//   node db-probe.mjs [dataDir=/data]
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dir = process.argv[2] ?? '/data';
const files = {};
const walk = (d, depth) => {
  let ents = [];
  try { ents = readdirSync(d, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    const p = join(d, e.name);
    if (e.isDirectory()) { if (depth < 3 && e.name !== 'gamedata' && e.name !== 'phase-tables') walk(p, depth + 1); }
    else if (/\.(db|db-wal|json|log|txt)$/.test(e.name)) { try { files[p.slice(dir.length + 1)] = statSync(p).size; } catch { /* gone */ } }
  }
};
walk(dir, 0);

const out = { at: Date.now(), files, totalBytes: Object.values(files).reduce((a, b) => a + b, 0) };
const open = (name) => { try { return new DatabaseSync(join(dir, name), { readOnly: true }); } catch { return null; } };
const world = open('world/world.db');
if (world) {
  try {
    const rows = world.prepare('SELECT cellKey, length(doc) AS n FROM cells ORDER BY n DESC').all();
    const sizes = rows.map((r) => Number(r.n)).sort((a, b) => a - b);
    const q = (p) => (sizes.length ? sizes[Math.min(sizes.length - 1, Math.ceil(p * sizes.length) - 1)] : 0);
    out.cells = { n: sizes.length, totalBytes: sizes.reduce((a, b) => a + b, 0), p50: q(0.5), p95: q(0.95), max: sizes[sizes.length - 1] ?? 0,
      top: rows.slice(0, 5).map((r) => ({ cellKey: r.cellKey, bytes: Number(r.n) })) };
  } catch (e) { out.cellsError = String(e.message); }
  world.close();
}
const players = open('players.db');
if (players) {
  try {
    const one = (sql) => { try { return Number(Object.values(players.prepare(sql).get())[0]); } catch { return null; } };
    out.players = { characters: one('SELECT count(*) FROM players'), snapshots: one('SELECT count(*) FROM snapshots'),
      factsRows: one('SELECT count(*) FROM player_facts'), factsBytes: one('SELECT coalesce(sum(length(facts)),0) FROM player_facts'),
      docBytes: one('SELECT coalesce(sum(length(doc)),0) FROM players'), snapshotBytes: one('SELECT coalesce(sum(length(doc)),0) FROM snapshots') };
  } catch (e) { out.playersError = String(e.message); }
  players.close();
}
process.stdout.write(JSON.stringify(out) + '\n');
