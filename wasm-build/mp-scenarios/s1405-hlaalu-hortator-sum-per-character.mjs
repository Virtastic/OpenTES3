// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1405: CRASSIUS CURIO ADDS UP THE FIVE HLAALU VOTES (B6_HlaaluHort), PER CHARACTER. Ticket OT3-1054.
// s490 plays Dram Bero's vote and Yngling's kill (two of the five B6 stages); nothing played the line that
// SUMS them: Curio's "hlaalu hortator" 347813577123929409 filters on B6_BeroHort, B6_CurioHort,
// B6_OmaniHort, B6_UlesHort and B6_YnglingHort all >= 50 and writes B6_HlaaluHort 50 and gives the
// Hortator's belt. A sum over five stages of one journal must read THAT character's journal.
// The ids, read from Morrowind.esm (pinned by server/test/mqplans.test.ts):
//   0. Start as s1400 (the Urshilaku yurt, marks 1410/1411, A2_6_Incarnate 50 by quest:, SEAMS). The five
//      councillors' beats are s490's and the matrix's: SEAM, quest:, logged. A gets all five stages at
//      50; B gets four (no B6_YnglingHort).
//   1. CRASSIUS CURIO, "Vivec, Curio Manor" (SEAM: PositionCell). B asks first: the sum fails for B and
//      Curio answers with the line for a vote already won, 2077181791945931808 (empty); B6_HlaaluHort
//      unset, no belt. Then A asks: 347813577123929409: B6_HlaaluHort 50 and the belt. B's stages
//      stand as they were.
//   2. B WINS THE FIFTH VOTE (quest: B6_YnglingHort 50, SEAM) and asks again: now B is answered by
//      347813577123929409 too (B6_HlaaluHort 50, a belt of B's own), and A holds exactly one belt.
//   3. THE SERVER'S RECORDS and FRESH LOGINS: both hold B6_HlaaluHort 50 and their own stages; the
//      records agree before step 2 for A (B6_HlaaluHort 50) and B (none) too.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the manor takes a PositionCell at Curio's placed spot +60 u;
// no earlier Curio line passes for either character (the "councillor dead" lines need a Dead tally).
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { countOf, relogFresh } from './_journey.mjs';
import { RETAIL, answeredBy, askNot, besideNpc, converse, goTo, journalOf, reach, seam, sees, startPair, stagesAre, storedOf, storedStages } from './_mqk.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;

const CURIO = 'crassius curio';
const ROOM = besideNpc('Vivec, Curio Manor', [492, -216, -491]);
const FIVE = ['b6_berohort', 'b6_curiohort', 'b6_omanihort', 'b6_uleshort', 'b6_ynglinghort'];
const SUM = 'b6_hlaaluhort';
const MARKS = [1410, 1411];

/** Every INFO the run clicks or expects (server/test/mqplans.test.ts checks each on the masters). */
export const INFO = {
  sum: '347813577123929409',
  alreadyVoted: '2077181791945931808',
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-4,18')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let { a, b, boot } = await startPair(ctx, 'hh', MARKS);

  // --- 0. The councillors' votes by seam.
  for (const [c, list] of [[a, FIVE], [b, FIVE.slice(0, 4)]]) for (const q of list) {
    seam(ctx, c, `${q} 50 by the quest: hook (the councillor's own beat is s490's and the matrix's)`);
    await c.cmd(`quest:${q}:50`);
    await reach(c, q, 50, 'the quest: hook');
  }
  const b0 = await journalOf(b, [...FIVE, SUM]);

  // --- 1. Curio's sum: B first (four votes), then A (five).
  await goTo(ctx, a, ROOM, "the road to Curio's manor is not played", { via: 'sul-matuul', i: 0 });
  await goTo(ctx, b, ROOM, "the road to Curio's manor is not played", { via: 'sul-matuul', i: 1 });
  for (const c of [a, b]) await sees(c, CURIO, 'in his manor');
  const rb = await askNot(ctx, b, CURIO, 'hlaalu hortator', [INFO.sum]);
  assert.ok(answeredBy(rb).includes(INFO.alreadyVoted), `B: Curio answered "hlaalu hortator" with INFO ${rb.info}, not the line for a vote already won ${INFO.alreadyVoted} (four stages only)`);
  await stagesAre(b, { [SUM]: null }, 'after four votes');
  await converse(ctx, a, CURIO, [{ topic: 'hlaalu hortator', expectInfo: INFO.sum }], { side: 0 });
  await reach(a, SUM, 50, "Curio's sum");
  assert.equal(await countOf(a, 'hortatorbelt'), 1, "A: Curio's Hortator belt count");
  await ctx.sleep(4_000);
  await stagesAre(b, b0, "A's sum");
  assert.equal(await countOf(b, 'hortatorbelt'), 0, 'B holds the belt A earned');
  ctx.log('ok 1: five votes made A Hlaalu Hortator (B6_HlaaluHort 50, the belt); B, with four, was answered by the vote-already-won line and holds nothing');
  await ctx.sleep(6_000);
  storedStages(await storedOf(ctx, MARKS[0]), { [SUM]: 50 }, 'A');
  storedStages(await storedOf(ctx, MARKS[1]), { [SUM]: null, b6_ynglinghort: null }, 'B');

  // --- 2. B wins the fifth vote.
  seam(ctx, b, 'b6_ynglinghort 50 by the quest: hook (Yngling\'s bribe or death is s490\'s)');
  await b.cmd('quest:b6_ynglinghort:50');
  await reach(b, 'b6_ynglinghort', 50, 'the quest: hook');
  await converse(ctx, b, CURIO, [{ topic: 'hlaalu hortator', expectInfo: INFO.sum }], { side: Math.PI });
  await reach(b, SUM, 50, "Curio's sum for B");
  assert.equal(await countOf(b, 'hortatorbelt'), 1, "B: Curio's Hortator belt count");
  assert.equal(await countOf(a, 'hortatorbelt'), 1, "A's belt count moved with B's sum");
  ctx.log("ok 2: B's fifth vote made B Hlaalu Hortator too; each holds exactly one belt");

  // --- 3. Records and fresh logins.
  await ctx.sleep(6_000);
  const want = { [SUM]: 50 };
  storedStages(await storedOf(ctx, MARKS[0]), want, 'A');
  storedStages(await storedOf(ctx, MARKS[1]), want, 'B');
  a = await relogFresh(ctx, a, 'hh-a', boot);
  b = await relogFresh(ctx, b, 'hh-b', boot);
  await stagesAre(a, { ...want, b6_ynglinghort: 50 }, 'after the relog');
  await stagesAre(b, { ...want, b6_ynglinghort: 50 }, 'after the relog');
  assert.equal(await countOf(a, 'hortatorbelt'), 1, "A's belt after the relog");
  assert.equal(await countOf(b, 'hortatorbelt'), 1, "B's belt after the relog");
  ctx.log('ok 3: the records and fresh logins agree (both B6_HlaaluHort 50, one belt each)');

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log("PASS: Curio's sum of five stages read each character's own journal: A (five) was named, B (four) was not until B's own fifth vote");
}
