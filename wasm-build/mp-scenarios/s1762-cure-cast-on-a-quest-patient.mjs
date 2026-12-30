// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1762: A CURE CAST ON A QUEST'S PATIENT (finding 480), for two strangers on the same quests. A patient's script waits on the
// player's own engine for the disease to go (GetCommonDisease / GetBlightDisease == 0). Until 480 the cure went to the sim
// peer's copy only, and the stage never came. The ids, read from Morrowind.esm (pinned by server/test/s1762plan.test.ts):
//   1. LETTE, Tel Mora (TT_CuringTouch, both at 10 by Tharer's line): A casts "cure common disease other" (touch) on her: 50 for
//      A. In B's world she is still ill: B stays at 10, casts the same cure and gets 50 of B's own.
//   2. Both tell Tharer Rotheloth (Molag Mar, Temple): 100 and bookskill_restoration4 each.
//   3. THE KWAMA QUEEN of the Gnisis mine (IL_GnisisBlight), who cannot be handed a potion: the same with "cure_blight_target".
// SEAMS (logged): Temple rank 1 (faction:), IL_GnisisBlight 10 (quest:), the trips (mwscript: Position), the spells learned,
// Restoration 100 and the magicka (prepareCast), topics taught when no line links them, the two blighted kwama warriors (AI
// Fight 90) beside the queen killed (hitn:). The casts are real key presses.
// EACH CASTER HAS A SPOT OF THEIR OWN (`at`, `atB`), on two sides of the patient: from one spot the other's body, or a
// warrior, takes the touch or the bolt.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the landings stand on the floor with nothing between caster and patient.
// RETAIL DATA + an engine with OT3-1852 (rebake) + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, rowOf, standingExpr } from './_phase.mjs';
import { countUntil, toughen } from './_journey.mjs';
import { findings, pair, reaches, seam, stageByHook, stageNow, stageWithin } from './_trib.mjs';
import { converse, scriptMove, seamRank } from './_contract.mjs';
import { moveNear } from './_dialogue.mjs';
import { castAt, prepareCast } from './_spell.mjs';
import { clearFoes } from './_daedric.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;

export const THARER = 'tharer rotheloth', BOOK = 'bookskill_restoration4';
export const INFO = { sent: '7104251811572923309', cured: '2347828951792628035' };
export const TEMPLE = { cell: 'Molag Mar, Temple', via: 'saras orelu', at: [438, -78, 4], re: /^molag mar, temple$/i };
// `at`, `atB`: where A and B stand; `pos`: where the patient is placed (the aim when the probe has no row yet).
export const PATIENTS = {
  lette: { npc: 'lette', cell: '13,14', via: 'nina', at: [109961, 121930, 90], atB: [109841, 121930, 90], pos: [109901, 121930, 82], touch: true, re: /^13,14$/, quest: 'tt_curingtouch', spell: 'cure common disease other', disease: 'swamp fever' },
  queen: { npc: 'kwama queen_gnisis', cell: 'Gnisis, Lower Eggmine', via: 'lugrub gro-ogdum', at: [1600, -3250, 385], atB: [1956, -3482, 405], pos: [1823, -3230, 364], foe: 'kwama warrior blighted', re: /^gnisis, lower eggmine$/i, quest: 'il_gnisisblight', spell: 'cure_blight_target', disease: 'ash-chancre' },
};

const lineTo = (s, at) => (/^-?\d+,-?\d+$/.test(s.cell) ? `Player->Position ${at.join(' ')} 0` : `Player->PositionCell ${at.join(' ')} 0 "${s.cell}"`);
async function go(ctx, c, from, to, at = to.at) {
  seam(ctx, c, `the trip from ${from.cell} to ${to.cell} is not played`);
  await scriptMove(ctx, c, from.via, lineTo(to, at), to.re, `placed in ${to.cell}`);
}
/** Kills every living `rec` near `c`: the hook strikes the nearest living one and says when there is none left. */
async function clear(ctx, c, rec) {
  seam(ctx, c, `every ${rec} beside the patient killed by hitn:`);
  const none = () => c.logMatches(/mpTestHit: no victim/).length;
  for (let i = 0; i < 12; i++) {
    const n = none();
    await c.cmd(`hitn:${rec}:400`);
    await ctx.sleep(1_500);
    if (none() > n) return;
  }
  ctx.log(`  (${c.name}: still a living ${rec} in the cell after 12 blows)`);
}

/** `c` casts the cure at the patient until `c`'s own quest moves to 50; `o`, beside them at 10, must not move. */
async function cure(ctx, f, p, c, o, side) {
  await c.waitFor(standingExpr(p.npc), 120_000, `${c.name} sees ${p.npc}`);
  assert.equal(await stageNow(c, p.quest), 10, `${c.name} is not at ${p.quest} 10 before casting`);
  const was = await stageNow(o, p.quest);
  await prepareCast(c, ctx, p.spell, 'restoration');
  let done = false, casts = 0;
  for (; casts < 8 && !done; casts++) {
    // A touch goes to whoever is in front, and Lette walks about: the first play (r-s1762) went up to her once, cast eight times
    // and had cliff racers at it all the while. So the attackers go first, and each cast starts beside her.
    if (p.touch) {
      await clearFoes(ctx, c, { keep: [p.npc], why: 'they take the touch, or break the cast' });
      await moveNear(ctx, c, p.npc, { side, reach: 100 });
    }
    const r = await rowOf(c, p.npc), me = JSON.parse(String(await c.eval('window.omw.state.pose||"null"')));
    const said = () => c.eval('String(window.omw.state.castAt||"")+" magicka "+String(window.omw.state.selfMagicka||"")+" health "+String(window.omw.state.selfStats||"")');
    const before = await said();
    await castAt(c, ctx, Number.isFinite(r?.x) ? r : { x: p.pos[0], y: p.pos[1], z: p.pos[2] });
    ctx.log(`  (${c.name}: cast ${casts + 1} from ${r && me ? Math.round(Math.hypot(r.x - me.x, r.y - me.y)) : '?'} u; before: ${before}; after: ${await said()})`);
    done = await stageWithin(c, p.quest, 50, 6_000);
  }
  assert.ok(done, `${c.name} cast "${p.spell}" at ${p.npc} ${casts} times and ${p.quest} stays at ${await stageNow(c, p.quest)}: the cure missed, or it never reached ${c.name}'s own copy (finding 480)`);
  await ctx.sleep(5_000);
  if ((await stageNow(o, p.quest)) !== was) f.add(`${c.name}'s cure of ${p.npc} moved ${o.name}'s ${p.quest} ${was} -> ${await stageNow(o, p.quest)}: one patient's cure was everybody's`);
  ctx.log(`ok: ${c.name} cured ${p.npc} with ${casts} cast(s): ${p.quest} 50; ${o.name} stays at ${was}`);
  await c.cmd('stance:none');
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('13,14')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  const { a, b } = await pair(ctx, 'cq', TEMPLE.cell);
  const both = [[a, 0], [b, Math.PI]], { lette, queen } = PATIENTS;

  // --- 1. Lette.
  for (const [c, side] of both) {
    await c.waitFor(standingExpr(THARER), 180_000, `${c.name} sees ${THARER}`);
    await seamRank(ctx, c, 'temple', 1, 's484 plays the real join');
    await converse(ctx, c, THARER, [{ topic: 'lette', expectInfo: INFO.sent }], { side });
    await reaches(c, lette.quest, 10, 'Tharer sends them to Lette');
  }
  await go(ctx, a, TEMPLE, lette);
  await go(ctx, b, TEMPLE, lette, lette.atB);
  await cure(ctx, f, lette, a, b, 0);
  await cure(ctx, f, lette, b, a, Math.PI);

  // --- 2. the hand-in.
  for (const [c, side] of both) {
    await go(ctx, c, lette, TEMPLE);
    await c.waitFor(standingExpr(THARER), 120_000, `${c.name} sees ${THARER} again`);
    await converse(ctx, c, THARER, [{ topic: 'lette', expectInfo: INFO.cured }], { side });
    await reaches(c, lette.quest, 100, 'Tharer hears that Lette is well');
    assert.ok(await countUntil(ctx, c, BOOK, (n) => n >= 1) >= 1, `${c.name} was not given ${BOOK}`);
  }
  ctx.log('ok: both were thanked by Lette and rewarded by Tharer');

  // --- 3. the queen.
  for (const [c] of both) {
    await toughen(ctx, c, 3); // two blighted warriors stand beside her
    await stageByHook(ctx, c, queen.quest, 10, "General Darius's order; his line starts after IL_WidowLand (s482)");
  }
  await go(ctx, a, TEMPLE, queen);
  await a.waitFor(standingExpr(queen.npc), 120_000, `A sees ${queen.npc}`);
  await clear(ctx, a, queen.foe);
  await go(ctx, b, TEMPLE, queen, queen.atB);
  await cure(ctx, f, queen, a, b);
  await cure(ctx, f, queen, b, a);

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('cures cast on quest patients by two players');
  ctx.log("PASS: a cure cast on Lette and on the Gnisis kwama queen finished the caster's own quest stage, and only the caster's");
}
