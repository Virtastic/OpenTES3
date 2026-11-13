// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-396: after restoring a backup, erase again every account (and character) the erasure log
// says was erased since that backup was taken.
//
//   node dist/tools/replay-erasures.mjs --data <restored data dir> [--log <erasures.jsonl>]...
//
// --log defaults to <data>/erasures.jsonl; pass the off-box copy (the one backup-sqlite.mjs
// --ship uploads) as well, or instead when the data dir came from an archive. Run with the
// server STOPPED, before it boots on the restored data. Idempotent.
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readErasureLog, replayErasures, ERASURE_LOG } from '../src/persist/erase';

export async function main(argv: string[]): Promise<number> {
  const opt = (k: string): string[] => argv.flatMap((a, i) => (a === k && argv[i + 1] ? [argv[i + 1]!] : []));
  const data = opt('--data')[0];
  if (!data) { console.error('usage: replay-erasures --data <dir> [--log <erasures.jsonl>]...'); return 2; }
  const logs = opt('--log');
  if (logs.length === 0) logs.push(join(data, ERASURE_LOG));
  const entries = logs.flatMap((l) => readErasureLog(resolve(l)));
  const r = await replayErasures(resolve(data), entries);
  console.log(`replayed ${entries.length} logged erasures: ${r.accounts} accounts, ${r.characters} characters re-erased`);
  return 0;
}

export const isMainModule = (url: string, argv1 = process.argv[1] ?? ''): boolean =>
  url === pathToFileURL(argv1).href || /replay-erasures\.(ts|mjs|js)$/.test(argv1);
if (isMainModule(import.meta.url)) process.exit(await main(process.argv.slice(2)));
