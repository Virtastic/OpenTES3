// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2060 (OT3-1063): TRIBUNAL, FIRST HALF, PLAYED BY TWO FRIENDS IN A PARTY.
//
// The assassin in the night, one for each sleeper; the passage to Mournhold, each their own; the hideout, Dandras Vules'
// last words and the contract, one for each friend from one body; the goblin warchiefs; the Shrine of the Dead cleansed
// with Urvel Dulni; Barilzar and his band; Almalexia, seen by the friend who never spoke to Gavas Drin (finding 1001);
// a day later the fabricants in the plaza. s2061 is the second half.
//
// [sharing] scriptClasses is on, as this release is meant to have it (the walk to the shrine arrives with it off too: docs/quest-audit/script-orders.md).
// SEAMS: the walks between cells, plain talk (set), Dulni's walk to the shrine (he comes along by PositionCell, and is put beside it if he has not begun by himself), one rest of 24 h.
// A stranger in the High Chapel sees no Almalexia. Strangers side by side stay with s712 to s716.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, hitUntil } from './_phase.mjs';
import { LONG, STEP, hasExpr, mirror, stageOf } from './_journey.mjs';
import { closeAll } from './_dialogue.mjs';
import { localsOf } from './_mwread.mjs';
import { takeFrom } from './_daedric.mjs';
import { runLine } from './_trib.mjs';
import { STORY_RULES, playStory, seam, storyEnv } from './_story.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES + SCRIPT_CLASSES_RULES; // dulniScript walks him up to the shrine: in both settings (docs/quest-audit/script-orders.md)
export const serverEnv = storyEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 75 * 60_000;

const COUNCIL = 'Ebonheart, Grand Council Chambers', MANOR = 'Old Mournhold: Manor District', NORTH = 'Old Mournhold: Moril Manor, North Building';
const CAVE = 'Old Mournhold: Tears of Amun-Shae', RECEPTION = 'Mournhold Temple: Reception Area', OFFICE = 'Mournhold Temple: Office of the Lord Archcanon';
const SHRINE = 'Old Mournhold: Temple Shrine', CRYPT = 'Old Mournhold: Abandoned Crypt', CHAPEL = 'Mournhold Temple: High Chapel', PLAZA = 'Mournhold, Plaza Brindisi Dorom';
const DANDRAS = 'dandras vules', CONTRACT = 'bk_dbcontract', DULNI = 'urvel dulni', LICH = 'lich_profane_unique', BARILZAR = 'lich_barilzar', BAND = 'mazed_band';
const CHIEFS = [['goblin_warchief1', { x: -4407, y: 2736, z: 946 }], ['goblin_warchief2', { x: -2818, y: 5379, z: 989 }]];
const FABRICANTS = ['fabricant_hulkin_attack', 'fabricant_verm_attack'];
const talking = (c) => c.eval('window.omw.state.uiMode||""').then((m) => m === 'Dialogue');

export const ANCHORS = {
  'ebonheart, grand council chambers': 'northmarker',
  'ebonheart, hawkmoth towers': 'furn_uni_spearholder_01',
  'mournhold, royal palace: reception area': 'in_mh_corner_01',
  'old mournhold: manor district': 'in_db_door01',
  'old mournhold: moril manor, north building': 'in_om_end',
  'old mournhold: tears of amun-shae': 'in_moldcave2_s_00',
  'mournhold temple: reception area': 'in_mh_temple_02',
  'mournhold temple: office of the lord archcanon': 'in_mh_int_center_01',
  'old mournhold: temple shrine': 'furn_shrinedead_01',
  'old mournhold: abandoned crypt': 'in_moldcave2_s_00',
  'mournhold temple: high chapel': 'in_mh_temple_01',
  'mournhold, plaza brindisi dorom': 'ex_mh_almalexia_statue',
};

const slept = new Set(); // who has had their own
/** `c` sleeps hour after hour until dbattackScript (one chance in five an hour at level 1) puts an assassin in the room, kills it and takes its dart. */
async function night(S, c) {
  const up = async () => Object.entries(await mirror(c, 'actorProbe')).filter(([k, r]) => /^db_assassin/.test(k) && r && r.dead !== true).map(([k]) => k)[0];
  await S.ready();
  let rec = null, n = 0;
  for (; !rec && n < 40; n++) {
    await S.sleep(c, 1);
    for (const until = Date.now() + 2_500; !rec && Date.now() < until; await S.ctx.sleep(500)) rec = await up();
  }
  assert.ok(rec, `${c.name} slept ${n} times and no assassin came (dbattackScript, GetPCSleep)`);
  S.log(`   ${c.name}: ${rec} came in hour ${n}`);
  await S.kill(c, rec, { item: 'ebony dart_db_unique' });
  slept.add(c.name);
  // Finding 2119: he dies on the friend's page too, and his script writes TR_DBAttack 10: not for who was awake.
  const m = S.other(c), told = Number((await stageOf(m, 'tr_dbattack')) ?? 0);
  if (!slept.has(m.name) && told > 0) S.find(`finding 2119: ${m.name}, who did not sleep, reads TR_DBAttack ${told} after ${c.name}'s assassin died`);
}

/** Blows until Dandras lies dying and his own greeting opens; its result kills him. */
async function lastWords(S, c) {
  const near = Object.keys(await mirror(c, 'actorProbe')).filter((k) => /^db_assassin/.test(k));
  await S.fell(c, [...near, 'rat_diseased']);
  await S.stand(c, { x: -100, y: 3205, z: -40 });
  await S.sees(c, DANDRAS);
  await S.guarded(`${c.name}'s fight with ${DANDRAS}`, async () => {
    const done = '(function(){var j=JSON.parse(window.omw.state.journalEngine||"{}");for(var k in j)if(k.toLowerCase()==="tr_dbhunt"&&Number(j[k])>=100)return true;return window.omw.state.uiMode==="Dialogue";})()';
    assert.ok((await hitUntil(S.ctx, c, DANDRAS, done, { dmg: 40, budgetMs: 240_000 })) >= 0, `${c.name} never brought Dandras Vules to his last words`);
    await S.at(c, 'tr_dbhunt', 100, LONG);
  });
  await Promise.all(S.both.map((x) => closeAll(x).catch(() => {})));
}

/** Dulni speaks first, walks up to the shrine and down again, and it is cleansed. Whoever of the two stood within 256 units of him when the fifth Profane
 *  fell has heard him already (both, on 65b8c54f, 24 December), and he is on his way: he is let go. Moved then, by PositionCell, his page seems to have lost the word that
 *  he had arrived; and a friend's window left open holds him for two minutes. So both windows are closed, as two friends would, and he is put beside the
 *  shrine only if he has not begun by himself. */
async function cleanse(S, c) {
  const close = () => Promise.all(S.both.map((x) => closeAll(x).catch(() => {})));
  const begun = async () => Number((await localsOf(c, DULNI, 5_000).catch(() => ({}))).vars?.approach ?? 0) >= 2;
  for (const until = Date.now() + 10_000; Date.now() < until; await S.ctx.sleep(1_000)) {
    await close();
    if (await begun()) { S.log(`   ${DULNI} has begun by himself: he is not moved`); await close(); return; }
  }
  await S.stand(S.other(c), { x: 1463, y: -2287, z: -163 }); // out of his 256: he speaks to the one he follows
  seam(S.ctx, c, `${DULNI} put beside the shrine (the walk through the sewers with him is not played)`);
  await runLine(S.ctx, c, 'furn_shrinedead_01', `"${DULNI}"->PositionCell 2036 -2319 -90 0 "${SHRINE}"`);
  await S.sees(c, DULNI);
  await S.stand(c, { x: 2085, y: -2367, z: -50 }, 200);
  await c.waitFor('window.omw.state.uiMode==="Dialogue"', LONG, `${DULNI} speaks to ${c.name} at the shrine (dulniScript, TR_ShrineDead 50)`);
  await close();
}

/** The day after the band was given (TribFabAttackCheck, each on their own clock); both still in the High Chapel. */
async function nextDay(S, c) {
  seam(S.ctx, c, 'a rest of 24 h');
  await c.cmd('rest:24');
  await c.waitFor(hasExpr('globalVars', 'FabAttack', 1), LONG, `${c.name}: the attack begins the day after (TribFabAttackCheck, FabAttack 1)`);
}

export const STEPS = [
  { by: 'a', friend: 'own', q: 'tr_dbattack', stage: 20, name: 'the assassin in the night', cell: COUNCIL, at: [1180, 497, -128], gvars: { dbattack: 1 }, run: night },
  { by: 'b', q: 'tr_dbattack', stage: 30, npc: 'augurius sialius', cell: 'Ebonheart, Hawkmoth Towers', at: [-1930, 3906, 655],
    pre: [{ item: ['ebony dart_db_unique', 1], why: 'it came from their own assassin' }], talk: [['greets', '7817111001232614388']] }, // the line for whoever carries the dart; without it 16043312532573123088, to the same stage
  { set: [['tr_dbattack', 50]], why: 'who may know more of the Brotherhood' },
  { by: 'a', friend: 'own', q: 'tr_dbattack', stage: 60, npc: 'asciene rane', cell: COUNCIL, at: [1271, 650, -123], talk: [['transport to mournhold', '2399717232665011086'], [1, '25282287292091227193']],
    also: async (S) => { for (const c of S.both) await c.waitFor('String(window.omw.state.cell||"").toLowerCase() === "mournhold, royal palace: reception area"', LONG, `${c.name} arrives in Mournhold (MHTransportScript)`); } },
  { set: [['tr_dbattack', 100]], why: 'the guard who names the sewers' },
  // The peer has no floor around (1686,-481) (s712): both stand short of it.
  { by: 'a', friend: 'first', q: 'tr_dbhunt', stage: 1, name: 'the hideout found', cell: MANOR, at: [1436, -481, 763], ms: LONG },
  { by: 'a', q: 'tr_dbhunt', stage: 100, name: "Dandras Vules' last words", cell: NORTH, at: [241, 3204, -50], run: lastWords, dead: [DANDRAS] },
  { by: 'b', q: 'tr_dbhunt', stage: 110, name: 'the contract, one for each', gets: [CONTRACT], run: async (S, c) => { await takeFrom(S.ctx, c, DANDRAS, CONTRACT); },
    alsoGets: [CONTRACT], also: async (S, w, m) => { await takeFrom(S.ctx, m, DANDRAS, CONTRACT); } },
  { set: [['tr_killgoblins', 40]], why: "Fedris Hler's errands (s1749)" },
  { by: 'a', q: 'tr_killgoblins', stage: 50, name: 'the goblin warchiefs', cell: CAVE, at: [-4726, 2741, 936], ms: LONG, dead: ['goblin_warchief1', 'goblin_warchief2'],
    run: async (S, c) => { for (const [rec, at] of CHIEFS) { await S.stand(c, at); await S.kill(c, rec); } } },
  { by: 'b', q: 'tr_killgoblins', stage: 100, npc: 'fedris hler', cell: RECEPTION, at: [-116, 383, -684], talk: [['goblin army', '499418722108683701']] },
  { set: [['tr_shrinedead', 40]], why: "Gavas Drin's orders (s715)" },
  { by: 'b', friend: 'free', name: 'Dulni comes along', npc: DULNI, cell: OFFICE, at: [-1107, 212, -226], talk: [['travel together', '2091021750732311715'], [1, '18372162080003293']] },
  { by: 'a', q: 'tr_shrinedead', stage: 50, name: 'the five Profane', cell: SHRINE, at: [1840, -2146, -173], ms: LONG, run: (S, c) => S.fell(c, [LICH]), dead: [LICH, LICH, LICH, LICH, LICH] },
  { by: 'b', q: 'tr_shrinedead', stage: 60, name: 'the shrine cleansed', run: cleanse, ms: 180_000 },
  { by: 'b', q: 'tr_shrinedead', stage: 100, npc: 'gavas drin', cell: OFFICE, at: [-1120, 0, -229], talk: [['shrine of the dead', '10373127657056040']], gets: ['ebony spear_blessed_unique'], hands: ['ebony spear_blessed_unique'] },
  { set: [['tr_mazedband', 55]], why: 'the questions about the band' },
  { by: 'a', q: 'tr_mazedband', stage: 60, name: 'Barilzar speaks', cell: CRYPT, at: [-5096, 1558, 459], ms: LONG,
    run: async (S, c) => { await S.guarded(`${BARILZAR}'s greeting`, () => S.at(c, 'tr_mazedband', 60, LONG)); await Promise.all(S.both.map((x) => closeAll(x).catch(() => {}))); } },
  { by: 'b', q: 'tr_mazedband', stage: 70, name: "Barilzar's band, one for each", gets: [BAND], dead: [BARILZAR], run: (S, c) => S.kill(c, BARILZAR, { dmg: 900, item: BAND }),
    alsoGets: [BAND], also: async (S, w, m) => { await S.guarded(`${m.name} at the body`, () => takeFrom(S.ctx, m, BARILZAR, BAND)); } },
  { by: 'a', q: 'tr_mazedband', stage: 80, npc: 'fedris hler', cell: RECEPTION, at: [-116, 383, -684], talk: [["barilzar's mazed band", '200419903282923223']] },
  { by: 'a', q: 'tr_mazedband', stage: 90, npc: 'gavas drin', cell: OFFICE, at: [-1120, 0, -229], talk: [["barilzar's mazed band", '94403376266721707'], ['speak with her directly', '640775832622819308']] },
  { by: 'b', q: 'tr_mazedband', stage: 100, npc: 'almalexia', cell: CHAPEL, at: [1, -51, -659], talk: [["barilzar's mazed band", '429323921202362942'], [2, '100447372526118390']], takes: [BAND],
    also: async (S) => { for (const c of S.both) await S.sees(c, 'almalexia'); await Promise.all(S.both.map((c) => nextDay(S, c))); } },
  { by: 'a', friend: 'first', q: 'tr_mhattack', stage: 10, name: 'the attack on Mournhold', cell: PLAZA, at: [-186, 722, 155], ms: LONG },
  { by: 'b', q: 'tr_mhattack', stage: 30, name: 'the eight fabricants', cell: PLAZA, at: [-186, 722, 155], gvars: { mournholdattack: -1 }, ms: LONG, run: (S, c) => S.fell(c, FABRICANTS) },
  { by: 'a', q: 'tr_mhattack', stage: 100, npc: 'guard_helseth_attack', cell: PLAZA, at: [635, -332, 180], talk: [['greets', '5334592853117777']] },
];

export const SPEC = {
  tag: 'st5', start: COUNCIL, peer: COUNCIL, anchors: ANCHORS, steps: STEPS, tough: 8,
  quests: ['tr_dbattack', 'tr_dbhunt', 'tr_killgoblins', 'tr_shrinedead', 'tr_mazedband', 'tr_mhattack'],
  globals: ['DBAttack', 'gobchiefdead', 'FabAttack', 'MournholdAttack'],
  items: { both: [CONTRACT, 'ebony spear_blessed_unique'] },
  spells: { both: ["almalexia's light"] },
  finale: async (S) => {
    for (const c of S.both) for (const [g, v] of [['gobchiefdead', 1], ['MournholdAttack', -1]]) if (!(await c.waitFor(hasExpr('globalVars', g, v), STEP, 'x').then(() => true, () => false))) S.find(`${c.name} ends the first half without ${g} ${v}`);
    for (const c of S.both) if (await talking(c)) await closeAll(c).catch(() => {});
  },
  stranger: { cell: CHAPEL, hidden: ['almalexia'] },
  what: 's2060 the first half of Tribunal by two friends',
  pass: 'two friends each met their own assassin and took ship, brought down Dandras Vules, the warchiefs, the Profane and Barilzar together, each with their own contract, spear and band; both see Almalexia and fought off the fabricants; after a relog all of it stands; a stranger finds the chapel empty',
};

export default (ctx) => playStory(ctx, SPEC);
