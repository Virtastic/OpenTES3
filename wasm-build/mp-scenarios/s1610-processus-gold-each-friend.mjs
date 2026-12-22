// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1610: PROCESSUS VITELLIUS'S 200 GOLD IS EVERY FRIEND'S. OT3-1063 finding 290 (OT3-1738). Death of a
// Taxman tells each character (MV_DeadTaxman 10, on activating the body) that the taxman carried 200
// gold. The finding suspected first-come corpse gold, because gold is never a quest item. The server
// already loots every corpse from the character's own copy (worldstate.ts containerView, OT3-82; pinned
// by server/test/questgold.test.ts); this scenario checks it on the real born corpse, live.
//
// What it proves:
//   1. A and B stand at Processus's body in the Seyda Neen swamp (-3,-9).
//   2. A takes the gold through the body's window take (loot: hook): 200 land in A's pack.
//   3. B, after A, takes from their own look at the same body: 200 land in B's pack as well.
//   4. Both take the tax record (bk_seydaneentaxrecord, a quest carrier's item) too.
//   5. A, on a second loot of the body, finds no more gold (their copy is empty).
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1. Not run at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { countOf } from './_journey.mjs';

export const managedPeer = true;
export const windowSize = '1280,720';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

const BODY = 'processus vitellius', GOLD = 'gold_001', RECORD = 'bk_seydaneentaxrecord';
// Processus lies at -19517,-67530,182 (cell -3,-9), on land. The first landing was 2900 u off, in the sea (ground
// at -152): slaughterfish water, for a new character of 40 health. Each friend stands on a side of their own.
const SIDE = { a: 80, b: -80 };
const landing = (who) => `${-19517 + SIDE[who]} -67530 260`;

async function pose(c, rec) {
  await c.eval("window.omw.state.objPose = null; 'cleared'");
  await c.cmd(`objpose:${rec}`);
  await c.waitFor('typeof window.omw.state.objPose === "string"', 15_000, `${c.name}: objpose answered for ${rec}`);
  const p = String(await c.eval('window.omw.state.objPose')).split('|');
  return p.length === 7 ? { x: Number(p[4]), y: Number(p[5]), z: Number(p[6]) } : null;
}
async function toBody(ctx, c, who) {
  await c.cmd(`mwscript:fargoth:Player->Position ${landing(who)} 0`);
  await ctx.sleep(6_000);
  let p = null;
  for (let i = 0; i < 10 && !p; i++) { p = await pose(c, BODY); if (!p) await ctx.sleep(2_000); }
  assert.ok(p, `${c.name}: no ${BODY} near where the record puts it (cell -3,-9)`);
  await c.cmd(`snapto:${Math.round(p.x + SIDE[who])},${Math.round(p.y)},${Math.round(p.z + 60)}`);
  await ctx.sleep(4_000);
}
async function loot(ctx, c, item) {
  await c.eval('window.omw.state.lootTest = ""; 1');
  await c.cmd(`loot:${BODY}:${item}`);
  await c.waitFor('String(window.omw.state.lootTest||"").length > 0', 30_000, `${c.name}: the loot: hook answered for ${item}`);
  await ctx.sleep(3_000); // the take's ContainerOpRequest and its answer
  return String(await c.eval('window.omw.state.lootTest'));
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }

  const a = await ctx.launchClient('px-a', '', BOOT);
  const b = await ctx.launchClient('px-b', '', BOOT);
  for (const [c, who] of [[a, 'a'], [b, 'b']]) {
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, `${c.name} settled`);
    await toBody(ctx, c, who);
  }
  ctx.log('ok: 1. both stand at the body');

  const before = { a: await countOf(a, GOLD), b: await countOf(b, GOLD) };
  assert.equal(await loot(ctx, a, GOLD), 'moved:200', 'A: the body did not hold the 200 gold');
  assert.equal(await countOf(a, GOLD), before.a + 200, 'A: the 200 gold is not in the pack');
  ctx.log('ok: 2. A took the 200');

  assert.equal(await loot(ctx, b, GOLD), 'moved:200', 'B found the body without its 200 gold after A looted it (finding 290)');
  await ctx.sleep(3_000); // a refused take is undone on B's pack: read after it would have landed
  assert.equal(await countOf(b, GOLD), before.b + 200, 'B: the 200 gold did not stay in the pack (the server refused the take)');
  ctx.log('ok: 3. B took their own 200');

  for (const c of [a, b]) {
    assert.equal(await loot(ctx, c, RECORD), 'moved:1', `${c.name}: no tax record on the body`);
    assert.equal(await countOf(c, RECORD), 1, `${c.name}: the tax record is not in the pack`);
  }
  ctx.log('ok: 4. both have the tax record');

  assert.notEqual(await loot(ctx, a, GOLD), 'moved:200', 'A looted the 200 a second time');
  assert.equal(await countOf(a, GOLD), before.a + 200, 'A holds more than one 200');
  for (const x of [a, b]) assert.equal(x.luaErrors().length, 0, `${x.name}: Lua errors:\n` + x.luaErrors().join('\n'));
  ctx.log('PASS: each friend finds Processus\'s 200 gold and the tax record on their own copy of the body, once');
}
