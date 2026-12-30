// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2392 (OT3-1055): SUNDER IN HAND WITHOUT WRAITHGUARD, FOR TWO FRIENDS, AND THE SET ON THROUGH A RELOAD. Two parts, each with two new players in one party; S2392_ONLY=239201 plays only that
// one. Every part prints one line for each player (PLAYER ... HELD or FAIL) and one verdict.
//   239201  A draws Sunder without the glove and dies of it, as in the retail game; B beside loses nothing. A stands up again with Sunder in the pack and not in the hand, and does not die a
//           second time (finding 2261, OT3-3315). CONTROLS: an ordinary dagger is still in the hand after a death, so the empty hand is not what every death leaves; and Sunder drawn once more
//           hurts again. RED WITHOUT THE MEND (a page from before OT3-3315): Sunder is in the hand again and kills again a second after each respawn. Client Lua: needs an engine bake.
//   239202  Both wear Wraithguard and hold Sunder. A reloads the page: when A is back, dressed as before, neither loses health. CONTROL: A takes the glove off, and Sunder hurts A.
//           NOT JUDGED: Sunder is not in A's hand after the reload.
// s1781 plays the glove of a friend beside mine; s446, s963 and s2059 the tools at the Heart, with the glove.
// SEAMS (logged): the things are given, the first death is a line of script (ModCurrentHealth). The wait of a death is 8 s here.
// RETAIL DATA, real tables, managed peer, TEST_HOOKS. About 9 minutes, a guess. Unrun at commit time. Pinned by server/test/s2392plan.test.ts.
import { SCRIPT_CLASSES_RULES, partyUp, srvEvents } from './_phase.mjs';
import { LONG, STEP, barsOf, countOf, hasExpr, reloadPage } from './_journey.mjs';
import { closeWindows } from './_dayone.mjs';
import { GUARD, PREP_CELL } from './_heart.mjs';
import { STORY_RULES } from './_story.mjs';
import { runLine, seam } from './_trib.mjs';
import { Unjudged, ofPlayer, players, runParts, tablesEnv, until } from './_parts.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = `${STORY_RULES}respawnDelaySeconds = 8\n${SCRIPT_CLASSES_RULES}`;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  239201: 'who dies of Sunder without the glove stands up again and stays alive, and the friend beside is untouched',
  239202: 'Sunder and Wraithguard on, and a reload of the page costs no health',
};
export const ORDER = [239201, 239202], EXTRA = [], NEEDS = {};
export const LIMIT_MS = { 239201: 12 * 60_000, 239202: 12 * 60_000 };
export const timeoutMs = 27 * 60_000;
export const LOOKS = { 239201: [['c0_act_c'], [], /player\.death|respawn\./], 239202: [['c0_act_c'], [], /player\.death|respawn\./] };
export const HAMMER = 'sunder', GLOVE = 'wraithguard', PLAIN = 'iron dagger';
/** So long after the respawn a second death would come: the hammer's script waits one second, a page draws and dresses in a few. */
export const ALIVE_MS = 20_000;

/** A after the respawn. deaths: more of them within ALIVE_MS; inHand, inPack: the hammer; plainKept, hurtsAgain: the two controls. null = held, or [is it a verdict?, why]. */
export function judgeRisen({ deaths, inHand, inPack, plainKept, hurtsAgain }) {
  if (deaths > 0) return [true, `died ${deaths} more time(s) within ${ALIVE_MS / 1000} s of standing up`];
  if (inPack < 1) return [true, 'Sunder is gone from the pack'];
  if (inHand) return [true, 'Sunder is in the hand again after the respawn'];
  if (!plainKept) return [false, 'an ordinary dagger is not in the hand after a death either: the empty hand proves nothing'];
  return hurtsAgain ? null : [false, 'Sunder drawn once more hurt nobody: its script does not run, and nothing was proved'];
}
/** One with the set on. from, low: the health before and the least seen; deaths; inHand after the reload; control: without the glove it hurt. */
export function judgeReload({ from, low, deaths, inHand, control }) {
  if (deaths > 0) return [true, `died ${deaths} time(s) with the glove on`];
  if (low < from - 1) return [true, `health went from ${Math.round(from)} to ${Math.round(low)} with the glove on`];
  if (!inHand) return [false, 'Sunder is not in the hand: nothing could hurt'];
  return control ? null : [false, 'without the glove Sunder hurt nobody: its script does not run, and nothing was proved'];
}

const worn = (id) => `(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(id)}) >= 0`;
const deathsOf = (ctx, c) => srvEvents(ctx, 'player.death').filter((e) => e.name === c.name).length;
const equip = async (c, id, slot) => { await c.cmd(`equip:${id}:${slot}`); await c.waitFor(worn(id), 15_000, `${c.name}: ${id} worn`); };
/** The least of these readings that the next one confirms: the first after a page's start may be of a body just made. */
export const confirmedLow = (hs) => hs.slice(1).reduce((low, h, i) => Math.min(low, Math.max(hs[i], h)), Infinity);
/** The least health of `c` until the returned function is called. */
function lowest(ctx, c) {
  let on = true;
  const t0 = Date.now(), seen = [];
  let told = null;
  const run = (async () => { while (on) { const h = (await barsOf(c).catch(() => null))?.c; if (h !== undefined) seen.push([Date.now() - t0, h]); await ctx.sleep(400); } })();
  return () => told ??= (async () => { // the part's end calls it once more
    on = false; await run;
    const low = confirmedLow(seen.map(([, h]) => h));
    ctx.log(`  ${c.name}: health at first ${seen.slice(0, 6).map(([ms, h]) => `${Math.round(h)} (${ms} ms)`).join(', ')}; least of ${seen.length} readings ${Math.round(low)}`);
    if (low === Infinity) throw new Unjudged(`${c.name}: the health was read ${seen.length} times, too few`);
    return low;
  })();
}
/** `c` is dead by now and stands again. */
async function rises(ctx, c, sent) {
  if (!await until(ctx, () => srvEvents(ctx, 'respawn.sent').length > sent, LONG)) throw new Error('the server never sent the respawn');
  await c.waitFor('Number(window.omw.state.hp||"0") > 0', STEP, `${c.name} stands again`);
}
/** Did the hammer hurt `c`, or kill them, within 20 s? */
const hurts = (ctx, c, from, deaths) => until(ctx, async () => deathsOf(ctx, c) > deaths || ((await barsOf(c))?.c ?? from) < from - 20, 20_000);
async function pair(ctx, P, tag) {
  return P.setup('two friends in the Tradehouse', async () => {
    const { cs } = await players(ctx, P, tag, PREP_CELL);
    for (const c of cs) await closeWindows(ctx, c).catch(() => {});
    await partyUp(ctx, cs[0], [[cs[1], `${tag}-b`]]);
    return cs;
  });
}
const say = (ctx, P, n, c, wrong, held) => { if (wrong && !wrong[0]) throw new Unjudged(`${c.name}: ${wrong[1]}`); ofPlayer(ctx, P, n, c, wrong?.[1] ?? null, held); };

export const PARTS = {
  async 239201(ctx, P) {
    const [a, b] = await pair(ctx, P, 'tool');
    const plainKept = await P.setup('a death with an ordinary dagger in the hand', async () => {
      await equip(a, PLAIN, 16);
      await ctx.sleep(3_000);
      const sent = srvEvents(ctx, 'respawn.sent').length;
      seam(ctx, a, 'dies by Player->ModCurrentHealth -1000');
      await runLine(ctx, a, 'arrille', 'Player->ModCurrentHealth -1000'); // not sethp:0: the simulator rules the bars (s2187)
      await rises(ctx, a, sent);
      await ctx.sleep(5_000);
      return await a.eval(worn(PLAIN)) === true;
    });
    const sent = srvEvents(ctx, 'respawn.sent').length, [d0, e0] = [deathsOf(ctx, a), deathsOf(ctx, b)], from = (await barsOf(b))?.c;
    if (!from) throw new Unjudged('B has no health bar');
    const low = lowest(ctx, b);
    P.stops.push(low);
    const died = await P.setup('A draws Sunder', async () => { await equip(a, HAMMER, 16); return until(ctx, () => deathsOf(ctx, a) > d0, STEP); });
    if (!died) { P.fault(`${a.name}: held Sunder for ${STEP / 1000} s without the glove and lives`); return; }
    await rises(ctx, a, sent);
    const d1 = deathsOf(ctx, a);
    await ctx.sleep(ALIVE_MS);
    const seen = { deaths: deathsOf(ctx, a) - d1, inHand: await a.eval(worn(HAMMER)) === true, inPack: await countOf(a, HAMMER), plainKept, hurtsAgain: true };
    const least = await low(), lost = deathsOf(ctx, b) > e0 ? 'died of the hammer in the hand of a friend' : least < from - 1 ? `health went from ${Math.round(from)} to ${Math.round(least)} beside the friend` : null;
    ofPlayer(ctx, P, 239201, b, lost, `beside the friend, health ${Math.round(least)} of ${Math.round(from)}`);
    if (!judgeRisen(seen)) {
      const h = (await barsOf(a))?.c ?? 0, d2 = deathsOf(ctx, a);
      await equip(a, HAMMER, 16);
      seen.hurtsAgain = Boolean(await hurts(ctx, a, h, d2));
    }
    say(ctx, P, 239201, a, judgeRisen(seen), 'stood up once, Sunder in the pack');
  },
  async 239202(ctx, P) {
    const cs = await pair(ctx, P, 'set'), [a, b] = cs;
    const from = await P.setup('both with the glove and the hammer', async () => {
      for (const c of cs) {
        await equip(c, GLOVE, 6);
        await c.waitFor(hasExpr('globalVars', GUARD, 1), STEP, `${c.name}: ${GUARD} is 1`);
        await ctx.sleep(1_500);
        await equip(c, HAMMER, 16);
      }
      await ctx.sleep(5_000);
      return Promise.all(cs.map(async (c) => { const h = await barsOf(c); if (!h || deathsOf(ctx, c)) throw new Error(`${c.name} was hurt before the reload`); return h.c; }));
    });
    const lowB = lowest(ctx, b);
    P.stops.push(lowB);
    await P.setup('A reloads the page', () => reloadPage(a));
    const lowA = lowest(ctx, a);
    P.stops.push(lowA);
    await ctx.sleep(ALIVE_MS);
    const [la, lb] = [await lowA(), await lowB()], one = async (c, i, low) => ({ from: from[i], low, deaths: deathsOf(ctx, c), inHand: await c.eval(worn(HAMMER)) === true, control: true });
    const [sa, sb] = [await one(a, 0, la), await one(b, 1, lb)];
    if (!judgeReload(sa)) {
      await a.cmd('unequip:6');
      await a.waitFor(`!(${worn(GLOVE)})`, 15_000, 'A: the glove is off');
      sa.control = sb.control = Boolean(await hurts(ctx, a, la, 0));
    }
    say(ctx, P, 239202, a, judgeReload(sa), `after the reload, health ${Math.round(la)} of ${Math.round(from[0])}`);
    say(ctx, P, 239202, b, judgeReload(sb), `beside, health ${Math.round(lb)} of ${Math.round(from[1])}`);
  },
};

export default async (ctx) => runParts(ctx, '-2,-9', { id: 's2392', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2392_ONLY);
