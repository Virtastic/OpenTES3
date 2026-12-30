// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1845: A WEREWOLF'S CLAWS ARE ITS OWN. Finding 596 (OT3-2040). Hircine's first dream raises the global
// WerewolfClawMult from 25 to 35 for the dreamer. The sim peer rolls every claw with its own copy: the
// dreamer's 35 was written there (every werewolf of the world hit harder), and when the dreamer left it
// was reset to 0, after which no werewolf's claws hurt anyone.
//
// What it proves (two players in Seyda Neen, the sim peer holding the street, live's script-class setting):
//   1. A has the gift (gvar: hook, the instruction of WereChangeScript); the server's record keeps A's 35.
//   2. A leaves the world.
//   3. B, a werewolf who never dreamt, strikes a peaceful townsperson with real swings (the mouse button,
//      no hit hook): the townsperson loses health. Before the fix that blow was always 0.
// NOT PROVEN HERE: that A's own claws are 35/25 stronger (the roll's spread needs many blows; the relay is
// unit-tested in peerglobals.test.ts, the engine's read of it by the Lua runner's source checks).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: stance:weapon readies the claws of a werewolf with nothing in
// hand; the mark's fatigue loss is not shown as health (actorProbe hp is health).
// RETAIL DATA + sim peer + TEST_HOOKS. Needs an engine and a peer with OT3-2040. Played 28 December 2026: PASS.
import assert from 'node:assert/strict';
import { BOOT, FARGOTH, PEACEFUL, RETAIL, SEYDA, STEP, pickShared } from './_phase.mjs';
import { storedDocs, toughen } from './_journey.mjs';
import { focus, probeOf, swingUntil } from './_realfight.mjs';
import { keepFull, maxHp } from './_bm2.mjs';

// Not Darvame Hleran, the first of PEACEFUL: she stands up on the silt strider's platform (s2014).
const TOWNSFOLK = PEACEFUL.filter((r) => r !== 'darvame hleran');

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';

const clawsOf = (d) => Object.entries(d?.globals ?? {}).find(([k]) => k.toLowerCase() === 'werewolfclawmult')?.[1];

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('wc-a', '', BOOT);
  const b = await ctx.launchClient('wc-b', '', BOOT);
  for (const c of [a, b]) {
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors (the peer holds Seyda Neen)`);
    await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 120_000, `${c.name}: the cell has a holder`);
  }
  maxHp[b.name] = await toughen(ctx, b, 4);
  const storedUntil = async (pred, what) => {
    for (const until = Date.now() + STEP; !(await storedDocs(ctx)).some(pred); await ctx.sleep(1_000)) {
      assert.ok(Date.now() < until, `the server's record never showed ${what}`);
    }
  };

  // --- 1 + 2. the dreamer comes and goes.
  await a.cmd('gvar:WerewolfClawMult:35');
  await storedUntil((d) => clawsOf(d) === 35, "A's claws at 35");
  a.close();
  await ctx.sleep(15_000); // past the leave, where the peer's copy went to 0
  ctx.log('ok: A has the gift on record and has left');

  // --- 3. another werewolf's claws.
  await b.cmd(`mwscript:${FARGOTH.id}:Player->BecomeWerewolf`);
  await storedUntil((d) => d?.appearance?.isWerewolf === true, 'B as the wolf');
  await ctx.sleep(8_000); // the form on the peer's avatar
  await b.cmd('setskill:handtohand:100');
  await b.cmd('stance:weapon');
  await b.waitFor('window.omw.state.stance === "weapon"', 10_000, 'the claws are out');
  const X = await pickShared(ctx, [b], TOWNSFOLK);
  const full = Number((await probeOf(b, X)).hp);
  assert.ok(full > 0, `no health to read for "${X}"`);
  const hurt = async () => { const r = await probeOf(b, X); return !!r && (r.dead === true || Number(r.hp) < full - 1); };
  await focus(b);
  // A werewolf in the street: the guards had killed B after one swing (r-s1845, 28 December 2026).
  ctx.log("SEAM: B's health is kept full against the guards");
  const stop = keepFull(ctx, b);
  const fight = await swingUntil(ctx, b, () => probeOf(b, X), hurt, { budgetMs: 180_000, maxSwings: 40 });
  await stop();
  assert.ok(fight.swings > 0 || fight.done, `B never swung at "${X}": nothing is proved either way`);
  assert.ok(await hurt(), `${fight.swings} swings of B's claws took no health from "${X}" (${full}): the peer's claw strength is 0`);
  ctx.log(`ok: "${X}" had ${full} and has ${(await probeOf(b, X))?.hp ?? 'gone'} after ${fight.swings} swing(s)`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.slice(0, 5).join('\n'));
  ctx.log("PASS: a werewolf's claws still hurt after a dreamer has left the world");
}
