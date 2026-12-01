// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1107: THE SLEEPERS WAKE ON EACH PLAYER'S OWN NIGHT (A1_SleepersAwake). Ticket OT3-1030 (the
// main quest end to end for two players; the Sleepers had matrix rows only). Fourteen townsfolk
// carry sleeperScript: once a character is at A1_2_AntabolisInformant 10, a sleeper's local
// sleeperOn is 1 between 18:00 and 06:00 (GameHour) and it ForceGreets the character within 150 u;
// its first greeting (TalkedToPC 0) is "I am a Sleeper ... Dagoth Ur calls you" and writes
// A1_SleepersAwake 1. In one shared world three things can leak between two players: the clock
// (under restSky "personal" each player rests their own), the sleeper's local sleeperOn (one NPC,
// two clocks), and TalkedToPC (A's conversation must not use up B's first one).
// The ids, read from Morrowind.esm (pinned by server/test/mqplans.test.ts):
//   0. Both start in "Pelagiad, Halfway Tavern", marked for players.db, at A1_2 10 (SEAM: quest:;
//      s493 plays Hasphat), each clock rested to 12:00 (rest:, the player's own under restSky
//      "personal"); both are placed beside Dralas Gilu on 0,-7 (SEAM: Position).
//   1. NOON: B stands within reach of Dralas for 20 s: no conversation opens on B (no
//      ForceGreeting) and B's A1_SleepersAwake stays unset. B does not talk to her (that would use
//      B's TalkedToPC).
//   2. A'S NIGHT: A rests to 22:00 and talks to Dralas (a conversation she ForceGreets with is
//      taken as the talk, not closed: closing it would use TalkedToPC): greeting 1 (A1_2 >= 10,
//      Dagoth Fovon alive, sleeperOn 1, TalkedToPC 0) = 31743148941256611391: A1_SleepersAwake 1.
//      B, still at noon beside her: no conversation opened on B, no A1_SleepersAwake.
//   3. B'S NIGHT: B rests to 22:00 and talks to Dralas: the same line writes B's own
//      A1_SleepersAwake 1. If B gets her sleeper line without the journal (439770332633661,
//      TalkedToPC not 0), A's conversation used up B's first one: a FINDING.
//   4. A in Caius's house (SEAM: PositionCell) asks "attacked while sleeping" =
//      12209570617068966: A1_SleepersAwake 5. B stays at 1.
//   5. THE SERVER'S RECORDS and FRESH LOGINS: A at 5, B at 1.
// A product answer that is wrong but lets the run go on is a FINDING; the run fails at the end
// with all of them (_trib.mjs's pattern).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: rest: under restSky "personal" moves only that
// player's clock and the sleeperScript copy whose sleeperOn the client's dialogue filter reads
// follows it; the Halfway Tavern is a valid ?start= cell; Dralas stands near her placed spot
// (1145,-56978,1400). The Sleepers' dreams (A1_Dreams: GetPCSleep in Balmora, Ald-ruhn or Vivec)
// and the freed sleepers after the end (A1_Sleepers_*) are not played.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, quest:, rest:, topic:). Unrun at commit
// time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { STEP, hasExpr, relogFresh } from './_journey.mjs';
import { goodbye, stageExpr, stageOf, talkTo } from './_dialogue.mjs';
import { MARK, converse, scriptMove } from './_contract.mjs';
import { CAIUS, CAIUS_HOUSE, goTo, room, sees, seam, stageByHook, storedOf, storedStage } from './_mq.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\nrestSky = "personal"\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;

const DRALAS = 'dralas gilu';
const AWAKE = 'a1_sleepersawake';
const TAVERN = room('Pelagiad, Halfway Tavern', { x: 234, y: -261, z: 86 });
const DRALAS_AT = { x: 1145 + 60, y: -56978, z: 1400 + 10 }; // her placed spot on 0,-7
const MARKS = [1170, 1171];

/** Every INFO the run clicks or expects (server/test/mqplans.test.ts checks each on the masters). */
export const INFO = {
  awake: '31743148941256611391',
  attacked: '12209570617068966',
};
/** Dralas's sleeper greetings (sleeperOn 1): none may open on a character at noon. */
export const SLEEPER_GREETINGS = ['31743148941256611391', '23362116982283716453', '1928413707324032726', '439770332633661'];
export const SPENT = '439770332633661'; // her sleeper line once TalkedToPC is not 0 (no journal)

const hourOf = async (c) => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"')) || '{}').gameHour);
async function restTo(ctx, c, target) {
  const h = await hourOf(c);
  const by = ((target - h) % 24 + 24) % 24;
  seam(ctx, c, `rests ${by.toFixed(2)} h to ${target}:00 (rest:, this player's own clock)`);
  if (by > 0.05) await c.cmd(`rest:${by.toFixed(2)}`);
  await c.waitFor(`(function(h){return Math.abs(h-${target})<0.5;})(Number(JSON.parse(window.omw.state.gameTime||"{}").gameHour))`, STEP,
    `${c.name}'s clock reads ${target}:00 after rest:${by.toFixed(2)} (from ${h.toFixed(2)})`);
}
const uiMode = async (c) => String(await c.eval('window.omw.state.uiMode||"none"'));
/** No conversation opens on `c` for `ms` while it stands by Dralas. Returns the mode it saw, if any. */
async function noGreeting(ctx, c, ms = 20_000) {
  for (const until = Date.now() + ms; Date.now() < until;) {
    const m = await uiMode(c);
    if (m && m !== 'none') return m;
    await ctx.sleep(1_000);
  }
  return null;
}

/** A conversation with Dralas, taking one she ForceGreeted with as the talk. Returns the report. */
async function meetDralas(ctx, c, side) {
  const r = await talkTo(ctx, c, DRALAS, { side, firstTalk: true });
  await goodbye(c).catch(() => {});
  return r;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('0,-7')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const found = new Set();
  const finding = (what) => { found.add(what); ctx.log(`FINDING: ${what}`); };
  const boot = { ...BOOT, startCell: TAVERN.cell };
  let a = await ctx.launchClient('sl-a', '', boot);
  let b = await ctx.launchClient('sl-b', '', boot);

  // --- 0. marks, A1_2 10, noon, beside Dralas.
  for (const [c, mark, i] of [[a, MARKS[0], 0], [b, MARKS[1], 1]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.cmd(`gvar:${MARK}:${mark}`);
    await c.waitFor(hasExpr('globalVars', MARK, mark), STEP, `${c.name}: marker global set`);
    await stageByHook(ctx, c, 'a1_2_antabolisinformant', 10, "Hasphat's puzzle box: s493 plays it");
    await restTo(ctx, c, 12);
    seam(ctx, c, 'out of the tavern beside Dralas Gilu (0,-7) by Position');
    await scriptMove(ctx, c, 'yakum hairshashishi', `Player->Position ${DRALAS_AT.x + 45 * i} ${DRALAS_AT.y + 60 * i} ${DRALAS_AT.z} 0`, /^0,-7$/, 'placed beside Dralas Gilu on 0,-7');
    await sees(c, DRALAS, 'in Pelagiad');
  }

  // --- 1. noon: no sleeper for B.
  const bNoon = await noGreeting(ctx, b);
  if (bNoon) finding(`at noon a ${bNoon} window opened on B beside Dralas (a sleeper's ForceGreeting by day?)`);
  assert.equal((await stageOf(b, AWAKE)) ?? null, null, 'B woke a sleeper at noon');
  ctx.log('ok 1: at noon Dralas leaves B alone');

  // --- 2. A's night.
  await restTo(ctx, a, 22);
  await ctx.sleep(3_000); // a frame of her script at A's new hour
  const ra = await meetDralas(ctx, a, 0);
  await a.waitFor(stageExpr(AWAKE, 1), STEP, `A: Dralas's sleeper greeting did not write ${AWAKE} 1 (greeting INFO ${ra.info}${ra.adopted ? ', a conversation she opened' : ''})`);
  if (!ra.adopted && String(ra.info) !== INFO.awake) finding(`A's sleeper greeting was INFO ${ra.info}, not ${INFO.awake}`);
  ctx.log(`ok 2a: on A's night Dralas woke as a Sleeper for A (A1_SleepersAwake 1; greeting ${ra.adopted ? 'ForceGreeted' : ra.info})`);
  assert.ok(Math.abs((await hourOf(b)) - 12) < 1.5, `A's rest moved B's clock to ${await hourOf(b)}`);
  const bDuring = await noGreeting(ctx, b, 10_000);
  if (bDuring) finding(`while A met the Sleeper, a ${bDuring} window opened on B at noon`);
  assert.equal((await stageOf(b, AWAKE)) ?? null, null, "A's night woke the Sleeper for B");
  ctx.log("ok 2b: B, at noon beside her, is not greeted and has no A1_SleepersAwake");

  // --- 3. B's night.
  await restTo(ctx, b, 22);
  await ctx.sleep(3_000);
  const rb = await meetDralas(ctx, b, Math.PI);
  const bInfos = [String(rb.info), ...(rb.responses ?? []).map((x) => String(x.info))];
  if (bInfos.includes(SPENT)) finding(`B got Dralas's sleeper line without the journal (${SPENT}): A's conversation used up B's TalkedToPC`);
  await b.waitFor(stageExpr(AWAKE, 1), STEP, `B: Dralas's sleeper greeting did not write ${AWAKE} 1 on B's own night (greeting INFO ${rb.info})`)
    .catch((e) => finding(e.message.split('\n')[0]));
  ctx.log(`ok 3: on B's own night Dralas woke for B too (greeting ${rb.adopted ? 'ForceGreeted' : rb.info})`);

  // --- 4. A tells Caius.
  const bBefore = (await stageOf(b, AWAKE)) ?? null;
  await goTo(ctx, a, CAIUS_HOUSE, 'the walk to Balmora is not played', { via: DRALAS });
  await sees(a, CAIUS, 'in his house');
  await converse(ctx, a, CAIUS, [{ topic: 'attacked while sleeping', expectInfo: INFO.attacked }]);
  await a.waitFor(stageExpr(AWAKE, 5), STEP, `A: Caius's "attacked while sleeping" did not write ${AWAKE} 5`);
  await ctx.sleep(3_000);
  assert.equal((await stageOf(b, AWAKE)) ?? null, bBefore, `A's report to Caius moved B's ${AWAKE}`);
  ctx.log('ok 4: A told Caius (A1_SleepersAwake 5)');

  // --- 5. records and fresh logins.
  const want = { a: 5, b: (await stageOf(b, AWAKE)) ?? null };
  assert.equal(storedStage(await storedOf(ctx, MARKS[0]), AWAKE), 5, "A's stored A1_SleepersAwake");
  assert.equal(storedStage(await storedOf(ctx, MARKS[1]), AWAKE) ?? null, want.b, "B's stored A1_SleepersAwake");
  a = await relogFresh(ctx, a, 'sl-a', boot);
  b = await relogFresh(ctx, b, 'sl-b', boot);
  assert.equal(await stageOf(a, AWAKE), 5, 'A came back without A1_SleepersAwake 5');
  assert.equal((await stageOf(b, AWAKE)) ?? null, want.b, "B came back with another A1_SleepersAwake than its own");
  ctx.log('ok 5: the records and the relogs keep A at 5 and B at its own stage');

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  assert.equal(found.size, 0, `FINDINGS (${found.size}):\n - ${[...found].join('\n - ')}`);
  ctx.log("PASS: a Sleeper woke on each player's own night, for that player only; A's conversation left B's first one; Caius heard A's report alone");
}
