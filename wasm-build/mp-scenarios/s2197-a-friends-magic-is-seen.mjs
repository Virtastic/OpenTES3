// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2197: A FILM OF A FRIEND'S MAGIC, FOR THE EYE. Four mends of the noon build nobody has seen:
//   OT3-2680  a summoned creature comes and goes in a flash of light, on every screen and on the caster's too;
//   OT3-2681  the hands of a caster glow on other screens;
//   OT3-2684  a friend's own potion and own healing show their light on them;
//   OT3-2751  a cast cut short by the change from third to first person leaves nothing on the hands, and the next cast glows.
// Balmora, Lucky Lockup, the passage (s2187's two standing points, 217 units apart), A and B face each other. Both screens are filmed, a
// picture every 100 ms (film.mjs), while A casts Summon Scamp, drinks, heals, while the scamp's 60 s run out, and in third person for 2751.
// WHAT IS JUDGED HERE: that the thing filmed took place (magicka fell, the scamp stood on both screens and was gone, the potion was drunk, the
// view changed) and that there are pictures of it. HOW IT LOOKS is for the eye: harness-out/s2197/index.html says what to look for.
// SEAMS (logged): snapto:, learnspell:, setskill: and the magicka of _spell.mjs, give:. The casts are the real use key, the potion is `use:`.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the scamp does not stand between the two for the whole film; the view changes within the cast.
// Retail data + managed peer + TEST_HOOKS; an engine with OT3-2680, 2681, 2684 and 2751. About 8 minutes, estimated. Unrun at commit time.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { film, filmSheet } from '../film.mjs';
import { countOf } from './_journey.mjs';
import { poseNow, setupCamera } from './_fixedpose.mjs';
import { BOOT, RETAIL, SEYDA } from './_phase.mjs';
import { prepareCast, SUMMON_SCAMP } from './_spell.mjs';
import { verdicts } from './_verdicts.mjs';
import { AT_DOOR, HOUSE, IN_HOUSE, PASSAGE } from './s2187-the-dead-lie-the-door-stands.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 16 * 60_000;
export const windowSize = '1280,720';
export const HEAL = 'hearth heal', POTION = 'p_restore_health_s', SCAMP_S = 60;
export const CLAIMS = {
  2680: 'filmed: the scamp comes and goes on both screens (look: a flash each time)',
  2681: "filmed: A casts before B's eyes (look: a glow on both hands)",
  2684: "filmed: A drinks and heals before B's eyes (look: a light on A each time, once)",
  2751: 'filmed: the view changes in mid-cast, then a new cast (look: clean hands after it, a glow at the next)',
};
const OUT = join(dirname(dirname(fileURLToPath(import.meta.url))), 'harness-out', 's2197');
const spot = (p) => `${p.x},${p.y},${p.z}`;
const scampOn = 'Object.values(JSON.parse(window.omw.state.netObjects||"{}")).some(function(r){return /scamp/i.test(String(r));})';
const magicka = async (c) => Number(String(await c.eval('window.omw.state.selfMagicka||""')).split('/')[0]);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS), films = [];
  mkdirSync(OUT, { recursive: true });
  try {
    await v.play(async () => {
      const enter = (name) => v.need(`${name} is in the house`, async () => {
        const c = await ctx.launchClient(name, '', { ...BOOT, startCell: HOUSE });
        await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, `${name} is settled`);
        await c.dismissTour().catch(() => {});
        await setupCamera(ctx, c, IN_HOUSE); // first person, no idle orbit
        return c;
      });
      const a = await enter('caster'), b = await enter('friend');
      const face = (c, at) => c.cmd(`face:${at.x},${at.y},${at.z + 60}`);
      await v.need('A and B face each other in the passage', async () => {
        await a.cmd(`snapto:${spot(AT_DOOR)}`);
        await b.cmd(`snapto:${spot(PASSAGE)}`);
        await ctx.sleep(3_000);
        await face(a, PASSAGE); await face(b, AT_DOOR);
        await b.waitFor('Object.keys(JSON.parse(window.omw.state.puppets||"{}")).length > 0', 60_000, 'B sees A');
        await ctx.sleep(3_000);
      });
      /** Films `who` while `act` runs and for `ms` after its start; the zero is the start of `act`. Every film must hold pictures. */
      const filmed = async (who, name, what, look, ms, act = async () => {}) => {
        const reels = [];
        for (const c of who) reels.push(await film(c, OUT, { name: `${name}-${c === a ? 'caster' : 'friend'}`, what, look, everyMs: 100 }));
        for (const r of reels) r.zero();
        const t0 = Date.now();
        let threw = null;
        await act().catch((e) => { threw = e; });
        await ctx.sleep(Math.max(0, t0 + ms - Date.now()));
        for (const r of reels) {
          const f = await r.stop();
          films.push(f);
          ctx.log(`FILM ${f.name}: ${f.frames.length} pictures over ${ms} ms`);
          if (!threw && f.frames.length < 5) threw = new Error(`only ${f.frames.length} pictures of ${f.name}`);
        }
        if (threw) throw threw;
      };
      /** The use key with the spell in hand; it must be paid for (5 at least: a claim that is still settling moves the bar by less). */
      const cast = async (spell) => {
        const before = await magicka(a);
        let least = before;
        await a.cmd('press:500');
        for (let i = 0; i < 8; i++) { await ctx.sleep(250); least = Math.min(least, await magicka(a)); }
        ctx.log(`  ${spell}: A's magicka ${before} -> ${least}`);
        assert.ok(before - least >= 5, `${spell} was not cast: A's magicka stayed at ${least} of ${before}`);
      };

      // ------------------------------------------------------- 1. the summon, seen by both
      let came = 0;
      await v.beat([2680, 2681], 'the summon is filmed on both screens', async () => {
        await prepareCast(a, ctx, SUMMON_SCAMP, 'conjuration');
        await face(a, PASSAGE);
        await ctx.sleep(1_000);
        await filmed([b, a], 'summon', 'A casts Summon Scamp', "Friend's screen: a glow on both of A's hands while A casts. Both screens: a flash where the scamp appears.", 5_000, async () => {
          came = Date.now();
          await cast(SUMMON_SCAMP);
        });
        for (const c of [a, b]) await c.waitFor(scampOn, 30_000, `${c.name} sees the scamp`);
      });
      // ------------------------------------------------------- 2. a potion and a healing, while the scamp stands
      await v.beat([2684], "A's potion and healing are filmed on B's screen", async () => {
        await a.cmd(`give:${POTION}`);
        await ctx.sleep(3_000);
        const had = await countOf(a, POTION);
        assert.ok(had > 0, 'the potion never came into A\'s pack');
        await filmed([b], 'potion', 'A drinks a potion of healing', 'A light on A, once.', 3_500, () => a.cmd(`use:${POTION}`));
        assert.ok(await countOf(a, POTION) < had, 'A did not drink the potion');
        await prepareCast(a, ctx, HEAL, 'restoration');
        await ctx.sleep(1_000);
        await filmed([b], 'heal', `A casts ${HEAL} on themself`, "A glow on A's hands, then a light on A, once.", 4_000, () => cast(HEAL));
      });
      // ------------------------------------------------------- 3. the scamp's time is up
      await v.beat([2680], 'the end of the summon is filmed on both screens', async () => {
        assert.ok(came > 0, 'nothing was summoned');
        const wait = came + (SCAMP_S - 3) * 1000 - Date.now();
        assert.ok(wait > 0, `${Math.round(-wait / 1000)} s too late for the scamp's end: this machine was too slow`);
        await ctx.sleep(wait);
        assert.ok(await b.eval(scampOn), 'the scamp was gone before its time');
        await filmed([b, a], 'end', "the scamp's 60 seconds run out", 'A flash where it stood, and it is gone.', 9_000);
        await b.waitFor(`!(${scampOn})`, 15_000, 'the scamp is gone on B\'s screen');
      });
      // ------------------------------------------------------- 4. the body is rebuilt in mid-cast
      await v.beat([2751], "a cast cut short by the view, and the next one, are filmed on A's screen", async () => {
        const mode = async () => (await poseNow(a))?.cam?.mode;
        await prepareCast(a, ctx, HEAL, 'restoration');
        await a.cmd('cam:3p');
        await ctx.sleep(2_000);
        assert.equal(await mode(), 'ThirdPerson', 'A is not in third person');
        let changed = null;
        await filmed([a], 'cut', 'A casts in third person and goes to first person in mid-cast', 'The glow ends with the change.', 4_000, async () => {
          const c = cast(HEAL);
          c.catch(() => {});
          await ctx.sleep(600);
          await a.cmd(`mwscript:${IN_HOUSE}:PCForce1stPerson`);
          await c;
          changed = await mode();
        });
        assert.equal(changed, 'FirstPerson', 'the view did not change during the cast');
        await a.cmd('cam:3p');
        await ctx.sleep(3_000);
        await a.cmd(`setmp:${a.mpPool}`);
        await ctx.sleep(1_500);
        await filmed([a], 'again', 'third person again, 4 s later: A stands, then casts once more', 'First clean hands, then a glow on both.', 6_000, async () => { await ctx.sleep(1_000); await cast(HEAL); });
      });
      const errs = a.luaErrors().concat(b.luaErrors());
      assert.equal(errs.length, 0, `Lua errors:\n${errs.join('\n')}`);
    });
  } finally {
    writeFileSync(join(OUT, 'index.html'), filmSheet("s2197: a friend's magic", films));
    ctx.log(`the films: harness-out/s2197/index.html (${films.reduce((n, f) => n + f.frames.length, 0)} pictures)`);
  }
}
