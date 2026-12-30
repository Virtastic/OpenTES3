// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2427: PAID FOR, AND LEFT STANDING IN THE PIT (OT3-2275, finding 709, the rest). s2035 plays the sale itself.
//   70901. Whoever bought a slave of Savile Imayn's before January has paid, the slave's script has said its one word ("follow", doOnce 1), and nobody came along. The server hands him over when his buyer next comes
//          into the pit; until 25 December only if he stood on the spot of the sale. Here he stands where the game's file puts him, and no place of his is on record.
//          WANTED: some seconds after the buyer has come in he follows, and comes along to the market. ONCE: not again when they come back, nor at the next login. Ciralinde, who was not bought, stays.
//          RED WITHOUT THE MEND: he stands there for good.
// NOT JUDGED: the record does not say that he is paid for, or he follows already.
// HOOKED (logged as SEAM): the two locals of his script, as the sale's line and his script leave them; the ways.
// THE MEND IS ON ot3-jan-rest AND NOT YET HERE: until then this is played only when it is named (NEEDS): S2427_ONLY=70901. It needs the peer image (server).
// RETAIL DATA + phase tables + managed peer + TEST_HOOKS. About 5 minutes, a guess. Unrun at commit time. Pinned by server/test/s2427plan.test.ts.
import { SCRIPT_CLASSES_RULES, rowOf, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, relogFresh } from './_journey.mjs';
import { aiProbe } from './_companion.mjs';
import { away, brings, comesAlong } from './_errand.mjs';
import { runLine, seam } from './_trib.mjs';
import { Unjudged, inTree, low, players, recordOf, runParts, tablesEnv, until } from './_parts.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = { 70901: 'a slave I have paid for, whose place nobody wrote down, comes along at my next visit, once' };
export const NEEDS = { 70901: ['server/src/core/handovers.ts', "import { SLAVE_SALES } from './stuckrepair';"] };
export const { ORDER, EXTRA } = inTree([70901], NEEDS);
export const LIMIT_MS = { 70901: 12 * 60_000 };
export const timeoutMs = 20 * 60_000;

export const PIT = 'Tel Aruhn, Underground', SLAVE = 'manilian scerius', OTHER = 'ciralinde', SELLER = 'savile imayn';
/** Where he stands in the game's file, the way in, and the market above it, beside the seller. */
export const AT = { slave: { cell: PIT, stands: [-178, -2016, -105] }, door: { cell: PIT, at: [1030, -3217, 313] }, market: { cell: '15,5', at: [124024, 48097, 753] } };
/** As the sale's line (slaveStatus) and his script's one pass (doOnce) leave them. doOnce goes first, or his script would say "follow" now. */
export const PAID = [`set "${SLAVE}".doOnce to 1`, `set "${SLAVE}".slaveStatus to 2`];

const varOf = (vars, name) => Object.entries(vars ?? {}).find(([k]) => k.toLowerCase() === name)?.[1];
/** The refs in a record that are paid for and have said their word. */
export const paidIn = (doc) => Object.values(doc?.memberVars ?? {}).flatMap((cell) => Object.entries(cell).filter(([, v]) => varOf(v, 'slavestatus') === 2 && varOf(v, 'doonce') === 1).map(([ref]) => ref));
/** The server's hand-overs: how many reached him, how many did not, and for whom else there was one. */
export function handed(events) {
  const his = events.filter((e) => e.stage === 'bought' && low(e.actor) === SLAVE), came = his.filter((e) => e.outcome === 'forked' || e.outcome === 'already');
  return { came: came.length, tried: his.map((e) => e.outcome), others: [...new Set(events.filter((e) => e.stage === 'bought' && low(e.actor) !== SLAVE).map((e) => low(e.actor)))] };
}
const now = (ctx) => handed(srvEvents(ctx, 'quest.hand_over_again'));
const follows = (said) => /Follow/.test(said) && /player=true/.test(said);

async function paid(ctx, P) {
  let { cs: [c], boot } = await P.setup('the buyer in the pit, before one who is paid for', async () => {
    const r = await players(ctx, P, 's27', PIT, 1), [b] = r.cs;
    await b.waitFor(standingExpr(SLAVE), LONG, `${SLAVE} stands in the pit`);
    seam(ctx, b, `${PAID.join(', ')}: the sale was on an older version`);
    for (const line of PAID) await runLine(ctx, b, SLAVE, line);
    const doc = await recordOf(ctx, b.name, (d) => paidIn(d).length > 0, LONG);
    if (!doc) throw new Unjudged('the record does not say that he is paid for');
    const [ref] = paidIn(doc), place = Object.entries(doc.facts ?? {}).find(([cell]) => low(cell) === low(PIT))?.[1]?.[ref];
    if (place) throw new Unjudged(`there is something about him on record already: ${JSON.stringify(place).slice(0, 120)}`);
    const said = await aiProbe(b, SLAVE);
    if (follows(said) || now(ctx).tried.length) throw new Unjudged(`he follows already (${said})`);
    return r;
  });
  await P.setup('out to the market and in again', async () => {
    await away(ctx, c, SLAVE, AT.market, 'out');
    await c.waitFor(standingExpr(SELLER), LONG, SELLER);
    await ctx.sleep(4_000);
    await away(ctx, c, SELLER, AT.door, 'in again');
    await c.waitFor(standingExpr(SLAVE), LONG, `${SLAVE} still stands in the pit`);
  });
  await until(ctx, async () => now(ctx).came > 0, 30_000);
  const h = now(ctx);
  if (!h.came) throw new Error(`he is paid for and stands in the pit with nobody to walk with: the server ${h.tried.length ? `tried to hand him over (${h.tried.join(', ')})` : 'did not hand him over'} (finding 709)`);
  await comesAlong(ctx, P, c, SLAVE);
  const at = await rowOf(c, SLAVE);
  if (at) await c.cmd(`snapto:${Math.round(at.x) + 80},${Math.round(at.y)},${Math.round(at.z) + 20}`);
  await ctx.sleep(4_000);
  await brings(ctx, c, SLAVE, AT.market, 'out with him');
  await comesAlong(ctx, P, c, SLAVE);

  await P.setup('in again with him', async () => { await ctx.sleep(4_000); await away(ctx, c, SLAVE, AT.door, 'in again with him'); });
  await ctx.sleep(16_000); // the server would say it 3 and 12 seconds after they came in
  c = await P.setup('a login in the pit', async () => { const again = await relogFresh(ctx, c, 's27-a', boot); P.on(again); await again.waitFor(standingExpr(OTHER), 120_000, `${OTHER} is on the screen after the login`); return again; });
  await ctx.sleep(16_000);
  const end = now(ctx);
  if (end.came !== 1) P.fault(`he was handed over ${end.came} times, not once (${end.tried.join(', ')})`);
  if (end.others.length) P.fault(`handed over and never bought: ${end.others.join(', ')}`);
  if (!(await c.waitFor(standingExpr(SLAVE), LONG, SLAVE).then(() => true, () => false))) P.fault('he is gone after the login');
  else await comesAlong(ctx, P, c, SLAVE);
  if (follows(await aiProbe(c, OTHER))) P.fault(`${OTHER}, whom nobody bought, follows as well`);
  ctx.log(`   handed over ${end.came} time(s); tries: ${end.tried.join(', ')}`);
}
export const PARTS = { 70901: paid };
export const LOOKS = { 70901: [[], [SLAVE, OTHER], /hand_over|phase\.escort|c:177002:/] };

export default (ctx) => runParts(ctx, AT.market.cell, { id: 's2427', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2427_ONLY);
