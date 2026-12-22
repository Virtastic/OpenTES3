// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1705 (OT3-1797, finding 402): A RETURNING CHARACTER NEVER STARTS AT CELL 0,0. A returning
// character boots at the game's default start (cell 0,0) and is teleported home by the record.
// Before 402 the join-time PlayerCellChange announced 0,0 first: the server saved it as the
// spot, so a tab closed during the loading screen logged them back in at 0,0.
// A saves at -2,-7, relogs: the server's first player.cell_change for the new session is -2,-7.
// Then A closes the tab right after Joined (before the restore lands), rejoins, and stands at -2,-7.
import assert from 'node:assert/strict';

const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const FAR = '-12500,-53100,512'; // -2,-7
const SAVED = '-2,-7';

function cellChanges(ctx, id) {
  const re = new RegExp(`"event":"player\\.cell_change"[^\\n]*"id":${id}[,}][^\\n]*`, 'g');
  const out = [];
  for (const line of ctx.serverLogTail(1e9).match(re) || []) {
    const m = line.match(/"cellKey":"([^"]*)"/);
    if (m) out.push(m[1]);
  }
  return out;
}
async function joined(ctx, c, what) {
  await c.dismissTour().catch(() => {});
  await c.waitFor('window.omw.state.state === "Joined"', 300_000, `${what}: joined`);
  await c.waitFor('Number(window.omw.state.playerId||0) > 0', 30_000, `${what}: knows its id`);
  return Number(await c.eval('window.omw.state.playerId'));
}

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer(SAVED);
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }

  // 1. Save A at -2,-7.
  let a = await ctx.launchClient('relog-a', '', BOOT);
  await joined(ctx, a, 'A');
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'A settled');
  await a.cmd('snapto:' + FAR);
  await a.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(SAVED)}`, 30_000, 'A at -2,-7');
  await ctx.sleep(8_000); // the debounced doc flush
  await a.close();
  await ctx.sleep(3_000);

  // 2. Relog: the first cell the server records for this session is the saved one.
  a = await ctx.launchClient('relog-a', '', BOOT);
  const id2 = await joined(ctx, a, 'A relog');
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'A relog settled');
  await a.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(SAVED)}`, 60_000, 'A relog home');
  await ctx.sleep(2_000);
  const first = cellChanges(ctx, id2);
  ctx.log(`relog session ${id2} cell changes: ${first.join(' -> ')}`);
  assert.ok(first.length > 0, 'the relog announced a cell');
  assert.equal(first[0], SAVED, `the server's first cell for the relog is ${first[0]}, not the saved ${SAVED}`);
  assert.ok(!first.includes('0,0'), 'the default start (0,0) was announced');
  await a.close();
  await ctx.sleep(3_000);

  // 3. Close the tab during the load (Joined, record not yet applied), then rejoin.
  // expectStuckLoading: the harness otherwise waits for the loading screen to clear (about 14 s after
  // Joined), and by then the record is applied: nothing would be closed early.
  a = await ctx.launchClient('relog-a', '', { ...BOOT, expectStuckLoading: true });
  await a.waitFor('Number(window.omw.state.playerId||0) > 0', 30_000, 'A early-close: knows its id');
  const id3 = Number(await a.eval('window.omw.state.playerId'));
  const early = cellChanges(ctx, id3);
  ctx.log(`early-close session ${id3} baselineReady=${await a.eval('window.omw.state.baselineReady')} cell changes: ${early.join(' -> ')}`);
  assert.ok(!early.includes('0,0'), 'the closed-early session announced 0,0');
  await a.close();
  await ctx.sleep(10_000); // past any debounced flush the closed session could have caused

  a = await ctx.launchClient('relog-a', '', BOOT);
  const id4 = await joined(ctx, a, 'A back');
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'A back settled');
  await a.waitFor(`String(window.omw.state.cell||"") !== "0,0" && String(window.omw.state.cell||"") !== ""`, 60_000, 'A placed');
  await ctx.sleep(3_000);
  const cell = String(await a.eval('window.omw.state.cell||""'));
  const back = cellChanges(ctx, id4);
  ctx.log(`rejoin session ${id4} cell=${cell} changes: ${back.join(' -> ')}`);
  assert.equal(cell, SAVED, `after a tab closed during the load A starts at ${cell}, not the saved ${SAVED}`);
  assert.equal(back[0], SAVED, 'the rejoin\'s first recorded cell is the saved one');
  ctx.log('ok: a returning character starts at the saved spot, never 0,0, even after a tab closed during the load');
  await a.close();
}
