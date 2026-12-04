// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1571: A FRIEND WITHOUT THE CONTRACT KILLS THE OTHER FRIEND'S FIGHTERS GUILD BOUNTY TARGET, AND
// THE CONTRACT HOLDER STILL FINDS HER AND IS PAID (OT3-1063 pass 104, the writ/bounty case).
// Read from Morrowind.esm (DIAL/INFO, NPC_, CELL) and the scanner's tables (story-kills.json):
//   target: dura gra-bol (NPC_, AIDT fight 30: a townsperson, not hostile by default; one ref, in
//           "Balmora, Dura gra-Bol's House"; the lowest landing from Balmora's door is
//           -1355 846 -669). story-kills.json: dura gra-bol -> fg_orcbounty 100 (info
//           27281154712155116942), so a shared death is a `reset` death (UNIQUE_RESET_HOURS 2).
//   take:   Eydis Fire-Eye, topic "dura gra-bol", INFO 22810386257729208: Journal FG_OrcBounty 10
//           (here by the quest: hook, a seam: the contract talk is s489's ground).
//   pay:    Eydis, "dura gra-bol": INFO 1315817146980114093 (journal FG_OrcBounty >= 10 and
//           Dead "dura gra-bol" >= 1: "I heard that Dura gra-Bol is dead. Here's your 250
//           septims.") or 27281154712155116942 (journal 0 and dead): Journal FG_OrcBounty 100,
//           AddItem Gold_001 250, ModPCFacRep 5 "Fighters Guild". The Dead count is each
//           character's own tally (OT3-319).
// Pass 104 read: B's kill is B's alone (B's tally 1, A's 0); a first blow on a townsperson forks
// her for B (private death), and a shared death would be a `reset` death that stands again for
// A within 2 game hours (about four real minutes). Either way A must find her standing, kill
// her, and be paid; B's journal must not move.
// Asserted:
//   1. A holds FG_OrcBounty 10 and B none; both see Dura standing in her house.
//   2. B kills Dura (hitn: blows, killUntil): B's own tally of dura gra-bol reads 1.
//   3. A's tally of dura gra-bol reads 0 (no credit for a friend's kill), and A draws Dura
//      STANDING within 8 real minutes (fork: at once; shared reset: about 4 minutes).
//   4. A kills Dura: A's tally reads 1. B's journal for FG_OrcBounty is still unset/0.
//   5. Back in the guild, A asks Eydis about "dura gra-bol": FG_OrcBounty 100, A's gold up 250.
//   6. No Lua error on either client.
// SEAMS (logged): the FG join (faction: hook) and the contract (quest: hook); the walk across
// Balmora (mwscript PositionCell); the kills are hitn: blows.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Balmora, Guild of Fighters" is a valid ?start= cell;
// the probe's one row for dura gra-bol is her (one ref); killCountOf names the record of the last
// kill it was told about (tallyOf returns 0 for another record); Eydis offers the topic or
// converse teaches it.
// RETAIL DATA + managed peer + the scanner's tables + TEST_HOOKS (faction:, quest:, mwscript:,
// hitn:). Unrun at commit time (node --check only).
import { killUntil, scriptClassesEnv, standingExpr } from './_phase.mjs';
import { countOf, toughen } from './_journey.mjs';
import { settledTallyOf } from './_dayone.mjs';
import { converse, findings, pair, reaches, seam, skipped, stageNow, stageByHook } from './_trib.mjs';
import { scriptMove } from './_contract.mjs';

export const managedPeer = true;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

const HALL_CELL = 'Balmora, Guild of Fighters';
const QUEST = 'fg_orcbounty', DURA = 'dura gra-bol', EYDIS = 'eydis fire-eye';
const HOUSE = { line: 'Player->PositionCell -1355 846 -669 0 "Balmora, Dura gra-Bol\'s House"', re: /^balmora, dura gra-bol.s house$/i, what: "placed in Dura gra-Bol's house" };
const HALL = { line: 'Player->PositionCell 255 242 215 0 "Balmora, Guild of Fighters"', re: /^balmora, guild of fighters$/i, what: 'placed back in the Guild of Fighters' };

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  const { a, b } = await pair(ctx, 'wr', HALL_CELL);
  for (const c of [a, b]) await toughen(ctx, c, 2);

  // --- 1. A's contract; B has none.
  seam(ctx, a, 'joins the Fighters Guild by the faction: hook (s489 plays the join)');
  await a.cmd('faction:fighters guild:1');
  await stageByHook(ctx, a, QUEST, 10, "Eydis's contract talk (INFO 22810386257729208) is not played");
  for (const c of [a, b]) {
    seam(ctx, c, 'across Balmora to Dura gra-Bol\'s house by PositionCell');
    await scriptMove(ctx, c, EYDIS, HOUSE.line, HOUSE.re, HOUSE.what);
    await c.waitFor(standingExpr(DURA), 60_000, `${c.name} draws no standing ${DURA}`);
  }
  ctx.log('ok: A holds the contract, both see Dura');

  // --- 2. B, without the contract, kills her.
  const kb = await killUntil(ctx, b, DURA, { dmg: 80, budgetMs: 120_000 });
  if (kb.n < 0) throw new Error(`${b.name} never killed ${DURA} (${kb.how}${kb.why ? `: ${kb.why}` : ''})`);
  const tb = await settledTallyOf(b, DURA);
  if (tb !== 1) f.add(`${b.name}'s own tally of ${DURA} reads ${tb} after the kill, not 1`);

  // --- 3. no credit to A; Dura stands again for A.
  const ta0 = await settledTallyOf(a, DURA);
  if (ta0 !== 0) f.add(`${a.name}'s tally of ${DURA} reads ${ta0} after ${b.name}'s kill: a friend's kill credited a bystander`);
  const t0 = Date.now();
  const back = await a.waitFor(standingExpr(DURA), 8 * 60_000, 'standing').then(() => true, () => false);
  if (!back) { f.add(`${a.name} never drew ${DURA} standing within 8 minutes of ${b.name}'s kill: the contract is stranded`); return finish(); }
  ctx.log(`ok: ${DURA} stands for ${a.name} ${Math.round((Date.now() - t0) / 1000)} s after ${b.name}'s kill`);

  // --- 4. A's own kill.
  const ka = await killUntil(ctx, a, DURA, { dmg: 80, budgetMs: 120_000 });
  if (ka.n < 0) { f.add(`${a.name} never killed ${DURA} (${ka.how})`); return finish(); }
  const ta = await settledTallyOf(a, DURA);
  if (ta !== 1) f.add(`${a.name}'s tally of ${DURA} reads ${ta} after its own kill, not 1`);
  const sb = await stageNow(b, QUEST);
  if (sb !== null && sb !== undefined && Number(sb) !== 0) f.add(`${b.name}'s ${QUEST} reads ${sb}: the friend's journal moved`);

  // --- 5. paid by Eydis.
  await scriptMove(ctx, a, DURA, HALL.line, HALL.re, HALL.what);
  const gold0 = await countOf(a, 'gold_001');
  await converse(ctx, a, EYDIS, [{ topic: DURA }]);
  await reaches(a, QUEST, 100, `Eydis's pay line (Dead ${DURA} >= 1)`, 30_000).catch((e) => f.add(String(e.message)));
  const gold1 = await countOf(a, 'gold_001');
  if (gold1 - gold0 !== 250) f.add(`${a.name}'s gold moved ${gold1 - gold0}, not +250`);
  return finish();

  function finish() {
    for (const c of [a, b]) {
      const errs = c.luaErrors();
      if (errs.length) f.add(`${c.name}: Lua errors:\n${errs.join('\n')}`);
    }
    f.check('s1571 a friend kills the bounty target; the holder still finishes');
    ctx.log('PASS: B\'s kill was B\'s alone; A found Dura, killed her and was paid');
  }
}
