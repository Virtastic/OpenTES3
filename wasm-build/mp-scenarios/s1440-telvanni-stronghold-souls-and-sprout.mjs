// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1440: A TELVANNI STRONGHOLD (HT_Stronghold) STARTED BY DIALOGUE, WITH THE "STRONG SOULS" STEP, AND
// GROWN FOR ITS BUILDER ONLY (OT3-1044: s1183 is the Redoran stronghold, s635 set the Hlaalu global by
// hook; nothing played Llunela Hleran's quest, whose payment is two filled soul gems and whose
// check is a local she holds). Read from Morrowind.esm (pinned by server/test/s1440plan.test.ts):
//   Llunela Hleran ("Sadrith Mora, Telvanni Council House, Hermitage"):
//     "stronghold" 3062786971247117840 (a Telvanni): HT_Stronghold 10.
//     "strong souls" 19389260531509322592: HT_Stronghold 20 and 2 EMPTY misc_soulgem_grand.
//     "greeting 5" 1981721652168218966: StartScript StrongSoulCheck, which sets Llunela's local
//       hasSoul to 1 when the player holds two filled gems of one creature (HasSoulGem > 1).
//     "stronghold" 13399177771272030981 (>= 10): the menu "Yes, here they are." 1 / "No, not yet." 2;
//       choice 1 = 2426121137242428831 (50; needs the contract bk_stronghold_c_hlaalu AND hasSoul 1):
//       StartScript StrongSoulRemove (takes two filled gems), Strong_Build_Start_T, +5 Telvanni rep.
//     "stronghold" 23782324311315258 (>= 55): HT_Stronghold 60, ShowMap "Uvirith's Grave".
//     "stronghold" 301493228980727806 (>= 70): HT_Stronghold 90, StartScript Strong_Build1_T.
//   Gashnakh gra-Mughol (Tel Uvirith, exterior 10,1) "greeting 1" 2051619791523212047 (60..80): 70.
//   Strong_Build_Start_T / Strong_Build1_T count the days they see and, after more than five and with
//   the player not in Uvirith's Grave, write 55 / 100 and set Stronghold 1 / 2. At the site
//   Strong1_Construct enables the sprout (ex_t_playertower_sprout) while Stronghold == 1,
//   Strong1_Only the pods (flora_t_pc_hold_podbud_01) at Stronghold == 2, strong_foreman the foreman at 1.
// What it proves (A and B Telvanni rank 5; not a party):
//   1. Both take the stronghold (10) and "strong souls" (20) by real clicks; each gets two empty gems.
//   2. A's gems are filled (givesoul: atronach_storm x2: SEAM) and A pays (contract by give:, SEAM):
//      50, the contract and two filled gems gone. B, holding the contract and no filled gem, asks the
//      same menu AFTER A's check ran and must not get 50 (hasSoul is B's own, FINDING otherwise).
//   3. A's six personal days: Strong_Build_Start_T writes 55 and Stronghold 1; B's clock, journal and
//      Stronghold do not move. A asks again: 60.
//   4. Both at the site: A sees the sprout and Gashnakh (greeting: 70), B sees neither.
//   5. A returns, asks (90), six more days: 100 and Stronghold 2. At the site A sees the pods and no
//      sprout and no foreman; B sees none of it. B relogs at the site: still none; stored records.
// THE SEAMS (logged): Telvanni rank 5 (faction:), the filled gems (givesoul:), the contract (give:),
// the days (rest:24), the trips (PositionCell / Position by mwscript:).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the "Hermitage" interior is a valid ?start= cell;
// Llunela's greeting 5 runs StrongSoulCheck for a character who holds the quest (earlier greeting
// groups say nothing to a rank-5 Telvanni; else the choice fails and a mvar: seam is logged as a
// FINDING); a rock beside the site is an enabled content ref for the return trip; the centurion
// spheres of cell 10,1 do not kill a toughened character.
// RETAIL DATA + managed peer + TEST_HOOKS. The scanner's tables. Unrun at commit time.
import assert from 'node:assert/strict';
import { countOf, give } from './_journey.mjs';
import { closeAll } from './_dialogue.mjs';
import { scriptClassesEnv } from './_phase.mjs';
import { converse, reaches, seam, stageNow } from './_trib.mjs';
import { runStronghold } from './_house.mjs';

export const managedPeer = true;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

export const TELVANNI = { faction: 'telvanni', rank: 5, quest: 'ht_stronghold', giver: 'llunela hleran', foreman: 'gashnakh gra-mughol' };
export const INFO = {
  take: '3062786971247117840', souls: '19389260531509322592', payMenu: '13399177771272030981', paid: '2426121137242428831',
  check: '23782324311315258', foreman: '2051619791523212047', build: '301493228980727806',
};
export const HOME = { name: 'Sadrith Mora, Telvanni Council House, Hermitage', at: [4650, 4352, 1190], via: 'in_t_l_door_01' };
export const SITE = { cell: '10,1', line: 'Player->Position 85900 11200 1960 0', via: 'terrain_rock_ma_54' };
export const CONTRACT = 'bk_stronghold_c_hlaalu', GEM = 'misc_soulgem_grand', SOUL = 'atronach_storm';

export default async function run(ctx) {
  await runStronghold(ctx, {
    tag: 'ts', name: 'Telvanni', ...TELVANNI, home: HOME, site: SITE, info: INFO, bStage: 20,
    walls: { up: [], construct: ['ex_t_playertower_sprout'], two: ['flora_t_pc_hold_podbud_01'] },
    async beforePay({ ctx, a, b }) {
      // "strong souls" for both: 20 and two empty grand soul gems each.
      for (const [c, side] of [[a, 0], [b, Math.PI]]) {
        const g0 = await countOf(c, GEM);
        await converse(ctx, c, TELVANNI.giver, [{ topic: 'strong souls', expectInfo: INFO.souls }], { side });
        await reaches(c, TELVANNI.quest, 20, `"strong souls" (INFO ${INFO.souls})`);
        for (const until = Date.now() + 30_000; (await countOf(c, GEM)) < g0 + 2 && Date.now() < until;) await ctx.sleep(1_000);
        assert.equal(await countOf(c, GEM), g0 + 2, `${c.name}: Llunela did not hand over two soul gems`);
      }
      ctx.log('ok: both hold HT_Stronghold 20 and two empty grand soul gems by real clicks');
      // A fills the two gems and carries the contract; B carries the contract and no soul.
      for (const c of [a, b]) await give(ctx, c, CONTRACT, 1);
      for (let i = 0; i < 2; i++) {
        seam(ctx, a, `a filled ${GEM} (${SOUL}) by givesoul: (the Dwemer ruin and the staff of the dead soul are not played)`);
        const n = await countOf(a, GEM);
        await a.cmd(`givesoul:${GEM}:${SOUL}`);
        for (const until = Date.now() + 30_000; (await countOf(a, GEM)) <= n && Date.now() < until;) await ctx.sleep(1_000);
      }
      assert.equal(await countOf(a, GEM), 4, 'A does not hold two empty and two filled grand gems');
    },
    async pay({ ctx, a, b, f }) {
      const gems0 = await countOf(a, GEM);
      let r = null;
      try {
        r = await converse(ctx, a, TELVANNI.giver, [{ topic: 'stronghold', expectInfo: INFO.payMenu }, { choice: 1, expectInfo: INFO.paid }]);
      } catch (e) {
        f.add(`A's payment was not answered by INFO ${INFO.paid} (${String(e.message).split('\n')[0]}): StrongSoulCheck did not set Llunela's hasSoul on A's client`);
        await closeAll(a);
        seam(ctx, a, "Llunela's hasSoul = 1 by the mvar: hook (the greeting's StrongSoulCheck did not set it)");
        await a.cmd(`mvar:${TELVANNI.giver}:hasSoul:1`);
        await ctx.sleep(1_500);
        r = await converse(ctx, a, TELVANNI.giver, [{ topic: 'stronghold', expectInfo: INFO.payMenu }, { choice: 1, expectInfo: INFO.paid }]);
      }
      assert.ok(r, 'no answer to the payment');
      await reaches(a, TELVANNI.quest, 50, `paying Llunela (INFO ${INFO.paid})`);
      await ctx.sleep(2_000);
      assert.equal(await countOf(a, CONTRACT), 0, 'Llunela did not take the construction contract');
      if ((await countOf(a, GEM)) !== gems0 - 2) f.add(`StrongSoulRemove took ${gems0 - (await countOf(a, GEM))} gem(s) from A, not 2 (${gems0} -> ${await countOf(a, GEM)})`);
      // B, with the contract and no filled gem, asks after A's check ran.
      const b0 = { gems: await countOf(b, GEM), contract: await countOf(b, CONTRACT) };
      try {
        await converse(ctx, b, TELVANNI.giver, [{ topic: 'stronghold', expectInfo: INFO.payMenu }, { choice: 1 }], { side: Math.PI });
      } catch (e) {
        ctx.log(`  (B's choice 1 got no answer: ${String(e.message).split('\n')[0]})`);
        await closeAll(b);
      }
      await ctx.sleep(3_000);
      if ((await stageNow(b, TELVANNI.quest)) !== 20) f.add(`B reached HT_Stronghold ${await stageNow(b, TELVANNI.quest)} with no filled gem: A's hasSoul (or A's payment) reached B's dialogue`);
      if ((await countOf(b, GEM)) !== b0.gems || (await countOf(b, CONTRACT)) !== b0.contract) f.add(`B's gems or contract moved when B asked without a filled gem (${JSON.stringify(b0)})`);
    },
  });
}
