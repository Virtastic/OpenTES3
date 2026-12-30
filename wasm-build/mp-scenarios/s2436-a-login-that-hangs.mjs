// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2436: A LOGIN THAT HANGS (finding 1535, OT3-2849). On a slow line the place a player comes back to can load for more than half a minute in one frame. What a running quest script had counted must still be
// there afterwards. One player carries Falco's report (CO_9), whose script counts the seconds; signs out; and the page of the next login stands still for HANG_MS just when the scripts are started again.
//   153501  WANTED: the script goes on from the second it had, and the game's scripts were let go because the character was back, not because the time was up.
// RED (by reading; no such build has been played): on 195f5a694^ the script begins again: its seconds are fewer than before the login, or the scripts were let go by the clock.
//          The mend is in the release (40fbfa0f6), so NO BUILD OF TODAY HAS TO BE RED.
// NOT JUDGED: the script's seconds never came into the record; the page did not stand still, or not at the right moment; the line dropped meanwhile (that is another login);
//          the report's own time was up, 600 seconds or five hours of the game, about ten minutes here: its script had ended.
// SEAMS (logged): CO_9 10 and the start of the script by hook, for Falco's talk is not played; the standstill is a loop in the page at the line "started n campaign global scripts", not a slow line.
// RETAIL DATA with Bloodmoon, real tables, managed peer, TEST_HOOKS. About 7 minutes, a guess. Unrun at commit time. Pinned by server/test/s2436plan.test.ts.
import { SCRIPT_CLASSES_RULES, srvEvents, waitClasses } from './_phase.mjs';
import { LONG, joinFresh } from './_journey.mjs';
import { STORY_RULES } from './_story.mjs';
import { runLine, seam, stageByHook } from './_trib.mjs';
import { Unjudged, ofPlayer, players, recordOf, runParts, tablesEnv } from './_parts.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES + SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const CLAIMS = { 153501: 'a login that hangs for over thirty seconds loses nothing a quest script had counted' };
export const NEEDS = {}, ORDER = [153501], EXTRA = [];
export const LIMIT_MS = { 153501: 14 * 60_000 };
export const START = "Seyda Neen, Arrille's Tradehouse", REPORT = { quest: 'co_9', script: 'colonyreporttimer', begun: 60 };
/** Longer than both waits (30 s for the script's values, 20 s for the scripts), and shorter than the 50 s after which the server gives up a silent line. */
export const HANG_MS = 36_000;
export const LOOKS = { 153501: [[REPORT.quest], [], /conn\.close|pong_timeout|backpressure_drop|stuck_repair/] };

/** Runs in the page before its own scripts: once, at the line the page writes when it has started the quest scripts of a login, nothing moves for `ms`. The line is written inside that very step. */
export const hangScript = (ms) => `(function(){var log=console.log,s=window.__s2436={n:0};console.log=function(t){var r=log.apply(console,arguments);
if(!s.n&&/started \\d+ campaign global scripts/.test(String(t))){s.n=1;s.gate=String(((window.omw||{}).state||{}).restoreGate||'');var t0=performance.now();while(performance.now()-t0<${ms}){}s.ms=performance.now()-t0;}return r;};})();`;
/** What is wrong, or null; { unjudged } when nothing can be said. `old`, `now`: the script's values on the record; `gate`: how the scripts were let go. */
export function judgeHang({ hang, dropped, old, now, gate }) {
  if (!(hang?.n === 1 && hang.ms >= 31_000)) return { unjudged: `the page did not stand still (${JSON.stringify(hang ?? null)})` };
  if (hang.gate !== 'closed') return { unjudged: `the scripts were not held any more when it stood still (${hang.gate || 'no word'}): too late to lose anything` };
  if (dropped) return { unjudged: 'the line dropped while the page stood still: that was another login' };
  if (!now) return { unjudged: 'the script filed nothing after the login' };
  if (now.initialized === 2) return { unjudged: "the report's own time was up (600 seconds, or five hours of the game): its script had ended" };
  if (now.initialized !== 1 || now.timer < old.timer) return { wrong: `the script began again: ${Math.round(now.timer ?? 0)} s counted after the login, ${Math.round(old.timer)} before (begun ${now.initialized ?? 0})` };
  if (gate !== 'open:restored') return { wrong: `the game's scripts were let go before the character was back (${gate || 'no word'})` };
  return { wrong: null };
}
/** How often the server let a line of this player go. */
const lines = (ctx, name) => srvEvents(ctx, 'conn.close', 1e9).filter((e) => e.player === name).length;
const varsOf = (doc) => Object.entries(doc?.scriptVars ?? {}).find(([k]) => k.toLowerCase() === REPORT.script)?.[1];

export const PARTS = {
  async 153501(ctx, P) {
    const { c, boot } = await P.setup('the report is on its way for a minute', async () => {
      const { cs: [one], boot: b } = await players(ctx, P, 'hang', START, 1);
      await waitClasses(one);
      await stageByHook(ctx, one, REPORT.quest, 10, 'Falco gives the report');
      seam(ctx, one, 'StartScript ColonyReportTimer, as his line does');
      await runLine(ctx, one, 'arrille', 'StartScript ColonyReportTimer');
      if (!await recordOf(ctx, one.name, (d) => varsOf(d)?.initialized === 1 && varsOf(d).timer >= REPORT.begun, 180_000)) {
        throw new Unjudged(`the script's seconds never came into the record (${JSON.stringify(varsOf(await recordOf(ctx, one.name)) ?? null)})`);
      }
      return { c: one, boot: b };
    });
    const { back, old, from } = await P.setup('signed out, and a login that hangs', async () => {
      P.off(c);
      await c.close();
      await ctx.sleep(8_000);
      const left = varsOf(await recordOf(ctx, c.name)), n0 = lines(ctx, c.name);
      if (!(left?.timer >= REPORT.begun)) throw new Unjudged(`the record lost the seconds before the login (${JSON.stringify(left ?? null)})`);
      seam(ctx, c, `the page of the next login stands still for ${HANG_MS / 1000} s when the scripts are started`);
      const n = await joinFresh(ctx, 'hang-a', { ...boot, newDocScript: hangScript(HANG_MS) });
      P.on(n);
      return { back: n, old: left, from: n0 };
    });
    await back.waitFor('String(window.omw.state.restoreGate||"").startsWith("open:")', LONG, 'the scripts run again');
    // The first count the page files itself: more seconds than before, or fewer when it began again.
    const now = varsOf(await recordOf(ctx, c.name, (d) => varsOf(d) && varsOf(d).timer !== old.timer, 90_000));
    const got = judgeHang({ hang: JSON.parse(await back.eval('JSON.stringify(window.__s2436||null)')), dropped: lines(ctx, c.name) > from, old, now, gate: String(await back.eval('window.omw.state.restoreGate||""')) });
    ctx.log(`   before ${JSON.stringify(old)}, after ${JSON.stringify(now ?? null)}`);
    if (got.unjudged) throw new Unjudged(got.unjudged);
    ofPlayer(ctx, P, 153501, back, got.wrong, `${Math.round(old.timer)} s counted before the login, ${Math.round(now.timer)} after`);
  },
};

export default (ctx) => runParts(ctx, '-2,-9', { id: 's2436', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2436_ONLY);
