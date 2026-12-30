// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2189: YOU SEE YOUR FRIEND ACROSS OPEN LAND ON THE LOW SETTING (finding 1512, OT3-2725). Past "actors processing range"
// (3,584 units on low: the page asks for 3,072 and the engine takes its own lowest) other players vanished while the land
// around them was drawn. Now a few are drawn as far as the land is, 5 on low (OT3-3529; 8 before), the own party first ([Game] far players).
//   1. A (?tier=low) looks from the rise north-west of Seyda Neen at B, 4,600 units off, over open ground: three pictures
//      without B, three with B, three without. What changed where B stands is B (15121).
//   2. Eight bots join B's side of the view. Frame time and draws over 30 s: a NOTE, no verdict.
//   3. A new A with "far players = 0": the same pictures must show nobody (15122, the control: without it
//      15121 could be anything that moves there). Then the same 30 s: the price of the far bodies is the difference.
// The view distance is pinned at low's 8,192: a slow machine lowers it, and a friend past it is rightly not drawn.
// THE FREEZE of finding 1511 for a friend who is NOT drawn is s2188's; for one who is drawn, 7,400 units off, s131's.
// THE NUMBERS are this machine's, and only when nothing else runs on it; bodies in the note are counted, not assumed.
// S2189_PRICE=5,24,24,5: no pictures and no B, only the price (OT3-3529). One start for each number of places, 28 bots out there, the
// medium quality (S2189_TIER) with low's range, because nobody could be put 7,200 units off on open land that is known: 30 s of frames
// each. 15123 judges only that more people were drawn with more places. About 14 minutes; WebGPU (the draws come from there).
// S2189_FILM=1 (OT3-3725): no pictures and no B, only two films of 12 s, before.webm and after.webm (?farleave=1): A runs across the view of 28
// bots on low, so the five nearest are never long the same. For the eye; judged only is that places changed hands. About 9 minutes.
// Pictures: harness-out/s2189/. RETAIL DATA + managed peer + TEST_HOOKS; engine and page with dda0db947. Unrun at commit.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng } from '../image-diff.mjs';
import { REGIONS, SERVER_RULES, WEATHER } from '../look-ab.mjs';
import { clipScript } from '../outdoor-looks.mjs';
import { frameSummary } from '../renderer-ab.mjs';
import { forceWeather, pinHour, pinViewDistance, poseNow, setupCamera, settleScene } from './_fixedpose.mjs';
import { BOOT, STEP, partyUp } from './_phase.mjs';
import { snapTo } from './_dayone.mjs';
import { awaitSky } from './_webgpuab.mjs';
import { settingOf, settingsScript } from './_pagecfg.mjs';
import { verdicts } from './_verdicts.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url)))), OUT = join(ROOT, 'wasm-build', 'harness-out', 's2189');
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const PRICE = (process.env.S2189_PRICE ?? '').split(',').filter((n) => /^\d+$/.test(n)).map(Number);
export const FILM = process.env.S2189_FILM === '1' && !PRICE.length, FILM_S = 12;
export const timeoutMs = (PRICE.length ? 6 + 4 * PRICE.length : 14) * 60_000;
export const windowSize = '1920,1080';
export const PLACES = 5; // what the page gives low
export const BOTS = 8, PRICE_BOTS = 28, BOT_CELL = '-2,-9';
export const serverRules = `${SERVER_RULES}\n[server]\nmaxPlayers = 40\n\n[content]\nenforce = "off"\n`;

export const RANGE = 3_584, LAND = 8_192; // low: where bodies end, and the land
export const VIEWER = { x: -16_779, y: -67_673, z: 460 }, FRIEND = { x: -12_336, y: -68_864, z: 160 };
export const AWAY = { x: -17_300, y: -67_500, z: 460 }; // behind A's back
export const SIDE = 250; // A aims this far to the right of B: the crosshair is not on them
/** Where B is in A's picture of 1920 x 993: x -60 to -46, y -37 to 22 on 60271e3a. The first box (105 x 120) took in the pier's
 *  posts, whose edges changed with the last of the old weather: 91 pixels without B, not judged, though B was plainly drawn. */
export const BOX = { x: -64, y: -42, w: 22, h: 68 };
export const STEP_UP = 24; // of 255: a pixel that changed
export const BODY_MIN = 40; // pixels; B covers about 150

/** The middle of three values for each colour of each pixel. */
export function median3([a, b, c]) {
  const out = new Uint8Array(a.data.length);
  for (let i = 0; i < out.length; i++) { const p = a.data[i], q = b.data[i], r = c.data[i]; out[i] = Math.max(Math.min(p, q), Math.min(Math.max(p, q), r)); }
  return { width: a.width, height: a.height, data: out };
}
/** Pixels in BOX, measured from the picture's middle, that differ by more than STEP_UP in a colour from every picture of `others`. */
export function changed(a, others, box = BOX) {
  const list = [others].flat();
  for (const b of list) assert.ok(a.width === b.width && a.height === b.height, 'two sizes of picture');
  const cx = a.width >> 1, cy = a.height >> 1;
  let n = 0;
  for (let y = cy + box.y; y < cy + box.y + box.h; y++) for (let x = cx + box.x; x < cx + box.x + box.w; x++) {
    const i = (y * a.width + x) * 4;
    if (list.every((b) => [0, 1, 2].some((k) => Math.abs(a.data[i + k] - b.data[i + k]) > STEP_UP))) n++;
  }
  return n;
}
/** `there`: pixels that differ with B there; `still`: between the pictures without B before and after. A text: not judged. */
export function judge({ there, still }, wanted) {
  if (still > BODY_MIN / 2) return `the picture is not still where B would stand: ${still} pixels differ without B`;
  if (wanted) assert.ok(there >= BODY_MIN, `B stands there and only ${there} pixels differ (${still} without B): the friend is not drawn`);
  else assert.ok(there < BODY_MIN / 2, `"far players = 0" and yet ${there} pixels differ where B stands (${still} without B)`);
  return null;
}

/** The starts of a price run, { places, p50, draws, far }: what they say, or why they say nothing. `far`: people past the range, drawn or not. */
export function priceOf(runs) {
  const by = [...new Set(runs.map((r) => r.places))].sort((a, b) => a - b), few = by[0], many = by[by.length - 1];
  const mean = (n, k) => { const l = runs.filter((r) => r.places === n).map((r) => r[k]); return l.reduce((a, b) => a + b, 0) / l.length; };
  if (by.length < 2) return { not: 'one number of places only' };
  const short = runs.find((r) => !(r.far >= many));
  if (short) return { not: `${short.far} people stood out there, not ${many}` };
  const people = many - few, draws = mean(many, 'draws') - mean(few, 'draws'), ms = mean(many, 'p50') - mean(few, 'p50');
  if (!(draws >= people * 3)) return { not: `${people} places more and only ${Math.round(draws)} draws more: they were not drawn, or not counted` };
  return { people, draws, ms, each: ms / people };
}

/** Who of `far` ([id, distance] of each player past the range) has a place at each look, and how often one of them has lost it by the next. */
export function lost(looks, places = PLACES) {
  const near = looks.map((l) => [...l].sort((a, b) => a[1] - b[1]).slice(0, places).map(([id]) => id));
  return near.slice(1).reduce((n, now, i) => n + near[i].filter((id) => !now.includes(id) && looks[i + 1].some(([other]) => other === id)).length, 0);
}

const FRAMES = (ms) => `new Promise(function(r){var d=[],last=null,end=performance.now()+${ms};requestAnimationFrame(function f(t){if(last!==null)d.push(t-last);last=t;if(t<end)requestAnimationFrame(f);else r(JSON.stringify(d));});})`;

export default async function run(ctx) {
  mkdirSync(OUT, { recursive: true });
  const price0 = PRICE.length > 0, tier = price0 && /^(low|mid)$/.test(process.env.S2189_TIER ?? 'mid') ? process.env.S2189_TIER ?? 'mid' : 'low';
  const v = verdicts(ctx, price0 ? { 15123: 'more places, more people drawn in the distance: the price is one' } : FILM ? {
    15126: 'two films of a crowd in which far places change hands' } : {
    15121: 'a friend past the range is drawn on the low setting',
    15122: 'the control: without far places the same picture shows nobody',
  });
  await v.play(async () => {
    let bots, gone;
    const said = [];
    const viewer = (name, places, look = '') => v.need(`A with ${places} far places`, async () => {
      const c = await ctx.launchClient(name, `&tier=${tier}${look}`, { ...BOOT, chromeArgs: ['--disable-gpu-vsync', '--disable-frame-rate-limit'],
        ...(places === PLACES && !price0 ? {} : { newDocScript: settingsScript([['Game', 'far players', String(places)], ...(price0 ? [['Game', 'actors processing range', '3072']] : [])]) }) });
      await c.dismissTour().catch(() => {});
      assert.equal(await settingOf(c, 'far players'), String(places), 'what the engine was given (none: a page without finding 1512)');
      assert.equal(await settingOf(c, 'actors processing range'), '3072', 'the low setting\'s range');
      const clock = await pinHour(ctx, c, 12);
      assert.ok(!clock.problem, clock.problem);
      assert.equal((await forceWeather(ctx, c, REGIONS.slice(0, 1), WEATHER.clear)).length, 1, 'clear weather');
      await setupCamera(ctx, c);
      // The rest to noon had begun fog on 60271e3a (12-23); a script's weather waits behind a change under way, and the control's pictures went white.
      const sky = await awaitSky(ctx, c, WEATHER.clear, { reforce: () => forceWeather(ctx, c, REGIONS.slice(0, 1), WEATHER.clear) });
      assert.ok(sky.arrived, `clear weather did not come in ${sky.waitedS} s`);
      const pin = await pinViewDistance(ctx, c, { to: 'max' });
      assert.ok(pin.ok && Number(pin.pinned.vd) >= LAND, pin.problem ?? `the land is drawn to ${pin.pinned.vd} only`);
      await snapTo(ctx, c, VIEWER, { within: 60, what: 'the rise' });
      return c;
    });
    const aim = async (c) => {
      const d = Math.hypot(FRIEND.x - VIEWER.x, FRIEND.y - VIEWER.y), ux = (FRIEND.x - VIEWER.x) / d, uy = (FRIEND.y - VIEWER.y) / d;
      await c.cmd(`face:${(FRIEND.x + uy * SIDE).toFixed(1)},${(FRIEND.y - ux * SIDE).toFixed(1)},${FRIEND.z - 32}`);
      await settleScene(ctx, c, { minS: 25, quietS: 4, capS: 45 }); // the weather's change is over by then too
    };
    /** Three pictures without B, three with, three without. */
    const look = async (c, b, name) => {
      const id = String(await b.eval('window.omw.state.playerId'));
      const place = async (p) => {
        await snapTo(ctx, b, p, { within: 100, what: p === FRIEND ? 'in A\'s view' : 'behind A' });
        await c.waitFor(`(function(){var p=JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(id)}];return !!p&&!p.dead&&Math.hypot(p.x-(${p.x}),p.y-(${p.y}))<120;})()`, STEP, 'B\'s body on A\'s page has gone along');
        await ctx.sleep(2_000);
      };
      const shoot = async (what) => {
        const got = [];
        for (let i = 0; i < 3; i++) { const f = join(OUT, `${name}-${what}-${i}.png`); await c.screenshot(f); got.push(decodePng(readFileSync(f))); await ctx.sleep(400); }
        return median3(got);
      };
      await place(AWAY); const before = await shoot('before');
      await place(FRIEND); const there = await shoot('there');
      const p = JSON.parse(await c.eval('window.omw.state.puppets||"{}"'))[id], me = await poseNow(c), off = Math.hypot(p.x - me.x, p.y - me.y);
      assert.ok(off > RANGE * 1.1 && off < LAND * 0.88, `B is ${Math.round(off)} units from A: not between the range and the land's end`);
      await place(AWAY); const after = await shoot('after');
      await place(FRIEND);
      const seen = { there: changed(there, [before, after]), still: changed(before, after) };
      ctx.log(`${name}: B ${Math.round(off)} units off; ${seen.there} pixels differ with B there, ${seen.still} without`);
      return seen;
    };
    const verdict = (n, seen, wanted) => {
      let not = null;
      try { not = judge(seen, wanted); } catch (e) { v.fail(n, e.message); return; }
      if (not) v.skip(n, not); else v.ok(n);
    };
    /** 30 s of frames, and how many players stand out there. */
    const price = async (c, name, want = BOTS) => {
      const far = async () => { const me = await poseNow(c); return Object.values(JSON.parse(await c.eval('window.omw.state.puppets||"{}"'))).map((p) => Math.hypot(p.x - me.x, p.y - me.y)).filter((d) => d > RANGE && d < LAND).length; };
      for (const until = Date.now() + 60_000; await far() < want && Date.now() < until && gone === undefined;) await ctx.sleep(1_000);
      const n0 = await far(), f = frameSummary(JSON.parse(await c.evalAsync(FRAMES(30_000)))), n1 = await far();
      const perf = JSON.parse(String(await c.eval('JSON.stringify(globalThis.__omwWgpuPerf||null)')) || 'null');
      ctx.log(`NOTE ${name}: ${n0} to ${n1} players between ${RANGE} and ${LAND} units; p50 ${f.p50} ms, p95 ${f.p95} ms, ${f.frames} frames, draws ${Math.round(perf?.draws ?? NaN)}, GPU ${perf?.gpuMs ?? '?'} ms${gone === undefined ? '' : `; THE BOTS HAD LEFT (${gone}): ${said.join('').slice(-300)}`}`);
      return { p50: f.p50, draws: perf?.draws ?? NaN, far: Math.min(n0, n1) };
    };

    const crowd = (n, minutes) => {
      bots = spawn('npx', ['tsx', 'bots/soak.ts', '--attach', String(ctx.serverPort), '--onecell', '--cellkey', BOT_CELL, '--layout', 'cluster', '--bots', String(n), '--minutes', String(minutes), '--no-join-probe', '--prefix', 'across_'],
        { cwd: join(ROOT, 'server'), stdio: ['ignore', 'pipe', 'pipe'] });
      for (const s of [bots.stdout, bots.stderr]) s.on('data', (d) => said.push(String(d)));
      bots.on('exit', (code) => { gone = code ?? -1; });
    };

    try {
      if (price0) {
        const runs = [], most = Math.max(...PRICE);
        crowd(PRICE_BOTS, 4 + 4 * PRICE.length);
        for (const [i, places] of PRICE.entries()) {
          const c = await viewer(`across-p${i}`, places);
          await aim(c);
          runs.push({ places, ...await price(c, `${places} far places, ${tier}`, most) });
          await c.close();
        }
        const said1 = priceOf(runs);
        if (said1.not) v.skip(15123, said1.not);
        else v.ok(15123, `PRICE on ${tier}: ${said1.people} people more in the distance cost ${said1.ms.toFixed(2)} ms a frame and ${Math.round(said1.draws)} draws, ${said1.each.toFixed(3)} ms each`);
        return;
      }
      if (FILM) {
        crowd(PRICE_BOTS, 12);
        const n = [];
        for (const [side, look] of [['before', '&farleave=0'], ['after', '&farleave=1']]) {
          const c = await viewer(`across-${side}`, PLACES, look);
          await aim(c);
          await price(c, `before the film "${side}"`, PLACES * 3);
          await c.cmd(`walk:1,0,${(FILM_S + 3) * 1000}:run`); // sideways, so that all stay in view
          await ctx.sleep(1_000);
          const looks = [], until = Date.now() + FILM_S * 1000, film = c.evalAsync(clipScript(FILM_S));
          while (Date.now() < until) {
            const me = await poseNow(c);
            looks.push(Object.entries(JSON.parse(await c.eval('window.omw.state.puppets||"{}"'))).map(([id, p]) => [id, Math.hypot(p.x - me.x, p.y - me.y)]).filter(([, d]) => d > RANGE && d < LAND));
            await ctx.sleep(500);
          }
          const webm = Buffer.from(await film, 'base64');
          assert.ok(webm.length > 20_000, `the film "${side}" has only ${webm.length} bytes`);
          writeFileSync(join(OUT, `${side}.webm`), webm);
          n.push(lost(looks));
          ctx.log(`${side}.webm: a far place was lost ${n.at(-1)} times by somebody who was still out there`);
          await c.close();
        }
        if (Math.min(...n) < 2) v.skip(15126, `far places were lost ${n.join(' and ')} times: these films show nothing`);
        else v.ok(15126, `lost ${n.join(' and ')} times`);
        return;
      }
      const [a, b] = await Promise.all([viewer('across-a', PLACES), v.need('B', () => ctx.launchClient('across-b', '&tier=low', BOOT))]);
      await v.need('a party of two', () => partyUp(ctx, a, [[b, 'across-b']]));
      await aim(a);
      verdict(15121, await v.need('the pictures', () => look(a, b, 'on')), true);
      crowd(BOTS, 7);
      await price(a, `${PLACES} far places`);
      await a.close();

      const c = await viewer('across-c', 0);
      await aim(c);
      verdict(15122, await v.need('the pictures without far places', () => look(c, b, 'off')), false);
      await price(c, 'no far places');
    } finally { if (bots && gone === undefined) bots.kill('SIGTERM'); }
  });
}
