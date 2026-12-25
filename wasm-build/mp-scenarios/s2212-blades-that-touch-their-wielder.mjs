// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2212: BLADES THAT DO SOMETHING TO THEIR WIELDER (findings 1892, 1893 and 1896; OT3-2985, OT3-2990, OT3-2995). None was ever
// seen in a run. One player in Addamasartus, against the smuggler by the door (Fight 90: everybody's body, struck in the engine).
//   1896: the Mace of Molag Bal takes 1 to 15 Strength for 30 s. The player's own sheet must show it, and give it back.
//   1893: the Staff of the Silver Dawn blinds its wielder (5 to 75, 5 s) at each blow that lands. The page shows one light for each of
//         them and none for a miss.
//   1892: there is never more than one such blindness on the player. Before, the page's own swing put a second one there.
// The blows are quick taps (400 ms): the mace strikes with 3 to 30 and must not kill at the first one.
// NOT JUDGED: 1896 when no blow of the mace landed or the smuggler died of it; 1892 and 1893 when no blow of the staff landed; 1893's
// other half when there was no miss (its line says so).
// HOOKS: give:, setskill:, attrof:, actives, sethp:. ASSUMPTION ONLY A REAL RUN CAN CONFIRM: the smuggler lives long enough for both
// weapons; if not, the staff goes on with the next one in the cave. Retail data + managed peer (18a703bd7 or later, and the page of this
// commit, which counts the lights in window.omw.state.selfLanded). One client, about 7 minutes, estimated. Unrun at commit time.
import assert from 'node:assert/strict';
import { give } from './_journey.mjs';
import { heldByPeer, raisePool } from './_dayone.mjs';
import { parseBlow } from './_hitroll.mjs';
import { BOOT, RETAIL, STEP, srvEvents } from './_phase.mjs';
import { focus, probeOf, swingUntil } from './_realfight.mjs';
import { verdicts } from './_verdicts.mjs';
import { keepAlive } from './s654-arrest-files-stolen-goods.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 14 * 60_000;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const CAVE = 'Addamasartus';
export const FOES = ['tanisie verethi', 'mulvisie othril', 'melar baram'];
export const MACE = 'mace of molag bal_unique', STAFF = 'silver_staff_dawn_uniq';
export const SKILL = 40; // some blows land and some miss
const TAP_MS = 400, HITS = 4, MISSES = 2;
/** Two blows this close may be told in one report of the simulator (it looks once a second). */
export const BEAT_MS = 1_300;

/** Finding 1893: `hits` = the times of the blows that landed (ms), `misses` = how many did not, `lights` = the blindnesses shown. */
export function judgeLights({ hits, misses, lights }) {
  if (!hits.length) return { judged: false, why: 'no blow of the staff landed' };
  const least = hits.filter((t, i) => i === 0 || t - hits[i - 1] > BEAT_MS).length;
  const said = `${lights} light(s) for ${hits.length} blow(s) that landed and ${misses} that missed`;
  return { judged: true, pass: lights >= least && lights <= hits.length, why: said + (misses ? '' : ' (no miss: that half is not judged)') };
}
/** Finding 1892: the most blindnesses of the staff that ran on the player at once. */
export function judgeOnce({ hits, most }) {
  if (!hits.length) return { judged: false, why: 'no blow of the staff landed' };
  if (!most) return { judged: false, why: 'the staff\'s spell was never seen on the player' };
  return { judged: true, pass: most === 1, why: `at most ${most} at once` };
}
/** Finding 1896: Strength before, at its highest after a blow of the mace landed, and at the end. */
export function judgeStrength({ hits, before, top, after, foeLived }) {
  if (!hits) return { judged: false, why: 'no blow of the mace landed' };
  if (top <= before && !foeLived) return { judged: false, why: 'the smuggler died of the blow: nothing left to take from' };
  if (top <= before) return { judged: true, pass: false, why: `Strength stayed ${before} after ${hits} blow(s)` };
  return { judged: true, pass: top - before <= 15 * hits && after === before, why: `Strength ${before} -> ${top} -> ${after} (${hits} blow(s))` };
}

/** The player's blows at one of `FOES` since `t0`: [{ at, success }]. */
export function blowsIn(events, t0) {
  return events.filter((e) => Date.parse(e.ts) >= t0).map((e) => ({ at: Date.parse(e.ts), blow: parseBlow(e.text) }))
    .filter((e) => e.blow && FOES.includes(e.blow.victim)).map((e) => ({ at: e.at, success: e.blow.success }));
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-1,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, {
    1896: 'the Strength a mace takes reaches the player who swung it, and goes again',
    1893: 'one light on the wielder for each blow that lands, none for a miss',
    1892: 'what the staff does to its wielder is there once',
  });
  const say = (n, r) => (!r.judged ? v.skip(n, r.why) : r.pass ? v.ok(n, r.why) : v.fail(n, r.why));
  await v.play(async () => {
    const c = await ctx.launchClient('blades', '', { ...BOOT, startCell: CAVE });
    await heldByPeer(c, CAVE, 300_000);
    await c.dismissTour(3_000).catch(() => {});
    const stop = keepAlive(ctx, c);
    try {
      await raisePool(c, 200);
      await focus(c);
      await v.need('the weapons', async () => {
        await give(ctx, c, MACE); await give(ctx, c, STAFF);
        await c.cmd(`setskill:bluntweapon:${SKILL}`);
        await ctx.sleep(6_000); // the inventory reaches the avatar
      });
      const strength = async () => {
        await c.cmd('attrof:strength'); await ctx.sleep(250);
        const [base, damage, mod] = String(await c.eval('String(window.omw.state.attrOf||"")')).split('/').map(Number);
        assert.ok(Number.isFinite(base - damage + mod), 'attrof:strength did not answer');
        return base - damage + mod;
      };
      const foe = async () => { for (const f of FOES) { const r = await probeOf(c, f); if (r && !r.dead) return { ...r, rec: f }; } return null; };
      const arm = async (weapon) => {
        await c.cmd(`equip:${weapon}:16`);
        await c.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(weapon)}) >= 0`, 15_000, `${weapon} is in hand`);
        await c.cmd('stance:weapon');
        await c.waitFor('window.omw.state.stance === "weapon"', 10_000, 'the weapon is drawn');
        await ctx.sleep(3_000); // the avatar takes it up
      };
      const since = (t0) => blowsIn(srvEvents(ctx, 'simpeer.output', 2_000_000), t0);
      await c.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}");return ${JSON.stringify(FOES)}.some(function(f){return r[f]&&!r[f].dead;});})()`, STEP * 4, 'a smuggler in sight');

      // --- 1896: the mace, one blow.
      const before = await strength();
      await arm(MACE);
      let t0 = Date.now();
      const mark = await foe();
      await swingUntil(ctx, c, foe, async () => since(t0).some((b) => b.success), { holdMs: TAP_MS, budgetMs: 120_000 });
      await c.cmd('stance:none');
      let top = before;
      for (const until = Date.now() + 8_000; Date.now() < until; await ctx.sleep(500)) top = Math.max(top, await strength());
      const lived = !!mark && !(await probeOf(c, mark.rec))?.dead;
      const maceHits = since(t0).filter((b) => b.success).length;
      let after = await strength();
      for (const until = Date.now() + 45_000; Date.now() < until && after !== before; await ctx.sleep(1_000)) after = await strength();
      say(1896, judgeStrength({ hits: maceHits, before, top, after, foeLived: lived }));

      // --- 1893 and 1892: the staff.
      await arm(STAFF);
      const lit = async () => JSON.parse(String(await c.eval('window.omw.state.selfLanded||"{}"'))).blind ?? 0;
      const lights0 = await lit();
      let most = 0;
      const look = async () => {
        await c.cmd('actives');
        const ids = JSON.stringify(await c.eval('window.omw.state.actives||""')).toLowerCase();
        most = Math.max(most, ids.split(STAFF).length - 1, ids.split('silverdawn_en_uniq').length - 1);
      };
      t0 = Date.now();
      await swingUntil(ctx, c, foe, async () => {
        await look();
        const b = since(t0);
        return b.filter((x) => x.success).length >= HITS && b.filter((x) => !x.success).length >= MISSES;
      }, { holdMs: TAP_MS, budgetMs: 180_000 });
      for (let i = 0; i < 6; i++) { await look(); await ctx.sleep(500); } // the last report
      const blows = since(t0), hits = blows.filter((b) => b.success).map((b) => b.at);
      const lights = (await lit()) - lights0;
      ctx.log(`the staff: ${blows.length} blows, ${hits.length} landed; ${lights} lights; at most ${most} of its spells at once`);
      say(1893, judgeLights({ hits, misses: blows.length - hits.length, lights }));
      say(1892, judgeOnce({ hits, most }));
      assert.deepEqual(c.luaErrors(), [], 'no Lua error along the way');
    } finally {
      const kept = await stop(); if (kept) ctx.log(kept);
    }
  });
}
