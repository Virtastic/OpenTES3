// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s621: A WEREWOLF'S KILLS ARE KEPT ON THE CHARACTER AND SURVIVE A RELOG. Ticket OT3-261 (backlog
// #314, e5a9ce41). A werewolf's NPC kills are counted on the killer's NpcStats (Npc::onHit,
// npc.cpp "NPC was killed": attacker isWerewolf -> addWerewolfKill) and Bloodmoon's dialogue reads
// them (PcWerewolfKills). In multiplayer the killer is the AVATAR on the sim peer, so the count
// used to stay there: never in the character record, never back to the owner, gone on a relog.
// Now the peer reports it with the avatar bars (avatars.lua `wk`), the server keeps the highest
// count in doc.stats.werewolfKills (never lowered by a report) and returns it in SelfStats, and
// identity.lua restores it on rejoin.
//
// What it proves (one player, A, in Seyda Neen with the sim peer holding the street):
//   1. A's stored record has no werewolf kills before (control).
//   2. A becomes a werewolf (the night script's own instruction) and the form reaches the record
//      (appearance.isWerewolf, as s459 reads it), so the peer's avatar is a wolf too.
//   3. A kills a peaceful townsperson (hitn: relay hook: the blow reaches the peer's onHit chain
//      with the attacker mapped to A's avatar, s207). Within 60 s the stored record carries
//      stats.werewolfKills >= 1: the peer's count reached the server and was saved.
//   4. A relogs from a fresh tab. The record still says >= the count before, 20 s into the new
//      session (the new avatar's first reports, which start from the restored count, never lower
//      it), and no Lua error anywhere.
// NOT PROVEN HERE: the owner engine's own NpcStats count (PcWerewolfKills) after the relog: no
// page mirror reads it. The SelfStats `wk` return path is unit-tested (avatarstats.test.ts).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the hitn: blow's kill goes through Npc::onHit with A's avatar as the attacker (the fork rule
//     sees that attacker, s207; the werewolf count is in the same branch as actorKilled);
//   - the avatar's wolf form is set on the peer before the kill (global.lua THE WOLF; 8 s wait).
// RETAIL DATA + sim peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, PEACEFUL, RETAIL, SEYDA, FARGOTH, STEP, deadOrGoneExpr, hitUntil, pickShared, relog } from './_phase.mjs';
import { storedDocs, toughen } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';

const wolfDocs = async (ctx) => (await storedDocs(ctx)).filter((d) => d?.appearance?.isWerewolf === true);
const killsOf = (d) => Number(d?.stats?.werewolfKills ?? 0);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let a = await ctx.launchClient('wk-a', '', BOOT);
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A puppeted the cell actors (the peer holds Seyda Neen)');
  await a.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 120_000, 'A: the cell has a holder');
  const X = await pickShared(ctx, [a], PEACEFUL);
  ctx.log(`the mark: "${X}" (peaceful, unique, no quest)`);

  // --- 1. control.
  const before = (await storedDocs(ctx)).reduce((m, d) => Math.max(m, killsOf(d)), 0);
  assert.equal(before, 0, `a stored record already has werewolf kills (${before}) before anyone turned`);

  // --- 2. A turns, and the form reaches the record (and with it the peer's avatar).
  await toughen(ctx, a);
  await a.cmd(`mwscript:${FARGOTH.id}:Player->BecomeWerewolf`);
  const untilWolf = Date.now() + STEP;
  while ((await wolfDocs(ctx)).length === 0) {
    assert.ok(Date.now() < untilWolf, 'no stored record has appearance.isWerewolf 30 s after BecomeWerewolf: the form never left A');
    await ctx.sleep(2_000);
  }
  await ctx.sleep(8_000); // the appearance relay sets the form on the peer's avatar (global.lua THE WOLF)
  ctx.log('A is a werewolf (stored appearance.isWerewolf)');

  // --- 3. the kill, and the count in the record.
  const n = await hitUntil(ctx, a, X, deadOrGoneExpr(X), { dmg: 60, budgetMs: 120_000 });
  assert.ok(n >= 0, `"${X}" never died on A's screen after 120 s of hits`);
  ctx.log(`A killed "${X}" in ${n} blow(s) as a wolf`);
  let kills = 0;
  for (const until = Date.now() + 60_000; Date.now() < until; await ctx.sleep(2_000)) {
    kills = Math.max(0, ...(await wolfDocs(ctx)).map(killsOf));
    if (kills >= 1) break;
  }
  assert.ok(kills >= 1, `60 s after the kill A's record has no stats.werewolfKills: the peer's avatar did not count it (attacker not a werewolf on the peer?), avatars.lua did not report wk, or the server did not keep it`);
  ctx.log(`stored werewolfKills = ${kills}`);

  // --- 4. across a relog.
  a = await relog(ctx, a, 'wk-a', BOOT);
  await ctx.sleep(20_000); // the new avatar reports its bars (and wk) several times
  const after = Math.max(0, ...(await wolfDocs(ctx)).map(killsOf));
  assert.ok(after >= kills, `the werewolf kill count fell across the relog (${kills} -> ${after}): a fresh avatar's report lowered it, or the rejoin did not restore it`);
  const errs = a.luaErrors();
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: A's werewolf kill reached the record (${kills}) and is still there after a relog (${after})`);
}
