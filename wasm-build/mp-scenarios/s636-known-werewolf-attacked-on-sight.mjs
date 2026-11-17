// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s636: A KNOWN WEREWOLF IS ATTACKED ON SIGHT, IN HUMAN FORM TOO. Ticket OT3-348. In single
// player, once PCKnownWerewolf is set (the Bloodmoon "you are a werewolf" rumour), every NPC adds
// iWerewolfFightMod (100) to its Fight against the player (combat.cpp isAggressive) and attacks on
// sight. In multiplayer the NPCs live on the sim peer, where that global is the peer's own (always
// 0: it is a character global, relayed to nobody), so nobody ever attacked a known werewolf.
// Now (e029f00e) the character's own flag rides the avatar: AvatarState kw=1 at join, and
// AvatarKnownWerewolf {id,on} to the holder when it changes mid-session; the peer marks that avatar
// (mp.setAvatarKnownWerewolf) and isAggressive adds the mod for that avatar alone.
//
// What it proves (A and B stand by the same Seyda Neen guard; only A is known):
//   1. Control, 20 s: nobody attacks either of them (both healths hold).
//   2. A's PCKnownWerewolf becomes 1 (gvar: hook, what the rumour's dialogue result sets).
//   3. Within 90 s A is attacked: A's own health falls (the peer's blows on A's avatar come back
//      as the owner's health, s212's path).
//   4. B, beside the same guard and not known, is never touched: B's health never falls.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the guard's fight term plus 100 reaches 100 (vanilla
// guards are Fight 30-ish with a neutral disposition); the guard sees A at 120 u in daylight; A
// is toughened (_journey toughen) so the first blows do not down A before the read.
// RETAIL DATA + sim peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SEYDA, STEP } from './_phase.mjs';
import { toughen } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
const GUARD = 'imperial guard';
const hpOf = async (c) => Number(String(await c.eval('window.omw.state.selfStats||"0/0"')).split('/')[0]);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('kw-a', '', BOOT);
  const b = await ctx.launchClient('kw-b', '', BOOT);
  for (const c of [a, b]) {
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors (the peer holds Seyda Neen)`);
    await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 120_000, `${c.name}: the cell has a holder`);
  }
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(GUARD)}]`, 120_000, `a ${GUARD} is near`);
  const g = JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"'))[GUARD];
  await toughen(ctx, a);
  await a.cmd(`snapto:${Math.round(g.x + 120)},${Math.round(g.y)},${Math.round(g.z + 8)}`);
  await b.cmd(`snapto:${Math.round(g.x - 160)},${Math.round(g.y + 60)},${Math.round(g.z + 8)}`);
  await ctx.sleep(5_000);

  // --- 1. control: nobody is attacked.
  const a0 = await hpOf(a), b0 = await hpOf(b);
  for (let i = 0; i < 10; i++) {
    await ctx.sleep(2_000);
    assert.ok(await hpOf(a) >= a0, `A was hurt before A was known as a werewolf (${a0} -> ${await hpOf(a)}): the control is not clean`);
  }
  ctx.log(`control: 20 s beside the ${GUARD}, A ${a0}, B ${b0}, nobody attacked`);

  // --- 2. A is found out.
  await a.cmd('gvar:PCKnownWerewolf:1');
  ctx.log('A: PCKnownWerewolf = 1');

  // --- 3 + 4. A is attacked, B is not.
  let aHit = false, bLow = b0;
  for (const until = Date.now() + 90_000; Date.now() < until; await ctx.sleep(1_000)) {
    const ha = await hpOf(a), hb = await hpOf(b);
    bLow = Math.min(bLow, hb);
    if (ha < a0) { aHit = true; ctx.log(`A attacked: health ${a0} -> ${ha}`); break; }
  }
  assert.ok(aHit, `nobody attacked A in 90 s after PCKnownWerewolf was set: the peer does not treat A's avatar as a known werewolf (AvatarState kw / AvatarKnownWerewolf never reached it, or isAggressive ignores the flag)`);
  for (let i = 0; i < 10; i++) { bLow = Math.min(bLow, await hpOf(b)); await ctx.sleep(1_000); }
  assert.ok(bLow >= b0, `B, beside the same ${GUARD} and NOT known, was hurt (${b0} -> ${bLow}): the flag reached the wrong avatar or the peer's own global`);
  assert.deepEqual(a.luaErrors().concat(b.luaErrors()).slice(0, 5), [], 'no Lua error along the way');
  ctx.log('PASS: the known werewolf is attacked on sight in human form, the unknown player beside them is not');
}
