// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2368: IN A FULL SQUARE WHO SERVES SOMEBODY THAT IS NOT SHOWN IS NOT SHOWN EITHER (finding 2290, left over; OT3-3383). A screen shows one stranger here ([limits] maxVisiblePlayers = 1; 30 on the
// live box, 50 where no config names it), and three strangers stand in an empty meadow by the road south of Suran.
//   1. C, with a scamp, is the nearest to A: A sees both. (THE CONTROL: without it nothing below is judged.)
//   2. B comes nearer: A has B's body and C's no more. WANTED: C's scamp is not drawn on A's screen, though its body is still there (it stands still on this page alone, not solid and not to be hit: OT3-3714; the simulator's goes on, and a blow that is judged there can meet it). OLD BUILD: it stands there
//      by itself, one of as many as there are summoners in the square.
//   3. While neither is seen C goes 420 units on. WANTED (3714): A's page keeps the scamp's poses back (`servantsResting` = 1; not there on an old build: this is what is red without the mend, the 150 units of step 4 are not).
//   4. B goes away: C is seen again, and the scamp with them, WHERE IT IS NOW: within 150 units of where C's own screen has it, 6 s after it is drawn again.
// C sees the own scamp all the time. JUDGED by what A's engine draws (mp.testActorFade: -2 = left out of the picture, new with this scenario) and by the bodies A's page holds; three pictures of the
// same view in harness-out/s2368/.
// THE MEND IS ON ot3-jan-items: until it is in this tree the run is a SKIP, and S2368_ONLY=2290 plays it all the same.
// NOT PLAYED: pack animals and hired people, a summon that fights A (drawn all the same), the dead (servants3383.test.ts has each of them).
// SEAMS: the places (snapto:), the spell is learned by the hook and cast with the use key. RETAIL DATA, managed peer, TEST_HOOKS. Three clients, about 8 minutes. 27 December (jan-rc6): C was on A's picture, and the run asked for player "undefined"; not judged.
// Pinned by server/test/s2368plan.test.ts.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOOT, RETAIL, rowOf } from './_phase.mjs';
import { LONG } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { PETS, petOf, summoned } from './_sides.mjs';
import { inTree, leftOut, until, wantedOf } from './_parts.mjs';
import { verdicts } from './_verdicts.mjs';

export const CLAIMS = { 2290: "a stranger's scamp is not drawn while the stranger is not", 3714: 'and costs the page nothing: its poses are kept back, and it is set down where it is when it is seen again' };
export const NEEDS = { 2290: ['server/src/core/movement.ts', "sendEvent('ServantsUnshown'"], 3714: ['openmw/files/data/scripts/mp/actors.lua', 'function actors.restsUnseen('] };
export const { ORDER, EXTRA } = inTree([2290, 3714], NEEDS);
export const managedPeer = true;
export const serverRules = '\n[limits]\nmaxVisiblePlayers = 1\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 18 * 60_000;
export const CELL = '4,-8';
/** The level stretch of s2367: A in the middle. */
export const AT = { a: { x: 37336, y: -64429, z: 790 }, c: { x: 37336, y: -64029, z: 790 }, bFar: { x: 37336, y: -65400, z: 790 }, bNear: { x: 37456, y: -64429, z: 790 }, cOn: { x: 36936, y: -64157, z: 790 } };
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'harness-out', 's2368'), PET = PETS.a;

/** What A's screen holds of C and the scamp. `row`: the scamp's line of the actor probe. */
export function seen(row, bodies, c) {
  return { c: bodies.map(Number).includes(Number(c)), scamp: !row ? 'gone' : Number(row.alpha) === -2 ? 'not drawn' : Number(row.alpha) >= 0 ? 'drawn' : `unknown (${row.alpha})` };
}

/** How far the scamp stands on A's screen from where C's own has it; null: one of them does not have it. */
export const apart = (onA, onC) => (onA && onC ? Math.round(Math.hypot(onA.x - onC.x, onA.y - onC.y)) : null);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const only = process.env.S2368_ONLY, wanted = wantedOf(only, ORDER, EXTRA);
  if (!only) leftOut(ctx, EXTRA, NEEDS);
  if (!wanted.length) return;
  if (!ctx.startSimPeer(CELL)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  mkdirSync(OUT, { recursive: true });
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    const [a, b, c] = await v.need('three strangers in the meadow', async () => {
      const cs = await Promise.all(['a', 'b', 'c'].map((x) => ctx.launchClient(`full-${x}`, '', { ...BOOT, startCell: CELL })));
      for (const [i, w] of ['a', 'bFar', 'c'].entries()) { await cs[i].waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${cs[i].name} sees the people of ${CELL}`); await snapTo(ctx, cs[i], AT[w], { what: 'the place in the meadow' }); }
      return cs;
    });
    const idC = Number(await c.eval('window.omw.state.playerId')); // whoami: says name and race, no number
    if (!(idC > 0)) throw new Error(`C's page names no player number (${idC})`);
    const look = async () => { const pet = await petOf(c, PET); return seen(pet && await rowOf(a, pet), Object.keys(JSON.parse(await a.eval('window.omw.state.puppets||"{}"'))), idC); };
    /** What A's screen holds once it is `want`, or after `ms`; the scamp is called again when its time is up. */
    const settled = async (want, ms, name) => {
      let is;
      await until(ctx, async () => { await summoned(ctx, c, PET); is = await look(); return is.c === want.c && is.scamp === want.scamp; }, ms, 1_000);
      await a.cmd(`face:${AT.c.x},${AT.c.y},${AT.c.z + 60}`);
      await ctx.sleep(700);
      await a.screenshot(join(OUT, `${name}.png`)).catch(() => {});
      ctx.log(`  ${name}: A's screen has ${is.c ? 'C' : 'no C'}, the scamp is ${is.scamp}; on C's own it is ${seen(await rowOf(c, await petOf(c, PET) ?? ''), [], 0).scamp}`);
      return is;
    };
    await v.need('A sees C and the scamp', async () => assert.deepEqual(await settled({ c: true, scamp: 'drawn' }, 90_000, '1-alone'), { c: true, scamp: 'drawn' }));
    await v.need('B comes nearer, and C is one too many', async () => {
      await snapTo(ctx, b, AT.bNear, { what: "A's side" });
      if (!await until(ctx, async () => !(await look()).c, LONG)) throw new Error('A still has a body for C: one stranger is not the limit here');
    });
    await v.beat([2290], "B is shown, C and C's scamp are not", async () => {
      const is = await settled({ c: false, scamp: 'not drawn' }, 30_000, '2-full');
      assert.notEqual(is.scamp, 'gone', "the scamp's body is gone from A's page: only the picture should leave it out");
      assert.equal(is.scamp, 'not drawn', "C is not shown to A, and C's scamp stands there by itself");
    });
    await v.beat([3714], "C goes on, and A's page keeps the scamp's poses back", async () => {
      await snapTo(ctx, c, AT.cOn, { what: '420 units on' });
      await ctx.sleep(8_000); // the scamp comes after
      let resting;
      await until(ctx, async () => { await summoned(ctx, c, PET); resting = await a.eval('window.omw.state.servantsResting'); return Number(resting) === 1; }, 30_000, 1_000);
      ctx.log(`  A's page keeps the poses of ${resting ?? 'no'} servants back; on A's screen the scamp is ${apart(await rowOf(a, await petOf(c, PET) ?? ''), await rowOf(c, await petOf(c, PET) ?? ''))} units from where C has it`);
      assert.equal(Number(resting), 1, 'the scamp nobody sees goes on walking on this page');
    });
    await v.beat([2290], 'B is gone, C is back and the scamp with them', async () => {
      await snapTo(ctx, b, AT.bFar, { what: 'far off again' });
      assert.deepEqual(await settled({ c: true, scamp: 'drawn' }, 60_000, '3-alone-again'), { c: true, scamp: 'drawn' });
    });
    await v.beat([3714], 'the scamp stands where C has it', async () => {
      await ctx.sleep(6_000);
      const pet = await summoned(ctx, c, PET), off = apart(await rowOf(a, pet), await rowOf(c, pet));
      ctx.log(`  the scamp on A's screen is ${off} units from where C has it; poses kept back: ${await a.eval('window.omw.state.servantsResting')}`);
      assert.ok(off !== null && off <= 150, `the scamp is ${off} units off on A's screen`);
      assert.equal(Number(await a.eval('window.omw.state.servantsResting')), 0, 'its poses are still kept back');
    });
  });
}
