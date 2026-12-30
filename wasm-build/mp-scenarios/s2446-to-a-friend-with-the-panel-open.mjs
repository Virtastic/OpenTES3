// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2446: WHOEVER ARRIVES WITH THE SOCIAL PANEL OPEN HAS ARRIVED (OT3-1063 finding 2664, OT3-3634). Two clients, about 8 minutes (a guess).
// Toris Saren's script notes the crime level at the player's arrival (cl1) and compares it at his death; it returns while a menu is open.
// A has a bounty of 50. B stands in Saren Manor and invites A, who presses Accept in the open panel and closes it in the manor.
//   VERDICT 26641  after the panel is closed the script has noted A's 50.
// RED WITHOUT THE MEND: it stays 0, and a death nobody saw would be written as one that was reported.
// NOT JUDGED (the run fails): the panel was not open on arrival, the script had noted the bounty while it was, or A's page does not run it.
// Nobody is killed: both endings of the writ hang on this one number (pinned by the plan test).
// SEAMS (logged): the friendship by social:, the bounty by bounty:, B's way to the manor by mwscript:. A's click on the card is real.
// IMAGES: an engine with OT3-3634. RETAIL DATA + managed peer + TEST_HOOKS. Pinned by server/test/s2446plan.test.ts. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, acctName, standingExpr } from './_phase.mjs';
import { befriend } from './_social.mjs';
import { bountyOf } from './_systems.mjs';
import { localsOf } from './_mwread.mjs';
import { scriptMove } from './_contract.mjs';
import { pair, seam } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';
import { CELL, ENO, MANOR, TORIS } from './s1421-writ-party-behind.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 18 * 60_000;
export { CELL, ENO, MANOR, TORIS };
export const BOUNTY = 50, SCRIPT = 'bill_mt_writsaren';
/** What the engine logs once, when a page runs the script of somebody the simulator moves. */
const RUNS = new RegExp(`puppet local script runs here: .*${SCRIPT}`, 'i');
const STEP = 30_000;
const SHOWN = `document.getElementById('omw-social').classList.contains('show')`, MODE = `String(window.omw.state.uiMode||'none')`;

/** (pure) Why the arrival behind the open panel cannot be judged, or null. */
export const unfit = (shown, mode, cl1) => !shown || mode === 'none' ? `no menu was open (panel ${shown}, mode ${mode})`
  : cl1 !== 0 ? `the script had ${cl1} while the panel was open` : null;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-12')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, { 26641: 'an arrival with the Social panel open is told to the scripts when it is closed (finding 2664)' });
  await v.play(async () => {
    const { a, b } = await pair(ctx, 'pnl', CELL);
    const cl1 = async () => {
      const l = await localsOf(a, TORIS);
      assert.ok(l.present && l.scripted && typeof l.vars.cl1 === 'number', `NOT JUDGED: ${TORIS}'s script cannot be read on A's page: ${JSON.stringify(l)}`);
      return l.vars.cl1;
    };
    await v.need('friends, a bounty, and B in the manor', async () => {
      seam(ctx, a, `the friendship by social:, a bounty of ${BOUNTY} by bounty:`);
      await befriend(b, a, acctName(ctx, 'pnl-b'), acctName(ctx, 'pnl-a'), STEP);
      await a.cmd(`bounty:${BOUNTY}`);
      for (const until = Date.now() + STEP; (await bountyOf(a)) !== BOUNTY && Date.now() < until;) await ctx.sleep(500);
      assert.equal(await bountyOf(a), BOUNTY, "A's bounty");
      await b.waitFor(standingExpr(ENO), 180_000, `B sees ${ENO}`);
      seam(ctx, b, MANOR.line);
      await scriptMove(ctx, b, ENO, MANOR.line, MANOR.re, 'placed in Saren Manor');
      await b.waitFor(standingExpr(TORIS), 120_000, `B sees ${TORIS}`);
    });
    await v.need('A accepts in the panel and arrives with it open', async () => {
      const acct = JSON.parse(await b.eval("window.omw.state.friends||'[]'"))[0].acct;
      await b.cmd(`social:InviteSend:${acct}`);
      await a.waitFor(`JSON.parse(window.omw.state.invites||'[]').length > 0`, STEP, "B's invitation reaches A");
      await a.cmd('openui:social');
      await a.waitFor(`${SHOWN} && ${MODE} !== 'none'`, STEP, 'the panel is open and the engine in a menu');
      await a.eval(`(function(){ var t = document.querySelector('#omw-social [data-t="friends"]'); if (t) t.click(); return !!t; })()`);
      // The one card with two buttons, accept and decline: a friend request has three, and there is none here.
      const card = `Array.from(document.querySelectorAll('#omw-social .card')).filter(function(c){ return c.querySelectorAll('.btn').length === 2 && c.querySelector('.btn.pri:not([disabled])'); })[0]`;
      await a.waitFor(`!!(${card})`, STEP, "the invitation's card is in the panel");
      await a.eval(`window.omw.state.socialResult = ''; (${card}).querySelector('.btn.pri').click(); 'clicked'`);
      await a.waitFor(`${MANOR.re}.test(String(window.omw.state.cell||""))`, 120_000, 'A is in the manor')
        .catch(async (e) => { throw new Error(`${e.message}; the server's answer: ${await a.eval("String(window.omw.state.socialResult||'none')")}`); });
      const menu = async () => [(await a.eval(SHOWN)) === true, String(await a.eval(MODE))];
      const first = await menu();
      await a.waitFor(standingExpr(TORIS), 120_000, `A sees ${TORIS}`);
      for (const until = Date.now() + 20_000; a.logMatches(RUNS).length === 0 && Date.now() < until;) await ctx.sleep(500);
      assert.ok(a.logMatches(RUNS).length > 0, `NOT JUDGED: A's page does not run ${SCRIPT}`);
      await ctx.sleep(3_000);
      const noted = await cl1(), last = await menu(), why = unfit(...first, 0) ?? unfit(...last, noted);
      ctx.log(`  the menu on arrival ${first}, before it is closed ${last}, cl1 ${noted}`);
      assert.equal(why, null, `NOT JUDGED: ${why}`);
    });
    const after = await v.need('the panel closed in the manor', async () => {
      await a.cmd('openui:social');
      await a.waitFor(`!${SHOWN} && ${MODE} === 'none'`, STEP, 'the panel is closed');
      await ctx.sleep(3_000);
      assert.equal(await bountyOf(a), BOUNTY, "A's bounty changed on the way");
      return cl1();
    });
    await v.beat([26641], 'what the script noted', async () => assert.equal(after, BOUNTY, 'the crime level at the arrival'));
    const errs = a.luaErrors().concat(b.luaErrors());
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  });
}
