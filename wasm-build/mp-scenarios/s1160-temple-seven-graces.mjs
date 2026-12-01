// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1160: THE PILGRIMAGE OF THE SEVEN GRACES (TT_SevenGraces) FOR TWO PLAYERS: the Tribunal Temple's
// middle, whose seven steps are not dialogue but activator scripts, and whose hand-in is gated by a
// LOCAL of the steward NPC. Ticket OT3-1030 (the full-game map: "the Temple's middle, the pilgrimage
// shrines are activator scripts"). The ids, read from Morrowind.esm (pinned by
// server/test/s1160plan.test.ts):
//   take:  Tuls Valen (Ald-ruhn, Temple; Temple rank 8: the "seven graces" lines want a speaker of
//          Temple rank 8), "seven graces" = INFO 35207929259296856 (or its twin 19683932309994734):
//          TT_SevenGraces 10 and bk_PilgrimsPath. Membership by the faction: hook (SEAM: s484 plays
//          the real join with the same speaker).
//   walk:  the seven shrines (_pilgrimage.mjs SHRINES): Kummu, Ghostgate, Gnisis (the Mask of
//          Vivec), Koal Cave (the Ruddy Man), the Palace of Vivec, the Stopped Moon and the Puzzle
//          Canal. Each is the hand's Activate and the script's own MessageBox button 0; each writes
//          its own TT_* journal at 100. The Puzzle Canal's shrine wants 50 first, which the dremora
//          dremora_ttpc writes for a silver longsword ("silver longsword" = 177882818415072153 menu,
//          choice 1 = 1123312651276024537). The trips and the offerings are SEAMS (logged).
//   hand:  templeStewards, the local script of every Temple quest-giver (Tuls Valen among them),
//          sets its local completedGraces to 1 on a CellChanged frame once all seven journals are at
//          100; "seven graces" then answers 11300140492729029260 (or 865231401234484357, the same
//          result with the rank-requirement filter): TT_SevenGraces 100, ModPCFacRep 20 "Temple".
//          Before that it answers 1488680881899826057 (writes nothing).
// WHAT ONLY TWO PLAYERS CAN SHOW: completedGraces is a local of ONE actor that every character talks
// to. A has walked all seven and Tuls's local is 1 on A's engine (and on the peer, if the peer runs
// his script for A's phase). B, with six of the seven, asks him the same question: the answer must
// be the unfinished 1488680881899826057. The 100 line would be A's pilgrimage counted for B (an NPC
// local shared between characters): a FINDING, and the run goes on.
// Steps:
//   1. both take TT_SevenGraces at once beside Tuls; each holds the Pilgrim's Path.
//   2. A walks the seven shrines and comes back; B, waiting in the temple, has no shrine journal,
//      and its TT_SevenGraces is still 10.
//   3. A asks "seven graces": 100. B beside A: nothing moves.
//   4. B walks six (not the Ruddy Man) and asks: the unfinished answer (FINDING otherwise).
//   5. B walks the seventh and asks: 100.
//   6. both relog with fresh browsers: every one of the eight journals is at 100 for each, in the
//      engine and in the server's stored record.
// THE HOOKS: faction: (membership), mwscript: (the trips: Position/PositionCell on a ref of the
// current cell; the 100 gold by AddItem), give: (the offerings), activate: (the hand's Activate),
// bot:msgbox:<n> (the box's own button), bot: (dialogue). Everything the shrines, the dremora and
// Tuls do is Morrowind.esm's.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: each landing (a door's DODT) puts the character where the
// shrine's ref is loaded (the exterior ones are in the landing's 3x3); the activator scripts run on
// the activating client's engine as shrineImperial does in s450; the Puzzle Canal dremora is not
// hostile to a character who did not drown in the puzzle room (its "silver longsword" line has no
// such filter); a fresh character survives Koal Cave's dreugh for the seconds it stands there.
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, standingExpr } from './_phase.mjs';
import { factionOf } from './_journey.mjs';
import { MARKS, converse, findings, pair, reaches, relogBoth, sameAs, seam, snapshotOf, stageNow, stored, storedStage } from './_trib.mjs';
import { scriptMove } from './_contract.mjs';
import { ORDER, SHRINES, pilgrimage } from './_pilgrimage.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;
export const CELL = 'Ald-ruhn, Temple';
export const TULS = 'tuls valen';
export const QUEST = 'tt_sevengraces';
export const INFO = {
  take: ['35207929259296856', '19683932309994734'],
  open: '1488680881899826057',
  done: ['11300140492729029260', '865231401234484357'],
  doneUntaken: '31232196492080230716',
};
const HOME = { line: 'Player->PositionCell 3500 4100 14724 0 "Ald-ruhn, Temple"', re: /^ald-ruhn, temple$/i }; // s484's
const LAST = 'ruddyman'; // the grace B leaves for last
const GRACES = ORDER.map((k) => SHRINES[k].quest);
const WATCH = { quests: [QUEST, ...GRACES], globals: [], actors: [] };

const member = async (c) => { const f = await factionOf(c, 'temple'); return f !== undefined && f !== null && String(f) !== ''; };

async function walk(ctx, c, keys) {
  let via = TULS;
  for (const k of keys) via = await pilgrimage(ctx, c, k, via);
  seam(ctx, c, `the walk back to ${CELL} is not played: ${HOME.line} on ${via}`);
  await scriptMove(ctx, c, via, HOME.line, HOME.re, `placed back in ${CELL}`);
  await c.waitFor(standingExpr(TULS), 120_000, `${c.name} sees ${TULS} again`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,6')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'tsg', CELL);

  // --- 1. both take the pilgrimage.
  for (const [c, side] of [[a, 0], [b, Math.PI]]) {
    await c.waitFor(standingExpr(TULS), 180_000, `${c.name} sees ${TULS} in "${CELL}"`);
    for (const q of WATCH.quests) assert.equal(await stageNow(c, q), null, `${c.name} already has ${q}`);
    seam(ctx, c, 'a Temple member by the faction: hook (s484 plays the real join with Tuls Valen)');
    await c.cmd('faction:temple:1');
    for (const until = Date.now() + 30_000; Date.now() < until && !(await member(c));) await ctx.sleep(500);
    assert.ok(await member(c), `${c.name} is not a Temple member after the faction: hook`);
    await converse(ctx, c, TULS, [{ topic: 'seven graces', expectInfo: INFO.take }], { side });
    await reaches(c, QUEST, 10, `Tuls's "seven graces"`);
  }
  ctx.log('ok: both took TT_SevenGraces (10)');

  // --- 2. A's pilgrimage; B waits in the temple.
  const b0 = await snapshotOf(b, WATCH);
  await walk(ctx, a, ORDER);
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', 'A walked the seven graces'));

  // --- 3. A is blessed, B beside A.
  await converse(ctx, a, TULS, [{ topic: 'seven graces', expectInfo: INFO.done }], { side: 0 });
  await reaches(a, QUEST, 100, "Tuls's hand-in (the steward's completedGraces)");
  ctx.log('ok: A finished the Seven Graces (100)');
  await ctx.sleep(6_000);
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', 'A was blessed for the seven graces'));

  // --- 4. B with six of the seven.
  await walk(ctx, b, ORDER.filter((k) => k !== LAST));
  const r = await converse(ctx, b, TULS, [{ topic: 'seven graces' }], { side: Math.PI });
  const info = String(r.info);
  if ([...INFO.done, INFO.doneUntaken].includes(info)) {
    f.add(`B, with six graces of seven (no ${SHRINES[LAST].quest}), was answered ${info}, the finished line: Tuls's completedGraces local (templeStewards) counted A's pilgrimage for B`);
  } else if (info !== INFO.open) ctx.log(`  (B's unfinished "seven graces" was answered by ${info}, not ${INFO.open}; it wrote ${await stageNow(b, QUEST)})`);
  else ctx.log('ok: B with six graces is told to go on (the steward\'s local is B\'s own)');
  if ((await stageNow(b, QUEST)) !== 10) f.add(`B's ${QUEST} moved to ${await stageNow(b, QUEST)} with six graces of seven`);

  // --- 5. B's seventh.
  await walk(ctx, b, [LAST]);
  if ((await stageNow(b, QUEST)) !== 100) {
    await converse(ctx, b, TULS, [{ topic: 'seven graces', expectInfo: INFO.done }], { side: Math.PI });
    await reaches(b, QUEST, 100, "Tuls's hand-in for B");
  }
  ctx.log('ok: B finished the Seven Graces (100)');
  if ((await stageNow(a, QUEST)) !== 100) f.add(`B's pilgrimage moved A's ${QUEST} to ${await stageNow(a, QUEST)}`);

  // --- 6. fresh logins, the stored records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'tsg', boot);
  const [sa, sb] = [await stored(ctx, MARKS.a), await stored(ctx, MARKS.b)];
  for (const q of WATCH.quests) {
    for (const [c, d] of [[a, sa], [b, sb]]) {
      assert.equal(await stageNow(c, q), 100, `${c.name} came back with ${q} at ${await stageNow(c, q)}`);
      assert.equal(storedStage(d, q), 100, `the server's record of ${c.name} holds ${q} at ${storedStage(d, q)}`);
    }
  }
  ctx.log('ok: both came back with all eight journals at 100, engine and record');
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the Seven Graces for two players');
  ctx.log("PASS: two players walked the Seven Graces each on their own; each shrine's script, the steward's local and the hand-in were each character's own, and the records and a relog kept both");
}
