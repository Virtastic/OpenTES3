// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2765: MADE THINGS WHOSE RECORD IS GONE, above all the enchantment of a made sword.
//
// Until finding 2765 the server, making room among the made records, deleted enchantments that swords somebody still carried
// name. This tool finds them, and says which of them a backup's records.db still has. IT ONLY REPORTS and opens every file to read.
//
//   node tools/lost-records.mjs --data <data dir>                                   what is gone (any time)
//   node tools/lost-records.mjs --data <data dir> --from <a backup's records.db>    and what of it the backup has
//
// Putting back (--apply) is not in this version.
// JSON on stdout (numbers of records only, nobody's name), a summary on stderr. Exit 0 = done, 1 = refused, 2 = usage.
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const REF = /mp_(?:spell|potion|enchantment|armor|weapon|clothing|book|misc)_\d+/g; // as core/recordevict.ts
const num = (id) => Number(id.slice(id.lastIndexOf('_') + 1));

class Refused extends Error {}
const refuse = (why) => { throw new Refused(why); };
const read = (file) => new DatabaseSync(file, { readOnly: true });

/** id -> how many stored rows of this database name it. */
function countNames(file, into) {
  if (!existsSync(file)) return;
  const db = read(file);
  try {
    for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) {
      for (const row of db.prepare(`SELECT * FROM "${name.replace(/"/g, '""')}"`).iterate()) {
        const ids = new Set();
        for (const v of Object.values(row)) if (typeof v === 'string' && v.includes('mp_')) for (const m of v.match(REF) ?? []) ids.add(m);
        for (const id of ids) into.set(id, (into.get(id) ?? 0) + 1);
      }
    }
  } finally { db.close(); }
}

/** What a record names and is not there. `held`: how many stored rows name an item that names it (snapshots and trades count too). */
export function findMissing(data) {
  const file = join(data, 'world', 'records.db');
  if (!existsSync(file)) refuse(`no ${file}`);
  const have = new Set(), named = new Map(), db = read(file);
  try {
    for (const r of db.prepare('SELECT recordNetId, data FROM records').iterate()) {
      have.add(r.recordNetId);
      for (const id of new Set(r.data.match(REF) ?? [])) if (id !== r.recordNetId) (named.get(id) ?? named.set(id, []).get(id)).push(r.recordNetId);
    }
  } finally { db.close(); }
  const rows = new Map();
  for (const f of [join(data, 'players.db'), join(data, 'trades.db'), join(data, 'social.sqlite'), join(data, 'world', 'world.db')]) countNames(f, rows);
  return [...named].filter(([id]) => !have.has(id)).sort(([a], [b]) => num(a) - num(b))
    .map(([id, by]) => ({ id, namedBy: by, held: by.reduce((n, i) => n + (rows.get(i) ?? 0), 0) }));
}

export function main(argv) {
  const opt = (k) => { const i = argv.indexOf(k); return i === -1 || argv[i + 1]?.startsWith('--') ? undefined : argv[i + 1]; };
  const data = opt('--data'), from = opt('--from');
  if (argv.includes('--apply')) { console.error('lost-records: --apply is not in this version; nothing was changed'); return 2; }
  if (!data || (argv.includes('--from') && !from)) {
    console.error('usage: lost-records.mjs --data <dir> [--from <backup records.db>]');
    return 2;
  }
  const file = join(resolve(data), 'world', 'records.db');
  if (from && !existsSync(from)) refuse(`no such file: ${from}`);
  if (from && resolve(from) === file) refuse('--from is today\'s own file');
  const missing = findMissing(resolve(data));
  let back = [];
  if (from) {
    const old = read(from);
    try {
      const get = old.prepare('SELECT recordNetId, kind, data, byAccount FROM records WHERE recordNetId = ?');
      back = missing.map((m) => get.get(m.id)).filter((r) => r !== undefined && r.recordNetId.startsWith(`mp_${r.kind}_`));
    } finally { old.close(); }
  }
  console.log(JSON.stringify({ missing, ...(from ? { inBackup: back.map((r) => r.recordNetId) } : {}) }, null, 1));
  console.error(`lost-records: ${missing.length} gone, ${missing.filter((m) => m.held > 0).length} of them on something still held`
    + (from ? `; ${back.length} of them in the backup` : ''));
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (err) {
    console.error(`lost-records: ${err instanceof Refused ? 'REFUSED' : 'failed'}: ${err.message}`);
    process.exitCode = 1;
  }
}
