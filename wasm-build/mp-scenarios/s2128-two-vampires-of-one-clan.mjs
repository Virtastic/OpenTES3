// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2128: TWO VAMPIRES IN ONE PARTY ON THE CLANS' LINES (findings 1287 and 1286), one verdict line each:
//   1287. Both look for Dhaunayne's family (VA_VampChild 20) and stand before Sinyaramen with his potion. A gives it (70) and
//         talks on to 80. B, beside A, stays below 70: at 70 he sends every vampire away and B's line would be over. Then B gives
//         their own potion and has the whole conversation, to 80.
//   1286. A is sent after Merta (VA_VampCountess 20), B is not (no such quest). A kills her, B strikes nothing. A has 40. B sees her
//         dead, leaves the party and the tomb, is sent after her too, comes back, and she stands there within five minutes: B kills her and has 40.
// Sinyaramen asks nobody for their clan: one clan (Berne, Merta's enemies) does for both beats.
// SEAMS (logged): the clan by StartScript Vampire_Berne_PC, every stage before the checks (quest:), the two potions (give:), his topic (topic:),
// toughen, hitn: blows, the trips (PositionCell).
// ASSUMPTION ONLY A REAL RUN CAN CONFIRM: B can stand 330 units from Merta without being drawn into the fight (nobody who struck no
// blow owns the kill, but one she attacks is in the fight, and then the beat says so and judges nothing).
// Pinned to the retail master by server/test/s2128plan.test.ts. RETAIL DATA + phase tables + managed peer + TEST_HOOKS. Needs a peer image
// with 1286 and 1287. Unrun at commit time.
import assert from 'node:assert/strict';
import { teachTopic } from './_dialogue.mjs';
import { partySizeExpr, toughen } from './_journey.mjs';
import { STEP, deadOrGoneExpr, killUntil, partyUp, scriptClassesEnv, srvEvents, standingExpr } from './_phase.mjs';
import { converse, jump, pair, reaches, seam, skipped, stageByHook, stageNow, stageWithin } from './_trib.mjs';
import { START, turnInto } from './_vampclan.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 16 * 60_000;
export const HIGH_ELF = 'sinyaramen', POTION = 'p_sinyaramen_unique', INN = 'Sadrith Mora, Gateway Inn';
/** His greeting for a vampire with the potion, the answer that hands it over (70), and the topic that goes on (80). */
export const SAYS = { greets: '305311403560112764', choice: 1, gives: '6827178201292127974', topic: 'killed by your kind', goesOn: '2749711022211083083' };
export const MERTA = 'merta', TOMB = 'Reloth Ancestral Tomb', TOMB_DOOR = 'in_velothismall_ndoor_01';
export const AT = { inn: { x: 4018, y: 4570, z: 775 }, a: { x: -480, y: 2022, z: -300 }, b: { x: -700, y: 1950, z: -300 } };

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const v = verdicts(ctx, {
    1287: 'the friend gives Sinyaramen their own potion and hears the rest of his story',
    1286: 'the friend who only watched Merta die finds her there when their own quest sends them',
  });
  await v.play(async () => {
    const { a, b } = await v.need('two vampires of one clan', async () => {
      const p = await pair(ctx, 'vc', START.cell);
      for (const c of [p.a, p.b]) {
        await c.waitFor(standingExpr(START.rec), 180_000, `${c.name} sees ${START.rec}`);
        await toughen(ctx, c, 4);
        await turnInto('berne')(ctx, c);
        await stageByHook(ctx, c, 'va_vampchild', 20, 'the head of the clan sends them after the family');
        seam(ctx, c, `the potion ${POTION} by give:`);
        await c.cmd(`give:${POTION}`);
        // Only his answer to "family crest" (with the ring) names this topic. Taught here: at 70 he opens no second conversation.
        seam(ctx, c, `the topic "${SAYS.topic}" by topic:`);
        await teachTopic(c, SAYS.topic);
        await jump(ctx, c, START.rec, INN, AT.inn, 'the way to Sadrith Mora is not played');
        await c.waitFor(standingExpr(HIGH_ELF), 120_000, `${c.name} sees ${HIGH_ELF}`);
      }
      await partyUp(ctx, p.a, [[p.b, 'vc-b']]);
      return p;
    });

    const talk = [{ greets: SAYS.greets }, { choice: SAYS.choice, expectInfo: SAYS.gives }, { topic: SAYS.topic, expectInfo: SAYS.goesOn }];
    await v.beat([1287], 'the potion, one after the other', async () => {
      await converse(ctx, a, HIGH_ELF, talk, { side: 0 });
      await reaches(a, 'va_vampchild', 80, `${HIGH_ELF}'s story`);
      assert.equal(await stageWithin(b, 'va_vampchild', 70, 10_000), false, `B was credited past the potion (VA_VampChild ${await stageNow(b, 'va_vampchild')})`);
      await converse(ctx, b, HIGH_ELF, talk, { side: Math.PI });
      await reaches(b, 'va_vampchild', 80, `${HIGH_ELF}'s story, told to B`);
    }, { ms: 200_000 });

    await v.need('Merta killed by A, B beside them', async () => {
      await jump(ctx, a, HIGH_ELF, TOMB, AT.a, 'the way to the tomb is not played');
      await jump(ctx, b, HIGH_ELF, TOMB, AT.b, 'the way to the tomb is not played');
      for (const c of [a, b]) await c.waitFor(standingExpr(MERTA), 120_000, `${c.name} sees ${MERTA}`);
      await stageByHook(ctx, a, 'va_vampcountess', 20, 'Raxle Berne sends A after her');
      assert.equal(await stageNow(b, 'va_vampcountess'), null, 'B has begun VA_VampCountess: the first line of a quest is never credited');
      const k = await killUntil(ctx, a, MERTA, { dmg: 400, every: 1_500, budgetMs: 120_000 });
      assert.ok(k.n >= 0, `A never killed ${MERTA} (${k.how}${k.why ? `: ${k.why}` : ''})`);
      await reaches(a, 'va_vampcountess', 40, `${MERTA}'s death script`);
    });
    await v.beat([1286], 'back in the tomb with a quest of their own', async () => {
      await b.waitFor(deadOrGoneExpr(MERTA), STEP, `${MERTA} stands on B's screen beside A, who killed her`);
      const spared = srvEvents(ctx, 'phase.fork_death_spared').concat(srvEvents(ctx, 'phase.copy_death_bystander')).length;
      ctx.log(`  the server kept B out of the kill in ${spared} place(s)`);
      await b.cmd('social:PartyLeave:');
      await b.waitFor(partySizeExpr(0), STEP, 'B is still in the party after PartyLeave');
      await jump(ctx, b, TOMB_DOOR, INN, AT.inn, 'the way back is not played');
      await stageByHook(ctx, b, 'va_vampcountess', 20, 'now B is sent after her');
      await ctx.sleep(8_000); // the server's 2 s pass takes the death back once B is out of the place
      await jump(ctx, b, HIGH_ELF, TOMB, AT.b, 'the second way to the tomb is not played');
      // She attacks on sight, so she died in the shared world, beside B in A's party: for B she comes back after two game hours,
      // four minutes (finding 2450, worldstate.ts waitsForHim). r-s2128 (28 December) gave her 77 seconds.
      const t0 = Date.now();
      await b.waitFor(standingExpr(MERTA), 330_000, `B lost ${MERTA} to A's kill (or she had drawn B into the fight: see phase.fork "members" in the server log)`);
      ctx.log(`  ${MERTA} stands again for B ${Math.round((Date.now() - t0) / 1000)} s after B was back`);
      assert.ok(await a.eval(deadOrGoneExpr(MERTA)), `${MERTA} stands again on A's screen: A's own kill was undone`);
      const k = await killUntil(ctx, b, MERTA, { dmg: 400, every: 1_500, budgetMs: 120_000 });
      assert.ok(k.n >= 0, `B never killed ${MERTA} (${k.how}${k.why ? `: ${k.why}` : ''})`);
      await reaches(b, 'va_vampcountess', 40, `${MERTA}'s death script, for B`);
    });
    const errs = a.luaErrors().concat(b.luaErrors());
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  });
}
