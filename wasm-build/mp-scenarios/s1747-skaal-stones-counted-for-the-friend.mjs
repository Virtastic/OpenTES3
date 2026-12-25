// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1747: A PARTY DOES THE RITUAL OF THE GIFTS TOGETHER: THE FRIEND'S STONES COUNT TOO (OT3-1870, finding 465; OT3-1895).
// s729 proves the six stones for two strangers. Here A and B are one party and stand at every stone together. Each has
// opened the stone (10) and holds the errand's stage (SEAM). A lays its hand on the stone: BM_<ritual> 100, the gift's
// BM_Stones stage and stones + 1 are A's; party credit gives B both stages. Before OT3-1870 B's `stones` stayed behind: B's
// own stone was spent (it answers only at the errand's stage), so B never reached 6 and BM_Stones 80 never came.
// What it proves, stone by stone: B's ritual reads 100, B's BM_Stones the gift, and B's `stones` equals A's. A does three
// stones and B three, so the count is also right for the one who does some and is credited others. After the sixth: BM_Stones
// 80 and stones -1 for both, and both keep it across a relog.
// THE HOOKS (SEAMS): quest: for BM_Stones 50 and each errand, give: for the Waters of Life, Player->Position, activate: on the
// stones, toughen. RETAIL DATA (Morrowind + Tribunal + Bloodmoon) + managed peer + TEST_HOOKS. Needs the tables of
// OT3-1870 (peer rebuild). Unrun at commit time.
import { noDeath } from './_bm2.mjs';
import { BOOT, partyUp } from './_phase.mjs';
import { LONG, give, relogFresh, toughen } from './_journey.mjs';
import { activateAnswer } from './_hookanswer.mjs';
import { globalIs, goInto, goOut, noLuaErrors, pairIn, seam, seamStage, skipWithoutBloodmoon, stageIs, tablesEnv } from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;
const HALL = 'Skaal Village, The Greathall', HALL_VIA = 'furn_chieftains_chair', IN_HALL = { x: -27, y: -20, z: -230 };
// In completion order: BM_Stones rises 60 -> 70 (a lower Journal index is never written). The spots are s729's.
export const SIX = [
  { stone: 'act_bm_stone_water_01', cell: '-26,23', at: { x: -207890, y: 192528, z: 1900 }, quest: 'bm_water', ready: 70, gift: 60, item: 'bm_waterlife_unique1' },
  { stone: 'act_bm_stone_earth_01', cell: '-26,20', at: { x: -207513, y: 166932, z: 1600 }, quest: 'bm_earth', ready: 50, gift: 62 },
  { stone: 'act_bm_stone_tree_01', cell: '-22,21', at: { x: -178232, y: 173915, z: 1440 }, quest: 'bm_trees', ready: 40, gift: 64 },
  { stone: 'act_bm_stone_beast_01', cell: '-20,24', at: { x: -159254, y: 200821, z: 1500 }, quest: 'bm_beasts', ready: 50, gift: 66 },
  { stone: 'act_bm_stone_sun_01', cell: '-20,19', at: { x: -161600, y: 159524, z: 1830 }, quest: 'bm_sun', ready: 40, gift: 68 },
  { stone: 'act_bm_stone_wind_01', cell: '-22,25', at: { x: -178242, y: 205390, z: 340 }, quest: 'bm_wind', ready: 50, gift: 70 },
];

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!ctx.startSimPeer(SIX[0].cell)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await pairIn(ctx, HALL, 'sf', [1747, 1748]);
  await partyUp(ctx, a, [[b, 'sf-b']]);
  const hp = new Map();
  await Promise.all([a, b].map(async (c) => hp.set(c, await toughen(ctx, c, 3))));
  for (const c of [a, b]) await seamStage(ctx, c, 'bm_stones', 50, "Tharsten's and Korst's talks (s721)");
  let via = HALL_VIA;
  for (const [i, s] of SIX.entries()) {
    const [doer, friend] = i % 2 ? [b, a] : [a, b];
    for (const c of [a, b]) await goOut(ctx, c, via, c === a ? s.at : { ...s.at, y: s.at.y - 120 }, s.cell);
    via = s.stone;
    for (const c of [a, b]) { await c.cmd(`sethp:${hp.get(c)}`); noDeath(ctx, c.name, `on the way to ${s.stone}: the wildlife, not the ritual (a death respawns in Seyda Neen)`); }
    // Each opens the stone with its own hand (the stone's doOnce is each character's own).
    for (const c of [a, b]) { await activateAnswer(ctx, c, s.stone); await stageIs(c, s.quest, 10, `the first hand on ${s.stone}`); await ctx.sleep(2_000); }
    for (const c of [a, b]) await seamStage(ctx, c, s.quest, s.ready, 'the errand (s721, s729 name them)');
    if (s.item) { seam(ctx, doer, `${s.item} by give:`); await give(ctx, doer, s.item, 1); }
    await ctx.sleep(2_000);
    await activateAnswer(ctx, doer, s.stone);
    const last = i === SIX.length - 1, n = last ? -1 : i + 1;
    for (const [c, how] of [[doer, 'its own stone'], [friend, 'party credit']]) {
      await stageIs(c, s.quest, 100, `${s.stone} by ${how}`, LONG);
      await stageIs(c, 'bm_stones', last ? 80 : s.gift, `the gift of ${s.stone} by ${how}`, LONG);
      await globalIs(c, 'stones', n, `stones after ${s.stone} by ${how} (finding 465: the count is credited with the stage)`, LONG);
    }
    ctx.log(`ok ${i + 1}: ${doer.name} finished ${s.stone}; both read BM_Stones ${last ? 80 : s.gift} and stones ${n}`);
  }
  for (const c of [a, b]) await goInto(ctx, c, via, HALL, IN_HALL);
  await ctx.sleep(6_000);
  a = await relogFresh(ctx, a, 'sf-a', { ...BOOT, startCell: HALL });
  b = await relogFresh(ctx, b, 'sf-b', { ...BOOT, startCell: HALL });
  for (const c of [a, b]) { await stageIs(c, 'bm_stones', 80, 'after the relog'); await globalIs(c, 'stones', -1, 'after the relog'); }
  noLuaErrors(a, b);
  ctx.log('PASS: a party did the six stones together and the ritual ended for both');
}
