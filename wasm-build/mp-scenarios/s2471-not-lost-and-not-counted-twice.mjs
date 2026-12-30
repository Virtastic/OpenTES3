// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2471: WHAT IS ONE'S OWN STAYS SO: the house a quest gave, the kill a friend had credited. (Part 253901, finding 2539, waits for its mend.)
//   262101  finding 2621 (OT3-3539): A has the house the Skaal give (BM_SkaalAttack 100) and lays a dagger down in it; B, who has nothing to do with it, cannot take it and A can. RED on Christmas: B has it.
//   259601  finding 2596 (OT3-3557): two friends at FG_CorprusStalker 30. A kills the creature while B is away; B is back in the shop for Berwen's thanks (90), and they reach both. A leaves, and B meets it alive in the shop and kills it: ONE on B's count, and Hrundi pays.
//           RED on Christmas: two on the count, and Hrundi has no line for B.
// CONTROLS, else NOT JUDGED: 262101 B can take back what B has laid down there; 259601 B had stage 90 and one on the count before
//   the own kill, and the creature stood there for B.
// SEAMS (logged): the stages by quest:, the guild by faction:, the dagger by give:, the trips by PositionCell, hitn: blows, health kept full.
// NOT PLAYED: the hundred things of one's own in the house; a friend as a guest there (a switch, off); the other six who die only once (phasefork.test.ts).
// The mends are SERVER ONLY. RETAIL DATA (262101 with Bloodmoon) + phase tables + managed peer + TEST_HOOKS, script classes on. About 5 and 12 minutes, guesses. Unrun at commit time. server/test/s2471plan.test.ts.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { slay } from './_daedric.mjs';
import { countOf, goldOf, goodbye, pickTopic, talkTo, teachTopic } from './_dialogue.mjs';
import { settledTallyOf } from './_dayone.mjs';
import { LONG, STEP, cellOf } from './_journey.mjs';
import { BOOT, ROOT, SCRIPT_CLASSES_RULES, partyUp, srvEvents, standingExpr } from './_phase.mjs';
import { jump, seam, stageByHook, stageNow, stageWithin } from './_trib.mjs';
import { Unjudged, inTree, low, ofPlayer, players, runParts, strong, tablesEnv, until } from './_parts.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
export const CLAIMS = {
  262101: 'what the owner lays down in the house the Skaal give is not for others to take',
  259601: 'a creature a friend\'s kill was credited for does not count twice, and the quest is paid',
};
export const NEEDS = {
  262101: ['server/src/plugins/builtin/strongholds.ts', "quest: 'bm_skaalattack', from: 100"],
  259601: ['server/src/core/worldstate.ts', 'if (this.diesOnce?.(recordId) === true) {'],
};
export const { ORDER, EXTRA } = inTree([262101, 259601], NEEDS);
export const LIMIT_MS = { 262101: 12 * 60_000, 259601: 22 * 60_000 };
export const HOUSE = { cell: "Skaal Village, The Blodskaal's House", quest: 'bm_skaalattack', stage: 100, trophy: 'iron dagger', junk: 'misc_com_bottle_01' };
export const FG = { quest: 'fg_corprusstalker', shop: 'Tel Mora, Berwen: Trader', trader: 'berwen', counter: { x: -228, y: -3, z: 218 }, beast: 'corprus_stalker_fgcs', upstairs: { x: -66, y: 75, z: 424 },
  hall: "Sadrith Mora, Wolverine Hall: Fighter's Guild", smith: 'hrundi', forge: { x: 120, y: 61, z: 14 }, topic: 'corprus stalker', thanks: '3267798452975215272', pays: 500 };
export const LOOKS = {
  262101: [[HOUSE.quest], [], /home_drop_not_yours|world\.(drop|take|object)|player\.join/],
  259601: [[FG.quest], [FG.beast, FG.trader, FG.smith], /quest\.party_credit|world\.kill|phase\.variant_death/],
};
const nets = async (c) => Object.keys(JSON.parse(String(await c.eval('window.omw.state.netObjects||"{}"'))));
const acked = (c) => c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `${c.name}: the server knows of it`);

/** `c` gives itself `item` and lays it down; the number of the thing, as `seen` (another page) shows it. */
async function laysDown(ctx, c, item, seen) {
  if (await countOf(c, item)) throw new Unjudged(`${c.name} had a ${item} before`);
  await c.cmd(`give:${item}`);
  if (!await until(ctx, async () => await countOf(c, item) === 1, 15_000)) throw new Unjudged(`${c.name} has no ${item}`);
  await acked(c);
  const had = new Set(await nets(seen));
  await c.cmd(`drop:${item}`);
  let id;
  if (!await until(ctx, async () => (id = (await nets(seen)).find((k) => !had.has(k))), STEP)) throw new Unjudged(`${seen.name} does not see the ${item} on the floor`);
  await until(ctx, async () => await countOf(c, item) === 0, 10_000);
  return id;
}
/** `c` picks `id` up; does it have an `item` more within ten seconds, and still five seconds later? */
async function takes(ctx, c, id, item) {
  const had = await countOf(c, item);
  await c.cmd(`takenet:${id}`);
  if (!await until(ctx, async () => await countOf(c, item) > had, 10_000)) return false;
  await ctx.sleep(5_000); // a refused one goes back
  return await countOf(c, item) > had;
}

export const PARTS = {
  async 262101(ctx, P) {
    const { cell, quest, stage, trophy, junk } = HOUSE;
    const { a, b, id } = await P.setup('a dagger on the floor of the house', async () => {
      if (!existsSync(join(ROOT, 'play', 'mwdata', 'Bloodmoon.esm'))) throw new Unjudged('no Bloodmoon.esm');
      const boot = { ...BOOT, startCell: cell }; // nobody lives there: players() would wait for people
      const [a, b] = await Promise.all(['a', 'b'].map((x) => ctx.launchClient(`house-${x}`, '', boot).then((c) => { P.on(c); return c; })));
      for (const c of [a, b]) {
        await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: the journal is there`);
        await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, `${c.name} has settled`);
        await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(low(cell))}`, 120_000, `${c.name} is in the house`);
      }
      await stageByHook(ctx, a, quest, stage, 'the siege is over and the house is A\'s');
      seam(ctx, b, `a ${junk} by give:, laid down and taken back`);
      if (!await takes(ctx, b, await laysDown(ctx, b, junk, b), junk)) throw new Unjudged('B cannot even take back what is B\'s: the hand does not work here');
      seam(ctx, a, `a ${trophy} by give:`);
      const id = await laysDown(ctx, a, trophy, b);
      if (await countOf(b, trophy)) throw new Unjudged(`B had a ${trophy} before`);
      return { a, b, id };
    });
    const stolen = await takes(ctx, b, id, trophy);
    if (!stolen && !srvEvents(ctx, 'world.home_drop_not_yours', 1e9).some((e) => String(e.player).toLowerCase() === b.name.toLowerCase())) throw new Unjudged("the server never refused B's hand: it did not reach the dagger");
    ofPlayer(ctx, P, 262101, b, stolen && `B, who has nothing to do with the house, took A's ${trophy} from its floor`, `A's ${trophy} stayed on the floor`);
    if (stolen) return;
    const back = await takes(ctx, a, id, trophy);
    ofPlayer(ctx, P, 262101, a, back ? null : `A cannot take the own ${trophy} back`, `A has taken the own ${trophy} back`);
  },

  async 259601(ctx, P) {
    const { quest, shop, trader, counter, beast, upstairs, hall, smith, forge, topic, thanks, pays } = FG;
    const b = await P.setup('A kills it and B, who is away, is credited', async () => {
      const { cs: [a, b] } = await players(ctx, P, 'stalker', shop, 2);
      await strong(ctx, P, [a, b]);
      for (const c of [a, b]) {
        seam(ctx, c, 'Fighters Guild, rank 3, by faction:');
        await c.cmd('faction:fighters guild:3');
        for (const s of [10, 30]) await stageByHook(ctx, c, quest, s, "Hrundi's and Berwen's words");
        await teachTopic(c, topic);
      }
      await partyUp(ctx, a, [[b, 'stalker-b']]);
      await jump(ctx, b, trader, hall, forge, 'B is not there when it dies');
      await jump(ctx, a, trader, shop, upstairs, 'up to the creature');
      await slay(ctx, a, beast);
      await ctx.sleep(5_000);
      if (await settledTallyOf(b, beast)) throw new Unjudged("A's kill was on B's count before any credit");
      await jump(ctx, a, trader, shop, counter, 'down again: where the shop door leads');
      await jump(ctx, b, smith, shop, { ...counter, x: counter.x + 60 }, "B is back for Berwen's thanks: a credit goes to friends who are near");
      for (const c of [a, b]) await c.waitFor(standingExpr(trader), LONG, `${c.name} sees Berwen`);
      ctx.log(`   at the thanks A is in "${await cellOf(a)}", B in "${await cellOf(b)}"`);
      await talkTo(ctx, a, trader);
      await pickTopic(a, topic, { expectInfo: thanks });
      await goodbye(a).catch(() => {});
      if (!await stageWithin(b, quest, 90, STEP)) throw new Unjudged(`B was not credited with ${quest} 90 (${await stageNow(b, quest)})`);
      if (!await until(ctx, async () => await settledTallyOf(b, beast) === 1, 20_000)) throw new Unjudged('the credit brought B no count');
      await jump(ctx, a, trader, hall, { ...forge, y: forge.y + 80 }, 'A leaves the shop');
      await jump(ctx, b, trader, shop, upstairs, 'B goes up alone');
      if (!await until(ctx, () => b.eval(standingExpr(beast)), 60_000)) throw new Unjudged("the creature does not stand in B's world");
      await slay(ctx, b, beast);
      await ctx.sleep(8_000);
      return b;
    });
    const n = await settledTallyOf(b, beast);
    ofPlayer(ctx, P, 259601, b, n !== 1 && `credited with one ${beast}, killed it, and has ${n} on the count`, 'one on the count after the credit and the own kill');
    const gold = await P.setup('B goes to Hrundi', async () => {
      await jump(ctx, b, trader, hall, forge, 'to Hrundi');
      const gold = await goldOf(b);
      await talkTo(ctx, b, smith);
      return gold;
    });
    const r = await pickTopic(b, topic, { allowFail: true });
    const paid = await stageWithin(b, quest, 100, 15_000), more = await goldOf(b) - gold;
    await goodbye(b).catch(() => {});
    ofPlayer(ctx, P, 259601, b, paid && more >= pays ? null : `Hrundi does not pay: ${quest} ${await stageNow(b, quest)}, ${more} gold, ${r.ok ? `line ${r.info}` : r.result}`, `Hrundi paid ${more} gold, ${quest} 100`);
  },
};

export default (ctx) => runParts(ctx, '17,4', { id: 's2471', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2471_ONLY);
