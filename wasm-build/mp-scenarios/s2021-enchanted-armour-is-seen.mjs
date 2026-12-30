// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2021: ARMOUR A PLAYER ENCHANTED IS SEEN ON THE WEARER (OT3-2296, docs/sp-with-friends/906).
// An enchanted cuirass reached the friend's engine, and its maker's own at the next login, without the
// body parts it is drawn with: the wearer had a bare chest.
//
//   1. A enchants a Daedric cuirass and an Indoril one (mkench:<name>@<base>: the engine's own way, a copy
//      of the whole base record) and puts the Daedric one on.
//   2. B's engine builds A's cuirass from the Daedric cuirass, and B's copy of A wears it.
//   3. A leaves and joins again: A's own engine builds both from their base items.
// Pictures for the eye: s2021-a-before.png, s2021-b-sees-a.png, s2021-a-after.png, s2021-b-sees-a-after.png.
// RETAIL DATA + TEST_HOOKS. Unrun. Needs an engine bake and a peer image with OT3-2296.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT, RETAIL, ROOT } from './_phase.mjs';
import { STEP, joinFresh } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 12 * 60_000;

const OUT = process.env.S2021_OUT || join(ROOT, 'wasm-build', 'harness-out', 's2021');
// The test's enchantment (Water Breathing for good) costs 45 points; a steel cuirass holds 20, an ebony one 40, and the server refuses what no enchanting
// window makes (r-s2021, 28 December 2026: "enchantment beyond the item's capacity"). These two hold 60 and 55.
const WORN = { name: 'Daedric of A', base: 'daedric_cuirass' }, PACKED = { name: 'Indoril of A', base: 'indoril_mh_guard_cuirass' };

const info = async (c) => JSON.parse(await c.eval('window.omw.state.netRecordInfo||"{}"'));
const idOf = async (c, name) => Object.entries(await info(c)).find(([, v]) => v.name === name)?.[0];
const builtExpr = (id, base) => `((JSON.parse(window.omw.state.netRecordInfo||"{}")[${JSON.stringify(id)}]||{}).base||"") === ${JSON.stringify(base)}`;

/** Two spots of the guild's own path grid: both start on one spot, and inside each other neither is seen (r-s2021c). A shows B the chest. */
const A_AT = { x: -120, y: 0, z: -249 }, B_AT = { x: -256, y: 0, z: -248 };
async function apart(ctx, a, b) {
  for (const [c, at] of [[a, A_AT], [b, B_AT]]) await c.cmd(`snapto:${at.x},${at.y},${at.z + 8}`);
  await ctx.sleep(3_000);
  await a.cmd(`face:${B_AT.x},${B_AT.y},${B_AT.z + 100}`);
  await b.cmd(`face:${A_AT.x},${A_AT.y},${A_AT.z + 85}`);
  await ctx.sleep(3_000);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  mkdirSync(OUT, { recursive: true });
  const boot = { ...BOOT, startCell: 'Balmora, Guild of Mages' };
  let a = await ctx.launchClient('en-a', '', boot);
  const b = await ctx.launchClient('en-b', '', boot);
  const idA = await a.eval('window.omw.state.playerId');

  // --- 1. enchanted, and the Daedric one put on.
  for (const m of [WORN, PACKED]) {
    await a.cmd(`mkench:${m.name}@${m.base}`);
    await a.waitFor(`Object.values(JSON.parse(window.omw.state.netRecordInfo||"{}")).some((r) => r.name === ${JSON.stringify(m.name)})`, STEP, `"${m.name}" has its server id`);
    m.id = await idOf(a, m.name);
  }
  const localWorn = JSON.parse(await a.eval('window.omw.state.netRecords||"{}"'))[WORN.id];
  await a.cmd(`use:${localWorn}`); // put on, as a click in the inventory does
  await a.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(localWorn)}) >= 0`, STEP, 'A wears the enchanted cuirass');
  await apart(ctx, a, b);
  await a.cmd('cam:3p');
  await ctx.sleep(3_000);
  for (const c of [a, b]) await c.dismissTour(3_000).catch(() => {});
  await a.screenshot(join(OUT, 's2021-a-before.png'));

  // --- 2. on B's screen.
  await b.waitFor(builtExpr(WORN.id, WORN.base), STEP, 'B built A\'s cuirass from the Daedric cuirass');
  await b.waitFor(`((JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(idA)}]||{}).eq||[]).length > 0`, STEP, 'B\'s copy of A wears something');
  await ctx.sleep(3_000);
  await b.screenshot(join(OUT, 's2021-b-sees-a.png'));
  // Both sides on both screens (r-s2021d: the friend saw the enchantment's glow on the chest, the wearer none on their own back).
  await a.cmd('cam:round:180:95');
  await ctx.sleep(2_000);
  await a.screenshot(join(OUT, 's2021-a-own-front.png'));
  await a.cmd(`face:${2 * A_AT.x - B_AT.x},${A_AT.y},${A_AT.z + 100}`);
  await ctx.sleep(2_000);
  await b.screenshot(join(OUT, 's2021-b-sees-a-back.png'));
  ctx.log('ok: the friend\'s engine has the body parts of the enchanted cuirass');

  // --- 3. after A's next login.
  await ctx.sleep(5_000); // the pack is declared every 2 s
  a.close();
  await ctx.sleep(5_000);
  a = await joinFresh(ctx, 'en-a', boot);
  for (const m of [WORN, PACKED]) await a.waitFor(builtExpr(m.id, m.base), STEP, `A's own engine built "${m.name}" from ${m.base}`);
  await a.waitFor('(window.omw.state.equippedIds||"") !== ""', STEP, 'A still wears it');
  await a.cmd('cam:3p');
  await ctx.sleep(3_000);
  await a.screenshot(join(OUT, 's2021-a-after.png'));
  await apart(ctx, a, b);
  await b.screenshot(join(OUT, 's2021-b-sees-a-after.png'));

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: an enchanted cuirass is built with its body parts on the friend\'s screen and after a login (see the pictures)');
}
