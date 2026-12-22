// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1681: AN ARROW STUCK IN A PEER NPC IS THE SHOOTER'S ALONE. OT3-1063 findings 294 (OT3-1742) and
// 295 (OT3-1743). Vanilla stores a shot arrow in the victim (fProjectileThrownStoreChance, 25 %) for
// the shooter to take back from the body. On the sim peer it went into the SHARED actor, so every
// friend's copy of the corpse (OT3-82) held it. Now the peer reports it (PeerArrowStuck, server log
// world.arrow_stuck) and the server keeps it, saved with the cell doc, for the shooter's copy only.
//
// What it proves:
//   1. A (bow, iron arrows, marksman 100) and B stand by a scrib the peer holds in -2,-7 (s138's spot).
//   2. A shoots it dead (real shots: the avatar on the peer looses them, s138).
//   3. B's copy of the corpse holds none of A's iron arrows (loot: hook: "moved:0").
//   4. When the server logged k arrows stuck for A (25 % a hit, so k may be 0), A's copy gives back
//      k of them; k = 0 is logged and leaves step 4 unproven for this run (not a failure).
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1. Not run at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { countOf, srv } from './_journey.mjs';
import { focus, walkTo } from './_realfight.mjs';

export const managedPeer = true;
export const windowSize = '1280,720';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;

const SPOT = '-12500,-53100,512';
const BOW = 'long bow', ARROW = 'iron arrow', VICTIM = 'scrib';
const STEP = 30_000;

async function loot(ctx, c, item) {
  await c.eval('window.omw.state.lootTest = ""; 1');
  await c.cmd(`loot:${VICTIM}:${item}`);
  await c.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, `${c.name}: the loot: hook answered for ${item}`);
  await ctx.sleep(3_000);
  return String(await c.eval('window.omw.state.lootTest'));
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-7')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('arrow-a', '', BOOT);
  const b = await ctx.launchClient('arrow-b', '', BOOT);
  for (const c of [a, b]) {
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, `${c.name} settled`);
    await c.cmd('snapto:' + SPOT);
  }
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 120_000, 'the cell is puppeted (the peer holds it)');
  const probeOf = async () => JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"'))[VICTIM] || null;
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(VICTIM)}]`, 120_000, 'a scrib in the probe');
  ctx.log('ok: 1. A and B at the spot, a scrib in the peer\'s cell');

  await a.cmd(`equip:${BOW}:16`);
  await a.evalAsync(`Promise.all(Array.from({ length: 30 }, () => window.omw.send('give:${ARROW}')))`);
  await ctx.sleep(1_000);
  await a.cmd(`equip:${ARROW}:18`);
  await a.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(ARROW)}) >= 0`, 15_000, 'quiver equipped');
  await a.cmd('setskill:marksman:100');
  await ctx.sleep(3_000);
  const bArrows0 = await countOf(b, ARROW);
  const deadExpr = `((JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(VICTIM)}]||{}).dead === true)`;
  await focus(a);
  let shots = 0;
  for (const until = Date.now() + 300_000; Date.now() < until && shots < 40 && !(await a.eval(deadExpr)); ) {
    const p = await probeOf();
    const me = JSON.parse(await a.eval('window.omw.state.pose||"{}"'));
    if (p && Math.hypot(p.x - me.x, p.y - me.y) > 160) { await walkTo(ctx, a, probeOf, 120); continue; }
    if (p) await a.cmd(`face:${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z + [20, 40, 60][shots % 3])}`);
    await a.cmd('stance:weapon');
    await ctx.sleep(300);
    await a.mouseHold(1500);
    shots++;
    await ctx.sleep(3_000);
  }
  assert.ok(await a.eval(deadExpr), `the ${VICTIM} did not die after ${shots} shots (s138 covers why a shoot can miss)`);
  ctx.log(`ok: 2. A killed the ${VICTIM} in ${shots} shot(s)`);
  await ctx.sleep(3_000);

  const stuck = srv(ctx, 'world.arrow_stuck').filter((e) => e.item === ARROW).length;
  ctx.log(`the server kept ${stuck} stuck ${ARROW}(s) for A`);
  // The hook answers "moved:<n>" for a corpse it opened, "moved:0" when it holds none (global.lua mpTestLoot).
  for (let i = 0; i < 3; i++) assert.equal(await loot(ctx, b, ARROW), 'moved:0', "B looted A's stuck arrow (finding 294), or saw no corpse");
  assert.equal(await countOf(b, ARROW), bArrows0, "B's arrow count rose");
  ctx.log("ok: 3. B's copy of the corpse holds none of A's arrows");

  if (stuck === 0) {
    ctx.log('NOTE: no arrow stuck this run (25 % a hit); step 4 unproven');
  } else {
    const before = await countOf(a, ARROW);
    const got = await loot(ctx, a, ARROW);
    assert.equal(got, `moved:${stuck}`, `A's copy did not give back the ${stuck} stuck arrow(s): ${got}`);
    assert.equal(await countOf(a, ARROW), before + stuck, "A's quiver did not take the stuck arrows back");
    ctx.log(`ok: 4. A took back ${stuck} stuck arrow(s)`);
  }
  for (const x of [a, b]) assert.equal(x.luaErrors().length, 0, `${x.name}: Lua errors:\n` + x.luaErrors().join('\n'));
  ctx.log("PASS: A's stuck arrows are in A's copy of the corpse only");
}
