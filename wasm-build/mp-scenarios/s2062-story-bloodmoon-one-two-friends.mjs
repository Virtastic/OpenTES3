// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2062 (OT3-1063): BLOODMOON, FIRST HALF, PLAYED BY TWO FRIENDS IN A PARTY (the Hunt itself is s2063).
//
// Fort Frostmoth with one comrade chosen for both, the smugglers' caverns, the way back to a burnt fort; the skull
// for Tharsten; the siege of the Skaal village and the two wolves in the Greathall, the werewolves' disease told and
// cured (each asks for themselves: a healthy friend's word is not the sick one's); the totem out of its locked chest;
// the Spirit Bear and its heart; Krish; Korst's three signs. Korst goes to Lake Fjalding by Tharsten's line
// (BM_Draugr 20) and stands outside in the village from the Greathall on (wereskaalScript): its Position takes
// nobody out of a house, so without that line he would still be in his hut (e3469d9b, 24 December, 14:08).
//
// SEAMS: the walks, plain talk (set), Gualtierus's deal (s1743), the six stones (s1747, s729), Lake Fjalding, the
// trackers' deaths before the bear (BM_BearHunt1 30 to 55), Krish's and Dulk's own talk, the cure's potion given.
import assert from 'node:assert/strict';
import { closeAll, goodbye, talkTo } from './_dialogue.mjs';
import { converse } from './_contract.mjs';
import { LONG } from './_journey.mjs';
import { runLine } from './_trib.mjs';
import { takeFrom } from './_daedric.mjs';
import { tablesEnv, solSkip } from './_solsplay.mjs';
import { STORY_RULES, engineHas, playStory, seam } from './_story.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 75 * 60_000;

const CHAMBERS = "Fort Frostmoth, Carius' Chambers", QUARTERS = 'Fort Frostmoth, General Quarters', UPSTAIRS = 'Fort Frostmoth, General Quarters, Upper Level', ARMORY = 'Fort Frostmoth, Armory';
const GANDRUNG = 'Solstheim, Gandrung Caverns', HALL = 'Skaal Village, The Greathall', TOMB = 'Solstheim, Tombs of Skaalara', CAVERNS = 'Solstheim, Castle Karstaag, Caverns of Karstaag';
const FORT = '-22,17', VILLAGE = '-20,25', WOODS = '-22,23', DEN = '-21,23';
const SKULL = 'misc_skull_skaal', MACE = 'bm_mace_aevar_uni', TOTEM = 'misc_bm_clawfang_unique', CHEST = 'chest_clawfang_unique', HEART = 'bm_bearheart_unique', SWORD = 'bm ice longsword_fg_unique';
const BEAR = 'bm_bear_spr_unique', KRISH = 'bm_riekling_krish_uniqu', GUARD = 'skaal_guard2', DISEASE = 'werewolf blood', CURE = 'p_cure_common_s';
const WOLVES = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((x) => `bm_werewolf_skaal1${x}3`), HALL_WOLF = 'bm_werewolf_skaal2a';
const carius = { npc: 'falx carius', cell: CHAMBERS, at: [4095, 3943, 15124] }, saenus = { npc: 'saenus lusius', cell: QUARTERS, at: [-1451, 37, -111] };
const tharsten = { npc: 'tharsten heart-fang', cell: HALL, at: [-27, -149, -244] };
const LAKE = '-20,23', korstAtLake = { npc: 'korst wind-eye', cell: LAKE, at: [-158513, 195175, 90] };
const korstOutside = { npc: 'korst wind-eye', cell: VILLAGE, at: [-159017, 212262, 2949] }, rolf = { npc: 'rolf long-tooth', cell: WOODS, at: [-172348, 196352, 938] };

export const ANCHORS = {
  "fort frostmoth, carius' chambers": 'furn_com_r_table_01',
  'fort frostmoth, general quarters': 'furn_com_rm_table_03',
  'fort frostmoth, general quarters, upper level': 'furn_c_t_golem_01',
  'fort frostmoth, armory': 'furn_uni_spearholder_01',
  'solstheim, gandrung caverns': 'furn_com_cauldron_02',
  'skaal village, the greathall': 'in_s_mainhall',
  'solstheim, tombs of skaalara': CHEST,
  'solstheim, castle karstaag, caverns of karstaag': 'bm_ic_stalag_06',
  [FORT]: 'terrain_rock_bm_05',
  [VILLAGE]: 'terrain_rock_bm_61',
  [LAKE]: 'terrain_rock_bm_70',
  [WOODS]: 'terrain_rock_bm_23',
  [DEN]: 'terrain_rock_bm_05',
};

const sick = async (S, c) => S.spells(await S.storedIs(c, () => true, 'its spells')).includes(DISEASE);

/** Tharsten's farewell starts the siege; his guard runs in with the alarm, or is spoken to. */
async function alarm(S, c) {
  // The answer is read half a second after the window opens: `info` is the last one heard, which may be a voice line of somebody near, or nothing yet. So the
  // written answers count, and where there is none he is spoken to once more (his line only sets SkaalAttack to 1). On 36aaf16f6, 24 December, 22:15, B's read otherwise.
  const WANT = '283812497113506022', heard = [];
  for (let i = 0; i < 2; i++) {
    const r = await talkTo(S.ctx, c, tharsten.npc, { side: S.key(c) === 'a' ? 0 : Math.PI });
    const said = [r.info, ...(r.responses ?? []).filter((x) => x?.type !== 'voice').map((x) => x.info)].map((x) => String(x ?? '')).filter(Boolean);
    heard.push(`info "${r.info ?? ''}", answers ${JSON.stringify(r.responses ?? null)}`);
    if (said.includes(WANT)) break;
    S.log(`   ${c.name} at Tharsten, try ${i + 1}: ${heard.at(-1)}`);
    const written = (r.responses ?? []).some((x) => x?.type !== 'voice');
    if (i || written) throw new Error(`${c.name}: Tharsten's greeting before the siege is not ${WANT}: ${heard.join(' | ')}`);
    await closeAll(c).catch(() => {});
    await S.ctx.sleep(1_000);
  }
  await goodbye(c).catch(() => {});
  if (!(await S.at(c, 'bm_skaalattack', 10, 30_000))) { S.log(`   (${GUARD} did not come to ${c.name} within 30 s; ${c.name} speaks to him)`); await talkTo(S.ctx, c, GUARD); }
  await closeAll(c).catch(() => {});
}

/** Rolf at 55. The stages between are hooked, so trackerScript is still at its first way: he walks to a stop 24 units over the edge of -22,23 and may speak by himself
 *  there. The page's list of people knows the own cell only (s2066): on 36aaf16f6, 24 December, 22:17, he idled on A's screen for 60 s, in the next cell. */
async function rolfAtLast(S, c) {
  const EDGE = -21 * 8192, there = () => S.at(c, 'bm_bearhunt1', 60, 1);
  let at = null, still = 0;
  for (const until = Date.now() + 60_000; still < 2 && Date.now() < until && !(await there()); await S.ctx.sleep(1_500)) {
    const p = await engineHas(c, rolf.npc).catch(() => null);
    still = p && at && Math.hypot(p.x - at.x, p.y - at.y) < 20 ? still + 1 : 0;
    at = p ?? at;
  }
  if (await there()) { S.log(`   Rolf spoke to ${c.name} by himself`); await closeAll(c).catch(() => {}); return; }
  assert.ok(at, `${c.name}'s engine does not have Rolf within 60 s, in their own cell or the next`);
  const east = at.x >= EDGE;
  S.log(`   Rolf stands at ${[at.x, at.y, at.z].map(Math.round).join(',')}, ${Math.round(Math.abs(at.x - EDGE))} units ${east ? 'east' : 'west'} of the edge; ${c.name} goes to him`);
  await c.cmd(`snapto:${Math.round(at.x + (east ? 90 : -90))},${Math.round(at.y)},${Math.round(at.z + 15)}`);
  await S.sees(c, rolf.npc, 20_000);
  await converse(S.ctx, c, rolf.npc, [{ greets: '2481581481971429807' }], { side: east ? 0 : Math.PI });
}

/** The potion, drunk by whoever has the disease. */
async function cure(S, c) {
  if (!(await sick(S, c))) { S.log(`   ${c.name} is not infected`); return; }
  await c.cmd(`use:${CURE}`);
  await S.storedIs(c, (d) => !S.spells(d).includes(DISEASE), `a cure of common disease takes "${DISEASE}" off`);
}

export const STEPS = [
  { by: 'a', friend: 'first', q: 'bm_morale', stage: 10, ...carius, talk: [['edgy', '2110454261754829984']] },
  { by: 'b', friend: 'first', q: 'bm_smugglers', stage: 10, ...carius, talk: [['weapons being smuggled', '14175157721824729733']] },
  { by: 'a', q: 'bm_smugglers', stage: 20, ...carius, talk: [['bit of help', '1231127201388311321']] },
  { by: 'b', q: 'bm_smugglers', stage: 35, npc: 'gaea artoria', cell: UPSTAIRS, at: [5286, 4306, 12791], talk: [['assist you', '484311056140511865'], [3, '250507164541925610']] },
  // Zeno's line asks who the comrade is: A did not choose.
  { by: 'a', q: 'bm_smugglers', stage: 65, npc: 'zeno faustus', cell: ARMORY, at: [-237, 519, -106], talk: [['weapons being smuggled', '3253516254219556980']] },
  { by: 'b', q: 'bm_smugglers', stage: 80, name: "the smugglers' caverns", cell: GANDRUNG, at: [3972, 5178, 14334], ms: LONG, run: (S, c) => S.guarded('the caverns', () => S.stand(c, { x: 3979, y: 5208, z: 14346 }, 200)) },
  { set: [['bm_smugglers', 93]], why: "Gualtierus's deal (s1743)" },
  { by: 'a', q: 'bm_smugglers', stage: 100, name: 'back at a burnt fort', cell: FORT, at: [-174937, 144676, 1050], ms: LONG },
  // He was sent away when Gaea was chosen; the fire brings him back for both.
  { by: 'b', friend: 'first', q: 'bm_cariusgone', stage: 10, ...saenus, talk: [['find the captain', '46301907810277546']] },
  { by: 'a', q: 'bm_cariusgone', stage: 25, ...saenus, talk: [['nord village', '31861149012312711138']], gets: [SKULL], hands: [SKULL] },
  { by: 'b', q: 'bm_cariusgone', stage: 100, ...tharsten, talk: [['attack on the imperial fort', '203221058216814080']] },
  { by: 'a', friend: 'first', q: 'bm_stones', stage: 10, ...tharsten, talk: [['your business here', '2053125750103547972']], takes: [SKULL] },
  { set: [['bm_stones', 80]], why: 'the six stones (s1747, s729)' },
  { by: 'b', q: 'bm_stones', stage: 100, ...tharsten, preBoth: [{ gvar: ['stones', -1], why: 'the six stones' }], talk: [['restore the power of the skaal', '32392142562214631127']], gets: [MACE], hands: [MACE] },
  { set: [['bm_draugr', 10]], why: 'the Test of Wisdom (s722) and what Tharsten says first' },
  { by: 'a', q: 'bm_draugr', stage: 20, ...tharsten, talk: [['prove your strength', '32258278733275029945']] },
  { set: [['bm_draugr', 85]], why: 'Aesliip under Lake Fjalding' },
  { by: 'b', q: 'bm_draugr', stage: 100, ...korstAtLake, talk: [['aesliip', '313774185293056124']] },
  { by: 'a', friend: 'first', q: 'bm_skaalattack', stage: 10, name: 'the alarm', cell: HALL, at: tharsten.at, run: alarm },
  { by: 'b', q: 'bm_skaalattack', stage: 20, name: 'the siege', cell: VILLAGE, at: [-159160, 211900, 3090], ms: LONG, dead: WOLVES, gvars: { skaalattack: 3 },
    run: async (S, c) => {
      await S.guarded('the siege', async () => {
        for (const w of WOLVES) await S.sees(c, w);
        await S.fell(c, WOLVES, { dmg: 900, done: () => S.at(c, 'bm_skaalattack', 20, 1) });
      });
    } },
  { by: 'a', q: 'bm_skaalattack', stage: 25, npc: 'engar ice-mane', cell: VILLAGE, at: [-158916, 211029, 2996], talk: [['greets', '22973296701317213466']] },
  { by: 'b', q: 'bm_skaalattack', stage: 30, name: 'the wolves in the Greathall', cell: HALL, at: [0, 150, -240], ms: LONG, dead: [HALL_WOLF, HALL_WOLF], gvars: { skaalattack: 4 }, locals: { 'korst wind-eye': { hasdisease: 1 } },
    run: async (S, c) => { await S.sees(c, HALL_WOLF); await S.fell(c, [HALL_WOLF], { dmg: 900, done: () => S.at(c, 'bm_skaalattack', 30, 1) }); },
    also: async (S, w) => { await S.storedIs(w, (d) => S.spells(d).includes(DISEASE), `whoever fells the last one is infected ("${DISEASE}", wereskaalScript)`).catch((e) => S.find(String(e.message))); } },
  { by: 'b', q: 'bm_skaalattack', stage: 50, ...korstOutside, talk: [['protect these people', '19432458115259792'], ['been infected', '605190083225324351']] },
  { by: 'b', friend: 'first', name: 'the cure', preBoth: [{ item: [CURE, 1], why: "Korst's advice" }], run: cure, locals: { 'korst wind-eye': { hasdisease: 0 } } },
  { by: 'b', friend: 'own', q: 'bm_skaalattack', stage: 100, ...korstOutside, talk: [['been infected', '18268146551167123180']] },
  { by: 'a', friend: 'first', q: 'bm_ceremony1', stage: 10, ...korstOutside, talk: [['ristaag', '212221359119662936']] },
  { by: 'b', q: 'bm_ceremony1', stage: 20, ...korstOutside, talk: [['totem of claw and fang', '3617189622590827468']] },
  { by: 'a', q: 'bm_ceremony1', stage: 30, name: 'the totem in its chest', cell: TOMB, at: [-60, -7180, -121], gets: [TOTEM],
    run: async (S, c) => {
      await S.guarded('the tomb', async () => {
        seam(S.ctx, c, `${CHEST}'s lock opened by Unlock (picking it is not played)`);
        await runLine(S.ctx, c, CHEST, 'Unlock');
        await S.ctx.sleep(2_000); // the cell poll reports the lock as theirs
        await takeFrom(S.ctx, c, CHEST, TOTEM);
      });
    } },
  { by: 'a', q: 'bm_ceremony1', stage: 100, ...korstOutside, talk: [['totem of claw and fang', '253583915584114124']], takes: [TOTEM] },
  { by: 'b', friend: 'first', q: 'bm_bearhunt1', stage: 15, ...korstOutside, talk: [['ristaag', '7585277012213828179']],
    // At noon he greets with a goodbye and nobody gets a word in (rolftime 0); in the first daylight after the night rolfScript ends the hunt (105).
    also: async (S) => { await Promise.all(S.both.map((c) => S.restTo(c, 21.5))); } },
  // One conversation: from 20 on his greeting is a goodbye again.
  { by: 'a', q: 'bm_bearhunt1', stage: 25, ...rolf, talk: [['ristaag', '26117263882304727628'], ['ensure our success', '33121380253777860']] },
  { set: [['bm_bearhunt1', 55]], why: "Sattir's and Grerid's deaths (trackerScript)" },
  { by: 'a', q: 'bm_bearhunt1', stage: 60, name: 'Rolf after both deaths', cell: rolf.cell, at: rolf.at, run: rolfAtLast },
  { by: 'b', q: 'bm_bearhunt1', stage: 75, name: 'the Spirit Bear', cell: DEN, at: [-171540, 189016, 950], ms: LONG, dead: [BEAR], gets: [HEART], run: (S, c) => S.kill(c, BEAR, { dmg: 900, item: HEART }) },
  { by: 'b', q: 'bm_bearhunt1', stage: 100, ...korstOutside, talk: [['ristaag', '402925034215549759']], takes: [HEART] },
  { by: 'a', friend: 'first', q: 'bm_frostgiant1', stage: 10, ...korstOutside, talk: [['ominous signs', '15628193861261426220']] },
  { by: 'b', q: 'bm_frostgiant1', stage: 30, ...korstOutside, talk: [['castle karstaag', '28183214392602821366']] },
  { by: 'a', q: 'bm_frostgiant1', stage: 40, name: 'into Castle Karstaag', cell: CAVERNS, at: [-8664, 7842, -2238], ms: LONG },
  { set: [['bm_frostgiant1', 75]], why: "Krish's own talk (a creature speaks)" },
  { by: 'b', q: 'bm_frostgiant1', stage: 85, name: 'Krish', cell: CAVERNS, at: [-8700, 3626, -1036], ms: LONG, dead: [KRISH],
    run: async (S, c) => { await S.stand([c, S.other(c)], { x: -8640, y: 3626, z: -1016 }); await Promise.all(S.both.map((x) => closeAll(x).catch(() => {}))); await S.kill(c, KRISH, { dmg: 900 }); } },
  { set: [['bm_frostgiant1', 90]], why: "Dulk's line (a creature speaks)" },
  { by: 'a', q: 'bm_frostgiant1', stage: 100, ...korstOutside, talk: [['death of the horkers', '33065093224215091']], gets: [SWORD], hands: [SWORD] },
  { by: 'b', friend: 'first', q: 'bm_wildhunt', stage: 10, ...korstOutside, talk: [['three signs', '141306367236213831']] },
];

export const SPEC = {
  tag: 'st7', start: CHAMBERS, peer: FORT, anchors: ANCHORS, steps: STEPS, tough: 8, skip: solSkip(FORT),
  quests: ['bm_smugglers', 'bm_cariusgone', 'bm_stones', 'bm_ceremony1', 'bm_draugr', 'bm_skaalattack', 'bm_bearhunt1', 'bm_frostgiant1', 'bm_wildhunt'],
  globals: ['artoriachosen', 'stones', 'SkaalAttack'],
  items: { both: [MACE, SWORD] }, spells: { both: ['bm_summonwolf', 'bm_summonbear'], neither: [DISEASE] },
  // They killed two wolves in the hall and lost Tharsten; for a newcomer he sits there and nothing has happened.
  stranger: { cell: HALL, stands: [tharsten.npc, GUARD], hidden: [HALL_WOLF] },
  what: 's2062 the first half of Bloodmoon by two friends',
  pass: "two friends served Fort Frostmoth, came back to it burnt, were taken in by the Skaal, fetched the totem, held the village against the werewolves, were cured, killed the Spirit Bear and Krish and heard the three signs; both hold everything after a relog; a stranger finds Tharsten in his hall",
};

export default (ctx) => playStory(ctx, SPEC);
