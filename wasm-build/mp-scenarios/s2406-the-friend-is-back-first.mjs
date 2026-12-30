// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2406: THE FRIEND IS BACK FIRST AND THE LEAD IS STILL THE LEADER'S (OT3-3541, finding 2623). A party of two in Seyda Neen; for the leader Vodunius Nuccius has gone, for the friend he stands there.
//   262301  the leader stops, the friend a few seconds later. Both are away for longer than the lead waits. The friend is back first, the leader some seconds after. Wanted: the leader has the lead on both
//           pages, and the friend sees the leader's world (Vodunius is gone), and again 10 s later.
//   262302  the counter-case: the leader stops and the friend plays on. When the time is over, and not before, the friend has the lead, and keeps it when the leader is back: the leader sees the friend's world.
// THE TIME IS SHORTENED: [limits] partyLeadGraceSec is 90 here and 120 live, for both builds. It must be longer than the end of one load and the whole of another: the leader's page begins to load when the friend's
//   loading screen is gone, and the new time runs from the friend's return.
// CONTROL on images without the mend (server): 262301 red, the leader "has lost the lead", with party.lead_away within some 2 s of the friend's return. 262302 is green on both builds: it shows that the mend did not take
//   away what the time is for, and it is no proof of the mend.
// NOT JUDGED, 262301: the friend stopped too soon after the leader (the time had not begun) or too late (the lead had passed by itself); they were not away long enough; the leader was back first, or so soon after the friend that no pass of the server lay between; the leader's page
//   took so long that the lead passed in the new time, as it should. 262302: the friend's page was gone in between. Both: the two worlds did not differ before, or did not become one in the party.
// SEAMS (logged): the quest's stages by quest:, and setenabled: if the script has not put Vodunius away by then (s437); the party by its hooks; a page is closed as a closed tab is, and comes back in a new browser
//   with the same account. NOT PLAYED: a party lined up on somebody else than the leader, a bot, a restart of the server (party.test.ts "finding 2623").
// THE MEND IS ON ot3-jan-quest and in the join: where it is not in the tree 262301 is played only when named, S2406_ONLY=262301.
// RETAIL DATA, phase tables, managed peer, TEST_HOOKS. About 6 and 5 minutes, a guess from s437. Unrun at commit time. Pinned by server/test/s2406plan.test.ts.
import { SEYDA, STEP, VODUNIUS, acctName, goneExpr, partyUp, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, partySizeExpr } from './_journey.mjs';
import { seam, stageByHook } from './_trib.mjs';
import { Unjudged, inTree, ofPlayer, players, runParts, tablesEnv, until } from './_parts.mjs';

export const GRACE_MS = 90_000, TICK_MS = 2_000;
export const managedPeer = true;
export const serverRules = `\n[limits]\npartyLeadGraceSec = ${GRACE_MS / 1000}\n`;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
export const CLAIMS = { 262301: 'the leader keeps the lead when both were away and the friend is back first', 262302: 'the lead passes to a friend who plays on without the leader' };
export const NEEDS = { 262301: ['server/src/core/social.ts', 'private readonly nobodyHere = new Map<number, number>();'] };
export const { ORDER, EXTRA } = inTree([262301, 262302], NEEDS);
export const LIMIT_MS = { 262301: 12 * 60_000, 262302: 11 * 60_000 };
const V = VODUNIUS.id, LOOK = [[VODUNIUS.quest], [V], /party\.|phase\.party_shift|player\.(join|leave)_world/];
export const LOOKS = { 262301: LOOK, 262302: LOOK };

const s = (ms) => `${Math.round(ms / 1000)} s`;
/** 262301: was it the moment meant? Times in ms, `passed`: when the lead passed after the friend was back, or null. null = yes, else why not. */
export function notTheMoment({ leftA, leftB, backB, backA, passed }) {
  if (![leftA, leftB, backB, backA].every(Number.isFinite)) return `the server did not say when each stopped and was back (${[leftA, leftB, backB, backA].join(', ')})`;
  if (leftB - leftA < 2 * TICK_MS) return `the friend stopped ${s(leftB - leftA)} after the leader: the time had not begun`;
  if (leftB - leftA > GRACE_MS - 2 * TICK_MS) return `the friend played on for ${s(leftB - leftA)}: the lead passes then`;
  if (backB - leftB < GRACE_MS + 2 * TICK_MS) return `they were away together for ${s(backB - leftB)} only`;
  if (backA <= backB) return 'the leader was back first';
  if (backA - backB < 2 * TICK_MS && passed === null) return `the leader was back only ${s(backA - backB)} after the friend: no pass of the server may lie between`;
  // The new time began when the friend was back. A lead that passed sooner is the fault, whenever the leader came.
  if (backA - backB > GRACE_MS - 2 * TICK_MS && !(passed !== null && passed - backB < GRACE_MS - 2 * TICK_MS)) return `the leader was back ${s(backA - backB)} after the friend: the lead may pass by then`;
  return null;
}
/** What is wrong on one page, or null. `lead`: this page's youLead; `him`: Vodunius is 'gone', as in the first leader's world, or 'there', as in the friend's; null: the page does not say. */
export function wrongFor({ lead, him }, want) {
  const off = [];
  if (lead !== want.lead) off.push(want.lead ? 'has lost the lead' : 'has the lead, and should not');
  if (him !== want.him) off.push(`Vodunius is ${him ?? 'not told of'}: it is not the world of the one who should lead`);
  return off.length ? off.join('; ') : null;
}
/** 262302: when the lead passed, `after` ms from the leader's leaving (null: never). null = in its time. */
export function passedWrong(after) {
  if (after === null) return 'the friend played on and never got the lead';
  return after < GRACE_MS - TICK_MS ? `the lead passed after ${s(after)}, before the time was over` : null;
}

const pageSays = async (c) => ({ lead: await c.eval(`JSON.parse(window.omw.state.party||'{}').youLead === true`) === true, him: await c.eval(goneExpr(V)) ? 'gone' : await c.eval(standingExpr(V)) ? 'there' : null });
/** The server's own words: when `name` came or went, or the lead passed, the first time at or after `from`. */
const when = (ctx, event, from, name = null) => {
  const e = srvEvents(ctx, event, 1e9).find((x) => Date.parse(x.ts) >= from && (name === null || String(x.name).toLowerCase() === name.toLowerCase()));
  return e ? Date.parse(e.ts) : null;
};
const stop = async (ctx, P, c, name) => {
  const t = Date.now();
  P.off(c);
  await c.close();
  const at = await until(ctx, () => when(ctx, 'player.leave_world', t, name), 60_000);
  if (!at) throw new Unjudged(`the server never saw ${name} leave`);
  return at;
};
const back = (ctx, P, label, boot) => ctx.launchClient(label, '', boot).then(async (c) => {
  P.on(c);
  await c.waitFor('window.omw.state.journalSynced === "true"', LONG, `${label}: the journal is there`);
  return c;
});

/** A leads B; Vodunius is gone for A alone, and for B since they are together. */
async function party(ctx, P, tag) {
  const { cs: [a, b], boot } = await P.setup('two players in Seyda Neen', () => players(ctx, P, tag, SEYDA, 2, { startCell: 'Seyda Neen' }));
  await P.setup('a party in which the two worlds differ', async () => {
    for (const c of [a, b]) await c.waitFor(standingExpr(V), LONG, `${c.name} sees Vodunius at the start`);
    await stageByHook(ctx, a, VODUNIUS.quest, VODUNIUS.stage, 'Vodunius has left, for A');
    if (!await until(ctx, () => a.eval(goneExpr(V)), 15_000)) {
      seam(ctx, a, 'Vodunius put away by setenabled:');
      await a.cmd(`setenabled:${V}:0`);
      await a.waitFor(goneExpr(V), STEP, 'Vodunius is gone for A');
    }
    await ctx.sleep(5_000); // A's fact is with the server
    if (!await b.eval(standingExpr(V))) throw new Unjudged('Vodunius is gone for B as well before there is a party');
    await partyUp(ctx, a, [[b, `${tag}-b`]]);
    await b.waitFor(goneExpr(V), STEP, "B sees A's world in the party");
    const [x, y] = [await pageSays(a), await pageSays(b)];
    if (!x.lead || y.lead) throw new Unjudged(`A does not lead the party (${JSON.stringify([x, y])})`);
    await ctx.sleep(3_000);
  });
  return { a, b, boot, names: [acctName(ctx, `${tag}-a`), acctName(ctx, `${tag}-b`)] };
}
/** Both pages, once they are right or `ms` is over. `want`: for [a, b], as for wrongFor. */
async function bothSay(ctx, cs, want, ms) {
  let got;
  await until(ctx, async () => { got = await Promise.all(cs.map(pageSays)); return got.every((g, i) => !wrongFor(g, want[i])); }, ms, 1_000);
  ctx.log(`   leader's page ${JSON.stringify(got[0])}, friend's page ${JSON.stringify(got[1])}`);
  return got;
}
async function judged(ctx, P, n, cs, want, held) {
  for (const c of cs) await P.setup(`${c.name} is in the party`, () => c.waitFor(partySizeExpr(2), STEP, `${c.name} sees the party of two`));
  let got = await bothSay(ctx, cs, want, 45_000);
  if (got.every((g, i) => !wrongFor(g, want[i]))) { await ctx.sleep(10_000); got = await bothSay(ctx, cs, want, 0); }
  if (got.some((g) => g.him === null)) throw new Unjudged('a page shows nobody in Seyda Neen');
  cs.forEach((c, i) => ofPlayer(ctx, P, n, c, wrongFor(got[i], want[i]), held[i]));
}

async function friendFirst(ctx, P, n) {
  const { a, b, boot, names } = await party(ctx, P, 'first');
  const cs = await P.setup('both stop, and the friend is back first', async () => {
    const leftA = await stop(ctx, P, a, names[0]);
    await ctx.sleep(8_000);
    const leftB = await stop(ctx, P, b, names[1]);
    ctx.log(`   the friend stopped ${s(leftB - leftA)} after the leader; both stay away`);
    await ctx.sleep(Math.max(0, leftB + GRACE_MS + 10_000 - Date.now()));
    const t = Date.now(), pages = [back(ctx, P, 'first-b', boot), back(ctx, P, 'first-a', boot)]; // one page loads after the other, in this order
    const [b2, a2] = await Promise.all(pages);
    const at = { leftA, leftB, backB: when(ctx, 'player.join_world', t, names[1]) ?? NaN, backA: when(ctx, 'player.join_world', t, names[0]) ?? NaN, passed: when(ctx, 'party.lead_away', t) };
    ctx.log(`   away together ${s(at.backB - leftB)}, the leader ${s(at.backA - at.backB)} after the friend; the lead ${at.passed ? `passed ${s(at.passed - at.backB)} after the friend was back` : 'did not pass'}`);
    const why = notTheMoment(at);
    if (why) throw new Unjudged(why);
    return [a2, b2];
  });
  await judged(ctx, P, n, cs, [{ lead: true, him: 'gone' }, { lead: false, him: 'gone' }], ['has the lead, and their own world', "follows the leader, in the leader's world"]);
}

async function friendStays(ctx, P, n) {
  const { a, b, boot, names } = await party(ctx, P, 'stay'), t = Date.now();
  const leftA = await P.setup('the leader stops', () => stop(ctx, P, a, names[0]));
  const at = await until(ctx, () => when(ctx, 'party.lead_away', leftA), GRACE_MS + 20_000);
  if (when(ctx, 'player.leave_world', t, names[1])) throw new Unjudged("the friend's page was gone in between");
  ctx.log(`   the lead ${at ? `passed ${s(at - leftA)} after the leader had stopped` : 'did not pass'}`);
  const wrong = passedWrong(at ? at - leftA : null);
  if (wrong) { ofPlayer(ctx, P, n, b, wrong); return; }
  const a2 = await P.setup('the leader is back', () => back(ctx, P, 'stay-a', boot));
  await judged(ctx, P, n, [a2, b], [{ lead: false, him: 'there' }, { lead: true, him: 'there' }], ["follows the friend, in the friend's world", 'has the lead, and their own world']);
}

export const PARTS = { 262301: (ctx, P) => friendFirst(ctx, P, 262301), 262302: (ctx, P) => friendStays(ctx, P, 262302) };

export default (ctx) => runParts(ctx, SEYDA, { id: 's2406', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2406_ONLY);
