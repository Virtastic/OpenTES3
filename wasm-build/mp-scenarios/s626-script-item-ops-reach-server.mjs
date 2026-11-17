// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s626: A SCRIPT'S AddItem INTO A CONTAINER REACHES THE SERVER, AND A SCRIPT'S PlaceAtPC IS A
// PLACEMENT, NOT A DROP (OT3-72, OT3-75; the end-of-frame netting of OT3-138 rides along).
//
// OT3-72: containerextensions.cpp's AddItem/RemoveItem run inside a ScriptItemOpScope, the
// containerstore hook passes script=true to _onItemTransferred, and objects.lua queues the move
// and reports it a tick later (objects.flushScriptItemOps) as a ContainerOpRequest put/take
// (the "[mp] loot: put ..." console line is sendContainerOp's own). Before, a quest's AddItem on
// an NPC or a chest never left the engine that ran it.
// OT3-75: PlaceItem / PlaceItemCell / PlaceAt (PlaceAtPC, PlaceAtMe) mark the object they create
// (MWMP::markScriptPlaced) and objects.lua's onItemActive reports it with fromInventory=false:
// the server spawns it as a placement (world.spawn) and never as the player's drop (no debit of
// the player's pack; a drop of an item the pack does not hold is logged object.unowned_drop
// with fromInventory=true and refused under [rules] noDrop).
//
//   1. A stands beside the census courtyard barrel (`chargen barrel fatigue`, s320's barrel, the
//      only non-flora container in Seyda Neen's 3x3) and loots one item from it, so A's engine
//      holds the barrel's server state (a known state is what turns a script op into a put; an
//      unknown one into a first-open read).
//   2. A's engine runs `AddItem "<ITEM>" 1` with the barrel as the implicit ref (the mwscript:
//      test hook = a dialogue result's line, OT3-526). A's console says the put was sent, the
//      server answered it (no "[mp] container op rejected"), and the server holds it: either
//      A's state of the barrel lists ITEM (a plain put) or, when the barrel is phase-relevant in
//      the real tables, the server logged the put as the echo of A's quest effect
//      (world.container_script_echo) -- both are the report OT3-72 adds.
//   3. A's engine runs `PlaceAtPC "<PLACED>" 1 64 0` (PLACED is not in A's pack): the server logs
//      world.spawn of PLACED by A, no object.unowned_drop for it says fromInventory=true, and A's
//      pack never held it (count 0 before and after).
// ASSUMPTIONS ONLY A RUN CAN CONFIRM (written without a harness run): the barrel stands at
// s320's spot; loot:<record>:* reaches containers (OT3-278); PlaceAtPC with an implicit ref in
// the hook drops the item within onItemActive's reach of A.
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1.
import assert from 'node:assert/strict';
import { RETAIL, SEYDA, STEP, srvEvents, waitSrv } from './_phase.mjs';
import { closeWindows, countOf } from './_dayone.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const BARREL = 'chargen barrel fatigue';
const BARREL_AT = [-10700, -71800, 200]; // beside it (s320/s433), in -2,-9
const ITEM = 'ingred_moon_sugar_01';
const PLACED = 'misc_com_bucket_01';
const nearExpr = (x, y, r) => `(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${x}),p.y-(${y}))<${r};})()`;
const statesOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.containerItems||"{}"')));

/** mwscript:<rec>:<line> on `c`, waiting for the hook's own answer (s209's runHook). */
async function runHook(ctx, c, rec, line, budgetMs = 4 * STEP) {
  const said = () => c.logMatches(/\[mp\] (mpTestRunScript|nearestContentRef)/);
  const until = Date.now() + budgetMs;
  let last = '';
  while (Date.now() < until) {
    const n0 = said().length;
    await c.cmd(`mwscript:${rec}:${line}`);
    let ran, missed;
    while (Date.now() < until && !ran && !missed) {
      await ctx.sleep(500);
      const fresh = said().slice(n0);
      if (fresh.length) last = fresh.join(' | ');
      assert.ok(!fresh.some((l) => /engine built without OMW_TEST_HOOKS/.test(l)), 'the engine has no mp.testRunResult: bake it with TEST_HOOKS=1');
      ran = fresh.find((l) => /mpTestRunScript: \S+.* id=/.test(l));
      missed = fresh.some((l) => /mpTestRunScript: no ref of/.test(l));
    }
    if (ran) return ran;
    if (missed) await ctx.sleep(2_000);
  }
  throw new Error(`${c.name}: mwscript:${rec}:${line} never ran (console: ${last || 'no answer from the hook'})`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('si-a', '', BOOT);
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A puppets the cell actors (the peer holds Seyda Neen)');
  const nameA = `si-a-${ctx.runId}`.toLowerCase();
  const rejected = () => a.logMatches(/\[mp\] container op rejected/);

  // --- 1. A loots the barrel: A's engine now holds its server state.
  const [bx, by, bz] = BARREL_AT;
  await a.cmd(`snapto:${bx},${by},${bz}`);
  await a.waitFor(nearExpr(bx, by, 150), STEP, `A did not arrive beside ${BARREL}`);
  const before = Object.keys(await statesOf(a));
  let res = '';
  for (let tries = 0; tries < 6; tries++) {
    await a.eval('window.omw.state.lootTest = ""; window.omw.state.lootItem = ""; 1');
    await a.cmd(`loot:${BARREL}:*`);
    await a.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, 'the loot command ran');
    res = String(await a.eval('window.omw.state.lootTest'));
    if (res !== 'no-corpse') break;
    await ctx.sleep(8_000);
  }
  assert.notEqual(res, 'no-corpse', `there is no ${BARREL} beside A in "${await a.eval('String(window.omw.state.cell||"")')}"`);
  await a.waitFor(`Object.keys(JSON.parse(window.omw.state.containerItems||"{}")).some(function(k){return ${JSON.stringify(before)}.indexOf(k)<0;})`,
    2 * STEP, `A never got the server's state of ${BARREL} (the seed round trip)`);
  const barrelKey = Object.keys(await statesOf(a)).find((k) => !before.includes(k));
  ctx.log(`A holds the barrel's state as ${barrelKey}: ${JSON.stringify((await statesOf(a))[barrelKey])}`);
  await closeWindows(ctx, a);
  await ctx.sleep(4_000); // the loot's own op settles before the script's
  assert.deepEqual(rejected(), [], `the loot itself was refused: ${rejected().slice(-2).join(' | ')}`);

  // --- 2. A quest line's AddItem into the barrel reaches the server.
  const puts = () => a.logMatches(new RegExp(`\\[mp\\] loot: put 1 x ${ITEM} into`, 'i'));
  ctx.log(`hook: ${await runHook(ctx, a, BARREL, `AddItem "${ITEM}" 1`)}`);
  for (const until = Date.now() + 2 * STEP; Date.now() < until && puts().length === 0;) await ctx.sleep(500);
  assert.ok(puts().length > 0, `A's engine ran AddItem on ${BARREL} but never reported it (no "[mp] loot: put 1 x ${ITEM}" line): `
    + 'the script op stayed on the engine that ran it (OT3-72)');
  const held = `(function(){var s=JSON.parse(window.omw.state.containerItems||"{}")[${JSON.stringify(barrelKey)}]||{};`
    + `for(var k in s){if(k.toLowerCase()===${JSON.stringify(ITEM)}&&s[k]>=1)return true;}return false;})()`;
  const echoed = () => srvEvents(ctx, 'world.container_script_echo').find((e) => String(e.from).toLowerCase() === nameA
    && String(e.itemId).toLowerCase() === ITEM && e.op === 'put');
  let how = '';
  for (const until = Date.now() + 2 * STEP; Date.now() < until && !how && rejected().length === 0;) {
    if (await a.eval(held)) how = 'committed into the barrel row';
    else if (echoed()) how = `taken as the echo of A's quest effect (${JSON.stringify(echoed())})`;
    else await ctx.sleep(500);
  }
  assert.deepEqual(rejected(), [], `the server refused the script's put: ${rejected().slice(-2).join(' | ')}`);
  assert.ok(how, `the server never took the script's put of ${ITEM} (barrel state: ${JSON.stringify((await statesOf(a))[barrelKey])})`);
  ctx.log(`ok (OT3-72): AddItem on ${BARREL} reached the server as a put, ${how}`);

  // --- 3. A quest line's PlaceAtPC is a placement, not A's drop.
  assert.equal(await countOf(a, PLACED), 0, `A already carries a ${PLACED}`);
  ctx.log(`hook: ${await runHook(ctx, a, BARREL, `PlaceAtPC "${PLACED}" 1 64 0`)}`);
  const spawn = await waitSrv(ctx, 'world.spawn', (es) => es.find((e) => String(e.by).toLowerCase() === nameA
    && String(e.recordId).toLowerCase() === PLACED), 2 * STEP, `A's engine placed a ${PLACED} and the server never spawned it`);
  ctx.log(`spawned: ${JSON.stringify(spawn)}`);
  const asDrop = srvEvents(ctx, 'object.unowned_drop').filter((e) => String(e.recordId).toLowerCase() === PLACED && e.fromInventory === true);
  assert.deepEqual(asDrop, [], `the script's placement was reported as A's drop out of the pack: ${JSON.stringify(asDrop)}`);
  await ctx.sleep(3_000);
  assert.equal(await countOf(a, PLACED), 0, `the placement put a ${PLACED} in A's pack`);
  ctx.log('PASS: a script\'s AddItem into a container is reported and held by the server; a script\'s PlaceAtPC is a placement, not a drop');
}
