// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2373: WHAT LIES IN A HOME LIES IN ITS OWNER'S STORY (finding 2363, OT3-3346), [rules] homeThingsApart = true. Three players in Indarys Manor: A has built it, B is A's friend and guest, C, who is
// in no party, walks in as a passer-by. One run, three passes over the same floor, the server started anew between them:
//   OFF (the control, what players have). A lays down a dagger, B a gift for A, C a bottle: each sees all three, and A may not take the gift. When that is not so, both parts are NOT JUDGED.
//   ON, over that old home. 236301:
//     - A sees the dagger, not C's bottle; C sees the bottle and nothing else, and does not get the dagger by asking for it; B, the guest, sees A's dagger and B's own old gift.
//     - B picks the old gift up and lays it down again: now A sees it and takes it, and it is gone for B.
//     - B lays down a second one and takes it back. B lays down a third, and the party parts: B goes on seeing the third and no longer A's dagger; A sees both.
//   OFF AGAIN. 236302: dagger, third gift and bottle lie there once each, for all three to see; A takes the dagger, B the third gift, C the bottle.
// RED: something of another's story is seen, something is lost, or there twice.
// HOOKED (logged as SEAM): the stronghold's stage and number, House Redoran for all three (Banden Indarys strikes at everybody else, s1185), the way in, the things themselves (give:).
// The laying down is the player's own drop, the taking the page's own request (takenet:).
// THE SWITCH IS ON ot3-jan-walk AND NOT YET HERE: until then the scenario is a SKIP, and NOT JUDGED when it is named (S2373_ONLY=236301,236302).
// NOT PLAYED: the factor's estate, both reaching for one thing as they part, the limits of 2000, a Mark set inside (homeroom2363.test.ts, homeparty2363.test.ts).
// Pinned to the retail files by server/test/s2373plan.test.ts. RETAIL DATA + phase tables + managed peer + TEST_HOOKS. About 9 minutes, a guess from s1703. Unrun at commit time.
import { RETAIL, SCRIPT_CLASSES_RULES, partyUp } from './_phase.mjs';
import { STEP, countOf, give } from './_journey.mjs';
import { scriptMove, seamRank } from './_contract.mjs';
import { globalByHook, stageByHook } from './_trib.mjs';
import { Unjudged, inTree, leftOut, tablesEnv, until, wantedOf } from './_parts.mjs';
import { rulesOff, turn } from './_switch.mjs';
import { verdicts } from './_verdicts.mjs';

export const APART = [['rules', 'homeThingsApart', 'false', 'true']];
export const managedPeer = true;
export const serverRules = `${SCRIPT_CLASSES_RULES}\n${rulesOff(APART)}`;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const CLAIMS = {
  236301: "in a home each sees their own and their host's things, a gift is the host's to take, and a party that parts leaves each with their own",
  236302: 'switched off again, everything lies there as before, once',
};
const HOME = ['server/src/core/homethings.ts', 'export const seenAtHome'];
export const NEEDS = { 236301: HOME, 236302: HOME };
export const { ORDER, EXTRA } = inTree([236301, 236302], NEEDS);

const START = "Seyda Neen, Arrille's Tradehouse";
export const MANOR = { cell: 'Indarys Manor', at: { x: 124, y: 7, z: -940 }, quest: 'hr_stronghold', stage: 300, built: 6 }; // where its street door lands (s1703)
export const THINGS = { a: 'iron dagger', gift: 'iron tanto', c: 'misc_com_bottle_01', second: 'iron shortsword', third: 'iron club' };
const nets = async (c) => JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'));
const seesIt = async (c, id) => id in await nets(c);
/** How often `rec` lies there on c's screen. */
const lies = async (c, rec) => Object.values(await nets(c)).filter((r) => String(r).toLowerCase() === rec).length;

/** `c` lays `rec` down; the number of the thing. */
async function lay(ctx, c, rec, has = false) {
  if (!has) await give(ctx, c, rec);
  await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `${c.name}: the server has it`);
  const before = await nets(c);
  await c.cmd(`drop:${rec}`);
  const id = await until(ctx, async () => Object.entries(await nets(c)).find(([k, r]) => !(k in before) && String(r).toLowerCase() === rec)?.[0], STEP);
  if (!id) throw new Unjudged(`${c.name} could not lay down ${rec}`);
  await ctx.sleep(3_000);
  return id;
}
/** `c` asks for the thing `id`; did it come into the pack? */
async function take(ctx, c, rec, id) {
  const had = await countOf(c, rec);
  await c.cmd(`takenet:${id}`);
  return await until(ctx, async () => (await countOf(c, rec)) > had, 10_000) === true;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const wanted = wantedOf(process.env.S2373_ONLY, ORDER, EXTRA);
  if (!process.env.S2373_ONLY) leftOut(ctx, EXTRA, NEEDS);
  if (!wanted.length) return;
  if (!ctx.startSimPeer('-5,9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS), T = THINGS, faults = [];
  /** Each of `rows` = [who, what, id, whether they see it]; a wrong one is a fault. Waits up to 20 s for it to be so. */
  const see = async (when, rows) => {
    const wrong = async () => { const out = []; for (const [c, what, id, want] of rows) if (await seesIt(c, id) !== want) out.push(`${c.name} ${want ? 'does not see' : 'sees'} ${what}`); return out; };
    await until(ctx, async () => (await wrong()).length === 0, 20_000, 1_000);
    const out = await wrong();
    ctx.log(`${when}: ${out.length ? out.join('; ') : 'as it should be'}`);
    faults.push(...out.map((w) => `${when}: ${w}`));
    return out;
  };
  const check = (ok, what) => { if (!ok) faults.push(what); };
  const judge = (n) => { if (faults.length) v.fail(n, faults.splice(0).join(' | ')); else v.ok(n); };
  await v.play(async () => {
    const [a, b, c] = await v.need('three in the manor, B as the guest of A', async () => {
      const cs = await Promise.all(['a', 'b', 'c'].map((x) => ctx.launchClient(`home-${x}`, '', { retail: true, joinTimeoutMs: 420_000, startCell: START })));
      for (const x of cs) await x.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, `${x.name} settled`);
      for (const x of cs) await seamRank(ctx, x, 'redoran', 3, 'the join and the promotions are not played');
      await stageByHook(ctx, cs[0], MANOR.quest, MANOR.stage, 'the building is not played');
      await globalByHook(ctx, cs[0], 'Stronghold', MANOR.built, 'the building is not played');
      await ctx.sleep(2_000);
      for (const [i, x] of cs.entries()) await scriptMove(ctx, x, 'arrille', `Player->PositionCell ${MANOR.at.x + 45 * (i - 1)} ${MANOR.at.y} ${MANOR.at.z} 0 "${MANOR.cell}"`, new RegExp(`^${MANOR.cell}$`, 'i'), `into ${MANOR.cell}`);
      await partyUp(ctx, cs[0], [[cs[1], 'home-b']]);
      return cs;
    });
    // --- Off: one floor for everybody.
    const [dagger, gift, bottle] = await v.need('today: all three things for all three, and the gift is not for A to take', async () => {
      const ids = [await lay(ctx, a, T.a), await lay(ctx, b, T.gift), await lay(ctx, c, T.c)];
      const wrong = await see('off', [a, b, c].flatMap((x) => ids.map((id, i) => [x, [T.a, T.gift, T.c][i], id, true])));
      faults.splice(0);
      if (wrong.length) throw new Error(`the control is not as it should be: ${wrong.join('; ')}`);
      if (await take(ctx, a, T.gift, ids[1])) throw new Error('A could take the gift with the switch off');
      return ids;
    });
    // --- On, over what lies there.
    await v.need('the switch on', async () => { await turn(ctx, APART, true, [a, b, c]); await ctx.sleep(5_000); });
    let third;
    try {
      await see('on, over the old home', [[a, 'the own dagger', dagger, true], [a, "the passer-by's bottle", bottle, false], [c, 'the own bottle', bottle, true], [c, "A's dagger", dagger, false], [c, "B's gift", gift, false],
        [b, "A's dagger", dagger, true], [b, 'the own old gift', gift, true]]);
      check(!(await take(ctx, c, T.a, dagger)) && await seesIt(a, dagger), "the passer-by took A's dagger");
      if (await take(ctx, b, T.gift, gift)) {
        const again = await lay(ctx, b, T.gift, true);
        await see('the gift laid down again', [[a, 'the gift', again, true], [b, 'the own gift', again, true], [c, 'the gift', again, false]]);
        check(await take(ctx, a, T.gift, again), 'A cannot take the gift laid down for A');
        await see('A has taken it', [[b, 'the gift that A has', again, false]]);
      } else check(false, 'B cannot pick up the own old gift');
      const second = await lay(ctx, b, T.second);
      check(await take(ctx, b, T.second, second), 'B cannot take back what B has just laid down');
      third = await lay(ctx, b, T.third);
      await see('a third one', [[a, 'the third', third, true]]);
      await b.cmd('social:PartyLeave:');
      await b.waitFor("(JSON.parse(window.omw.state.party||'{}').members||[]).length === 0", STEP, 'B has left the party');
      await see('the party has parted', [[b, 'the own third', third, true], [b, "A's dagger", dagger, false], [a, 'the own dagger', dagger, true], [a, 'the third', third, true], [c, 'the own bottle', bottle, true]]);
    } catch (e) { if (faults.length) judge(236301); throw e; } // what was seen before it broke off counts
    judge(236301);
    // --- Off again.
    await v.need('the switch off again', async () => { await turn(ctx, APART, false, [a, b, c]); await ctx.sleep(5_000); });
    await see('off again', [a, b, c].flatMap((x) => [[x, T.a, dagger, true], [x, T.third, third, true], [x, T.c, bottle, true]]));
    for (const x of [a, b, c]) for (const rec of [T.a, T.third, T.c]) check(await lies(x, rec) === 1, `${rec} lies there ${await lies(x, rec)} times for ${x.name}`);
    for (const [x, rec, id] of [[a, T.a, dagger], [b, T.third, third], [c, T.c, bottle]]) check(await take(ctx, x, rec, id), `${x.name} cannot take the own ${rec}`);
    judge(236302);
    for (const x of [a, b, c]) if (x.luaErrors().length) ctx.log(`Lua errors of ${x.name} (printed, not judged): ${x.luaErrors().slice(0, 3).join(' | ')}`);
  });
}
