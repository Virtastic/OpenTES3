// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1683: RE-RECORD THE NEW-GAME BOOT SET (OT3-1683). Not a pass/fail check of the game: it is the
// recorder for the chunk list play/index.html preloads for a new character (`__omwNewGame`). That
// list was recorded once by s183 (Jenkins #245) and live new characters still blocked on chunks
// missing from it inside the prison ship (docs/graphics-overhaul/first-boot.md S2): StreamFS
// records only up to the boot's release (index.html record(false)), and the ship's own reads come
// after it. So this records three windows on a cold, real new game (#mpnew=1, as s183 boots):
//   boot  -- from init to the release (StreamFS.bootSet() as s183 logged it);
//   ship  -- the first SHIP_MS after the release, standing on the ship while the opening runs;
//   dock  -- after a script Position out to Seyda Neen (-2,-9), DOCK_MS (feeds OT3-1685).
// The new list is the boot window alone: it is what the engine's start waits for, and the test below holds
// it against the bytes that start reads (OMW_START_BYTES, finding 1930). What the ship and the dock read
// besides belongs in what is fetched behind the start. It prints the ready-to-paste block with its stamp
// (the archives' directory hashes, _bootset.mjs) as `[bootset:paste]` lines, and writes JSON to
// $OMW_BOOTSET_OUT when set. That file is also what wasm-build/start-bytes.mjs takes (new=<file> --write):
// list and bytes go into the page together, or server/test/bootsetstale.test.ts stays red. It also flags the
// list stale when its stamp differs from play/'s archives or it misses a chunk of a ship model.
// RETAIL DATA REQUIRED; play/moddata/openmw-web-assets.bsa for the stamp.
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scriptMove } from './_contract.mjs';
import { currentStamp, formatList, mergeSets } from './_bootset.mjs';
import { randomBytes } from 'node:crypto';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
export const windowSize = '1280,720';
export const bootTimeoutMs = 420_000;
export const managedPeer = true;
export const SHIP_MS = 60_000;
export const DOCK_MS = 30_000;
// OT3-2208: the files inside the archives, in the order they were read. tools/play-order.mjs puts them at the front of the
// re-ordered archives: `[bootset:names]` lines (boot, then ship), or `names` in the JSON, go into server/tools/play-order-boot.txt.
export const NAMES_EVAL = 'JSON.stringify(window.StreamFS && StreamFS.recordedNames ? StreamFS.recordedNames() : [])';
export const BOOTSET_EVAL = 'JSON.stringify(window.StreamFS && StreamFS.bootSet ? StreamFS.bootSet() : null)';
/** Every read of an archive up to the first picture, for start-bytes.mjs (?startrec=1). */
export const READS_EVAL = 'JSON.stringify(window.StreamFS && StreamFS.startReads ? StreamFS.startReads() : [])';
export const DOCK = { via: 'chargen boat guard 2', line: 'Player->Position -10199 -71534 232 0', cell: /^-2,-9$/ };

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  const charId = 'c' + randomBytes(12).toString('hex');
  const a = await ctx.launchClient('newbie', '&startrec=1', { retail: true, newGame: true, joinTimeoutMs: 420_000, charId });
  const boot = JSON.parse(await a.eval(BOOTSET_EVAL) || 'null') || [];
  ctx.log(`[bootset:boot] ${JSON.stringify(boot)}`);
  const names = new Set(JSON.parse(await a.eval(NAMES_EVAL) || '[]'));
  // A new recording from the release on (record(true) starts a fresh set once the boot's closed).
  await a.eval('(StreamFS.record(true), 1)');
  await a.dismissTour(15_000).catch(() => {});
  await ctx.sleep(SHIP_MS);
  const ship = JSON.parse(await a.eval(BOOTSET_EVAL) || 'null') || [];
  ctx.log(`[bootset:ship] cell="${await a.eval('String(window.omw.state.cell||"")')}" ${JSON.stringify(ship)}`);
  for (const n of JSON.parse(await a.eval(NAMES_EVAL) || '[]')) names.add(n);
  const start = names.size;
  await a.eval('(StreamFS.record(false), StreamFS.record(true), 1)');
  let dock = [];
  try {
    await scriptMove(ctx, a, DOCK.via, DOCK.line, DOCK.cell, 'out to the Seyda Neen dock');
    await ctx.sleep(DOCK_MS);
    dock = JSON.parse(await a.eval(BOOTSET_EVAL) || 'null') || [];
  } catch (e) { ctx.log(`(dock window not recorded: ${e.message})`); }
  ctx.log(`[bootset:dock] ${JSON.stringify(dock)}`);
  const dockNames = JSON.parse(await a.eval(NAMES_EVAL) || '[]');
  await a.eval('(StreamFS.record(false), 1)');

  const list = mergeSets(boot);
  const startReads = JSON.parse(await a.eval(READS_EVAL) || '[]');
  const engine = String(await a.eval('String(window.__ENGINE_VER||"")'));
  const stamp = currentStamp(ROOT) ?? 'unknown';
  const block = formatList(list, `s1683-${engine || 'engine?'}-${new Date().toISOString().slice(0, 10)}`, stamp);
  for (const line of block.split('\n')) ctx.log(`[bootset:paste] ${line}`);
  const count = (l) => l.reduce((n, [, c]) => n + c.length, 0), chunks = count(list);
  ctx.log(`boot set: ${chunks} chunks (${chunks * 2} MB) over ${list.length} files; ${count(mergeSets(boot, ship)) - chunks} more on the ship after it; dock window ${count(mergeSets(dock))} chunks`);
  ctx.log(`start reads: ${startReads.length} for wasm-build/start-bytes.mjs (new=<the file of OMW_BOOTSET_OUT> --write): bootsetstale.test.ts is red until the bytes are written too`);
  const all = [...names];
  for (let i = 0; i < all.length; i += 40) ctx.log(`[bootset:names] ${all.slice(i, i + 40).join(' | ')}`);
  ctx.log(`files read inside the archives: ${start} up to the dock, ${dockNames.length} there`);
  if (process.env.OMW_BOOTSET_OUT) writeFileSync(process.env.OMW_BOOTSET_OUT, JSON.stringify({ engine, stamp, boot, ship, dock, list, names: all, dockNames, startReads }, null, 1) + '\n');
  if (!boot.length) throw new Error('StreamFS.bootSet() recorded nothing at the release: is StreamFS mounting /mwdata over the network (not the device store)?');
  ctx.log('ok: boot set recorded');
}
