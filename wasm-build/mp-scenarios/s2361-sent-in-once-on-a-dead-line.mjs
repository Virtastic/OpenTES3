// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2361: SENT INTO A PLACE THAT NO DOOR LEADS TO, ON A LINE THAT WAS DEAD, AND THE PAGE LOADED AGAIN (finding 1557, OT3-2903). One player, two parts, each with
// a limit and a verdict of its own. S2361_ONLY=155702 plays only that one.
//   155701. The Clockwork City. In the High Chapel Almalexia sends A off by real clicks (TR_SothaSil 20). The line dies as the page tells that step: the server
//           never hears of the step nor of the trip. A stands in Sotha Sil's halls; 12 s later the page is loaded again.
//   155702. Hircine's maze. Korst's plan by real clicks (BM_WildHunt 15), A sleeps, the wolves come and A is carried off. The line dies as the page tells the new
//           cell; BM_WildHunt 20 is written in there; 20 s later the page is loaded again.
// WANTED: with the kept step in the journal A is in that place again within 90 s of the reload, stays there, and the server's log says that it put A there
// (quest.place_return), or the kept script did before the server had to.
// RED WITHOUT THE MEND: the journal says 20 and A stands where the server last saw them. She does not offer the trip again: the quest is over.
// PLAYED: the talks, the sleep, the reload that keeps the browser's storage. HOOKED (logged as SEAM): the stages before, Almalexia switched on as Gavas Drin's line does,
// more health; the line's death and the reload by _deadline.mjs in the page (frames go nowhere, no close: a WiFi that is gone).
// NOT JUDGED: the page was gone before the trip or before the step was written; the step was not in the journal after the reload; the server
// had heard of the trip.
// NOT PLAYED: the key of the maze that was lost (sentinside1557.test.ts), a werewolf's way in (25), who died in there before finding 692.
// Pinned to the retail files by server/test/s2361plan.test.ts. RETAIL DATA with Tribunal and Bloodmoon + phase tables + managed peer + TEST_HOOKS.
// About 7 minutes, a guess from s2061, s2063 and s2123; 11 at the most. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, SCRIPT_CLASSES_RULES, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, STEP } from './_journey.mjs';
import { noDeath } from './_bm2.mjs';
import { choose } from './_dialogue.mjs';
import { deadLineAt } from './_deadline.mjs';
import { cellOf } from './_dayone.mjs';
import { converse, reaches, stageByHook, stageNow, stageWithin, seam } from './_trib.mjs';
import { Unjudged, low, playParts, players, recordOf, strong, tablesEnv, until, wantedOf } from './_parts.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  155701: 'sent to the Clockwork City on a dead line, and back in there after the reload',
  155702: "carried off into Hircine's maze on a dead line, and back in there after the reload",
};
export const ORDER = [155701, 155702];
export const LIMIT_MS = { 155701: 7 * 60_000, 155702: 8 * 60_000 };
export const timeoutMs = 17 * 60_000;
export const BACK_MS = 90_000;
export const NIGHTS = 12;

export const CITY = { tag: 's61city', cell: 'Mournhold Temple: High Chapel', who: 'almalexia', quest: 'tr_sothasil', asked: 10, sent: 20, topic: 'must be stopped',
  info: '320352193233691170', yes: '5011294721301725275', inside: 'Sotha Sil, Outer Flooded Halls', dies: 'JournalEntry', ms: 12_000,
  before: [['tr_dbattack', 100], ['tr_mazedband', 100], ['tr_mhattack', 100], ['tr_bamz', 100], ['tr_champion', 100], ['tr_assassins', 100], ['tr_showpower', 100], ['tr_blade', 100]] };
export const MAZE = { tag: 's61maze', cell: "Skaal Village, Shaman's Hut", who: 'korst wind-eye', quest: 'bm_wildhunt', asked: 15, sent: 20, topic: "hunter's plan",
  info: '3071122502250459764', inside: 'Solstheim, Mortrag Glacier: Entry', dies: 'PlayerCellChange', ms: 20_000, before: [['tr_dbattack', 50], ['bm_wildhunt', 10]] };
const inside = async (c, M) => low(await cellOf(c)) === low(M.inside);

/** The line dies at the frame M.dies while `act` runs, and the page is loaded again M.ms later. Was A in there before that? */
async function cutOff(ctx, a, M, act) {
  let loaded = false, was = false;
  const off = a.onCdp('Page.loadEventFired', () => { loaded = true; });
  const stop = Date.now() + 150_000;
  try {
    await a.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, 'the server has all that was sent so far'); // or an older step would cut the line
    await a.eval(`(${deadLineAt})(window, ${JSON.stringify(M.dies)}, ${M.ms})`);
    const work = Promise.resolve(act(() => loaded || was)).then(() => null, (e) => e); // a page that is being replaced may never answer
    let err = null;
    work.then((e) => { err = e; });
    while (!loaded && Date.now() < stop) {
      if (!was && await Promise.race([inside(a, M).catch(() => false), ctx.sleep(2_000).then(() => false)])) { was = true; ctx.log(`   A stands in "${M.inside}"`); }
      if (err && !was) throw err;
      await ctx.sleep(300);
    }
  } finally { off(); }
  assert.ok(loaded, `the page did not reload: it never sent a ${M.dies}`);
  assert.ok(was, 'the page was loaded again before A was in there');
}
/** After the reload: in there again, by the server's hand, and still there. */
async function backIn(ctx, P, a, M, t0) {
  await P.setup('A is back after the reload with the step', async () => {
    await a.waitFor('window.omw.state.state === "Joined" && window.omw.state.journalSynced === "true"', 200_000, 'A is back');
    assert.ok(await stageWithin(a, M.quest, M.sent, STEP), `the step the page had kept is not in the journal (${M.quest} ${await stageNow(a, M.quest)})`);
    ctx.log(`   A is back with ${M.quest} ${M.sent}, in "${await cellOf(a)}"`);
  });
  const ours = () => srvEvents(ctx, 'quest.place_return').filter((e) => Date.parse(e.ts) >= t0 && low(e.to) === low(M.inside));
  const there = await until(ctx, () => inside(a, M), BACK_MS, 1_000);
  const locked = srvEvents(ctx, 'quest.place_return_no_key').filter((e) => Date.parse(e.ts) >= t0);
  assert.ok(there, `${BACK_MS / 1000} s after the reload A, sent there at ${M.quest} ${M.sent}, stands in "${await cellOf(a)}": no way back in${locked.length ? ` (the server misses a key: ${JSON.stringify(locked.at(-1))})` : ''}`);
  await ctx.sleep(15_000);
  assert.ok(await inside(a, M), `A was in there and is outside again 15 s later ("${await cellOf(a)}")`);
  noDeath(ctx, a.name, 'after the reload');
  if (!ours().length) {
    // The kept script put them there first (Sotha Sil, 28 December, 2 s after the join). It counts where the line was really dead: before the join the server never saw A in there.
    const joined = srvEvents(ctx, 'player.join_world').filter((e) => e.name === a.name && Date.parse(e.ts) >= t0).map((e) => Date.parse(e.ts))[0];
    const heard = srvEvents(ctx, 'player.cell_change').some((e) => Date.parse(e.ts) >= t0 && Date.parse(e.ts) < joined && low(e.cellKey) === low(M.inside));
    if (!joined || heard) throw new Unjudged('A is in there again, but the server had heard of the trip before the reload: the line was not dead');
  }
  const doc = await recordOf(ctx, a.name, (d) => low(d.position?.cellKey) === low(M.inside), 20_000);
  if (!doc) P.fault(`the server's record of A is not in "${M.inside}"`);
  ctx.log(`   A was put back in there: ${ours().length ? JSON.stringify(ours().at(-1)) : 'by the script the page had kept; the server had last seen them outside'}`);
}
export const PARTS = {
  async 155701(ctx, P) {
    const M = CITY;
    const a = await P.setup('A before Almalexia', async () => {
      const { cs: [c] } = await players(ctx, P, M.tag, M.cell, 1);
      for (const [q, i] of M.before) await stageByHook(ctx, c, q, i, 'the story before (s2060, s2061)');
      seam(ctx, c, `${M.who} switched on, as Gavas Drin's line does`);
      await c.cmd(`setenabled:${M.who}:1`);
      await c.waitFor(standingExpr(M.who), LONG, `A sees ${M.who}`);
      await converse(ctx, c, M.who, [{ topic: M.topic, expectInfo: M.info }], { keepOpen: true });
      await reaches(c, M.quest, M.asked, 'her question');
      return c;
    });
    const t0 = Date.now();
    await P.setup('she sends A off, on a dead line', () => cutOff(ctx, a, M, () => choose(a, 1, { expectInfo: M.yes })));
    await backIn(ctx, P, a, M, t0);
  },
  async 155702(ctx, P) {
    const M = MAZE;
    const [a, stop] = await P.setup("A has Korst's plan", async () => {
      const { cs: [c] } = await players(ctx, P, M.tag, M.cell, 1);
      const [s] = await strong(ctx, P, [c], 3);
      for (const [q, i] of M.before) await stageByHook(ctx, c, q, i, q === M.quest ? "the three signs (s2062)" : 'no ambush in these nights');
      await converse(ctx, c, M.who, [{ topic: M.topic, expectInfo: M.info }]);
      await reaches(c, M.quest, M.asked, "Korst's plan");
      return [c, s];
    });
    const t0 = Date.now();
    await P.setup('the hunt takes A, on a dead line', () => cutOff(ctx, a, M, async (over) => {
      for (let n = 1; n <= NIGHTS && !over(); n++) {
        await a.eval("window.omw.state.slept = ''; 1");
        await a.cmd('sleep:1');
        await a.waitFor('String(window.omw.state.slept||"") !== ""', STEP, 'the engine answered the sleep');
        // The wolves, or 3 s without them.
        const taken = await until(ctx, async () => over() || Object.values(JSON.parse(await a.eval('window.omw.state.netObjects||"{}"'))).some((r) => /^bm_werewolf_wildhunt/i.test(String(r))), 3_000);
        if (taken) { ctx.log(`   the wolves came at sleep ${n}`); await stop(); return; }
      }
      if (!over()) throw new Error(`${NIGHTS} sleeps at ${M.quest} ${M.asked} brought no wolves`);
    }));
    await backIn(ctx, P, a, M, t0);
  },
};
const LOOKS = {
  155701: [[CITY.quest], [CITY.who], /place_return|sothasil|player\.death|admin\.teleport/i],
  155702: [[MAZE.quest], [MAZE.who], /place_return|wildhunt|player\.death|admin\.teleport/i],
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('2,-11')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  await playParts(ctx, { id: 's2361', PARTS, CLAIMS, LIMIT_MS, LOOKS }, wantedOf(process.env.S2361_ONLY, ORDER));
}
