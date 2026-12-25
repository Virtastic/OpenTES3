// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2127: YOUR OWN STRONGHOLD WHILE A FRIEND LEADS THE PARTY (finding 1285, OT3-2526). Two players.
// A has built Indarys Manor to the end (HR_Stronghold 300, Stronghold 6). B has no stronghold and leads the party.
//   1. Both stand on the site (-5,9), no party yet: A sees the first wall and the street door, B bare ground.
//   2. B invites A, and A follows B's world (phaseShift says "party"): without that the run judges nothing.
//   3. 1285: for 15 s A's wall and street door still stand, though B's client is there with its own scripts taking them down,
//      and B still sees none. Before the fix the leader's bare ground came over A's manor with the party.
//   4. 1285: A goes in, and B too (whoever is apart from the leader is back in their own world): the merchant A has hired (Ienas Nadus, there from Stronghold 2 on) stands in the hall.
//   5. 1285: A comes out again: the wall and the door are there (this is the state the server sends for the cell, not a
//      change it leaves out).
// The door: hook takes a disabled door as well, so walking in proves nothing about it. A wall or a door is judged by whether
// the engine SHOWS one (standing(): the mwscript: hook finds an enabled ref of the record or says "no ref of"), never by the
// value GetDisabled returns: a follower's script reads its own state there (finding 812), so that check would always pass.
// SEAMS (logged): the rank, the stage and the global by hook, the trips to the site and into the manor by Position and PositionCell.
// RETAIL DATA + managed peer + TEST_HOOKS + the scanner's tables. Needs the server build of 1285. Unrun at commit time.
import assert from 'node:assert/strict';
import { STEP } from './_journey.mjs';
import { RETAIL, partyUp, scriptClassesEnv } from './_phase.mjs';
import { scriptMove, seamRank } from './_contract.mjs';
import { settle, standing } from './_house.mjs';
import { globalByHook, jump, pair, stageByHook } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000; // some 8 min; the limit leaves room for slow boots, reaching it loses the verdict
export const serverEnv = scriptClassesEnv;

const START = { name: "Seyda Neen, Arrille's Tradehouse", via: 'arrille' };
const SITE = { cell: '-5,9', x: -34765, y: 78685, z: 1950 };
const HALL = { name: 'Indarys Manor', at: { x: 124, y: 7, z: -940 }, via: 'in_r_s_door_01' };
const GROUND = 'terrain_ashland_rock_11'; // near the site, there for B too
const WALL = 'ex_r_pcfort_01', DOOR = 'ex_r_pcfort_d_01', STAFF = 'ienas nadus';
const BUILT = 6;

const toSite = (ctx, c, via, dx) => scriptMove(ctx, c, via, `Player->Position ${SITE.x + dx} ${SITE.y} ${SITE.z} 0`, new RegExp(`^${SITE.cell}$`), 'to the building site');
/** `rec` stands, or does not, within a minute. */
const comes = async (ctx, c, rec, want) => assert.ok(await settle(ctx, c, rec, want), `${c.name}: ${rec} ${want ? 'does not stand' : 'stands'} after a minute`);
const follows = 'JSON.parse(window.omw.state.phaseShift||"{}").viewing === "party"';

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SITE.cell)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, { 1285: 'the owner kept their walls, their door and their people behind a leader who has no house' });
  await v.play(async () => {
    let a, b;
    await v.need('two players on the site, each in their own world', async () => {
      ({ a, b } = await pair(ctx, 'own', START.name));
      await seamRank(ctx, a, 'redoran', 5, 'the career is not played');
      await stageByHook(ctx, a, 'hr_stronghold', 300, 'the building is not played');
      await globalByHook(ctx, a, 'Stronghold', BUILT, 'the building is not played');
      await toSite(ctx, a, START.via, 0);
      await toSite(ctx, b, START.via, 60);
      for (const rec of [WALL, DOOR]) { await comes(ctx, a, rec, true); await comes(ctx, b, rec, false); }
      await ctx.sleep(15_000); // B's client reports over a hundred objects hidden here, 20 notes a second: the server must know B's bare ground first
    });
    await v.need('B leads and A follows', async () => {
      await partyUp(ctx, b, [[a, 'own-a']]);
      await a.waitFor(follows, STEP, "A does not follow B's world (phaseShift)");
    });
    await v.beat([1285], 'the walls and the door stay, on the site', async () => {
      for (const until = Date.now() + 15_000; Date.now() < until;) {
        for (const rec of [WALL, DOOR]) assert.equal(await standing(a, rec), true, `A's own ${rec} is gone`);
      }
      assert.equal(await standing(b, WALL), false, 'B, who leads and has no house, sees one');
    });
    await v.beat([1285], 'the people in the house', async () => {
      await jump(ctx, a, WALL, HALL.name, HALL.at, 'the step through the street door is not played');
      // Who is apart from the leader sees their own world again (phase.party_shift "apart"): B has to come in as well.
      await jump(ctx, b, GROUND, HALL.name, HALL.at, 'B has no door to go through');
      await a.waitFor(follows, STEP, "in the hall A does not follow B's world again");
      await comes(ctx, a, STAFF, true);
      await ctx.sleep(5_000);
      assert.equal(await standing(a, STAFF), true, `${STAFF} left the hall`);
      assert.ok(await a.eval(follows), 'A no longer follows B: this tells nothing');
    });
    await v.beat([1285], 'out again', async () => {
      await toSite(ctx, a, HALL.via, 0);
      await toSite(ctx, b, HALL.via, 60);
      await a.waitFor(follows, STEP, "back on the site A does not follow B's world");
      for (const rec of [WALL, DOOR]) await comes(ctx, a, rec, true);
      await ctx.sleep(5_000);
      for (const rec of [WALL, DOOR]) assert.equal(await standing(a, rec), true, `A's own ${rec} is gone after coming home`);
    });
    for (const c of [a, b]) { const errs = c.luaErrors(); assert.equal(errs.length, 0, `${c.name}: Lua errors:\n` + errs.join('\n')); }
  });
}
