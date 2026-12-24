// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2063 (OT3-1063): THE HUNT OF HIRCINE PLAYED BY TWO FRIENDS IN A PARTY (what comes before is s2062).
//
// Each hears Korst's plan and is carried off out of their own sleep; Hircine speaks; the Outer Ring with its Hounds,
// Carius, a key for each from one chest; the Inner Ring, Heart-Fang killed by A and his ring for both, the key off his body
// for each; Karstaag; Hircine's question answered by both; his aspect killed by A, the prize and the last key for each off
// ONE BODY, which its own script takes away 1.5 s after a key left it; the last gate, each through it alone.
//
// SEAMS: the three signs (s2062), the Dark Brotherhood's ambushes switched off, Carius's walk to the gate (44 to 55).
import assert from 'node:assert/strict';
import { closeAll } from './_dialogue.mjs';
import { converse } from './_contract.mjs';
import { LONG, STEP, countOf, countUntil } from './_journey.mjs';
import { takeFrom } from './_daedric.mjs';
import { activateAnswer } from './_hookanswer.mjs';
import { pressBox, waitBox } from './_solstheim.mjs';
import { tablesEnv, solSkip } from './_solsplay.mjs';
import { STORY_RULES, playStory } from './_story.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

const HUT = "Skaal Village, Shaman's Hut", ENTRY = 'Solstheim, Mortrag Glacier: Entry', OUTER = 'Solstheim, Mortrag Glacier: Outer Ring', INNER = 'Solstheim, Mortrag Glacier: Inner Ring', HALL = "Solstheim, Mortrag Glacier: Huntsman's Hall";
const HUNT = 'bm_wildhunt', HOUND = 'bm_werewolf_maze1', FANG = 'tharsten heart-fang2', GIANT = 'bm_frost_giant', ASPECT = 'bm_hircine_straspect';
const RING = 'bm_ring_hircine', PRIZE = 'bm_amulstr1', KEY1 = 'key_hircine1', KEY2 = 'key_hircine2', KEY3 = 'key_hircine3', CHEST = 'com_chest_01_hircine';
const inCell = (c, cell, what) => c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(cell.toLowerCase())}`, LONG, `${c.name}: ${what}`);
const quiet = (S) => Promise.all(S.both.map((c) => closeAll(c).catch(() => {}))); // Carius and Heart-Fang speak first

export const ANCHORS = {
  "skaal village, shaman's hut": 'in_s_longhouse_small',
  'solstheim, mortrag glacier: entry': 'in_glaciercave_07',
  'solstheim, mortrag glacier: outer ring': 'in_maze01',
  'solstheim, mortrag glacier: inner ring': 'in_maze02',
  "solstheim, mortrag glacier: huntsman's hall": 'ex_dae_ruin_03',
};

/** Hour by hour until Hircine's wolves take the sleeper to the glacier (wildhuntStartScript). */
async function taken(S, c) {
  const there = (ms) => inCellWithin(c, ENTRY, ms);
  await S.guarded(`${c.name}'s last night in the village`, async () => {
    for (let n = 0; n < 12; n++) {
      await S.sleep(c, 1);
      if (Object.values(JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'))).some((r) => /^bm_werewolf_wildhunt/i.test(String(r))) || (await there(3_000))) break;
    }
    assert.ok(await there(90_000), `${c.name} slept and was not carried into the glacier (cell "${await S.cell(c)}")`);
  });
}
const inCellWithin = (c, cell, ms) => inCellMs(c, cell, ms).then(() => true, () => false);
const inCellMs = (c, cell, ms) => c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(cell.toLowerCase())}`, ms, 'cell');

/** `c` through one of the maze's gates: the hand on it, and the gate reads the key in the pack. */
const gate = (rec, cell) => async (S, c) => {
  await quiet(S);
  assert.ok(!(await activateAnswer(S.ctx, c, rec)).missed, `${c.name} finds no ${rec}`);
  await inCell(c, cell, `through ${rec} with the key`);
};
const hounds = async (S, c) => { await S.sees(c, HOUND); await S.fell(c, [HOUND], { dmg: 900, budgetMs: 240_000 }); await quiet(S); };
/** Hircine asks each friend on their own screen; Strength for both. */
async function answer(S, c) {
  assert.ok(await waitBox(S.ctx, c, { buttons: 3, ms: 150_000 }), `${c.name}: Hircine asked nothing (hircine2Script)`);
  await pressBox(c, 0);
}

export const STEPS = [
  { set: [[HUNT, 10], ['tr_dbattack', 50]], why: "Korst's three signs (s2062); no ambush in these nights" },
  { by: 'a', friend: 'own', q: HUNT, stage: 15, npc: 'korst wind-eye', cell: HUT, at: [0, -80, -216], talk: [["hunter's plan", '3071122502250459764']] },
  { by: 'b', friend: 'own', q: HUNT, stage: 20, name: 'carried off in their sleep', ms: LONG, run: taken },
  // His speech runs on each friend's own engine. No credit comes (25, the werewolf's night, lies between), and none is needed.
  { by: 'a', friend: 'first', q: HUNT, stage: 30, name: 'Hircine speaks', cell: ENTRY, at: [-70, -134, -117], ms: 240_000 },
  { by: 'b', friend: 'first', name: 'into the maze', run: async (S, c) => { await S.door(c, { x: -22, y: -1000, z: 30 }, /outer ring$/i, 'the Outer Ring'); } },
  { by: 'b', friend: 'free', name: 'the Hounds of the Outer Ring', cell: OUTER, at: [1524, 440, -200], dead: [HOUND], run: hounds },
  { by: 'a', q: HUNT, stage: 42, npc: 'falx carius2', cell: OUTER, at: [1285, 106, -302], talk: [['find our way', '1223925555317134583'], [1, '2476326893296078206']] },
  { by: 'b', q: HUNT, stage: 50, name: 'the first key, one for each', gets: [KEY1], alsoGets: [KEY1],
    run: async (S, c) => { await S.guarded('the way to the chest', () => S.stand([c, S.other(c)], { x: 252, y: -754, z: -281 })); await takeFrom(S.ctx, c, CHEST, KEY1); },
    also: (S, w, m) => takeFrom(S.ctx, m, CHEST, KEY1) },
  { by: 'a', friend: 'first', name: 'the first gate', run: gate('bm_mazegate_01', INNER) },
  // He speaks to each of them as they come in; his words are the stage.
  { by: 'b', q: HUNT, stage: 60, name: 'Heart-Fang speaks', cell: INNER, at: [780, -1536, -295], ms: STEP,
    run: async (S, c) => {
      if (await S.at(c, HUNT, 60, 45_000)) return;
      S.log(`   (Heart-Fang did not speak first to ${c.name})`);
      await quiet(S);
      await converse(S.ctx, c, FANG, [{ greets: '288091779322294097' }]);
    } },
  { by: 'b', friend: 'free', name: 'the Hounds of the Inner Ring', dead: [HOUND], run: hounds },
  { by: 'a', q: HUNT, stage: 69, name: 'Heart-Fang falls, his ring for each', dead: [FANG], ms: LONG, run: (S, c) => S.kill(c, FANG, { dmg: 900 }),
    also: async (S) => { for (const c of S.both) if ((await countUntil(S.ctx, c, RING, (n) => n >= 1, 20_000)) !== 1) S.find(`${c.name} holds no single ${RING} after Heart-Fang's death`); } },
  { by: 'b', q: HUNT, stage: 70, name: 'the second key, one for each', gets: [KEY2], alsoGets: [KEY2],
    run: (S, c) => takeFrom(S.ctx, c, FANG, KEY2), also: (S, w, m) => takeFrom(S.ctx, m, FANG, KEY2) },
  { by: 'a', friend: 'first', name: 'the second gate', run: gate('bm_mazegate_02', HALL) },
  { by: 'b', q: HUNT, stage: 82, name: 'Karstaag', cell: HALL, at: [-166, 4344, -1034], ms: LONG, dead: [GIANT],
    run: async (S, c) => { await S.guarded('Karstaag', async () => { await S.stand([c, S.other(c)], { x: -106, y: 4344, z: -1014 }); await S.kill(c, GIANT, { dmg: 900 }); }); } },
  { by: 'a', q: HUNT, stage: 85, name: "Hircine's last speech", ms: 150_000, run: (S, c) => S.stand([c, S.other(c)], { x: 330, y: 5616, z: -960 }, 300) },
  { by: 'b', q: HUNT, stage: 87, name: "Hircine's question", run: answer,
    also: async (S, w, m) => {
      await answer(S, m);
      for (const c of S.both) await S.sees(c, ASPECT, 120_000);
    } },
  { by: 'a', q: HUNT, stage: 92, name: "Hircine's strength, a prize and a key for each", dead: [ASPECT], ms: LONG, gets: [PRIZE, KEY3], alsoGets: [PRIZE, KEY3],
    // The server pays the key at the death, and aspect1Script takes the body away 1.5 s after the key is in the pack: on e3469d9b
    // (24 December) the prize went with it. So the pack is counted, however the prize comes, and no hook makes a missing one good.
    // A reaches for the body at once and B does not, and nobody may end with two: one paid and one from the body.
    noGive: [PRIZE],
    run: async (S, c) => {
      await S.kill(c, ASPECT, { dmg: 900, item: PRIZE });
      await c.eval('window.omw.state.lootTest = ""; 1');
      await c.cmd(`loot:${ASPECT}:${PRIZE}`);
      await c.waitFor('String(window.omw.state.lootTest||"").length > 0', 10_000, 'loot:').catch(() => {});
      S.log(`  ${c.name} reaches for the body at once: "${await c.eval('String(window.omw.state.lootTest||"no answer")')}"`);
    },
    also: async (S, w, m) => {
      for (const c of [w, m]) for (const it of [PRIZE, KEY3]) {
        const how = await takeFrom(S.ctx, c, ASPECT, it).catch((e) => `NOT HAD (${String(e?.message ?? e).split('\n')[0].slice(0, 160)})`);
        S.log(`  ${c.name}: ${it} ${how}`);
      }
      await S.ctx.sleep(5_000);
      for (const c of [w, m]) for (const it of [PRIZE, KEY3]) { const n = await countOf(c, it); S.log(`  VERDICT ${c.name} holds one ${it} after the aspect's death: ${n === 1 ? 'PASS' : `FAIL (${n})`}`); if (n !== 1) S.find(`${c.name} holds ${n} ${it} after the aspect's death (one expected)`); }
    } },
  { by: 'b', friend: 'own', q: HUNT, stage: 100, name: 'the last gate', ms: LONG,
    run: async (S, c) => {
      assert.ok(!(await activateAnswer(S.ctx, c, 'bm_mazegate_03')).missed, `${c.name} finds no bm_mazegate_03`);
      await c.waitFor('/^-25,26$/.test(String(window.omw.state.cell||""))', LONG, `${c.name}: out on the glacier`);
    } },
];

export const SPEC = {
  tag: 'st8', start: HUT, peer: '-26,26', anchors: ANCHORS, steps: STEPS, tough: 8, skip: solSkip('-26,26'),
  quests: [HUNT], globals: ['cariustalk'],
  items: { both: [PRIZE, KEY1, KEY2, KEY3], b: [RING] },
  // The hut: whoever comes near Karstaag has BM_WildHunt 80 from his own script.
  stranger: { cell: HUT, stands: ['korst wind-eye'] },
  what: "s2063 Hircine's Hunt by two friends",
  pass: "two friends were each carried off to the glacier, went through both rings with a key each, killed Heart-Fang, Karstaag and Hircine's aspect, and left with his prize by the last gate; both hold everything after a relog; a stranger finds Korst at home",
};

export default (ctx) => playStory(ctx, SPEC);
