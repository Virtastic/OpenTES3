// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2362: A FRIEND WHO IS DONE WITH HER KILLS THE ONE YOU STILL HAVE TO TALK TO (finding 2271, OT3-3420). Two friends in a party in the Balmora Guild of Mages, on
// the main quest: A has the notes of Sharn gra-Muzgob (A1_4_MuzgobInformant 20, past her last line), B has brought her the skull and still has to ask her (15).
// A kills her beside B, who strikes no blow. Both go to Caius's house; B comes back alone.
// WANTED: she stands there for B, answers "nerevarine cult" by a real click (20) and hands over her notes. The server counts her death for A, not for B.
// RED WITHOUT THE MEND: she is dead for B as well, and B's main quest ends here.
// HOOKED (logged as SEAM): the two stages (her errand and the skull are played in s1100), more health, the trips. Blows by hitn:.
// NOT JUDGED: a setup that did not come about; B never saw her fall (then no death was shared with B, and nothing was put to the test).
// NOT PLAYED: the other speakers with a [first, last] row in story-talk.json (same code; finishedkiller2271.test.ts has the rule, also for a leader who is not the killer); and
// B coming back while A, who leads, still stands in the guild: B then sees A's world, in which she lies dead ([rules] partyTarget).
// Pinned to the retail files by server/test/s2362plan.test.ts. RETAIL DATA + phase tables + managed peer + TEST_HOOKS.
// About 3 minutes, a guess from s1100; 6 at the most. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, SCRIPT_CLASSES_RULES, deadOrGoneExpr, killUntil, partyUp, standingExpr } from './_phase.mjs';
import { LONG, countOf, pick } from './_journey.mjs';
import { noDeath } from './_bm2.mjs';
import { CAIUS_HOUSE, besideNpc, goTo } from './_mq.mjs';
import { converse, reaches, stageByHook, stageNow } from './_trib.mjs';
import { Unjudged, playParts, players, recordOf, strong, tablesEnv, wantedOf } from './_parts.mjs';

export const managedPeer = true;
export const serverRules = `${SCRIPT_CLASSES_RULES}\n[rules]\npartyCredit = "adjacent"\n`;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = { 2271: 'a friend past the quest killed her, and she still stands there for the one who has to talk to her' };
export const ORDER = [2271];
export const LIMIT_MS = { 2271: 6 * 60_000 };
export const timeoutMs = 8 * 60_000;
export const SHARN = { who: 'sharn gra-muzgob', quest: 'a1_4_muzgobinformant', done: 20, open: 15, topic: 'nerevarine cult', info: '2436419953283993854', gives: 'bk_a1_4_sharnsnotes',
  cell: 'Balmora, Guild of Mages', at: [488, -1676, -727], via: 'in_hlaalu_hall_stairsl', outside: 'in_hlaalu_loaddoor_01' };
const GUILD = besideNpc(SHARN.cell, SHARN.at);

export const PARTS = {
  async 2271(ctx, P) {
    const S = SHARN;
    const [a, b] = await P.setup('A is done with her, B is not', async () => {
      const { cs } = await players(ctx, P, 's62', S.cell);
      await Promise.all(cs.map((c, i) => goTo(ctx, c, GUILD, 'beside her', { via: S.via, i })));
      await Promise.all(cs.map((c) => c.waitFor(standingExpr(S.who), LONG, `${c.name} sees ${S.who}`)));
      await strong(ctx, P, cs, 4);
      await stageByHook(ctx, cs[0], S.quest, S.done, 'her errand is played in s1100');
      await stageByHook(ctx, cs[1], S.quest, S.open, 'her errand is played in s1100');
      return cs;
    });
    await P.setup('A kills her beside B', async () => {
      await partyUp(ctx, a, [[b, 's62-b']]);
      await b.waitFor('JSON.parse(window.omw.state.phaseShift||"{}").viewing === "party"', LONG, "B stands in A's world");
      const k = await killUntil(ctx, a, S.who, { dmg: 900, every: 1_000, budgetMs: 60_000 });
      assert.ok(k.n >= 0, `she never died from A's blows (${k.why ?? k.how})`);
      await b.waitFor(deadOrGoneExpr(S.who), 20_000, 'B sees her dead');
      await ctx.sleep(4_000);
      for (const c of [a, b]) noDeath(ctx, c.name, 'in the guild');
      const own = await stageNow(b, S.quest);
      if (own !== S.open) throw new Unjudged(`B's ${S.quest} is ${own} after the kill, not ${S.open}`);
    });
    await P.setup('both leave, B comes back alone', async () => {
      await Promise.all([a, b].map((c, i) => goTo(ctx, c, CAIUS_HOUSE, 'the way to Caius is not played', { via: S.via, i })));
      await ctx.sleep(3_000);
      await goTo(ctx, b, GUILD, 'back to her', { via: S.outside });
    });
    const there = await b.waitFor(standingExpr(S.who), LONG, 'she stands').then(() => true, () => false);
    assert.ok(there, `${S.who} is dead for B too, who still has to talk to her (${S.quest} ${S.open}): A, done with her, killed her for both`);
    await converse(ctx, b, S.who, [{ topic: S.topic, expectInfo: S.info }]);
    await reaches(b, S.quest, S.done, `her "${S.topic}"`);
    if (await countOf(b, S.gives) !== 1) P.fault(`B has ${await countOf(b, S.gives)} of ${S.gives}, not one`);
    const kills = async (c) => { const d = await recordOf(ctx, c.name); return d ? pick(d.kills ?? {}, S.who) ?? 0 : undefined; };
    const [ka, kb] = [await kills(a), await kills(b)];
    if (ka !== 1 || kb !== 0) P.fault(`the server's records count her death ${ka} time(s) for A and ${kb} for B, not 1 and 0`);
    ctx.log(`   she spoke with B and gave the notes; her death counts ${ka} for A, ${kb} for B`);
  },
};
const LOOKS = { 2271: [[SHARN.quest], [SHARN.who], /sharn|phase\.fork|spared|player\.death|phase\.refused/i] };

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  await playParts(ctx, { id: 's2362', PARTS, CLAIMS, LIMIT_MS, LOOKS }, wantedOf(process.env.S2362_ONLY, ORDER));
}
