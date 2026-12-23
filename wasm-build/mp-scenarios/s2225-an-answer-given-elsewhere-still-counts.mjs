// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2225 (finding 2111, OT3-3235): AN ANSWER GIVEN ELSEWHERE STILL COUNTS. Online the world goes on behind a question. Whoever is killed
// or moved with one open answers it where the script that asked does not run. The next box with a button wiped the answer out, and
// the object that had asked said nothing more until the page was loaded anew.
//   1. The altar of Fort Frostmoth asks for its donation (script shrineImperial: QuestionState 10).
//   2. The player is moved to Arrille's Tradehouse by a script line. The question must still be open there, else NOT JUDGED.
//   3. Yes. Then a box with one button by somebody else is opened and closed: this is what took the answer away.
//   4. Back in the shrine the altar goes on: "What blessing do you ask for?" (VERDICT 2111). On an engine without the mend it stands at
//      10 and stays silent, at every click too.
//   5. After the blessing it asks a next time, as ever.
// The hooks: mwscript: (PositionCell and the box of somebody else), activate:, give:, bot:msgbox (presses a button as a click does),
// lscript: (reads the altar's locals). RETAIL DATA, managed peer, TEST_HOOKS. Written, not run (2026-12-23).
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { bot } from './_dialogue.mjs';
import { seam } from './_contract.mjs';
import { STEP, countOf, countUntil, poseOf } from './_journey.mjs';
import { localsOf } from './_mwread.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 12 * 60_000;
export const SHRINE = 'Fort Frostmoth, Imperial Cult Shrine', ALTAR = 'furn_imp_altar_cure_01';
export const AWAY = "Seyda Neen, Arrille's Tradehouse", HOST = 'arrille', SPOT = '-257 -100 135 0';
const ASK = /donation of/i, BLESSING = /what blessing/i, OTHER = 'A box of somebody else.';

const boxOf = (c) => bot(c, 'msgbox', { what: 'the message box on screen' });
const said = (r) => (r?.msgbox ? `${JSON.stringify(r.msgboxText)} ${JSON.stringify(r.msgboxButtons)}` : 'no box');
/** Waits for a box whose text matches, or for none (null). The box, or null. */
async function waitBox(ctx, c, re, ms = 15_000) {
  let r = null;
  for (const until = Date.now() + ms; Date.now() < until;) {
    r = await boxOf(c);
    if (re ? r.msgbox && re.test(r.msgboxText) : !r.msgbox) return r;
    await ctx.sleep(500);
  }
  ctx.log(`waited for ${re ?? 'no box'}; on screen: ${said(r)}`);
  return null;
}
async function press(c, caption) {
  const r = await boxOf(c), n = r.msgbox ? r.msgboxButtons.findIndex((b) => b.toLowerCase() === caption.toLowerCase()) : -1;
  assert.ok(n >= 0, `no "${caption}" button: on screen ${said(r)}`);
  await bot(c, `msgbox:${n}`, { what: `the "${caption}" button` });
}
async function asks(ctx, c) {
  for (let i = 0; i < 3; i++) {
    await c.cmd(`activate:${ALTAR}`);
    if (await waitBox(ctx, c, ASK)) return true;
  }
  return false;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-21,23')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, { 2111: 'an answer given elsewhere reaches the script that asked' });
  await v.play(async () => {
    const c = await ctx.launchClient('answer', '', { ...BOOT, startCell: SHRINE });
    const cellIs = (name, what) => c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(name.toLowerCase())}`, 60_000, what);
    const altar = async (when) => {
      const l = await localsOf(c, ALTAR).catch((e) => ({ error: String(e?.message ?? e) }));
      ctx.log(`the altar ${when}: ${l?.present ? `QuestionState ${l.vars?.questionstate}, ${l.d} units away` : `not read (${JSON.stringify(l)?.slice(0, 160)})`}`);
      return l;
    };
    let at;
    await v.need('the altar asks for its donation', async () => {
      await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, 'the character is settled');
      await c.dismissTour(5_000);
      await cellIs(SHRINE, 'in the shrine');
      if (await countOf(c, 'gold_001') < 25) {
        seam(ctx, c, '100 gold for the donation');
        await c.cmd('give:gold_100');
        assert.ok(await countUntil(ctx, c, 'gold_001', (n) => n >= 25, 20_000) >= 25, 'no gold for the donation');
      }
      assert.ok(await asks(ctx, c), 'the altar never asked');
      at = await poseOf(c);
      assert.ok([at?.x, at?.y, at?.z].every(Number.isFinite), `no place to come back to: ${JSON.stringify(at)}`);
      assert.equal((await altar('with its question open')).vars?.questionstate, 10);
    });
    await v.need('moved away with the question open', async () => {
      seam(ctx, c, `to ${AWAY} by a script line, as a death or a friend's summons moves a player`);
      await c.cmd(`mwscript:${ALTAR}:Player->PositionCell ${SPOT} "${AWAY}"`);
      await cellIs(AWAY, 'in the tradehouse');
      const r = await boxOf(c);
      assert.ok(r.msgbox && ASK.test(r.msgboxText), `the question did not stay open: ${said(r)}`);
      ctx.log(`still open in the tradehouse: ${said(r)}`);
    });
    await v.need('Yes, and a box of somebody else after it', async () => {
      await press(c, 'Yes');
      assert.ok(await waitBox(ctx, c, null), 'the question stayed after Yes');
      ctx.log('Yes was pressed in the tradehouse; the altar\'s script does not run here');
      await c.cmd(`mwscript:${HOST}:MessageBox "${OTHER}" "Ok"`);
      assert.ok(await waitBox(ctx, c, /somebody else/i, STEP), 'the other box never came: nothing took the answer away');
      await press(c, 'Ok');
      assert.ok(await waitBox(ctx, c, null), 'the other box stayed');
      await ctx.sleep(1_000);
    });
    await v.need('back at the altar', async () => {
      await c.cmd(`mwscript:${HOST}:Player->PositionCell ${Math.round(at.x)} ${Math.round(at.y)} ${Math.round(at.z)} 0 "${SHRINE}"`);
      await cellIs(SHRINE, 'back in the shrine');
      for (let i = 0; !(await altar('on the way back'))?.present; i++) { assert.ok(i < 10, 'the altar was never loaded: its silence would say nothing'); await ctx.sleep(2_000); }
    });
    const went = await v.beat([2111], 'the altar goes on with the answer it was given', async () => {
      const r = await waitBox(ctx, c, BLESSING, 20_000), l = await altar('after the way back');
      if (r) return;
      const again = await asks(ctx, c);
      assert.fail(`it stands at QuestionState ${l.vars?.questionstate} and ${again ? 'asks from the beginning' : 'says nothing, not at three clicks either'}`);
    });
    if (!went) return;
    await v.beat([2111], 'and asks the next time as ever', async () => {
      await press(c, 'Cure Disease');
      assert.ok(await waitBox(ctx, c, /not afflicted/i), 'no word on the disease the player does not have');
      await press(c, 'Ok');
      assert.ok(await waitBox(ctx, c, null), 'the last box stayed');
      assert.ok(await asks(ctx, c), 'the altar asks no more');
      await press(c, 'No');
      assert.equal(c.luaErrors().length, 0, `Lua errors: ${c.luaErrors().slice(0, 3).join(' | ')}`);
    });
  });
}
