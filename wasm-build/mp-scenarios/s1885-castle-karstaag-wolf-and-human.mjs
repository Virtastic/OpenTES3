// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1885: CASTLE KARSTAAG FROM BOTH SIDES IN ONE PARTY: THE WEREWOLF'S SIEGE (BM_FrostGiant2) BESIDE THE HUMAN'S QUEST
// (BM_FrostGiant1). OT3-2240; OT3-1063 finding 1180; the quest audit: BM_FrostGiant2 had no scenario (s1744 plays the human's side).
// Dulk sends the werewolf to kill the eight ice trolls AND Krish. Krish is the riekling who asks the human to kill the same
// trolls and then opens the castle for them: his death writes the human's failure (85). The trolls are a common enemy.
//   0. B, a human at BM_FrostGiant1 75, comes to Krish for the first time, alone, and is not struck: his calm must reach the server
//      although B's page has never seen him before (on 65b8c54f it was never sent; the party trial's friend was struck eight times).
//   1. A, a werewolf at BM_FrostGiant2 10, comes near Dulk in the throne room: he speaks by himself, 50.
//   2. A leads the party; B, a human at BM_FrostGiant1 75 (Krish follows B's orders), is with A in the caverns. A kills the eight
//      trolls: TrollsDead 8 for A and for B, KrishCount 8 for A.
//      Before the first falls it strikes them for up to a minute: VERDICT 1784, the page's own loss beside the simulator's.
//   3. A kills Krish, B strikes nothing: KrishCount 9, a troll's script writes A 70. B's BM_FrostGiant1 is not 85.
//   4. B leaves the party and the castle and comes back: Krish stands and speaks by himself (80: he opens the castle). He is an
//      enemy by nature (Fight 90), so his body is everybody's for two game hours: B sits those out before going back.
//      B comes in by the cavern's outer door, stands there 3 s and walks to him: his script says its SetFight 30 once, in B's first
//      frame of the room, and a hop beside him is not how a player comes.
//      VERDICT 1444: he has taken B's side and strikes B no more: 20 s beside him before the relog and 20 s after it, and the
//      server has the peace on record (without that line no blow is luck: NOT JUDGED).
//   5. Stored records and a relog of both.
// SEAMS (logged): the stages before (quest:), the wolf's form (mwscript: BecomeWerewolf), the trips (PositionCell), toughen, health kept up.
// NOT PLAYED: the dream before (10) and after (100); the castle above.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: hitn: reaches the troll beside A; the four fireplaces of trolls do not kill A or B first.
// Pinned to the retail masters by server/test/s1883plan.test.ts. RETAIL DATA (with Bloodmoon) + managed peer + TEST_HOOKS.
// Played on 65b8c54f (24 December, 07:09 and 08:04), before B came in by the door; the way in is unrun at commit time.
import assert from 'node:assert/strict';
import { blowsOnPlayers, bodiesThatStruck, keepFull, maxHp, peaceOnRecord, verdict1444, verdict1784 } from './_bm2.mjs';
import { settledTallyOf, tallyAtLeastExpr, throughDoor } from './_dayone.mjs';
import { closeAll } from './_dialogue.mjs';
import { go, slay } from './_daedric.mjs';
import { hasExpr, toughen } from './_journey.mjs';
import { SCRIPT_CLASSES_RULES, STEP, hitUntil, partyUp, standingExpr, waitClasses } from './_phase.mjs';
import { RESET_REAL_MS, SHARED_RESET_HOURS } from './_qmrun.mjs';
import { walkTo } from './_realfight.mjs';
import { SOL_ANCH, solSkip, tablesEnv } from './_solsplay.mjs';
import { MARKS, findings, inDialogue, pair, reaches, relogBoth, runLine, seam, stageByHook, stageNow, stageWithin, stored, storedGlobal, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = SCRIPT_CLASSES_RULES; // as production runs: the trolls', Krish's and Dulk's scripts on each player's engine
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;
export const START = "Skaal Village, Shaman's Hut", WOLF = 'bm_frostgiant2', HUMAN = 'bm_frostgiant1';
export const TROLL = 'bm_icetroll_fg_uni', KRISH = 'bm_riekling_krish_uniqu', DULK = 'bm_riekling_dulk_unique';
export const CAVERNS = 'Solstheim, Castle Karstaag, Caverns of Karstaag', THRONE = 'Solstheim, Castle Karstaag, Throne Room';
export const ANCHORS = { ...SOL_ANCH, [THRONE.toLowerCase()]: 'bm_ka_throne' };
export const TROLLS = [[-7134, 1589, -635], [-6179, -992, -1172], [-4076, -1446, -784], [-2420, 89, -604], [-4297, 3043, -546], [-4838, 1994, -1052], [-5165, 12, -580], [-4510, 4037, -1016]];
export const AT = { dulk: [121, 1497, -488], krish: [-8583, 3852, -1112] };
/** Outside the caverns, where their door sets a player down, and the way in from it to Krish along the room's path grid. */
export const OUTSIDE = '-24,27', DOORSTEP = [-194568, 224981, -300];
export const WAY_IN = [[-8550, 6515, -1636], [-8603, 6170, -1700], [-8655, 5903, -1702], [-8637, 5583, -1709], [-8646, 5245, -1566], [-8670, 4864, -1384], [-8677, 4328, -1196], [-8640, 3626, -1026]];
/** The lines spoken by themselves (ForceGreeting): Dulk's first, Krish's when the eight are dead. */
export const INFO = { dulk: '2747519102473220701', krish: '112977253163236084' };
const SEAMS = { a: [['bm_skaalattack', 50], ['bm_ceremony2', 100], ['bm_bearhunt2', 100], [WOLF, 10]], b: [['bm_cariusgone', 100], ['bm_ceremony1', 100], ['bm_bearhunt1', 100], [HUMAN, 75]] };
const spot = ([x, y, z], dx = 100) => ({ x: x + dx, y, z: z + 20 });
const gameAbs = async (c) => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"')) || '{}').abs);
const partySizeExpr = (n) => `(JSON.parse(window.omw.state.party||'{}').members||[]).length === ${n}`;

/** In by the outer door, 3 s there, and on foot to Krish. He speaks to B by himself within 512: the walk ends there. */
async function walkIn(ctx, b, why) {
  await go(ctx, b, ANCHORS, OUTSIDE, spot(DOORSTEP, 0), `outside the caverns' door (${why})`);
  await ctx.sleep(3_000);
  await throughDoor(ctx, b, /caverns of karstaag/i, 'the caverns', 120_000);
  await ctx.sleep(3_000);
  let hops = 0;
  for (const [x, y, z] of WAY_IN) if ((await walkTo(ctx, b, async () => (await inDialogue(b)) ? null : { x, y, z }, 120, 30_000)).snapped) hops++;
  ctx.log(`SHOWS 1444: ${why}: B walked in from the door, ${hops} of ${WAY_IN.length} marks by a hop`);
}

export default async function run(ctx) {
  if (solSkip('-24,27')(ctx)) return;
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'siege', START);
  for (const c of [a, b]) await waitClasses(c);
  [maxHp[a.name], maxHp[b.name]] = await Promise.all([toughen(ctx, a, 8), toughen(ctx, b, 8)]);
  for (const [c, rows] of [[a, SEAMS.a], [b, SEAMS.b]]) for (const [q, s] of rows) await stageByHook(ctx, c, q, s, 'the quests before Castle Karstaag (s1462, s1464, s1744)');
  const stops = [keepFull(ctx, a), keepFull(ctx, b)], log = () => String(ctx.serverLogTail(1e9)), calm = {};
  try {
    // --- 0. B comes to Krish for the first time, alone. He is an enemy by nature until his script's SetFight 30 reaches the server.
    const came = log().length;
    await walkIn(ctx, b, 'the first visit');
    for (const until = Date.now() + 15_000; Date.now() < until && !(await inDialogue(b));) await ctx.sleep(500);
    await closeAll(b).catch(() => {});
    await ctx.sleep(15_000);
    calm['the first visit'] = blowsOnPlayers(log().slice(came), KRISH);
    if (calm['the first visit'].startsWith('PASS')) calm['the first visit'] = peaceOnRecord(log(), b.name, KRISH, 'krishscript');
    ctx.log(`SHOWS 1444: the first visit: ${calm['the first visit']}; ${peaceOnRecord(log(), b.name, KRISH, 'krishscript')}`);
    await go(ctx, b, ANCHORS, START.toLowerCase(), { x: 0, y: 60, z: -200 }, 'away from the castle');

    // --- 1. Dulk.
    await go(ctx, a, ANCHORS, THRONE, spot(AT.dulk, 900), 'the way up through the castle');
    seam(ctx, a, 'becomes a werewolf by mwscript (WereChangeScript does it at night)');
    await runLine(ctx, a, ANCHORS[THRONE.toLowerCase()], 'Player->BecomeWerewolf');
    await go(ctx, a, ANCHORS, THRONE, spot(AT.dulk, 200), 'to Dulk');
    if (!(await stageWithin(a, WOLF, 50, 60_000))) {
      f.add(`Dulk did not speak to the werewolf within 512 of him (INFO ${INFO.dulk}; dialogue open: ${await inDialogue(a)}): ${WOLF} ${await stageNow(a, WOLF)}`);
      await stageByHook(ctx, a, WOLF, 50, 'the FINDING above');
    }
    await closeAll(a).catch(() => {});

    // --- 2. The trolls, together.
    await partyUp(ctx, a, [[b, 'siege-b']]);
    for (const [i, at] of TROLLS.entries()) {
      for (const [c, dx] of [[a, 100], [b, 220]]) await go(ctx, c, ANCHORS, CAVERNS, spot(at, dx), `to troll ${i + 1}`);
      if (i === 0) { // the first one may strike first: a copy's blow is not real on the page (findings 1784, 1785)
        const said = await verdict1784(ctx, [a, b]);
        if (said.startsWith('FAIL')) f.add(`1784 ${said}`);
      }
      const n = await hitUntil(ctx, a, TROLL, tallyAtLeastExpr(TROLL, i + 1), { dmg: 900, every: 1_500, budgetMs: 120_000 });
      if (n < 0) f.add(`A never killed troll ${i + 1} (tally ${await settledTallyOf(a, TROLL)})`);
    }
    for (const [c, g] of [[a, 'trollsdead'], [a, 'krishcount'], [b, 'trollsdead']]) {
      await c.waitFor(hasExpr('globalVars', g, 8), STEP, 'x').catch(() => f.add(`${c.name}'s ${g} does not read 8 after the eighth troll`));
    }
    for (const c of [a, b]) if (await inDialogue(c)) await closeAll(c).catch(() => {});

    // --- 3. Krish.
    for (const [c, dx] of [[a, 100], [b, 600]]) await go(ctx, c, ANCHORS, CAVERNS, spot(AT.krish, dx), 'to Krish');
    await ctx.sleep(3_000);
    for (const c of [a, b]) if (await inDialogue(c)) await closeAll(c).catch(() => {}); // he may speak to B at once
    const b0 = await stageNow(b, HUMAN);
    await slay(ctx, a, KRISH);
    const fell = await gameAbs(b);
    if (!(await stageWithin(a, WOLF, 70, STEP))) f.add(`A's ${WOLF} reads ${await stageNow(a, WOLF)} after the eight trolls and Krish, not 70`);
    await ctx.sleep(4_000);
    if ((await stageNow(b, HUMAN)) !== b0) f.add(`B's ${HUMAN} went ${b0} -> ${await stageNow(b, HUMAN)} with A's kill of Krish (85 = B's failure, finding 1180)`);
    if ((await settledTallyOf(b, KRISH)) !== 0) f.add("A's kill of Krish is in B's tally");

    // --- 4. B alone.
    await b.cmd('social:PartyLeave:');
    await b.waitFor(partySizeExpr(0), STEP, 'B is still in the party after PartyLeave');
    await go(ctx, b, ANCHORS, START.toLowerCase(), { x: 0, y: 60, z: -200 }, 'away from the castle');
    for (const until = Date.now() + RESET_REAL_MS; Date.now() < until && !((await gameAbs(b)) >= fell + SHARED_RESET_HOURS + 0.1);) await ctx.sleep(5_000);
    const from = log().length;
    await walkIn(ctx, b, 'back to Krish');
    await b.waitFor(standingExpr(KRISH), 60_000, `B lost ${KRISH} to the werewolf's order (finding 1180)`);
    if (!(await stageWithin(b, HUMAN, 80, 60_000))) f.add(`Krish did not tell B that the castle is open (INFO ${INFO.krish}): ${HUMAN} ${await stageNow(b, HUMAN)}`);
    await closeAll(b).catch(() => {});
    // He has taken B's side (Fight 30): 20 s beside him and no blow, by the simulator's own lines (B's health is kept up, so it tells
    // nothing). On 65b8c54f he struck ten times in 23 s. A still stands there as his enemy, and may be struck.
    await ctx.sleep(20_000);
    calm['the peace'] = peaceOnRecord(log(), b.name, KRISH, 'krishscript');
    calm['before the relog'] = blowsOnPlayers(log().slice(from), KRISH, bodiesThatStruck(log(), KRISH));
    ctx.log(`SHOWS 1444: ${calm['the peace']}; before the relog: ${calm['before the relog']}`);
  } finally { for (const s of stops) await s(); }

  // --- 5. records, relog.
  await ctx.sleep(6_000);
  const last = [await stageNow(a, WOLF), await stageNow(b, HUMAN)];
  [a, b] = await relogBoth(ctx, a, b, 'siege', boot);
  const again = [keepFull(ctx, a), keepFull(ctx, b)];
  try { // the bodies are new ones: A goes away first, so whoever he strikes from here on is B
    await go(ctx, a, ANCHORS, START.toLowerCase(), { x: 0, y: 60, z: -200 }, 'away from Krish');
    await ctx.sleep(2_000);
    const from = log().length;
    await ctx.sleep(20_000);
    const there = String(await b.eval(standingExpr(KRISH))) === 'true';
    const said = blowsOnPlayers(log().slice(from), KRISH);
    calm['after the relog'] = there || said.startsWith('FAIL') ? said : 'NOT JUDGED: Krish does not stand beside B';
  } finally { for (const s of again) await s(); }
  if (!calm['the peace'].startsWith('PASS')) calm['the peace'] = peaceOnRecord(log(), b.name, KRISH, 'krishscript'); // said again at the login
  const line = verdict1444(calm);
  ctx.log(`VERDICT 1444 ${line}`);
  if (line.startsWith('FAIL')) f.add(`1444 ${line}`);
  for (const [c, m, q, s] of [[a, MARKS.a, WOLF, last[0]], [b, MARKS.b, HUMAN, last[1]]]) {
    const d = await stored(ctx, m);
    assert.equal(await stageNow(c, q), s, `${c.name}'s ${q} after the relog`);
    assert.equal(storedStage(d, q), s, `${c.name}'s stored ${q}`);
    if (String(storedGlobal(d, 'trollsdead')) !== '8') f.add(`${c.name}'s stored trollsdead is ${storedGlobal(d, 'trollsdead')}, not 8`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('s1885 Castle Karstaag from both sides');
  ctx.log('PASS: the werewolf had the eight trolls and Krish, the human beside them had the trolls and kept Krish');
}
