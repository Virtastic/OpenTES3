// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1146: THE BLADES TRAINERS FOR TWO PLAYERS: Caius Cosades points both new Blades to the agents
// who train them, and each Balmora trainer welcomes each character once with a gift. Ticket
// OT3-1030 (the full-game map's gap "Blades: the 14 trainer quests"; docs/FULLGAME-COVERAGE.md).
// Each trainer's welcome (PcLevel <= 5, PC in the Blades) has NO journal filter of its own: what
// keeps it to once is the "only to Blades" line placed before it, read off the trainer's journal
// (blades_rithleen, blades_tyermaillin, blades_nine_toes). So the trainer journals must be the
// character's: A asks first, B right after at the same trainer, and B must be welcomed and given
// its gift, never answered as if A's welcome were its own.
// The ids, read from Morrowind.esm (pinned by server/test/s1146plan.test.ts):
//   seams (logged): the Blades at rank 1 (faction:) and A1_1_FindSpymaster 14 (quest:): Caius's
//         package and the join are s444's and s493's.
//   Caius (Balmora, Caius Cosades' House), each character: "blades trainers" 2820632185475114180
//         (names them), then "rithleen" 1169687611517710353, "tyermaillin" 29756244422232211876,
//         "nine-toes" 30183198372594919477 (A1_1 >= 14): blades_rithleen2 / _tyermaillin2 /
//         _nine_toes2 1. Topics a fresh character has not heard are taught with topic:, logged.
//   each trainer's house (mwscript: PositionCell beside the trainer, both players; the walks
//         through Balmora are not played), "blades trainers", A then B:
//           Rithleen    299520821674915083 (steel_cuirass, steel_helm)  again 611315073149616077
//           Tyermaillin 199125112316114851 (apparatus_j_alembic_01)     again 2357887331113424888
//           Nine-Toes   2322012302362129478 (4 ingred_moon_sugar_01)     again 14994101652128814575
//   the record and fresh logins: each character's six journals and its own gifts; each trainer
//         answers both with "only to Blades" after the relog.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a fresh ?start= character is level 1 (the welcome wants
// PcLevel <= 5); the faction: hook's rank 1 is "in the Blades" for the PC faction filter.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, quest:, topic:, mwscript:). Unrun at
// commit time.
import assert from 'node:assert/strict';
import { STEP, countOf } from './_journey.mjs';
import { stageOf } from './_dialogue.mjs';
import { RETAIL } from './_phase.mjs';
import { converse, scriptMove, seamRank } from './_contract.mjs';
import { MARKS, findings, pair, relogBoth, stageByHook, stored, storedHas, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;

const CAIUS = 'caius cosades', HOUSE = "Balmora, Caius Cosades' House";
export const TRAINERS = [
  { npc: 'rithleen', topic: 'rithleen', told: ['1169687611517710353', 'blades_rithleen2'], quest: 'blades_rithleen', welcome: '299520821674915083', again: '611315073149616077', gifts: [['steel_cuirass', 1], ['steel_helm', 1]], cell: "Balmora, Rithleen's House", x: 122, y: 177, z: 22 },
  { npc: 'tyermaillin', topic: 'tyermaillin', told: ['29756244422232211876', 'blades_tyermaillin2'], quest: 'blades_tyermaillin', welcome: '199125112316114851', again: '2357887331113424888', gifts: [['apparatus_j_alembic_01', 1]], cell: "Balmora, Tyermaillin's House", x: 248, y: -4, z: 27 },
  { npc: 'nine_toes', topic: 'nine-toes', told: ['30183198372594919477', 'blades_nine_toes2'], quest: 'blades_nine_toes', welcome: '2322012302362129478', again: '14994101652128814575', gifts: [['ingred_moon_sugar_01', 4]], cell: "Balmora, Nine Toes' House", x: -33, y: -99, z: 155 },
];
const sees = (npc) => `!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(npc)}]`;
const reStr = (s) => s.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Into trainer `t`'s house beside it, by a line run on `via` (an NPC the player stands beside). */
async function visit(ctx, c, via, t) {
  await scriptMove(ctx, c, via, `Player->PositionCell ${t.x} ${t.y} ${t.z} 0 "${t.cell}"`, new RegExp(`^${reStr(t.cell)}$`), `placed beside ${t.npc} in ${t.cell}`);
  await c.waitFor(sees(t.npc), 120_000, `${c.name} sees ${t.npc}`);
}

/** The welcome: the gift line, the trainer's journal 1 and the gifts; then "only to Blades". */
async function welcomed(ctx, c, t, side) {
  const had = Object.fromEntries(await Promise.all(t.gifts.map(async ([id]) => [id, await countOf(c, id)])));
  await converse(ctx, c, t.npc, [{ topic: 'blades trainers', expectInfo: t.welcome }], { side });
  for (const until = Date.now() + STEP; Date.now() < until && (await stageOf(c, t.quest)) !== 1;) await ctx.sleep(1_000);
  assert.equal(await stageOf(c, t.quest), 1, `${c.name}: ${t.npc}'s welcome did not write ${t.quest} 1`);
  for (const [id, n] of t.gifts) assert.ok((await countOf(c, id)) >= had[id] + n, `${c.name}: ${t.npc}'s gift ${n} ${id} did not arrive`);
  await converse(ctx, c, t.npc, [{ topic: 'blades trainers', expectInfo: t.again }], { side });
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'bt', HOUSE);
  for (const c of [a, b]) {
    await c.waitFor(sees(CAIUS), 180_000, `${c.name} sees ${CAIUS}`);
    await seamRank(ctx, c, 'blades', 1, "Caius's join is s444's and s493's");
    await stageByHook(ctx, c, 'a1_1_findspymaster', 14, "the package and the join are s444's");
  }

  // --- 1. Caius names the trainers to each character.
  for (const [c, side] of [[a, 0], [b, Math.PI]]) {
    await converse(ctx, c, CAIUS, [{ topic: 'blades trainers', expectInfo: '2820632185475114180' }, ...TRAINERS.map((t) => ({ topic: t.topic, expectInfo: t.told[0] }))], { side });
    for (const t of TRAINERS) {
      for (const until = Date.now() + STEP; Date.now() < until && (await stageOf(c, t.told[1])) !== 1;) await ctx.sleep(500);
      assert.equal(await stageOf(c, t.told[1]), 1, `${c.name}: Caius's "${t.topic}" did not write ${t.told[1]} 1`);
    }
  }
  ctx.log('ok: Caius named the three Balmora trainers to both');

  // --- 2. each trainer, A then B at once after.
  let via = [CAIUS, CAIUS];
  for (const t of TRAINERS) {
    await Promise.all([visit(ctx, a, via[0], t), visit(ctx, b, via[1], t)]);
    via = [t.npc, t.npc];
    await welcomed(ctx, a, t, 0);
    assert.equal(await stageOf(b, t.quest), undefined, `A's welcome by ${t.npc} wrote B's ${t.quest}`);
    await welcomed(ctx, b, t, Math.PI);
    ctx.log(`ok: ${t.npc} welcomed A, then B, each with its own gift`);
  }

  // --- 3. the record, then fresh logins: each trainer answers both "only to Blades".
  for (const [m, who] of [[MARKS.a, 'A'], [MARKS.b, 'B']]) {
    let d = null;
    for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(1_000)) {
      d = await stored(ctx, m);
      // OT3-1461: wait for the gifts too. The journals are written at once, the inventory by the
      // batched write-behind: B's moon sugar came 0.3 s before this read and landed just after it.
      if (TRAINERS.every((t) => storedStage(d, t.quest) === 1 && t.gifts.every(([id]) => storedHas(d, id)))) break;
    }
    for (const t of TRAINERS) {
      assert.equal(storedStage(d, t.quest), 1, `the server's record of ${who}: ${t.quest}`);
      assert.equal(storedStage(d, t.told[1]), 1, `the server's record of ${who}: ${t.told[1]}`);
      for (const [id] of t.gifts) if (!storedHas(d, id)) f.add(`the server's record of ${who} holds no ${id} (${t.npc}'s gift)`);
    }
  }
  [a, b] = await relogBoth(ctx, a, b, 'bt', boot);
  const last = TRAINERS[TRAINERS.length - 1];
  for (const [c, side] of [[a, 0], [b, Math.PI]]) {
    for (const t of TRAINERS) assert.equal(await stageOf(c, t.quest), 1, `${c.name} came back without ${t.quest}`);
    await c.waitFor(sees(last.npc), 120_000, `${c.name} sees ${last.npc} after the relog`);
    await converse(ctx, c, last.npc, [{ topic: 'blades trainers', expectInfo: last.again }], { side });
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the Blades trainers for two players');
  ctx.log("PASS: Caius named the Balmora trainers to two new Blades, and Rithleen, Tyermaillin and Nine-Toes each welcomed each character once with its own gift; the trainer journals are each character's, through the record and a relog");
}
