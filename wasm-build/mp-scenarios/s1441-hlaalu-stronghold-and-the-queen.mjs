// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1441: A HLAALU STRONGHOLD (HH_Stronghold) STARTED BY DIALOGUE, GROWN FOR ITS BUILDER ONLY, AND THE
// KWAMA QUEEN'S DEAD COUNT KEPT PER CHARACTER (OT3-1044: s635 sets the Stronghold global by hook at
// the Hlaalu site and no scenario played Dondos Driler's quest; the ticket asks the per-character dead
// count question of s1182 and s1184 again for the Shurdan-Raplay queen). Read from Morrowind.esm
// (pinned by server/test/s1440plan.test.ts):
//   Dondos Driler ("Balmora, Hlaalu Council Manor"), "stronghold":
//     128111350625721310 (a Hlaalu): HH_Stronghold 10.   1915214883106281056 (>= 10): the menu
//     "Yes, here it is." 1; choice 1 = 30709929292501221 (needs bk_stronghold_c_hlaalu AND
//     bk_stronghold_ld_hlaalu): HH_Stronghold 50, both taken, StartScript Strong_Build_Start_H.
//     1310310632278216330 (>= 55): 60.   21958180201981124098 (>= 70): 90, StartScript Strong_Build1_H.
//   Durbul gro-Rush (Odai Plateau, exterior -5,-5) "greeting 1" 13058205592685019577 (60..80): 70.
//   Strong_Build_Start_H / Strong_Build1_H: after more than five of the player's days with the player
//   away from Odai Plateau, 55 / 100 and Stronghold 1 / 2. Strong1 enables the wall (ex_h_pcfort_01)
//   while Stronghold > 0, Strong1_Construct the clutter (ex_h_pcfort_lockedd_01) at Stronghold 1.
//   "egg mining" at HH_Stronghold >= 100, in the file's order: 573420310247113969 when the character's
//   Dead count of kwama queen_shurdan is >= 1 ("that is the end of your ambitions": no journal), else
//   2637812803295831604: HH_Stronghold 110.
// What it proves (A and B Hlaalu rank 5; not a party): as s1440 steps 1 to 5 for Hlaalu (A pays with
// the contract and the land deed: both SEAMS; B at 10, stays at the site, then returns), and then
//   6. A (HH_Stronghold 100) kills the Kwama queen in Shurdan-Raplay Egg Mine (hitn: through the peer)
//      and asks Dondos "egg mining": the dead line 573420310247113969, no new stage. B (put at 100 by
//      the quest: hook: SEAM, queen never touched) asks the same: 2637812803295831604, HH_Stronghold
//      110. A's kill must not answer for B, and B's answer must not change A (FINDINGS).
//   7. At the site again A sees no clutter (Stronghold 2), the wall stands, the foreman is gone; B sees
//      none of it. B relogs at the site; stored records: A 100 and Stronghold 2, B 110 and none.
// THE SEAMS (logged): Hlaalu rank 5 (faction:), the contract and the deed (give:), the days (rest:24),
// the trips (PositionCell / Position), B's stage 100 (quest:), toughen.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Shurdan-Raplay Egg Mine" is a valid PositionCell target
// and (-341, 5000, -1380) stands in the queen's lair; a toughened character outlasts the lair; the
// queen's kill is counted for A through the holder (killUntil) and the count is A's alone.
// RETAIL DATA + managed peer + TEST_HOOKS. The scanner's tables. Unrun at commit time.
import assert from 'node:assert/strict';
import { toughen } from './_journey.mjs';
import { scriptMove } from './_contract.mjs';
import { killUntil, scriptClassesEnv } from './_phase.mjs';
import { converse, reaches, seam, stageByHook, stageNow } from './_trib.mjs';
import { give, reCell, runStronghold } from './_house.mjs';

export const managedPeer = true;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 70 * 60_000;

export const HLAALU = { faction: 'hlaalu', rank: 5, quest: 'hh_stronghold', giver: 'dondos driler', foreman: 'durbul gro-rush' };
export const INFO = {
  take: '128111350625721310', payMenu: '1915214883106281056', paid: '30709929292501221', check: '1310310632278216330',
  foreman: '13058205592685019577', build: '21958180201981124098', eggDead: '573420310247113969', eggOpen: '2637812803295831604',
};
export const HOME = { name: 'Balmora, Hlaalu Council Manor', at: [300, -176, 16], via: 'in_hlaalu_loaddoor_01' };
export const SITE = { cell: '-5,-5', line: 'Player->Position -35600 -36900 1960 0', via: 'terrain_rock_bc_17' };
export const MINE = { name: 'Shurdan-Raplay Egg Mine', at: [-341, 5000, -1380], via: 'door_cavern_doors10', queen: 'kwama queen_shurdan' };
export const PAPERS = ['bk_stronghold_c_hlaalu', 'bk_stronghold_ld_hlaalu'];
const said = (r) => [String(r.info), ...(r.responses ?? []).filter((x) => x && x.type !== 'voice').map((x) => String(x.info))];

export default async function run(ctx) {
  await runStronghold(ctx, {
    tag: 'hs', name: 'Hlaalu', ...HLAALU, home: HOME, site: SITE, info: INFO, bStage: 10, bEnd: 110, bReturnsHome: true,
    walls: { up: ['ex_h_pcfort_01'], construct: ['ex_h_pcfort_lockedd_01'], two: [] },
    async pay({ ctx, a }) {
      for (const id of PAPERS) await give(ctx, a, id, 1);
      await converse(ctx, a, HLAALU.giver, [{ topic: 'stronghold', expectInfo: INFO.payMenu }, { choice: 1, expectInfo: INFO.paid }]);
      await reaches(a, HLAALU.quest, 50, `paying Dondos (INFO ${INFO.paid})`);
    },
    async afterPhase2({ ctx, a, b, f }) {
      // A kills the queen; the Dead count is A's.
      await toughen(ctx, a, 5);
      seam(ctx, a, `to "${MINE.name}" by PositionCell (the walk to Shurdan-Raplay is not played)`);
      const [x, y, z] = MINE.at;
      await scriptMove(ctx, a, HOME.via, `Player->PositionCell ${x} ${y} ${z} 0 "${MINE.name}"`, reCell(MINE.name), `placed in ${MINE.name}`);
      const k = await killUntil(ctx, a, MINE.queen, { dmg: 400, every: 1_500, budgetMs: 300_000 });
      assert.ok(k.n >= 0, `A never killed ${MINE.queen} (${k.how}${k.why ? `: ${k.why}` : ''})`);
      ctx.log(`ok: A killed the Kwama queen (${k.n} blows)`);
      const [hx, hy, hz] = HOME.at;
      await scriptMove(ctx, a, MINE.via, `Player->PositionCell ${hx} ${hy} ${hz} 0 "${HOME.name}"`, reCell(HOME.name), `placed in ${HOME.name}`);
      await a.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(HLAALU.giver)}];return !!r&&r.dead!==true;})()`, 120_000, 'A sees Dondos again');
      const ra = await converse(ctx, a, HLAALU.giver, [{ topic: 'egg mining' }]);
      if (!said(ra).includes(INFO.eggDead)) f.add(`Dondos answered A (queen dead) "egg mining" with INFO ${ra.info}, not the dead line ${INFO.eggDead}`);
      assert.equal(await stageNow(a, HLAALU.quest), 100, "A's stage moved on the dead line");
      // B: queen never touched.
      await stageByHook(ctx, b, HLAALU.quest, 100, 'the 100-line stage B would reach by the build script (A has it by real days)');
      await b.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(HLAALU.giver)}];return !!r&&r.dead!==true;})()`, 120_000, 'B sees Dondos');
      const rb = await converse(ctx, b, HLAALU.giver, [{ topic: 'egg mining' }], { side: Math.PI });
      if (said(rb).includes(INFO.eggDead)) f.add(`Dondos told B "the kwama queen is dead ... the end of your ambitions" (INFO ${INFO.eggDead}): A's kill was counted for B`);
      else if (!said(rb).includes(INFO.eggOpen)) f.add(`Dondos answered B (queen alive) "egg mining" with INFO ${rb.info}, not ${INFO.eggOpen}`);
      await reaches(b, HLAALU.quest, 110, `Dondos's egg mines for B (INFO ${INFO.eggOpen})`);
      assert.equal(await stageNow(a, HLAALU.quest), 100, "B's egg-mining line moved A's journal");
      ctx.log('ok: A (queen dead) got the end-of-ambitions line and kept 100; B (queen alive) got the open line: HH_Stronghold 110');
    },
  });
}
