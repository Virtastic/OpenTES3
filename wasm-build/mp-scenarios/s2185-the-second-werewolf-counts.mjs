// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2185: BOTH WEREWOLVES IN THE GREATHALL HAVE TO DIE (OT3-1063 finding 1465; BM_SkaalAttack 30; one client; about 5 minutes).
// wereskaalScript writes 30 when OnDeath is 1 and GetDeadCount BM_werewolf_skaal2A is at least 2. OnDeath is read once, at the end
// of the fall. The engine counted a death there that the server's number held already: 2 after the first one.
//   VERDICT 14651  ONE IS NOT ENOUGH: A strikes one of the two dead; 15 s after its death the quest still reads 25 and A's count is 1.
//   VERDICT 14652  TWO ARE: the second one dies, the quest goes to 30, and A is infected ("werewolf blood"; the script's AddSpell).
// 14652 is the other side of the same repair: a count that comes too late for that one read would stop the quest here for good.
// RUN IT WITH SCRIPT CLASSES OFF (the default): with them on OnDeath is the server's grant, which comes after the number, and the
// fault never showed. THE FIX IS REACHED when 14651 is judged and passes: builds before 6b401786c fail there with "reads 30".
// SEAMS (logged): BM_SkaalAttack 25 and SkaalAttack 3 (the siege outside and the villager's word, s723), toughen, health kept
// full, hitn: blows. The script itself brings the two in and starts the fight.
// ASSUMPTION ONLY A RUN CAN CONFIRM: a 900-point blow fells one of them, and the wait after each blow is long enough for its death to
// reach the server's log, so that no second blow hits the other one (more than one death after the first fight is said as such).
// RETAIL DATA with Bloodmoon + phase tables + managed peer + TEST_HOOKS. Pinned by server/test/s2185plan.test.ts. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, realTables, srvEvents, standingExpr } from './_phase.mjs';
import { STEP, toughen } from './_journey.mjs';
import { keepFull, maxHp, noDeath } from './_bm2.mjs';
import { MARK, noLuaErrors, seamGlobal, seamStage, skipWithoutBloodmoon, storedSpells, storedUntil, tablesEnv } from './_solstheim.mjs';
import { stageNow, stageWithin } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;
export const HALL = 'Skaal Village, The Greathall', WOLF = 'bm_werewolf_skaal2a', QUEST = 'bm_skaalattack', BLOOD = 'werewolf blood';
const MARKED = 2185;

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: no phase tables (the scanner needs retail data)'); return; }
  if (!ctx.startSimPeer(HALL)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, {
    14651: 'one of the two werewolves is not enough: the quest stays at 25',
    14652: 'the second one ends the fight: 30, and the blood',
  });
  // A private copy's death and a shared one are logged under different names; either is one death of the record.
  const deaths = () => ['phase.phase_copy_death', 'phase.variant_death', 'world.kill'].map((n) => srvEvents(ctx, n, 1e9)
    .filter((e) => String(e.recordId ?? e.refId ?? '').toLowerCase() === WOLF).length).reduce((m, n) => Math.max(m, n), 0);
  await v.play(async () => {
    const a = await v.need('into the Greathall', async () => {
      const c = await ctx.launchClient('hall', '', { ...BOOT, startCell: HALL });
      await c.waitFor('window.omw.state.journalSynced === "true"', STEP, 'journal synced');
      await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'the hall is simulated');
      await c.cmd(`gvar:${MARK}:${MARKED}`);
      maxHp[c.name] = await toughen(ctx, c, 8);
      return c;
    });
    const stop = keepFull(ctx, a);
    try {
      await v.need('the two werewolves', async () => {
        // The stage first, as in the game (Journal 20, then Set SkaalAttack to 3): the other way round they fight while still hidden (finding 3857).
        await seamStage(ctx, a, QUEST, 25, "the villager's word");
        await a.waitFor(standingExpr(WOLF), 90_000, `${a.name} sees ${WOLF} (its script shows it from 20)`);
        await ctx.sleep(2_000); // the server has it shown for A
        await seamGlobal(ctx, a, 'SkaalAttack', 3, 'the siege outside is over');
        await a.waitFor(standingExpr(WOLF), 90_000, `${a.name} sees ${WOLF} (its script shows it from 20)`);
        await ctx.sleep(5_000); // both have turned and the fight has begun
      });
      /** Single blows until the server has counted `n` deaths. */
      const fell = async (n) => {
        for (const until = Date.now() + 90_000; Date.now() < until;) {
          await a.cmd(`hitn:${WOLF}:900`);
          for (const seen = Date.now() + 4_000; Date.now() < seen; await ctx.sleep(200)) if (deaths() >= n) return;
        }
        noDeath(ctx, a.name, 'in the Greathall');
        assert.fail(`the server has ${deaths()} death(s) of ${WOLF}, not ${n}, after 90 s of blows`);
      };
      const first = await v.beat([14651], 'the first one', async () => {
        await fell(1);
        const early = await stageWithin(a, QUEST, 30, 15_000); // a fall takes one to three seconds
        assert.equal(deaths(), 1, `HARNESS: ${deaths()} of them died, not one: nothing can be said about the first alone`);
        assert.ok(!early, `${QUEST} reads ${await stageNow(a, QUEST)} after one of the two werewolves (finding 1465)`);
        assert.equal(Number(await stageNow(a, QUEST)), 25);
        const count = String(await a.eval('window.omw.state.killCountOf||""'));
        assert.equal(count.toLowerCase(), `${WOLF}=1`, "A's own count (GetDeadCount)");
      });
      if (!first && deaths() !== 1) v.skip(14652, 'not one of them alone was dead before the second fight');
      else {
        await v.beat([14652], 'the second one', async () => {
          await fell(2);
          assert.ok(await stageWithin(a, QUEST, 30, STEP), `both are dead and ${QUEST} reads ${await stageNow(a, QUEST)}, not 30: the quest is stuck`);
          const d = await storedUntil(ctx, MARKED, (x) => storedSpells(x).includes(BLOOD));
          assert.ok(storedSpells(d).includes(BLOOD), `"${BLOOD}" is not among A's stored spells`);
        });
      }
      noDeath(ctx, a.name, 'in the Greathall');
    } finally { await stop(); }
    noLuaErrors(a);
  });
  ctx.log('PASS: the Skaal village was saved when both werewolves were dead, and not before');
}
