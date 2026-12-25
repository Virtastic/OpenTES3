// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2213: CORPRUS GIVES WHAT IT GIVES ONCE, AND LEAVES IT AFTER THE CURE (finding 1782, OT3-2955). One client, Seyda Neen.
// The disease adds 1 Strength and 1 Endurance and takes 1 of Intelligence, Willpower, Speed and Personality, and does so once more at each
// worsening, one a day. The cure gives back what it took and leaves the gain of the worsenings.
//   1. Before the disease; with it (+1); three days later (three worsenings: +4 and -4).
//   2. The server restarts, the page stays open and joins again: still +4. Before the fix +7: the restore laid the gain on once more.
//   3. The page is loaded anew: still +4.
//   4. The cure (what Divayth Fyr's potion ends with): +3 and nothing taken.
//   5. The page is loaded anew: still +3. Before the fix 0: the gain was in no record.
// NOT JUDGED: the disease never took hold, or three days did not make three worsenings.
// SEAMS (logged): learnspell: for catching it, rest:24 for a day (after 31 days, OT3-3462), Player->RemoveSpell for the potion.
// RETAIL DATA + managed peer + TEST_HOOKS. Engine and server with "CL (OT3-2955)", both steps. About 4 minutes after the boot, three boots.
// Unrun at commit. The disease is pinned to the retail record by server/test/s2213plan.test.ts.
import assert from 'node:assert/strict';
import { BOOT, FARGOTH, RETAIL, SEYDA, relog } from './_phase.mjs';
import { restartAndRejoin } from './_systems.mjs';
import { runLine, seam } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const CLAIMS = { 1782: 'Corprus gives its Strength once, over a lost line and a reload, and leaves it after the cure' };
export const DISEASE = 'corprus', GAINS = ['strength', 'endurance'], LOSES = ['intelligence', 'willpower', 'speed', 'personality'], DAYS = 3;

/** How far each attribute is from where it was, as text; '' when all gains are `up` and all losses `down`. */
export function off(before, now, up, down) {
  return [...GAINS.map((a) => [a, up]), ...LOSES.map((a) => [a, -down])]
    .filter(([a, want]) => now[a] - before[a] !== want).map(([a, want]) => `${a} ${now[a] - before[a]} instead of ${want}`).join(', ');
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    let c = null, before = null;
    const read = async () => {
      const now = {};
      for (const a of [...GAINS, ...LOSES]) {
        await c.eval('window.omw.state.attrOf = ""; 1');
        await c.cmd(`attrof:${a}`);
        await c.waitFor('String(window.omw.state.attrOf||"") !== ""', 15_000, `the ${a} was read`);
        const [base, damage, modifier] = String(await c.eval('window.omw.state.attrOf')).split('/').map(Number);
        now[a] = Math.round(base + modifier - damage);
      }
      return now;
    };
    /** Holds for five seconds within the time; else what was off last. */
    const settles = async (up, down, what, ms = 40_000) => {
      let last = '', since = 0;
      for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(1_000)) {
        last = off(before, await read(), up, down);
        if (last) since = 0;
        else if (!since) since = Date.now();
        else if (Date.now() - since >= 5_000) { ctx.log(`${what}: Strength and Endurance +${up}, the four others -${down}`); return; }
      }
      throw new Error(`${what}: ${last || 'it did not hold for 5 s'}`);
    };
    await v.need('Corprus, three days old', async () => {
      c = await ctx.launchClient('corprus', '', BOOT);
      await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'the simulator holds Seyda Neen');
      await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'the character has settled');
      // A new test world begins 31 days before the day DaysPassed counts from; until then it stays 1 and nothing worsens (OT3-3462, seen in s2061).
      seam(ctx, c, "a rest of 31 days: the new test world begins a month before the game's first day");
      await c.cmd('rest:744');
      await ctx.sleep(6_000);
      before = await read();
      ctx.log(`before: ${JSON.stringify(before)}`);
      assert.ok(Object.values(before).every((n) => n > DAYS + 1), 'an attribute is too low to lose four');
      await c.cmd(`learnspell:${DISEASE}`);
      await settles(1, 1, 'with the disease');
      for (let day = 1; day <= DAYS; day++) {
        await c.cmd('rest:24');
        await settles(1 + day, 1 + day, `day ${day}`);
      }
      seam(ctx, c, 'the disease came by learnspell:, the days by rest:24');
      await ctx.sleep(8_000); // the count reaches the record
    });
    await v.beat([1782], 'the same page after a lost line', async () => {
      await restartAndRejoin(ctx, [c]);
      await settles(DAYS + 1, DAYS + 1, 'after the server came back');
    });
    await v.need('a new page with the disease', async () => { c = await relog(ctx, c, 'corprus'); });
    await v.beat([1782], 'a new page with the disease', () => settles(DAYS + 1, DAYS + 1, 'after the reload'));
    await v.beat([1782], 'the cure', async () => {
      await runLine(ctx, c, FARGOTH.id, `Player->RemoveSpell "${DISEASE}"`);
      await settles(DAYS, 0, 'after the cure');
      await ctx.sleep(8_000);
    });
    await v.need('a new page after the cure', async () => { c = await relog(ctx, c, 'corprus'); });
    await v.beat([1782], 'a new page after the cure', () => settles(DAYS, 0, 'after the cure and a reload'));
  });
}
