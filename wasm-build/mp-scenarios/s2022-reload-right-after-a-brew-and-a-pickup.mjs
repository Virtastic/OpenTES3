// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2022: A RELOAD RIGHT AFTER A BREW AND A PICKUP, AND A PERSUASION BOX WHOSE SPEAKER DIES (OT3-2415, OT3-2449, OT3-2423);
// A POTION STRONGER THAN ANY SPELL AND A GIFT THAT COMES AS THE PAGE GOES (OT3-2158, OT3-2482).
// One player in Arrille's Tradehouse, one verdict line for each finding (_verdicts.mjs). About 10 minutes (cap 18),
// three reloads, five when the first two have to be tried again.
//
//   913 A potion is brewed in the Alchemy window and the page is gone before the server has named it. After the reload the
//       character has the potion and used one of each ingredient, or neither. Then a brew nobody disturbs, still there after
//       the next reload. Old build: bread and crab meat are gone and there is no potion.
//   915 A cuirass that lies in the tradehouse is picked up and the page is gone before the answer. After the reload it is in
//       the pack, or it can be picked up again. Old build: it is in no pack and can never be taken again.
//   1120 With a master's mortar and Alchemy 100 a Light potion is over 200 points (a made spell may have 100). It is there after
//       the next reload. Old build: refused by the server, gone.
//   735 The server gives A one thing, and the page is gone as it arrives, before it has said what is in the pack. After the reload
//       A has it, once. Old build: it was noted as given and never came. The gift is a staff gift: the quest item off a body, a
//       helper's gold and a plugin's reward go through the same function (owedgives.ts giveItem); those are NOT played here.
//   914 The Persuasion box is open and the speaker dies. The conversation closes and the box with it.
//       Old build: the box stays up in the middle of play.
//
// THE MOMENT: every message takes 300 ms each way (OMWMP_NET_DELAY_MS). The socket's send() is wrapped: LEAVE_MS after the
// frame that asks went out, the page reloads itself. The server has the ask by then (300) and the page has no answer (600).
// A reload that came later than that (a busy page) is NOT JUDGED and tried once more. For 735 the page reloads itself when the
// frame with the gift has come in.
// SEAMS (logged): ingredients, mortar and Alchemy 100 are given; the Alchemy window is opened by its mode, not by the
// mortar, and filled through its own list and Create button (bot:brew); takeref: is the hand's activation; the speaker is
// killed by one blow of A's through the sim peer (hitn:), where the finding's story has a friend do it.
// NOT PLAYED: enchanting, a trader's work, a server killed in that moment (pickupdrop915.test.ts), a guard's arrest.
// NEEDS: retail Morrowind.esm, the managed peer, TEST_HOOKS=1, an engine with this commit (bot:brew, persuade, question).
// Pinned by server/test/s2022plan.test.ts. Unrun at commit time.
import assert from 'node:assert/strict';
import { STEP, LONG, countOf, countUntil, give } from './_journey.mjs';
import { BOOT, RETAIL, SEYDA, acctName, deadOrGoneExpr, ownerToken, srvEvents, staffCommand, standingExpr } from './_phase.mjs';
import { noLuaErrors } from './_solstheim.mjs';
import { seam } from './_trib.mjs';
import { bot, talkTo } from './_dialogue.mjs';
import { verdicts } from './_verdicts.mjs';

export const RTT_MS = 600, LEAVE_MS = 420, TOO_LATE_MS = 560;
export const managedPeer = true;
export const serverEnv = { OMWMP_NET_DELAY_MS: String(RTT_MS) };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 18 * 60_000; // counted from run(): one boot, up to five reloads

export const CLAIMS = {
  913: 'a reload right after a brew leaves the potion and its price, or neither',
  914: 'the Persuasion box goes with the conversation when the speaker dies',
  915: 'an item picked up right before a reload is in the pack or still there to take',
  735: 'a gift that arrives as the page goes is in the pack afterwards, once',
  1120: 'a potion stronger than any made spell is kept',
};
export const CELL = "Seyda Neen, Arrille's Tradehouse";
export const MORTAR = 'apparatus_a_mortar_01', HERBS = ['ingred_bread_01', 'ingred_crab_meat_01'], POTION = 'Restore Fatigue';
/** Their only shared effect is Light, the cheapest there is. */
export const STRONG = { mortar: 'apparatus_m_mortar_01', herbs: ['ingred_black_anther_01', 'ingred_red_lichen_01'], potion: 'Light' };
export const GIFT = 'ingred_diamond_01';
/** Lie there, owned by nobody. The second is for a first try that came too late. */
export const LYING = ['newtscale_cuirass', 'steel dagger of swiftblade'];
export const SPEAKER = 'tolvise othralen';

/** Runs in the page: `ms` after a frame named `name` went out, reload. Event frames (NetManager::sendEvent): u16 type,
 *  u32 seq, u8 length, name. What it did stays in sessionStorage for the next page. */
export function leaveAfter(w, name, ms) {
  w.__s2022 = 1;
  w.sessionStorage.removeItem('s2022');
  const send = w.WebSocket.prototype.send;
  let armed = true;
  w.WebSocket.prototype.send = function (d) {
    const r = send.call(this, d);
    if (!armed || typeof d === 'string') return r;
    const u = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
    if (u.length < 7 || String.fromCharCode(...u.slice(7, 7 + u[6])) !== name) return r;
    armed = false;
    const t0 = w.performance.now();
    w.setTimeout(() => {
      w.sessionStorage.setItem('s2022', JSON.stringify({ name, after: Math.round(w.performance.now() - t0) }));
      w.__omwAllowLeave = true;
      w.location.reload();
    }, ms);
    return r;
  };
  return 1;
}

/** Runs in the page: when a frame named `name` has come in, reload. The socket is the one the page sends on next. */
export function leaveOnArrival(w, name) {
  w.sessionStorage.removeItem('s2022');
  const want = [name.length, ...Array.from(name, (ch) => ch.charCodeAt(0))], send = w.WebSocket.prototype.send;
  let heard = null, armed = true;
  w.WebSocket.prototype.send = function (d) {
    if (this !== heard) {
      heard = this;
      this.addEventListener('message', (ev) => {
        if (!armed || !(ev.data instanceof ArrayBuffer)) return;
        const u = new Uint8Array(ev.data);
        if (!want.every((x, i) => u[6 + i] === x)) return;
        armed = false;
        w.sessionStorage.setItem('s2022', JSON.stringify({ name, after: 0 }));
        w.__omwAllowLeave = true;
        w.location.reload();
      });
    }
    return send.call(this, d);
  };
  return 1;
}

const named = async (c, name) => {
  await c.eval("window.omw.state.countName = null; 'cleared';");
  await c.cmd(`countname:${name}`);
  await c.waitFor("typeof window.omw.state.countName === 'string'", STEP, `the count of "${name}"`);
  return Number(await c.eval('window.omw.state.countName'));
};
const packOf = async (c) => ({ herbs: [await countOf(c, HERBS[0]), await countOf(c, HERBS[1])], potions: await named(c, POTION) });
/** What is wrong with a pack after one brew that may or may not have happened; '' = nothing. */
export function brewWrong(was, now) {
  const used = HERBS.map((_, i) => was.herbs[i] - now.herbs[i]), made = now.potions - was.potions;
  return used[0] === used[1] && used[0] === made && (made === 0 || made === 1) ? '' : `used ${used.join(' and ')} of the ingredients, ${made} potion(s) made`;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS);
  let a;

  /** Arms the page, lets `act` happen and waits until the page that left is back in the world: how long after `event` it left. */
  const cut = async (arm, act, event) => {
    noLuaErrors(a);
    // Asked while its document is replaced, a page may never answer (mp-harness.mjs handle.reload): the command is not
    // waited for, and nothing is asked before the new page's load event.
    let loaded = false;
    const off = a.onCdp('Page.loadEventFired', () => { loaded = true; });
    try {
      await a.eval(arm);
      await act();
      for (const by = Date.now() + LONG; Date.now() < by && !loaded;) await ctx.sleep(500);
    } finally { off(); }
    if (!loaded) throw new Error(`the page did not reload: it never saw its ${event}`);
    await a.waitFor('window.omw.state.state === "Joined" && String(window.omw.state.baselineReady||"") === "1" && window.omw.state.journalSynced === "true"', 300_000, 'A is back after the reload');
    const { after } = JSON.parse(await a.eval("sessionStorage.getItem('s2022')"));
    ctx.log(`the page left ${after} ms after ${event}`);
    await ctx.sleep(12_000); // whatever is still replayed or held back is through
    return after;
  };
  /** Sends `cmd`; the page leaves LEAVE_MS after it asked for `event`. Did it leave in time? */
  const cutBy = async (cmd, event) => await cut(`(${leaveAfter})(window, ${JSON.stringify(event)}, ${LEAVE_MS})`,
    () => { a.cmd(cmd).catch(() => {}); }, event) < TOO_LATE_MS;

  await v.play(async () => {
    await v.need('A in the tradehouse, with a mortar and the ingredients', async () => {
      a = await ctx.launchClient('brew', '', { ...BOOT, startCell: CELL });
      await a.waitFor('String(window.omw.state.baselineReady||"") === "1" && window.omw.state.journalSynced === "true"', 300_000, 'A settled');
      await a.waitFor(standingExpr(SPEAKER), 180_000, `A sees ${SPEAKER}`);
      seam(ctx, a, 'a mortar, three of each ingredient and Alchemy 100 (no brew fails)');
      await a.cmd('setskill:alchemy:100');
      await give(ctx, a, MORTAR);
      for (const h of HERBS) await give(ctx, a, h, 3);
      await ctx.sleep(6_000); // the server has the pack
    });

    // --- 913.
    const brew = `brew:${HERBS.join('|')}`;
    let judged = false;
    for (let i = 0; i < 2 && !judged; i++) {
      const was = await packOf(a);
      judged = await v.need('the reload after the brew', () => cutBy(`bot:${brew}`, 'RecordCreate'));
      const now = await packOf(a), wrong = brewWrong(was, now);
      ctx.log(`before ${JSON.stringify(was)}, after ${JSON.stringify(now)}`);
      if (wrong) { v.fail(913, wrong); judged = true; } else if (judged) v.ok(913, `${now.potions - was.potions} potion(s), the ingredients to match`);
    }
    if (!judged) v.skip(913, 'both reloads came after the answer');
    let undisturbed = null;
    await v.beat([913], 'a brew nobody disturbs', async () => {
      const was = await packOf(a);
      await bot(a, brew);
      await bot(a, 'close');
      for (const by = Date.now() + STEP; Date.now() < by && (await named(a, POTION)) !== was.potions + 1;) await ctx.sleep(1_000);
      undisturbed = await packOf(a);
      assert.equal(undisturbed.potions, was.potions + 1, 'the potion never came');
      assert.equal(brewWrong(was, undisturbed), '');
      await ctx.sleep(6_000);
    });

    // --- 915. (Its reload is the second look at the brew.)
    judged = false;
    for (const id of LYING) {
      const had = await countOf(a, id);
      judged = await v.need('the reload after the pickup', () => cutBy(`takeref:${id}`, 'ObjectTakeRequest'));
      if (!judged) continue;
      await v.beat([915], `${id}: in the pack, or there to take`, async () => {
        const now = await countOf(a, id);
        ctx.log(`${id}: ${had} before, ${now} after the reload; the server took back ${JSON.stringify(srvEvents(ctx, 'state.open_takes_closed').map((e) => e.undone))}`);
        if (now === had + 1) return;
        assert.equal(now, had, 'more than one of it');
        await a.cmd(`takeref:${id}`);
        assert.equal(await countUntil(ctx, a, id, (n) => n > had, STEP), had + 1, 'it is in no pack and cannot be taken again');
      });
      break;
    }
    if (!judged) v.skip(915, 'both reloads came after the answer');
    if (undisturbed) await v.beat([913], 'the second potion after a reload', async () => assert.deepEqual(await packOf(a), undisturbed));

    // --- 1120 and 735, one reload for both. Before 914, whose blow makes A's neighbours enemies.
    let strong = 0;
    try {
      seam(ctx, a, "a master's mortar and one of each of two more ingredients");
      for (const id of [STRONG.mortar, ...STRONG.herbs]) await give(ctx, a, id, 1);
      const had = await named(a, STRONG.potion);
      await bot(a, `brew:${STRONG.herbs.join('|')}`);
      await bot(a, 'close');
      for (const by = Date.now() + STEP; Date.now() < by && strong <= had;) { await ctx.sleep(1_000); strong = await named(a, STRONG.potion); }
      assert.equal(strong, had + 1, `the ${STRONG.potion} potion was not brewed`);
      await ctx.sleep(6_000); // the server has answered
    } catch (e) { strong = 0; v.skip(1120, String(e?.message ?? e).split('\n')[0].slice(0, 300)); }
    const gifts = await countOf(a, GIFT);
    let given = null;
    const went = await cut(`(${leaveOnArrival})(window, 'AdminGive')`, async () => {
      seam(ctx, a, `a staff gift of one ${GIFT}`);
      given = await staffCommand(ctx, await ownerToken(ctx), `/give ${acctName(ctx, 'brew')} ${GIFT} 1 s2022 a gift as the page goes`);
    }, 'AdminGive').then(() => true, (e) => { v.skip(735, `${String(e?.message ?? e).split('\n')[0].slice(0, 200)} (the gift: ${JSON.stringify(given)})`); return false; });
    if (went) await v.beat([735], 'the gift after the reload', async () => {
      await countUntil(ctx, a, GIFT, (n) => n > gifts, STEP);
      await ctx.sleep(12_000); // a second copy would come with what is owed, 10 s after a join
      assert.equal(await countOf(a, GIFT), gifts + 1, `${GIFT} in the pack (${gifts} before the gift)`);
    });
    if (strong && !went) v.skip(1120, 'the page was not reloaded after the brew');
    else if (strong) await v.beat([1120], `the ${STRONG.potion} potion after the reload`, async () => assert.equal(await named(a, STRONG.potion), strong, 'the strong potion is gone'));

    // --- 914.
    const box = await (async () => {
      await talkTo(ctx, a, SPEAKER);
      await bot(a, 'persuade');
      seam(ctx, a, `one blow of 1000 at ${SPEAKER} through the sim peer, for the friend who kills the speaker`);
      const seen = () => a.eval(`JSON.stringify(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(SPEAKER)}]||null)`)
        .then((j) => { const p = JSON.parse(j); return p ? `health ${p.hp}, dead ${p.dead}` : 'not in the probe'; });
      const before = await seen();
      await a.cmd(`hitn:${SPEAKER}:1000`);
      // Not dead: with its health unchanged the blow did not land under the open window, which says nothing about 914.
      try { await a.waitFor(deadOrGoneExpr(SPEAKER), STEP, 'the speaker is dead'); } finally {
        ctx.log(`${SPEAKER} before the blow: ${before}; after: ${await seen().catch(() => 'no answer')}`);
      }
      await a.waitFor('String(window.omw.state.uiMode||"none") === "none"', STEP, 'the conversation closed');
      return true;
    })().catch((e) => { v.skip(914, String(e?.message ?? e).split('\n')[0].slice(0, 300)); return false; });
    if (box) await v.beat([914], 'after the speaker died', async () => assert.equal((await bot(a, 'question')).question, false, 'the Persuasion box is still up'));
    noLuaErrors(a);
  });
}
