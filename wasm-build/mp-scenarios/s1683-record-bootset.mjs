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
//   dock  -- after a script Position out to Seyda Neen (-2,-9), DOCK_MS (feeds OT3-1685, NOT the
//            blocking list: those reads belong in the background area prefetch).
// The new list is boot + ship. It prints the ready-to-paste block with its stamp (the archives'
// directory hashes, _bootset.mjs) as `[bootset:paste]` lines, and writes JSON to
// $OMW_BOOTSET_OUT when set. server/test/bootsetstale.test.ts flags the list in index.html stale
// when its stamp differs from play/'s archives or it misses a chunk of a ship model.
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
export const BOOTSET_EVAL = 'JSON.stringify(window.StreamFS && StreamFS.bootSet ? StreamFS.bootSet() : null)';
export const DOCK = { via: 'chargen boat guard 2', line: 'Player->Position -10199 -71534 232 0', cell: /^-2,-9$/ };

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  const charId = 'c' + randomBytes(12).toString('hex');
  const a = await ctx.launchClient('newbie', '', { retail: true, newGame: true, joinTimeoutMs: 420_000, charId });
  const boot = JSON.parse(await a.eval(BOOTSET_EVAL) || 'null') || [];
  ctx.log(`[bootset:boot] ${JSON.stringify(boot)}`);
  // A new recording from the release on (record(true) starts a fresh set once the boot's closed).
  await a.eval('(StreamFS.record(true), 1)');
  await a.dismissTour(15_000).catch(() => {});
  await ctx.sleep(SHIP_MS);
  const ship = JSON.parse(await a.eval(BOOTSET_EVAL) || 'null') || [];
  ctx.log(`[bootset:ship] cell="${await a.eval('String(window.omw.state.cell||"")')}" ${JSON.stringify(ship)}`);
  await a.eval('(StreamFS.record(false), StreamFS.record(true), 1)');
  let dock = [];
  try {
    await scriptMove(ctx, a, DOCK.via, DOCK.line, DOCK.cell, 'out to the Seyda Neen dock');
    await ctx.sleep(DOCK_MS);
    dock = JSON.parse(await a.eval(BOOTSET_EVAL) || 'null') || [];
  } catch (e) { ctx.log(`(dock window not recorded: ${e.message})`); }
  ctx.log(`[bootset:dock] ${JSON.stringify(dock)}`);
  await a.eval('(StreamFS.record(false), 1)');

  const list = mergeSets(boot, ship);
  const engine = String(await a.eval('String(window.__ENGINE_VER||"")'));
  const stamp = currentStamp(ROOT) ?? 'unknown';
  const block = formatList(list, `s1683-${engine || 'engine?'}-${new Date().toISOString().slice(0, 10)}`, stamp);
  for (const line of block.split('\n')) ctx.log(`[bootset:paste] ${line}`);
  const chunks = list.reduce((n, [, c]) => n + c.length, 0);
  ctx.log(`boot set: ${chunks} chunks (${chunks * 2} MB) over ${list.length} files; dock window ${mergeSets(dock).reduce((n, [, c]) => n + c.length, 0)} chunks`);
  if (process.env.OMW_BOOTSET_OUT) writeFileSync(process.env.OMW_BOOTSET_OUT, JSON.stringify({ engine, stamp, boot, ship, dock, list }, null, 1) + '\n');
  if (!boot.length) throw new Error('StreamFS.bootSet() recorded nothing at the release: is StreamFS mounting /mwdata over the network (not the device store)?');
  ctx.log('ok: boot set recorded');
}
