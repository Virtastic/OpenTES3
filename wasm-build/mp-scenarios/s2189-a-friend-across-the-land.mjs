// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2189: YOU SEE YOUR FRIEND ACROSS OPEN LAND ON THE LOW SETTING (finding 1512, OT3-2725). Past "actors processing range"
// (3,584 units on low: the page asks for 3,072 and the engine takes its own lowest) other players vanished while the land
// around them was drawn. Now a few are drawn as far as the land is, 8 on low, the own party first ([Game] far players).
//   1. A (?tier=low) looks from the rise north-west of Seyda Neen at B, 4,600 units off, over open ground: three pictures
//      without B, three with B, three without. What changed where B stands is B (15121).
//   2. Eight bots join B's side of the view. Frame time and draws over 30 s: a NOTE, no verdict.
//   3. A new A with "far players = 0": the same pictures must show nobody (15122, the control: without it
//      15121 could be anything that moves there). Then the same 30 s: the price of the far bodies is the difference.
// The view distance is pinned at low's 8,192: a slow machine lowers it, and a friend past it is rightly not drawn.
// THE FREEZE of finding 1511 for a friend who is NOT drawn is s2188's; for one who is drawn, 7,400 units off, s131's.
// THE NUMBERS are this machine's, and only when nothing else runs on it; bodies in the note are counted, not assumed.
// Pictures: harness-out/s2189/. RETAIL DATA + managed peer + TEST_HOOKS; engine and page with dda0db947. Unrun at commit.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng } from '../image-diff.mjs';
import { REGIONS, SERVER_RULES, WEATHER } from '../look-ab.mjs';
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
export const timeoutMs = 14 * 60_000;
export const windowSize = '1920,1080';
export const BOTS = 8, BOT_CELL = '-2,-9';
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

const FRAMES = (ms) => `new Promise(function(r){var d=[],last=null,end=performance.now()+${ms};requestAnimationFrame(function f(t){if(last!==null)d.push(t-last);last=t;if(t<end)requestAnimationFrame(f);else r(JSON.stringify(d));});})`;

export default async function run(ctx) {
  mkdirSync(OUT, { recursive: true });
  const v = verdicts(ctx, {
    15121: 'a friend past the range is drawn on the low setting',
    15122: 'the control: without far places the same picture shows nobody',
  });
  await v.play(async () => {
    let bots, gone;
    const said = [];
    const viewer = (name, places) => v.need(`A with ${places} far places`, async () => {
      const c = await ctx.launchClient(name, '&tier=low', { ...BOOT, chromeArgs: ['--disable-gpu-vsync', '--disable-frame-rate-limit'],
        ...(places === 8 ? {} : { newDocScript: settingsScript([['Game', 'far players', String(places)]]) }) });
      await c.dismissTour().catch(() => {});
      assert.equal(await settingOf(c, 'far players'), String(places), 'what the engine was given (none: a page without finding 1512)');
      assert.equal(await settingOf(c, 'actors processing range'), '3072', 'the low setting');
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
    const price = async (c, name) => {
      const far = async () => { const me = await poseNow(c); return Object.values(JSON.parse(await c.eval('window.omw.state.puppets||"{}"'))).map((p) => Math.hypot(p.x - me.x, p.y - me.y)).filter((d) => d > RANGE && d < LAND).length; };
      for (const until = Date.now() + 60_000; await far() < BOTS && Date.now() < until && gone === undefined;) await ctx.sleep(1_000);
      const n0 = await far(), f = frameSummary(JSON.parse(await c.evalAsync(FRAMES(30_000)))), n1 = await far();
      const perf = JSON.parse(String(await c.eval('JSON.stringify(globalThis.__omwWgpuPerf||null)')) || 'null');
      ctx.log(`NOTE ${name}: ${n0} to ${n1} players between ${RANGE} and ${LAND} units; p50 ${f.p50} ms, p95 ${f.p95} ms, ${f.frames} frames, draws ${Math.round(perf?.draws ?? NaN)}, GPU ${perf?.gpuMs ?? '?'} ms${gone === undefined ? '' : `; THE BOTS HAD LEFT (${gone}): ${said.join('').slice(-300)}`}`);
    };

    try {
      const [a, b] = await Promise.all([viewer('across-a', 8), v.need('B', () => ctx.launchClient('across-b', '&tier=low', BOOT))]);
      await v.need('a party of two', () => partyUp(ctx, a, [[b, 'across-b']]));
      await aim(a);
      verdict(15121, await v.need('the pictures', () => look(a, b, 'on')), true);
      bots = spawn('npx', ['tsx', 'bots/soak.ts', '--attach', String(ctx.serverPort), '--onecell', '--cellkey', BOT_CELL, '--layout', 'cluster', '--bots', String(BOTS), '--minutes', '7', '--no-join-probe', '--prefix', 'across_'],
        { cwd: join(ROOT, 'server'), stdio: ['ignore', 'pipe', 'pipe'] });
      for (const s of [bots.stdout, bots.stderr]) s.on('data', (d) => said.push(String(d)));
      bots.on('exit', (code) => { gone = code ?? -1; });
      await price(a, '8 far places');
      await a.close();

      const c = await viewer('across-c', 0);
      await aim(c);
      verdict(15122, await v.need('the pictures without far places', () => look(c, b, 'off')), false);
      await price(c, 'no far places');
    } finally { if (bots && gone === undefined) bots.kill('SIGTERM'); }
  });
}
