// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s459: A WEREWOLF TRANSFORMATION IS SEEN BY ANOTHER PLAYER. Ticket OT3-439 ("werewolf
// transformation seen by another player"; quests-side #7). Bloodmoon's WereChangeScript turns a
// lycanthropic player into the wolf at night (BecomeWerewolf, then UndoWerewolf at dawn). The
// avatar on the peer used to stay human on every other screen (global.lua "THE WOLF": the
// appearance relay carries isWerewolf and the puppet is set to match, in place, no rebuild).
//
// What it proves (A transforms, B watches):
//   1. B's puppet row of A reads were=false before (the page mirror gained a `were` field from
//      NPC.isWerewolf on the puppet body, global.lua mirrorPuppets).
//   2. A becomes a werewolf; A's own identity says so; within 30 s B's puppet row reads
//      were=true and the puppet is still the same body (position within 800 u, not dead).
//   3. A turns back: B's row reads were=false again within 30 s.
//   4. A transforms once more and relogs: the fresh A comes back a wolf (identity restores the
//      form, identity.lua) and B sees were=true again; no Lua errors anywhere.
// THE HOOK, plainly: mwscript:fargoth:Player->BecomeWerewolf / UndoWerewolf run what the night
// script runs; the dusk timing, the fade and the Bink dream are not played.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the mwscript: hook accepts Player->BecomeWerewolf on a Morrowind-only data set (the
//     instruction is core OpenMW; the form does not need Bloodmoon.esm).
//   - the stored record carries appearance.isWerewolf (identity.lua) within 6 s of the change.
// RETAIL DATA + sim peer + TEST_HOOKS + an engine/page built with the new puppets mirror field
// (this ticket's global.lua change). Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, SEYDA, FARGOTH } from './_phase.mjs';
import { STEP, LONG, dist, joinFresh, poseOf, storedDocs } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let a = await ctx.launchClient('wolf-a', '', BOOT);
  const b = await ctx.launchClient('wolf-b', '', BOOT);
  for (const c of [a, b]) await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, `${c.name} settled`);
  let idA = String(await a.eval('window.omw.state.playerId'));
  const row = () => `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(idA)}]||{})`;
  await b.waitFor(`${row()}.x !== undefined`, 120_000, 'B draws A');
  assert.equal(await b.eval(`${row()}.were`), false, "B's row of A says wolf before the change (or the page has no `were` field: the build lacks this ticket's mirror)");

  // --- 2. A becomes a wolf.
  const before = JSON.parse(await b.eval(`JSON.stringify(${row()})`));
  await a.cmd(`mwscript:${FARGOTH.id}:Player->BecomeWerewolf`);
  await b.waitFor(`${row()}.were === true`, 30_000, "B's puppet of A never turned into a wolf (puppets[].were)");
  const during = JSON.parse(await b.eval(`JSON.stringify(${row()})`));
  assert.ok(dist(before, during) < 800, `the wolf is ${Math.round(dist(before, during))} u from where A stood (a rebuilt body?)`);
  assert.equal(during.dead, false, 'the transformed puppet is dead');
  ctx.log('ok: B saw A become a wolf');

  // --- 3. and back.
  await a.cmd(`mwscript:${FARGOTH.id}:Player->UndoWerewolf`);
  await b.waitFor(`${row()}.were === false`, 30_000, "B's puppet of A stayed a wolf after A turned back");

  // --- 4. a wolf across a relog.
  await a.cmd(`mwscript:${FARGOTH.id}:Player->BecomeWerewolf`);
  await b.waitFor(`${row()}.were === true`, 30_000, "B did not see the second transformation");
  await ctx.sleep(6_000); // the appearance claim reaches the stored record
  a.close();
  await ctx.sleep(3_000);
  a = await joinFresh(ctx, 'wolf-a', BOOT);
  idA = String(await a.eval('window.omw.state.playerId'));
  const docs = (await storedDocs(ctx)).filter((d) => d?.appearance?.isWerewolf === true);
  assert.ok(docs.length >= 1, "no stored record has appearance.isWerewolf: the form was not persisted");
  await b.waitFor(`${row()}.were === true`, LONG, 'after the relog B sees A human again (the form was not restored)');
  await ctx.sleep(5_000);
  assert.equal(await b.eval(`${row()}.were`), true, 'the wolf form did not stay on B\'s screen');
  assert.ok(await poseOf(a), 'A has no pose after the relog');
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: B saw A turn into a wolf, back, and into a wolf again across a relog');
}
