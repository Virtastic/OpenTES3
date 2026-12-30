// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2431: HE IS THERE FOR THE NEXT ONE, AND SHE IS WHERE THE QUEST SENT HER. Two mends that no scenario played; always two strangers, A first. S2431_ONLY=49701 plays only that part.
//   49701 (497, OT3-1878) TT_MaarGan. A taunts the Daedra in the shrine of Maar Gan until he strikes, and kills him. He is Respawn-flagged, and it is his life the next pilgrim needs. WANTED: he stands there for B, lets
//          himself be taunted (30) and falls by B's hand; each has one death on record, their own; for A he stays dead meanwhile.
//   149801 (1498, OT3-2833) MS_CrimsonPlague. Shunari Eye-Fly is moved by her own script from the temple's basement to the Temple Gardens at 105. WANTED: A finds her there, she speaks, after a login too; B, who has none of the quest, does not see her there.
//   149802 (the same) Raven Rock. ColonyTimer moves Aldam Berendus out of the mine into the colony four days after ColonyState 23. WANTED: the same for him, without the talk.
// WHERE IT IS RED (by reading; no such build has been played): 49701 on 66b8e349e^, peer and server: he lies dead for B. 1498x on 4b2387654^ with script classes on, server: nobody stands there for A. All are in the live
//   40fbfa0f6, so NO BUILD OF TODAY HAS TO BE RED, and a red is a fault of the live game.
// NOT JUDGED: he, she or Aldam was not where the game puts them before anything began; A could not get him to strike, or did not get him down; the script that moves them did not run (she still stands in the basement, no Colony_update 70).
// SEAMS (logged): quest: for the stages before, PositionCell and Position for the ways, ColonyState by gvar:, StartScript ColonyTimer and its own count of days set to 4 (four nights are not slept), the blows (hitn:, 400 each).
// NOT PLAYED: his return for A after 72 game hours (phasefork.test.ts), the other six of 497, Apronia Alfena and Unel Lloran of 1498, a character who began with script classes off, friends in one party.
// RETAIL DATA with Tribunal and Bloodmoon, phase tables, managed peer, TEST_HOOKS. About 7, 7 and 7 minutes, a guess. Unrun at commit time. Pinned by server/test/s2431plan.test.ts.
import { BOOT, SCRIPT_CLASSES_RULES, deadOrGoneExpr, rowOf, standingExpr, waitClasses } from './_phase.mjs';
import { LONG, STEP, relogFresh, stageOf } from './_journey.mjs';
import { closeAll } from './_dialogue.mjs';
import { STORY_RULES } from './_story.mjs';
import { converse, stageByHook, stageWithin } from './_trib.mjs';
import { deathsOf, noPrice, strikes } from './_errand.mjs';
import { goInto, goOut, seam, seamGlobal, skipWithoutBloodmoon } from './_solstheim.mjs';
import { Unjudged, ofPlayer, players, runParts, strong, tablesEnv } from './_parts.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES + SCRIPT_CLASSES_RULES; // as on the live server: the hides of 1498 are filed only with the classes on
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 42 * 60_000;
export const CLAIMS = {
  49701: 'a quest\'s person who comes back by himself, killed by one player, stands there for the next',
  149801: 'she stands where the quest sent her for whoever has the quest, and for nobody else',
  149802: 'he stands where the colony\'s script put him for whoever has the quest, and for nobody else',
};
export const NEEDS = {}, ORDER = [49701, 149801, 149802], EXTRA = [];
export const LIMIT_MS = { 49701: 13 * 60_000, 149801: 13 * 60_000, 149802: 13 * 60_000 };
export const DAEDRA = { rec: 'dremora_ttmg', cell: 'Maar Gan, Shrine', at: { x: -2430, y: 1760, z: 935 }, stands: { x: -2528, y: 1696, z: 928 }, quest: 'tt_maargan', before: 10, stage: 30,
  TALK: ['17180204571278117749', '854321839181039859', '85403155738245122', '1646375372901932545'].map((expectInfo) => ({ topic: 'taunt the Daedra', expectInfo })) };
export const SHUNARI = { rec: 'shunari eye-fly', cell: 'Mournhold Temple: Basement', to: 'Old Mournhold: Temple Gardens', stands: { x: 961.706, y: -2534.809, z: -25.316 }, at: { x: 1224, y: -3074, z: 11 }, via: 'in_mh_hall_01',
  quest: 'ms_crimsonplague', known: 80, sent: 105, greets: '292288362546115645' };
export const ALDAM = { rec: 'aldam berendus', cell: 'Raven Rock, Mine', to: '-25,19', stands: { x: -197491.906, y: 160314.453, z: 893.186 }, at: { x: -197322, y: 160200, z: 900 }, away: { x: -174200, y: 138500, z: 420 }, awayCell: '-22,16', via: 'ex_colony_door06', dock: 'ex_imp_dock_02' };
export const LOOKS = { 49701: [[DAEDRA.quest], [DAEDRA.rec], /phase\.fork|phase\.variant_death|player\.death/], 149801: [[SHUNARI.quest], [SHUNARI.rec], /phase\.|world\.walked|script/],
  149802: [['co_1', 'co_5', 'colony_update'], [ALDAM.rec], /phase\.|world\.walked|script/] };

/** The next pilgrim. there: he stood before them, stage: after the taunts, dead: how often the record counts him, before and after their own blow. null = they had him as the first one did. */
export function judgeNext({ there, stage, deadBefore, deadAfter }) {
  if (!there) return "he is not there: the first one's kill took him";
  if (stage !== DAEDRA.stage) return `he stands there, and the taunts left the journal at ${stage}, not ${DAEDRA.stage}`;
  const off = [deadBefore ? `the record counted him dead ${deadBefore} time(s) before their own blow` : null, deadAfter === 1 ? null : `the record counts him dead ${deadAfter} time(s) at the end, not once`].filter(Boolean);
  return off.length ? off.join('; ') : null;
}
/** Whoever a quest has moved, for whoever has the quest: `row` as the page shows them ({ x, y, dead } or null). null = they stand there. */
export function judgeSent(row, stands) {
  if (!row) return 'nobody stands there';
  if (row.dead === true) return 'a body lies there';
  const off = Math.round(Math.hypot(row.x - stands.x, row.y - stands.y));
  return off > 1_500 ? `they stand ${off} units from the place` : null;
}

const sees = (c, rec, ms) => c.waitFor(standingExpr(rec), ms, `${c.name} sees ${rec}`).then(() => true, () => false);
const count = async (ctx, c, n) => { const d = await deathsOf(ctx, c, [DAEDRA.rec], (x) => x[DAEDRA.rec] === n); if (!d) throw new Unjudged(`no record of ${c.name} was found`); return d[DAEDRA.rec]; };
const stageAt = async (c, q) => Number(await stageOf(c, q) ?? 0);
const two = async (ctx, P, tag, cell, more) => {
  const { cs } = await players(ctx, P, tag, cell, 2, more);
  for (const c of cs) await waitClasses(c);
  await strong(ctx, P, cs, 3);
  return cs;
};
/** Is `rec` at `x.stands` for `a` and not for `b`, and for `a` after a login too? `talk`: what is asked of them the first time. */
async function sent(ctx, P, n, [a, b], tag, x, talk) {
  const look = async (c) => { await sees(c, x.rec, 60_000); const row = await rowOf(c, x.rec); ctx.log(`   ${c.name}: ${x.rec} ${JSON.stringify(row ?? null)}`); return judgeSent(row, x.stands); };
  let wrong = await look(a);
  if (!wrong && talk) await talk(a).catch(async (e) => { wrong = `they stand there and do not say what they have to (${x.quest} reads ${await stageAt(a, x.quest)}): ${String(e.message).split('\n')[0].slice(0, 200)}`; });
  ofPlayer(ctx, P, n, a, wrong, 'they stand where the quest sent them');
  if (await sees(b, x.rec, 15_000)) ofPlayer(ctx, P, n, b, 'they stand there for a stranger who has none of the quest', '');
  else if (await b.eval(deadOrGoneExpr(x.rec))) ofPlayer(ctx, P, n, b, null, 'a stranger does not see them there');
  else ctx.log(`   ${b.name}: the page shows nobody at all: not said`);
  if (wrong) return;
  const again = await P.setup(`${a.name} logs in again`, async () => {
    await ctx.sleep(5_000);
    P.off(a);
    const c = await relogFresh(ctx, a, `${tag}-a`, { ...BOOT, startCell: x.to });
    P.on(c);
    await waitClasses(c);
    return c;
  });
  const later = await look(again);
  ofPlayer(ctx, P, n, again, later && `after a login: ${later}`, 'and after a login too');
}

export const PARTS = {
  async 49701(ctx, P) {
    const { rec: D, quest: Q } = DAEDRA;
    const taunts = async (c) => { await converse(ctx, c, D, DAEDRA.TALK); await closeAll(c).catch(() => {}); await stageWithin(c, Q, DAEDRA.stage, STEP); return await stageAt(c, Q); };
    const [a, b] = await P.setup('two pilgrims in the shrine', async () => {
      const cs = await two(ctx, P, 'pilgrim', DAEDRA.cell);
      for (const [i, c] of cs.entries()) {
        await stageByHook(ctx, c, Q, DAEDRA.before, "Tuls Valen's errand");
        await goInto(ctx, c, D, DAEDRA.cell, { ...DAEDRA.at, y: DAEDRA.at.y + 70 * i });
        if (!await sees(c, D, LONG)) throw new Unjudged(`${c.name}: he does not stand there at the start`);
      }
      return cs;
    });
    await P.setup('A taunts him and kills him', async () => {
      const s = await taunts(a);
      if (s !== DAEDRA.stage) throw new Unjudged(`A's taunts left the journal at ${s}`);
      await strikes(ctx, a, D);
      await noPrice(ctx, a);
      await ctx.sleep(5_000);
    });
    const first = await count(ctx, a, 1), deadBefore = await count(ctx, b, 0), there = await sees(b, D, 30_000);
    let stage = null, deadAfter = null;
    if (there) {
      stage = await P.setup('B taunts him', () => taunts(b));
      if (stage === DAEDRA.stage) { await P.setup('B kills him', async () => { await strikes(ctx, b, D); await noPrice(ctx, b); }); deadAfter = await count(ctx, b, 1); }
    }
    ofPlayer(ctx, P, 49701, b, judgeNext({ there, stage, deadBefore, deadAfter }), 'he stood there, was taunted and fell once more');
    const [last, up] = [await count(ctx, a, 1), await sees(a, D, 10_000)];
    ofPlayer(ctx, P, 49701, a, first !== 1 || last !== 1 ? `the record counts him dead ${first} time(s), and ${last} after the other one's kill, not once` : up ? 'he stands there again at once' : null, 'one death on record, and he stays dead');
  },

  async 149801(ctx, P) {
    const { rec: H, quest: Q } = SHUNARI;
    const cs = await P.setup('she lies in the basement for A, and then the quest sends her away', async () => {
      const cs = await two(ctx, P, 'gardens', SHUNARI.cell, { empty: true }), [a] = cs;
      await stageByHook(ctx, a, Q, SHUNARI.known, 'Nerile Andaren sends them to the basement');
      if (!await sees(a, H, LONG)) throw new Unjudged('she is not in the basement for A at 80');
      await stageByHook(ctx, a, Q, SHUNARI.sent, "Nerile's scroll, with which her script moves her");
      if (!await a.waitFor(deadOrGoneExpr(H), LONG, 'she leaves the basement').then(() => true, () => false)) throw new Unjudged('she still stands in the basement at 105: her script did not move her');
      await ctx.sleep(5_000);
      for (const [i, c] of cs.entries()) await goInto(ctx, c, SHUNARI.via, SHUNARI.to, { ...SHUNARI.at, x: SHUNARI.at.x - 60 * i });
      await ctx.sleep(4_000);
      return cs;
    });
    await sent(ctx, P, 149801, cs, 'gardens', SHUNARI, (c) => converse(ctx, c, H, [{ greets: SHUNARI.greets }]).then(() => closeAll(c)));
  },

  async 149802(ctx, P) {
    const cs = await P.setup('Aldam is in the mine for A, and then the colony grows', async () => {
      const cs = await two(ctx, P, 'colony', ALDAM.cell, { empty: true }), [a, b] = cs;
      await stageByHook(ctx, a, 'co_1', 50, 'the first contract');
      await stageByHook(ctx, a, 'co_5', 70, 'the mine is at work, and he shows himself');
      if (!await sees(a, ALDAM.rec, LONG)) throw new Unjudged('he is not in the mine for A at CO_5 70');
      await ctx.sleep(3_000);
      await goOut(ctx, a, ALDAM.via, ALDAM.away, ALDAM.awayCell);
      await seamGlobal(ctx, a, 'ColonyState', 23, 'the colony as the hand-ins leave it');
      seam(ctx, a, "StartScript ColonyTimer, and its own count of days set to 4");
      await a.cmd(`mwscript:${ALDAM.dock}:StartScript ColonyTimer`);
      await ctx.sleep(2_000);
      await a.cmd(`mwscript:${ALDAM.dock}:set ColonyTimer.dayspassed to 4`);
      if (!await stageWithin(a, 'colony_update', 70, 30_000)) throw new Unjudged(`the script did not come as far as Colony_update 70 (it reads ${await stageAt(a, 'colony_update')})`);
      await ctx.sleep(5_000);
      await goOut(ctx, a, ALDAM.dock, ALDAM.at, ALDAM.to);
      await goOut(ctx, b, ALDAM.via, { ...ALDAM.at, x: ALDAM.at.x + 80 }, ALDAM.to);
      await ctx.sleep(4_000);
      return cs;
    });
    await sent(ctx, P, 149802, cs, 'colony', ALDAM, null);
  },
};

export default async (ctx) => { if (!skipWithoutBloodmoon(ctx)) await runParts(ctx, DAEDRA.cell, { id: 's2431', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2431_ONLY); };
