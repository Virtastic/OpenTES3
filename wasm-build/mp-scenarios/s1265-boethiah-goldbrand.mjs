// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1265: BOETHIAH'S QUEST (DA_Boethiah) FOR TWO PLAYERS, Goldbrand one per character, and the
// shrine at Khartag Point rebuilt in each character's own world over twenty of its own days
// (OT3-1030, the full-game map's unassigned Daedric shrines). Read from Morrowind.esm (pinned by
// server/test/s1265plan.test.ts):
//   - the ruined shrine (-9,-4, under the sea): active_dae_b_bo_head runs DaedraBoethiah. An
//     Activate at DA_Boethiah <= 10 (M'Aiq's 10 is not needed) says two lines, AddTopics "sculptor"
//     and writes 20, then 30.
//   - Duma gro-Lag in "Caldera, Ghorak Manor": "sculptor" below 40 (INFO 2882619774129331461: 40 and
//     a choice), choice 1 (13922325701797817131: 50); "sculptor" from 40 below 60 holding 2000 gold
//     and bk_boethiah's glory_unique (2987732068325268228: 60, both taken, StartScript
//     ShrineBoethiah).
//   - ShrineBoethiah, a GLOBAL script (`run: client`), counts the character's days (Day): on the
//     first day away from Ghorak Manor it Disables Duma and Enables "duma gro-lag2" at Khartag Point
//     (-9,4); after 10 the scaffolds and four orc workers; after 20 it Disables the old rock
//     (terrain_rock_wg_UNIQUE) and the scaffolds and Enables the rebuilt shrine
//     (Ex_DAE_Boethiah_fixed, an activator), then stops.
//   - duma gro-lag2's greeting with its local `duma` 10 (set while the rebuilt shrine is enabled):
//     INFO 2862116269315918635, 61. The rebuilt shrine runs DaedraBoethiah2: an Activate at >= 60
//     adds katana_goldbrand_unique and writes 70.
// What it proves:
//   1. A takes the ruin's charge (30); B beside A keeps no stage and its statue's locals at rest.
//   2. A commissions Duma by real clicks (40, choice 1: 50), pays 2000 gold and the book (SEAM: the
//      gold by AddItem, the book from Jobasha's by give:; the payment is the game's: 60, both gone);
//      B, beside A at Duma, keeps its journal and its gold.
//   3. A sleeps 28 of ITS OWN days in Caldera (sleep:, one hour per frame: ShrineBoethiah counts
//      them); at Khartag Point the rebuilt shrine and Duma stand in A's world (61 by his greeting)
//      and NOT in B's (FINDING: the rebuild leaked, or A's rest moved B's days), and A's Activate on
//      the rebuilt shrine gives Goldbrand (70).
//   4. Duma still stands in Ghorak Manor for B (FINDING: A's rebuild took the sculptor from B's
//      world); B plays the same to its own Goldbrand, A keeping one.
//   5. Both relog: 70, one Goldbrand each; the stored records agree.
// THE HOOKS: activate:, mwscript: Position / PositionCell (the walks: SEAMS) and AddItem (the gold:
// SEAM), give: (the book: SEAM), topic: when not offered (converse), quest: TR_DBAttack 50 (SEAM:
// Tribunal's sleep ambush stands down, as s150), sleep:.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Caldera, Ghorak Manor" is a valid ?start= cell; the
// ruin's head answers activate: from the sea's surface above it; the global script runs on the
// sleeper's engine through each slept day (restSky "shared" keeps whole days on the sleeper's
// clock); the rebuilt shrine answers activate: once enabled.
// RETAIL DATA + managed peer + TEST_HOOKS (activate:, mwscript:, bot:, give:, sleep:, quest:).
// Unrun at commit time.
import assert from 'node:assert/strict';
import { activateAnswer } from './_hookanswer.mjs';
import { countOf, countUntil, give, toughen } from './_journey.mjs';
import { RETAIL, standingExpr } from './_phase.mjs';
import { converse } from './_contract.mjs';
import { goodbye, talkTo } from './_dialogue.mjs';
import { TRIBUNAL, pair, runLine, sameAs, seam, snapshotOf, stageByHook, stageWithin } from './_trib.mjs';
import { atStatue, clearFoes, closeOut, findings, go, stageNow, statueQuiet, oneEach } from './_daedric.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 80 * 60_000;
export const QUEST = 'da_boethiah';
export const RUIN = 'active_dae_b_bo_head';
export const FIXED = 'ex_dae_boethiah_fixed';
export const DUMA = 'duma gro-lag';
export const DUMA2 = 'duma gro-lag2';
export const BOOK = "bk_boethiah's glory_unique";
export const GOLDBRAND = 'katana_goldbrand_unique';
export const GOLD = 'gold_001';
export const MANOR = 'Caldera, Ghorak Manor';
export const SEA = '-9,-4';
export const TOWN = '-2,2';
export const POINT = '-9,4';
export const INFO = { commission: '2882619774129331461', agree: '13922325701797817131', pay: '2987732068325268228', built: '2862116269315918635' };
export const DAYS = 28; // ShrineBoethiah wants daysPassed > 20, counted one per Day it sees; a margin for the first and the move
// The manor's and the town's arrivals are load doors'; the sea's is the surface above the head;
// the point's is beside where duma gro-lag2 stands.
export const AT = {
  manor: { x: -275, y: -987, z: 218 }, town: { x: -8984, y: 19160, z: 1280 },
  sea: { x: -65653, y: -26700, z: 10 }, point: { x: -70302, y: 40750, z: 600 },
};
// OT3-1030 (s1265 on 68b76f61): B's arrival was AT.sea + 150, x -65503, which is cell -8,-4 (the
// boundary is -9 * 8192 = -65536): B "never arrived in -9,-4". B swims in on the west side.
export const SEA_DX = -150;
export const ANCHOR = { 'caldera, ghorak manor': 'terrain_rock_wg_14', '-9,-4': 'ex_dae_ruin_platform_01', '-2,2': 'furn_anvil00', '-9,4': 'terrain_rock_bc_12' };
const WATCH = { quests: [QUEST], globals: [], actors: [DUMA, DUMA2] };

async function mustReach(ctx, f, c, stage, what) {
  if (await stageWithin(c, QUEST, stage, 60_000)) return;
  f.add(`${c.name}: ${what} did not write ${QUEST} ${stage} (engine journal ${await stageNow(c, QUEST)})`);
  await stageByHook(ctx, c, QUEST, stage, `${what} did not: FINDING above`);
}
const to = (ctx, c, cell, key, why, dx = 0) => go(ctx, c, ANCHOR, cell, { ...AT[key], x: AT[key].x + dx }, why);

/** The commission: 40, 50, then the payment (60). */
async function commission(ctx, f, c, o, side) {
  const goldO = o ? await countOf(o, GOLD) : 0;
  const o0 = o ? await snapshotOf(o, WATCH) : null;
  await converse(ctx, c, DUMA, [{ topic: 'sculptor', expectInfo: INFO.commission }, { choice: 1, expectInfo: INFO.agree }], { side });
  await mustReach(ctx, f, c, 50, "Duma's commission (choice 1)");
  const had = await countOf(c, GOLD);
  seam(ctx, c, `2000 gold by AddItem (the price of the statue: earning it is not played)`);
  await runLine(ctx, c, ANCHOR['caldera, ghorak manor'], `Player->AddItem "${GOLD}" 2000`);
  assert.ok((await countUntil(ctx, c, GOLD, (n) => n >= had + 2000, 30_000)) >= had + 2000, `${c.name}: the 2000 gold did not arrive`);
  seam(ctx, c, `${BOOK} given with give: (Jobasha's Rare Books in Vivec sells it)`);
  await give(ctx, c, BOOK, 1);
  const before = await countOf(c, GOLD);
  await converse(ctx, c, DUMA, [{ topic: 'sculptor', expectInfo: INFO.pay }], { side });
  await mustReach(ctx, f, c, 60, "Duma's payment");
  await ctx.sleep(3_000);
  if ((await countOf(c, GOLD)) !== before - 2000) f.add(`${c.name}'s gold went ${before} -> ${await countOf(c, GOLD)} on the payment (2000 taken expected)`);
  if ((await countOf(c, BOOK)) !== 0) f.add(`${c.name} still holds ${BOOK} after the payment`);
  if (o) {
    f.add(sameAs(o0, await snapshotOf(o, WATCH), o.name, `${c.name} commissioned Duma`));
    if ((await countOf(o, GOLD)) !== goldO) f.add(`${o.name}'s gold moved with ${c.name}'s payment (${goldO} -> ${await countOf(o, GOLD)})`);
  }
}

/** `c` sleeps DAYS of its own days in Caldera's street (not in Ghorak Manor, not at Khartag Point). */
async function sleepDays(ctx, c) {
  await to(ctx, c, TOWN, 'town', "out into Caldera's street to wait for the sculptor");
  if (TRIBUNAL) {
    seam(ctx, c, "TR_DBAttack 50 by the quest: hook (Tribunal's sleep ambush stands down, as s150)");
    await c.cmd('quest:tr_dbattack:50');
    await ctx.sleep(2_000);
  }
  for (let left = DAYS * 24; left > 0;) {
    const h = Math.min(left, 24 * 7);
    await c.eval('window.omw.state.slept = ""; 1');
    await c.cmd(`sleep:${h}`);
    await c.waitFor('String(window.omw.state.slept||"") !== ""', 10 * 60_000, `${c.name}: the engine answered the ${h} h sleep`);
    const slept = Number(await c.eval('window.omw.state.slept'));
    assert.notEqual(slept, -1, 'mp.restHours is not bound on this engine');
    ctx.log(`  ${c.name} slept ${slept} of ${h} h`);
    left -= Math.max(slept, 1);
  }
}

/** At Khartag Point: Duma's greeting (61), then the rebuilt shrine's Goldbrand (70). */
async function rebuilt(ctx, f, c, side) {
  await c.waitFor(standingExpr(DUMA2), 120_000, `${c.name} does not see Duma at Khartag Point after ${DAYS} days (ShrineBoethiah did not move him in ${c.name}'s world)`);
  await talkTo(ctx, c, DUMA2, { side });
  await mustReach(ctx, f, c, 61, `Duma's greeting at the rebuilt shrine (INFO ${INFO.built})`);
  await goodbye(c).catch(() => {});
  const got = await activateAnswer(ctx, c, FIXED);
  if (got.missed) f.add(`${c.name}: no enabled rebuilt shrine (${FIXED}) at Khartag Point after ${DAYS} days: ShrineBoethiah's Enable did not reach ${c.name}'s world`);
  await atStatue(ctx, c, FIXED, QUEST, 70, { what: "Boethiah's rebuilt shrine" });
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(TOWN)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'dbo', MANOR);
  for (const c of [a, b]) {
    assert.equal(await stageNow(c, QUEST), null, `${c.name} already has ${QUEST}`);
    assert.equal(await countOf(c, GOLDBRAND), 0, `${c.name} already holds Goldbrand`);
    await c.waitFor(standingExpr(DUMA), 180_000, `${c.name} sees Duma gro-Lag in ${MANOR}`);
  }
  await Promise.all([toughen(ctx, a, 3), toughen(ctx, b, 3)]);

  // --- 1. the ruin's charge, B beside A.
  await to(ctx, a, SEA, 'sea', "the swim out to Boethiah's ruined shrine");
  await to(ctx, b, SEA, 'sea', 'the bystander follows', SEA_DX);
  for (const c of [a, b]) await clearFoes(ctx, c, { why: "the sea's slaughterfish eat a swimmer at the head" });
  const b0 = await snapshotOf(b, { quests: [QUEST], globals: [], actors: [] });
  await atStatue(ctx, a, RUIN, QUEST, 30, { what: "Boethiah's ruined shrine" });
  ctx.log("ok: A took Boethiah's charge (DA_Boethiah 30, the topic sculptor)");
  await ctx.sleep(5_000);
  f.add(sameAs(b0, await snapshotOf(b, { quests: [QUEST], globals: [], actors: [] }), 'B', "A took Boethiah's charge"));
  await statueQuiet(ctx, f, b, RUIN, "A took Boethiah's charge");

  // --- 2. the commission, B beside A at Duma.
  await to(ctx, a, MANOR, 'manor', 'the walk to Caldera');
  await to(ctx, b, MANOR, 'manor', 'the bystander follows', 120);
  await commission(ctx, f, a, b, 0);

  // --- 3. A's twenty days, then Khartag Point with B there.
  // B's clock runs on in real time (30 game minutes a minute); a jump of days is A's sleep reaching B.
  const bDay0 = JSON.parse(await b.eval('window.omw.state.gameTime||"{}"'))?.abs ?? null;
  await sleepDays(ctx, a);
  const bDay1 = JSON.parse(await b.eval('window.omw.state.gameTime||"{}"'))?.abs ?? null;
  if (bDay0 !== null && bDay1 !== null && bDay1 - bDay0 >= 100) f.add(`A's ${DAYS}-day sleep moved B's clock by ${(bDay1 - bDay0).toFixed(1)} h (a rest is the sleeper's own)`);
  await to(ctx, a, POINT, 'point', 'the walk to Khartag Point');
  await to(ctx, b, POINT, 'point', 'the bystander follows', 150);
  await rebuilt(ctx, f, a, 0);
  await oneEach(ctx, f, a, b, GOLDBRAND, "Boethiah's reward");
  await ctx.sleep(5_000);
  if (await b.eval(standingExpr(DUMA2))) f.add(`B (no ${QUEST}) sees Duma at Khartag Point: A's rebuild moved him in everyone's world (OT3-1165)`);
  const fixedForB = await activateAnswer(ctx, b, FIXED);
  if (!fixedForB.missed) f.add(`B (no ${QUEST}) finds the rebuilt shrine enabled at Khartag Point: A's rebuild leaked (${fixedForB.ran})`);
  else ctx.log('ok: the rebuilt shrine and Duma stand for A and not for B');
  if ((await stageNow(b, QUEST)) !== null) f.add(`A's quest wrote B's ${QUEST}: ${await stageNow(b, QUEST)}`);

  // --- 4. B's own quest; Duma must still be in B's Ghorak Manor.
  await to(ctx, b, SEA, 'sea', "the swim out to Boethiah's ruined shrine", SEA_DX);
  await clearFoes(ctx, b, { why: "the sea's slaughterfish eat a swimmer at the head" });
  await atStatue(ctx, b, RUIN, QUEST, 30, { what: "Boethiah's ruined shrine" });
  await to(ctx, b, MANOR, 'manor', 'the walk to Caldera', 120);
  const dumaForB = await b.waitFor(standingExpr(DUMA), 120_000, 'x').then(() => true, () => false);
  if (!dumaForB) {
    f.add(`Duma gro-Lag is gone from B's Ghorak Manor: A's ShrineBoethiah disabled the sculptor for everyone, so B can never commission the shrine`);
    await stageByHook(ctx, b, QUEST, 60, 'no Duma to commission: FINDING above');
  } else {
    await commission(ctx, f, b, null, Math.PI);
  }
  await sleepDays(ctx, b);
  await to(ctx, b, POINT, 'point', 'the walk to Khartag Point', 150);
  await rebuilt(ctx, f, b, Math.PI);
  await oneEach(ctx, f, b, a, GOLDBRAND, "Boethiah's reward", 1);
  if ((await stageNow(a, QUEST)) !== 70) f.add(`B's quest moved A's ${QUEST} to ${await stageNow(a, QUEST)}`);

  // --- 5. relog and the records.
  [a, b] = await closeOut(ctx, f, a, b, 'dbo', boot, { quest: QUEST, stage: 70, artifact: GOLDBRAND });
  f.check("Boethiah's quest for two players");
  ctx.log("PASS: each character took Boethiah's charge, commissioned and paid its own Duma, saw the shrine rebuilt in its own world over its own days and holds one Goldbrand; the records and a relog kept both");
}
