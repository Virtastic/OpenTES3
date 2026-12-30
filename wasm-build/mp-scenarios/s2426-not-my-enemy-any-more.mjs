// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2426: AN ENEMY OF MY FRIEND'S, AFTER THE PARTY (OT3-3423, finding 2550, the rest).
//   342301. A leads, B follows. A script of A's sends an assassin: the party's enemy, for both to fight. Then the scripts of both ask for the same creature, and ONE comes for both, which stays in the world of each
//           when the party parts (finding 2170). With it B went on carrying A's tag on the simulator, and so the assassin, which B's screen does not show any more, still met B.
//           WANTED: A goes away, B stands beside the assassin for 45 s: no blow. Then A comes back and B goes: it strikes A, whose enemy it is. That is asked so that a quiet assassin is no proof: if it does not strike its owner either, nothing is said about B (unless B was struck).
//           RED WITHOUT THE MEND: the simulator says that it struck, while only B is there.
// NOT JUDGED: two creatures came, or the one went with the party (the first half of finding 2170 is not in that build); the assassin was dead before the parting, or strikes nobody at all; B lost health and nobody is named for it.
// THE BLOWS are the simulator's own lines ("hit on peer"). A player's body has no name in them, so there is only one player beside the assassin whenever they are counted.
// HOOKED (logged as SEAM): the scripts' orders (scriptspawn:, what a PlaceAtPC reports), more health, the ways. The creature is a pack guar, for it fights nobody.
// THE MEND IS ON ot3-jan-rest AND NOT YET HERE: until then this is played only when it is named (NEEDS): S2426_ONLY=342301. It needs the peer image: server and the simulator's Lua.
// RETAIL DATA + phase tables + managed peer + TEST_HOOKS. About 6 minutes, a guess. Unrun at commit time. Pinned by server/test/s2426plan.test.ts.
import { SCRIPT_CLASSES_RULES, partyUp, rowOf, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, STEP, partySizeExpr } from './_journey.mjs';
import { HOME, away } from './_errand.mjs';
import { CAIUS_HOUSE, goTo } from './_mq.mjs';
import { seam } from './_trib.mjs';
import { Unjudged, hurtWithin, inTree, ofPlayer, players, runParts, strong, tablesEnv, until } from './_parts.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = () => ({ ...tablesEnv(), LOG_LEVEL: 'debug' }); // that one order was taken for the other is said there only
export const bootTimeoutMs = 420_000;
export const CLAIMS = { 342301: 'the assassin sent for my friend leaves me alone once we have parted, and still comes for the friend' };
export const NEEDS = { 342301: ['server/src/core/worldstate.ts', 'private partTags('] };
export const { ORDER, EXTRA } = inTree([342301], NEEDS);
export const LIMIT_MS = { 342301: 14 * 60_000 };
export const timeoutMs = 22 * 60_000;

/** Open ground (s345, s458). */
export const SPOT = { cell: '-2,-7', at: [-12500, -53100, 512] };
/** A rock near SPOT: the way's line needs a thing of the game's files. Out there only levelled creatures walk (28 December: a kwama forager, and A never left). */
const ROCK = 'terrain_rock_bc_16';
export const FOE = 'db_assassin1', BOTH = 'guar_pack', ALONE_MS = 45_000, OWNER_MS = 60_000;

/** The simulator's lines about a blow of `foe` at a player's body, a miss as well. */
export const blowsIn = (lines, foe) => lines.filter((l) => l.toLowerCase().includes('hit on peer: generated:') && l.toLowerCase().includes(` by ${foe} ok=`));
/** What somebody else than `foe` took from the body: { who, took }. On 28 December a rat bit B three times. */
export const othersIn = (lines, foe) => {
  const hits = lines.map((l) => /hit on peer: generated:\S+ by (.+?) ok=true health=([\d.]+)/i.exec(l)).filter((m) => m && m[1].toLowerCase() !== foe);
  return { who: [...new Set(hits.map((m) => m[1]))], took: hits.reduce((n, m) => n + Number(m[2]), 0) };
};
/** Beside somebody else's enemy. { unjudged } | { wrong } | { held }. `shown`: B's screen still has it. */
export function judgeFormer({ shown, blows, lost, others = { who: [], took: 0 } }) {
  if (shown) return { wrong: `the friend's ${FOE} is still on the screen after the party` };
  if (blows) return { wrong: `struck at ${blows} time(s) by the friend's ${FOE}, which the screen does not show (finding 2550)${lost ? `; health ${lost}` : ''}` };
  const [was, is] = String(lost ?? '').match(/\d+/g)?.map(Number) ?? [];
  if (lost && others.who.length && was - is <= others.took + 1) return { held: `no blow in ${ALONE_MS / 1000} s; the health (${lost}) went to ${others.who.join(', ')}` };
  if (lost) return { unjudged: `B lost health (${lost}) and the simulator names no blow of the ${FOE}` };
  return { held: `no blow in ${ALONE_MS / 1000} s` };
}
export function judgeOwner({ shown, blows }) {
  if (!shown) return { wrong: `their own ${FOE} is gone` };
  return blows ? { held: `their own ${FOE} strikes at them` } : { unjudged: `the ${FOE} did not strike its owner either within ${OWNER_MS / 1000} s: that it left the friend alone proves nothing` };
}

const drawn = async (c, rec) => Object.values(JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'))).filter((r) => String(r).toLowerCase() === rec).length;
/** What the simulator said in a piece of the server's log, one entry for each time. The server folds a line that comes again within a second into one with `times`; such a one from before `from` (ms of the clock) + 1.5 s may be older. */
export const saidIn = (text, from) => text.split('\n').flatMap((l) => {
  if (!l.includes('"event":"simpeer.output"')) return [];
  try { const e = JSON.parse(l.slice(l.indexOf('{'))); return e.times && Date.parse(e.ts) < from + 1_500 ? [] : Array(e.times ?? 1).fill(String(e.text ?? '')); } catch { return []; }
});
/** How many blows of FOE the simulator tells of within `ms`, the same words twice as two; `enough`: stop at the first. */
async function blowsWithin(ctx, ms, enough = false) {
  const from = Date.now();
  let { mark } = ctx.serverLogSince(Infinity), n = 0, rest = '';
  do {
    await ctx.sleep(1_000);
    const next = ctx.serverLogSince(mark);
    mark = next.mark;
    const cut = (rest + next.text).lastIndexOf('\n') + 1, whole = (rest + next.text).slice(0, cut); // the log comes in pieces, a line may end in the next one
    rest = (rest + next.text).slice(cut);
    n += blowsIn(saidIn(whole, from), FOE).length;
  } while (Date.now() < from + ms && !(enough && n));
  return n;
}
const order = async (ctx, c, rec) => { seam(ctx, c, `a script's PlaceAtPC of ${rec} (scriptspawn:)`); await c.cmd(`scriptspawn:${rec}`); };

async function parted(ctx, P) {
  const { a, b, fill, had } = await P.setup('two friends, an enemy of A\'s, and one creature for both', async () => {
    const { cs: [a, b] } = await players(ctx, P, 's26', HOME.cell), fill = await strong(ctx, P, [a, b], 5);
    await partyUp(ctx, a, [[b, 's26-b']]);
    for (const [i, c] of [a, b].entries()) await away(ctx, c, HOME.door, SPOT, 'open ground', { i });
    await b.waitFor('JSON.parse(window.omw.state.phaseShift||"{}").viewing === "party"', LONG, "B stands in A's world");
    await ctx.sleep(5_000); // the creatures of the land have their names by now
    const had = {};
    for (const c of [a, b]) had[c.name] = { foe: await drawn(c, FOE), both: await drawn(c, BOTH) };
    const sees = async (c, rec, k) => { if (!(await until(ctx, async () => await drawn(c, rec) > had[c.name][k], LONG))) throw new Unjudged(`${c.name} was never shown the ${rec}`); };
    await order(ctx, a, FOE);
    for (const c of [a, b]) await sees(c, FOE, 'foe');
    await order(ctx, a, BOTH);
    await order(ctx, b, BOTH);
    for (const c of [a, b]) await sees(c, BOTH, 'both');
    await ctx.sleep(5_000);
    const n = await drawn(a, BOTH) - had[a.name].both, shared = srvEvents(ctx, 'world.actor_spawn_deduped').some((e) => String(e.recordId).toLowerCase() === BOTH);
    if (n !== 1 || !shared) throw new Unjudged(`${n} ${BOTH} came for the two orders${shared ? '' : ', and the server did not take one for the other'}`);
    if (!(await a.eval(standingExpr(FOE)))) throw new Unjudged(`the ${FOE} does not stand any more, before the parting`);
    return { a, b, fill, had };
  });
  const shown = await P.setup('B leaves the party', async () => {
    await b.cmd('social:PartyLeave:');
    for (const c of [a, b]) await c.waitFor(partySizeExpr(0), STEP, `${c.name} is in no party`);
    const still = !(await until(ctx, async () => await drawn(b, FOE) <= had[b.name].foe, 20_000));
    if (await drawn(b, BOTH) <= had[b.name].both) throw new Unjudged(`the ${BOTH} that came for both went with the party: nothing is left of A's world that B could carry`);
    return still;
  });
  const tag = srvEvents(ctx, 'world.private_spawn_retagged').at(-1);
  ctx.log(`   the server ${tag ? `gave the ${tag.recordId} a tag of its own` : 'gave nobody another tag'}`);

  const first = await P.setup('A goes away, and B stands beside it', async () => {
    const at = await rowOf(a, FOE);
    if (!at || at.dead === true) throw new Unjudged(`the ${FOE} does not stand any more`);
    await goTo(ctx, a, CAIUS_HOUSE, 'away', { via: ROCK });
    await b.cmd(`snapto:${Math.round(at.x) + 90},${Math.round(at.y)},${Math.round(at.z) + 20}`);
    await fill[1]();
    await ctx.sleep(5_000); // a blow already on its way
    const from = ctx.serverLogSince(Infinity).mark, [blows, lost] = await Promise.all([blowsWithin(ctx, ALONE_MS), hurtWithin(ctx, b, ALONE_MS)]);
    return judgeFormer({ shown, blows, lost, others: othersIn(ctx.serverLogSince(from).text.split('\n'), FOE) });
  });
  if (!first.unjudged) ofPlayer(ctx, P, 342301, b, first.wrong ?? null, first.held);

  const second = await P.setup('A comes back, and B goes', async () => {
    await away(ctx, a, 'in_hlaalu_loaddoor_01', SPOT, 'back');
    await goTo(ctx, b, CAIUS_HOUSE, 'away', { via: ROCK });
    const there = await a.waitFor(standingExpr(FOE), LONG, FOE).then(() => true, () => false);
    if (!there) return judgeOwner({ shown: false });
    const at = await rowOf(a, FOE);
    await a.cmd(`snapto:${Math.round(at.x) + 90},${Math.round(at.y)},${Math.round(at.z) + 20}`);
    await ctx.sleep(3_000);
    return judgeOwner({ shown: true, blows: await blowsWithin(ctx, OWNER_MS, true) });
  });
  if (!second.unjudged) ofPlayer(ctx, P, 342301, a, second.wrong ?? null, second.held);
  const open = [first.unjudged, second.unjudged].filter(Boolean);
  if (open.length) throw new Unjudged(open.join('; ')); // a fault before it stays a FAIL (_parts.mjs)
}
export const PARTS = { 342301: parted };
export const LOOKS = { 342301: [[], [FOE, BOTH], /private_spawn|actor_spawn|db_assassin1|guar_pack/] };

export default (ctx) => runParts(ctx, SPOT.cell, { id: 's2426', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2426_ONLY);
