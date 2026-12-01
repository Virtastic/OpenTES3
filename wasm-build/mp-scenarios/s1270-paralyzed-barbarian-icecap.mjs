// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1270: THE PARALYZED BARBARIAN (MV_ParalyzedBarbarian), A TRAVELLING ENCOUNTER, FOR TWO PLAYERS:
// one cure of one shared NPC must credit one character, and the Icecap is one per character
// (OT3-1030, the full-game map's unassigned travelling encounters, MV_*). Read from Morrowind.esm
// (pinned by server/test/s1270plan.test.ts), all at Hisin Deep-Raed on the road at -5,6:
//   - his greeting to a stranger (INFO 2055393164851876: 10); "enchantment" (2062532424175718236:
//     20 and a choice of three); choice 1 (311899330412314427: 40, AddTopic "potion of Cure Common
//     Disease"); "potion of cure common disease" at 40 holding p_cure_common_s
//     (452815464805220363: the potion taken, RemoveSpell "witchwither" ON HIM, his Icecap
//     (icecap_unique, which he carries) to the player, 110).
//   - hisin_deep_raed, his script (`run: client`): on any engine whose character is below 100 and
//     whose copy of Hisin lacks WitchWither, it writes MV_ParalyzedBarbarian 65 and ForceGreets
//     ("you've removed this enchantment with your spell"); "spell to cure disease" at 65
//     (287852786910279005) then gives that character the Icecap and 110.
// So if A's RemoveSpell on Hisin reaches B's copy of him, B's own engine credits B with A's cure:
// 65, the greeting, and a free Icecap. That leak is what this scenario looks for.
// What it proves:
//   1. A meets him and cures him by potion, by real clicks (10, 20, choice 1: 40; the potion is a
//      SEAM, give:; the cure: 110 and the Icecap, the potion gone).
//   2. B, on the same road and never spoken to him, keeps no journal entry (FINDING when
//      hisin_deep_raed wrote B's 65: A's RemoveSpell reached B's Hisin) and no Icecap.
//   3. B meets him and cures him by its own potion (10, 20, 40, 110) and gets its own Icecap; A keeps
//      one Icecap and its 110.
//   4. Both relog: 110 and one Icecap each; the stored records agree.
// THE HOOKS: give: (the potion: SEAM, bought from any apothecary), topic: when not offered
// (converse). No travel: both start on his road.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "-5,6" as a ?start= cell puts both within his reach on
// the road (talkTo snaps beside him); his greeting is not a forced one the bot must adopt (talkTo
// adopts one that is).
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, give:). Unrun at commit time.
import assert from 'node:assert/strict';
import { countOf, give } from './_journey.mjs';
import { RETAIL, standingExpr } from './_phase.mjs';
import { converse } from './_contract.mjs';
import { MARKS, pair, relogBoth, seam, stageByHook, stageWithin, stored, storedHas, storedStage } from './_trib.mjs';
import { findings, oneEach, stageNow } from './_daedric.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
export const QUEST = 'mv_paralyzedbarbarian';
export const HISIN = 'hisin deep-raed';
export const POTION = 'p_cure_common_s';
export const ICECAP = 'icecap_unique';
export const ROAD = '-5,6';
export const INFO = { greet: '2055393164851876', enchant: '2062532424175718236', potionPath: '311899330412314427', cure: '452815464805220363', spellCure: '287852786910279005' };

async function mustReach(ctx, f, c, stage, what) {
  if (await stageWithin(c, QUEST, stage, 60_000)) return;
  f.add(`${c.name}: ${what} did not write ${QUEST} ${stage} (engine journal ${await stageNow(c, QUEST)})`);
  await stageByHook(ctx, c, QUEST, stage, `${what} did not: FINDING above`);
}

/** `c` meets Hisin and cures him by potion: 10, 20, 40, 110, the Icecap. */
async function cure(ctx, f, c, side) {
  await converse(ctx, c, HISIN, [{ topic: 'enchantment', expectInfo: INFO.enchant }, { choice: 1, expectInfo: INFO.potionPath }], { side });
  await mustReach(ctx, f, c, 40, 'the offer of a potion (choice 1)');
  seam(ctx, c, `${POTION} given with give: (bought from any apothecary)`);
  await give(ctx, c, POTION, 1);
  await converse(ctx, c, HISIN, [{ topic: 'potion of cure common disease', expectInfo: INFO.cure }], { side });
  await mustReach(ctx, f, c, 110, 'the cure (potion)');
  await ctx.sleep(3_000);
  if ((await countOf(c, POTION)) !== 0) f.add(`${c.name} still holds the potion after the cure`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(ROAD)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'hdr', ROAD);
  for (const c of [a, b]) {
    assert.equal(await stageNow(c, QUEST), null, `${c.name} already has ${QUEST}`);
    assert.equal(await countOf(c, ICECAP), 0, `${c.name} already holds the Icecap`);
    await c.waitFor(standingExpr(HISIN), 180_000, `${c.name} sees Hisin Deep-Raed on the road`);
  }

  // --- 1. A's cure.
  await cure(ctx, f, a, 0);
  await oneEach(ctx, f, a, b, ICECAP, "Hisin's thanks");
  ctx.log('ok: A cured Hisin by potion (110) and holds the Icecap');

  // --- 2. B never spoke to him: nothing of A's cure may be B's.
  await ctx.sleep(20_000); // hisin_deep_raed runs every frame on B's engine
  const leaked = await stageNow(b, QUEST);
  if (leaked !== null) f.add(`B, who never spoke to Hisin, reads ${QUEST} ${leaked} after A's cure${leaked === 65 ? ': A\'s RemoveSpell reached B\'s Hisin and his script credited B with the cure' : ''}`);
  if (String(await b.eval('window.omw.state.uiMode||""')) === 'Dialogue') f.add("Hisin force-greeted B after A's cure (hisin_deep_raed on B's engine)");
  if ((await countOf(b, ICECAP)) !== 0) f.add("B holds an Icecap after A's cure");
  if (leaked !== null) f.check("A's cure of Hisin (B's journal moved: its own cure cannot be judged)");

  // --- 3. B's own cure.
  await cure(ctx, f, b, Math.PI);
  await oneEach(ctx, f, b, a, ICECAP, "Hisin's thanks", 1);
  if ((await stageNow(a, QUEST)) !== 110) f.add(`B's cure moved A's ${QUEST} to ${await stageNow(a, QUEST)}`);

  // --- 4. relog and the records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'hdr', boot);
  for (const [c, mk] of [[a, MARKS.a], [b, MARKS.b]]) {
    assert.equal(await stageNow(c, QUEST), 110, `${c.name}'s journal after the relog: ${await stageNow(c, QUEST)}`);
    if ((await countOf(c, ICECAP)) !== 1) f.add(`${c.name} came back with ${await countOf(c, ICECAP)} Icecaps`);
    const d = await stored(ctx, mk);
    assert.equal(storedStage(d, QUEST), 110, `${c.name}'s stored journal`);
    if (!storedHas(d, ICECAP)) f.add(`${c.name}'s stored record holds no Icecap`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the paralyzed barbarian for two players');
  ctx.log("PASS: each character cured Hisin Deep-Raed with its own potion and holds one Icecap; A's cure credited nobody else, and the records and a relog kept both");
}
