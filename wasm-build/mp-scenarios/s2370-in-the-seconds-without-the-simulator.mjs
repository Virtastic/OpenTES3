// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2370: WHAT A PLAYER DOES IN THE SECONDS WITHOUT THE SIMULATOR (findings 2138, 2139, 2140; OT3-3263, OT3-3266, OT3-3267). Two friends in Arrille's Tradehouse; the simulator is killed like a crash,
// twice, and comes back each time (some 5 to 20 s). One verdict line for each:
//   2138  A calls up a scamp in the gap. When the simulator is back, both see one and the same scamp, as long as the spell lasts. OLD BUILD: A's page made one of its own: it stands there as a statue
//         beside the simulator's, or alone, and B never sees it.
//   2139  A throws harmful magic at Raflod in the gap: he is not hurt by it, on A's screen as little as anywhere. OLD BUILD: he loses health, and can die, on A's page alone. Judged only when the same
//         magic does hurt him once the simulator is back (the control; it comes last).
//   2140  A quest script's "attack the player" is said in the second gap: when the simulator is back, Hrisskar attacks A. OLD BUILD: forgotten.
// NOT JUDGED: whatever came too late for the gap, or a scamp whose time was over before the simulator was back.
// THE MENDS ARE ON ot3-jan-walk: until they are in this tree the run is a SKIP, and S2370_ONLY=2138,2139,2140 plays them all the same.
// NOT PLAYED: wild creatures, a disturbed sleep, a weapon's blow at somebody in the next room, "be calm" and walks (simorders2001.test.ts, hurtelsewhere1467.test.ts, the Lua runner "finding 2138").
// SEAMS (logged): the crash (kill -9), the spells by the hooks (the scamp with the use key), the script's line by mwscriptas:, the places.
// RETAIL DATA, managed peer, TEST_HOOKS. Two clients, about 9 minutes. Unrun at commit time. Pinned by server/test/s2370plan.test.ts.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, probeAll, rowOf, standingExpr } from './_phase.mjs';
import { LONG, STEP, toughen } from './_journey.mjs';
import { holderOf, restartPeer } from './_peerdown.mjs';
import { snapTo } from './_dayone.mjs';
import { SUMMON_SCAMP, prepareCast } from './_spell.mjs';
import { seam } from './_trib.mjs';
import { Unjudged, hurtWithin, inTree, leftOut, tablesEnv, until, wantedOf } from './_parts.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 22 * 60_000;
export const CLAIMS = {
  2138: 'a creature called up while the simulator was away is the one everybody sees',
  2139: 'magic thrown while the simulator was away hurts nobody on one screen alone',
  2140: 'a fight a script ordered while the simulator was away begins when it is back',
};
export const NEEDS = {
  2138: ['openmw/files/data/scripts/mp/avatars.lua', 'local function peerRulesTick()'],
  2139: ['openmw/apps/openmw/mwmp/puppets.cpp', 'const bool puppet = isPuppet(target.getCellRef().getRefNum());'],
  2140: ['openmw/apps/openmw/mwmp/puppets.cpp', 'bool isSimulators(const MWWorld::Ptr& actor)'],
};
export const { ORDER, EXTRA } = inTree([2138, 2139, 2140], NEEDS);
export const CELL = "Seyda Neen, Arrille's Tradehouse", STRUCK = 'raflod the braggart', FIGHTER = 'hrisskar flat-foot', SCRIPT = 'matchmakefons';
/** Summon Scamp lasts 60 s; less than this must have gone since the cast for its scamp to be looked for. */
export const SPELL_MS = 45_000, FIGHTS_MS = 60_000;

/** The living scamps on a screen, from its probe. */
export const scamps = (probe) => Object.entries(probe).filter(([k, r]) => /^scamp/i.test(k) && r && r.dead !== true).reduce((n, [, r]) => n + (Number(r.n) || 1), 0);
/** null = one scamp for both; [is it a verdict?, why]. `ms`: since the cast. */
export function judgeScamps({ a, b, ms }) {
  if (a === 1 && b === 1) return null;
  const why = `A sees ${a} scamp(s), B ${b}, ${Math.round(ms / 1000)} s after the cast`;
  return [a > b || ms < SPELL_MS, why];
}
/** The same for the magic: health before, at the end of the gap, and by how much the control hurt him. */
export function judgeMagic({ before, gap, control }) {
  if (gap < before - 0.5) return [true, `his health fell from ${before} to ${gap} on A's page while nobody simulated him`];
  return control > 0.5 ? null : [false, 'the same magic did not hurt him with the simulator there either'];
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const only = process.env.S2370_ONLY, wanted = wantedOf(only, ORDER, EXTRA);
  if (!only) leftOut(ctx, EXTRA, NEEDS);
  if (!wanted.length) return;
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, Object.fromEntries(wanted.map((n) => [n, CLAIMS[n]]))), on = (n) => wanted.includes(n), short = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 300);
  const say = (n, wrong, good) => { if (!wrong) v.ok(n, good); else if (wrong[0]) v.fail(n, wrong[1]); else v.skip(n, wrong[1]); };
  await v.play(async () => {
    const [a, b] = await v.need('two friends in the tradehouse', async () => {
      const cs = await Promise.all(['a', 'b'].map((x) => ctx.launchClient(`gap-${x}`, '', { ...BOOT, startCell: CELL })));
      for (const c of cs) for (const rec of [STRUCK, FIGHTER]) await c.waitFor(standingExpr(rec), 180_000, `${c.name} sees ${rec}`);
      await toughen(ctx, cs[0], 2);
      return cs;
    });
    /** The simulator is killed; `act` happens once A's page knows that nobody simulates the room; true when it was over before somebody did. */
    const gap = async (act) => {
      seam(ctx, a, 'the simulator is killed like a crash');
      const back = restartPeer(ctx, a, { settleMs: 0 });
      back.catch(() => {});
      let intime = false, wrong;
      try {
        if (!await until(ctx, async () => (await holderOf(a)) === 'none', 120_000, 100)) throw new Error('A never heard that the simulator was gone');
        await ctx.sleep(1_200); // the page asks who rules its body once a second
        await act();
        intime = (await holderOf(a)) === 'none';
      } catch (e) { wrong = e; }
      await back;
      if (wrong) throw wrong;
      return intime;
    };
    const hp = async () => Number((await rowOf(a, STRUCK))?.hp ?? NaN);
    const throwAt = async () => { for (let i = 0; i < 3; i++) { await a.cmd(`castat:${STRUCK}:20`); await ctx.sleep(500); } };

    // --- 2138 and 2139: the first gap.
    let magic = null;
    if (on(2138) || on(2139)) try {
      await prepareCast(a, ctx, SUMMON_SCAMP, 'conjuration'); // learned and selected
      await a.cmd('stance:spell');
      const before = await hp();
      let cast = 0, gapHp = NaN;
      const has = async () => { await a.eval('window.omw.state.actives = null; 1'); await a.cmd('actives'); return await until(ctx, async () => String(await a.eval('window.omw.state.actives||""')).toLowerCase().includes(SUMMON_SCAMP), 1_500, 100); };
      const intime = await gap(async () => {
        if (on(2139)) await throwAt();
        gapHp = await hp();
        for (let i = 0; i < 2 && on(2138) && !cast; i++) { if (a.mpPool) await a.cmd(`setmp:${a.mpPool}`); await a.cmd('press:500'); await ctx.sleep(1_200); if (await has()) cast = Date.now(); }
      });
      ctx.log(`in the first gap (${intime ? 'done before it was over' : 'it was over first'}): ${STRUCK} ${before} -> ${gapHp}, the scamp's spell ${cast ? 'is on A' : 'never took'}`);
      if (on(2139)) { if (intime && Number.isFinite(before) && Number.isFinite(gapHp)) magic = { before, gap: gapHp }; else v.skip(2139, `not in the gap, or his health was not to be seen (${before}, ${gapHp})`); }
      if (on(2138)) {
        if (!intime || !cast) v.skip(2138, 'the scamp was not called up in the gap');
        else {
          let seen;
          await until(ctx, async () => { seen = { a: scamps(await probeAll(a)), b: scamps(await probeAll(b)), ms: Date.now() - cast }; return !judgeScamps(seen) || seen.ms > SPELL_MS; }, SPELL_MS, 1_000);
          say(2138, judgeScamps(seen), `one scamp for both, ${Math.round(seen.ms / 1000)} s after the cast`);
        }
      }
    } catch (e) { for (const n of [2138, 2139].filter(on)) v.skip(n, short(e)); magic = null; }

    // --- 2140: the second gap, when the scamp is gone.
    if (on(2140)) try {
      await until(ctx, async () => scamps(await probeAll(a)) === 0, 90_000, 2_000);
      await a.waitFor(standingExpr(FIGHTER), LONG, `A sees ${FIGHTER} again`);
      const at = await rowOf(a, FIGHTER);
      await snapTo(ctx, a, { x: at.x + 90, y: at.y, z: at.z }, { what: `beside ${FIGHTER}` });
      assert.equal(await hurtWithin(ctx, a, 8_000), null, 'A is being attacked already');
      seam(ctx, a, `${SCRIPT}: ${FIGHTER}->StartCombat Player, in the gap`);
      const intime = await gap(async () => { await a.cmd(`mwscriptas:${SCRIPT}:${FIGHTER}:StartCombat Player`); await ctx.sleep(800); });
      if (!intime) v.skip(2140, 'the order came too late for the gap');
      else {
        const hit = await hurtWithin(ctx, a, FIGHTS_MS, { healthOnly: true }).catch((e) => { if (e instanceof Unjudged) return e; throw e; }); // he has a sword (hurtwithin.test.ts)
        if (hit instanceof Unjudged) v.skip(2140, hit.message);
        else if (hit) v.ok(2140, `the simulator is back, and he struck A (${hit})`);
        else v.fail(2140, `${FIGHTER} was told to attack A and did not touch A for ${FIGHTS_MS / 1000} s after the simulator was back`);
      }
    } catch (e) { v.skip(2140, short(e)); }

    // --- the control of 2139: the same magic with the simulator there. Last, for it is an assault.
    if (magic) try {
      await a.waitFor(standingExpr(STRUCK), LONG, `A sees ${STRUCK}`);
      const was = await hp();
      await throwAt();
      const is = await until(ctx, async () => { const now = await hp(); return !(now >= was - 0.5) ? (Number.isFinite(now) ? now : 0) + 0.001 : 0; }, 20_000);
      say(2139, judgeMagic({ ...magic, control: is ? was - is : 0 }), `${magic.before} before and ${magic.gap} at the end of the gap; with the simulator ${was} -> ${is ? Math.round(is) : was}`);
    } catch (e) { say(2139, judgeMagic({ ...magic, control: 0 }) , short(e)); }
  });
}
