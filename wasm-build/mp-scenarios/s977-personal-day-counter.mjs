// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s977: "COME BACK TOMORROW" COUNTS ON EACH CHARACTER'S OWN CALENDAR (OT3-777, the proof of
// 7e1c32c9 with [sharing] personalDayCounters = true).
// The four world-class day counters (WaitOneDay on Kaye, Synnolian Tunifus, Iulus Truptor and
// Yagrum Bagarn; NarisaAdus; BolsIndalen; BrynjolfrScript) bump the NPC local localdaysPassed
// once whenever `currentDay != Day`, and their dialogue reads it. A rest moves only the rester's
// calendar (m7.ts time.personal; with restSky = "shared" whole days of it reach the clock), so on
// the peer's shared clock a personal rest never advanced them. With the flag the counters are
// client class: each character's client runs them on its own calendar and their locals are filed
// on the character (class table off, the default: they join ownLocalScripts, and
// peerClientLocals drops the peer copy's writes).
// THE NPC: Kaye, Ebonheart, Imperial Chapels (script WaitOneDay). From Morrowind.esm, Greeting 5:
//   - IC18_Silver_Staff 1..49, IC18_Silver_not != 1: INFO 2274826274245472624 opens the menu
//     "still working" 1 / "too difficult" 2; choice 2 = INFO 31725309361540014739:
//     Journal IC18_Silver_not 1, `set localdayspassed to 1`, Goodbye. No faction filter: a
//     ?start= character who is not in the cult is answered.
//   - IC18_Silver_not == 1, localdaysPassed < 2, IC19_Restless_Spirit < 50:
//     INFO 24271227731999322853 "I told you not to come back for a full day."
//   - IC18_Silver_not == 1, localdaysPassed >= 2, IC19 < 50: INFO 7997110241558929349, the next
//     mission: Journal IC19_Restless_Spirit 1, 100 gold.
// What it proves:
//   1. A and B (no party) each get IC18_Silver_Staff 1 (quest: hook) and quit it with Kaye by the
//      real choice 2: each engine journal reads IC18_Silver_not 1.
//   2. CONTROL: on the same day both are told "not for a full day" (INFO 24271227731999322853).
//   3. A rests 24 h (sleep: hook, the real per-hour rest; TR_dbAttack 50 first so Tribunal's
//      Dark Brotherhood ambush cannot wake A, s150/s453): A slept 24, the server filed A's
//      personal offset, and A's calendar day differs from B's.
//   4. A talks to Kaye: the next mission (INFO 7997110241558929349), IC19_Restless_Spirit 1.
//   5. B, who did not rest, still gets "not for a full day" (INFO 24271227731999322853) and has
//      no IC19: A's rest moved A's count only.
// THE HOOKS, plainly: quest: (the IC18 stage Kaye would have given, and TR_dbAttack 50), sleep:
// (the Rest window's button). The quit, the greetings and the count are the game's.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - "Ebonheart, Imperial Chapels" is a valid ?start= cell and the managed peer holds it (s483);
//   - the phase tables (harness default, also exported below) mark WaitOneDay `day-counter`;
//   - no earlier Greeting 0-4 line answers a fresh, healthy character before Kaye's Greeting 5;
//   - the sleep: hook is allowed in the chapel (the hook does not ask the Rest window's verdict).
// RETAIL DATA (Morrowind + Tribunal for TR_dbAttack) + managed peer + TEST_HOOKS; server and
// tables with 7e1c32c9 (peer rebuild). Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, scriptClassesEnv, srvEvents } from './_phase.mjs';
import { STEP, countOf } from './_journey.mjs';
import { stageExpr, stageOf } from './_dialogue.mjs';
import { converse } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
export const serverRules = '\n[sharing]\npersonalDayCounters = true\n';
export const serverEnv = scriptClassesEnv; // the scanner's real tables (the `day-counter` marks)

const CELL = 'Ebonheart, Imperial Chapels';
const KAYE = 'kaye';
const STAFF = 'ic18_silver_staff', QUIT = 'ic18_silver_not', NEXT = 'ic19_restless_spirit';
const INFO_MENU = '2274826274245472624';
const INFO_QUIT = '31725309361540014739';
const INFO_WAIT = '24271227731999322853'; // "I told you not to come back for a full day."
const INFO_NEXT = '7997110241558929349'; // the next mission (IC19_Restless_Spirit 1)
const HOURS = 24;

const timeOf = async (c) => JSON.parse(await c.eval('window.omw.state.gameTime||"{}"'));
/** The INFO ids a report answered with (its own, plus every non-voice response). */
const answered = (r) => [String(r.info), ...(Array.isArray(r.responses) ? r.responses.filter((x) => x && x.type !== 'voice').map((x) => String(x.info)) : [])];
const greetedWith = async (ctx, c, side, want, what) => {
  const r = await converse(ctx, c, KAYE, [], { side });
  const got = answered(r);
  ctx.log(`  ${c.name}: Kaye greets with INFO ${r.info} (${what}?)`);
  assert.ok(got.includes(want), `${c.name}: Kaye's greeting was INFO ${r.info}, not ${want} (${what}); responses ${JSON.stringify(r.responses)}`);
  return r;
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: CELL };
  const a = await ctx.launchClient('day-a', '', boot);
  const b = await ctx.launchClient('day-b', '', boot);
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(KAYE)}]`, 180_000, `${c.name} sees Kaye in "${CELL}" (cell "${await c.eval('String(window.omw.state.cell||"")')}")`);
  }

  // --- 1. each quits IC18 with Kaye by the real choice: Journal IC18_Silver_not 1, localdayspassed 1.
  for (const [c, side] of [[a, 0], [b, Math.PI]]) {
    await c.cmd(`quest:${STAFF}:1`);
    await c.waitFor(stageExpr(STAFF, 1), STEP, `${c.name}: ${STAFF} reads 1 (quest: hook)`);
    await converse(ctx, c, KAYE, [{ choice: 2, expectInfo: INFO_QUIT }], { side });
    await c.waitFor(stageExpr(QUIT, 1), STEP, `${c.name}: quitting with Kaye (INFO ${INFO_QUIT} after menu ${INFO_MENU}) did not write ${QUIT} 1 (engine journal ${JSON.stringify(await stageOf(c, QUIT))})`);
  }
  ctx.log('ok: A and B each quit IC18 with Kaye (IC18_Silver_not 1, localdayspassed 1)');
  await ctx.sleep(3_000); // the quit's local write is filed before anyone talks again

  // --- 2. control: on the same day both are told to wait.
  await greetedWith(ctx, a, 0, INFO_WAIT, 'A, same day: not for a full day');
  await greetedWith(ctx, b, Math.PI, INFO_WAIT, 'B, same day: not for a full day');
  ctx.log('ok: on the quitting day Kaye tells both to wait a full day');

  // --- 3. A rests 24 h.
  const tA0 = await timeOf(a), tB0 = await timeOf(b);
  await a.cmd('quest:tr_dbattack:50'); // OT3-757: dbattackScript's ambush stands down at TR_dbAttack >= 50
  await a.waitFor(`Object.entries(JSON.parse(window.omw.state.journalEngine||"{}")).some(([k,v])=>k.toLowerCase()==="tr_dbattack"&&v>=50)`,
    STEP, 'TR_DBAttack reads 50 (the ambush script stands down)');
  await a.eval('window.omw.state.slept = ""; 1');
  await a.cmd(`sleep:${HOURS}`);
  await a.waitFor('String(window.omw.state.slept||"") !== ""', 2 * STEP, 'the engine answered the sleep');
  const slept = String(await a.eval('window.omw.state.slept'));
  assert.notEqual(slept, '-1', 'mp.restHours is not bound on this engine');
  assert.equal(slept, String(HOURS), `A slept ${slept} of ${HOURS} h: something woke A (WakeUpPC) or A died`);
  let total = NaN;
  for (const until = Date.now() + STEP; Date.now() < until && !(total >= HOURS - 0.5); await ctx.sleep(1_000)) {
    const filed = srvEvents(ctx, 'time.personal').filter((e) => e.from === a.name);
    total = filed.length ? Number(filed[filed.length - 1].total) : NaN;
  }
  assert.ok(total >= HOURS - 0.5, `the server did not file A's ${HOURS} h rest as A's personal offset (${Number.isNaN(total) ? 'no time.personal line for A' : `total ${total}`})`);
  await ctx.sleep(5_000); // the clock settles (whole days stay on A's clock) and WaitOneDay ticks on A
  const tA1 = await timeOf(a), tB1 = await timeOf(b);
  ctx.log(`the rest: time.personal total ${total} h; A day ${tA0.day} -> ${tA1.day} (abs ${tA0.abs} -> ${tA1.abs}); B day ${tB0.day} -> ${tB1.day}`);
  assert.notEqual(tA1.day, tB1.day, `after A's ${HOURS} h rest A's calendar day (${tA1.day}) equals B's (${tB1.day}): the rest did not move A's own calendar, so nothing below can tell`);

  // --- 4. A: a day has passed on A's calendar, so Kaye gives the next mission.
  const goldA = await countOf(a, 'gold_001');
  await greetedWith(ctx, a, 0, INFO_NEXT, 'A, after a day: the next mission');
  await a.waitFor(stageExpr(NEXT, 1), STEP, `A: Kaye's next-mission greeting did not write ${NEXT} 1 (engine journal ${JSON.stringify(await stageOf(a, NEXT))})`);
  const goldA1 = await countOf(a, 'gold_001');
  if (goldA1 < goldA + 100) ctx.log(`WARN: A's gold ${goldA} -> ${goldA1}; the INFO's 100 gold not seen yet`);
  ctx.log('ok: after a 24 h rest A gets the next mission (IC19_Restless_Spirit 1)');

  // --- 5. B did not rest: still "not for a full day", and no IC19.
  await greetedWith(ctx, b, Math.PI, INFO_WAIT, 'B, no rest: still not for a full day');
  assert.equal(await stageOf(b, NEXT), undefined, `B has ${NEXT} ${await stageOf(b, NEXT)}: A's day reached B`);
  assert.equal(a.luaErrors().length, 0, 'Lua errors (A):\n' + a.luaErrors().join('\n'));
  assert.equal(b.luaErrors().length, 0, 'Lua errors (B):\n' + b.luaErrors().join('\n'));
  ctx.log('PASS: with personalDayCounters, A\'s 24 h rest advanced Kaye\'s day counter for A only; B, who did not rest, is still told to come back tomorrow');
}
