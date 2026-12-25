// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2233: THE HOUSE AND THE ROOF OF A FRIEND (findings 2380 OT3-3360, 2381 OT3-3376, 2382 OT3-3400). Two players, one party, A leads.
// A has built Indarys Manor to the end (HR_Stronghold 300, Stronghold 6). B has no house and comes with a hired companion (Saenus Lusius).
//   1. Both stand in the yard (-5,9): B sees A's wall and street door.
//   2. VERDICT 2380  A goes in, B stays in the yard: for 15 s the wall and the door still stand for B. Without the mend they were gone 1.5 to 3.5 s
//      after A was in. NOT JUDGED when B did not follow A's world before.
//   3. A comes out. THE MEASURE: B is lifted DROP units straight up in the open yard (tpz:, which sets nobody down; Position and snapto: do, and such
//      a "fall" costs nothing) and falls: that costs health. If it costs less than HURTS, falls are not to be seen in this run and 2381 is NOT JUDGED.
//   4. B and the companion stand on the roof, where the hatch of Raram's House leads, for 14 s: a fall in the ten seconds after an arrival is free
//      by the same mend, so that time must be over.
//   5. A signs out. The house goes, B drops some 1,000 units.
//      VERDICT 2381  that fall costs B nothing, and a later one, DROP units again, costs what the measure did. (That the first fall SPENDS the grace
//      is roofgone2381.test.ts's; here the ten seconds may be over.) NOT JUDGED when the page never saw B between roof and ground: set down is not fallen.
//      VERDICT 2382  the companion, who came down with B, has the health he had. NOT JUDGED when he was not on the roof or did not come down. Whether he
//      fell or was set down the page cannot tell (his row is a second old): a PASS counts only because the build without the mend was red.
// Whether something stands is asked of the engine (standing(), _house.mjs), never of GetDisabled's value (s2127 says why).
// B's bars are the server's word (selfStats); the companion's are his holder's (actorProbe hp).
// SEAMS (logged): A's rank, stage and global by hook; health; every trip by Position or PositionCell, also up to the roof: the hatch and the street
// door are not played. REAL: the three talks that hire the companion, the invitation, the way A leaves (the page is closed).
// CONFIRMED BY THAT RUN: the simulator carries the companion up with B (they stand within 800 units, global.lua FOLLOW_RANGE) and
// finds him ground on the roof; the open yard is open up to the height of the roof.
// Script classes ON. RETAIL DATA with Bloodmoon + managed peer + TEST_HOOKS + phase tables. Needs the server of 2380 and 2381, the simulator of
// 2382; on a build without them all three are red. About 4 minutes.
// First run: 65b8c54f, which has none of the mends, 24 December 05:15 UTC: all three judged and red, as they should be (the wall gone 6 s after A went
// in; the roof 36 health, the measure 28, the next fall 29; the companion 19). So a PASS on a build with the mends says something.
import assert from 'node:assert/strict';
import { STEP, barsOf, poseOf, toughen } from './_journey.mjs';
import { BOOT, SCRIPT_CLASSES_RULES, partyUp, rowOf, waitClasses } from './_phase.mjs';
import { converse, scriptMove, seamRank } from './_contract.mjs';
import { settle, standing } from './_house.mjs';
import { SOL_ANCH, solSkip, tablesEnv } from './_solsplay.mjs';
import { globalByHook, jump, seam, stageByHook } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';
import { SMUG_A, START as FORT } from './s1743-frostmoth-smugglers-two-partners-two-players.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 16 * 60_000;

export const CLAIMS = {
  2380: "the leader is in, and the house and its door still stand for the friend in the yard",
  2381: 'the owner signs out, the roof goes from under the friend, that fall costs nothing, and a later one costs again',
  2382: 'the hired companion on that roof does not pay for the fall either',
};
const TAVERN = { name: "Seyda Neen, Arrille's Tradehouse", via: 'arrille' };
export const SITE = { cell: '-5,9', x: -34765, y: 78685, z: 1950 }; // s2127's yard
export const HALL = { name: 'Indarys Manor', at: { x: 124, y: 7, z: -940 }, via: 'in_r_s_door_01' };
/** Where the hatch of Raram's House (in_r_trapdoor_01) puts whoever takes it. */
export const ROOF = { x: -35894, y: 78466, z: 2850 };
export const WALL = 'ex_r_pcfort_01', DOOR = 'ex_r_pcfort_d_01', GROUND = 'terrain_ashland_rock_11', HIM = 'saenus lusius';
const HIRE = [10, 20, 30, 40].map((stage) => SMUG_A.find((s) => s.q === 'bm_smugglers' && s.stage === stage));
/** The mend's grace after an arrival or a change of worlds is 10 s. A drop of FELL is the roof; HURTS: what the measure must cost at least. */
export const GRACE_MS = 14_000, DROP = 900, FELL = 600, HURTS = 10, NOTHING = 2;
/** The heights the page showed, in order. A fall is seen between its top and its end; who is set down is up there and then down here. */
export function fallOf(zs) {
  const i = zs.reduce((m, z, k) => (z > zs[m] ? k : m), 0), top = zs[i], end = zs.at(-1);
  return { top, end, drop: zs.length ? top - end : 0, between: zs.slice(i).filter((z) => z < top - 100 && z > end + 100).length };
}

/** 2381 from three falls of about the same height: `measure`, `roof`, `next` = health lost; `between` = looks at B between roof and ground. */
export function judgeFalls({ measure, roof, next, between }) {
  if (measure < HURTS) return ['skip', `the measure cost only ${measure} health: falls are not to be seen in this run`];
  if (!(between > 0)) return ['skip', 'B was never seen between the roof and the ground: set down, not fallen'];
  if (roof > NOTHING) return ['bad', `the fall from the vanished roof cost ${roof} health (the same height in the open: ${measure})`];
  if (next < HURTS) return ['bad', `the fall after it cost only ${next} health (the measure: ${measure}): falling stays free`];
  if (next > 1.5 * measure) return ['skip', `the next fall cost ${next}, far more than the measure (${measure}): the roof's loss may have come late and be in it`];
  return ['ok', `the roof ${roof}, the measure before it ${measure}, the next fall ${next}`];
}
/** 2382 from the companion's rows (actorProbe) on the roof and after the fall. */
export function judgeHim(up, down) {
  if (!up || !(up.z > ROOF.z - FELL / 2)) return ['skip', `the companion was not on the roof (${up ? `height ${Math.round(up.z)}` : 'not on the screen'})`];
  if (!(up.hp > 0)) return ['skip', `his health on the roof is not known (${up.hp})`];
  if (!down) return ['skip', 'he is not on the screen after the fall'];
  if (down.dead) return ['bad', `the fall killed him (he had ${Math.round(up.hp)})`];
  if (!(up.z - down.z >= FELL)) return ['skip', `he did not fall (height ${Math.round(up.z)} -> ${Math.round(down.z)})`];
  const lost = Math.round((up.hp - down.hp) * 10) / 10;
  return lost > NOTHING ? ['bad', `the fall cost him ${lost} of ${Math.round(up.hp)} health`] : ['ok', `he fell ${Math.round(up.z - down.z)} units and lost ${lost}`];
}

const re = (cell) => new RegExp(`^${cell.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
const outside = (p) => `Player->Position ${p.x} ${p.y} ${p.z} 0`;
const follows = 'JSON.parse(window.omw.state.phaseShift||"{}").viewing === "party"';
const comes = async (ctx, c, rec, want) => assert.ok(await settle(ctx, c, rec, want), `${c.name}: ${rec} ${want ? 'does not stand' : 'stands'} after a minute`);

export default async function run(ctx) {
  if (solSkip(SITE.cell)(ctx)) return;
  const v = verdicts(ctx, CLAIMS), say = (n, [r, why]) => (r === 'ok' ? v.ok(n, why) : r === 'bad' ? v.fail(n, why) : v.skip(n, why));
  await v.play(async () => {
    let a, b, base;
    const toYard = async (c, via, dx) => { seam(ctx, c, 'to the yard by Position (the way is not played)'); await scriptMove(ctx, c, via, outside({ ...SITE, x: SITE.x + dx }), re(SITE.cell), 'to the yard'); };
    /** From now on the page keeps every height it shows of B. */
    const watch = () => b.eval(`(function(){var w=window;clearInterval(w.__zT);w.__zs=[];w.__zT=setInterval(function(){try{var p=JSON.parse(w.omw.state.pose||"null"),n=w.__zs.length;if(p&&n<3000&&w.__zs[n-1]!==p.z)w.__zs.push(p.z);}catch(e){}},40);return 1;})()`);
    /** B comes down FELL units or more and lies still; then the bars have stood still for 8 s (15 s at most, s147's time). null: nobody came down. */
    const landed = async (before, what) => {
      let f = null;
      for (const until = Date.now() + 30_000; Date.now() < until; await ctx.sleep(1_000)) {
        const zs = JSON.parse(await b.eval('JSON.stringify(window.__zs||[])')), now = fallOf(zs);
        if (now.drop >= FELL && f && Math.abs(f.end - now.end) < 2) break;
        f = now;
      }
      if (!f || f.drop < FELL) return null;
      let after = await barsOf(b);
      for (let still = Date.now(), t0 = still; Date.now() - still < 8_000 && Date.now() - t0 < 15_000; await ctx.sleep(500)) {
        const now = (await barsOf(b)) ?? after;
        if (now.c !== after.c) { after = now; still = Date.now(); }
      }
      const lost = Math.round((before.c - after.c) * 10) / 10;
      ctx.log(`FALL ${what}: from ${Math.round(f.top)} to ${Math.round(f.end)}, seen ${f.between} times in between, health ${before.c} -> ${after.c} of ${after.b}, lost ${lost}`);
      return { lost, between: f.between };
    };
    const fall = async (what) => {
      seam(ctx, b, `${what}: ${DROP} units straight up (tpz:), and down`);
      const before = await barsOf(b);
      await watch();
      await b.cmd(`tpz:${DROP}`);
      return await landed(before, what);
    };
    const heal = async () => { await b.cmd(`sethp:${base}`); await b.waitFor(`parseFloat(window.omw.state.selfStats||"0") >= ${base - 1}`, STEP, 'B is healthy again'); };

    await v.need('A has a house, B a companion', async () => {
      a = await ctx.launchClient('roof-a', '&tier=low', { ...BOOT, startCell: TAVERN.name });
      b = await ctx.launchClient('roof-b', '&tier=low', { ...BOOT, startCell: FORT });
      for (const c of [a, b]) { await c.waitFor('window.omw.state.journalSynced === "true"', 60_000, 'the journal is there'); await waitClasses(c); }
      await seamRank(ctx, a, 'redoran', 5, 'the career is not played');
      await stageByHook(ctx, a, 'hr_stronghold', 300, 'the building is not played');
      await globalByHook(ctx, a, 'Stronghold', 6, 'the building is not played');
      await b.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(FORT.toLowerCase())}`, 180_000, `B starts in ${FORT}`);
      base = await toughen(ctx, b, 2);
    });
    let room = FORT.toLowerCase();
    try { // without him 2382 is not judged; the rest does not need him
      for (const s of HIRE) {
        if (s.cell !== room) { await jump(ctx, b, SOL_ANCH[room], s.cell, { x: s.at[0] + 80, y: s.at[1], z: s.at[2] + 8 }, `to ${s.npc}`); room = s.cell; }
        await converse(ctx, b, s.npc, s.talk.map(([k, info]) => (typeof k === 'number' ? { choice: k, expectInfo: info } : { topic: k, expectInfo: info })));
      }
    } catch (e) { ctx.log(`  B has no companion: ${String(e?.message ?? e).split('\n')[0]}`); }
    await v.need('both in the yard, B sees the house', async () => {
      await toYard(a, TAVERN.via, 0);
      await toYard(b, SOL_ANCH[room], 60);
      await comes(ctx, a, DOOR, true);
      await comes(ctx, b, DOOR, false);
      await ctx.sleep(15_000); // the server hears of B's bare ground, 20 notes a second (s2127)
      await partyUp(ctx, a, [[b, 'roof-b']]);
      await b.waitFor(follows, STEP, "B does not follow A's world (phaseShift)");
      for (const rec of [WALL, DOOR]) await comes(ctx, b, rec, true);
    });

    await v.need('A goes in', () => jump(ctx, a, WALL, HALL.name, HALL.at, 'the step through the street door is not played'));
    await v.beat([2380], 'the house while A is in it', async () => {
      const t0 = Date.now(); // jump() has waited 3 s already
      while (Date.now() - t0 < 15_000) {
        for (const rec of [WALL, DOOR]) assert.equal(await standing(b, rec), true, `${rec} is gone for B ${Math.round((Date.now() - t0) / 1000) + 3} s after A went in`);
        await ctx.sleep(1_000);
      }
      assert.ok(await b.eval(follows), "B is back in their own world while the walls still stand: look at phase.party_shift");
    });

    await v.need('A is out again', async () => {
      seam(ctx, a, 'out of the hall by Position (the door is not played)');
      await scriptMove(ctx, a, HALL.via, outside(SITE), re(SITE.cell), 'out into the yard');
      await b.waitFor(follows, STEP, "in the yard B does not follow A's world again");
      await comes(ctx, b, WALL, true);
    });
    let measure = null, up = null, before = null;
    await v.need('the measure, and B on the roof', async () => {
      await ctx.sleep(GRACE_MS);
      measure = await fall('the measure');
      assert.ok(measure !== null, 'B did not fall in the open yard');
      await heal();
      seam(ctx, b, 'onto the roof by Position (the hatch is not played)');
      await scriptMove(ctx, b, GROUND, outside(ROOF), re(SITE.cell), 'onto the roof');
      await ctx.sleep(GRACE_MS);
      const p = await poseOf(b);
      assert.ok(p.z > ROOF.z - FELL / 2, `B does not stand on the roof (height ${Math.round(p.z)}, the hatch leads to ${ROOF.z})`);
      up = await rowOf(b, HIM);
      before = await barsOf(b);
      await watch();
      ctx.log(`ON THE ROOF: B at ${Math.round(p.z)}, ${before.c} of ${before.b}; the companion ${up ? `at ${Math.round(up.z)}, health ${up.hp}` : 'is not on the screen'}`);
    });
    seam(ctx, a, 'signs out: the page is closed');
    await a.close();
    const roof = await landed(before, 'the roof');
    if (roof === null) { v.skip(2381, 'the roof did not go within 30 s of the sign-out'); v.skip(2382, 'the roof did not go'); } else {
      say(2382, judgeHim(up, await rowOf(b, HIM)));
      const next = await fall('the next fall');
      say(2381, next === null ? ['skip', 'B did not fall a second time'] : judgeFalls({ measure: measure.lost, roof: roof.lost, between: roof.between, next: next.lost }));
    }
    const errs = b.luaErrors();
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.slice(0, 5).join('\n'));
  });
}
