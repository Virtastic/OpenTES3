// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s492: THE NEREVARINE PROPHECIES FOR TWO PLAYERS, ONE STAGE APART (OT3-855; audit phase 1,
// gap 1: "Nerevarine prophecies (A2_1, A2_3, A2_4, A2_6). No scenario and no ticket").
// The main quest's long middle had no proof: s444/s594 cover Caius, s445 gives corprus and stops
// at stage 50, s446/s860 the Heart. This plays three of the prophecy beats by the game's own
// dialogue and scripts, with A always one stage ahead of B in the same room, and checks after
// every beat that B's journal, factions, spellbook and pack did not move with A's.
//
// Every id below is read from Morrowind.esm (INFO/DIAL/SCPT/CELL records) or the scanner's
// tables (phase-quests.json, phase-refs.json):
//   1. THE URSHILAKU CAMP (A2_1_MeetSulMatuul). Both start in "Urshilaku Camp, Ashkhan's Yurt"
//      at stage 40 (SEAM: stages 1-35, Caius's orders, the trip and Zabamund). A carries
//      bonebiter_bow_unique (SEAM: the burial caverns are not played), B does not.
//      - A asks Sul-Matuul "initiation rite": INFO 326995002383219361 (filter: >= 40 and the
//        bow) writes 45 and PCJoinFaction Ashlanders.
//      - B asks the same: INFO 9722245681613512088 (bow = 0), "Until you bring me the
//        Bonebiter Bow...". B stays at 40 with no Ashlanders membership.
//      - A walks through the real door into "Urshilaku Camp, Wise Woman's Yurt" and asks Nibani
//        Maesa "pass the test": INFO 309174525291904929 (>= 45) writes 60 and hands over
//        bk_A2_1_SevenVisions and bk_A2_1_TheStranger.
//      - B walks in too. Nibani does not offer "pass the test" to a character at 40 (no INFO of
//        that topic matches below 45), and B gets neither book.
//   2. THE CORPRUS CURE AT TEL FYR (A2_3_CorprusCure). Both have Dagoth Gares' curse (SEAM:
//      A2_2_6thHouse 50 by quest:, "corprus" learned by learnspell:; s445 plays the real kill).
//      A is at 40 holding "dwemer_boots of flying" (SEAM: the Corprusarium and Yagrum's boots,
//      s660 plays Yagrum), B at 25 with no boots. Both go to "Tower of Tel Fyr, Hall of Fyr"
//      (SEAM: PositionCell).
//      - DIVAYTH TALKS ONLY TO A FRIEND. Every line he has for A2_3 (his greetings at >= 25 and
//        46, and all nine "potion" INFOs) filters disposition >= 50. His base is 50, and corprus
//        is a BLIGHT disease (SPEL type 2), so fDispDiseaseMod (-10) is on both players, on top
//        of the personality term (0.5 x (Personality - 50)). The first run (images a1f3d200)
//        met exactly that: A got his "Not interesting" greeting (24782174232583331520, TalkedToPc
//        = 0 at disposition 0, the one after his disposition-50 lines), and "potion" fell back to
//        Info Refusal 2132520845246826172 ("When we are better friends, ask again"). A player
//        persuades or bribes him; the bot does not drive persuasion (QUESTBOT.md), so each
//        character below 50 gets ModDisposition on Divayth by mwscript: (SEAM, s710's
//        disposition seam). A's raise is A's own modifier (OT3-451 ScriptDisposition): B's
//        disposition toward Divayth must read the same before and after it.
//      - A asks Divayth Fyr "potion": INFO 15308224362369325059 (>= 25, carries the boots)
//        takes the boots and opens choice 1/2/3. Choice 1 (15529239743264811941) opens choice
//        4, and choice 4 (636330165231253963) opens choice 5. Choice 5 (15488233542752612417)
//        writes 50, adds "corprus immunity", "common disease immunity" and "blight disease
//        immunity", and runs `player->removespell corprus`.
//      - The server must let that removal through: corprus is a PROTECTED spell
//        (playerstate.ts spellRemovable), and only a journal write in the same exchange frees
//        it (curecheck 'quest'). A's stored spellbook loses corprus and gains corprus immunity,
//        and no state.cure_refused names corprus.
//      - B asks "potion" at 25 with no boots: INFO 18762288043234016588 ("go down into the
//        Corprusarium..."). B stays at 25, and B's stored book still holds corprus and no
//        immunity. A's cure did not cure B.
//      - B catches up. With boots (SEAM, give:), choice 2 ("No, I'm not ready",
//        1427433522579319649) writes 46 and B still has corprus. Asked again at 46 (INFO
//        2083193651795723417), B goes through choices 1, 4 and 5 to 50, and B's own corprus
//        goes. A is still at 50.
//   3. THE CAVERN OF THE INCARNATE (A2_6_Incarnate). A is at 29 and B at 28 (SEAM: A2_4's lost
//      prophecies, Nibani's judgement, the Kogoruhn tokens, the riddle).
//      - The DOOR GATE. The cavern's outer door in_ci_door_01 (exterior 6,13, ref 232610) runs
//        CavernIncarnateDoor: it opens only at 6-8 or 18-20 GameHour. Both players stand
//        outside. At noon (each rests to 12:00, rest:, under [rules] restSky = "personal" so
//        each engine's clock shows its own rest) the door does not open for either of them. A
//        rests to 07:00 and the door lets A in. B, still at noon, then rests to 19:00, and the
//        door lets B in too: the gate runs on each player's own clock.
//        (SEAM: both reach the outside of the door by PositionCell into the cavern and its
//        inner door, door:enter. Valley of the Wind is not walked.)
//      - MOON-AND-STAR. A takes moon_and_star from Azura's hand (takeref:, the hand's activate;
//        the MoonAndStar script plays mw_cavern.bik and then takes the ring). That writes
//        A2_6_Incarnate 50, PCJoinFaction Nerevarine, and enables the six ghosts. B, beside A,
//        is untouched: still at 28, not Nerevarine, no ring, and B does not see Peakstar's
//        ghost standing. B then takes THE SAME OBJECT (OT3-165: a content item is there once
//        per character) and reaches 50 on B's own. A still holds exactly one ring.
//   4. The server's stored records (players.db, told apart by a marker global, as in s445)
//      agree with all of it.
//
// LEFT FOR ANOTHER SCENARIO: A2_4 (Kagrenac's tools: Mehra Milo, the Ministry of Truth,
// Holamayan); Nibani's "My judgement" wait (A2_6 1 -> 5, NibaniWaitOneDay); Sul-Matuul's
// Kogoruhn tokens (A2_6 10 -> 15); the ghosts' gifts (A2_6 70-80).
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - "Urshilaku Camp, Ashkhan's Yurt" is a valid ?start= cell, and the managed peer holds the
//     yurts, Tel Fyr and the cavern.
//   - the greetings teach the topics. Sul-Matuul at 40: "Have you completed the initiation
//     rite?". Nibani at 45: "...pass the test?". Divayth at >= 25: "No boots, no potion". A
//     topic a greeting does not offer is taught with topic: and logged as a SEAM. B's absent
//     "pass the test" is NEVER taught, because its absence is the proof.
//   - mwscript:divayth fyr:ModDisposition reaches A's engine as A's own modifier (s710's
//     disposition seam) and survives the holder's next shared base.
//   - learnspell:corprus reaches the stored spellbook (as learnspell:ataxia does in s450).
//   - rest: (worldmp.testRest, a local clock write) holds long enough under restSky "personal"
//     for the door script's OnActivate to read the new GameHour. The hour is read again just
//     before each activation.
//   - PlayBink in the browser either ends by itself or gives way to Escape.
//   - Peakstar's ghost stands on A's screen after the ring (asserted since OT3-855: the script's
//     Enable is captured as A's fact; a stale cell state landing after it no longer undoes it).
// SERVER CONFIG: the scanner's real tables, [rules] respawnCellKey = "", restSky = "personal".
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1. WRITTEN WITHOUT A RUN
// (node --check only).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, disabledExpr, realTables, standingExpr } from './_phase.mjs';
import { STEP, LONG, cellOf, countOf, countUntil, enterDoor, give, hasExpr, srvMatching, toughen } from './_journey.mjs';
import { choose, dispositionOf, goodbye, pickTopic, stageExpr, stageOf, talkTo, teachTopic } from './_dialogue.mjs';
import { escapeWindows } from './_dayone.mjs';
import { jump, runLine, sameAs, seam, snapshotOf, stageByHook, stored, storedHas, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\nrestSky = "personal"\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

const MARK = 'FreedSlavesCounter'; // _trib.mjs stored() looks the record up by this global
const MARKS = { a: 91, b: 92 };

// --- 1. the Urshilaku camp (Morrowind.esm)
const YURT_ASHKHAN = "Urshilaku Camp, Ashkhan's Yurt";
const YURT_WISE = { cell: "Urshilaku Camp, Wise Woman's Yurt", outsideCell: '-4,18', outside: { x: -27096, y: 151333, z: 794 } }; // in_ashl_door_01's DODT
const SUL = 'sul-matuul', NIBANI = 'nibani maesa';
const Q1 = 'a2_1_meetsulmatuul';
const BOW = 'bonebiter_bow_unique';
const BOOKS1 = ['bk_a2_1_sevenvisions', 'bk_a2_1_thestranger'];
const RITE = 'initiation rite', TEST = 'pass the test';
const INFO = {
  riteDone: '326995002383219361', riteNoBow: '9722245681613512088', passTest: '309174525291904929',
  sulGreet45: ['25624233786251540', '21052268672898528393'], // his >= 45 and >= 60 greetings: never B's at 40
  bootsFirst: '15308224362369325059', open: '15529239743264811941', working: '636330165231253963', cured: '15488233542752612417',
  noBoots: '18762288043234016588', notReady: '1427433522579319649', ask46: '2083193651795723417',
};
// --- 2. Tel Fyr
const HALL = 'Tower of Tel Fyr, Hall of Fyr';
const DIVAYTH = 'divayth fyr';
const BESIDE_DIVAYTH = { x: 4014, y: 4836, z: 14873 }; // he stands at 4134,4896,14843 (ref 370589)
const Q3 = 'a2_3_corpruscure';
const BOOTS = 'dwemer_boots of flying';
const CORPRUS = 'corprus', IMMUNE = 'corprus immunity';
const POTION = 'potion';
const FRIEND = 50; // every Divayth INFO of A2_3 (greetings and "potion") filters disposition >= 50
// --- 3. the Cavern of the Incarnate
const CAVERN = 'Cavern of the Incarnate';
const CAVERN_IN = { x: 29, y: -1376, z: -102 }; // in_ci_door_01's DODT (the arrival inside)
const OUTSIDE_CELL = '6,13'; // in_ci_door_01_indoor leads to 52026,109388,6146
const DOOR = 'in_ci_door_01';
const RING = 'moon_and_star';
const GHOST = 'ghost_npc_peakstar';
const Q6 = 'a2_6_incarnate';

const factionExpr = (id) => `(function(){var f=JSON.parse(window.omw.state.factions||"{}");for(var k in f)if(k.toLowerCase()===${JSON.stringify(id)}&&f[k]!==null&&String(f[k])!=="")return true;return false;})()`;
const inFaction = (c, id) => c.eval(factionExpr(id));
const spellsOfDoc = (d) => (d?.spells ?? []).map((s) => String(s).toLowerCase());
const hourOf = async (c) => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"'))).gameHour);
const doorOpenAt = (h) => (h > 6 && h < 8) || (h > 18 && h < 20); // CavernIncarnateDoor's own test

/** Talk to `npc` with `topic` offered: when the greeting did not name it, it is taught (SEAM)
 *  and the conversation reopened (s594's way). */
async function talkOffering(ctx, c, npc, topic, opts = {}) {
  let hello = await talkTo(ctx, c, npc, opts);
  if (!hello.topics.includes(topic)) {
    seam(ctx, c, `${npc}'s greeting (INFO ${hello.info}) did not offer "${topic}" (offered ${JSON.stringify(hello.topics)}): taught with topic: and the conversation reopened`);
    await goodbye(c);
    await teachTopic(c, topic);
    await ctx.sleep(1_000);
    hello = await talkTo(ctx, c, npc, opts);
    assert.ok(hello.topics.includes(topic), `${c.name}: ${npc} does not offer "${topic}" even once it is known (offered ${JSON.stringify(hello.topics)}, greeting INFO ${hello.info})`);
  }
  return hello;
}

/** Raise `npc`'s disposition toward `c` to FRIEND or more when it is below (SEAM: the persuasion
 *  or bribe a player would use is not driven by the bot). Returns [before, after]. */
async function befriend(ctx, c, npc, why) {
  const d0 = Number(await dispositionOf(c, npc));
  if (d0 >= FRIEND) { ctx.log(`  ${c.name}: ${npc}'s disposition ${d0} already >= ${FRIEND}`); return [d0, d0]; }
  const by = FRIEND + 10 - d0;
  seam(ctx, c, `${npc}'s disposition ${d0} < ${FRIEND} (${why}): ModDisposition ${by} by mwscript: (persuasion is not driven, QUESTBOT.md)`);
  await runLine(ctx, c, npc, `ModDisposition ${by}`);
  let d = d0;
  for (const until = Date.now() + 20_000; Date.now() < until && (d = Number(await dispositionOf(c, npc))) < FRIEND;) await ctx.sleep(1_000);
  assert.ok(d >= FRIEND, `${c.name}: ${npc}'s disposition reads ${d} after ModDisposition ${by} (was ${d0}); his A2_3 lines need ${FRIEND}`);
  return [d0, d];
}

/** Polls the stored record of `mark` until `pred(doc)`; returns the last doc either way. */
async function storedUntil(ctx, mark, pred, ms = 40_000) {
  let d = null;
  for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(2_000)) {
    d = await stored(ctx, mark).catch(() => null);
    if (d && pred(d)) return d;
  }
  return d ?? stored(ctx, mark);
}

/** Rest `c`'s own clock to `target` o'clock (rest:, a local clock write under restSky personal). */
async function restTo(ctx, c, target) {
  const h = await hourOf(c);
  const by = ((target - h) % 24 + 24) % 24;
  if (by > 0.05) await c.cmd(`rest:${by.toFixed(2)}`);
  await c.waitFor(`(function(h){return Math.abs(h-${target})<0.5;})(Number(JSON.parse(window.omw.state.gameTime||"{}").gameHour))`, STEP,
    `${c.name}'s clock reads ${target}:00 after rest:${by.toFixed(2)} (from ${h.toFixed(2)})`);
}

/** Activate the cavern door at `c`'s current hour; true when it let `c` into the cavern. */
async function tryDoor(ctx, c, waitMs) {
  const h = await hourOf(c);
  await c.cmd(`activate:${DOOR}`);
  const inside = await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(CAVERN.toLowerCase())}`, waitMs, 'inside').then(() => true, () => false);
  ctx.log(`  ${c.name}: the cavern door at ${h.toFixed(2)} h: ${inside ? 'OPENED' : 'stayed shut'} (cell "${await cellOf(c)}")`);
  return inside;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const boot = { ...BOOT, startCell: YURT_ASHKHAN };
  const a = await ctx.launchClient('np-a', '', boot);
  const b = await ctx.launchClient('np-b', '', boot);
  for (const [c, m] of [[a, MARKS.a], [b, MARKS.b]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: ${YURT_ASHKHAN} is simulated (the managed peer holds it)`);
    await c.cmd(`gvar:${MARK}:${m}`);
    await c.waitFor(hasExpr('globalVars', MARK, m), STEP, `${c.name}: marker global set`);
    await c.waitFor(standingExpr(SUL), LONG, `${c.name} sees Sul-Matuul in the ashkhan's yurt`);
    assert.equal(await stageOf(c, Q1), undefined, `${c.name} already has ${Q1}`);
  }

  // ================================================================ 1. the Urshilaku camp
  for (const c of [a, b]) await stageByHook(ctx, c, Q1, 40, 'stages 1-35: the Emperor\'s orders, the trip north and Zabamund are not played');
  seam(ctx, a, `${BOW} by give: (the Urshilaku Burial Caverns are not played)`);
  await give(ctx, a, BOW);
  assert.equal(await countOf(b, BOW), 0, 'B carries the Bonebiter Bow');

  // A brings the bow.
  await talkOffering(ctx, a, SUL, RITE, { side: 0 });
  const rite = await pickTopic(a, RITE, { expectInfo: INFO.riteDone });
  ctx.log(`A: Sul-Matuul's "${RITE}" answered by INFO ${rite.info}`);
  await a.waitFor(stageExpr(Q1, 45), STEP, `A: the initiation rite did not write ${Q1} 45`);
  await a.waitFor(factionExpr('ashlanders'), STEP, 'A did not join the Ashlanders (factions mirror)');
  await goodbye(a);
  ctx.log('ok: A is a Clanfriend (A2_1 45, Ashlanders)');

  // B, one stage behind, without the bow.
  const helloB = await talkOffering(ctx, b, SUL, RITE, { side: Math.PI });
  assert.ok(!INFO.sulGreet45.includes(String(helloB.info)), `B (stage 40) was greeted with A's later greeting (INFO ${helloB.info}): A's stage reached B's dialogue`);
  await pickTopic(b, RITE, { expectInfo: INFO.riteNoBow });
  await ctx.sleep(3_000);
  assert.equal(await stageOf(b, Q1), 40, `B's ${Q1} moved without the bow (reads ${await stageOf(b, Q1)})`);
  assert.equal(await inFaction(b, 'ashlanders'), false, "B joined the Ashlanders: A's initiation reached B");
  await goodbye(b);
  assert.equal(await stageOf(a, Q1), 45, "B's conversation moved A's journal");
  ctx.log('ok: B (no bow) was sent back to the burial caverns; still at 40, not a Clanfriend');

  // A to the wise woman, through the yurts' real doors.
  await enterDoor(ctx, a, YURT_WISE);
  await a.waitFor(standingExpr(NIBANI), LONG, 'A sees Nibani Maesa');
  await talkOffering(ctx, a, NIBANI, TEST, { side: 0 });
  await pickTopic(a, TEST, { expectInfo: INFO.passTest });
  await a.waitFor(stageExpr(Q1, 60), STEP, `A: "pass the test" did not write ${Q1} 60`);
  for (const id of BOOKS1) assert.equal(await countUntil(ctx, a, id, (n) => n >= 1, STEP), 1, `A did not receive ${id} from Nibani`);
  await goodbye(a);
  ctx.log('ok: A passed Nibani\'s test (A2_1 60, both prophecy books)');

  // B at 40 in the same yurt: no test for B.
  await enterDoor(ctx, b, YURT_WISE);
  const nibB = await talkTo(ctx, b, NIBANI, { side: Math.PI });
  ctx.log(`B: Nibani's greeting INFO ${nibB.info}, offered ${JSON.stringify(nibB.topics)}`);
  assert.ok(!nibB.topics.includes(TEST), `Nibani offers "${TEST}" to B at stage 40 (offered ${JSON.stringify(nibB.topics)}): A's stage reached B's dialogue`);
  await goodbye(b);
  assert.equal(await stageOf(b, Q1), 40, `B's ${Q1} moved in Nibani's yurt`);
  for (const id of BOOKS1) assert.equal(await countOf(b, id), 0, `B holds ${id}: A's gift reached B`);
  {
    const [da, db] = [await storedUntil(ctx, MARKS.a, (d) => storedStage(d, Q1) === 60), await stored(ctx, MARKS.b)];
    assert.equal(storedStage(da, Q1), 60, `A's stored ${Q1} reads ${storedStage(da, Q1)}, not 60`);
    assert.equal(storedStage(db, Q1), 40, `B's stored ${Q1} reads ${storedStage(db, Q1)}, not 40`);
    assert.ok(BOOKS1.every((id) => storedHas(da, id)), "A's stored pack lacks Nibani's books");
    assert.ok(!BOOKS1.some((id) => storedHas(db, id)), "B's stored pack holds Nibani's books");
  }
  ctx.log('ok: the camp: A at 60, B at 40, each with their own journal, faction and pack');

  // ================================================================ 2. the Corprus cure
  for (const c of [a, b]) {
    await stageByHook(ctx, c, 'a2_2_6thhouse', 50, 'Dagoth Gares\' death is s445\'s');
    seam(ctx, c, `"${CORPRUS}" by learnspell: (Gares' dying curse, CorprusOnPC)`);
    await c.cmd(`learnspell:${CORPRUS}`);
  }
  for (const m of [MARKS.a, MARKS.b]) {
    const d = await storedUntil(ctx, m, (x) => spellsOfDoc(x).includes(CORPRUS));
    assert.ok(spellsOfDoc(d).includes(CORPRUS), `corprus never reached the stored spellbook of mark ${m} (spells: ${JSON.stringify(d?.spells)})`);
  }
  await stageByHook(ctx, a, Q3, 40, 'Divayth\'s offer, the Corprusarium and Yagrum\'s boots are not played (s660 plays Yagrum)');
  seam(ctx, a, `"${BOOTS}" by give: (Yagrum Bagarn's "Dwemer boots")`);
  await give(ctx, a, BOOTS);
  await stageByHook(ctx, b, Q3, 25, 'Divayth\'s offer is not played; B has not been to Yagrum');
  for (const c of [a, b]) await jump(ctx, c, 'in_ashl_door_01', HALL, BESIDE_DIVAYTH, 'the trip to Tel Fyr is not played');
  for (const c of [a, b]) await c.waitFor(standingExpr(DIVAYTH), 300_000, `${c.name} sees Divayth Fyr in "${HALL}"`);

  // Divayth talks only to a friend (disposition >= 50); corprus costs both of them 10.
  const dispB0 = Number(await dispositionOf(b, DIVAYTH));
  const [dispA0, dispA] = await befriend(ctx, a, DIVAYTH, 'corprus is a blight disease: fDispDiseaseMod -10 off his base 50');
  ctx.log(`A: Divayth's disposition ${dispA0} -> ${dispA}; B's before A's raise: ${dispB0}`);
  if (dispA !== dispA0) {
    await ctx.sleep(3_000);
    const dispB1 = Number(await dispositionOf(b, DIVAYTH));
    assert.equal(dispB1, dispB0, `Divayth's disposition toward B moved ${dispB0} -> ${dispB1} when A raised A's own: a per-character disposition reached B`);
  }
  const [dispBb, dispB] = await befriend(ctx, b, DIVAYTH, 'the same corprus penalty, for B');
  if (dispB !== dispBb) {
    await ctx.sleep(3_000);
    const dispA1 = Number(await dispositionOf(a, DIVAYTH));
    assert.equal(dispA1, dispA, `Divayth's disposition toward A moved ${dispA} -> ${dispA1} when B raised B's own`);
  }

  // A takes the potion.
  const cureMark = srvMatching(ctx, /^state\.cure_refused$/).length;
  await talkOffering(ctx, a, DIVAYTH, POTION, { side: 0 });
  const boots = await pickTopic(a, POTION, { expectInfo: INFO.bootsFirst });
  assert.deepEqual([...(boots.choices ?? [])].sort(), [1, 2, 3], `Divayth's potion offer holds other choices than 1/2/3: ${JSON.stringify(boots.choices)}`);
  assert.equal(await countUntil(ctx, a, BOOTS, (n) => n === 0, STEP), 0, 'Divayth did not take the boots');
  const open = await choose(a, 1, { expectInfo: INFO.open });
  assert.ok((open.choices ?? []).includes(4), `"Open your mouth" offered no Continue (4): ${JSON.stringify(open.choices)}`);
  const working = await choose(a, 4, { expectInfo: INFO.working });
  assert.ok((working.choices ?? []).includes(5), `"It's WORKING" offered no Continue (5): ${JSON.stringify(working.choices)}`);
  await choose(a, 5, { expectInfo: INFO.cured });
  await a.waitFor(stageExpr(Q3, 50), STEP, `A: the potion did not write ${Q3} 50`);
  await goodbye(a);
  const da = await storedUntil(ctx, MARKS.a, (d) => !spellsOfDoc(d).includes(CORPRUS) && spellsOfDoc(d).includes(IMMUNE));
  ctx.log(`A's stored spells after the potion: ${JSON.stringify(spellsOfDoc(da).filter((s) => /corprus|immunity/.test(s)))}`);
  const refused = srvMatching(ctx, /^state\.cure_refused$/).slice(cureMark).filter((e) => JSON.stringify(e).toLowerCase().includes(CORPRUS));
  assert.deepEqual(refused, [], `the server refused Divayth's cure: ${JSON.stringify(refused)}`);
  assert.ok(!spellsOfDoc(da).includes(CORPRUS), "corprus is still in A's stored spellbook after Divayth's potion (the protected removal was not freed by the journal write)");
  assert.ok(spellsOfDoc(da).includes(IMMUNE), `"${IMMUNE}" never reached A's stored spellbook`);
  assert.equal(storedStage(da, Q3), 50, `A's stored ${Q3} reads ${storedStage(da, Q3)}, not 50`);
  ctx.log('ok: A is cured (A2_3 50, corprus gone, corprus immunity)');

  // B, without boots, in the same hall.
  const db0 = await stored(ctx, MARKS.b);
  assert.ok(spellsOfDoc(db0).includes(CORPRUS), "A's cure took B's corprus from B's stored book");
  assert.ok(!spellsOfDoc(db0).includes(IMMUNE), "B's stored book got A's corprus immunity");
  await talkOffering(ctx, b, DIVAYTH, POTION, { side: Math.PI });
  await pickTopic(b, POTION, { expectInfo: INFO.noBoots });
  await ctx.sleep(3_000);
  assert.equal(await stageOf(b, Q3), 25, `B's ${Q3} moved without boots (reads ${await stageOf(b, Q3)})`);
  await goodbye(b);
  ctx.log('ok: B (stage 25, no boots) was sent to Yagrum; B keeps corprus');

  // B catches up: not ready (46), then the potion (50).
  seam(ctx, b, `"${BOOTS}" by give: (Yagrum's boots, for B's own turn)`);
  await give(ctx, b, BOOTS);
  await talkOffering(ctx, b, DIVAYTH, POTION, { side: Math.PI });
  await pickTopic(b, POTION, { expectInfo: INFO.bootsFirst });
  await choose(b, 2, { expectInfo: INFO.notReady });
  await b.waitFor(stageExpr(Q3, 46), STEP, `B: "not ready" did not write ${Q3} 46`);
  await goodbye(b);
  await ctx.sleep(4_000);
  const db46 = await stored(ctx, MARKS.b);
  assert.ok(spellsOfDoc(db46).includes(CORPRUS), 'B lost corprus by refusing the potion');
  assert.equal(await stageOf(a, Q3), 50, "B's refusal moved A's journal");
  await talkOffering(ctx, b, DIVAYTH, POTION, { side: Math.PI });
  const ask = await pickTopic(b, POTION, { expectInfo: INFO.ask46 });
  assert.ok((ask.choices ?? []).includes(1), `Divayth's offer at 46 holds no "Yes, give me the potion" (1): ${JSON.stringify(ask.choices)}`);
  await choose(b, 1, { expectInfo: INFO.open });
  await choose(b, 4, { expectInfo: INFO.working });
  await choose(b, 5, { expectInfo: INFO.cured });
  await b.waitFor(stageExpr(Q3, 50), STEP, `B: the potion did not write ${Q3} 50`);
  await goodbye(b);
  const db = await storedUntil(ctx, MARKS.b, (d) => !spellsOfDoc(d).includes(CORPRUS));
  assert.ok(!spellsOfDoc(db).includes(CORPRUS), "B's own cure did not remove corprus from B's stored book");
  ctx.log('ok: B took the potion on B\'s own turn (25 -> 46 -> 50)');

  // ================================================================ 3. the Cavern of the Incarnate
  await stageByHook(ctx, a, Q6, 29, 'A2_4\'s lost prophecies, Nibani\'s judgement, the Kogoruhn tokens and the riddle are not played');
  await stageByHook(ctx, b, Q6, 28, 'the same, B one stage behind');
  await Promise.all([toughen(ctx, a, 2), toughen(ctx, b, 2)]); // the Valley of the Wind outside the door
  for (const c of [a, b]) {
    await jump(ctx, c, 'ex_t_door_02', CAVERN, CAVERN_IN, 'the walk to the Valley of the Wind is not played: in by PositionCell, out through the inner door, to try the outer one');
    await c.cmd('door:enter');
    await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(OUTSIDE_CELL)}`, LONG, `${c.name} left the cavern for ${OUTSIDE_CELL} through its inner door (doorEnter="${await c.eval('String(window.omw.state.doorEnter||"")')}")`);
    await ctx.sleep(3_000);
  }
  // Shut at noon, for both.
  for (const c of [a, b]) {
    await restTo(ctx, c, 12);
    assert.equal(await tryDoor(ctx, c, 12_000), false, `the cavern door opened for ${c.name} at noon (CavernIncarnateDoor opens only at 6-8 and 18-20)`);
  }
  // A at dawn.
  let inA = false;
  for (let i = 0; i < 3 && !inA; i++) {
    await restTo(ctx, a, 7);
    const h = await hourOf(a);
    if (!doorOpenAt(h)) { ctx.log(`  A's clock drifted to ${h.toFixed(2)} before the activation; rested again`); continue; }
    inA = await tryDoor(ctx, a, 25_000); // the script holds the player 5 s, then Activates
  }
  assert.ok(inA, `the cavern door never let A in at dawn (A's hour ${(await hourOf(a)).toFixed(2)})`);
  assert.equal(await cellOf(b), OUTSIDE_CELL, `B (noon on B's clock) is no longer outside the door: "${await cellOf(b)}"`);
  // B at dusk, on B's own clock.
  let inB = false;
  for (let i = 0; i < 3 && !inB; i++) {
    await restTo(ctx, b, 19);
    const h = await hourOf(b);
    if (!doorOpenAt(h)) { ctx.log(`  B's clock drifted to ${h.toFixed(2)} before the activation; rested again`); continue; }
    inB = await tryDoor(ctx, b, 25_000);
  }
  assert.ok(inB, `the cavern door never let B in at dusk (B's hour ${(await hourOf(b)).toFixed(2)})`);
  ctx.log('ok: the door gate: shut at noon for both, open at A\'s dawn and at B\'s dusk');

  // Moon-and-Star: A takes it, B watches.
  for (const c of [a, b]) {
    assert.equal(await countOf(c, RING), 0, `${c.name} already holds ${RING}`);
    assert.ok(!(await c.eval(standingExpr(GHOST))), `${c.name} sees ${GHOST} standing before anyone took the ring (Startup disables the ghosts)`);
  }
  // OT3-855: B came through the door a moment ago. The first a7c4a005 run took this snapshot
  // ~0.2 s after B's cell change, before B's probe covered the cavern: the ghost read 'absent',
  // then 'disabled' (B's correct default: Startup disables the ghosts, and B's cell state at
  // B's entry listed them) after A's take, and that read as B's world moving. Settle B's view
  // first; the diff also reads an 'absent' ghost as 'disabled', never as 'standing'.
  for (const c of [a, b]) {
    const off = await c.waitFor(disabledExpr(GHOST), STEP, 'ghost disabled').then(() => true, () => false);
    if (!off) ctx.log(`  ${c.name}: ${GHOST} not read as disabled before the ring (probe: ${await c.eval('String(window.omw.state.actorProbeOff||"")')})`);
  }
  const snapB = await snapshotOf(b, { quests: [Q6, Q3, Q1], actors: [GHOST] });
  const captureMark = srvMatching(ctx, /^phase\.capture$/).length;
  const markResent = srvMatching(ctx, /^phase\.reporter_view_resent$/).length; // OT3-993
  await a.eval("window.omw.state.takeRef = ''; 1");
  await a.cmd(`takeref:${RING}`);
  await a.waitFor('(window.omw.state.takeRef||"") !== ""', STEP, 'A found the ring to take (takeref:)');
  const pickA = JSON.parse(await a.eval('window.omw.state.takeRef'));
  ctx.log(`A takes ${JSON.stringify(pickA)}`);
  assert.ok(pickA.id && !pickA.none, `no ${RING} in the cavern on A's engine: ${JSON.stringify(pickA)}`);
  let took = await a.waitFor(stageExpr(Q6, 50), 40_000, 'stage 50').then(() => true, () => false);
  if (!took) {
    ctx.log(`  A: no ${Q6} 50 after 40 s (uiMode "${await a.eval('String(window.omw.state.uiMode||"")')}"): Escape for mw_cavern.bik`);
    await escapeWindows(ctx, a);
    took = await a.waitFor(stageExpr(Q6, 50), STEP, 'stage 50').then(() => true, () => false);
  }
  assert.ok(took, `taking Moon-and-Star did not write ${Q6} 50 on A (reads ${await stageOf(a, Q6)})`);
  assert.equal(await countUntil(ctx, a, RING, (n) => n >= 1, STEP), 1, `A does not hold exactly one ${RING} after taking it`);
  await a.waitFor(factionExpr('nerevarine'), STEP, 'A did not join the Nerevarine faction (MoonAndStar: PCJoinFaction)');
  // OT3-855: MoonAndStar's Enable is A's fact, and A sees Peakstar. The a7c4a005 run's A did not:
  // takeref:'s hop to the ring resent the cavern's cell state ("ghosts disabled", the server's
  // view before the take) in the frame the script Enabled them; the stale disable landed a frame
  // later and went out as A's own 'disable' (phase.effect_unexpected, script null), overwriting
  // A's six enable facts. The client now keeps a script's value over an apply still in flight.
  // OT3-993 (01d9ab99, both attempts): the other order -- the hop's frame read a frame AFTER the
  // script ran ("DISABLED via cell state" 36 ms after the enable notes), nothing pending to keep.
  // The server now re-sends a reporter's own visibility facts inside 10 s of a frame of the cell.
  const ghostA = await a.waitFor(standingExpr(GHOST), LONG, 'ghost').then(() => true, () => false);
  const resent = srvMatching(ctx, /^phase\.reporter_view_resent$/).length - markResent;
  ctx.log(`A sees ${GHOST} ${ghostA ? 'standing' : 'NOT standing'} after the ring (the script's Enable; ${resent} fact(s) re-sent to A after a frame, OT3-993)`);
  const undone = srvMatching(ctx, /^phase\.capture$/).slice(captureMark)
    .filter((e) => e.kind === 'disable' && !e.script && String(e.cellKey ?? '').toLowerCase() === 'cavern of the incarnate').length;
  assert.equal(undone, 0, `A's client reported ${undone} script-less 'disable'(s) in the cavern after the ring: a stale cell state undid MoonAndStar's Enable (OT3-855)`);
  assert.ok(ghostA, `A does not see ${GHOST} standing after taking Moon-and-Star (MoonAndStar: "ghost_npc_peakstar"->Enable)`);
  await ctx.sleep(6_000);
  const moved = sameAs(snapB, await snapshotOf(b, { quests: [Q6, Q3, Q1], actors: [GHOST] }), 'B', 'A took Moon-and-Star',
    { absentAs: { [GHOST]: 'disabled' } });
  assert.equal(moved, null, moved);
  assert.equal(await countOf(b, RING), 0, "B holds a Moon-and-Star: A's ring reached B");
  assert.equal(await inFaction(b, 'nerevarine'), false, "B is Nerevarine: A's ring reached B's factions");
  assert.ok(!(await b.eval(standingExpr(GHOST))), `B sees ${GHOST} standing: A's ring woke the ghosts in B's world`);
  ctx.log('ok: A is the Nerevarine (A2_6 50, the ring, the faction); B untouched at 28');

  // B takes the same object, for B.
  await b.eval("window.omw.state.takeRef = ''; 1");
  await b.cmd(`takeref:#${pickA.id}`);
  await b.waitFor('(window.omw.state.takeRef||"") !== ""', STEP, 'B looked for the same ring (takeref:#id)');
  const pickB = JSON.parse(await b.eval('window.omw.state.takeRef'));
  assert.equal(pickB.id, pickA.id, `the ring A took is gone from B's world too (${JSON.stringify(pickB)}): a quest item for one character was taken from both`);
  let tookB = await b.waitFor(stageExpr(Q6, 50), 40_000, 'stage 50').then(() => true, () => false);
  if (!tookB) { await escapeWindows(ctx, b); tookB = await b.waitFor(stageExpr(Q6, 50), STEP, 'stage 50').then(() => true, () => false); }
  assert.ok(tookB, `B's own take did not write ${Q6} 50 (reads ${await stageOf(b, Q6)})`);
  assert.equal(await countUntil(ctx, b, RING, (n) => n >= 1, STEP), 1, `B does not hold exactly one ${RING}`);
  await ctx.sleep(3_000);
  assert.equal(await countOf(a, RING), 1, `A holds ${await countOf(a, RING)} ${RING} after B's take, not one`);

  // ================================================================ 4. the stored records
  const fa = await storedUntil(ctx, MARKS.a, (d) => storedStage(d, Q6) === 50 && storedHas(d, RING));
  const fb = await storedUntil(ctx, MARKS.b, (d) => storedStage(d, Q6) === 50 && storedHas(d, RING));
  for (const [who, d] of [['A', fa], ['B', fb]]) {
    assert.equal(storedStage(d, Q1), 60 - (who === 'B' ? 20 : 0), `${who}'s stored ${Q1} reads ${storedStage(d, Q1)}`);
    assert.equal(storedStage(d, Q3), 50, `${who}'s stored ${Q3} reads ${storedStage(d, Q3)}`);
    assert.equal(storedStage(d, Q6), 50, `${who}'s stored ${Q6} reads ${storedStage(d, Q6)}`);
    assert.ok(storedHas(d, RING), `${who}'s stored pack lacks ${RING}`);
    assert.ok(!spellsOfDoc(d).includes(CORPRUS), `${who}'s stored book holds corprus at the end`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: the prophecies for two players a stage apart: the camp (rite, test), the Corprus cure and Moon-and-Star, each by the game\'s own dialogue and scripts, each on its own record');
}
