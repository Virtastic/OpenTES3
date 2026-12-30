// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2363: THE STEP IS IN THE JOURNAL, AND WHAT IT STARTED IS LOST (finding 1550, OT3-2754). One player. S2363_ONLY=155002 plays only that part.
//   155001. A House Hlaalu stronghold is paid for (HH_Stronghold 50), and the script that counts the days of building is not running. After the next login it runs; six
//           days on, the step 55 comes; the giver sends A there by a real click (60), and the wall and the foreman stand.
//   155002. The switch [persist] stuckJournal = "apply" (OT3-3468, finding 2547): Raven Rock's estate (CO_Estate 40) with the script lost AND the choice of the place lost with it (Aldam Berendus's
//           own number, factorestate). The first login starts the script; its two days go by, and it waits for that number for ever. THE CONTROL, "report", what players have: the next login leaves it
//           at 40 (moved already = NOT JUDGED). Then the server again with "apply": the login sets the quest back to 20; A leads Aldam to the first torch by real clicks and chooses again: 40, and by
//           waiting 50. RED: still 40. Aldam stands in the mine here; a real character may find him by a torch, where the lost walk ended.
//           The mend is on ot3-jan-quest: until it is here the part is a SKIP, and S2363_ONLY=155002 plays it all the same. Not played: the other half of the switch (MS_MatchMaker 118).
// RED WITHOUT THE MEND (155001): no script after the login, no step 55 however long A waits, and the giver has nothing more to say.
// THE BROKEN RECORD is made by the quest: hook: it writes the step and starts nothing, exactly what a page left that was closed within seconds of the line.
// HOOKED (logged as SEAM): that step, the rank in the House, the days (rest:24), more health, the trips.
// NOT JUDGED: the script was running already before the login (then nothing was lost); 155002: the timer never came to its waiting.
// NOT PLAYED: the other rows of RUNS_WHILE in server/src/core/stuckrepair.ts (the same login, the same code; lostscript1550.test.ts reads each against the retail files).
// Pinned to the retail files by server/test/s2363plan.test.ts. RETAIL DATA (155002: with Bloodmoon) + phase tables + managed peer + TEST_HOOKS.
// 155001 about 5 minutes, a guess from s1441; 9 at the most. 155002 about 12, a guess from s1460; 18 at the most. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, SCRIPT_CLASSES_RULES, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, joinFresh, relogFresh } from './_journey.mjs';
import { scriptMove, seamRank } from './_contract.mjs';
import { globalNow, reCell, restUntil, settle } from './_house.mjs';
import { converse, reaches, seam, stageByHook, stageNow, stageWithin } from './_trib.mjs';
import { goInto, goOut, seamGlobal, talkLines } from './_solstheim.mjs';
import { ALDAM, CONSTANS, LINES, MINE, SHRINE, START, TORCH, aldamNear, followKnown } from './s1460-factors-estate-three-sites.mjs';
import { Unjudged, inTree, leftOut, playParts, players, recordOf, strong, tablesEnv, until, wantedOf } from './_parts.mjs';
import { control, rulesOff, turn } from './_switch.mjs';

export const STUCK = [['persist', 'stuckJournal', '"report"', '"apply"']];
export const managedPeer = true;
export const serverRules = `${SCRIPT_CLASSES_RULES}\n${rulesOff(STUCK)}`;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  155001: 'the stronghold that was paid for is built, though the script that builds it had been lost',
  155002: "the lost choice of the estate's place is asked for again at the login, and Raven Rock's estate is built",
};
export const NEEDS = { 155002: ['server/src/core/journalback.ts', "ci(doc.journal, 'co_estate') === 40"] };
export const { ORDER, EXTRA } = inTree([155001, 155002], NEEDS);
export const LIMIT_MS = { 155001: 9 * 60_000, 155002: 18 * 60_000 };
export const timeoutMs = 29 * 60_000;
export const HALL = { tag: 's63hall', cell: 'Balmora, Hlaalu Council Manor', via: 'in_hlaalu_loaddoor_01', giver: 'dondos driler', faction: 'hlaalu', rank: 5, quest: 'hh_stronghold', paid: 50, built: 55, sent: 60,
  script: 'strong_build_start_h', topic: 'stronghold', info: '1310310632278216330', days: 8, foreman: 'durbul gro-rush', wall: 'ex_h_pcfort_01',
  site: { cell: '-5,-5', line: 'Player->Position -35600 -36900 1960 0' } };
// co_9 60: at 10 the login would start colonyreporttimer too, a second repair that is not this part's.
export const ESTATE = { tag: 's63rock', cell: SHRINE, quest: 'co_estate', back: 20, led: 30, chosen: 40, built: 50, script: 'colonyestatetimer', days: 8,
  before: [['tr_dbattack', 50], ...Object.entries(START.a.journal), ['co_9', 60]], globals: START.a.globals };

/** The global script `id` as this page's engine has it: { present, running, vars } (gscript:), or null when it does not answer. */
export async function scriptNow(ctx, c, id) {
  const nonce = String(Date.now() % 1e9);
  return await until(ctx, async () => {
    await c.cmd(`gscript:${id}:${nonce}`);
    await ctx.sleep(1_000);
    const p = JSON.parse(String(await c.eval('window.omw.state.globalScript||""')) || 'null');
    return p && String(p.nonce) === nonce && String(p.id).toLowerCase() === id ? p : null;
  }, 20_000);
}
/** The step without its script, then a login: the server puts the script into the record, and the page runs it. */
async function lostAndBack(ctx, P, c, boot, Q, stage) {
  await P.setup('the step without its script', async () => {
    await stageByHook(ctx, c, Q.quest, stage, 'the page was closed right after the line: the step was kept, the script was not');
    const s = await scriptNow(ctx, c, Q.script);
    if (!s) throw new Unjudged('the page does not say which scripts run (gscript:)');
    if (s.running) throw new Unjudged(`${Q.script} runs already: nothing was lost`);
    await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', LONG, 'the server has the step');
  });
  const back = await P.setup('A logs in again', async () => { P.off(c); const n = await relogFresh(ctx, c, `${Q.tag}-a`, boot); P.on(n); return n; });
  const fixed = srvEvents(ctx, 'players.stuck_repair').filter((e) => JSON.stringify(e.repairs ?? []).toLowerCase().includes(Q.script)).at(-1);
  const now = await until(ctx, async () => { const s = await scriptNow(ctx, back, Q.script); return s?.running ? s : null; }, 30_000);
  assert.ok(now, `${Q.script} does not run after the login at ${Q.quest} ${stage} (the server's repair: ${JSON.stringify(fixed ?? null)})`);
  ctx.log(`   ${Q.script} runs again: ${JSON.stringify(now.vars ?? null)}; the server's repair: ${JSON.stringify(fixed ?? null)}`);
  if (!fixed) throw new Unjudged(`${Q.script} runs, but not by the login's repair`);
  return back;
}
export const PARTS = {
  async 155001(ctx, P) {
    const H = HALL;
    const [a0, boot] = await P.setup('A in the Council Manor', async () => {
      const { cs: [c], boot: b } = await players(ctx, P, H.tag, H.cell, 1);
      await c.waitFor(standingExpr(H.giver), LONG, `A sees ${H.giver}`);
      await seamRank(ctx, c, H.faction, H.rank, 'the career is not played');
      return [c, b];
    });
    const a = await lostAndBack(ctx, P, a0, boot, H, H.paid);
    const days = await restUntil(ctx, a, H.quest, H.built, H.days);
    assert.ok(await stageWithin(a, H.quest, H.built, 20_000), `after ${days} days of A's own the stronghold is not begun (${H.quest} ${await stageNow(a, H.quest)})`);
    if (Number(await globalNow(a)) !== 1) P.fault(`Stronghold is ${await globalNow(a)} after ${days} days, not 1`);
    ctx.log(`   ${H.quest} ${H.built} after ${days} day(s)`);
    await a.waitFor(standingExpr(H.giver), LONG, `A sees ${H.giver} again`);
    await converse(ctx, a, H.giver, [{ topic: H.topic, expectInfo: H.info }]);
    await reaches(a, H.quest, H.sent, `${H.giver}'s "${H.topic}"`);
    await P.setup('the way there', async () => {
      await strong(ctx, P, [a], 1);
      seam(ctx, a, `to the site (${H.site.cell}) by Position (the way there is not played)`);
      await scriptMove(ctx, a, H.via, H.site.line, reCell(H.site.cell), 'at the site');
      await ctx.sleep(5_000);
    });
    if (!(await settle(ctx, a, H.wall, true))) P.fault(`${H.wall} does not stand at the site`);
    if (!(await a.waitFor(standingExpr(H.foreman), LONG, 'x').then(() => true, () => false))) P.fault(`the foreman ${H.foreman} does not stand at the site`);
  },
  async 155002(ctx, P) {
    const E = ESTATE;
    const [a0, boot] = await P.setup('A away from Raven Rock', async () => {
      const { cs: [c], boot: b } = await players(ctx, P, E.tag, E.cell, 1);
      for (const [q, i] of E.before) await stageByHook(ctx, c, q, i, 'the colony so far (s1460)');
      for (const [g, v] of Object.entries(E.globals)) await seamGlobal(ctx, c, g, v, 'the colony so far (s1460)');
      return [c, b];
    });
    const waits = (vars) => Object.entries(vars ?? {}).some(([k, v]) => k.toLowerCase() === 'done' && Number(v) === 1);
    const a1 = await P.setup('the timer waits for a choice that is gone', async () => {
      const c = await lostAndBack(ctx, P, a0, boot, E, E.chosen);
      for (let d = 0; d < 4 && !waits((await scriptNow(ctx, c, E.script))?.vars); d++) await restUntil(ctx, c, E.quest, E.built, 1);
      const doc = await recordOf(ctx, c.name, (x) => waits(Object.entries(x.scriptVars ?? {}).find(([s]) => s.toLowerCase() === E.script)?.[1]), 30_000);
      if (!doc) throw new Unjudged(`the server's record never says that ${E.script} waits (${JSON.stringify((await scriptNow(ctx, c, E.script))?.vars ?? null)})`);
      return c;
    });
    let c = a1;
    await control(P, 'the login leaves it as it is', async () => {
      P.off(c); c = await relogFresh(ctx, c, `${E.tag}-a`, boot); P.on(c);
      ctx.log(`   the server's word on it: ${JSON.stringify(srvEvents(ctx, 'players.stuck_journal').at(-1) ?? null)}`);
      return await stageNow(c, E.quest) === E.chosen || `${E.quest} is ${await stageNow(c, E.quest)}`;
    });
    const a = await P.setup('the switch on, and A logs in once more', async () => {
      P.off(c); await c.close();
      await turn(ctx, STUCK, true);
      const n = await joinFresh(ctx, `${E.tag}-a`, boot); P.on(n); return n;
    });
    ctx.log(`   the server's word on it: ${JSON.stringify(srvEvents(ctx, 'players.stuck_journal').at(-1) ?? null)}`);
    assert.equal(await stageNow(a, E.quest), E.back, `the choice is gone for good and nobody asks for it again: ${E.quest} after the login`);
    // The same clicks as A's in s1460, from the step where he offers to come along.
    const info = (key, at) => LINES.find((l) => l.npc === ALDAM && l.who.includes('a') && (l.topic === key || l.choice === key) && l.state.journal[E.quest] === at)?.info;
    await P.setup('to him in the mine', async () => { await strong(ctx, P, [a], 4); await goInto(ctx, a, CONSTANS, MINE, { x: 4850, y: 3430, z: 12690 }); });
    await talkLines(ctx, a, ALDAM, { greeting: info('greeting', E.back), side: 0, steps: [{ topic: 'estate', info: info('estate', E.back) }, { choice: 1, info: info(1, E.back) }] });
    await reaches(a, E.quest, E.led, 'he comes along');
    await P.setup('with him to the first torch (that he follows is judged in s1460)', async () => {
      await followKnown(ctx, a);
      await goOut(ctx, a, ALDAM, { x: TORCH[1].x, y: TORCH[1].y, z: TORCH[1].z }, TORCH[1].cell);
      await aldamNear(ctx, a, 'the first torch');
      await ctx.sleep(3_000);
    });
    await talkLines(ctx, a, ALDAM, { greeting: info('greeting', E.led), side: 0, steps: [{ topic: 'estate', info: info('estate', E.led) }, { choice: 3, info: info(3, E.led) }] });
    await reaches(a, E.quest, E.chosen, 'the place is chosen again');
    await P.setup('away from the colony', () => goInto(ctx, a, ALDAM, E.cell, { x: 3411, y: 4300, z: 16407 }));
    const days = await restUntil(ctx, a, E.quest, E.built, E.days);
    assert.ok(await stageWithin(a, E.quest, E.built, 20_000), `${days} days after the new choice the estate is not built: ${JSON.stringify((await scriptNow(ctx, a, E.script))?.vars ?? null)}`);
    ctx.log(`   ${E.quest} ${E.back} at the login, ${E.chosen} by a new choice, ${E.built} after ${days} day(s)`);
  },
};
const LOOKS = {
  155001: [[HALL.quest], [HALL.giver, HALL.foreman], /stuck_repair|strong_build|stronghold/i],
  155002: [[ESTATE.quest], [], /stuck_repair|colonyestate|co_estate/i],
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!process.env.S2363_ONLY) leftOut(ctx, EXTRA, NEEDS);
  if (!ctx.startSimPeer(HALL.site.cell)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  await playParts(ctx, { id: 's2363', PARTS, CLAIMS, LIMIT_MS, LOOKS }, wantedOf(process.env.S2363_ONLY, ORDER, EXTRA));
}
