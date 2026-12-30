// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2443: THE PAGE GOES AWAY IN THE MOMENT SOMETHING IS PAID FOR (OT3-1063 finding 2667, OT3-3638). Many lines of talk take a payment and write
// no journal stage; what was paid for is a number a script keeps. Savile Imayn sells six slaves that way, 1000 gold each: one player, six
// sales, and the browser is killed once after each answer, a little later every time (CUTS_MS). About 14 minutes (a guess).
//   VERDICT 26671  NOTHING PAID FOR NOTHING: after every one of the six, the character's record on the server holds at least as many sales as
//                  payments, and as many slaves who know their owner; and the pack in the game after the login agrees with it.
// The six are added up, never one by one, so nothing depends on which sale a cut fell into. Where a sale stands without its payment the run says
// so with the numbers and judges nothing: the mend leaves a few frames.
// NOT JUDGED (the run fails): not one of the six went through although the last cut leaves the page a whole second, or Savile did not ask.
// A PASS COUNTS ONLY BESIDE A RUN WITHOUT THE MEND: the same cuts once on an engine image without OT3-3638, where at least one of the six has to
// come apart. If none does, no cut fell into the moment, and CUTS_MS has to be set by what the run says for each cut.
// The login puts a slave right by the seller's word (stuckrepair.ts, finding 640), so only the record as the page went can show one who does not know.
// SEAMS (logged): the gold by mwscript: (not earned). The answer itself is sent without waiting for its report (bot:choice:1).
// IMAGES: an engine image with OT3-3638 (client Lua). RETAIL DATA + managed peer + TEST_HOOKS. Pinned to the retail master by
// server/test/s2443plan.test.ts. Unrun at commit time.
import assert from 'node:assert/strict';
import { goldOf } from './_dialogue.mjs';
import { hasExpr, joinFresh } from './_journey.mjs';
import { BOOT, RETAIL, standingExpr } from './_phase.mjs';
import { recordUntil } from './_systems.mjs';
import { MARK, converse, seam } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;
export const MARKET = '15,5', SELLER = 'savile imayn', PRICE = 1000;
export const SLAVES = ['ciralinde', 'davina', 'jadier mannick', 'manilian scerius', 'menelras', "s'bakha"];
export const INFO = { offer: ['536523139115938165', '253158668146226794'], bought: '100781054114564566' };
/** From the answer to the end of the browser. The last one leaves every beat of the page its time. */
export const CUTS_MS = [80, 180, 300, 450, 700, 1_500];
const MARKED = 2443, PURSE = PRICE * SLAVES.length;

/** (pure) What a stored character says of the six sales. */
export function sums(doc, start = PURSE) {
  const vars = Object.values(doc?.memberVars ?? {}).flatMap((cell) => Object.values(cell)).flatMap((ref) => Object.entries(ref));
  const gold = (doc?.inventory ?? []).filter((i) => String(i.id).toLowerCase() === 'gold_001').reduce((n, i) => n + i.n, 0);
  const isSale = (k) => SLAVES.some((s) => k.toLowerCase() === `${s.split(' ')[0].replace(/'/g, '')}bought`);
  return { paid: (start - gold) / PRICE, sold: vars.filter(([k, n]) => isSale(k) && n === 1).length, owned: vars.filter(([k, n]) => k.toLowerCase() === 'slavestatus' && n === 2).length };
}
/** (pure) What was paid for nothing, or null. */
export function apart(s) {
  return s.paid > s.sold || s.paid > s.owned ? `${s.paid} paid, ${s.sold} sold, ${s.owned} slaves who know it` : null;
}
/** (pure) The other way round: told apart from a payment, not judged. */
export const ahead = (s) => !apart(s) && (s.sold > s.paid || s.owned > s.paid);
/** The record once it has stood still for two looks (the write-behind lags some seconds), or after 20 s. */
async function atRest(ctx) {
  let d = await recordUntil(ctx, MARKED, (x) => !!x, 30_000), same = 0;
  assert.ok(d, 'NOT JUDGED: no record of the character');
  for (const until = Date.now() + 20_000; same < 2 && Date.now() < until;) {
    await ctx.sleep(3_000);
    const next = await recordUntil(ctx, MARKED, (x) => !!x, 10_000);
    same = next && JSON.stringify(sums(next)) === JSON.stringify(sums(d)) ? same + 1 : 0;
    d = next ?? d;
  }
  return sums(d);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(MARKET)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, { 26671: 'a page killed in the moment of a payment leaves both halves of it, or neither (finding 2667)' });
  const boot = { ...BOOT, startCell: MARKET };
  await v.play(async () => {
    let a = await ctx.launchClient('paid', '', boot);
    await v.need('a buyer with the gold for all six', async () => {
      await a.waitFor('window.omw.state.journalSynced === "true"', 60_000, 'journal synced');
      await a.waitFor(standingExpr(SELLER), 180_000, `A sees ${SELLER}`);
      await a.cmd(`gvar:${MARK}:${MARKED}`);
      await a.waitFor(hasExpr('globalVars', MARK, MARKED), 30_000, 'the character is marked');
      const more = PURSE - (await goldOf(a));
      assert.ok(more > 0, `NOT JUDGED: the character already has ${PURSE - more} gold`);
      seam(ctx, a, `${more} gold by Player->AddItem`);
      await a.cmd(`mwscript:${SELLER}:Player->AddItem gold_001 ${more}`);
      for (const until = Date.now() + 30_000; (await goldOf(a)) !== PURSE && Date.now() < until;) await ctx.sleep(500);
      assert.equal(await goldOf(a), PURSE, 'the gold in the pack');
      const first = await recordUntil(ctx, MARKED, (d) => !!d && sums(d).paid === 0, 30_000);
      assert.ok(first, 'NOT JUDGED: no record of the character');
      assert.deepEqual(sums(first), { paid: 0, sold: 0, owned: 0 }, 'the record before the first sale');
    });
    let last;
    for (const [i, slave] of SLAVES.entries()) {
      const cut = CUTS_MS[i];
      await v.need(`the offer of ${slave}`, () => converse(ctx, a, SELLER, [{ topic: slave, expectInfo: INFO.offer }], { keepOpen: true }));
      await a.cmd('bot:choice:1');
      await ctx.sleep(cut);
      await a.close();
      last = await atRest(ctx);
      ctx.log(`  ${slave}, cut after ${cut} ms: ${JSON.stringify(last)}`);
      a = await joinFresh(ctx, 'paid', boot);
      await a.waitFor(standingExpr(SELLER), 180_000, `A sees ${SELLER} again`);
      const now = await atRest(ctx), held = await goldOf(a);
      await v.beat([26671], `${slave}, cut after ${cut} ms`, () => {
        assert.equal(apart(last), null, `the record as the page went: ${apart(last)}`);
        assert.equal(apart(now), null, `the record after the login: ${apart(now)}`);
        assert.equal(held, PURSE - now.paid * PRICE, 'the gold in the pack after the login');
      });
      if (ahead(last)) v.skip(26671, `${slave}: a sale without its payment, ${JSON.stringify(last)}`);
    }
    if (last.sold === 0) v.fail(26671, 'NOT JUDGED: not one of the six sales went through');
    const errs = a.luaErrors();
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  });
}
