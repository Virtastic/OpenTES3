// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2123: A FRIEND A STEP BEHIND, OR ON THE OTHER SIDE, IN TRIBUNAL AND BLOODMOON (findings 1273, 1271, 1272). One party of two in
// Fort Frostmoth, one verdict line each:
//   1273. A (CO_9a 70) kills Hroldar in front of the gate while B, who has not heard him yet (10), strikes nothing. A has 80. B
//         leaves the party and the place, comes back, and Hroldar stands there and speaks (20).
//   1271. TR_Champion 80 credited to B, who was not there when Karrod went down: B's KarrodBeaten is A's 2, not 0 (at 0 both
//         doors of Helseth's throne room are barred to them; the doors are not tried here).
//   1272. CO_10 100 is said to Falco's side (ColonySide 1) only: B, on Carnius's side, stays at 90.
// SEAMS (logged): every stage and global before the checks (quest:, gvar:), toughen, hitn: blows, the bounty cleared, the trips
// (PositionCell, Position).
// ASSUMPTION ONLY A REAL RUN CAN CONFIRM: the garrison may turn on A for the murder; A is toughened and the bounty is cleared.
// Pinned to the retail masters by server/test/s2123plan.test.ts. RETAIL DATA with Bloodmoon + phase tables + managed peer +
// TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { globalOf, toughen } from './_journey.mjs';
import { converse } from './_contract.mjs';
import { cellOf } from './_dayone.mjs';
import { clearWindows } from './_dialogue.mjs';
import { STEP, deadOrGoneExpr, killUntil, partyUp, srvEvents, standingExpr } from './_phase.mjs';
import { goInto, goOut } from './_solstheim.mjs';
import { globalByHook, pair, reaches, skipped, stageByHook, stageNow, stageWithin } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000; // expected: 7 to 8 min; it counts from the first boot
export const HROLDAR = 'hroldar the strange_b', GREETS = '114270181938618692';
export const SHRINE = 'Fort Frostmoth, Imperial Cult Shrine', FORT = '-22,17';
/** What the trips are run on: Carnius in the shrine, the frame of the fort's gate outside. */
export const VIA = { in: 'carnius magius', out: 'ex_imp_kdoorframe_01' };
export const AT = { shrine: { x: 3504, y: 4553, z: 16407 }, a: { x: -174876, y: 143116, z: 960 }, b: { x: -175026, y: 143216, z: 960 } };
const partySizeExpr = (n) => `(JSON.parse(window.omw.state.party||'{}').members||[]).length === ${n}`;

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const v = verdicts(ctx, {
    1273: 'the friend who had not heard Hroldar yet still can, after the leader killed him',
    1271: 'the friend credited past the duel has the end of the duel too',
    1272: "the friend on the other side of Raven Rock keeps to that side's stage",
  });
  await v.play(async () => {
    const { a, b } = await v.need('two players in the fort', () => pair(ctx, 'xp', SHRINE));
    // Everything before the party, or each stage would be credited to the other.
    await v.need('Hroldar before the gate', async () => {
      await Promise.all([toughen(ctx, a, 4), toughen(ctx, b, 4)]);
      for (const c of [a, b]) {
        await stageByHook(ctx, c, 'co_9a', 10, 'Carnius sends them to the messenger');
        await stageByHook(ctx, c, 'tr_champion', 70, "Karrod's duel");
        await globalByHook(ctx, c, 'karrodfightstart', 3, 'the duel is on');
        await stageByHook(ctx, c, 'co_10', 90, 'the roots of Raven Rock');
        await globalByHook(ctx, c, 'colonyside', c === a ? 1 : 2, c === a ? "Falco's side" : "Carnius's side");
      }
      await globalByHook(ctx, a, 'karrodbeaten', 2, 'only A saw Karrod give up');
      await goOut(ctx, a, VIA.in, AT.a, FORT);
      await goOut(ctx, b, VIA.in, AT.b, FORT);
      for (const c of [a, b]) await c.waitFor(standingExpr(HROLDAR), 120_000, `${c.name} sees ${HROLDAR} by the gate`);
      await stageByHook(ctx, a, 'co_9a', 70, 'the note is handed over');
      await partyUp(ctx, a, [[b, 'xp-b']]);
    });

    await v.beat([1271], 'TR_Champion 80 beside the friend', async () => {
      await stageByHook(ctx, a, 'tr_champion', 80, "Helseth's word after the duel");
      await reaches(b, 'tr_champion', 80, 'party credit');
      for (const until = Date.now() + STEP; Number(await globalOf(b, 'karrodbeaten')) !== 2 && Date.now() < until;) await ctx.sleep(500);
      assert.equal(Number(await globalOf(b, 'karrodbeaten')), 2, "B's KarrodBeaten: at 0 the throne room is barred to them");
    });
    await v.beat([1272], 'CO_10 100 beside a friend on the other side', async () => {
      const n = srvEvents(ctx, 'quest.party_credit_side').length;
      await stageByHook(ctx, a, 'co_10', 100, "Falco's thanks");
      assert.equal(await stageWithin(b, 'co_10', 100, 10_000), false, "B was moved along Falco's side");
      assert.equal(await stageNow(b, 'co_10'), 90, "B's CO_10");
      assert.ok(srvEvents(ctx, 'quest.party_credit_side').length > n, 'the server logged no quest.party_credit_side: B was passed over for another reason');
    });

    await v.need('Hroldar killed by A', async () => {
      const k = await killUntil(ctx, a, HROLDAR, { dmg: 400, every: 1_500, budgetMs: 120_000 });
      assert.ok(k.n >= 0, `A never killed ${HROLDAR} (${k.how}${k.why ? `: ${k.why}` : ''})`);
      await a.cmd('bounty:0');
      await clearWindows(ctx, a, "a guard's arrest").catch(() => {});
      await a.cmd('bounty:0');
      await reaches(a, 'co_9a', 80, `${HROLDAR}'s death script`);
    });
    await v.beat([1273], 'back at the gate, alone', async () => {
      await b.waitFor(deadOrGoneExpr(HROLDAR), STEP, `${HROLDAR} stands on B's screen beside A, in whose world he is dead`);
      assert.equal(await stageNow(b, 'co_9a'), 10, "B's CO_9a after A's kill");
      await b.cmd('social:PartyLeave:');
      await b.waitFor(partySizeExpr(0), STEP, 'B is still in the party after PartyLeave');
      await goInto(ctx, b, VIA.out, SHRINE, AT.shrine);
      await ctx.sleep(8_000); // the server's 2 s pass takes the death back once B is out of the place
      await goOut(ctx, b, VIA.in, AT.b, FORT);
      await b.waitFor(standingExpr(HROLDAR), 60_000, `B lost ${HROLDAR} to A's kill`);
      await converse(ctx, b, HROLDAR, [{ greets: GREETS }]);
      await reaches(b, 'co_9a', 20, `${HROLDAR}'s greeting (INFO ${GREETS})`);
      if ((await cellOf(a)) !== FORT) ctx.log('A was not there to look: whether Hroldar is still dead for A is not judged');
      else assert.ok(await a.eval(deadOrGoneExpr(HROLDAR)), `${HROLDAR} stands again on A's screen: A's own kill was undone`);
    });
    const errs = a.luaErrors().concat(b.luaErrors());
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  });
  ctx.log('PASS: a friend a step behind keeps their own way through both expansions');
}
