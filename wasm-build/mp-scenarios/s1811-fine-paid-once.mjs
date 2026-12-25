// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1811: A FINE PAID IS PAID (finding 560). The bounty of a crime the thief's own client judges
// (theft, trespass) was sent with the login's base, so the paid fine { 0, base 0 } against a record of
// 35 was read as "no change": the gold was gone and the guard asked for it again.
//   * A, whose record is 0, becomes wanted for 35, then for 70 (two thefts): the record says 70, not 105;
//   * A talks to a guard and answers "Pay Gold.": 5, for A walks up to him and so turns in, or 1 when he came
//     to arrest A first (Morrowind.esm Greeting 0, class Guard; Alarmed picks the line; s1241): the bounty is 0 and still 0 ten seconds later, the
//     fine left the purse once, and the guard, spoken to again, offers no jail-or-resist menu.
// Then, last, so that they cannot spoil what is above (about four minutes more):
//   * 1534 (OT3-2864): wanted for 2000 and with the fine in the purse, A waits for a guard to come and ARREST them (s126), leaves
//     his window open for 130 s and pays: the bounty is 0 and still 0 ten seconds later, the gold left once. The server
//     used to give an arrest 120 s. NOT JUDGED when no guard came, the window closed, or he reached A again meanwhile: every time
//     he does, the server counts from there, and the old one would have taken this fine too.
//   * 1440 (OT3-2649): A talks to a guard and the line dies as A pays (s2175's dead line: every frame is swallowed, then
//     netdrop). Back again: the bounty is 0 and stays 0, the gold left once.
// RETAIL DATA + sim peer + TEST_HOOKS. The first part passed on 2e333f58; the two beats are unrun at commit time (node --check only).
import assert from 'node:assert/strict';
import { bot, choose, talkTo } from './_dialogue.mjs';
import { countOf, countUntil } from './_journey.mjs';
import { peerLines, rowOf, srvEvents } from './_phase.mjs';
import { verdicts } from './_verdicts.mjs';
import { PAY_INFOS, fineFor, payChoiceOf } from './s1241-bounty-relog-restart-fine.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 18 * 60_000;
export const serverRules = `
[content]
enforce = "off"
`;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const THEFT = 35;
export const JAIL = 2;
export const HUNTED = 2_000; // s126: over iCrimeThreshold (1000) a guard comes to arrest, under 5000 it is no death warrant
export const THINK_MS = 130_000, OLD_LIMIT_MS = 120_000;
export const CLAIMS = {
  560: 'two thefts add up once, and the fine paid is paid',
  1534: 'a fine paid after more than two minutes in the arrest window is paid',
  1440: 'a fine paid as the line died is paid',
};
/** Why the long arrest judges nothing, or null. `reached` = when a guard reached A (ms), `paidAt` = when A paid. */
export function longArrestUnjudged({ reached, paidAt }) {
  if (reached.length === 0) return 'the simulator did not say that a guard reached A: a conversation, not an arrest';
  const s = Math.round((paidAt - Math.max(...reached)) / 1000);
  return s * 1000 > OLD_LIMIT_MS ? null : `the guard reached A again ${s} s before the payment (${reached.length} times in all): the old server would have taken it too`;
}
/** The fine after it was paid. */
export function paidOnce({ bounty, purse, left, fine, refused }) {
  assert.equal(refused, 0, 'the server refused the paid fine (quest.crime_drop_refused)');
  assert.equal(bounty, '0', 'the paid bounty came back');
  assert.equal(left, purse - fine, `the fine of ${fine} did not leave the purse once`);
}

export default async function run(ctx) {
  const peer = ctx.startSimPeer('-2,-9');
  if (!peer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset)'); return; }
  const a = await ctx.launchClient('payer', '', BOOT);
  await a.dismissTour();
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'the peer holds the cell');
  const bounty = async () => String(await a.eval('window.omw.state.bounty||"0"'));
  const v = verdicts(ctx, CLAIMS);
  let rid = null;
  await v.play(async () => {
    await v.need('the fine paid once', () => first().catch((e) => { v.fail(560, String(e?.message ?? e).split('\n')[0]); throw e; }));
    async function first() {
      // The record this character logs in with is 0 (a doc with no bounty seeds 0 too), then two thefts.
      await a.cmd(`bounty:${THEFT}`);
      await a.waitFor(`window.omw.state.bounty === "${THEFT}"`, 30_000, 'wanted for the first theft');
      await ctx.sleep(2_500);
      await a.cmd(`bounty:${2 * THEFT}`);
      await ctx.sleep(4_000);
      assert.equal(await bounty(), String(2 * THEFT), 'two thefts of 35 are a bounty of 70 (finding 560: the first was counted twice)');

      const probe = JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"'));
      const posted = (r) => probe[r]?.guard && !probe[r].dead; // a guard of the town, not one of character creation
      rid = ['imperial guard', ...Object.keys(probe).filter((r) => !/^chargen/.test(r))].find(posted);
      assert.ok(rid, 'no living guard in -2,-9');
      await a.cmd(`mwscript:${rid}:Player->AddItem gold_001 500`);
      await ctx.sleep(2_000);
      const purse = await countOf(a, 'gold_001');
      const greet = await talkTo(ctx, a, rid); // he walks his round: talkTo goes after him
      const pay = payChoiceOf(greet.choices);
      assert.ok(pay != null, `no "Pay Gold." in the greeting (choices ${JSON.stringify(greet.choices)}, purse ${purse})`);
      await choose(a, pay, { expectInfo: PAY_INFOS });
      await a.waitFor('window.omw.state.bounty === "0"', 30_000, 'the fine clears the bounty');
      await ctx.sleep(10_000);
      assert.equal(await bounty(), '0', 'the paid bounty came back from the server (finding 560)');
      const fine = fineFor(2 * THEFT, pay);
      assert.equal(await countOf(a, 'gold_001'), purse - fine, `the fine of ${fine} left the purse once`);
      await bot(a, 'bye', { allowFail: true });
      await ctx.sleep(2_000);
      const again = await talkTo(ctx, a, rid);
      assert.ok(!(Array.isArray(again.choices) && again.choices.includes(JAIL)), `the guard still arrests after the fine (choices ${JSON.stringify(again.choices)})`);
      assert.deepEqual(a.luaErrors(), [], 'no Lua error along the way');
      v.ok(560, `one fine of ${fine} (choice ${pay}) clears two thefts`);
      await bot(a, 'bye', { allowFail: true });
    }
    const since = (event, t) => srvEvents(ctx, event, 1e9).filter((e) => Date.parse(e.ts) >= t);
    /** Ten seconds after the payment (a refusal is back by then). */
    const after = async (from, purse, fine) => {
      await a.waitFor('window.omw.state.bounty === "0"', 30_000, 'the fine clears the bounty').catch(() => {});
      await ctx.sleep(10_000);
      const seen = { bounty: await bounty(), purse, left: await countOf(a, 'gold_001'), fine, refused: since('quest.crime_drop_refused', from).length };
      ctx.log(`  ten seconds after the payment: ${JSON.stringify(seen)}`);
      paidOnce(seen);
    };
    /** Wanted for `n`, and the server has it. */
    const wanted = async (n) => {
      await a.cmd(`bounty:${n}`);
      await a.waitFor(`window.omw.state.bounty === "${n}"`, 30_000, `wanted for ${n}`);
      await ctx.sleep(4_000);
    };
    const had = await countOf(a, 'gold_001');
    ctx.log('SEAM: 5000 gold for the two fines');
    await a.cmd(`mwscript:${rid}:Player->AddItem gold_001 5000`);
    const rich = await countUntil(ctx, a, 'gold_001', (n) => n >= had + 5_000, 20_000);

    // ---- 1534: an arrest, and a long think
    const arrivals = () => peerLines(ctx).filter((l) => /\[mp\] arrest: .* reached avatar/.test(l)).length;
    const reached = []; // when a guard reached A, as the simulator's own lines came in
    let open = false, count = 0;
    const look = () => { const n = arrivals(); if (n > count) reached.push(Date.now()); count = n; };
    try {
      const g = await rowOf(a, rid);
      ctx.log('SEAM: snapto beside the guard');
      await a.cmd(`snapto:${Math.round(g.x + 120)},${Math.round(g.y)},${Math.round(g.z + 8)}`);
      await ctx.sleep(3_000);
      count = arrivals();
      await a.cmd(`bounty:${HUNTED}`);
      await a.waitFor('String(window.omw.state.uiMode||"") === "Dialogue"', 150_000, 'a guard comes to arrest A');
      open = true;
      look();
    } catch (e) { v.skip(1534, `nobody arrested A: ${String(e?.message ?? e).split('\n')[0]}`); }
    if (open) {
      const menu = await bot(a, 'topics', { what: 'the arrest window' }), pay = payChoiceOf(menu.choices);
      ctx.log(`arrested (choices ${JSON.stringify(menu.choices)}): A thinks it over for ${THINK_MS / 1000} s`);
      let closed = false;
      for (const end = Date.now() + THINK_MS; Date.now() < end && !closed; await ctx.sleep(1_000)) {
        look();
        closed = String(await a.eval('window.omw.state.uiMode||""')) !== 'Dialogue';
      }
      if (closed || pay == null) v.skip(1534, closed ? 'the window closed by itself' : 'no "Pay Gold." in the arrest');
      else {
        const paidAt = Date.now();
        const why = longArrestUnjudged({ reached, paidAt });
        const judge = async () => {
          await choose(a, pay, { expectInfo: PAY_INFOS });
          await after(paidAt, rich, fineFor(HUNTED, pay));
        };
        if (!why) await v.beat([1534], `paid ${THINK_MS / 1000} s after the arrest`, judge);
        else try { await judge(); v.skip(1534, why); } catch (e) { v.fail(1534, String(e?.message ?? e).split('\n')[0]); }
      }
    }
    await bot(a, 'bye', { allowFail: true });

    // ---- 1440: the line dies as A pays
    const dead = async () => { // returns why nothing can be judged, or null
      if (await bounty() !== '0') { ctx.log('SEAM: bounty:0, the fine above was not taken'); await a.cmd('bounty:0'); await ctx.sleep(3_000); }
      await wanted(THEFT);
      const purse = await countOf(a, 'gold_001');
      const menu = await talkTo(ctx, a, rid), pay = payChoiceOf(menu.choices);
      if (pay == null) return `no "Pay Gold." in the greeting (choices ${JSON.stringify(menu.choices)}, purse ${purse})`;
      const id = Number(await a.eval('window.omw.state.playerId')), at = Date.now();
      await a.eval('(function(){var s=window.__s1811={mute:true,lost:0},o=WebSocket.prototype.send;WebSocket.prototype.send=function(d){if(s.mute){s.lost++;return;}return o.call(this,d);};return 1;})()');
      ctx.log('the line is dead: nothing A does reaches the server');
      await choose(a, pay, { expectInfo: PAY_INFOS });
      await a.waitFor('window.omw.state.bounty === "0"', 15_000, 'A has paid');
      await ctx.sleep(1_000);
      const lost = Number(await a.eval('window.__s1811.lost'));
      await a.eval('window.__s1811.mute = false; 1');
      await a.cmd('netdrop');
      await a.waitFor(`window.omw.state.state === "Joined" && Number(window.omw.state.playerId||0) > 0 && Number(window.omw.state.playerId) !== ${id}`, 90_000, 'A is back in the world on a new session');
      ctx.log(`the line is back (${await a.eval('window.omw.state.authPath')}); ${lost} frames were lost`);
      if (lost === 0) return 'no frame was lost: the line was not dead';
      await after(at, purse, fineFor(THEFT, pay));
      return null;
    };
    try {
      const why = await dead();
      if (why) v.skip(1440, why); else v.ok(1440, 'paid on a dead line');
    } catch (e) { v.fail(1440, String(e?.message ?? e).split('\n')[0]); }
    assert.deepEqual(a.luaErrors(), [], 'no Lua error along the way');
  });
}
