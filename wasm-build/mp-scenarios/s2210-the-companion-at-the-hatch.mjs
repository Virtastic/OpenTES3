// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2210: A COMPANION COMES ALONG THROUGH A HATCH IN THE SAME ROOM, AND IS NOT PULLED OUT OF ANOTHER ROOM (findings 1881, 1880; one client);
// AND SHE SWIMS AFTER A WITHOUT HANGING BACK (finding 1972).
//   1. A casts Mark in Nalcarya's shop in Balmora, goes to the fighters' hall and asks Flaenia Amiulusus along.
//   2. 1881: both by the hatch in the lower hall. A goes DOWN through it into the cellar, about 200 u on in the same cell. She must stand
//      with A within seconds. Before the fix the hop was announced to nobody (under 256 u) and she stayed above, with no way down.
//      Not the way up: that ends 290 u higher, and every build announces so long a hop.
//   3. 1880: both at the hall's street door. A casts Recall, which leaves her behind (finding 025), and takes the shop's door to the
//      street. She must not come out beside A, and must still be in the hall. Before the fix she came: the spot in the shop and hers in
//      the hall are some 350 u apart by the numbers, though each room counts from its own middle.
//   4. 1972: out of the hall together and into the river. A swims down it, back up and down again, she after them. Twice a second the page knows
//      where it draws her; how long ago the simulator had her there is how far she hangs back. In the model of slowview.lua it is 140 ms at 60
//      pictures a second and 173 at 30, and was 278 and 321. NOT JUDGED between the two, or when she did not swim. The other half of
//      the finding, the change of stroke, is for people of Athletics below 25 only; she has 44: it is logged. About a minute.
// NOT JUDGED instead of a verdict: the hatch did not take A down, or by 256 u or more (then any build carries her); she was not with A
// before; the two spots are further apart than a follower is ever carried (800 u).
// SEAMS (logged): the hatch's key given, PositionCell for the walks, snapto: inside the hall, follow: (her answer in the talk), learnspell:, setskill:, setmp:.
// The hatch is used by the engine's own action (activate:, else the use key), never by a teleport of the script: only that is noted.
// RETAIL DATA + managed peer + TEST_HOOKS. Engine and simulator with "CL (OT3-3010)" and "CL (OT3-2986)". 1972: engine and simulator with "CL (OT3-3134)".
// About 5 minutes after the boot. Played on 65b8c54f (24 December): 1880 passed; the hop down the hatch was 302 u, and the river was never judged: the wait there was a syntax error (`p.x--18400`). The numbers are pinned to the retail master by server/test/s2210plan.test.ts.
import assert from 'node:assert/strict';
import { cellOf, dist, give, poseOf, toughen } from './_journey.mjs';
import { BOOT, RETAIL, STEP, rowOf } from './_phase.mjs';
import { prepareCast } from './_spell.mjs';
import { runLine, seam } from './_trib.mjs';
import { closeWindows, throughDoor } from './_dayone.mjs';
import { tapKeyOf } from './_realfight.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 12 * 60_000;

export const CLAIMS = {
  1881: 'a companion comes along through a hatch in the same room',
  1880: 'a companion left in one room is not pulled out by a door in another',
  1972: 'a companion who swims after you is drawn where she is, no further behind than on land',
};
export const HALL = 'Balmora, Guild of Fighters', SHOP = 'Balmora, Nalcarya of White Haven: Fine Alchemist', HER = 'flaenia amiulusus';
/** Locked (100); the key is its owner's. */
export const HATCH = 'ex_h_trapdoor_01', KEY = 'key_hasphat_antabolis';
/** Beside the hatch in the lower hall; before the hall's street door; before the shop's lower door. */
export const AT_HATCH = { x: 1230, y: 490, z: -370 }, HALL_DOOR = { x: 320, y: 300, z: -100 }, SHOP_DOOR = { x: 0, y: 300, z: 20 };
/** player.lua SNAP_DIST: a longer move was always announced. global.lua FOLLOW_RANGE: nobody further off is carried. */
export const ANNOUNCED = 256, CARRIED = 800, WITH_ME = 250;

/** The way through the river: 150 u deep and more from one end to the other. `z` of the far end is above the water: A comes up on the way. */
export const SWIM = { from: { x: -18400, y: -10600, z: -100 }, to: { x: -18960, y: -11780, z: 60 } }, SWIM_MS = 5_500; // A does some 230 u a second, she some 185

/** Runs in the page for `ms`: every time it says anew where it draws `rec`, how long ago the server had her there (key: the page's own
 *  name for her poses, _realfight.mjs tapKeyOf). w.__trail = { lags: [ms], off: not on her path, slow: she did not move, frames, ms, strokes, done }. */
export function trail(w, rec, key, ms) {
  const T = w.__trail = { lags: [], off: 0, slow: 0, frames: 0, ms: 0, strokes: 0, done: false }, t0 = Date.now();
  let said = w.omw.state.actorProbe, run = null;
  const look = () => {
    const now = Date.now(), h = ((w.__omwActorTap || {}).hist || {})[key] || [], p = JSON.parse(said || '{}')[rec];
    const newest = h[h.length - 1], old = h.find((q) => now - q.t < 1000);
    if (!p || !newest || !old || now - newest.t > 400) return;
    if (newest.t - old.t < 400 || Math.hypot(newest.x - old.x, newest.y - old.y) / (newest.t - old.t) < 0.08) { T.slow++; return; }
    if (run !== null && (newest.fl & 1) !== run) T.strokes++;
    run = newest.fl & 1;
    let best = Infinity, at = 0;
    for (let i = h.length - 1; i > 0; i--) {
      const a = h[i - 1], b = h[i], ex = b.x - a.x, ey = b.y - a.y, len = ex * ex + ey * ey;
      const u = len > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / len)) : 1;
      const d = Math.hypot(a.x + u * ex - p.x, a.y + u * ey - p.y);
      if (d < best) { best = d; at = a.t + u * (b.t - a.t); }
    }
    if (best > 60) T.off++; else T.lags.push(now - at);
  };
  const tick = () => {
    T.frames++;
    T.ms = Date.now() - t0;
    if (w.omw.state.actorProbe !== said) { said = w.omw.state.actorProbe; look(); }
    if (T.ms < ms) w.requestAnimationFrame(tick); else T.done = true;
  };
  w.requestAnimationFrame(tick);
  return 'ok';
}
/** Finding 1972: ['ok' | 'bad' | 'skip', why]. The line lies half way between the model's figures with and without the mend, for each rate of pictures. */
export function judgeTrail({ lags, off, slow, frames, ms, strokes }) {
  const each = ms / Math.max(1, frames), limit = 170 + 2.3 * each, mid = [...lags].sort((a, b) => a - b)[Math.floor(lags.length / 2)];
  const said = `drawn ${Math.round(mid)} ms behind her in the middle of ${lags.length} looks (the line is at ${Math.round(limit)}), ${Math.round(1000 / each)} pictures a second, ${off} looks off her path, ${slow} while she hardly moved, ${strokes} changes of stroke`;
  if (lags.length < 10 || off > lags.length) return ['skip', `too little to go by: ${said}`];
  if (each > 100) return ['skip', `too few pictures: ${said}`];
  if (Math.abs(mid - limit) < limit * 0.1) return ['skip', `too close to call: ${said}`];
  return [mid > limit ? 'bad' : 'ok', said];
}

/** Why the way down says nothing, or null. `before`/`after`: A; `her`: she, before. */
export function noDescent({ before, after, her }) {
  const hop = dist3(before, after);
  if (before.z - after.z < 120) return `the hatch did not take A down (${Math.round(before.z - after.z)} u)`;
  if (hop >= ANNOUNCED) return `the hop was ${Math.round(hop)} u: every build announces that`;
  return !her || dist3(before, her) > CARRIED ? 'she was not with A at the hatch' : null;
}
export const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
/** She stands with A: near, and on the same floor. */
export const withMe = (me, her) => !!her && Math.abs(her.z - me.z) < 100 && dist(me, her) < WITH_ME;

async function pressUntil(ctx, c, ok, what, tries = 6) {
  for (let i = 0; i < tries; i++) {
    const pool = c.mpPool || 100;
    await c.cmd(`setmp:${pool}`);
    await c.waitFor(`Number(String(window.omw.state.selfMagicka||"").split("/")[0]) >= ${pool - 1}`, 20_000, 'the magicka reached the simulator').catch(() => {});
    await c.cmd('press:500');
    await ctx.sleep(2_500);
    if (await ok()) return;
  }
  throw new Error(`${c.name}: ${what} did not happen after ${tries} presses`);
}
const place = (at, cell) => `Player->PositionCell ${at.x} ${at.y} ${at.z} 0 "${cell}"`;
const inCell = (c, cell) => c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(cell.toLowerCase())}`, 2 * STEP, `${c.name} is in ${cell}`);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    let a, marked;
    const her = () => rowOf(a, HER), say = (p) => (p ? `${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z)}` : 'not here');
    /** Both at `at` in the hall. She is carried with A when A is set down from beside her. */
    const bothAt = async (at, what) => {
      await a.cmd(`snapto:${at.x},${at.y},${at.z}`);
      let me, she;
      for (const until = Date.now() + 40_000; Date.now() < until;) {
        await ctx.sleep(1_000);
        [me, she] = [await poseOf(a), await her()];
        if (me && dist(me, at) < 150 && withMe(me, she)) return { me, she };
      }
      throw new Error(`she never came to A ${what}: A ${say(me)}, she ${say(she)}`);
    };

    await v.need('the mark in the shop', async () => {
      a = await ctx.launchClient('hatch-a', '', { ...BOOT, startCell: SHOP });
      await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A puppets the shop');
      await a.dismissTour(3_000).catch(() => {});
      await toughen(ctx, a);
      await a.cmd(`snapto:${SHOP_DOOR.x},${SHOP_DOOR.y},${SHOP_DOOR.z}`);
      await ctx.sleep(4_000);
      await prepareCast(a, ctx, 'mark', 'mysticism');
      const full = a.mpPool, spent = async () => Number(String(await a.eval('window.omw.state.selfMagicka||""')).split('/')[0]) < full - 10;
      await pressUntil(ctx, a, spent, 'the cast of Mark');
      marked = await poseOf(a);
      ctx.log(`marked at ${say(marked)} in ${await cellOf(a)}`);
      assert.ok(dist(marked, SHOP_DOOR) < 200, `A stands ${Math.round(dist(marked, SHOP_DOOR))} u from the shop's door`);
    });

    await v.need('she comes along', async () => {
      seam(ctx, a, 'the walk from the shop to the fighters\' hall is not played (PositionCell)');
      await runLine(ctx, a, 'nalcarya of white haven', place(HALL_DOOR, HALL));
      await inCell(a, HALL);
      await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(HER)}]`, 4 * STEP, 'Flaenia is there');
      const at = await her();
      await a.cmd(`snapto:${Math.round(at.x + 80)},${Math.round(at.y)},${Math.round(at.z + 8)}`);
      await ctx.sleep(4_000);
      let granted = false;
      for (let i = 0; i < 3 && !granted; i++) {
        await a.cmd(`dlg:${HER}`);
        granted = await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, 'she talks to A').then(() => true, () => false);
      }
      assert.ok(granted, 'the talk with her was never granted');
      await ctx.sleep(500);
      await a.cmd(`follow:${HER}`);
      await a.cmd('dlg:release');
      await ctx.sleep(3_000);
      await closeWindows(ctx, a);
      ctx.log(`she follows (claim ${await a.eval('window.omw.state.followClaim')}), at ${say(await her())}`);
    });

    let above = null;
    try { above = await bothAt(AT_HATCH, 'at the hatch'); } catch (e) { v.skip(1881, e.message); }
    if (above) {
      const { me: before, she } = above;
      const down = async (ms) => { for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(200)) { const p = await poseOf(a); if (p && before.z - p.z > 120) return p; } return null; };
      await give(ctx, a, KEY).catch((e) => ctx.log(`  no key: ${e.message}`)); // on 65b8c54f it stayed shut without
      await a.cmd(`activate:${HATCH}`);
      let after = await down(6_000);
      if (!after) {
        ctx.log('  activate: did not open the hatch; the use key');
        await a.cmd('face:1304,487,-402');
        await ctx.sleep(500);
        await a.eval(`document.getElementById('canvas').focus()`);
        await a.key({ key: ' ', code: 'Space', keyCode: 32, text: ' ' });
        after = await down(6_000);
      }
      const t0 = Date.now(), no = noDescent({ before, after: after ?? await poseOf(a), her: she });
      if (no) v.skip(1881, no);
      else {
        await v.beat([1881], 'she is down with A', async () => {
          let me, now;
          for (const until = t0 + 8_000; Date.now() < until; await ctx.sleep(250)) {
            [me, now] = [await poseOf(a), await her()];
            if (withMe(me, now)) break;
          }
          ctx.log(`A ${say(before)} -> ${say(after)}, a hop of ${Math.round(dist3(before, after))} u; she ${say(she)} -> ${say(now)} after ${Date.now() - t0} ms`);
          assert.ok(withMe(me, now), `8 s after the way down she is at ${say(now)} and A at ${say(me)}`);
        });
      }
    }

    // 1880. If she was left above, A fetches her: the snap starts from beside her.
    await v.need('she waits in the hall, A is back in the shop', async () => {
      const at = await her();
      assert.ok(at, 'she is not in the hall any more');
      await a.cmd(`snapto:${Math.round(at.x + 60)},${Math.round(at.y)},${Math.round(at.z + 8)}`);
      await ctx.sleep(4_000);
      const { she } = await bothAt(HALL_DOOR, 'at the street door');
      await a.cmd('learnspell:recall'); // selects it
      await ctx.sleep(2_000);
      await a.cmd('stance:spell');
      await pressUntil(ctx, a, async () => (await cellOf(a)).toLowerCase() === SHOP.toLowerCase(), 'the Recall into the shop');
      await ctx.sleep(4_000);
      const me = await poseOf(a), came = await her(), apart = dist3(me, she);
      ctx.log(`A recalled to ${say(me)}; she stayed at ${say(she)} in the hall: ${Math.round(apart)} u apart by the numbers`);
      assert.ok(!came, 'she came along with the Recall (finding 025)');
      assert.ok(apart < CARRIED, `the spots are ${Math.round(apart)} u apart: too far for the old fault`);
    });
    await v.beat([1880], 'she stays in the hall when A leaves the shop', async () => {
      await throughDoor(ctx, a, /./, 'the street');
      const street = await cellOf(a);
      let came = null;
      for (const until = Date.now() + 12_000; !came && Date.now() < until; await ctx.sleep(500)) came = await her();
      ctx.log(`in the street (${street}): she is ${say(came)}`);
      assert.ok(!came, `she came out into the street with A, at ${say(came)}`);
      const via = Object.keys(JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"')))[0];
      assert.ok(via, 'nobody in the street to run the way back on');
      await runLine(ctx, a, via, place(HALL_DOOR, HALL));
      await inCell(a, HALL);
      const there = await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(HER)}]`, 2 * STEP, 'she is in the hall').then(() => true, () => false);
      assert.ok(there, 'she is neither in the street nor in the hall');
    });

    // 1972. From the hall again, she beside A.
    const swum = { lags: [], off: 0, slow: 0, frames: 0, ms: 0, strokes: 0 };
    let ready = false;
    try {
      const at = await her();
      assert.ok(at, 'she is not in the hall');
      await a.cmd(`snapto:${Math.round(at.x + 60)},${Math.round(at.y)},${Math.round(at.z + 8)}`);
      await ctx.sleep(4_000);
      await bothAt(HALL_DOOR, 'at the street door, for the river');
      await throughDoor(ctx, a, /./, 'the street');
      await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(HER)}]`, STEP, 'she came out with A');
      await a.cmd('setskill:athletics:100'); // she has to be the slower one, or she stops and starts
      seam(ctx, a, 'snapto: from the street into the river, setskill:athletics:');
      const down = [SWIM.from, SWIM.to], up = [{ ...SWIM.to, z: SWIM.from.z }, { ...SWIM.from, z: SWIM.to.z }];
      for (const [from, to] of [down, up, down]) {
        await a.cmd(`snapto:${from.x},${from.y},${from.z}`);
        await a.waitFor(`(function(){var h=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(HER)}],p=JSON.parse(window.omw.state.pose||"null");return !!h&&!!p&&Math.hypot(h.x-p.x,h.y-p.y)<${WITH_ME}&&Math.hypot(p.x-(${from.x}),p.y-(${from.y}))<${WITH_ME};})()`, STEP, 'she is in the water with A');
        await ctx.sleep(2_000);
        const key = tapKeyOf(await her());
        assert.ok(key, 'the page has no name for her poses');
        await a.cmd(`face:${to.x},${to.y},${to.z}`);
        await ctx.sleep(500);
        await a.cmd(`walk:0,1,${SWIM_MS}:run`);
        await ctx.sleep(1_000);
        await a.eval(`(${trail})(window, ${JSON.stringify(HER)}, ${JSON.stringify(key)}, ${SWIM_MS - 1_500})`);
        await a.waitFor('window.__trail.done', SWIM_MS + 10_000, 'the swim is over');
        const t = JSON.parse(await a.eval('JSON.stringify(window.__trail)')), me = await poseOf(a), now = await her();
        ctx.log(`swam ${Math.round(dist(from, me))} u to ${say(me)}, she is at ${say(now)}: ${t.lags.length} looks, ${t.off} off her path, ${t.slow} without way`);
        assert.ok(dist(from, me) > 500, 'A hardly got anywhere');
        assert.ok(me.z < 20 && now && now.z < 20, 'the two are not in the water');
        for (const k of Object.keys(swum)) swum[k] = Array.isArray(swum[k]) ? swum[k].concat(t[k]) : swum[k] + t[k];
      }
      ready = true;
    } catch (e) {
      ctx.log(`  the swim stopped with A at ${say(await poseOf(a).catch(() => null))} in ${await cellOf(a).catch(() => '?')}, she ${say(await her().catch(() => null))} on the page`);
      v.skip(1972, String(e?.message ?? e).split('\n')[0]);
    }
    if (ready) {
      const [verdict, why] = judgeTrail(swum);
      if (verdict === 'skip') v.skip(1972, why);
      else await v.beat([1972], 'down the river and up again', async () => { assert.equal(verdict, 'ok', why); ctx.log(why); });
    }
  });
}
