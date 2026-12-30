// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2360: A FRIEND KILLS HIM AT HOME, AND YOUR DUEL WITH HIM STILL COMES (finding 1008, OT3-2712). Two parts, each with two friends in a party, a limit and a
// verdict of its own. S2360_ONLY=100802 plays only that one.
//   100801. Trebonius, "Vivec, Guild of Mages". B takes his challenge by real clicks (MG_Guildmaster 50). A, sent after him by MS_Apologies, kills him in the
//           guild while B stands by and strikes no blow. B goes to the Arena Pit alone: he is brought in for B, B kills him, MG_Guildmaster 100.
//   100802. Bolvyn Venim, his private quarters in Ald-ruhn. B is at the duel of the main quest (B5_VenimHort 30), A murders him there for no quest at all.
//           B goes to the pit alone: he comes, B kills him, B5_VenimHort 50.
// In both he stays dead for A.
// RED WITHOUT THE MEND: he never comes into the pit. The arena's script asks GetDeadCount, and B had been given the kill.
// PLAYED: the challenge of Trebonius (two clicks), the invitation, the fights through the simulator. HOOKED (logged as SEAM): ranks, the stages before, Venim's stage 30
// (his line asks for five votes), more health, the trips. Blows by hitn:.
// NOT JUDGED: a setup that did not come about, or the server never weighed the death for B (phase.variant_death: witnesses and spared together below 2; with the mend 1 and 1,
// without it 2 and none). Then he would stand in the pit for B whatever the rule.
// NOT PLAYED: Varus Vatinius, Garding and Rothis Nethan (the same row in the same table; the plan test holds that the table has a place for all of them). And A beside
// B in the pit while A leads the party: B then sees A's world, in which he is dead (finding 1802, [rules] partyTarget).
// Pinned to the retail files by server/test/s2360plan.test.ts. RETAIL DATA + phase tables + managed peer + TEST_HOOKS.
// About 6 minutes, a guess from s1480 and s496; 14 at the most (a red part waits out its 60 s first). Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, SCRIPT_CLASSES_RULES, deadOrGoneExpr, killUntil, partyUp, srvEvents, standingExpr } from './_phase.mjs';
import { LONG } from './_journey.mjs';
import { noDeath } from './_bm2.mjs';
import { scriptMove, seamRank } from './_contract.mjs';
import { converse, reaches, seam, stageByHook, stageNow } from './_trib.mjs';
import { Unjudged, low, playParts, players, strong, tablesEnv, until, wantedOf } from './_parts.mjs';

export const managedPeer = true;
export const serverRules = `${SCRIPT_CLASSES_RULES}\n[rules]\npartyCredit = "adjacent"\n`;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  100801: 'a friend killed Trebonius in his guild, and he still comes into the pit for whoever he had challenged',
  100802: 'a friend murdered Venim at home, and he still comes into the pit for whoever has to fight him there',
};
export const ORDER = [100801, 100802];
export const LIMIT_MS = { 100801: 7 * 60_000, 100802: 7 * 60_000 };
export const timeoutMs = 16 * 60_000;

export const PIT = { cell: 'Vivec, Arena Pit', at: [15, 640, -315] };
export const REST = { cell: 'Vivec, Arena Hidden Area', at: [540, 298, 25], via: 'eno hlaalu' };
export const DUELS = {
  100801: { tag: 's60arch', who: 'trebonius artorius', cell: 'Vivec, Guild of Mages', via: 'in_velothismall_ndoor_01', quest: 'mg_guildmaster', at: 50, won: 100,
    topic: 'arch-mage', info: '30086127161063612895', yes: '36622168230729808', faction: 'mages guild', rank: 9, before: [['mg_guildmaster', 20], ['mg_telvanni', 10]], order: ['ms_apologies', 5] },
  100802: { tag: 's60hort', who: 'bolvyn venim', cell: 'Ald-ruhn, Venim Manor Private Quarters', via: 'in_r_s_door_01', quest: 'b5_venimhort', at: 30, won: 50 },
};
const cellRe = (cell) => new RegExp(`^${low(cell).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);

async function duel(ctx, P, D) {
  const [a, b] = await P.setup('two friends with him at home', async () => {
    const { cs } = await players(ctx, P, D.tag, D.cell);
    await Promise.all(cs.map((c) => c.waitFor(standingExpr(D.who), LONG, `${c.name} sees ${D.who}`)));
    await strong(ctx, P, cs, 4);
    return cs;
  });
  await P.setup('B is challenged', async () => {
    if (D.faction) await seamRank(ctx, b, D.faction, D.rank, 'the career is not played');
    for (const [q, i] of D.before ?? []) await stageByHook(ctx, b, q, i, 'a stage the line reads');
    if (D.topic) await converse(ctx, b, D.who, [{ topic: D.topic, expectInfo: D.info }, { choice: 1, expectInfo: D.yes }]);
    else await stageByHook(ctx, b, D.quest, D.at, 'the five votes and his line are played in s1403');
    await reaches(b, D.quest, D.at, 'the challenge');
  });
  await P.setup('A kills him at home beside B', async () => {
    if (D.order) await stageByHook(ctx, a, ...D.order, 'who sends A after him is not played');
    await partyUp(ctx, a, [[b, `${D.tag}-b`]]);
    await b.waitFor('JSON.parse(window.omw.state.phaseShift||"{}").viewing === "party"', LONG, "B stands in A's world");
    const k = await killUntil(ctx, a, D.who, { dmg: 900, every: 1_000, budgetMs: 60_000 });
    assert.ok(k.n >= 0, `he never died from A's blows (${k.why ?? k.how})`);
    const fork = srvEvents(ctx, 'phase.fork').filter((e) => low(e.refId) === D.who).at(-1);
    ctx.log(`   he fell to A alone, ${k.n} blow(s), ${k.how}; the server's fight: ${JSON.stringify(fork ?? null)}`);
    const death = await until(ctx, () => srvEvents(ctx, 'phase.variant_death').filter((e) => low(e.refId) === D.who).at(-1), 10_000);
    const weighed = (death?.witnesses ?? 0) + (death?.spared ?? 0);
    ctx.log(`   whose death it is, by the server: ${JSON.stringify(death ?? null)}`);
    if (weighed < 2) throw new Unjudged(`the server weighed his death for ${weighed} of the two: B was not there for it, so nobody would have shared it with B`);
    await ctx.sleep(4_000);
    for (const c of [a, b]) noDeath(ctx, c.name, 'at his home');
  });
  const own = await stageNow(b, D.quest);
  if (own !== D.at) throw new Unjudged(`B's ${D.quest} is ${own} after the kill, not ${D.at}`);
  await P.setup('B goes to the arena alone', async () => {
    // 28 December (r-s2360): straight from A's side into the pit, B was still in A's world for the 3 s of partyphase.ts GRACE_MS. There he is dead, so the
    // arena's PositionCell was refused. Whoever walks there has long been in their own.
    seam(ctx, b, `into "${REST.cell}" by PositionCell, to be in B's own world before the pit`);
    await scriptMove(ctx, b, D.via, `Player->PositionCell ${REST.at.join(' ')} 0 "${REST.cell}"`, cellRe(REST.cell), 'away from A');
    await b.waitFor('JSON.parse(window.omw.state.phaseShift||"{}").viewing === "own"', 30_000, 'B is in their own world');
    await b.waitFor(standingExpr(REST.via), LONG, `B sees ${REST.via}`);
    seam(ctx, b, `into "${PIT.cell}" by PositionCell (the way there is not played)`);
    await scriptMove(ctx, b, REST.via, `Player->PositionCell ${PIT.at.join(' ')} 0 "${PIT.cell}"`, cellRe(PIT.cell), 'into the pit');
  });
  const came = await b.waitFor(standingExpr(D.who), LONG, 'he comes').then(() => true, () => false);
  assert.ok(came, `${D.who} does not come into the pit for B, whose duel this is: a friend's kill at home counted for B`);
  ctx.log('   he stands in the pit for B');
  const k = await killUntil(ctx, b, D.who, { dmg: 900, every: 1_000, budgetMs: 60_000 });
  assert.ok(k.n >= 0, `B never won the duel (${k.why ?? k.how})`);
  await reaches(b, D.quest, D.won, 'the duel is won', LONG);
  noDeath(ctx, b.name, 'in the pit');
  if (!(await a.eval(deadOrGoneExpr(D.who)))) P.fault(`${D.who} stands at home again for A, who killed him`);
  ctx.log(`   ${D.quest} ${D.won} for B; A's own ${D.quest}: ${await stageNow(a, D.quest) ?? 'not begun'}`);
}
export const PARTS = Object.fromEntries(ORDER.map((n) => [n, (ctx, P) => duel(ctx, P, DUELS[n])]));
const LOOKS = Object.fromEntries(ORDER.map((n) => [n, [[DUELS[n].quest], [DUELS[n].who], /phase\.fork|spared|trebonius|venim|player\.death|phase\.refused/i]]));

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('2,-11')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  await playParts(ctx, { id: 's2360', PARTS, CLAIMS, LIMIT_MS, LOOKS }, wantedOf(process.env.S2360_ONLY, ORDER));
}
