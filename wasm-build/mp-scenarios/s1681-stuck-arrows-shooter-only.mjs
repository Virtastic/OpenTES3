// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1681: AN ARROW STUCK IN A PEER NPC IS THE SHOOTER'S ALONE. OT3-1063 findings 294 (OT3-1742) and
// 295 (OT3-1743). Vanilla stores a shot arrow in the victim (fProjectileThrownStoreChance, 25 %) for
// the shooter to take back from the body. On the sim peer it went into the SHARED actor, so every
// friend's copy of the corpse (OT3-82) held it. Now the peer reports it (PeerArrowStuck, server log
// world.arrow_stuck) and the server keeps it, saved with the cell doc, for the shooter's copy only.
//
// What it proves:
//   1. A (bow, iron arrows, marksman 100) and B stand by Seyda Neen's placed mudcrab (-2,-9; Fight 83, so it
//      is one body for everybody and no private fight takes it; s59, s401). Until 2026-12-22 the mark was a
//      scrib in -2,-7, where a list places a scrib, a rat or a kwama forager by chance; it has 8 health, so
//      one shot killed it and three runs of four had no stuck arrow to judge.
//   2. A shoots it dead with short draws (2 damage an arrow, 15 health: about 8 hits).
//   3. B's copy of the corpse holds none of A's iron arrows (loot: hook: "moved:0").
//   4. The server logged k arrows stuck for A (25 % a hit); A's copy gives back k of them. k = 0 (one run in
//      ten) is logged and leaves 3 and 4 unproven for this run (not a failure).
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1. Not run at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { countOf, srv, toughen } from './_journey.mjs';
import { actorTapOf, besideInCell, bodyDeadExpr, bodyTarget, focus, pinForBoth } from './_realfight.mjs';

export const managedPeer = true;
export const windowSize = '1280,720';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;

const CELL = '-2,-9', SHORE = '-15000,-67712,200'; // 218 u from the crab's place (-15218,-67712)
const BOW = 'long bow', ARROW = 'iron arrow', VICTIM = 'mudcrab';
export const DRAW_MS = 200; // let go before the wind-up: the least damage of bow and arrow (1 + 1)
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
  if (!ctx.startSimPeer(CELL)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('arrow-a', '', BOOT);
  const b = await ctx.launchClient('arrow-b', '', BOOT);
  for (const c of [a, b]) {
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, `${c.name} settled`);
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 180_000, `${c.name}: the cell is puppeted (the peer holds it)`);
  }
  await toughen(ctx, a, 2); // the crab bites for 1 all along
  for (const c of [a, b]) await c.cmd('snapto:' + SHORE);
  const mark = await pinForBoth(ctx, a, b, VICTIM, { moveAfterMs: 15_000, offB: 300 });
  let lastAt = mark.a;
  const markAt = async () => {
    const [pr, tap] = [JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"')), await actorTapOf(a)];
    return (lastAt = bodyTarget(pr, tap.last, VICTIM, mark.key, { now: tap.now }) || lastAt);
  };
  const beside = (p, off, sideways = 0) => { const q = besideInCell({ cell: CELL, ...p }, off, sideways); return `snapto:${q.x},${q.y},${q.z}`; };
  ctx.log(`ok: 1. A and B by the ${VICTIM} ${mark.key}`);

  await a.cmd(`equip:${BOW}:16`);
  await a.evalAsync(`Promise.all(Array.from({ length: 45 }, () => window.omw.send('give:${ARROW}')))`);
  await ctx.sleep(1_000);
  await a.cmd(`equip:${ARROW}:18`);
  await a.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(ARROW)}) >= 0`, 15_000, 'quiver equipped');
  await a.cmd('setskill:marksman:100');
  await ctx.sleep(3_000);
  const bArrows0 = await countOf(b, ARROW);
  const deadExpr = bodyDeadExpr(VICTIM, mark.key);
  await focus(a);
  let shots = 0;
  for (const until = Date.now() + 300_000; Date.now() < until && shots < 45 && !(await a.eval(deadExpr)); shots++) {
    let p = await markAt();
    const me = JSON.parse(await a.eval('window.omw.state.pose||"{}"'));
    if (Math.hypot(p.x - me.x, p.y - me.y) > 160) { await a.cmd(beside(p, 90)); await ctx.sleep(2_000); p = await markAt(); }
    await a.cmd(`face:${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z + [20, 40, 60][shots % 3])}`);
    await a.cmd('stance:weapon');
    await ctx.sleep(300);
    await a.mouseHold(DRAW_MS);
    await ctx.sleep(2_500);
  }
  assert.ok(await a.eval(deadExpr), `the ${VICTIM} did not die after ${shots} short draws (s138 covers why a shoot can miss)`);
  ctx.log(`ok: 2. A killed the ${VICTIM} in ${shots} shot(s)`);
  for (const [c, side] of [[a, 0], [b, 120]]) await c.cmd(beside(await markAt(), 90, side));
  await ctx.sleep(3_000);

  const stuck = srv(ctx, 'world.arrow_stuck').filter((e) => e.item === ARROW).length;
  ctx.log(`the server kept ${stuck} stuck ${ARROW}(s) for A`);
  // The hook answers "moved:<n>" for a corpse it opened, "moved:0" when it holds none (global.lua mpTestLoot).
  for (let i = 0; i < 3; i++) assert.equal(await loot(ctx, b, ARROW), 'moved:0', "B looted A's stuck arrow (finding 294), or saw no corpse");
  assert.equal(await countOf(b, ARROW), bArrows0, "B's arrow count rose");
  ctx.log("ok: 3. B's copy of the corpse holds none of A's arrows");

  if (stuck === 0) {
    ctx.log('NOTE: no arrow stuck this run (25 % a hit); steps 3 and 4 unproven');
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
