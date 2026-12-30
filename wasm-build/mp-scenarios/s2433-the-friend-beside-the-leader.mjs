// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2433: THE FRIEND BESIDE THE LEADER. Two friends, one step of the leader's, and the friend's own quest must still be able to end. Three mends of the release of Christmas 2026 that only host
// tests played. S2433_ONLY=164901 plays only that part.
//   56701 (567, OT3-2463 and OT3-2563) A has to fight Bolvyn Venim in the Arena Pit (B5_VenimHort 30). B, one step behind (20), stands beside A in the party and strikes one blow too; A kills him. Then the party ends and B gets
//          that far. WANTED: he stands at home for B, comes into the pit for B alone, and B wins (50). For A he stays dead.
//   164901 (1649, OT3-3425) Both find Malexa in the shrine of Ashalmawia before anybody has sent them. A says that she shall follow: one answer that writes 45 and at once 50. WANTED: B has the 50 with A, and
//          Sason thanks both (100). Nobody is paid twice.
// WHAT OTHER SCENARIOS PLAY: Venim killed at home by a friend who is on no quest (s2360, 100802), Malexa for two strangers whom Sason sent (s2383, 106003).
// WHERE IT IS RED (by reading; no such build has been played). The mends are in the release (40fbfa0f6), so NO BUILD OF TODAY HAS TO BE RED.
//   56701 on 90ae35c0e^ and on 12387879e^, server: he is counted dead for B and never comes into the pit; on the second he does not stand at home either.   164901 on e16cc3642^, tables: B stands at 45, where nobody has a line.
// NOT JUDGED: B did not stand in A's world in the pit or did not see him, B's blow never reached the simulator or felled him, the server saw no death, B's stage moved with A's; B did not have the 35 with A.
// SEAMS (logged): the stages before, more health, the ways by PositionCell and Position, the cultists of the shrine killed first, the price on the head. Blows by hitn:.
// NOT PLAYED: Trebonius, Varus Vatinius and Garding for a friend beside the leader (the same rule; host tests); B's walk home alone with Malexa.
// RETAIL DATA, real tables, managed peer, TEST_HOOKS. About 8 and 8 minutes, a guess. Unrun at commit time. Pinned by server/test/s2433plan.test.ts.
import { SCRIPT_CLASSES_RULES, deadExpr, deadOrGoneExpr, killUntil, partyUp, peerLines, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { GOLD, LONG, STEP, countOf, partySizeExpr } from './_journey.mjs';
import { clearFoes } from './_daedric.mjs';
import { choose, closeAll } from './_dialogue.mjs';
import { W } from './_realfight.mjs';
import { converse, jump, reaches, stageByHook, stageNow, stageWithin } from './_trib.mjs';
import { Unjudged, ofPlayer, players, runParts, strong, tablesEnv } from './_parts.mjs';
import { HOME, away, beside, brings, comesAlong, deathsOf, helped, meet, noPrice, thanked } from './_errand.mjs';

export const managedPeer = true;
export const serverRules = `${SCRIPT_CLASSES_RULES}\n[rules]\npartyCredit = "adjacent"\n`;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 32 * 60_000;
export const CLAIMS = {
  56701: "a friend who struck a blow at the leader's duel still has the same duel to fight, and wins it",
  164901: "a friend beside the one who leads Malexa away is thanked by Sason as well",
};
export const NEEDS = {}, ORDER = [56701, 164901], EXTRA = [];
export const LIMIT_MS = { 56701: 14 * 60_000, 164901: 14 * 60_000 };
export const VENIM = { who: 'bolvyn venim', quest: 'b5_venimhort', behind: 20, at: 30, won: 50, home: 'Ald-ruhn, Venim Manor Private Quarters', homeVia: 'in_r_s_door_01', stands: [-989, -498, 0] };
export const PIT = { cell: 'Vivec, Arena Pit', at: { x: 15, y: 640, z: -315 }, via: 'ex_velothi_loaddoor_01' };
export const MALEXA = { who: 'malexa', cell: 'Ashalmawia, Shrine', stands: [-1854, 1513, -451], via: 'ex_dae_door_load_oval', quest: 'mv_cultistvictim', met: 15, asked: 35, between: 45, follows: 50,
  first: '1341351932062032129', topic: 'unholy ritual', ask: '28553310901496231627', choice: 3, yes: '556515986173716757' };
export const SASON = { who: 'sason', cell: '-8,15', stands: [-57527, 125066, 1129], thanks: '31636170671217310457', home: 100, gold: 200 };
export const LOOKS = {
  56701: [[VENIM.quest], [VENIM.who], /phase\.variant_death|phase\.relocated_killed|party_credit/],
  164901: [[MALEXA.quest], [MALEXA.who, SASON.who], /phase\.escort|party_credit/],
};

/** The friend after the leader's duel. dead: how often the record counts him, atHome: he stands there for them, came: into the pit, won: they killed him, stage: at the end. null = the duel was theirs. */
export function judgeFriend({ dead, atHome, came, won, stage }) {
  const off = [dead ? `the leader's kill is counted for them (${dead})` : null, atHome ? null : 'he does not stand at home for them', came ? null : 'he does not come into the pit for them',
    came && !won ? 'he never fell' : null, won && stage !== VENIM.won ? `they won, and the journal has ${stage ?? 'nothing'} instead of ${VENIM.won}` : null].filter(Boolean);
  return off.length ? off.join('; ') : null;
}
/** Malexa follows: what the one beside has of it. */
export function judgeBeside(stage) {
  return stage === MALEXA.follows ? null : `the journal has ${stage ?? 'nothing'} instead of ${MALEXA.follows}${stage === MALEXA.between ? ': half of the answer, and nobody has a line for it' : ''}`;
}
/** Back with Sason. gold: what came in. */
export function judgeThanked({ stage, gold }) {
  const off = [stage === SASON.home ? null : `the journal has ${stage ?? 'nothing'} instead of ${SASON.home}`, gold > SASON.gold ? `${gold} gold for them, more than his ${SASON.gold}` : null].filter(Boolean);
  return off.length ? off.join('; ') : null;
}

const there = (c, who, ms) => c.waitFor(standingExpr(who), ms, `${c.name} sees ${who}`).then(() => true, () => false);
const pressed = async (cs) => { for (const c of cs) await c.keyHold(W, 250).catch(() => {}); }; // a friend counts as present only once they have pressed something
const VIEWS = 'JSON.parse(window.omw.state.phaseShift||"{}").viewing === "party"';
const blowsAt = (ctx, who) => peerLines(ctx).filter((l) => l.toLowerCase().includes(`hit on peer: ${who}`)).length;

export const PARTS = {
  async 56701(ctx, P) {
    const V = VENIM, room = { x: V.stands[0] + 60, y: V.stands[1], z: V.stands[2] + 20 };
    const [a, b] = await P.setup('two friends, A before the duel and B one step behind', async () => {
      const { cs } = await players(ctx, P, 'pit', HOME.cell);
      for (const [i, c] of cs.entries()) { await waitClasses(c); await stageByHook(ctx, c, V.quest, i ? V.behind : V.at, 'the five votes and his line are played in s1403'); }
      await strong(ctx, P, cs, 4);
      await partyUp(ctx, cs[0], [[cs[1], 'pit-b']]);
      return cs;
    });
    await P.setup('both in the pit, and he comes for A', async () => {
      await pressed([a, b]);
      await jump(ctx, b, HOME.door, PIT.cell, { ...PIT.at, x: PIT.at.x + 60 }, 'B beside the ring');
      await jump(ctx, a, HOME.door, PIT.cell, PIT.at, 'A, whose duel it is');
      if (!await there(a, V.who, LONG)) throw new Unjudged('he does not come into the pit for A');
      await pressed([a, b]);
      if (!await b.waitFor(VIEWS, LONG, "B stands in A's world").then(() => true, () => false)) throw new Unjudged("B does not stand in A's world");
      if (!await there(b, V.who, LONG)) throw new Unjudged('B does not see him in the pit');
    });
    await P.setup('B strikes once, A kills him', async () => {
      const seen = blowsAt(ctx, V.who), deaths0 = srvEvents(ctx, 'phase.variant_death').length;
      for (let i = 0; i < 3 && blowsAt(ctx, V.who) === seen; i++) { await b.cmd(`hitn:${V.who}:5`); await ctx.sleep(3_000); }
      if (blowsAt(ctx, V.who) === seen) throw new Unjudged("B's blow never reached the simulator");
      if (!await a.eval(standingExpr(V.who))) throw new Unjudged("he does not stand any more after B's blow");
      const k = await killUntil(ctx, a, V.who, { dmg: 900, every: 1_000, budgetMs: 60_000 });
      if (!(k.n >= 0)) throw new Unjudged(`A never won the duel (${k.why ?? k.how})`);
      const fell = await b.waitFor(deadExpr(V.who), 8_000, 'B sees him fall').then(() => true, () => false);
      const d = srvEvents(ctx, 'phase.variant_death').slice(deaths0).filter((e) => String(e.refId ?? '').toLowerCase() === V.who).at(-1);
      if (!d) throw new Unjudged('the server saw no death of the one in the pit (phase.variant_death)');
      ctx.log(`   the server: witnesses ${d.witnesses} (1 with the mend), spared ${d.spared ?? 0}; ${fell ? 'B saw him fall' : 'B saw nobody fall'}`);
      await reaches(a, V.quest, V.won, 'the duel is won', LONG);
      await ctx.sleep(4_000);
      const own = await stageNow(b, V.quest);
      if (own !== V.behind) throw new Unjudged(`B's ${V.quest} is ${own} after A's duel, not ${V.behind}`);
      await b.cmd('social:PartyLeave:');
      for (const c of [a, b]) { await c.waitFor(partySizeExpr(0), STEP, `${c.name} is in no party`); await noPrice(ctx, c); }
    });
    if ((await deathsOf(ctx, a, [V.who], (x) => x[V.who] === 1))?.[V.who] !== 1) throw new Unjudged("A's own kill is not in the record"); // B's would be written with it
    const dead = (await deathsOf(ctx, b, [V.who], (x) => x[V.who] === 0))?.[V.who];
    if (dead === undefined) throw new Unjudged('no record of B was found');
    await P.setup('both at his home', async () => { for (const [i, c] of [a, b].entries()) await jump(ctx, c, PIT.via, V.home, { ...room, x: room.x + 45 * i }, 'to his quarters'); });
    const atHome = await there(b, V.who, LONG);
    if (!atHome) { // what the page has of him, and what it said about him since the pit
      const w = JSON.stringify(V.who);
      ctx.log(`   ${b.name} at his home: ${await b.eval(`JSON.stringify({cell:window.omw.state.cell,on:JSON.parse(window.omw.state.actorProbe||"{}")[${w}]||null,off:JSON.parse(window.omw.state.actorProbeOff||"{}")[${w}]||null,all:Object.keys(JSON.parse(window.omw.state.actorProbe||"{}"))})`)}`);
      for (const l of b.logMatches(new RegExp(`${V.who}|home check|249942`, 'i')).slice(-25)) ctx.log(`   page: ${l.slice(0, 260)}`);
    }
    if (!(await a.eval(deadOrGoneExpr(V.who)))) P.fault('he stands at home again for A, who killed him');
    await P.setup('B gets that far and goes to the arena alone', async () => {
      await stageByHook(ctx, b, V.quest, V.at, 'the last vote');
      await jump(ctx, b, V.homeVia, PIT.cell, PIT.at, 'B, whose duel it is now');
    });
    const came = await there(b, V.who, LONG), k = came ? await killUntil(ctx, b, V.who, { dmg: 900, every: 1_000, budgetMs: 60_000 }) : { n: -1 }, won = k.n >= 0;
    if (won) await stageWithin(b, V.quest, V.won, LONG);
    ofPlayer(ctx, P, 56701, b, judgeFriend({ dead, atHome, came, won, stage: Number(await stageNow(b, V.quest) ?? 0) }), 'had him at home, met him in the pit alone and won');
  },

  async 164901(ctx, P) {
    const M = MALEXA, he = SASON;
    const cs = await meet(ctx, P, 'mal', M, { friends: true }), [a, b] = cs;
    await P.setup('it is quiet in the shrine, and both have met her', async () => {
      for (const c of cs) { await clearFoes(ctx, c, { keep: [M.who] }); await c.waitFor(standingExpr(M.who), LONG, `${c.name} sees ${M.who}`); await noPrice(ctx, c); }
      await converse(ctx, b, M.who, [{ greets: M.first }]); // credit moves only whoever has begun
      await closeAll(b).catch(() => {});
      await reaches(b, M.quest, M.met, 'B has met her');
      await pressed(cs);
    });
    await converse(ctx, a, M.who, [{ topic: M.topic, expectInfo: M.ask }], { keepOpen: true });
    const with35 = await stageWithin(b, M.quest, M.asked, 20_000);
    if (!with35) throw new Unjudged(`B stands at ${await stageNow(b, M.quest)} beside A's question, not at ${M.asked}`);
    await choose(a, M.choice, { expectInfo: M.yes }); // in the same talk: the question is asked once, below 20
    await closeAll(a).catch(() => {});
    await reaches(a, M.quest, M.follows, 'she comes along');
    await comesAlong(ctx, P, a, M.who);
    await stageWithin(b, M.quest, M.follows, 20_000);
    const wrong = judgeBeside(Number(await stageNow(b, M.quest) ?? 0));
    ofPlayer(ctx, P, 164901, b, wrong, 'has the whole answer with A');
    if (wrong) return; // Sason's thanks ask for the 50
    const had = [], t0 = Date.now();
    for (const c of cs) had.push(await countOf(c, GOLD));
    await brings(ctx, a, M.who, beside(he), 'the way out of Ashalmawia');
    await P.setup('B back to Sason too', () => away(ctx, b, M.via, beside(he), 'the way out of Ashalmawia', { i: 1 }));
    await thanked(ctx, a, he.who, he.thanks, M.quest, he.home, 'she is home');
    if (!await stageWithin(b, M.quest, he.home, 20_000)) await thanked(ctx, b, he.who, he.thanks, M.quest, he.home, 'she is home for the friend too');
    await ctx.sleep(5_000);
    const what = [];
    for (const [i, c] of cs.entries()) what.push({ stage: Number(await stageNow(c, M.quest) ?? 0), gold: await countOf(c, GOLD) - had[i] - helped(ctx, c, t0) }); // what the server pays for helping comes on top of Sason's
    for (const [i, c] of cs.entries()) ofPlayer(ctx, P, 164901, c, judgeThanked(what[i]), `was thanked, ${what[i].gold} gold`);
    if (what[0].gold !== he.gold) P.fault(`A, who brought her home, was paid ${what[0].gold}, not ${he.gold}`);
  },
};

export default (ctx) => runParts(ctx, '2,-11', { id: 's2433', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2433_ONLY);
