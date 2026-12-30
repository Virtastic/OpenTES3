// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2366: A FRIEND KILLS SOMEBODY BESIDE ME WHOM ONLY I STILL NEED. The rest of s2362 (finding 2271), six parts, two friends in a party each. S2366_ONLY=254901 plays only that one.
//   255101. Finding 2551 (OT3-3470). Bivale Teneran: both are on the late shipment (MV_TraderLate 30), and B alone has the letter of House Hlaalu for her (HH_IndEsp3 10). A kills her.
//   255102. Finding 2551, the rest (OT3-3470). Malexa in the shrine of Ashalmawia: B has spoken with her and is to walk her home (MV_CultistVictim 50), A knows nothing of it. She has no line left
//           that writes a stage, only the one that follows B. RED WITHOUT THE MEND: dead for B too. WANTED: she says it, and walks behind B.
//   209601. Finding 2096 (OT3-3199). Bivale Teneran again: both have that letter to bring (HH_IndEsp3 10). Her death counts for nobody at this step.
//   254901. Finding 2549 (OT3-3427). Vedam Dren: A is after the land deed he carries (HH_Stronghold 10), B is in the middle of what only he can end (HH_WinCamonna 10); in common they have a quest
//           that has nothing to do with him.
//   233201. Finding 2332 (OT3-3381). Lette of Tel Mora: B is to cure her (TT_CuringTouch 10), A knows nothing of it. She has no line of that quest, so nobody asked whether B needs her.
//   255301. Finding 2553 (OT3-3433). Tymvaul of Rimhull: A has heard him (BM_Tymvaul 40), B is a step behind (30). What he carries, the Mantle of Woe, is paid to A for the kill.
//           B, for whom he lives, must have none after it, and gets the one from his hand. RED WITHOUT THE MEND: B is paid as well, and has two at the end. NOT JUDGED: A was paid none.
// THE SAME WAY in each: A kills them beside B, who leads nobody and strikes nobody; B sees the body; both leave; B comes back alone. WANTED: for B they stand there and say the line that B's quest
// needs, and B's record holds no such death. RED WITHOUT THE MEND: dead for B too, for good, and B's quest cannot go on.
// HOOKED (logged as SEAM): the stages, the memberships, the letter, the potion, the trips, A's blows (hitn:), the skeletons beside Tymvaul and the cultists beside Malexa, more health. NOT JUDGED: A could not kill them, B's stage changed by the death, B saw no body.
// THE MENDS ARE ON ot3-jan-quest (255102: ot3-jan-rest) AND NOT YET HERE: until then each part is red, and played only when it is named (NEEDS, inTree of _parts.mjs). All of it is the server's:
// the Christmas images can play every part as its control, and by reading 255301 is red there.
// NOT PLAYED: [rules] partyFailure, partyTarget and partyAway: switches that are off, a decision each.
// Pinned to the retail files by server/test/s2366plan.test.ts. RETAIL DATA (255301: with Bloodmoon) + phase tables (255102, 209601 and 233201: new ones) + managed peer + TEST_HOOKS. About 5 minutes a part, a guess
// from s2362. Unrun at commit time.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, deadOrGoneExpr, killUntil, partyUp, standingExpr } from './_phase.mjs';
import { LONG, countOf, countUntil, give, pick } from './_journey.mjs';
import { clearFoes } from './_daedric.mjs';
import { CAIUS_HOUSE, goTo, room, stageByHook } from './_mq.mjs';
import { HOME, comesAlong } from './_errand.mjs';
import { BLOODMOON, goOut } from './_solstheim.mjs';
import { converse, reaches, stageNow } from './_trib.mjs';
import { seamRank } from './_contract.mjs';
import { Unjudged, inTree, players, recordOf, runParts, strong, tablesEnv } from './_parts.mjs';

export const managedPeer = true;
export const serverRules = `${SCRIPT_CLASSES_RULES}\n[rules]\npartyCredit = "adjacent"\n`;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  255101: 'a friend killed her over the quest we share, and I can still do my own errand with her',
  255102: 'a friend killed her, whom I was to walk home, and she still walks behind me',
  209601: 'a friend on my errand killed her, and I can still do it',
  254901: 'a friend killed him for the deed, and he is still there for my own quest',
  233201: 'a friend killed the one I am to cure, and I can still cure her',
  255301: 'a friend a step ahead killed him, and what he carried is paid to the friend; I get mine from his hand, and one',
};
const TABLE = 'server/src/core/content-table.ts';
export const NEEDS = {
  255101: [TABLE, '!said.every(inStep)'], 255102: [TABLE, 'private partGoesOnWith('], 209601: [TABLE, 'k.mute?.includes('], 254901: [TABLE, '(begins || lines.some(([q]) => on(journal, q))'], 233201: [TABLE, 'k.harm === true'],
  255301: ['server/src/core/worldstate.ts', 'if (p.charId === causer || this.viewerFacts?.(p.charId, cellKey)?.[refKey]?.t'],
};
export const { ORDER, EXTRA } = inTree([255101, 255102, 209601, 254901, 233201, 255301], NEEDS);
export const LIMIT_MS = { 255101: 7 * 60_000, 255102: 9 * 60_000, 209601: 7 * 60_000, 254901: 7 * 60_000, 233201: 7 * 60_000, 255301: 9 * 60_000 };
export const timeoutMs = 52 * 60_000;

const SHOP = 'Ald-ruhn, Bivale Teneran: Clothier', LETTER = 'bk_ordersforbivaleteneran';
const BIVALE = { who: 'bivale teneran', cell: SHOP, at: { x: -142, y: 640, z: -110 }, via: 'in_r_s_door_01', item: LETTER, needs: ['hh_indesp3', 10], faction: 'hlaalu',
  talk: [{ topic: 'scroll', expectInfo: '1953219243185614527' }, { choice: 1, expectInfo: '1682848571679112884' }], brings: ['hh_indesp3', 50] };
/** faction: whoever is on the quest that needs them is a member, as a player on it is: the retail lines ask for it (26 December, without it: she stood and spoke, and had no such topic for B).
 *  who; where they stand and where B stands before them; something there to jump from; each one's stages; the talk that B's quest needs, and what it writes.
 *  from: they begin in another cell, for he may not be there before the stages are, and has skeletons beside him (she has cultists). walks: after the talk they follow B. hands: what the dead one carries for a quest, and gives by that talk. */
export const NEEDED = {
  255101: { ...BIVALE, tag: 's66ship', a: [['mv_traderlate', 30]], b: [['mv_traderlate', 30], ['hh_indesp3', 10]] },
  255102: { who: 'malexa', tag: 's66walk', cell: 'Ashalmawia, Shrine', from: { cell: HOME.cell, via: HOME.door }, at: { x: -1794, y: 1513, z: -431 }, via: 'ex_dae_door_load_oval', needs: ['mv_cultistvictim', 50],
    a: [], b: [['mv_cultistvictim', 50]], talk: [{ topic: 'travel together', expectInfo: '133827980219148669' }, { choice: 2, expectInfo: '14658326922789722315' }], walks: true },
  209601: { ...BIVALE, tag: 's66letter', a: [['hh_indesp3', 10]], b: [['hh_indesp3', 10]] },
  254901: { who: 'vedam dren', tag: 's66deed', cell: 'Ebonheart, Grand Council Chambers', at: { x: -495, y: -20, z: 410 }, via: 'ex_imp_loaddoor_02', needs: ['hh_wincamonna', 10],
    a: [['a1_1_findspymaster', 5], ['hh_stronghold', 10]], b: [['a1_1_findspymaster', 5], ['hh_wincamonna', 10]], talk: [{ topic: 'camonna tong', expectInfo: '22583368082715200' }] },
  233201: { who: 'lette', tag: 's66cure', cell: 'Tel Mora, Jolda: Apothecary', out: '13,14', at: { x: 109901, y: 121870, z: 95 }, via: 'in_t_housepod_door_exit', needs: ['tt_curingtouch', 10], faction: 'temple',
    item: 'p_cure_common_s',
    a: [], b: [['tt_curingtouch', 10]], talk: [{ topic: 'swamp fever' }, { choice: 2, expectInfo: '111118603121259303' }, { choice: 4, expectInfo: '23906250812430230531' }], brings: ['tt_curingtouch', 50], away: 'nina' },
  255301: { who: 'tymvaul', tag: 's66mantle', cell: 'Solstheim, Rimhull', from: { cell: 'Skaal Village, The Greathall', via: 'in_s_mainhall' }, at: { x: 1378, y: 2593, z: -136 }, via: 'bm_ic_room_inner',
    needs: ['bm_tymvaul', 30], a: [['bm_tymvaul', 40]], b: [['bm_tymvaul', 30]], talk: [{ topic: 'mantle of woe', expectInfo: '806130380249905604' }, { choice: 2, expectInfo: '27548157401229012753' }],
    brings: ['bm_tymvaul', 50], hands: 'mantle of woe' },
};
/** `c` before the one it is about, from a room or (`via`) from Caius's house. */
export async function before(ctx, c, W, i, via) {
  if (W.out) await goOut(ctx, c, via, { x: W.at.x + 50 * i, y: W.at.y, z: W.at.z }, W.out);
  else await goTo(ctx, c, room(W.cell, W.at), `beside ${W.who}`, { via, i });
}
async function played(ctx, P, W) {
  const [q, at] = W.needs;
  const [a, b] = await P.setup('the two before them, each with their own quests', async () => {
    if (W.hands && !BLOODMOON) throw new Unjudged('no Bloodmoon');
    const { cs } = await players(ctx, P, W.tag, W.from?.cell ?? W.cell);
    const seen = () => Promise.all(cs.map((c) => c.waitFor(standingExpr(W.who), LONG, `${c.name} sees ${W.who}`)));
    if (W.out) await Promise.all(cs.map((c, i) => before(ctx, c, W, i, W.via)));
    if (!W.from) await seen();
    await strong(ctx, P, cs, 5);
    if (W.faction) for (const [c, steps] of [[cs[0], W.a], [cs[1], W.b]]) if (steps.some(([quest]) => quest === q)) await seamRank(ctx, c, W.faction, 1, 'the joining is not played');
    for (const [c, steps] of [[cs[0], W.a], [cs[1], W.b]]) for (const [quest, i] of steps) await stageByHook(ctx, c, quest, i, 'the way to this step is not played');
    if (W.item) await give(ctx, cs[1], W.item);
    if (W.from) {
      await Promise.all(cs.map((c, i) => before(ctx, c, W, i, W.from.via)));
      await seen();
      for (const c of cs) await clearFoes(ctx, c, { keep: [W.who] });
    }
    if (W.hands) for (const c of cs) if (await countOf(c, W.hands)) throw new Error(`${c.name} has a ${W.hands} already`);
    return cs;
  });
  await P.setup(`A kills ${W.who} beside B`, async () => {
    await partyUp(ctx, a, [[b, `${W.tag}-b`]]);
    await b.waitFor('JSON.parse(window.omw.state.phaseShift||"{}").viewing === "party"', LONG, "B stands in A's world");
    const k = await killUntil(ctx, a, W.who, { dmg: 900, every: 1_000, budgetMs: 60_000 });
    if (!(k.n >= 0)) throw new Unjudged(`never died from A's blows (${k.why ?? k.how})`);
    await b.waitFor(deadOrGoneExpr(W.who), 20_000, 'B sees the body');
    await ctx.sleep(4_000);
    if (await stageNow(b, q) !== at) throw new Unjudged(`B's ${q} is ${await stageNow(b, q)} after the kill, not ${at}`);
    if (W.hands && await countUntil(ctx, a, W.hands, (n) => n > 0, 20_000) < 1) throw new Unjudged(`A was not paid the ${W.hands}, so there was nothing B could be paid by mistake`);
  });
  if (W.hands) {
    await ctx.sleep(6_000); // whoever is owed it is paid at once
    const n = await countOf(b, W.hands);
    if (n) P.fault(`B has ${n} ${W.hands} from the body of ${W.who}, who lives for B`);
  }
  await P.setup('both leave, B comes back alone', async () => {
    await Promise.all([a, b].map((c, i) => goTo(ctx, c, CAIUS_HOUSE, 'away', { via: W.away ?? W.via, i })));
    await ctx.sleep(4_000);
    await before(ctx, b, W, 0, 'in_hlaalu_loaddoor_01');
  });
  assert.ok(await b.waitFor(standingExpr(W.who), LONG, 'they stand').then(() => true, () => false), `${W.who} is dead for B too, whose ${q} ${at} still needs them: A, who does not, killed them for both`);
  await converse(ctx, b, W.who, W.talk);
  if (W.brings) await reaches(b, ...W.brings, `what ${W.who} says`);
  if (W.walks) await comesAlong(ctx, P, b, W.who);
  if (W.hands) {
    await countUntil(ctx, b, W.hands, (n) => n > 0, 20_000);
    await ctx.sleep(4_000);
    const [na, nb] = [await countOf(a, W.hands), await countOf(b, W.hands)];
    if (na !== 1 || nb !== 1) P.fault(`at the end A has ${na} ${W.hands} and B ${nb}, not one each`);
  }
  const kills = async (c) => { const d = await recordOf(ctx, c.name); return d ? pick(d.kills ?? {}, W.who) ?? 0 : undefined; };
  const [ka, kb] = [await kills(a), await kills(b)];
  if (ka !== 1 || kb !== 0) P.fault(`the server's records count the death ${ka} time(s) for A and ${kb} for B, not 1 and 0`);
  ctx.log(`   ${W.who} spoke with B; the death counts ${ka} for A, ${kb} for B`);
}
export const PARTS = Object.fromEntries(Object.entries(NEEDED).map(([n, W]) => [n, (ctx, P) => played(ctx, P, W)]));
export const LOOKS = Object.fromEntries(Object.entries(NEEDED).map(([n, W]) => [n, [[...new Set([...W.a, ...W.b].map(([q]) => q))], [W.who], /phase\.fork|phase\.kept|spared|player\.death|phase\.refused|npc_kill|captured_death_loot/i]]));

export default (ctx) => runParts(ctx, '13,14', { id: 's2366', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2366_ONLY);
