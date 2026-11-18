// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s861: WITH SCRIPT CLASSES ON, THE PLAYER'S HARMFUL SPELL WAKES OnPCHitMe ON A CLIENT-CLASS
// SCRIPT (OT3-339, the spell half; s860 is the weapon half). On the desktop path a harmful
// effect reaches onHit through applyProtections, which sets OnPCHitMe. On a client the effect on
// a puppet is parked by the puppet seam (spelleffects.cpp) and forwarded to the peer, and the
// seam returns before applyProtections; the peer's copy does not run a client-class script. So
// the one copy that runs it never saw a spell: a Fire Bite on a writ target or a colonist was
// ignored. The seam now sets OnPCHitMe itself, once per effect instance, for the local player's
// harmful cast on a puppet whose script is client-class.
// THE TARGET: Gamin Girith, outside Fort Frostmoth (Bloodmoon.esm, exterior -22,16). GaminScript
// (scanner: run=client) declares OnPCHitMe and returns on its first line while CO_1 < 10, which
// is every new character: nothing in it ever clears the flag, so the local is the evidence.
//   1. A and B both see Gamin as a puppet; his script holds OnPCHitMe 0 on both engines;
//   2. A casts Fire Bite (a real cast: learned, selected, the use key, _spell.mjs) at him until
//      the puppet seam forwards a hit (magicFwd) -- no weapon is drawn, so no notePcHit;
//   3. A's GaminScript holds OnPCHitMe 1; B's (B cast nothing) still 0.
// SERVER CONFIG: [sharing] scriptClasses = true with the scanner's real tables (_phase.mjs).
// RETAIL DATA (Morrowind + Bloodmoon) + the managed sim peer + an engine baked with TEST_HOOKS=1
// (lscript:, learnspell:, face:, press:). FIRST RUN (sweep of 468af73c): ?start=Fort Frostmoth
// worked (exterior -22,17), but Gamin is in -22,16 and the probe lists only the player's own cell;
// the clients now step into his cell first.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, scriptClassesEnv, waitClasses } from './_phase.mjs';
import { probeOf, snapBeside } from './_realfight.mjs';
import { FIRE_BITE, castAt, prepareCast } from './_spell.mjs';
import { localsOf } from './_mwread.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES + '\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
const CELL = 'Fort Frostmoth';
const NPC = 'gamin girith';
// Bloodmoon.esm: his reference in exterior -22,16 (the cell key the mirror uses).
const HOME = { x: -174391, y: 138690, z: 401 };
const HOME_CELL = '-22,16';

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-22,16')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: CELL };
  const a = await ctx.launchClient('sps-a', '', boot);
  const b = await ctx.launchClient('sps-b', '', boot);
  // INTO HIS CELL. The actorProbe lists the actors of the player's OWN cell (actors.lua
  // cellActors(ownCell)); ?start=Fort Frostmoth lands in -22,17 and Gamin stands in -22,16, so
  // the first run (sweep of 468af73c) waited 300 s for a row that could never come. Each client
  // steps beside his placed spot first.
  for (const c of [a, b]) {
    ctx.log(`${c.name}: ${await waitClasses(c)}`);
    await c.cmd(`snapto:${HOME.x + 60},${HOME.y - 120},${HOME.z + 8}`);
    await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(HOME_CELL)}`, 60_000, `${c.name} stepped into ${HOME_CELL}, ${NPC}'s cell`);
  }
  for (const c of [a, b]) {
    await c.waitFor(`(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}]||{}).puppet === true`, 180_000, `${c.name} sees ${NPC} as a puppet (the peer holds the fort)`)
      .catch(async (e) => { throw new Error(`${e.message}; ${c.name}'s probe: ${JSON.stringify(await probeOf(c, NPC))}, cell ${await c.eval('String(window.omw.state.cell||"")')}, rows ${await c.eval('Object.keys(JSON.parse(window.omw.state.actorProbe||"{}")).join(",")')}`); });
  }

  // --- 1. the flag is down on both engines.
  for (const c of [a, b]) {
    const l = await localsOf(c, NPC);
    ctx.log(`${c.name}: GaminScript before ${JSON.stringify(l)}`);
    assert.ok(l.present && l.scripted, `${c.name}'s engine holds no GaminScript on ${NPC} (${JSON.stringify(l)})`);
    assert.equal(l.vars?.onpchitme ?? 0, 0, `${c.name}: OnPCHitMe is already 1 before any cast`);
  }

  // --- 2. A's real cast.
  const at = await probeOf(a, NPC);
  await snapBeside(ctx, a, at, 0);
  await prepareCast(a, ctx, FIRE_BITE, 'destruction');
  await a.eval('window.omw.state.magicFwd = ""; 1');
  let casts = 0, onA = 0;
  for (const until = Date.now() + 120_000; Date.now() < until && casts < 12;) {
    const p = await probeOf(a, NPC);
    if (!p) break;
    await castAt(a, ctx, p); casts++;
    onA = (await localsOf(a, NPC)).vars?.onpchitme ?? 0;
    if (onA === 1) break;
  }
  const fwd = String(await a.eval('window.omw.state.magicFwd||""'));
  ctx.log(`A cast ${FIRE_BITE} ${casts} time(s); magicFwd="${fwd}"; A's OnPCHitMe ${onA}`);
  assert.ok(/^drained:/.test(fwd) || onA === 1, `A's Fire Bite never reached ${NPC}'s puppet in ${casts} casts (magicFwd "${fwd}"): the cast missed, so this run says nothing about OnPCHitMe`);

  // --- 3. A's script saw the spell; B's did not.
  assert.equal(onA, 1, `A's spell hit ${NPC} (magicFwd "${fwd}") but A's client-class GaminScript never saw OnPCHitMe: the puppet seam did not set it`);
  const lb = await localsOf(b, NPC);
  assert.equal(lb.vars?.onpchitme ?? 0, 0, `B's GaminScript holds OnPCHitMe ${lb.vars?.onpchitme} though B cast nothing: A's spell woke another player's copy`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: a harmful spell on a client-class puppet sets OnPCHitMe for the caster\'s engine only');
}
