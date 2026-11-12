// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-278 (tables): write <out>/tables-stamp.json, the identity card of a table set. The server
// reads it at boot and whenever the world's content list is adopted (src/core/tables.ts) and
// refuses a set built for another load order, another edition or another generator schema.
//
//   node tools/tables-stamp.mjs --out <dir> (--content-list <file> [--data-dir <dir>] | --data-dir <dir>)
//        [--encoding win1252] [--build-id <id>]
//
// Stamp: { schema, tool, builtAt, encoding, content: [{ name, size, sha256 }] (load order),
//          tables: { <file>: sha256 } (every table in <out>, so a hand edit is visible) }

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { takeContentArgs } from './content-args.mjs';
import { currentEncoding } from './esm-reader.mjs';

export const SCHEMA = JSON.parse(readFileSync(new URL('./tables-schema.json', import.meta.url), 'utf8'));
export const STAMP_FILE = 'tables-stamp.json';

const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

export function buildStamp(files, { outDir, buildId, encoding, now = new Date() } = {}) {
  const tables = {};
  if (outDir) {
    for (const f of readdirSync(outDir).sort()) {
      if (f === STAMP_FILE || !f.endsWith('.json')) continue;
      tables[f] = sha256(join(outDir, f));
    }
  }
  return {
    schema: SCHEMA.generator,
    tool: buildId || 'unknown',
    builtAt: now.toISOString(),
    encoding: encoding ?? currentEncoding(),
    content: files.map((p) => ({ name: basename(p), size: statSync(p).size, sha256: sha256(p) })),
    tables,
  };
}

const self = process.argv[1] ?? '';
if (import.meta.url.endsWith(self.replace(/\\/g, '/')) && self.endsWith('tables-stamp.mjs')) {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); if (i === -1) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
  const out = opt('--out');
  const buildId = opt('--build-id') ?? process.env.OMW_TABLES_BUILD_ID;
  const files = takeContentArgs(args) ?? args;
  if (!out || files.length === 0) { console.error('usage: tables-stamp.mjs --out <dir> (--content-list <file> | --data-dir <dir> | <files...>) [--encoding e] [--build-id id]'); process.exit(2); }
  const stamp = buildStamp(files, { outDir: out, buildId });
  writeFileSync(join(out, STAMP_FILE), JSON.stringify(stamp, null, 1) + '\n');
  console.log(`${join(out, STAMP_FILE)}: schema ${stamp.schema}, ${stamp.content.map((c) => c.name).join(', ')} (${stamp.encoding}), tool ${stamp.tool}`);
}
