// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s717: TRIBUNAL, THE WEATHER MACHINE OF BAMZ-AMSCHEND (THE KARSTANGZ-BCHARN) FOR TWO PLAYERS
// (OT3-646, beat "Bamz-Amschend's weather machine: ChangeWeather on Mournhold for everyone",
// OT3-343, OT3-414). The ticket files it under TR_Bamz; in Tribunal.esm the machine belongs to
// TR_ShowPower ("A Show of Power"):
//   - Almalexia's "ashstorms in mournhold" (INFO 16142421669897694): Journal 80 + the Dwemer
//     Coherer (misc_dwrv_weather);
//   - powerboxScript on act_dwe_powerbox00 (Bamz-Amschend, Skybreak Gallery): on activation with
//     the coherer, a Yes/No box; Yes: the coherer is taken, Journal 90, its local PowerOn 1;
//   - tr_weathlev1 on the three levers: with the box powered, a pull toggles the lever's local
//     state and sets the machine's crankReset; tr_weathmachine then reads the three states: lever
//     A up alone = ModRegion + ChangeWeather "Mournhold Region" 6 (ash storm), the story global
//     MournWeather 7 and Journal TR_ShowPower 95;
//   - Almalexia's "karstangz-bcharn" with MournWeather 7 (INFO 11288317631552513275): 100.
// The box's PowerOn and the levers' states are LOCALS OF SHARED OBJECTS: if one character's
// pull is the world's, the next character finds the box already powered (no box, no stage 90)
// and pulls lever A back DOWN (normal weather, no 95).
// What it proves:
//   1. A plays the machine for real: the coherer from Almalexia, the box (message box answered
//      Yes by its own button), lever A: 80 -> 90 -> 95, MournWeather 7, and A's weather overrides
//      hold the Mournhold ash storm (w:mournhold region=6). Almalexia's answer: 100.
//   2. B stands beside A at the box and the levers without the quest: B's journal, MournWeather
//      and weather overrides never move.
//   3. B plays the same beat to the same result (FINDINGS name a box already powered or a lever
//      already up).
//   4. Both relog: A's ash storm override is replayed at join; the stored records agree.
// THE HOOKS: quest: (TR_MazedBand 100 and TR_ShowPower 70: the end of the Mazed Band and of the
// cult investigation), setenabled: almalexia (the enable Gavas's "speak with her directly" does,
// s716 plays it), jump() (PositionCell into the gallery and back: the ruins are not walked),
// activate: (the hand on the box and the lever), the quest bot (bot:msgbox:0 presses Yes).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Mournhold Temple: High Chapel" is a valid ?start=
// cell; snapto: beside the box at z 12432 lands on the gallery floor; activate: reaches the
// nearest box and lever; the region id is "Mournhold Region" (the override key lowercases it).
// RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { realTables, standingExpr } from './_phase.mjs';
import { LONG, STEP, countOf, globalOf, srvMatching } from './_journey.mjs';
import { bot } from './_dialogue.mjs';
import { snapTo } from './_dayone.mjs';
import { MARKS, converse, findings, jumpFrom, pair, reaches, relogBoth, sameAs, seam, skipped, snapshotOf, stageByHook, stageNow, stageWithin, stored, storedGlobal, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;
const CHAPEL = 'Mournhold Temple: High Chapel', ALMA = { rec: 'almalexia', at: { x: 1, y: -51, z: -659 } };
const GALLERY = 'Bamz-Amschend, Skybreak Gallery';
const BOX = { rec: 'act_dwe_powerbox00', at: { x: 4224, y: 3456, z: 12432 } };
const LEVER_A = { rec: 'act_dwe_lever_a', at: { x: 4272, y: 4008, z: 12320 } };
const QUEST = 'tr_showpower', COHERER = 'misc_dwrv_weather', GLOBAL = 'mournweather';
const ASH = 'w:mournhold region=6';
const INFO = { coherer: '16142421669897694', done: '11288317631552513275' };
const WATCH = { quests: [QUEST], globals: [GLOBAL], actors: [] };
const skyHas = async (c, tag) => String(await c.eval('window.omw.state.weatherOverrides||""')).split(',').includes(tag);

async function machine(ctx, c, side, f) {
  await stageByHook(ctx, c, 'tr_mazedband', 100, 'the Mazed Band given to Almalexia (s716)');
  seam(ctx, c, "almalexia enabled by setenabled: (Gavas's \"speak with her directly\" result, played in s716)");
  await c.cmd(`setenabled:${ALMA.rec}:1`);
  // cd895b59 rerun (diag/s717.md): in B's turn a server ObjectEnabled false reached A and B ~140 ms
  // after B's enable, and the server tail of that run did not reach back to it. A timeout now
  // prints the server's phase / enable events and the peer's lines about Almalexia, so the next
  // run names the path (a peer report of almaScript's Disable written to the shared phase, or a
  // variant relay).
  await c.waitFor(standingExpr(ALMA.rec), LONG, `${c.name} does not see Almalexia after her enable`)
    .catch((e) => {
      const ev = srvMatching(ctx, /^(phase\.|world\.(base_self|enabled|startup))/).filter((x) => /almalexia|c:14405:/i.test(JSON.stringify(x)))
        .slice(-8).map((x) => JSON.stringify(x).slice(0, 260));
      const peer = String(ctx.serverLogTail(1e9)).split('\n').filter((l) => /simpeer\.output/.test(l) && /almalexia/i.test(l) && !/Follow on peer/.test(l))
        .slice(-8).map((l) => l.slice(0, 260));
      throw new Error(`${e.message.split('\n')[0]} | server phase/enable events on her: ${ev.join(' || ') || '(none)'} | peer lines about her: ${peer.join(' || ') || '(none)'} | ${c.logMatches(/almalexia.*(DISABLED|ENABLED)|mpTestSetEnabled: almalexia/).slice(-3).join(' | ')}`);
    });
  await stageByHook(ctx, c, QUEST, 70, 'the End of Times investigation');
  await converse(ctx, c, ALMA.rec, [{ topic: 'ashstorms in mournhold', expectInfo: INFO.coherer }], { side });
  await reaches(c, QUEST, 80, `Almalexia's request (INFO ${INFO.coherer})`);
  assert.equal(await countOf(c, COHERER), 1, `${c.name} did not get the Dwemer Coherer`);

  await jumpFrom(ctx, c, GALLERY, { x: BOX.at.x + 200, y: BOX.at.y, z: BOX.at.z }, 'the ruins of Bamz-Amschend');
  await snapTo(ctx, c, { x: BOX.at.x + 120, y: BOX.at.y + (side ? 80 : -80), z: BOX.at.z }, { cell: GALLERY, within: 400, what: 'at the junction box' });
  await c.cmd(`activate:${BOX.rec}`);
  let asked = null;
  for (const until = Date.now() + STEP; !asked && Date.now() < until;) {
    const r = await bot(c, 'msgbox', { allowFail: true });
    if (r.msgbox) asked = r; else await ctx.sleep(1_000);
  }
  if (!asked) f.add(`${c.name}: the junction box asked nothing (powerboxScript PowerOn already 1 on this engine? its local is per object)`);
  else await bot(c, 'msgbox:0', { what: 'Yes on the coherer box' });
  if (!(await stageWithin(c, QUEST, 90, STEP))) { f.add(`${c.name}: the junction box did not take the coherer (journal ${await stageNow(c, QUEST)}, coherers ${await countOf(c, COHERER)})`); return false; }

  await snapTo(ctx, c, { x: LEVER_A.at.x, y: LEVER_A.at.y - 120, z: LEVER_A.at.z }, { cell: GALLERY, within: 300, what: 'at lever A' });
  await c.cmd(`activate:${LEVER_A.rec}`);
  if (!(await stageWithin(c, QUEST, 95, LONG))) { f.add(`${c.name}: lever A did not raise the ash storm (journal ${await stageNow(c, QUEST)}, MournWeather ${await globalOf(c, GLOBAL)}): another character's pull left it up?`); return false; }
  assert.equal(Number(await globalOf(c, GLOBAL)), 7, `${c.name}: MournWeather is ${await globalOf(c, GLOBAL)} after the ash-storm setting`);
  await c.waitFor(`String(window.omw.state.weatherOverrides||"").split(",").indexOf(${JSON.stringify(ASH)}) >= 0`, STEP, `${c.name}: the machine's ChangeWeather is not in the weather overrides`)
    .catch(async (e) => f.add(`${e.message} ("${await c.eval('window.omw.state.weatherOverrides||""')}")`));

  await jumpFrom(ctx, c, CHAPEL, { x: ALMA.at.x + 150, y: ALMA.at.y, z: ALMA.at.z + 20 }, 'back to the High Chapel');
  await converse(ctx, c, ALMA.rec, [{ topic: 'karstangz-bcharn', expectInfo: INFO.done }], { side });
  await reaches(c, QUEST, 100, `Almalexia's thanks (INFO ${INFO.done})`);
  return true;
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'wm', CHAPEL);

  // --- 1-2. B goes down to the levers first, without the quest; A plays the machine.
  const b0 = await snapshotOf(b, WATCH);
  await jumpFrom(ctx, b, GALLERY, { x: LEVER_A.at.x - 150, y: LEVER_A.at.y - 200, z: LEVER_A.at.z }, 'B goes along to watch');
  assert.ok(await machine(ctx, a, 0, f), "A's run of the machine stopped (see the findings)");
  await ctx.sleep(8_000);
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', "A's machine made the ash storm"));
  if (await skyHas(b, ASH)) f.add("B's weather overrides hold A's Mournhold ash storm");

  // --- 3. B's own turn (B is in the gallery: back up to the chapel first).
  await jumpFrom(ctx, b, CHAPEL, { x: ALMA.at.x - 150, y: ALMA.at.y, z: ALMA.at.z + 20 }, 'B walks up to the chapel');
  await machine(ctx, b, Math.PI, f);

  // --- 4. relog: the override is replayed; the stored records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'wm', boot);
  await a.waitFor(`String(window.omw.state.weatherOverrides||"").split(",").indexOf(${JSON.stringify(ASH)}) >= 0`, LONG, "A's ash storm override was not replayed at join")
    .catch(async (e) => f.add(`${e.message} ("${await a.eval('window.omw.state.weatherOverrides||""')}")`));
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, QUEST), 100, `A's stored ${QUEST}: ${storedStage(sa, QUEST)}`);
  assert.equal(Number(storedGlobal(sa, GLOBAL)), 7, `A's stored MournWeather: ${storedGlobal(sa, GLOBAL)}`);
  if (storedStage(sb, QUEST) !== 100) f.add(`B's stored ${QUEST}: ${storedStage(sb, QUEST)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the weather machine for two players');
  ctx.log("PASS: each character powered the Karstangz-Bcharn and raised its own Mournhold ash storm; the other's sky and story never moved");
}
