// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-1719 (finding 256): how many of each item a data dir holds, across its databases: the
// character docs and mail escrow in the shared players.db, and the cell docs (containers and
// their per-character views) in every world's world.db. Every {id: string, n: number} stack in
// those JSON docs counts toward the item id (lowercased). The restore drill compares a census
// taken before the backup with one taken after the restore: a backup that caught a cross-database
// move half done shows as a difference.
//
//   node tools/item-census.mjs --data <root>                    -> prints the census (JSON)
//   node tools/item-census.mjs --data <root> --compare <file>   -> exit 1 on any difference
import { DatabaseSync } from 'node:sqlite';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

function walk(v, into) {
  if (Array.isArray(v)) { for (const x of v) walk(x, into); return; }
  if (!v || typeof v !== 'object') return;
  if (typeof v.id === 'string' && typeof v.n === 'number') {
    const k = v.id.toLowerCase();
    into[k] = (into[k] ?? 0) + v.n;
  }
  for (const x of Object.values(v)) if (x && typeof x === 'object') walk(x, into);
}

function scan(file, queries, into) {
  if (!existsSync(file)) return;
  const d = new DatabaseSync(file, { readOnly: true });
  try {
    const tables = new Set(d.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
    for (const [table, col] of queries) {
      if (!tables.has(table)) continue;
      for (const r of d.prepare(`SELECT ${col} AS j FROM ${table} WHERE ${col} IS NOT NULL`).iterate()) {
        try { walk(JSON.parse(r.j), into); } catch { /* not JSON: no stacks */ }
      }
    }
  } finally { d.close(); }
}

export function itemCensus(root) {
  const c = {};
  scan(join(root, 'players.db'), [['players', 'doc'], ['mail', 'escrow']], c);
  const worlds = [join(root, 'world', 'world.db')];
  if (existsSync(join(root, 'worlds'))) {
    for (const e of readdirSync(join(root, 'worlds'), { withFileTypes: true })) if (e.isDirectory()) worlds.push(join(root, 'worlds', e.name, 'world', 'world.db'));
  }
  for (const w of worlds) scan(w, [['cells', 'doc']], c);
  return Object.fromEntries(Object.entries(c).filter(([, n]) => n !== 0).sort(([a], [b]) => a.localeCompare(b)));
}

export function censusDiff(before, after) {
  const out = [];
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if ((before[k] ?? 0) !== (after[k] ?? 0)) out.push({ id: k, before: before[k] ?? 0, after: after[k] ?? 0 });
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i === -1 ? undefined : args[i + 1]; };
  const data = opt('--data');
  if (!data) { console.error('usage: item-census.mjs --data <root> [--compare <census.json>]'); process.exit(2); }
  const now = itemCensus(data);
  const cmp = opt('--compare');
  if (!cmp) { console.log(JSON.stringify(now)); process.exit(0); }
  const diff = censusDiff(JSON.parse(readFileSync(cmp, 'utf8')), now);
  if (diff.length) { console.error(`item census FAIL: ${diff.length} item(s) not conserved: ${JSON.stringify(diff.slice(0, 20))}`); process.exit(1); }
  console.log(`item census ok: ${Object.keys(now).length} item id(s), ${Object.values(now).reduce((a, b) => a + b, 0)} item(s) conserved`);
}
