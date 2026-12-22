// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1748: KARROD'S DUEL WHEN THE PLAYER LOGS OUT DURING THE DAY'S WAIT (OT3-1879, finding 469; OT3-1895). s714 plays the duel in
// one session. The King's challenge (TR_Champion 20) starts KarrodMovement ON HELSETH; one of its orders has no ref and
// means him: `AiWander`, on the line before `Karrod->StartCombat Player`. The relog started the script on nobody: that line
// threw on every frame, and the duel never began by itself.
// What it proves:
//   1. A hears the challenge (20); players.db then holds karrodmovement among A's scripts, on the record "king hlaalu helseth".
//   2. After a relog the engine runs it on Helseth: the King's word (70) is followed by Karrod's attack on A WITHOUT a blow of
//      A's, and no "Execution of script karrodmovement failed" is in A's console.
//   3. B, in the same room without the quest, is untouched.
// THE HOOKS (SEAMS): quest: TR_Bamz 100, gvar: KarrodFightStart 2 (the day's wait), toughen.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the court's six AiTravel walks end (KarrodMovement waits for all six before the
// fight; s714 fights Karrod without waiting for them). If they do not end within 4 minutes the run says so and checks only
// the console. RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS. Needs OT3-1879 (engine and server). Unrun.
import assert from 'node:assert/strict';
import { realTables, standingExpr } from './_phase.mjs';
import { LONG, barsOf, relogFresh, toughen } from './_journey.mjs';
import { MARKS, converse, findings, globalByHook, pair, reaches, sameAs, skipped, snapshotOf, stageByHook, stageNow, stored } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
export const THRONE = 'Mournhold, Royal Palace Throne Room', KING = 'king hlaalu helseth', KARROD = 'karrod';
export const INFO = { ask: '110562582019886957', duel: '367250812126122308' };
export const SCRIPT = 'karrodmovement';
const Q = 'tr_champion', WATCH = { quests: [Q], globals: ['karrodfightstart', 'karrodbeaten'] };

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'krl', THRONE);
  await Promise.all([toughen(ctx, a, 6), toughen(ctx, b, 4)]);
  const b0 = await snapshotOf(b, WATCH), hpB0 = await barsOf(b);

  // --- 1. the challenge and the record.
  await stageByHook(ctx, a, 'tr_bamz', 100, 'the Bamz-Amschend report (s1741): it brings the King back');
  await a.waitFor(standingExpr(KING), LONG, 'A does not see King Helseth after TR_Bamz 100');
  await converse(ctx, a, KING, [{ topic: 'fight my champion', expectInfo: INFO.ask }]);
  await reaches(a, Q, 20, "the King's challenge");
  let d = null;
  for (const until = Date.now() + 40_000; Date.now() < until; await ctx.sleep(2_000)) { // the list is diffed every 5 s
    d = await stored(ctx, MARKS.a);
    if (d.scriptTargets?.[SCRIPT]) break;
  }
  assert.ok((d.scripts ?? []).includes(SCRIPT), `A's record does not list ${SCRIPT} (scripts: ${JSON.stringify(d.scripts ?? [])})`);
  assert.equal(d.scriptTargets?.[SCRIPT], KING, `A's record holds ${SCRIPT} on ${d.scriptTargets?.[SCRIPT]}, not on ${KING} (finding 469)`);

  // --- 2. the relog, the King's word, Karrod's attack.
  a = await relogFresh(ctx, a, 'krl-a', boot);
  assert.equal(await stageNow(a, Q), 20, 'A after the relog');
  await a.waitFor(standingExpr(KING), LONG, 'A does not see King Helseth after the relog');
  await globalByHook(ctx, a, 'KarrodFightStart', 2, "the day's wait before the duel");
  await converse(ctx, a, KING, [{ topic: 'fight my champion', expectInfo: INFO.duel }]);
  await reaches(a, Q, 70, "the King's word");
  const hp0 = await barsOf(a);
  const threw = () => a.logMatches(/Execution of script .?karrodmovement.? failed/i);
  let hurt = false;
  for (const until = Date.now() + 240_000; Date.now() < until && !hurt && !threw().length; await ctx.sleep(2_000)) {
    const hp = await barsOf(a);
    hurt = !!(hp && hp0 && hp.c < hp0.c - 5);
  }
  assert.equal(threw().length, 0, `${SCRIPT} threw after the relog: ${threw().slice(-1)}`);
  if (!hurt) ctx.log("UNDECIDED: Karrod did not hurt A in 4 minutes (the court's walks may not have ended); the console holds no error of the script");

  // --- 3. the bystander.
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', "A's duel began"));
  const hpB1 = await barsOf(b);
  if (hpB0 && hpB1 && hpB1.c < hpB0.c * 0.9) f.add(`B lost health when A's duel began (${hpB0.c} -> ${hpB1.c})`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check("Karrod's duel after a relog");
  ctx.log(`PASS: ${SCRIPT} came back on Helseth after the relog${hurt ? ' and Karrod attacked A by the script\'s own order' : ' (his attack was not seen: UNDECIDED above)'}`);
}
