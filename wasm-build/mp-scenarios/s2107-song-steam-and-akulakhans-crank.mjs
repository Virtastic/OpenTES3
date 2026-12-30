// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2107: TWO ROOMS NOBODY HAD PLAYED WITH A FRIEND, script classes on, one verdict line a finding (_verdicts.mjs).
//   816  The Chamber of Song: A listens to the notes for a minute. Each of the three upper vents comes on and goes off
//        again (before: on for good after its first note). A then plays the first four notes on the lower pipes: BM_Earth 40.
//   817  Akulakhan's crank: A turns it, and both friends see the doors open and stand at the same angle. B reloads
//        while they are open; back in the room B sees them shut, as A does; the crank works again, for B.
//   186  The bridge: A is at the end of the story (C3_DestroyDagoth 20), falls into the lava, stands up elsewhere and comes
//        back: Akulakhan and the bridge lie in ruins for A, and the crank's doors are where B sees them.
// Dagoth Ur (Fight 100) would kill two new characters in seconds, and he is not what is asked here: A, who leads the party,
// goes in first and has him Disabled as a quest effect of their own; B follows once he is gone. Is he not, 817 and 186 are
// NOT JUDGED.
// MEANT TO TAKE UNDER TEN MINUTES (never timed); cut at 15, so that a loaded machine still judges all three. RETAIL DATA + managed peer + TEST_HOOKS (objpose: also publishes objOn since this
// scenario). Unrun at commit time. ONLY A RUN CAN TELL: that the pipes answer `activate:` from where A is put, and that
// the ruin's hold lines come at the return.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, STEP, partyUp, relog, scriptClassesEnv, waitClasses } from './_phase.mjs';
import { stageOf } from './_journey.mjs';
import { ARRIVAL, CELL, PREP_CELL, QUEST } from './_heart.mjs';
import { jump, runLine } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';
import { settledAfterRespawn } from './_probe.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;

export const SONG = 'Solstheim, Chamber of Song';
export const UPPER = ['act_bm_steam_04', 'act_bm_steam_05', 'act_bm_steam_06'];
/** stalresetScript's first half: large, medium, small, medium. */
export const NOTES = ['act_bm_pipe_02', 'act_bm_pipe_03', 'act_bm_pipe_01', 'act_bm_pipe_03'];
export const PIPES_AT = { x: 4440, y: 9640, z: 11640 };
export const CRANK = 'in_dwrv_crank_akula00', DOOR = 'akula_door00';
export const CRANK_AT = { x: -360, y: 1900, z: 1830 };
export const LAVA = { x: -1500, y: 300, z: -2950 };
export const UR = 'dagoth_ur_2';
export const SHUT = 1.57, OPEN_BY = 0.8, SAME = 0.1; // radians: Rotate Z -10 for 9 s turns it 90 degrees

/** Rows of {vent: on?} -> null when every vent was seen on, and off again after that; else which was not. */
export function wentOff(samples, vents = UPPER) {
  for (const v of vents) {
    const first = samples.findIndex((s) => s[v] === true);
    if (first < 0) return `${v} never came on in ${samples.length} looks`;
    if (!samples.slice(first).some((s) => s[v] === false)) return `${v} came on and never went off`;
  }
  return null;
}
/** The shorter way between two angles. */
export const apart = (p, q) => Math.abs(Math.atan2(Math.sin(p - q), Math.cos(p - q)));

async function look(c, record) {
  await c.eval("window.omw.state.objPose = null; window.omw.state.objOn = null; 'cleared'");
  await c.cmd(`objpose:${record}`);
  await c.waitFor('typeof window.omw.state.objPose === "string"', 10_000, `${c.name}: objpose ${record} answered`);
  const p = String(await c.eval('window.omw.state.objPose')).split('|');
  return { rotZ: p.length === 7 ? Number(p[3]) : NaN, on: String(await c.eval('window.omw.state.objOn')) === 'true' };
}
const angle = async (c) => (await look(c, DOOR)).rotZ;
const snap = async (ctx, c, at) => { await c.cmd(`snapto:${at.x},${at.y},${at.z}`); await ctx.sleep(1_500); };
const settled = (c) => c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
async function turned(ctx, c, why, ms = 20_000) {
  for (const end = Date.now() + ms; Date.now() < end; await ctx.sleep(500)) if (apart(await angle(c), SHUT) > OPEN_BY) return;
  assert.fail(`${c.name}: ${why}: the door did not open (${(await angle(c)).toFixed(2)})`);
}
async function shut(ctx, c, why, ms = 45_000) {
  for (const end = Date.now() + ms; Date.now() < end; await ctx.sleep(500)) if (apart(await angle(c), SHUT) < SAME) return;
  assert.fail(`${c.name}: ${why}: the door is not shut (${(await angle(c)).toFixed(2)})`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, {
    816: 'the steam of the Chamber of Song goes off after each note',
    817: 'Akulakhan\'s doors turn for both friends, and stand right after a reload',
    186: 'the ruin and the bridge are down for the one who fell and came back',
  });
  await v.play(async () => {
    const a = await ctx.launchClient('song-a', '', { ...BOOT, startCell: SONG });
    await settled(a);
    ctx.log(`A: ${await waitClasses(a)}`);

    // --- 816. A vent shows for 1.2 s in a round of 11 s, and a look at all three can take a second: five rounds of looks.
    // The player is within the 1024 u of the pipes that begin the quest.
    await v.beat([816], 'a minute of the notes', async () => {
      await a.cmd('quest:bm_earth:20');
      await snap(ctx, a, PIPES_AT);
      const seen = [];
      for (const end = Date.now() + 60_000; Date.now() < end;) {
        const row = {};
        for (const vent of UPPER) row[vent] = (await look(a, vent)).on;
        seen.push(row);
        await ctx.sleep(150);
      }
      ctx.log(`  ${seen.length} looks, on: ${UPPER.map((x) => `${x.slice(-2)} ${seen.filter((s) => s[x]).length}`).join(', ')}`);
      assert.equal(wentOff(seen), null, wentOff(seen) ?? '');
    });
    await v.beat([816], 'the first four notes', async () => {
      for (const pipe of NOTES) { await a.cmd(`activate:${pipe}`); await ctx.sleep(2_000); }
      const end = Date.now() + 15_000;
      while ((await stageOf(a, 'bm_earth')) < 40 && Date.now() < end) await ctx.sleep(500);
      assert.equal(await stageOf(a, 'bm_earth'), 40, 'BM_Earth after large, medium, small, medium');
    });

    // --- both into the chamber.
    let b = await v.need('the party', async () => {
      const c = await ctx.launchClient('song-b', '', { ...BOOT, startCell: PREP_CELL });
      await settled(c);
      await partyUp(ctx, a, [[c, 'song-b']]);
      return c;
    });
    await v.need('Dagoth Ur is out of the way', async () => {
      await jump(ctx, a, NOTES[0], CELL, ARRIVAL, 'first into the chamber');
      await runLine(ctx, a, UR, 'Disable');
      await a.waitFor(`!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(UR)}]`, 20_000, 'Dagoth Ur still stands before A');
      await jump(ctx, b, 'in_c_door_arched', CELL, ARRIVAL, 'after the friend');
    });

    // --- 817. B's page closes while the doors stand open (they open in 9 s, and shut again from 20 s on).
    await v.beat([817], 'A turns the crank, B reloads', async () => {
      await shut(ctx, a, 'before anybody touched it', 5_000);
      await snap(ctx, a, CRANK_AT);
      await a.cmd(`activate:${CRANK}`);
      await Promise.all([turned(ctx, a, 'A turned the crank'), turned(ctx, b, 'the friend turned the crank')]);
      await ctx.sleep(7_000); // they turn for 9 s and turned() is back about 4.6 s in: standing still now, open until 20 s
      const [za, zb] = [await angle(a), await angle(b)];
      assert.ok(apart(za, zb) < SAME, `they stand differently: A ${za.toFixed(2)}, B ${zb.toFixed(2)}`);
      b = await relog(ctx, b, 'song-b', { ...BOOT, startCell: CELL }, { puppets: false });
      await Promise.all([shut(ctx, a, 'half a minute later'), shut(ctx, b, 'after the reload')]);
    });
    await v.beat([817], 'the crank works for B', async () => {
      await snap(ctx, b, CRANK_AT);
      await b.cmd(`activate:${CRANK}`);
      await Promise.all([turned(ctx, b, 'B turned the crank'), turned(ctx, a, 'B turned the crank')]);
      await Promise.all([shut(ctx, b, 'by itself'), shut(ctx, a, 'by itself')]);
    });

    // --- 186. The fall, and the way back.
    await v.beat([186], 'A falls and comes back', async () => {
      await a.cmd(`quest:${QUEST}:20`);
      await ctx.sleep(2_000);
      await a.cmd(`snapto:${LAVA.x},${LAVA.y},${LAVA.z}`);
      await a.waitFor('JSON.parse(window.omw.state.deathWait||"{}").waiting === true', 90_000, 'A dies in the lava');
      await a.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(CELL)} && Number(window.omw.state.hp||"0") > 0`, 60_000, 'A stands up outside the chamber');
      await settledAfterRespawn(ctx, a);
      const here = String(await a.eval('window.omw.state.cell||""'));
      ctx.log(`  A stands up in "${here}"`);
      // The harness's respawn place is Seyda Neen (-2,-9): PositionCell needs a ref there to run on.
      await jump(ctx, a, 'ex_nord_door_01', CELL, ARRIVAL, 'back to the friend');
      for (const ruin of ['in_akulakhan00', 'in_dagoth_bridge00']) {
        const held = new RegExp(`\\[mp\\] stageanim held ${ruin} death1 completion=(?:1|0\\.9\\d*)`);
        for (const end = Date.now() + 40_000; !a.logMatches(held).length;) { assert.ok(Date.now() < end, `${ruin} stands whole again for A`); await ctx.sleep(1_000); }
      }
      const [za, zb] = [await angle(a), await angle(b)];
      assert.ok(apart(za, zb) < SAME, `the doors: A ${za.toFixed(2)}, B ${zb.toFixed(2)}`);
    });
    for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
  });
}
