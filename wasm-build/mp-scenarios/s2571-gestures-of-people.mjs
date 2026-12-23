// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2571: PEOPLE WHO STAND ABOUT MAKE THEIR GESTURES (OT3-1065 pass 333, mwmp/puppetgesture.hpp). Desele's house in
// Suran: three dancers with a chance of 80 in 100 for idle9 (their dance) at every roll, and the guests. On an engine
// without it nobody there ever leaves the plain idle.
//
// One client stands there for a minute and counts the engine's "[mp] gesture <who> <group>" lines (a test build
// only), then a second with ?idlegestures=0, which is what "idlegestures" on the server's [fx] off list does.
// THE CHECK: with it every dancer dances (idle9), without it no line at all; and no copy was put back into place
// ("puppet far-gap snap") meanwhile, since a gesture moves nobody. A picture of each is kept by hand if wanted.
// Written 2026-12-23, NOT RUN YET. Retail data, managed peer, about 6 minutes.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const CELL = "Suran, Desele's House of Earthly Delights";
const AT = [120, -273, 30]; // on the floor before the stage, about 400 units from the three of them
const DANCERS = ['breton dancer girl', 'nord dancer girl', 'redguard dancer girl'];
const WATCH_MS = 60_000;

async function watch(ctx, name, query) {
  const c = await ctx.launchClient(name, query, BOOT);
  await c.waitFor('window.omw.state.state === "Joined"', 300_000, 'joined');
  await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'settled');
  await c.cmd(`mwscript:fargoth:Player->PositionCell ${AT.join(' ')} 90 ${JSON.stringify(CELL)}`);
  await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(CELL.toLowerCase())}`, 60_000, "in Desele's house");
  await ctx.sleep(10_000 + WATCH_MS); // ten seconds for the copies to come alive
  const lines = c.logTail(6000).split('\n');
  const made = {};
  for (const l of lines) {
    const m = /\[mp\] gesture "?(.+?)"? (idle[2-9])\b/.exec(l);
    if (m) { const k = `${m[1].toLowerCase()} ${m[2]}`; made[k] = (made[k] || 0) + 1; }
  }
  const snaps = lines.filter((l) => /puppet far-gap snap/.test(l)).length;
  ctx.log(`${name}: ${JSON.stringify(made)}, put back ${snaps} times`);
  return { made, snaps };
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const on = await watch(ctx, 'gestures', '');
  for (const d of DANCERS) assert.ok(on.made[`${d} idle9`] > 0, `${d} did not dance in a minute: ${JSON.stringify(on.made)}`);
  assert.equal(on.snaps, 0, 'a copy was put back into place while it made gestures');
  const off = await watch(ctx, 'plain', '&idlegestures=0');
  assert.deepEqual(off.made, {}, 'the switch does not switch it off');
  ctx.log('PASS: the dancers dance, and the switch stops them');
}
