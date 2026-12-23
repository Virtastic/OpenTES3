// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2021: ARMOUR A PLAYER ENCHANTED IS SEEN ON THE WEARER (OT3-2296, docs/sp-with-friends/906).
// An enchanted cuirass reached the friend's engine, and its maker's own at the next login, without the
// body parts it is drawn with: the wearer had a bare chest.
//
//   1. A enchants a steel cuirass and an Imperial one (mkench:<name>@<base>: the engine's own way, a copy
//      of the whole base record) and puts the steel one on.
//   2. B's engine builds A's cuirass from the steel cuirass, and B's copy of A wears it.
//   3. A leaves and joins again: A's own engine builds both from their base items.
// Pictures for the eye: s2021-a-before.png, s2021-b-sees-a.png, s2021-a-after.png.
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
const STEEL = { name: 'Steel of A', base: 'steel_cuirass' }, LEGION = { name: 'Legion of A', base: 'imperial cuirass_armor' };

const info = async (c) => JSON.parse(await c.eval('window.omw.state.netRecordInfo||"{}"'));
const idOf = async (c, name) => Object.entries(await info(c)).find(([, v]) => v.name === name)?.[0];
const builtExpr = (id, base) => `((JSON.parse(window.omw.state.netRecordInfo||"{}")[${JSON.stringify(id)}]||{}).base||"") === ${JSON.stringify(base)}`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  mkdirSync(OUT, { recursive: true });
  const boot = { ...BOOT, startCell: 'Balmora, Guild of Mages' };
  let a = await ctx.launchClient('en-a', '', boot);
  const b = await ctx.launchClient('en-b', '', boot);
  const idA = await a.eval('window.omw.state.playerId');

  // --- 1. enchanted, and the steel one put on.
  for (const m of [STEEL, LEGION]) {
    await a.cmd(`mkench:${m.name}@${m.base}`);
    await a.waitFor(`Object.values(JSON.parse(window.omw.state.netRecordInfo||"{}")).some((r) => r.name === ${JSON.stringify(m.name)})`, STEP, `"${m.name}" has its server id`);
    m.id = await idOf(a, m.name);
  }
  const localSteel = JSON.parse(await a.eval('window.omw.state.netRecords||"{}"'))[STEEL.id];
  await a.cmd(`use:${localSteel}`); // put on, as a click in the inventory does
  await a.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(localSteel)}) >= 0`, STEP, 'A wears the enchanted cuirass');
  await a.cmd('cam:3p');
  await ctx.sleep(3_000);
  for (const c of [a, b]) await c.dismissTour(3_000).catch(() => {});
  await a.screenshot(join(OUT, 's2021-a-before.png'));

  // --- 2. on B's screen.
  await b.waitFor(builtExpr(STEEL.id, STEEL.base), STEP, 'B built A\'s cuirass from the steel cuirass');
  await b.waitFor(`((JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(idA)}]||{}).eq||[]).length > 0`, STEP, 'B\'s copy of A wears something');
  await ctx.sleep(3_000);
  await b.screenshot(join(OUT, 's2021-b-sees-a.png'));
  ctx.log('ok: the friend\'s engine has the body parts of the enchanted cuirass');

  // --- 3. after A's next login.
  await ctx.sleep(5_000); // the pack is declared every 2 s
  a.close();
  await ctx.sleep(5_000);
  a = await joinFresh(ctx, 'en-a', boot);
  for (const m of [STEEL, LEGION]) await a.waitFor(builtExpr(m.id, m.base), STEP, `A's own engine built "${m.name}" from ${m.base}`);
  await a.waitFor('(window.omw.state.equippedIds||"") !== ""', STEP, 'A still wears it');
  await a.cmd('cam:3p');
  await ctx.sleep(3_000);
  await a.screenshot(join(OUT, 's2021-a-after.png'));

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: an enchanted cuirass is built with its body parts on the friend\'s screen and after a login (see the three pictures)');
}
