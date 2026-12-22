// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1465: THE RITE OF THE WOLF GIVER AT THE ALTAR OF THRONT, THE INNOCENT KILLED TWICE, FOR ONE
// PLAYER THEN THE OTHER. Ticket OT3-1043 (the accepted road's finale after s1463: BM_WolfGiver 90 to
// 120, the innocent's sacrifice and the innocent's death). Two werewolves at the same stage meet
// the same witch and the same victim, one ref each: A's whole rite must not touch B's innocent.
//
// Bloodmoon.esm (every INFO below is pinned by server/test/bloodmoon-lines.test.ts, LINES):
//   GlenmorilRitual (glenmoril_witch_altar_2, client class) is shown at BM_WolfGiver 80..119 and
//     ForceGreets within 220 u. At 80: "Behold the innocent" (1165936382809311282: BM_WolfGiver 90,
//     TalkedToPC 0). WolfenderInnocent (wolfgiver_f_nord) is shown at >= 80; OnDeath it adds
//     ingred_innocent_heart to the body (its own AddItem, not the player's: finding 482). With the heart in the pack at 90: 955897542081531163 takes it, gives
//     ingred_wolf_heart, writes 100. At 100 "put the Heart of the Wolf inside the innocent's corpse"
//     (9387872647229403: the player puts the heart into the body; WolfenderInnocent then writes 105
//     itself: a SEAM here). At 105: 1091322887126638188, StartScript RitualTransform and BM_WolfGiver
//     110. RitualTransform (a global script, so the character's own) places the ritual ring, then
//     Resurrect, BecomeWerewolf, StartCombat Player on the innocent; with GetDeadCount
//     "wolfgiver_f_nord" > 1 (his second death) it writes BM_WolfGiver 120 and PCWerewolf -1. At 110
//     the witch says "kill the werewolf" (12377286181877211643), at 120 "cured" (162299851160111529).
//
// What it proves (A and B werewolves at BM_WolfGiver 80: SEAMS for s1463 and the three errands):
//   1. A, beside the witch, is force-greeted (90); B, 600 u away, is not, and still stands at 80.
//   2. A kills A's innocent and takes ingred_innocent_heart from the body (B's innocent stands, B has no heart); the
//      witch takes the heart and gives the wolf heart (100); A's heart-in-the-corpse is a SEAM (105);
//      the witch's incantation (110) stands the innocent up as a werewolf that attacks A on A's
//      screen only; A kills him again: 120, PCWerewolf -1, the witch's "cured" greeting.
//   3. Meanwhile B: 80, PCWerewolf 1, an unhurt innocent, no heart; the server holds A's dead fact on
//      his ref and none for B.
//   4. B plays the same rite to 120 and is cured on B's own; A's records do not move.
//   5. The stored records agree (both 120, PCWerewolf -1); both relog and keep them.
// [sharing] scriptClasses is on, as production will have it: RitualTransform's Resurrect, BecomeWerewolf and
// StartCombat are orders of a client class script, which the server refuses with the switch off (findings 184, 630).
// THE HOOKS, plainly: loot: for the heart when the server has not paid it; quest: and gvar: for the SEAMS (80, PCWerewolf 1, and 105 for the heart in the
// corpse); snapto: at the altar; hitn: for the blows; sethpbase:/sethp: (toughen, keepFull).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - -23,23 as ?start= lands at the altar's cell; snapto: (-183701,193640,2040) is within 220 u of the
//     witch and (-183000,193000,2040) is out of it;
//   - the body is still there for the take (killUntil polls once a second, the take begins 1.5 s after it);
//   - RitualTransform, started by the dialogue result, runs on the speaker's client and its
//     Resurrect/BecomeWerewolf/StartCombat reach that character's innocent only;
//   - GetDeadCount counts the character's own deaths of him (his sacrifice and then his werewolf).
// SKIPS without Bloodmoon.esm or the phase tables. RETAIL DATA + managed peer + TEST_HOOKS.
// Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, SCRIPT_CLASSES_RULES, killUntil, ownerToken, probeAll, realTables, standingExpr, waitClasses } from './_phase.mjs';
import { LONG, countOf, relogFresh, toughen } from './_journey.mjs';
import { closeAll } from './_dialogue.mjs';
import { snapTo } from './_dayone.mjs';
import { keepFull, linesOf, maxHp, noDeath, stage0 } from './_bm2.mjs';
import {
  factSet, gOf, globalIs, noLuaErrors, pairIn, refsOf, seamGlobal, seamStage, skipWithoutBloodmoon, stageIs, storedGlobal, storedStage, storedUntil, tablesEnv, talkLines,
} from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;

export const ALTAR = '-23,23';
export const WITCH = 'glenmoril_witch_altar_2', INNOCENT = 'wolfgiver_f_nord';
const QUEST = 'bm_wolfgiver', HEART = 'ingred_innocent_heart', WOLF_HEART = 'ingred_wolf_heart';
export const BY_WITCH = { x: -183701, y: 193640, z: 2040 }, AWAY = { x: -183000, y: 193000, z: 2040 };
const MARKS = [12260, 12261], SIDES = [0, Math.PI];
const S = (stage, extra = {}) => ({ journal: { [QUEST]: stage }, globals: { pcwerewolf: 1 }, ...extra });
export const LINES = [
  { who: 'a,b', npc: WITCH, cell: ALTAR, topic: 'greeting', info: '1165936382809311282', state: S(80, { funcs: { TalkedToPC: 0 } }), sets: { [QUEST]: 90 } },
  { who: 'a,b', npc: WITCH, cell: ALTAR, topic: 'greeting', info: '955897542081531163', state: S(90, { funcs: { TalkedToPC: 1 }, items: { [HEART]: 1 } }), sets: { [QUEST]: 100 } },
  { who: 'a,b', npc: WITCH, cell: ALTAR, topic: 'greeting', info: '1091322887126638188', state: S(105), sets: { [QUEST]: 110 } },
  { who: 'a,b', npc: WITCH, cell: ALTAR, topic: 'greeting', info: '162299851160111529', state: S(120) },
];
const L = linesOf('s1465', LINES);
const row = async (c, rec) => (await probeAll(c))[rec] ?? null;

/** The heart from his body by the loot window's take, at once: WolfenderInnocent's OnDeath puts it on the body, and the server
 *  hides a quest-enabled body from its killer 8 s after the death (worldstate.ts DEATH_SHOW_MS). */
async function takeHeart(ctx, c, label) {
  let said = '';
  for (let i = 0; i < 4 && (await countOf(c, HEART)) < 1; i++) {
    await ctx.sleep(1_500);
    await c.eval('window.omw.state.lootTest = ""; 1');
    await c.cmd(`loot:${INNOCENT}:${HEART}`);
    await c.waitFor('String(window.omw.state.lootTest||"").length > 0', 10_000, 'the loot: hook').catch(() => {});
    said = String(await c.eval('window.omw.state.lootTest||""'));
    await ctx.sleep(1_000);
  }
  await closeAll(c).catch(() => {});
  assert.ok((await countOf(c, HEART)) >= 1, `${label}: no ${HEART} from the innocent's body (WolfenderInnocent OnDeath; the loot: hook answered "${said}")`);
}

/** One character's rite from 80 to 120 (the heart-in-the-corpse is the one SEAM). */
async function rite(ctx, c, who, side, label) {
  await snapTo(ctx, c, BY_WITCH, { cell: ALTAR, within: 300, what: 'beside the witch' });
  await c.waitFor('/^Dialogue$/i.test(String(window.omw.state.uiMode||""))', 20_000, 'x')
    .catch(() => ctx.log(`  (${c.name}: no ForceGreeting from the witch within 20 s; talking to her)`));
  await talkLines(ctx, c, WITCH, { greeting: L(who, 'greeting', 0), side, firstTalk: true });
  await stageIs(c, QUEST, 90, `${label}: the witch showed the innocent (GlenmorilRitual ForceGreeting)`);
  await c.waitFor(standingExpr(INNOCENT), LONG, `${label}: ${INNOCENT} does not stand at BM_WolfGiver 90`);
  const k1 = await killUntil(ctx, c, INNOCENT, { dmg: 900, every: 1_000, budgetMs: 90_000 });
  assert.ok(k1.n >= 0, `${label}: the innocent was never killed (${k1.why ?? k1.how})`);
  await takeHeart(ctx, c, label);
  await talkLines(ctx, c, WITCH, { greeting: L(who, 'greeting', 1), side });
  await stageIs(c, QUEST, 100, `${label}: the witch took the heart`);
  assert.ok((await countOf(c, WOLF_HEART)) >= 1 && (await countOf(c, HEART)) === 0, `${label}: the heart exchange did not happen (wolf heart ${await countOf(c, WOLF_HEART)}, innocent heart ${await countOf(c, HEART)})`);
  await seamStage(ctx, c, QUEST, 105, "the wolf heart put into the innocent's corpse (WolfenderInnocent's own 105)");
  await talkLines(ctx, c, WITCH, { greeting: L(who, 'greeting', 2), side });
  await stageIs(c, QUEST, 110, `${label}: the incantation (RitualTransform)`);
  await c.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(INNOCENT)}];return !!r&&r.dead!==true;})()`, LONG, `${label}: the innocent never stood up as the werewolf (RitualTransform Resurrect): ${JSON.stringify(await row(c, INNOCENT))}`);
  const k2 = await killUntil(ctx, c, INNOCENT, { dmg: 900, every: 1_000, budgetMs: 120_000 });
  assert.ok(k2.n >= 0, `${label}: the werewolf innocent was never killed (${k2.why ?? k2.how})`);
  noDeath(ctx, c.name, `in the rite (${label})`);
  await stageIs(c, QUEST, 120, `${label}: his second death (RitualTransform: GetDeadCount > 1)`);
  await globalIs(c, 'PCWerewolf', -1, `${label}: the cure`);
  await talkLines(ctx, c, WITCH, { greeting: L(who, 'greeting', 3), side });
}

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: no phase tables (the scanner needs retail data)'); return; }
  if (!ctx.startSimPeer(ALTAR)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const keys = refsOf(ALTAR, INNOCENT);
  assert.equal(keys.length, 1, `the phase tables list ${keys.length} ${INNOCENT} refs at the altar, not 1`);
  let [a, b] = await pairIn(ctx, ALTAR, 'wr', MARKS);
  for (const c of [a, b]) await waitClasses(c);
  const token = await ownerToken(ctx);
  [maxHp[a.name], maxHp[b.name]] = await Promise.all([toughen(ctx, a, 8), toughen(ctx, b, 8)]);
  const stops = [keepFull(ctx, a), keepFull(ctx, b)];
  try {
    for (const c of [a, b]) {
      await seamStage(ctx, c, QUEST, 80, 'the three errands for the sisters (s1463 plays the offer)');
      await seamGlobal(ctx, c, 'PCWerewolf', 1, 's724 (the werewolf kept)');
    }
    await snapTo(ctx, b, AWAY, { cell: ALTAR, within: 300, what: "away from the witch (outside her 220 u)" });

    // --- 1 and 2. A's whole rite.
    await rite(ctx, a, 'a', SIDES[0], 'A');
    ctx.log('ok 1-2: A went from 80 to 120 (the sacrifice, the werewolf, the cure)');

    // --- 3. B untouched.
    assert.equal(await stage0(b, QUEST), 80, "A's rite moved B's journal");
    assert.equal(await gOf(b, 'PCWerewolf'), 1, "A's cure reached B's PCWerewolf");
    assert.equal(await countOf(b, HEART) + await countOf(b, WOLF_HEART), 0, "A's rite gave B a heart");
    const ib = await row(b, INNOCENT);
    assert.ok(ib && ib.dead !== true, `B does not see a living innocent after A's two kills: ${JSON.stringify(ib)}`);
    assert.ok(!(Number(ib.fight) >= 100), `B's innocent is hostile (A's werewolf): ${JSON.stringify(ib)}`);
    let da = new Set(), db = new Set();
    for (const until = Date.now() + 60_000; Date.now() < until; await ctx.sleep(2_000)) {
      [da, db] = [await factSet(ctx, token, 'wr-a', ALTAR, 'dead'), await factSet(ctx, token, 'wr-b', ALTAR, 'dead')];
      if (da.has(keys[0])) break;
    }
    assert.ok(da.has(keys[0]), `the server holds no dead fact of A's on the innocent ${keys[0]} (A's: ${JSON.stringify([...da])})`);
    assert.ok(!db.has(keys[0]), "A's kills of the innocent were filed on B");
    ctx.log("ok 3: B at 80, still a werewolf, with an unhurt innocent; A's dead fact only");

    // --- 4. B's rite.
    await rite(ctx, b, 'b', SIDES[1], 'B');
    assert.deepEqual([await stage0(a, QUEST), await gOf(a, 'PCWerewolf')], [120, -1], "B's rite moved A's record");
    ctx.log('ok 4: B went from 80 to 120 on its own; A unmoved');
    noDeath(ctx, a.name, 'during the rites');
    noDeath(ctx, b.name, 'during the rites');
  } finally { for (const s of stops) await s(); }

  // --- 5. Records and relogs.
  for (const m of MARKS) {
    const d = await storedUntil(ctx, m, (x) => storedStage(x, QUEST) === 120 && storedGlobal(x, 'PCWerewolf') === -1);
    assert.deepEqual([storedStage(d, QUEST), storedGlobal(d, 'PCWerewolf')], [120, -1], `the stored record marked ${m} is not the cured one`);
  }
  a = await relogFresh(ctx, a, 'wr-a', { ...BOOT, startCell: ALTAR });
  b = await relogFresh(ctx, b, 'wr-b', { ...BOOT, startCell: ALTAR });
  for (const c of [a, b]) {
    await stageIs(c, QUEST, 120, 'after the relog');
    assert.equal(await gOf(c, 'PCWerewolf'), -1, `${c.name} came back a werewolf`);
  }
  noLuaErrors(a, b);
  ctx.log("PASS: one witch, one innocent, two rites: each werewolf killed its own sacrifice twice and was cured on its own");
}
