// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1165: THE TEMPLE'S "FALSE INCARNATE" (TT_FalseIncarnate) FOR TWO PLAYERS BY ITS TWO ENDINGS: the
// Temple's middle in Ald-ruhn, where one NPC (Elvil Vidron in Suran) is either talked out of his
// claim or killed. Ticket OT3-1030 (the full-game map: "the Temple's middle"). The talk ending wants
// Elvil's disposition at 65 (an INFO disposition filter), and disposition is per character: A's
// persuasion must neither raise B's standing with him nor spare him for B; B's kill must not take
// A's ending. The ids, read from Morrowind.esm (pinned by server/test/s1165plan.test.ts):
//   take:  Tuls Valen (Ald-ruhn, Temple), "false incarnate" = INFO 9522118712685313498: 10.
//   talk:  Elvil Vidron (Suran, exterior 6,-7), "false incarnate" (journal >= 10) =
//          1294929929145704464, the menu 1 / 2; choice 2 at disposition >= 65 = 1315815681109111762:
//          SetFight 0, 50; at >= 40 = 3147028438808011979 (Goodbye, nothing written).
//   kill:  his BILL_TT_Elvil_Vidron: on OnDeath, for a player on the quest, 60.
//   hand:  "false incarnate" at >= 50 = 2740730168508410302: 100, 3 p_restore_health_e;
//          at >= 60 = 29734213442724123767: 100 (the latter answers first at 60).
// Steps:
//   1. both Temple members (faction: SEAM; s484 plays the join) take the quest from Tuls (10).
//   2. A is placed in Suran (SEAM), raises Elvil's disposition toward A (mwscript ModDisposition on
//      A's engine: SEAM, the persuasion minigame is not played), and talks him out of it: 50. B in
//      the temple does not move. A is placed back and hands in: 100 and the three potions.
//   3. B is placed in Suran: Elvil must stand for B (FINDING otherwise). B asks the same and answers
//      choice 2: with no persuasion of its own, B must get the >= 40 line, not 1315815681109111762
//      (FINDING otherwise: A's disposition with Elvil was B's). B kills him with blows through the
//      peer (hitn:): 60 (his OnDeath on B's engine, or a FINDING). A, in Ald-ruhn, does not move.
//   4. B is placed back and hands in: 100 (the 60 line, no potions).
//   5. both relog with fresh browsers: 100 for each, A's potions, engine and stored record.
// THE HOOKS: faction:, mwscript: (the trips, A's ModDisposition), hitn:, toughen, bot: (dialogue).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the Desele's door landing is within the bot's approach of
// Elvil; ModDisposition through mwscript: reaches the disposition the dialogue filter reads on A's
// engine; Elvil's OnDeath runs on the killer's engine (scriptClasses off, the harness default).
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, killUntil, standingExpr } from './_phase.mjs';
import { countOf, factionOf, toughen } from './_journey.mjs';
import { MARKS, converse, findings, pair, reaches, relogBoth, sameAs, seam, snapshotOf, stageNow, stored, storedStage } from './_trib.mjs';
import { scriptMove } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
export const CELL = 'Ald-ruhn, Temple';
export const TULS = 'tuls valen';
export const ELVIL = 'elvil vidron';
export const QUEST = 'tt_falseincarnate';
export const POTION = 'p_restore_health_e';
export const RAISE = 30; // + the fresh character's 45 (base 50, same race +5, Personality 30 -10) = 75 >= 65
export const INFO = { take: '9522118712685313498', menu: '1294929929145704464', talked: '1315815681109111762', refused: '3147028438808011979', paid50: '2740730168508410302', paid60: '29734213442724123767' };
export const SURAN = { line: 'Player->Position 53891 -49976 297 0', re: /^6,-7$/, via: 'hlaalu_loaddoor_ 02' }; // Desele's door
export const HOME = { line: 'Player->PositionCell 3500 4100 14724 0 "Ald-ruhn, Temple"', re: /^ald-ruhn, temple$/i }; // s484's
const WATCH = { quests: [QUEST], globals: [], actors: [] };

const member = async (c) => { const f = await factionOf(c, 'temple'); return f !== undefined && f !== null && String(f) !== ''; };

async function toSuran(ctx, c) {
  seam(ctx, c, `the walk to Suran is not played: ${SURAN.line}`);
  await scriptMove(ctx, c, TULS, SURAN.line, SURAN.re, 'placed in Suran');
}
async function home(ctx, c) {
  seam(ctx, c, `the walk back to ${CELL} is not played: ${HOME.line}`);
  await scriptMove(ctx, c, SURAN.via, HOME.line, HOME.re, `placed back in ${CELL}`);
  await c.waitFor(standingExpr(TULS), 120_000, `${c.name} sees ${TULS} again`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,6')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'tfi', CELL);

  // --- 1. both take it.
  for (const [c, side] of [[a, 0], [b, Math.PI]]) {
    await c.waitFor(standingExpr(TULS), 180_000, `${c.name} sees ${TULS} in "${CELL}"`);
    assert.equal(await stageNow(c, QUEST), null, `${c.name} already has ${QUEST}`);
    seam(ctx, c, 'a Temple member by the faction: hook (s484 plays the real join)');
    await c.cmd('faction:temple:1');
    for (const until = Date.now() + 30_000; Date.now() < until && !(await member(c));) await ctx.sleep(500);
    assert.ok(await member(c), `${c.name} is not a Temple member after the faction: hook`);
    await converse(ctx, c, TULS, [{ topic: 'false incarnate', expectInfo: INFO.take }], { side });
    await reaches(c, QUEST, 10, `Tuls's "false incarnate" (INFO ${INFO.take})`);
  }
  ctx.log('ok: both took TT_FalseIncarnate (10)');

  // --- 2. A talks him out of it.
  const b0 = await snapshotOf(b, WATCH);
  await toSuran(ctx, a);
  await a.waitFor(standingExpr(ELVIL), 120_000, `A sees ${ELVIL}`);
  seam(ctx, a, `Elvil's disposition toward A raised by ${RAISE} (mwscript ModDisposition: the persuasion is not played)`);
  await a.cmd(`mwscript:${ELVIL}:ModDisposition ${RAISE}`);
  await ctx.sleep(2_000);
  await converse(ctx, a, ELVIL, [{ topic: 'false incarnate', expectInfo: INFO.menu }, { choice: 2, expectInfo: INFO.talked }]);
  await reaches(a, QUEST, 50, `Elvil's choice 2 (INFO ${INFO.talked})`);
  await home(ctx, a);
  const pot0 = await countOf(a, POTION);
  await converse(ctx, a, TULS, [{ topic: 'false incarnate', expectInfo: INFO.paid50 }], { side: 0 });
  await reaches(a, QUEST, 100, `the hand-in (INFO ${INFO.paid50})`);
  await ctx.sleep(2_000);
  assert.ok((await countOf(a, POTION)) >= pot0 + 3, `A: the 3 ${POTION} did not arrive`);
  ctx.log('ok: A talked Elvil out of it and handed in (50 -> 100, 3 potions)');
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', 'A talked Elvil out of his claim'));

  // --- 3. B: no persuasion of its own, then the kill.
  await toSuran(ctx, b);
  const stands = await b.waitFor(standingExpr(ELVIL), 120_000, 'elvil').then(() => true, () => false);
  if (!stands) f.add(`${ELVIL} is not standing on B's screen after A talked him out of his claim`);
  else {
    const r = await converse(ctx, b, ELVIL, [{ topic: 'false incarnate', expectInfo: INFO.menu }, { choice: 2 }]);
    if (String(r.info) === INFO.talked || (await stageNow(b, QUEST)) === 50) f.add(`B, with no persuasion, was answered ${r.info} (the disposition-65 line): A's standing with Elvil was B's`);
    else ctx.log(`ok: B's choice 2 was answered ${r.info} (${r.info === INFO.refused ? 'the disposition-40 line' : 'another line'}): Elvil's disposition toward B is B's own`);
    await toughen(ctx, b, 3);
    const k = await killUntil(ctx, b, ELVIL, { dmg: 120, every: 1_500, budgetMs: 180_000 });
    assert.ok(k.n >= 0, `B never killed ${ELVIL} (${k.how}${k.why ? `: ${k.why}` : ''})`);
    const sixty = await b.waitFor(`(function(){var j=JSON.parse(window.omw.state.journalEngine||"{}");for(var k in j)if(k.toLowerCase()==="${QUEST}")return j[k]>=60;return false;})()`, 30_000, '60').then(() => true, () => false);
    if (!sixty) f.add(`B killed ${ELVIL} on the quest and its journal reads ${await stageNow(b, QUEST)}, not 60 (BILL_TT_Elvil_Vidron's OnDeath)`);
    else ctx.log(`ok: B killed ${ELVIL} (${k.n} blows, ${k.how}): 60`);
  }
  if ((await stageNow(a, QUEST)) !== 100) f.add(`B's part moved A's ${QUEST} to ${await stageNow(a, QUEST)}`);

  // --- 4. B's hand-in.
  await home(ctx, b);
  if ((await stageNow(b, QUEST)) === 60) {
    const pot = await countOf(b, POTION);
    await converse(ctx, b, TULS, [{ topic: 'false incarnate', expectInfo: INFO.paid60 }], { side: Math.PI });
    await reaches(b, QUEST, 100, `B's hand-in (INFO ${INFO.paid60})`);
    await ctx.sleep(2_000);
    if ((await countOf(b, POTION)) !== pot) f.add(`B was given the persuasion ending's potions for a kill (${pot} -> ${await countOf(b, POTION)})`);
    ctx.log('ok: B handed in the kill (60 -> 100)');
  } else f.add(`B could not hand in: ${QUEST} reads ${await stageNow(b, QUEST)}`);

  // --- 5. fresh logins, the stored records.
  await ctx.sleep(6_000);
  const live = { b: await stageNow(b, QUEST) };
  [a, b] = await relogBoth(ctx, a, b, 'tfi', boot);
  const [da, db] = [await stored(ctx, MARKS.a), await stored(ctx, MARKS.b)];
  assert.equal(await stageNow(a, QUEST), 100, `A came back with ${QUEST} at ${await stageNow(a, QUEST)}`);
  assert.equal(storedStage(da, QUEST), 100, `the server's record of A holds ${QUEST} at ${storedStage(da, QUEST)}`);
  assert.equal(await stageNow(b, QUEST), live.b, `B came back with ${QUEST} at ${await stageNow(b, QUEST)}, not ${live.b}`);
  assert.equal(storedStage(db, QUEST), live.b, `the server's record of B holds ${QUEST} at ${storedStage(db, QUEST)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the False Incarnate for two players');
  ctx.log("PASS: one Elvil Vidron, two endings: A talked him out of it, B killed him, each on its own disposition and journal; the records and a relog kept both");
}
