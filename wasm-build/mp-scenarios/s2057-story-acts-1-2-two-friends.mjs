// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2057 (OT3-1063): ACTS 1 AND 2 OF THE MAIN QUEST, PLAYED BY TWO FRIENDS IN A PARTY.
//
// From the package for Caius to Moon-and-Star. Every stage an engine has a part in is really done, by one
// friend or the other in turn, and the other must be credited with it (_story.mjs):
//   the package and the Blades join; the Dwemer box in Arkngthand (its pickup script writes 7) and
//   Hasphat; the skull in the Andrano tomb and Sharn; Huleeya escorted to Jobasha's; Mehra's walk in the
//   library; the first dream and the fourth, each friend's own; Dralas Gilu woken as a Sleeper at night;
//   the bow won from Sul-Senipul's ghost; the rite and Nibani's test; Dagoth Gares, enabled by Caius's
//   line, killed, and his corprus; Divayth's cure (the friend's own corprus goes with the credit);
//   Mehra moved to the Holding Cells, Amaya's note, her flight to Holamayan; the one-day wait; the
//   third trial; the cavern door at dawn and at dusk; the ring.
// Plain talk in between is set by the quest: hook (`set`). server/test/storyplan.test.ts replays the table
// on the retail dialogue for both friends. Replaces the runs of s445, s492, s493, s1100, s1102, s1107, s1650
// where only the playable path is wanted; their stranger-beside-the-player checks stay their own.
import { STEP, LONG } from './_journey.mjs';
import { closeAll, goodbye, talkTo } from './_dialogue.mjs';
import { escapeWindows } from './_dayone.mjs';
import { standingExpr } from './_phase.mjs';
import { greet } from './_mq.mjs';
import { STORY_RULES, playStory, storyEnv } from './_story.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES;
export const serverEnv = storyEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

const HOUSE = "Balmora, Caius Cosades' House", CAIUS = 'caius cosades', AT_CAIUS = [-35, -192, 73];
const FIGHTERS = 'Balmora, Guild of Fighters', MAGES = 'Balmora, Guild of Mages';
const YURT = "Urshilaku Camp, Ashkhan's Yurt", WISE = "Urshilaku Camp, Wise Woman's Yurt";
const CAVERN = 'Cavern of the Incarnate', CAVERN_DOOR = 'in_ci_door_01', RING = 'moon_and_star';
const MEHRA = 'mehra milo', DRALAS = 'dralas gilu';

/** Once-placed statics the PositionCell of the next trip runs on (storyplan.test.ts checks them). */
export const ANCHORS = {
  "balmora, caius cosades' house": 'in_hlaalu_room_door2',
  'balmora, guild of fighters': 'in_hlaalu_hall_stairsl',
  'balmora, guild of mages': 'in_hlaalu_hall_stairsr',
  'arkngthand, cells of hollow hand': 'furn_dwrv_stool10',
  'andrano ancestral tomb': 'in_velothismall_room_01',
  'vivec, black shalk cornerclub': 'in_velothismall_stairslong_01',
  "vivec, jobasha's rare books": 'in_velothismall_ramp_02',
  'vivec, library of vivec': 'in_v_s_int_wall_03',
  "vivec, milo's quarters": 'in_v_s_wall_column_02',
  'urshilaku, juno burial': 'in_mold_rock_25',
  "urshilaku camp, ashkhan's yurt": 'in_ashl_tent_02',
  "urshilaku camp, wise woman's yurt": 'in_ashl_tent_05',
  "ilunibi, soul's rattle": 'furn_6th_bells',
  'tower of tel fyr, hall of fyr': 'in_t_s_turret_03',
  'holamayan monastery': 'in_v_roomhol_01',
  'cavern of the incarnate': 'in_ci_01',
};

/** Mehra sends her visitor to the back of the library, walks there, and greets there (A1_10 20). */
async function mehrasWalk(S, c) {
  const side = S.key(c) === 'a' ? 0 : Math.PI;
  const r = await greet(S.ctx, c, MEHRA, ['252108991767214832', '21168250872981731791'], { side });
  if (await S.at(c, 'a1_10_mehramilo', 20, 3_000)) return; // she stands there already: the friend's visit was a minute ago
  const there = `(function(){var p=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(MEHRA)}];return !!p&&p.y>1650;})()`;
  await c.waitFor(there, 90_000, `${c.name}: Mehra walks to the back of the library (greeting ${r.info})`);
  // Her script hears of the arrival a step later (y 1730, or the package's end); until then she only says to follow her. As a player would: asked again.
  for (const until = Date.now() + 60_000; ; await S.ctx.sleep(3_000)) {
    const g = await greet(S.ctx, c, MEHRA, ['21168250872981731791', '4429145741529722521'], { side });
    if (String(g.info) === '21168250872981731791') return;
    if (Date.now() > until) throw new Error(`${c.name}: Mehra stands at the back of the library and still says "follow me" after a minute (travelDone 0)`);
    S.log(`   (${MEHRA} is still on her way for ${c.name}: asked again)`);
  }
}

/** One night in Balmora: the Sleepers script wakes the sleeper with a dream and a box. */
async function dream(S, c) {
  await S.sleep(c, 6);
  if (!(await S.boxes(c, 15_000))) S.find(`${c.name} slept in Balmora and no dream's box came`);
}

/** Dralas Gilu is a Sleeper at night only: she speaks first. */
async function sleeper(S, c) {
  await S.restTo(c, 22);
  await S.sees(c, DRALAS);
  await talkTo(S.ctx, c, DRALAS, { side: S.key(c) === 'a' ? 0 : Math.PI, firstTalk: true });
  await goodbye(c).catch(() => {});
}

/** The door of the cavern: shut at noon, open at each friend's own dawn or dusk. */
async function throughTheDoor(S, c, hour) {
  const inside = (ms) => c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(CAVERN.toLowerCase())}`, ms, 'inside').then(() => true, () => false);
  for (let i = 0; i < 3; i++) {
    await S.restTo(c, hour); // 7:00 is an hour inside either end of the script's 6 to 8
    await c.cmd(`activate:${CAVERN_DOOR}`);
    if (await inside(25_000)) return; // the script holds the player 5 s, then opens
  }
  throw new Error(`the cavern door never let ${c.name} in at ${hour}:00`);
}

async function ring(S, w, m) {
  for (const c of [w, m]) { // out by the inner door: its landing is the ledge outside
    await c.cmd('door:enter');
    await c.waitFor('String(window.omw.state.cell||"") === "6,13"', LONG, `${c.name} leaves the cavern by its inner door`);
  }
  await S.restTo(w, 12);
  await w.cmd(`activate:${CAVERN_DOOR}`);
  if (await w.waitFor(`String(window.omw.state.cell||"") !== "6,13"`, 10_000, 'x').then(() => true, () => false)) S.find('the cavern door opened at noon');
  await throughTheDoor(S, w, 7);
  await throughTheDoor(S, m, 19);
  await S.take(w, RING);
  if (!(await S.at(w, 'a2_6_incarnate', 50, 40_000))) await escapeWindows(S.ctx, w); // mw_cavern.bik holds the script until it ends
}

const inFaction = (c, id) => c.waitFor(`(function(){var f=JSON.parse(window.omw.state.factions||"{}");for(var k in f)if(k.toLowerCase()===${JSON.stringify(id)}&&f[k]!==null&&String(f[k])!=="")return true;return false;})()`, STEP, id).then(() => true, () => false);
const bothIn = (id) => async (S) => { for (const c of S.both) if (!(await inFaction(c, id))) S.find(`${c.name} is not in the faction ${id}`); };

export const STEPS = [
  // --- Act 1: Caius.
  { by: 'a', q: 'a1_1_findspymaster', stage: 14, npc: CAIUS, cell: HOUSE, at: AT_CAIUS,
    preBoth: [{ quest: ['a1_1_findspymaster', 1], why: "the captain's duties and the walk to Balmora: s444" }, { item: ['bk_a1_1_caiuspackage', 1], why: "the captain's package" }],
    talk: [['report to caius cosades', '26751152351377319357'], [1, '43741759216181215'], [3, '1987530856903725209']], takes: ['bk_a1_1_caiuspackage'], also: bothIn('blades') },
  { by: 'b', q: 'a1_1_findspymaster', stage: 18, npc: CAIUS, talk: [['orders', '2090431221919117613']] },
  { by: 'a', friend: 'first', q: 'a1_2_antabolisinformant', stage: 1, npc: CAIUS, talk: [['orders', '16539151961972116834'], [1, '14520215453172227671']] },
  { by: 'b', q: 'a1_2_antabolisinformant', stage: 5, npc: 'hasphat antabolis', cell: FIGHTERS, at: [561, 512, -367], talk: [['favor', '266351095457551500']] },
  { by: 'a', q: 'a1_2_antabolisinformant', stage: 7, name: 'the Dwemer box', cell: 'Arkngthand, Cells of Hollow Hand', at: [3459, 2779, 14726],
    run: (S, w) => S.guarded('the raid on Arkngthand', () => S.take(w, 'misc_dwrv_ark_cube00')), gets: ['misc_dwrv_ark_cube00'] },
  { by: 'a', q: 'a1_2_antabolisinformant', stage: 15, npc: 'hasphat antabolis', cell: FIGHTERS, at: [561, 512, -367],
    talk: [['favor', '17006234403263719357'], ['sixth house', '24786265931023614933']], takes: ['misc_dwrv_ark_cube00'], gets: ['bk_a1_2_antabolistocosades'], hands: ['bk_a1_2_antabolistocosades'] },
  { by: 'b', q: 'a1_2_antabolisinformant', stage: 20, npc: CAIUS, cell: HOUSE, at: AT_CAIUS, talk: [['orders', '2012622432489029727']], takes: ['bk_a1_2_antabolistocosades'] },
  { by: 'a', friend: 'own', q: 'a1_dreams', stage: 1, name: 'the first dream', cell: HOUSE, at: AT_CAIUS, run: dream },
  { by: 'a', friend: 'first', q: 'a1_4_muzgobinformant', stage: 1, npc: CAIUS, cell: HOUSE, at: AT_CAIUS, talk: [['orders', '23588256493054024115']] },
  { by: 'a', q: 'a1_4_muzgobinformant', stage: 12, npc: 'sharn gra-muzgob', cell: MAGES, at: [488, -1676, -727],
    talk: [['errand', '288918185757411443'], ['andrano ancestral tomb', '1091431135261045346']] },
  { by: 'b', friend: 'free', name: "Llevule Andrano's skull", cell: 'Andrano Ancestral Tomb', at: [2500, 4401, 13262],
    run: (S, w) => S.guarded('the raid on the Andrano tomb', () => S.take(w, 'misc_skull_llevule')), gets: ['misc_skull_llevule'] },
  { by: 'b', q: 'a1_4_muzgobinformant', stage: 20, npc: 'sharn gra-muzgob', cell: MAGES, at: [488, -1676, -727],
    talk: [['errand', '2369241622602432340'], ['nerevarine cult', '2436419953283993854']], takes: ['misc_skull_llevule'], gets: ['bk_a1_4_sharnsnotes'], hands: ['bk_a1_4_sharnsnotes'] },
  { by: 'a', q: 'a1_4_muzgobinformant', stage: 25, npc: CAIUS, cell: HOUSE, at: AT_CAIUS, talk: [['orders', '2581185871472231536']] },
  // --- Act 1: the informants in Vivec.
  { set: [['a1_v_vivecinformants', 1]], why: "Caius's Vivec orders: s1101" },
  { by: 'a', friend: 'first', q: 'a1_7huleeyainformant', stage: 2, npc: 'huleeya', cell: 'Vivec, Black Shalk Cornerclub', at: [690, -347, -48],
    talk: [["friend's bookstore", '2061188022966727680'], ['troublesome fools', '6972632857616578']] },
  { set: [['a1_7huleeyainformant', 15]], why: 'the thugs talked round: s1650' },
  { by: 'a', q: 'a1_7huleeyainformant', stage: 18, npc: 'huleeya', talk: [['travel together', '178631673225958934'], [1, '11390266152058014181']] },
  { by: 'a', q: 'a1_7huleeyainformant', stage: 20, name: "Huleeya is brought to Jobasha's", cell: "Vivec, Jobasha's Rare Books", at: [760, -100, -410], ms: 60_000 },
  { by: 'b', q: 'a1_7huleeyainformant', stage: 50, npc: 'huleeya', talk: [['nerevarine cult', '678171652181916488']], gets: ['bk_a1_7_huleeyainformant'] },
  { by: 'a', friend: 'first', q: 'a1_10_mehramilo', stage: 20, name: "Mehra's walk", cell: 'Vivec, Library of Vivec', at: [-3, 489, -95], run: mehrasWalk },
  { by: 'b', q: 'a1_10_mehramilo', stage: 50, npc: MEHRA,
    talk: [['progress of truth', '674262862325718452'], ['watched by ordinators', '186031325674083625'], ['nerevarine cult', '5662240352721728034']] },
  // --- the nights: a Sleeper in Pelagiad, and the dream that calls the Nerevarine.
  { by: 'b', friend: 'first', q: 'a1_sleepersawake', stage: 1, name: 'Dralas Gilu wakes', cell: '0,-7', at: [1145, -56978, 1400], run: sleeper },
  { set: [['a1_v_vivecinformants', 50], ['a1_11_zainsubaniinformant', 50], ['a1_dreams', 10]], why: 'the other informants: s1101, s1103; dreams 2 and 3 are the same script' },
  { by: 'b', friend: 'own', q: 'a1_dreams', stage: 15, name: 'the last dream', cell: HOUSE, at: AT_CAIUS, run: dream },
  // --- Act 2: the Urshilaku.
  { set: [['a2_1_meetsulmatuul', 42]], why: 'the way to the camp and the gifts are talk' },
  { by: 'a', friend: 'free', name: "Sul-Senipul's bow", cell: 'Urshilaku, Juno Burial', at: [4292, 7190, 12493],
    run: (S, w) => S.kill(w, 'wraith_sul_senipul', { item: 'bonebiter_bow_unique' }), gets: ['bonebiter_bow_unique'] },
  { by: 'a', q: 'a2_1_meetsulmatuul', stage: 45, npc: 'sul-matuul', cell: YURT, at: [48, 446, -192], talk: [['initiation rite', '326995002383219361']], also: bothIn('ashlanders') },
  { by: 'b', q: 'a2_1_meetsulmatuul', stage: 60, npc: 'nibani maesa', cell: WISE, at: [92, 242, -155], talk: [['pass the test', '309174525291904929']],
    gets: ['bk_a2_1_sevenvisions', 'bk_a2_1_thestranger'], hands: ['bk_a2_1_sevenvisions', 'bk_a2_1_thestranger'] },
  // --- Act 2: the Sixth House base, corprus and the cure.
  { by: 'a', friend: 'first', q: 'a2_2_6thhouse', stage: 5, npc: CAIUS, cell: HOUSE, at: AT_CAIUS,
    talk: [['orders', '4770290302917730510'], [1, '5309111512283917301'], [3, '1457411711895630236']] },
  { by: 'b', q: 'a2_2_6thhouse', stage: 50, name: 'Dagoth Gares', cell: "Ilunibi, Soul's Rattle", at: [3849, 4786, 12223],
    run: (S, w) => S.kill(w, 'dagoth gares', { dmg: 120 }),
    also: async (S, w) => { for (const c of S.both) await S.boxes(c); await S.storedIs(w, (d) => S.spells(d).includes('corprus'), "holds no corprus after Gares's death"); } },
  { by: 'a', friend: 'first', q: 'a2_3_corpruscure', stage: 1, npc: CAIUS, cell: HOUSE, at: AT_CAIUS,
    talk: [['orders', '2620214463062927750'], [1, '1302330988311795704'], [2, '1774027995387524122']], gets: ['misc_dwrv_artifact50'] },
  { set: [['a2_3_corpruscure', 40]], why: "Divayth's offer and Yagrum: s660" },
  { by: 'a', q: 'a2_3_corpruscure', stage: 50, npc: 'divayth fyr', cell: 'Tower of Tel Fyr, Hall of Fyr', at: [4134, 4896, 14843],
    pre: [{ cmd: 'learnspell:corprus', why: 'only the killer of Gares got it: the drinker needs one of their own to lose' }, { item: ['dwemer_boots of flying', 1], credited: 8_000, why: "Yagrum's boots: s660; the credit for 40 may be bringing a pair, and Divayth asks for exactly one" }, { disp: ['divayth fyr', 60] }],
    // With the artifact Caius gave in the pack he greets with a question; it is his (red on 65b8c54f, 24 December: the bot stood in that menu).
    talk: [['greets', '12986238521349227591'], [1, '159141733123312338'], ['potion', '15308224362369325059'], [1, '15529239743264811941'], [4, '636330165231253963'], [5, '15488233542752612417']], takes: ['dwemer_boots of flying'],
    also: async (S) => { for (const c of S.both) await S.storedIs(c, (d) => !S.spells(d).includes('corprus') && S.spells(d).includes('corprus immunity'), "is not cured by Divayth's potion"); } },
  // --- Act 2: Mehra gone, the lost prophecies.
  { by: 'b', friend: 'first', q: 'a2_4_milogone', stage: 1, npc: CAIUS, cell: HOUSE, at: AT_CAIUS, talk: [['orders', '256041812384511341']] },
  { by: 'a', q: 'a2_4_milogone', stage: 10, name: "Amaya's note", cell: "Vivec, Milo's Quarters", at: [-20, 200, -30],
    run: async (S, w) => { await w.cmd('activate:bk_notetoamaya'); await S.at(w, 'a2_4_milogone', 10); await closeAll(w); } },
  { by: 'b', q: 'a2_4_milogone', stage: 20, npc: MEHRA, cell: 'Ministry of Truth, Holding Cells', at: [-1217, -606, 172],
    pre: [{ item: ['sc_divineintervention', 1], why: 'buying a scroll is not played' }],
    talk: [['divine intervention scrolls', '1345913876324724030'], [1, '133612291843529903']], takes: ['sc_divineintervention'] },
  // MoveMehra moves her at the first change of cell while the journal reads 20, so the friends come here before 48 is hooked (65b8c54f, 24 December: 48 came first and she stayed in her cell).
  { by: 'b', friend: 'free', name: "Mehra's flight", cell: 'Holamayan Monastery', at: [1099, 397, -610],
    run: async (S) => { for (const c of S.both) if (!(await c.waitFor(standingExpr(MEHRA), LONG, 'x').then(() => true, () => false))) S.find(`${c.name} does not see ${MEHRA} at Holamayan after her flight (MoveMehra)`); } },
  { set: [['a2_4_milogone', 48]], why: 'the boat and the talks with Gilvas are plain talk' },
  { by: 'a', q: 'a2_4_milogone', stage: 50, npc: 'gilvas barelo', cell: 'Holamayan Monastery', at: [1099, 397, -610],
    talk: [['lost prophecies', '2503712409524725855'], [1, '1989213207236428662']], gets: ['bk_thelostprophecy', 'bk_thesevencurses'], hands: ['bk_thelostprophecy', 'bk_thesevencurses'] },
  // --- Act 2: the trials. (Stage 3 is written by NibaniWaitOneDay, which nothing in the game starts: her answer waits on her own day count.)
  { by: 'b', friend: 'first', q: 'a2_6_incarnate', stage: 1, npc: 'nibani maesa', cell: WISE, at: [92, 242, -155], talk: [['lost prophecies', '1756732638309928813']] },
  { by: 'b', friend: 'first', name: 'the day Nibani thinks', run: (S, c) => c.cmd('rest:24'), locals: { 'nibani maesa': { localdayspassed: 2 } } },
  { by: 'a', q: 'a2_6_incarnate', stage: 5, npc: 'nibani maesa', talk: [['my judgement', '2300511018106117836'], [1, '2528812312292411884'], [2, '2252210634255823777']] },
  { set: [['a2_6_incarnate', 10]], why: 'the third trial is told: s1105' },
  { by: 'b', q: 'a2_6_incarnate', stage: 15, npc: 'sul-matuul', cell: YURT, at: [48, 446, -192],
    pre: ['misc_goblet_dagoth', 'shadow_shield', 'ingred_corprus_weepings_01'].map((i) => ({ item: [i, 1], why: 'a loose thing of Kogoruhn: taking one is played in Arkngthand' })),
    talk: [['third trial', '31828326972765523739'], [1, '145954890561910778'], [2, '3079029978897331836']], gets: ["malipu_ataman's_belt"], hands: ["malipu_ataman's_belt"] },
  { set: [['a2_6_incarnate', 29]], why: 'the riddle is talk: s1105' },
  { by: 'a', q: 'a2_6_incarnate', stage: 50, name: 'the cavern and the ring', cell: CAVERN, at: [-31, -1376, -112], run: ring, gets: [RING], mine: RING,
    also: async (S, w, m) => {
      await bothIn('nerevarine')(S);
      for (const c of S.both) if (!(await c.waitFor(standingExpr('ghost_npc_peakstar'), LONG, 'x').then(() => true, () => false))) S.find(`${c.name} does not see Peakstar's ghost after the ring`);
      await escapeWindows(S.ctx, m).catch(() => {}); // the friend's own ring plays the film too
    } },
];

export const SPEC = {
  tag: 'st1', start: HOUSE, peer: HOUSE, anchors: ANCHORS, tough: 8, steps: STEPS,
  quests: ['a1_1_findspymaster', 'a1_2_antabolisinformant', 'a1_4_muzgobinformant', 'a1_7huleeyainformant', 'a1_10_mehramilo', 'a1_dreams', 'a1_sleepersawake',
    'a2_1_meetsulmatuul', 'a2_2_6thhouse', 'a2_3_corpruscure', 'a2_4_milogone', 'a2_6_incarnate'],
  items: { both: ['bk_a2_1_sevenvisions', 'bk_a2_1_thestranger', 'bk_thelostprophecy', 'bk_thesevencurses', RING] },
  spells: { both: ['corprus immunity'], neither: ['corprus'] },
  stranger: { cell: 'Vivec, Library of Vivec', stands: [MEHRA] },
  what: 's2057 acts 1 and 2 by two friends',
  pass: 'two friends played the main quest from the package to Moon-and-Star, each beat done by one and credited to the other, kept after a relog; a stranger finds Mehra in her library and an empty journal',
};

export default (ctx) => playStory(ctx, SPEC);
