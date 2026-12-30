// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2498: A QUEST'S RING IS YOURS AGAIN WHEN THE QUEST IS OVER (finding 3853, reported by a player on 28 December). Fargoth's Engraved Ring of Healing could be neither dropped nor sold, for ever.
// Two parts, each with one player in Arrille's Tradehouse who has two of them:
//   385301  before the quest is over: a drop and a sale are refused, and both rings are in the pack still (OT3-410). Holds without the mend too.
//   385302  WANTED: after it (MS_FargothRing 100) one lies on the floor and the other is Arrille's. RED WITHOUT THE MEND.
// SEAMS (logged): the rings by give:, both stages by quest:, the sale by the barter: hook (s320's way).
// RETAIL DATA, real tables (the image's, with boundQuests), managed peer, TEST_HOOKS. One client at a time, about 2 minutes each. Pinned by server/test/s2498plan.test.ts.
import assert from 'node:assert/strict';
import { countOf, countUntil, give } from './_journey.mjs';
import { loose } from './_pack.mjs';
import { STEP } from './_phase.mjs';
import { seam, stageByHook } from './_trib.mjs';
import { players, runParts, tablesEnv, until } from './_parts.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 18 * 60_000;
export const CLAIMS = { 385301: 'a quest\'s ring stays with its holder while the quest is on', 385302: 'and is theirs to drop and to sell when it is over' };
export const ORDER = [385301, 385302], EXTRA = [], NEEDS = {};
export const LIMIT_MS = { 385301: 8 * 60_000, 385302: 8 * 60_000 };
export const RING = 'ring_keley', QUEST = 'ms_fargothring', ON = 10, OVER = 100, SHOP = "Seyda Neen, Arrille's Tradehouse", TRADER = 'arrille';
const SAID = [[QUEST], [TRADER], /bound_drop_refused|world\.(drop|object)|container/];
export const LOOKS = { 385301: SAID, 385302: SAID };

/** `kept`: rings in the pack after the try; `said`: the server's word for it. null = right, else what is wrong. */
export function judge(over, { drop, sale }) {
  if (over) return !drop.lies ? 'the ring does not lie on the floor' : drop.kept !== 1 ? `${drop.kept} rings in the pack after one was laid down, not 1`
    : sale.refused ? 'the sale was refused as bound' : sale.kept !== 0 ? `${sale.kept} rings in the pack after the sale, not 0` : null;
  return drop.lies ? 'a ring lies on the floor' : drop.kept !== 2 ? `${drop.kept} rings in the pack after the refused drop, not 2`
    : !sale.refused ? 'the sale was not refused' : sale.kept !== 2 ? `${sale.kept} rings in the pack after the refused sale, not 2` : null;
}

async function tries(ctx, a, had) {
  const lying = async () => Object.values(await loose(a)).includes(RING), no = () => a.logMatches(/container op rejected: bound/).length;
  await a.cmd(`drop:${RING}`);
  const lies = await until(ctx, lying, 12_000);
  await ctx.sleep(4_000); // a refused one comes back into the pack
  const drop = { lies: !!lies && await lying(), kept: await countOf(a, RING) };
  const was = no();
  await a.cmd(`barter:open:${TRADER}`);
  await a.waitFor('(window.omw.state.barterGold||"") !== ""', STEP, 'the barter window');
  await a.cmd(`barter:sell:${RING}`);
  await ctx.sleep(4_000);
  await a.cmd('barter:close');
  await ctx.sleep(4_000);
  const sale = { refused: no() > was, kept: await countUntil(ctx, a, RING, (n) => n !== drop.kept || no() > was, 6_000) };
  ctx.log(`   ${had}: ${JSON.stringify({ drop, sale })}`);
  return { drop, sale };
}

async function part(ctx, P, tag, stage, why) {
  const { cs: [a] } = await P.setup("one player at Arrille's", () => players(ctx, P, tag, SHOP, 1));
  await P.setup(`two rings, ${QUEST} ${stage}`, async () => {
    seam(ctx, a, `two ${RING} by give:`);
    await give(ctx, a, RING, 2);
    await stageByHook(ctx, a, QUEST, stage, why);
    await ctx.sleep(3_000); // the server has both
  });
  const wrong = judge(stage === OVER, await tries(ctx, a, why));
  assert.equal(wrong, null, wrong);
}

export const PARTS = {
  385301: (ctx, P) => part(ctx, P, 'on', ON, 'Fargoth has asked for it'),
  385302: (ctx, P) => part(ctx, P, 'over', OVER, 'Fargoth has had his answer'),
};

export default async (ctx) => runParts(ctx, '-2,-9', { id: 's2498', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2498_ONLY);
