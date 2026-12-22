// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2126: THE MAGES GUILD TAKES YOU BACK (finding 1280, OT3-2430). One player.
// No line of dialogue readmits a mage. The script expelledMG, on a ring (common_ring_01_mge) in each of the four halls,
// does: it keeps the day of the last visit (myDay), adds the days since then plus 2 to ExpMagesGuild at the next visit on
// another day, and above 30 it runs PCClearExpelled.
//   1. A, a member, is thrown out in the Fighters Guild and then walks into the hall: the ring notes the day (myDay = Day)
//      on its first frame there. Thrown out inside the hall, the day would be a change the game had seen from 0, and
//      the build before the fix files that as well: such a run tells nothing.
//   2. A stays 12 s (the game looks at the ring every 5 s), goes back and logs out in the Fighters Guild. After the login a
//      day passes (rest:24, A's own calendar).
//   3. A walks into the hall. 1280: the ring must still know the day of the last visit, count one day and take A back
//      (ExpMagesGuild 28 + 1 + 2 = 31, cleared to 0). Before the fix myDay was 0 after the login: the visit counted nothing.
//   4. The server's stored record says "not expelled" as well. (Finding 1281, the server doubting this pardon, cannot be
//      judged here: a harness server skips the faction check. server/test/factioncheck.test.ts has it.)
// The hall must be left before the login: a player who logs in inside it starts a new count there, with or without the fix.
// Script classes stay OFF, as players have them: the server has to name the ring's script as the player's own (OwnScripts,
// server/test/daykeepers1280.test.ts); with them on every client script is filed and that half is not tried.
// SEAMS (logged): the membership and the expulsion by hook, ExpMagesGuild 28 by gvar: (some ten visits), the trips by
// PositionCell, the day by rest:24. The hall, the ring's script and the count are the game's.
// RETAIL DATA + managed peer + TEST_HOOKS. Needs the engine bake AND the server build of 1280. Unrun at commit time.
import assert from 'node:assert/strict';
import { STEP, hasExpr, mirror, pick, relogFresh } from './_journey.mjs';
import { BOOT, RETAIL, scriptClassesEnv } from './_phase.mjs';
import { MARK, MARKS, globalByHook, jump, seam, stored } from './_trib.mjs';
import { localsOf } from './_mwread.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;
export const serverEnv = scriptClassesEnv;

const GUILD = 'mages guild', RING = 'common_ring_01_mge', COUNT = 'ExpMagesGuild';
const HALL = { name: 'Balmora, Guild of Mages', at: { x: -253, y: 8, z: 97 }, via: 'in_hlaalu_loaddoor_01' };
const AWAY = { name: 'Balmora, Guild of Fighters', at: { x: 321, y: 28, z: 150 }, via: 'in_hlaalu_door' };
const dayOf = async (c) => Number(JSON.parse(await c.eval('window.omw.state.gameTime||"{}"')).day);
/** The faction mirror's "rank|reputation|expelled", or null. */
const standing = async (c) => pick(await mirror(c, 'factions'), GUILD) ?? null;
const isOut = (want) => `Object.entries(JSON.parse(window.omw.state.factions||"{}")).some(([k, v]) => k.toLowerCase() === ${JSON.stringify(GUILD)} && String(v).endsWith("|${want}"))`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, { 1280: 'the guild remembered the last visit over a logout and took the player back' });
  await v.play(async () => {
    const boot = { ...BOOT, startCell: AWAY.name };
    let a = await ctx.launchClient('mge-a', '', boot);
    let day0;
    await v.need('a first visit to the hall, thrown out already', async () => {
      await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A: journal synced');
      await a.cmd(`gvar:${MARK}:${MARKS.a}`);
      await a.waitFor(hasExpr('globalVars', MARK, MARKS.a), STEP, 'A: marker global set');
      seam(ctx, a, 'a member, then thrown out, by the faction: and factionexpel: hooks');
      await a.cmd(`faction:${GUILD}:1`);
      await a.waitFor(isOut(false), STEP, 'A never joined the guild (factions mirror)');
      await a.cmd(`factionexpel:${GUILD}`);
      await a.waitFor(isOut(true), STEP, 'A was never expelled (factions mirror)');
      await jump(ctx, a, AWAY.via, HALL.name, HALL.at, 'the walk across Balmora is not played');
      day0 = await dayOf(a);
      let ring;
      for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(1_000)) {
        ring = await localsOf(a, RING);
        if (Number(ring.vars?.myday) === day0) break;
      }
      assert.equal(Number(ring?.vars?.myday), day0, `the ring did not note the day of this visit: ${JSON.stringify(ring)}`);
      ctx.log(`  the ring notes day ${day0}`);
      await ctx.sleep(12_000); // two looks of 5 s each, after the server's state of the cell: the ring's day is filed on the character
      await jump(ctx, a, HALL.via, AWAY.name, AWAY.at, 'the walk back is not played');
    });

    await v.need('a logout and a day away', async () => {
      a = await relogFresh(ctx, a, 'mge-a', boot);
      const at = String(await a.eval('window.omw.state.cell||""')).toLowerCase();
      assert.equal(at, AWAY.name.toLowerCase(), 'A must log in outside the hall, or this run can tell nothing');
      assert.ok(String(await standing(a)).endsWith('|true'), `A is not expelled after the login: ${await standing(a)}`);
      await globalByHook(ctx, a, COUNT, 28, 'some ten earlier visits');
      seam(ctx, a, 'a day passes by rest:24');
      await a.cmd('rest:24');
      for (const until = Date.now() + STEP; Date.now() < until && await dayOf(a) === day0;) await ctx.sleep(1_000);
      assert.notEqual(await dayOf(a), day0, "A's day did not move");
      await jump(ctx, a, AWAY.via, HALL.name, HALL.at, 'the second walk to the hall is not played');
    });

    await v.beat([1280], 'taken back on the visit a day later', async () => {
      await a.waitFor(isOut(false), STEP, 'A is still expelled after the visit').catch(async (e) => {
        throw new Error(`${e.message}: ring ${JSON.stringify((await localsOf(a, RING)).vars)}, ${COUNT} ${pick(await mirror(a, 'globalVars'), COUNT)}, day ${day0} -> ${await dayOf(a)}`);
      });
      let rec;
      for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(2_000)) {
        rec = pick((await stored(ctx, MARKS.a)).factions ?? {}, GUILD);
        if (rec && rec.expelled !== true) break;
      }
      assert.ok(rec && rec.expelled !== true && rec.rank === 1, `the stored record: ${JSON.stringify(rec)}`);
    });
    const errs = a.luaErrors();
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  });
}
