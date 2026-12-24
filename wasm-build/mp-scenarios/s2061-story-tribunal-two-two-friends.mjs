// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2061 (OT3-1063): TRIBUNAL, SECOND HALF, PLAYED BY TWO FRIENDS IN A PARTY (the first half is s2060).
//
// The fight in Bamz-Amschend seen by A alone (B is credited across the stages nobody passed: finding 471); the King's
// champion after a real day's wait, beaten by the friend who did not take the challenge; the night in Barenziah's
// chambers; the weather machine: B powers it, A's own lever turns (finding 1002), both have the ash storm (1000), and B, who
// did not pull it, is thanked for it (1003); the blade; the Clockwork City, each by their own teleport; Sotha Sil found
// by A, Almalexia's speech for both, her death; HER BAND OFF HER BODY, ONE FOR EACH, AND THE WAY OUT WITH IT, which no
// scenario had played; Azura, on two pages that were reloaded after her death and had been in the courtyard before
// (finding 1410); Helseth's armour.
//
// SEAMS: a rest of 31 days at the start (the new world's calendar), the walks between cells, plain talk (set), the blade up to its flame (s1450), the way through the Clockwork
// City (s1556, s1577), Almalexia's enable in the chapel (s2060 plays it). A stranger finds the Dome without her.
import assert from 'node:assert/strict';
import { hitUntil } from './_phase.mjs';
import { LONG, STEP, barsOf, countOf, hasExpr, partySizeExpr, reloadPage } from './_journey.mjs';
import { closeAll } from './_dialogue.mjs';
import { takeFrom } from './_daedric.mjs';
import { activateAnswer } from './_hookanswer.mjs';
import { pressBox, waitBox } from './_solstheim.mjs';
import { STORY_RULES, playStory, seam, storyEnv } from './_story.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES;
export const serverEnv = storyEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 75 * 60_000;

const THRONE = 'Mournhold, Royal Palace Throne Room', CHAMBERS = "Mournhold, Royal Palace: Barenziah's Chambers", CHAPEL = 'Mournhold Temple: High Chapel';
const HEARTH = 'Bamz-Amschend, Hearthfire Hall', GALLERY = 'Bamz-Amschend, Skybreak Gallery', DOME = 'Sotha Sil, Dome of Sotha Sil', COURT = 'Mournhold, Temple Courtyard';
const KING = 'king hlaalu helseth', KARROD = 'karrod', WARRIOR = 'almalexia_warrior', BACK = 'mazed_band_end', DAGGER = 'glass dagger_symmachus_unique', COLLAR = "helseth's collar";
const FLAME = 'nerevarblade_01_flame', COHERER = 'misc_dwrv_weather', BOX = 'act_dwe_powerbox00', LEVER = 'act_dwe_lever_a', BODY = 'in_sotha_sil00';
const ASSASSINS = ['hels_assassin1', 'hels_assassin2', 'hels_assassin3'], ARMOUR = ['helsethguard_cuirass', 'helsethguard_boots', 'helsethguard_helmet'];
const ASH = 'w:mournhold region=6', CLEARING = 'w:mournhold region=1';
const king = { npc: KING, cell: THRONE, at: [2, -47, -92] }, almalexia = { npc: 'almalexia', cell: CHAPEL, at: [1, -51, -659] };
const inCell = (c, cell, what) => c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(cell.toLowerCase())}`, LONG, `${c.name}: ${what}`);
const sky = (c, tag, ms = STEP) => c.waitFor(`String(window.omw.state.weatherOverrides||"").split(",").indexOf(${JSON.stringify(tag)}) >= 0`, ms, 'sky').then(() => true, () => false);

export const ANCHORS = {
  'mournhold, royal palace throne room': 'in_mh_throne_room_01',
  "mournhold, royal palace: barenziah's chambers": 'in_mh_palace_room_01',
  'mournhold temple: high chapel': 'in_mh_temple_01',
  'bamz-amschend, hearthfire hall': 'in_dwe_slate00',
  'bamz-amschend, skybreak gallery': 'in_dwe_weathmach00_exp',
  'sotha sil, outer flooded halls': 'in_sotha_pre_load',
  'sotha sil, dome of sotha sil': 'in_sotha_pillars01',
  'mournhold, temple courtyard': 'ex_mh_wall_02',
};

/** A new world's clock starts 31 days before 16 Last Seed, the day DaysPassed counts from, and until then DaysPassed stays 1 (cellstore.ts emptyWorldM7State,
 *  world.lua daysPassedOf). KarrodMovement and barAssScript wait for DaysPassed to rise, so both friends first go past that day. The live world is far past it.
 *  (e3469d9b, 24 December, 13:52: a rest of 25 h and Karrod never came back.) */
async function calendarStarts(S) {
  for (const c of S.both) { seam(S.ctx, c, "a rest of 31 days: the new test world begins a month before the game's first day"); await c.cmd('rest:744'); }
  await S.ctx.sleep(6_000); // two requests each (720 h at most), and their answers
}

/** The day's wait: Karrod goes to the Winged Guar when they leave the room, and is back a day later (KarrodMovement, each their own). */
async function dayBefore(S, c) {
  await c.waitFor(hasExpr('globalVars', 'KarrodFightStart', 1), LONG, `${c.name}: Karrod leaves for the Winged Guar (KarrodFightStart 1)`);
  seam(S.ctx, c, 'a rest of 24 h, then 1 h');
  for (const h of [24, 1]) { await c.cmd(`rest:${h}`); await S.ctx.sleep(3_000); }
  await c.waitFor(hasExpr('globalVars', 'KarrodFightStart', 2), LONG, `${c.name}: Karrod is back in the throne room a day later (KarrodFightStart 2)`);
}

/** Karrod comes for them by the script's order; `c` beats him until he yields and speaks. */
async function duel(S, c) {
  await S.ready();
  const hp0 = (await barsOf(c))?.c;
  let came = false;
  for (const until = Date.now() + 90_000; !came && Date.now() < until; await S.ctx.sleep(1_500)) came = (await barsOf(c))?.c < hp0 - 5;
  S.log(`   Karrod ${came ? 'struck first' : 'did not strike within 90 s (the court may still be walking)'}`);
  await S.guarded(`${c.name}'s fight with ${KARROD}`, async () => {
    const done = '(function(){var g=JSON.parse(window.omw.state.globalVars||"{}");for(var k in g)if(k.toLowerCase()==="karrodbeaten"&&Number(g[k])>=1)return true;return window.omw.state.uiMode==="Dialogue";})()';
    assert.ok((await hitUntil(S.ctx, c, KARROD, done, { dmg: 60, budgetMs: 180_000 })) >= 0, `Karrod never yielded to ${c.name}`);
    await c.waitFor('window.omw.state.uiMode==="Dialogue"', STEP, 'x').catch(() => S.find(`Karrod yielded and never spoke to ${c.name}`));
  });
  await Promise.all(S.both.map((x) => closeAll(x).catch(() => {})));
  await c.waitFor(hasExpr('globalVars', 'KarrodBeaten', 2), STEP, `${c.name}: Karrod's words count the duel as won (KarrodBeaten 2)`);
}

/** Activates `rec` and answers its box with button 0. */
async function useBox(S, c, rec) {
  assert.ok(!(await activateAnswer(S.ctx, c, rec)).missed, `${c.name} finds no ${rec} to activate`);
  assert.ok(await waitBox(S.ctx, c, { ms: 20_000 }), `${rec} asked ${c.name} nothing`);
  await pressBox(c, 0);
}

/** Finding 1410: both pages start again between Almalexia's death and Azura, whom both have been near before. By then the
 *  server has her shown, and TribEnd only begins on a hidden Azura. Both, or the one's ending would be credited to the other. */
async function pagesAnew(S) {
  await S.ctx.sleep(6_000); // what the band and her death changed is on the server
  for (const c of S.both) {
    seam(S.ctx, c, 'the page is reloaded');
    await reloadPage(c);
    await c.waitFor(partySizeExpr(2), LONG, `${c.name} is back in the party after the reload`);
  }
}

/** Out of the Clockwork City with the band from her body: put on, "Mournhold", and Almalexia's own chapel. */
async function wayOut(S, c) {
  assert.equal(await countOf(c, BACK), 1, `${c.name} holds no single ${BACK}`);
  await c.cmd(`use:${BACK}`);
  assert.ok(await waitBox(S.ctx, c, { ms: 30_000 }), `${c.name} put on ${BACK} and it asked nothing (mazedbandEnd_Script, OnPCEquip)`);
  await pressBox(c, 1);
  await inCell(c, CHAPEL, 'the band takes them out of the Clockwork City');
}

export const STEPS = [
  { set: [['tr_dbattack', 100], ['tr_dbhunt', 110], ['tr_killgoblins', 100], ['tr_shrinedead', 100], ['tr_mazedband', 100], ['tr_mhattack', 100], ['tr_bamz', 12]], why: 'the first half (s2060) and the talk after the attack' },
  { by: 'a', friend: 'free', name: 'the calendar', run: calendarStarts },
  // B stays 570 units off: the watcher writes 50 within 200, so B's comes from A.
  { by: 'a', q: 'tr_bamz', stage: 50, name: 'the fight in the Hearthfire Hall', cell: HEARTH, at: [3012, 3759, 13376], ms: LONG,
    preBoth: [{ gvar: ['MournholdAttack', -1], why: 'the attack on Mournhold is over (s2060)' }],
    run: async (S, c) => { await S.guarded('the walk up to the machines', async () => { await S.stand(c, { x: 3682, y: 3791, z: 13316 }, 200); await S.at(c, 'tr_bamz', 50, LONG); }); } },
  { by: 'b', q: 'tr_bamz', stage: 100, npc: 'tienius delitian', cell: THRONE, at: [193, -38, -90], talk: [['investigate the disturbance', '13337227452428020193']] },
  { by: 'a', friend: 'own', q: 'tr_champion', stage: 20, ...king, talk: [['fight my champion', '110562582019886957']] },
  { by: 'a', friend: 'first', name: "the day's wait", cell: CHAMBERS, at: [738, -228, -128], run: dayBefore, gvars: { karrodfightstart: 2 } },
  { by: 'a', q: 'tr_champion', stage: 70, ...king, talk: [['fight my champion', '367250812126122308']] },
  { by: 'b', friend: 'free', name: 'the duel', run: duel, gvars: { karrodbeaten: 2 } },
  { by: 'b', q: 'tr_champion', stage: 80, ...king, talk: [['fight my champion', '14707155682221223996']], gets: [DAGGER], hands: [DAGGER] },
  { by: 'a', q: 'tr_champion', stage: 100, ...king, talk: [['learn more about the attacks', '13081256672324114807']] },
  { set: [['tr_assassins', 80]], why: 'the plot against Helseth (s1741)' },
  { by: 'a', q: 'tr_assassins', stage: 85, name: "the night in Barenziah's chambers", cell: CHAMBERS, at: [738, -228, -128], ms: LONG,
    run: async (S, c) => { await Promise.all(S.both.map((x) => S.restTo(x, 21))); await S.stand(c, { x: 430, y: -300, z: -100 }, 150); } },
  { by: 'b', q: 'tr_assassins', stage: 90, name: 'the three assassins', ms: LONG, dead: ASSASSINS, run: async (S, c) => { for (const r of ASSASSINS) await S.kill(c, r); } },
  { by: 'a', q: 'tr_assassins', stage: 100, ...king, talk: [['protect barenziah', '12089231192216013739']], gets: [COLLAR], hands: [COLLAR] },
  { set: [['tr_showpower', 70]], why: 'the End of Times and the ash storms (s1451)' },
  { by: 'a', q: 'tr_showpower', stage: 80, ...almalexia, preBoth: [{ cmd: 'setenabled:almalexia:1', why: "Gavas Drin's line (s2060)" }], talk: [['ashstorms in mournhold', '16142421669897694']], gets: [COHERER], hands: [COHERER] },
  { by: 'b', q: 'tr_showpower', stage: 90, name: 'the coherer in its box', cell: GALLERY, at: [4170, 3722, 12328], takes: [COHERER], locals: { [BOX]: { poweron: 1 } },
    run: async (S, c) => { await useBox(S, c, BOX); } },
  { by: 'a', q: 'tr_showpower', stage: 95, name: 'the lever of the one who did not power it', gvars: { mournweather: 7 },
    run: async (S, c) => { await S.stand(c, { x: 4250, y: 3800, z: 12335 }); assert.ok(!(await activateAnswer(S.ctx, c, LEVER)).missed, `${c.name} finds no ${LEVER}`); },
    also: async (S) => { for (const c of S.both) {
      if (!(await sky(c, ASH))) S.find(`${c.name} has no ash storm over Mournhold ("${await c.eval('window.omw.state.weatherOverrides||""')}")`);
      if (!(await c.waitFor(hasExpr('globalVars', 'MournWeather', 7), STEP, 'x').then(() => true, () => false))) S.find(`${c.name}'s MournWeather does not say ash storm`);
    } } },
  { by: 'b', q: 'tr_showpower', stage: 100, ...almalexia, talk: [['karstangz-bcharn', '11288317631552513275']] },
  { set: [['tr_blade', 80]], why: 'the blade up to its flame (s1450)' },
  { by: 'a', q: 'tr_blade', stage: 100, ...almalexia, preBoth: [{ item: [FLAME, 1], why: 'reforged and lit (s1450)' }], talk: [['forge the blade', '21502324831334826970']] },
  { by: 'a', friend: 'free', name: 'a walk through the Temple Courtyard, where Azura will stand', cell: COURT, at: [-90, -2060, 425], run: (S) => S.ctx.sleep(6_000) },
  { by: 'a', friend: 'own', q: 'tr_sothasil', stage: 20, ...almalexia, talk: [['must be stopped', '320352193233691170'], [1, '5011294721301725275']],
    also: async (S) => { for (const c of S.both) await inCell(c, 'Sotha Sil, Outer Flooded Halls', 'Almalexia sends them to the Clockwork City (SothaSilTeleport)'); } },
  { by: 'a', q: 'tr_sothasil', stage: 50, name: 'Sotha Sil is found', cell: DOME, at: [3782, 4095, 12304], locals: { [BODY]: { state: 1 } }, run: async (S, c) => { await useBox(S, c, BODY); } },
  // Each friend's own copy of her speech, side by side; 4 minutes for it.
  { by: 'b', q: 'tr_sothasil', stage: 70, name: "Almalexia's speech", ms: STEP,
    run: async (S, c) => {
      await S.guarded("Almalexia's speech", async () => {
        await S.stand([c, S.other(c)], { x: 4096, y: 3440, z: 12304 }, 200);
        for (const x of S.both) await S.sees(x, WARRIOR);
        await S.at(c, 'tr_sothasil', 70, 240_000);
        for (const x of S.both) await S.at(x, 'tr_sothasil', 70, 60_000);
      });
    } },
  { by: 'a', q: 'tr_sothasil', stage: 100, name: 'the end of Almalexia, her band for each', gets: [BACK], dead: [WARRIOR], ms: LONG, run: (S, c) => S.kill(c, WARRIOR, { dmg: 1000, item: BACK }),
    alsoGets: [BACK], also: async (S, w, m) => {
      await takeFrom(S.ctx, m, WARRIOR, BACK);
      for (const c of S.both) if (!(await sky(c, CLEARING))) S.find(`${c.name}'s sky over Mournhold does not clear after her death`);
    } },
  { by: 'b', friend: 'first', name: 'the way out', run: wayOut },
  { by: 'a', friend: 'free', name: 'both pages start again', run: pagesAnew },
  { by: 'a', q: 'tr_sothasil', stage: 110, name: 'Azura', cell: COURT, at: [-90, -2060, 425], ms: 180_000 },
  { by: 'b', q: 'tr_champion', stage: 110, ...king, talk: [['learn more about the attacks', '254703156420208724']], gets: ARMOUR, hands: ARMOUR },
];

export const SPEC = {
  tag: 'st6', start: THRONE, peer: THRONE, anchors: ANCHORS, steps: STEPS, tough: 8,
  quests: ['tr_bamz', 'tr_champion', 'tr_assassins', 'tr_showpower', 'tr_blade', 'tr_sothasil'],
  globals: ['KarrodFightStart', 'KarrodBeaten', 'HelsAssDead', 'MournWeather'],
  items: { both: [DAGGER, COLLAR, FLAME, BACK, ...ARMOUR] },
  stranger: { cell: DOME, hidden: [WARRIOR] },
  what: 's2061 the second half of Tribunal by two friends',
  pass: "two friends reported Bamz-Amschend, beat the King's champion after a day's wait, fought off the night's assassins, made one ash storm for both, went to the Clockwork City, found Sotha Sil, heard Almalexia out and killed her, left with her band and met Azura; both hold everything after a relog; a stranger finds the Dome without her",
};

export default (ctx) => playStory(ctx, SPEC);
