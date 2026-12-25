// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// THE SIMULATOR DIES AND COMES BACK, for the scenarios that ask what survives it (s2013, s2014).
// Needs `export const managedPeer = true` (the server owns its peer, so it restarts it).
// Library, not a scenario (leading underscore).
import { execSync } from 'node:child_process';
import { peerLines } from './_phase.mjs';

export const holderOf = async (c) => String(await c.eval('window.omw.state.authorityHolder||"none"'));

/** Polls `probe` until it answers something truthy, and returns that. */
export async function until(ctx, ms, what, probe) {
  let last;
  for (const by = Date.now() + ms; Date.now() < by;) {
    last = await probe();
    if (last) return last;
    await ctx.sleep(500);
  }
  throw new Error(`${what} (last: ${JSON.stringify(last)})`);
}

/** Kills the peer like a crash (s119: the engine ignores TERM; by exact name, a pattern matches its own shell),
 *  waits until client `c` hears of the loss and of the new holder, then `settleMs` for the cells to load.
 *  Returns the new peer's log lines and for how long the world stood still. */
export async function restartPeer(ctx, c, { settleMs = 20_000 } = {}) {
  const said = peerLines(ctx).length;
  let left = '';
  try { left = execSync('pgrep -x openmw | xargs -r kill -9; pgrep -x openmw | wc -l', { encoding: 'utf8' }).trim(); } catch (e) { left = 'kill failed: ' + e.message; }
  const downAt = Date.now();
  ctx.log(`peer killed (openmw processes left: ${left})`);
  await until(ctx, 120_000, 'the server never noticed its peer die', async () => (await holderOf(c)) === 'none');
  await until(ctx, 300_000, 'the server never restarted its peer', async () => (await holderOf(c)) !== 'none');
  const stillMs = Date.now() - downAt;
  ctx.log(`the world stood still for ${(stillMs / 1000).toFixed(1)} s`);
  await ctx.sleep(settleMs);
  return { lines: peerLines(ctx).slice(said), stillMs };
}
