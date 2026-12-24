// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2035 (OT3-2375): TWO FRIENDS AND THE PEOPLE OF THEIR QUESTS. A bride, a slave, a colony, a duel and a rat: one
// journey through ten findings that had host tests only, one VERDICT line each (_verdicts.mjs).
//
// What each beat asks, and what the build before its fix would show:
//   Tel Aruhn, two strangers at B3_ZainabBride 40, each with the bride's clothes in the pack:
//   760  Both give Falura Llervu her presents. B logs in again: she still has the shirt. Before (ef8d2d585): a gift to an NPC
//        the quest had brought in was refused; in the same session B's own game hid that, so only the login shows it (0 shirts).
//   762  Both ask her to come along: each has a Falura who follows them. Before (8c770ee85): the first took the shared one, the
//        second was told that she follows somebody else (no Follow on B's page).
//   708  A takes her through the door into the slave pit and logs in again there: she stands beside A, has the shirt and follows
//        again. Before (590573ef3): at the first border the gift was gone from the record (0 shirts).
//   709  B buys Manilian Scerius, whom the sale sets down inside the pit, and he follows B. Before (3a0ccf783): the order was
//        refused and he stood where he was put.
//   683  A leads a party and waits outside. B walks out to A with the slave: both see him. Before (8fbe6980e): he was gone from
//        the screens at the leader's side.
//   Fort Frostmoth and Raven Rock:
//   466  A hands Carnius the ore, B is credited CO_1 50 and B's own ColonyState becomes 1. Before (6cfe33b7d): 50 and 0.
//   468  A's days bring Colony_update 30 and ColonyState 5; B, credited a moment ago in the same spot, stays at 20 and 3. Before
//        (54031722e): B went to 30 and 5 with A, past CO_3.
//   812  In Raven Rock with A at ColonyState 5 and B at 1: Veresa Alver, whom B's own script hides, stands on B's screen for 20 s.
//        Before (33cb95151): B's script and the server put her away and back, many times a second: missing in most looks.
//   Mournhold:
//   467  A takes the King's duel (TR_Champion 20); B stays at 10 and takes it too. Before (6b63fb1f8): B was moved to 20 and the
//        King no longer said the line that starts B's duel.
//   704  B buys a rat in A's party; A logs out; the rat stands and follows B. Before (9e2886bb0): it was the leader's, B's claim
//        on it was refused and it went with A.
// Each beat that fails leaves the next one its footing by a logged SEAM.
//
// SEAMS: every stage before a beat (quest:), the East Empire rank (faction:), the clothes, the ore (give:) and the gold (a line's
// AddItem), ColonyState 4 / 3 / 1 (gvar:), A's days (rest:24, A's own clock), and the journeys between the places. The two of
// them take all stages while still strangers, so nothing is party credit but what a beat asks about.
// LEFT OUT: 495, 497, 582, 610, 658, 668, 675, 706, 710, 711, 712: not on this way, or nothing a page can tell apart.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: ?start= takes the pit's name; Falura in her hanging pod is within reach from the
// ground below it (she stands about 100 u up); GetItemCount on a client's copy reads the gift laid on it at the login.
// RETAIL DATA (all three masters) + managed peer + script classes + TEST_HOOKS. Unrun at commit time. s2035plan.test.ts holds
// the lines, places, doors, scripts and tables to the retail files.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, factsOf, acctName, hasFact, ownerToken, partyUp, realTables, rowOf, scriptClassesEnv, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { GOLD, STEP, countUntil, give, globalOf, hasExpr, mirror, relogFresh, toughen } from './_journey.mjs';
import { aiProbeUntil } from './_companion.mjs';
import { closeAll, choose, pickTopic, stageExpr, stageOf } from './_dialogue.mjs';
import { seam, seamRank } from './_contract.mjs';
import { TRIBUNAL, converse, globalByHook, pair, runLine, stageByHook } from './_trib.mjs';
import { BLOODMOON, goInto, goOut, refsOf } from './_solstheim.mjs';
import { mwRead } from './_mwread.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;

export const MARKET = '15,5', PIT = 'Tel Aruhn, Underground';
export const SAVILE = 'savile imayn', FALURA = 'falura llervu', SLAVE = 'manilian scerius', PITMATE = 'ciralinde';
/** Beside Savile, the two ends of the door next to him, and where a sale sets the slave down. */
export const AT = { savile: { x: 124024, y: 48097, z: 753 }, outside: { x: 123751, y: 48182, z: 923 }, inside: { x: 1030, y: -3217, z: 313 }, sold: { x: 1030, y: -2660, z: 180 } };
export const BRIDE = 'b3_zainabbride', SHIRT = 'exquisite_shirt_01', PRESENTS = [SHIRT, 'exquisite_skirt_01', 'exquisite_shoes_01', 'potion_t_bug_musk_01'];
export const PRICE = 1000;
export const SHRINE = 'Fort Frostmoth, Imperial Cult Shrine', CARNIUS = 'carnius magius', CARNIUS_AT = { x: 3504, y: 4500, z: 16407 };
export const ORE = 'ingred_raw_ebony_01', EEC = 'east empire company';
export const COLONY = '-25,19', POST = { x: -199788, y: 160287, z: 995 }, VERESA = 'veresa alver', FALCO = 'falco galenus';
export const THRONE = 'Mournhold, Royal Palace Throne Room', KING = 'king hlaalu helseth', KING_AT = { x: 62, y: -47, z: -82 }, DUEL = 'tr_champion';
export const BAZAAR = 'Mournhold, Great Bazaar', SELLER = 'rerlas mon', SELLER_AT = { x: 726, y: -315, z: 117 }, RAT = 'rat_rerlas', RAT_PRICE = 25;
/** Every line the run clicks: [npc, topic, INFO]. */
export const LINES = {
  presents: [FALURA, 'some presents', '605882651780015993'],
  walkAsk: [FALURA, 'travel together', '13254119051640113484'], walkGo: [FALURA, 'travel together', '1985028150171727364'], walkStay: [FALURA, 'travel together', '1566418242350324181'],
  onAsk: [FALURA, 'travel together', '3226218431914823096'], onStay: [FALURA, 'travel together', '35796573207898805'],
  saleAsk: [SAVILE, SLAVE, '536523139115938165'], sale: [SAVILE, SLAVE, '100781054114564566'],
  ore: [CARNIUS, 'assignment', '2988850141187219694'],
  duel: [KING, 'fight my champion', '110562582019886957'],
  petAsk: [SELLER, 'selling off', '2720616721142520270'], rat: [SELLER, 'selling off', '2969128699121477891'],
};
export const CHOICE = { go: 5, stay: 6, onStay: 4, buy: 1, rat: 2 };
/** The stages both hold before the first beat, in the order they are written. */
export const STAGES = [[BRIDE, 20], [BRIDE, 40], ['co_1', 40], ['colony_update', 20], ['tr_bamz', 100], [DUEL, 10]];
const says = (k) => ({ topic: LINES[k][1], expectInfo: LINES[k][2] });
const picks = (n, k) => ({ choice: n, expectInfo: LINES[k][2] });

const follows = (s) => /Follow/.test(s) && /player=true/.test(s);
const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));
const stage = async (c, q) => Number((await stageOf(c, q)) ?? 0);
const glob = async (c, g) => Number((await globalOf(c, g)) ?? 0);
const at = (p, i) => ({ x: p.x + 45 * i, y: p.y, z: p.z });

async function followsMe(ctx, c, rec, ms = 60_000) {
  const f = await aiProbeUntil(ctx, c, rec, follows, ms);
  assert.ok(f.ok, `${rec} does not follow ${c.name} (followprobe: ${f.said})`);
}
/** Through the door beside `from`; who follows needs to be near the door, so the walker waits there first. */
async function through(ctx, c, from, to, what) {
  await c.cmd(`snapto:${from.x},${from.y},${from.z + 8}`);
  await ctx.sleep(12_000);
  await c.cmd('door:enter');
  await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(to.toLowerCase())}`, STEP, `${c.name} went through the door ${what}`);
  await ctx.sleep(4_000);
}
/** Back in the market by the script move when a beat before left the player in the pit. */
async function toMarket(ctx, c) {
  if (await cellOf(c) === MARKET) return;
  seam(ctx, c, 'out of the pit by Position to the outer side of its door (the beat before did not bring them out)');
  await closeAll(c);
  await goOut(ctx, c, PITMATE, AT.outside, MARKET);
}
/** "You should wait here for now", in whichever of her two menus is up (followNow is her script's, on this client). */
async function tellToStay(ctx, c, side) {
  try {
    await converse(ctx, c, FALURA, [], { side, keepOpen: true });
    const r = await pickTopic(c, 'travel together', { expectInfo: [LINES.walkAsk[2], LINES.onAsk[2]] });
    const walking = [r.info, ...(r.responses ?? []).map((x) => x?.info)].map(String).includes(LINES.onAsk[2]);
    await choose(c, walking ? CHOICE.onStay : CHOICE.stay, { expectInfo: LINES[walking ? 'onStay' : 'walkStay'][2] });
    await ctx.sleep(2_000);
  } catch (e) { ctx.log(`  (${c.name}: ${FALURA} was not told to wait: ${String(e.message).split('\n')[0]}; she only walks along)`); }
  await closeAll(c);
}
const gameTime = async (c) => mirror(c, 'gameTime');

export default async function run(ctx) {
  if (!TRIBUNAL || !BLOODMOON) { ctx.log('SKIP: Morrowind.esm, Tribunal.esm and Bloodmoon.esm required in play/mwdata'); return; }
  if (!realTables()) { ctx.log('SKIP: no phase tables (the scanner needs the retail data)'); return; }
  if (!ctx.startSimPeer(MARKET)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, {
    760: 'what a quest gave an NPC it had brought in is still on her after a login',
    762: 'two players at the same stage each have the quest\'s NPC walk with them',
    708: 'her gift and her walk both outlive a door and a login',
    709: 'a bought slave, set down in his own cellar, follows his buyer',
    683: 'an NPC walked by a member is there beside the leader, for both',
    466: 'party credit starts the colony\'s timer for the friend',
    468: 'a friend\'s days do not move your colony',
    812: 'what the leader\'s story built stands still for a friend at another stage',
    467: 'the King\'s duel is each friend\'s own to take',
    704: 'a follower\'s pet stays when the leader logs out',
  });
  await v.play(async () => {
    let { a, b, boot } = await v.need('both in the slave pit of Tel Aruhn', () => pair(ctx, 'pp', PIT));
    const both = (fn) => Promise.all([[a, 0], [b, 1]].map(([c, i]) => fn(c, i)));
    await v.need('both ready', () => both(async (c) => {
      ctx.log(`${c.name}: ${await waitClasses(c)}`);
      await toughen(ctx, c, 1);
      for (const [q, n] of STAGES) await stageByHook(ctx, c, q, n, 'played up to here');
      await seamRank(ctx, c, EEC, 1, 'the join is s987\'s');
      for (const item of PRESENTS) await give(ctx, c, item, 1);
    }));
    await v.need('up to the market', async () => {
      await both((c, i) => goOut(ctx, c, PITMATE, at(AT.savile, i), MARKET));
      await both((c) => c.waitFor(standingExpr(SAVILE), 90_000, `${c.name} sees ${SAVILE}`));
      for (const c of [a, b]) {
        // Kaushad's line at 20 frees her. The server derives it from the stage; his own Enable is the fallback.
        if (await c.waitFor(standingExpr(FALURA), 20_000, 'she stands').then(() => true, () => false)) continue;
        seam(ctx, c, `"${FALURA}"->Enable, as Kaushad's line does`);
        await runLine(ctx, c, SAVILE, `"${FALURA}"->Enable`);
        await c.waitFor(standingExpr(FALURA), STEP, `${c.name} sees ${FALURA}`);
      }
    });

    // --- the presents, for each; B logs in again.
    await v.need('both give her the presents', async () => {
      for (const [c, side] of [[a, 0], [b, Math.PI]]) {
        await converse(ctx, c, FALURA, [says('presents')], { side });
        await c.waitFor(stageExpr(BRIDE, 45), STEP, `${c.name}: the presents wrote ${BRIDE} 45`);
      }
      await ctx.sleep(6_000); // the record is written
      b = await relogFresh(ctx, b, 'pp-b', boot);
      await b.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(MARKET)}`, 120_000, 'B is back in the market');
      await b.waitFor(standingExpr(SAVILE), 90_000, `B sees ${SAVILE} after the login`);
    });
    const shirts = (c) => mwRead(ctx, c, FALURA, `GetItemCount ${SHIRT}`);
    await v.beat([760], 'B logged in again and she has the shirt B gave her', async () => {
      await b.waitFor(standingExpr(FALURA), 60_000, `${FALURA} is gone after the login`);
      assert.equal(await shirts(b), 1, `${FALURA}'s shirts on B's screen after the login`);
    });

    // --- both walk with her.
    const walks = async (c, side) => {
      await converse(ctx, c, FALURA, [says('walkAsk'), picks(CHOICE.go, 'walkGo')], { side });
      await followsMe(ctx, c, FALURA);
    };
    let mine = false;
    await v.beat([762], 'she follows A, and she follows B', async () => {
      await walks(a, 0);
      mine = true;
      await walks(b, Math.PI);
      await followsMe(ctx, a, FALURA, STEP); // B's walk did not take her from A
    });
    await tellToStay(ctx, b, Math.PI);

    // --- A into the pit with her, and a login there.
    if (!mine) v.skip(708, 'she never walked with A');
    else await v.beat([708], 'through a door and a login she stands beside A with the shirt, and follows', async () => {
      await through(ctx, a, AT.outside, PIT, 'into the pit');
      await a.waitFor(standingExpr(FALURA), 60_000, `${FALURA} did not come through the door with A`);
      await ctx.sleep(6_000);
      a = await relogFresh(ctx, a, 'pp-a', boot);
      await a.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(PIT.toLowerCase())}`, 120_000, 'A is back in the pit');
      await a.waitFor(standingExpr(FALURA), 90_000, `${FALURA} is not beside A after the login`);
      assert.equal(await shirts(a), 1, `${FALURA}'s shirts on A's screen after the door and the login`);
      await followsMe(ctx, a, FALURA);
      await through(ctx, a, AT.inside, MARKET, 'out of the pit');
    });
    await v.need('A is in the market', () => toMarket(ctx, a));
    await tellToStay(ctx, a, 0);

    // --- B buys the slave.
    const bought = await v.beat([709], 'the slave B paid for follows B', async () => {
      seam(ctx, b, `${PRICE + 100} gold by a line's AddItem`);
      await runLine(ctx, b, SAVILE, `Player->AddItem ${GOLD} ${PRICE + 100}`);
      const had = await countUntil(ctx, b, GOLD, (n) => n >= PRICE + 100);
      assert.ok(had >= PRICE + 100, `SCENARIO ASSUMPTION: B can pay (${had})`);
      const walks0 = srvEvents(ctx, 'phase.escort').length;
      await converse(ctx, b, SAVILE, [says('saleAsk'), picks(CHOICE.buy, 'sale')], { side: Math.PI });
      assert.equal(await countUntil(ctx, b, GOLD, (n) => n === had - PRICE), had - PRICE, 'B paid');
      await through(ctx, b, AT.outside, PIT, 'into the pit');
      await b.waitFor(standingExpr(SLAVE), 90_000, `B sees ${SLAVE} in the pit`);
      const r = await rowOf(b, SLAVE);
      await b.cmd(`snapto:${Math.round(r.x)},${Math.round(r.y - 90)},${Math.round(r.z + 8)}`);
      await followsMe(ctx, b, SLAVE);
      // The page alone proves nothing: on 24 December it showed him following while the server had refused his order, and he stayed in the pit.
      const id = Number(await b.eval('window.omw.state.playerId||0')), mine = (e) => Number(e.player ?? e.follow) === id;
      let walk; // B walks with nobody else by now, so any walk of B's begun since the sale is his
      for (const until = Date.now() + 20_000; !(walk = srvEvents(ctx, 'phase.escort').slice(walks0).find(mine)) && Date.now() < until;) await ctx.sleep(1_000);
      const no = srvEvents(ctx, 'actor.dropped').filter((e) => e.name === 'ActorAI' && mine(e)).at(-1);
      assert.ok(walk, `he follows on B's page only, the server has no walk of his${no ? ` (it refused his order: "${no.why}", ${no.key})` : ''}`);
    });

    // --- the party: A waits in the market, B walks the slave out to A.
    await v.need('the party', () => partyUp(ctx, a, [[b, 'pp-b']]));
    if (!bought) v.skip(683, 'the slave never followed B');
    else await v.beat([683], 'B walked him out to the leader and both see him, still behind B', async () => {
      await through(ctx, b, AT.inside, MARKET, 'out of the pit to the leader');
      await b.waitFor(standingExpr(SLAVE), 60_000, `${SLAVE} is gone from B's screen beside the leader`);
      await followsMe(ctx, b, SLAVE);
      await a.waitFor(standingExpr(SLAVE), 60_000, `the leader does not see ${SLAVE}, whom B brought`);
      await ctx.sleep(8_000);
      assert.ok(await b.eval(standingExpr(SLAVE)), `${SLAVE} went from B's screen after a few seconds beside the leader`);
      seam(ctx, b, `${SLAVE} is told to stay by a line's AiWander`);
      await runLine(ctx, b, SLAVE, 'AiWander 0 0 0').catch((e) => ctx.log(`  (not told: ${e.message})`));
    });
    await v.need('B is in the market', () => toMarket(ctx, b));

    // --- Fort Frostmoth: the ore.
    await v.need('to Carnius', async () => {
      await both((c, i) => goInto(ctx, c, SAVILE, SHRINE, at(CARNIUS_AT, i)));
      await both((c) => c.waitFor(standingExpr(CARNIUS), 90_000, `${c.name} sees ${CARNIUS}`));
      seam(ctx, a, 'five ebony ore by give: (one from Falco, four mined)');
      await give(ctx, a, ORE, 5);
    });
    const started = await v.beat([466], 'A handed in the ore, B was credited, and B\'s own colony started', async () => {
      assert.equal(await glob(b, 'ColonyState'), 0, "SCENARIO ASSUMPTION: B's colony is untouched before the ore");
      await converse(ctx, a, CARNIUS, [says('ore')]);
      await a.waitFor(stageExpr('co_1', 50), STEP, 'the ore wrote CO_1 50 for A');
      await b.waitFor(stageExpr('co_1', 50), STEP, 'B, beside A, was credited CO_1 50');
      await b.waitFor(hasExpr('globalVars', 'ColonyState', 1), STEP, 'B is at CO_1 50 and B\'s ColonyState never became 1');
    });
    if (!started) {
      for (const c of [a, b]) {
        if (await stage(c, 'co_1') < 50) await stageByHook(ctx, c, 'co_1', 50, 'the beat before did not bring it');
        seam(ctx, c, 'StartScript ColonyTimer by a line (the beat before did not start it)');
        await runLine(ctx, c, CARNIUS, 'StartScript ColonyTimer');
      }
      await ctx.sleep(4_000);
    }
    await v.beat([468], 'A\'s days brought A to 30 and 5, B is still at 20 and 3', async () => {
      await globalByHook(ctx, b, 'ColonyState', 3, 'CO_2 done, CO_3 not yet asked for');
      await globalByHook(ctx, a, 'ColonyState', 4, 'CO_3 done');
      await ctx.sleep(3_000);
      let days = 0;
      for (; days < 6 && await stage(a, 'colony_update') < 30; days++) {
        const day = (t) => `${t.month}/${t.day}`, was = day(await gameTime(a));
        await a.cmd('rest:24');
        for (const until = Date.now() + STEP; Date.now() < until && day(await gameTime(a)) === was;) await ctx.sleep(500);
        await ctx.sleep(3_000);
      }
      seam(ctx, a, `${days} days passed by rest:24`);
      assert.equal(await stage(a, 'colony_update'), 30, `SCENARIO ASSUMPTION: ${days} of A's days end the building (A's Colony_update)`);
      await a.waitFor(hasExpr('globalVars', 'ColonyState', 5), STEP, 'A\'s ColonyState is 5');
      await ctx.sleep(8_000);
      assert.deepEqual([await stage(b, 'colony_update'), await glob(b, 'ColonyState')], [20, 3], "B's Colony_update and ColonyState after A's days");
    });

    // --- Raven Rock, A's built and B's not.
    await v.beat([812], 'Veresa Alver stands on B\'s screen the whole time though B\'s own colony has no Veresa yet', async () => {
      if (await glob(a, 'ColonyState') !== 5) await globalByHook(ctx, a, 'ColonyState', 5, 'the beat before did not bring it');
      await globalByHook(ctx, b, 'ColonyState', 1, 'a friend who has only just started');
      await goOut(ctx, a, CARNIUS, POST, COLONY);
      await goOut(ctx, b, CARNIUS, at(POST, 3), COLONY);
      await a.waitFor(standingExpr(VERESA), 90_000, `SCENARIO ASSUMPTION: A, at ColonyState 5, sees ${VERESA}`);
      const token = await ownerToken(ctx), [key] = refsOf(COLONY, VERESA);
      let own = false;
      for (const until = Date.now() + 60_000; !own && Date.now() < until; await ctx.sleep(2_000)) own = hasFact(await factsOf(ctx, token, acctName(ctx, 'pp-b')), COLONY, key, 'disabled');
      assert.ok(own, `SCENARIO ASSUMPTION: B's own story has ${VERESA} (${key}) put away`);
      await ctx.sleep(5_000);
      let missing = 0;
      for (let i = 0; i < 20; i++) { if (!(await b.eval(standingExpr(VERESA)))) missing++; await ctx.sleep(1_000); }
      assert.equal(missing, 0, `${VERESA} was missing on B's screen in ${missing} of 20 looks beside the leader who has her`);
      assert.equal(await glob(b, 'ColonyState'), 1, "B's own colony did not move");
    });

    // --- Mournhold: the duel.
    await v.need('to the King', async () => {
      const via = async (c) => (await cellOf(c) === COLONY ? FALCO : CARNIUS);
      await both(async (c, i) => goInto(ctx, c, await via(c), THRONE, at(KING_AT, i)));
      await both((c) => c.waitFor(standingExpr(KING), 90_000, `${c.name} sees ${KING}`));
    });
    await v.beat([467], 'the duel A took is not B\'s, and B takes their own', async () => {
      assert.equal(await stage(b, DUEL), 10, 'B is one stage behind the duel');
      await converse(ctx, a, KING, [says('duel')]);
      await a.waitFor(stageExpr(DUEL, 20), STEP, 'the King set A\'s duel (TR_Champion 20)');
      await ctx.sleep(8_000);
      assert.equal(await stage(b, DUEL), 10, "A's duel moved B past the line that starts B's own (TR_Champion)");
      await converse(ctx, b, KING, [says('duel')], { side: Math.PI });
      await b.waitFor(stageExpr(DUEL, 20), STEP, 'the King set B\'s duel (TR_Champion 20)');
    });

    // --- the rat, and the leader goes.
    const errsA = [];
    await v.need('to the bazaar', async () => {
      await both((c, i) => goInto(ctx, c, KING, BAZAAR, at(SELLER_AT, i)));
      await both((c) => c.waitFor(standingExpr(SELLER), 90_000, `${c.name} sees ${SELLER}`));
    });
    await v.beat([704], 'the leader logged out and B\'s rat is still there, behind B', async () => {
      seam(ctx, b, `${RAT_PRICE} gold by a line's AddItem`);
      await runLine(ctx, b, SELLER, `Player->AddItem ${GOLD} ${RAT_PRICE}`);
      assert.ok(await countUntil(ctx, b, GOLD, (n) => n >= RAT_PRICE) >= RAT_PRICE, 'SCENARIO ASSUMPTION: B can pay');
      await converse(ctx, b, SELLER, [says('petAsk'), picks(CHOICE.rat, 'rat')]);
      await b.waitFor(standingExpr(RAT), 60_000, 'B sees the rat B paid for');
      await followsMe(ctx, b, RAT);
      await ctx.sleep(3_000);
      errsA.push(...a.luaErrors());
      a.close();
      await ctx.sleep(20_000);
      assert.ok(await b.eval(standingExpr(RAT)), "B's rat went when the leader logged out");
      await followsMe(ctx, b, RAT, STEP);
    });

    const errs = (errsA.length ? errsA : a.luaErrors()).concat(b.luaErrors());
    await v.need('no Lua errors', () => assert.equal(errs.length, 0, `Lua errors:\n${errs.join('\n')}`));
  });
  ctx.log('PASS: the bride, the slave, the colony, the duel and the rat are each friend\'s own, alone and in a party');
}
