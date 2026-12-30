// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2438: THE LAPTOP AT HOME (finding 1719, OT3-2922). A game left open on one computer, whose line went dead (the lid was closed), dials again by itself when it wakes up. After the server's time for the
// way back (5 minutes; WINDOW_S here) it must not throw its player out of the world on the other computer; and when nobody plays the character any more it must still come back by itself.
//   171901  WANTED: the character is opened on a second page while the first hears nothing; the first wakes after the time is over: it is told "opened elsewhere" and stays out, the second plays on.
//   171902  the control. WANTED: the same sleep with nobody else there: the page comes back by itself, as the same character.
// RED (by reading; no such build has been played): on fac69343a^ 171901: the first page's old token is unknown there, it logs in anew and the second page is sent away. 171902 is green there as well.
//          The mend is in the release (40fbfa0f6), so NO BUILD OF TODAY HAS TO BE RED.
// NOT JUDGED: the server never closed the silent line, or the second page did not get in or lost its line for another reason, or the first woke while its time was still running (that is finding 407, s2033 plays its open line).
// SEAMS (logged): the sleep is a page that neither says nor hears anything (_deadline.mjs), its clock goes on; the time for the way back is WINDOW_S instead of 300.
//          The pages here log in with the harness's password, not with a ticket of the sign-in: after a refused token a real page fetches a ticket and starts anew. The server's answer is the same for both.
// RETAIL DATA, real tables, managed peer, TEST_HOOKS. About 9 minutes, a guess. Unrun at commit time. Pinned by server/test/s2438plan.test.ts.
import { SCRIPT_CLASSES_RULES, srvEvents } from './_phase.mjs';
import { joinFresh } from './_journey.mjs';
import { STORY_RULES } from './_story.mjs';
import { seam } from './_trib.mjs';
import { fallSilent } from './_deadline.mjs';
import { Unjudged, ofPlayer, players, runParts, tablesEnv, until } from './_parts.mjs';

/** The server's time for the way back, in seconds; the default is 300. */
export const WINDOW_S = 20;
export const managedPeer = true;
export const serverRules = `${STORY_RULES}${SCRIPT_CLASSES_RULES}\n[login]\nresumeWindowSec = ${WINDOW_S}\n`;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 26 * 60_000;
export const CLAIMS = {
  171901: 'a computer that wakes up does not throw its player out on the other one',
  171902: 'a computer that wakes up brings its player back when nobody plays the character elsewhere',
};
export const NEEDS = {}, ORDER = [171901, 171902], EXTRA = [];
export const LIMIT_MS = { 171901: 13 * 60_000, 171902: 9 * 60_000 };
export const START = "Seyda Neen, Arrille's Tradehouse";
/** After the line speaks again: the longest wait between two calls of the page (30 s) and the server's patience with the last dumb one, with room. */
export const WAKE_MS = 120_000;
/** How long the second page must go on playing after the first was answered: a page thrown out would try to come back within it. */
const AFTER_MS = 40_000;
export const LOOKS = { 171901: [[], [], /conn\.|SUPERSEDED/], 171902: [[], [], /conn\.|SUPERSEDED/] };

const st = (c, k) => c.eval(`String(window.omw.state[${JSON.stringify(k)}]||"")`);
const closes = (ctx) => srvEvents(ctx, 'conn.close', 1e9).length;
const stand = async (c) => ({ state: await st(c, 'state'), id: await st(c, 'playerId'), error: await st(c, 'lastError') });

/** Both pages after the first one's call was answered. `first`, `second`: { state, id, error }; `idWas`: the second's session before. What is wrong for each, or null; { unjudged } when the second left for another reason. */
export function judgeWake({ first, second, idWas }) {
  const plays = second.state === 'Joined' && second.id === idWas;
  if (!plays && !/^SUPERSEDED\b/.test(second.error)) return { unjudged: `the second page's line dropped for another reason (${second.state}, ${second.error || 'no word'})` };
  return {
    second: plays ? null : `was thrown out by the first page (${second.state}, session ${idWas} -> ${second.id || 'none'}${second.error ? `, ${second.error}` : ''})`,
    first: first.state === 'Failed' && /^SUPERSEDED\b/.test(first.error) ? null
      : first.state === 'Joined' ? 'came back into the world although the character is played elsewhere' : `was not told that the character is played elsewhere (${first.state}, ${first.error || 'no word'})`,
  };
}
/** `c` falls silent; resolves with the time when the server let its line go. */
async function sleeps(ctx, c) {
  const n0 = closes(ctx);
  seam(ctx, c, `the page neither says nor hears anything any more; the way back is open for ${WINDOW_S} s`);
  await fallSilent(c);
  if (!await until(ctx, () => closes(ctx) > n0, 90_000)) throw new Unjudged("the server never let the silent page's line go");
  return Date.now();
}
/** The line speaks again, not before the time for the way back is over. */
async function wakes(ctx, c, left) {
  const rest = left + (WINDOW_S + 10) * 1000 - Date.now();
  if (rest > 0) await ctx.sleep(rest);
  if (await st(c, 'state') === 'Joined') throw new Unjudged('the page never noticed that its line was dead');
  ctx.log(`   ${c.name} wakes up ${Math.round((Date.now() - left) / 1000)} s after its line was let go (${await st(c, 'state')})`);
  await c.eval('window.__omwMute = false; 1');
}

export const PARTS = {
  async 171901(ctx, P) {
    const { laptop, other, left, idWas } = await P.setup('the character is open on a second computer, and the laptop sleeps', async () => {
      const { cs: [one], boot } = await players(ctx, P, 'lap', START, 1), t = await sleeps(ctx, one);
      const two = await joinFresh(ctx, 'lap-a', boot);
      P.on(two);
      return { laptop: one, other: two, left: t, idWas: await st(two, 'playerId') };
    });
    await P.setup('the laptop wakes up', () => wakes(ctx, laptop, left));
    const n = srvEvents(ctx, 'conn.resume_superseded', 1e9).length;
    // Answered: told so, or back in the world, or the other page sent away.
    const answered = await until(ctx, async () => ['Failed', 'Joined'].includes(await st(laptop, 'state')) || (await stand(other)).state !== 'Joined', WAKE_MS);
    if (!answered) throw new Unjudged(`the laptop's page never got an answer (${JSON.stringify(await stand(laptop))})`);
    await ctx.sleep(AFTER_MS);
    const first = await stand(laptop), second = await stand(other), got = judgeWake({ first, second, idWas });
    ctx.log(`   the laptop ${JSON.stringify(first)}, the other ${JSON.stringify(second)}, conn.resume_superseded ${n} -> ${srvEvents(ctx, 'conn.resume_superseded', 1e9).length}`);
    if (got.unjudged) throw new Unjudged(got.unjudged);
    ofPlayer(ctx, P, 171901, { name: 'lap-a (the other computer)' }, got.second, `plays on as session ${idWas}`);
    ofPlayer(ctx, P, 171901, { name: 'lap-a (the laptop)' }, got.first, first.error);
  },

  async 171902(ctx, P) {
    const { c, left, was, char } = await P.setup('the laptop sleeps, and nobody else is there', async () => {
      const { cs: [one] } = await players(ctx, P, 'alone', START, 1);
      const id = await st(one, 'playerId'), who = await st(one, 'characterId');
      return { c: one, left: await sleeps(ctx, one), was: id, char: who };
    });
    await P.setup('the laptop wakes up', () => wakes(ctx, c, left));
    const back = await until(ctx, async () => { const s = await stand(c); return s.state === 'Joined' && s.id && s.id !== was ? s : s.state === 'Failed' ? s : null; }, WAKE_MS) ?? await stand(c);
    const wrong = back.state !== 'Joined' || back.id === was ? `did not come back by itself (${back.state}, ${back.error || 'no word'})`
      : char && await st(c, 'characterId') !== char ? `came back as another character (${char} -> ${await st(c, 'characterId')})` : null;
    ofPlayer(ctx, P, 171902, c, wrong, `back as session ${back.id} by "${await st(c, 'authPath')}"`);
  },
};

export default (ctx) => runParts(ctx, '-2,-9', { id: 's2438', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2438_ONLY);
