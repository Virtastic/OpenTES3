// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1480: A NAMED NPC'S CORPSE KEEPS ITS UNIQUE FOR EACH OF ITS KILLERS (OT3-1103, finding 010;
// DECISIONS-V2 2026-12-02, delegated). Under [economy] noDrop a `uniqueActors` record's body was
// stripped, and the fork corpse of finding 069 (worldstate.ts forkCorpseAnswered) was emptied for
// such a record, so a named NPC's own gear (Trebonius's robes, Helseth's ring) never reached the character whose
// story kill it was. Now a fork kill (licensed or OT3-644's unlicensed fork, per character, once
// each) seeds the killers' row with the body's real inventory, minus the quest items already paid.
// What it proves, retail Trebonius Artorius in the Vivec Guild of Mages ('trebonius artorius' is
// in DEFAULT_UNIQUE_ACTORS and DEFAULT_STORY_ACTORS, so storyUnlicensedFork forks his fight):
//   1. A invites B, B accepts: a party of two beside Trebonius.
//   2. A's blows kill him: the fight forks with both members, the copy dies, no world.kill.
//   3. Each killer is paid his quest items (quest.corpse_loot: necromancers_amulet_uniq, his
//      ebony_staff_trebonius) and the holder's read of the copy's body seeds the killers' row with
//      the rest (phase.fork_corpse_seeded, NOT phase.fork_corpse_empty: the old `unique ? []`).
//   4. A loots his extravagant robe and keeps it; B loots their own robe; a second loot by A gives
//      no second robe (one copy per killer). No phase.refused on his ref since the death.
//   5. No Lua error.
// OT3-1455: the first cut used Vivec and Muatra. vivec_god is a CREATURE whose only item
// (Morrowind.esm NPCO) is misc_wraithguard_no_equip, a quest item questloot.ts pays each killer, and
// no `muatra` record exists in the retail data: his body is correctly empty, and an empty quest
// carrier is hidden (OT3-1445), so the run on 2dd6c723 logged fork_corpse_empty, as it should.
// THE HOOKS: social: (the party), hitn: (killUntil), sethp:/toughen, loot:, count:.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: B, in A's party beside A, joins A's fork; 900-point
// blows bring him down. Inventory checked against Morrowind.esm (gen-content-table questCarriers:
// trebonius artorius -> ebony_staff_trebonius, necromancers_amulet_uniq, p_cure_common_unique).
// RETAIL DATA + managed peer + TEST_HOOKS + noDrop on (the default).
import assert from 'node:assert/strict';
import { RETAIL, killUntil, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, STEP, countOf, toughen } from './_journey.mjs';
import { acct, noLuaErrors, pairIn, tablesEnv } from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n[phases]\nstoryUnlicensedFork = true\n[economy]\nnoDrop = true\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;

const HALL = 'Vivec, Guild of Mages';
const VIVEC = 'trebonius artorius'; // the named NPC under test
const ROBE = 'extravagant_robe_01'; // an ordinary item of his: the seeded row's
const PAID = 'necromancers_amulet_uniq'; // a quest item of his: paid to each killer at the death
const MARKS = [1480, 1481];

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-12')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await pairIn(ctx, HALL, 'n80', MARKS);
  for (const c of [a, b]) await c.waitFor(standingExpr(VIVEC), LONG, `${c.name} does not see ${VIVEC} in the palace`);
  await Promise.all([toughen(ctx, a, 8), toughen(ctx, b, 8)]);
  const kills0 = srvEvents(ctx, 'world.kill').filter((e) => String(e.refId).toLowerCase() === VIVEC).length;

  // 1. The party.
  await a.eval("window.omw.state.socialResult = ''; 'cleared'");
  await a.cmd(`social:PartyInvite:${acct(ctx, 'n80-b')}`);
  await a.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'PartyInvite'`, STEP, 'the party invite was answered');
  assert.ok(JSON.parse(await a.eval('window.omw.state.socialResult')).ok, 'PartyInvite refused');
  await b.waitFor(`JSON.parse(window.omw.state.partyInvites||'[]').length > 0`, STEP, 'B got the invite');
  await b.cmd(`social:PartyAccept:${JSON.parse(await b.eval("window.omw.state.partyInvites||'[]'"))[0].acct}`);
  for (const c of [a, b]) await c.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length === 2`, STEP, `${c.name} sees a party of two`);

  // 2. A kills him in a private fight.
  const forks0 = srvEvents(ctx, 'phase.fork').length;
  const k = await killUntil(ctx, a, VIVEC, { dmg: 900, every: 1_000, budgetMs: 120_000 });
  assert.ok(k.n >= 0, `A: ${VIVEC} never died from A's blows (${k.why ?? k.how})`);
  const fork = srvEvents(ctx, 'phase.fork').slice(forks0).find((e) => String(e.refId).toLowerCase() === VIVEC);
  assert.ok(fork, `no phase.fork for ${VIVEC}`);
  assert.ok(Number(fork.members) >= 2, `the fork had ${fork.members} member(s): B did not share it`);
  const deathAt = srvEvents(ctx, 'phase.refused').length;

  // 3. The killers' body holds his inventory.
  const ofHim = (e) => /:\d+:/.test(String(e.refKey ?? e.key ?? '')) && srvEvents(ctx, 'world.container_seed_ask')
    .some((s) => s.why === 'fork_corpse' && (s.key ?? s.refKey) === (e.refKey ?? e.key));
  const until = Date.now() + 20_000;
  let seeded = null, empty = null;
  while (Date.now() < until && !seeded && !empty) {
    seeded = srvEvents(ctx, 'phase.fork_corpse_seeded').find(ofHim) ?? null;
    empty = srvEvents(ctx, 'phase.fork_corpse_empty').find(ofHim) ?? srvEvents(ctx, 'phase.fork_corpse_unanswered').find(ofHim) ?? null;
    if (!seeded && !empty) await ctx.sleep(1_000);
  }
  assert.ok(seeded, `${VIVEC}'s body was not seeded for the killers: ${JSON.stringify(empty)} (an empty row for a non-carrier, or unanswered)`);
  ctx.log(`ok 3: the killers' body was seeded (${JSON.stringify(seeded)})`);
  for (const c of [a, b]) {
    const paid = srvEvents(ctx, 'quest.corpse_loot').some((e) => e.name === c.name && String(e.item).toLowerCase() === PAID);
    assert.ok(paid, `${c.name} was not paid ${PAID} from ${VIVEC}'s body (quest.corpse_loot)`);
  }

  // 4. Each loots their own robe, once.
  for (const [c, label] of [[a, 'A'], [b, 'B']]) {
    await c.eval('window.omw.state.lootTest = ""; window.omw.state.lootItem = ""; 1');
    await c.cmd(`loot:${VIVEC}:${ROBE}`);
    await c.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, `${label}: the loot: hook never answered for ${VIVEC}`);
    const res = String(await c.eval('window.omw.state.lootTest'));
    await ctx.sleep(6_000);
    assert.equal(await countOf(c, ROBE), 1, `${label}: the robe from ${VIVEC}'s body is not in the pack once (${res})`);
  }
  await a.eval('window.omw.state.lootTest = ""; 1');
  await a.cmd(`loot:${VIVEC}:${ROBE}`);
  await a.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, 'A: the second loot: was never answered');
  await ctx.sleep(6_000);
  assert.equal(await countOf(a, ROBE), 1, 'A looted a second robe from the same body');
  const refused = srvEvents(ctx, 'phase.refused').slice(deathAt).filter((e) => /^Container/.test(String(e.name)) && ofHim(e));
  assert.equal(refused.length, 0, `opens/takes of ${VIVEC}'s body were refused: ${JSON.stringify(refused.slice(0, 5))}`);
  const kills = srvEvents(ctx, 'world.kill').filter((e) => String(e.refId).toLowerCase() === VIVEC).length;
  assert.equal(kills, kills0, `the shared world recorded a death of ${VIVEC}`);
  ctx.log('ok 4: each killer looted their own robe, once');

  noLuaErrors(a, b);
  ctx.log(`PASS: a party that killed ${VIVEC} in a private fight each looted his robe from their own copy and was paid his amulet`);
}
