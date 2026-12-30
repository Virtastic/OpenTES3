// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2451: SCREENS (PICTURES 9a and 9c), one player on the crab's shore at noon under a clear sky.
//   3672  a 4K screen at 100 % and at 150 % (OT3-1521, OT3-3672): the journal's letters and the edges of Seyda Neen's roofs against the sky, cut out point by point. WANTED: one drawn picture of each size;
//         no letters or no roof in the piece that was cut out = NOT JUDGED; the log says how many points were drawn for each point of the screen (0.72 at 4K today). How sharp it looks is for the eye.
//   3673  the shadows after five seconds in a very low window, 1920 x 470, and back, without loading the page again. WANTED: a map as fine as before. The control is the same stand without a change of the window, just before. NOT JUDGED: the map wandered by itself there, or the low window
//         did not make it coarser, so there was nothing to come back from.
//         BEFORE THE MEND (0feb31c8f, ot3-jan-screens): two to four times as coarse, so red. AFTER: green.
//   1521  the same window dragged to a screen of 150 %: a journal page before, after, and after the page was loaded again. WANTED: as sharp after as after a new load, which is the control. The page before, on the plain screen, is for the eye.
// LOOK: harness-out/s2451/<renderer>/<part>-*.png; <part>-*-1to1.png is a piece of the picture as large as it was drawn.
// ONLY: S2451_ONLY=3673. SEAMS: quest: writes the page, ui: opens the journal, snapto:, face:, the size is set over CDP. RETAIL DATA + managed peer + TEST_HOOKS (3673 reads the engine's counters). Unrun at commit time.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng } from '../image-diff.mjs';
import { closeWindows } from './_dayone.mjs';
import { reloadPage } from './_journey.mjs';
import { stageByHook } from './_mq.mjs';
import { Unjudged, runParts } from './_parts.mjs';
import { SEYDA } from './_phase.mjs';
import { RENDERER, RULES, SHORE, hour, look, players, stand } from './_shore.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;
export const windowSize = '1280,720';
export const serverRules = RULES;
/** Two pages of a journal can fill most of a picture. */
export const allowFlatPictures = 'the journal covers the world in some of these pictures';
export const CLAIMS = {
  3672: 'letters and roofs on a 4K screen are photographed point by point',
  3673: 'after a low window the shadows are as fine again as before',
  1521: 'the letters are as sharp after a move to a dense screen as after a new load',
};
export const ORDER = [3672, 3673, 1521], EXTRA = [], NEEDS = {};
export const LIMIT_MS = { 3672: 12 * 60_000, 3673: 10 * 60_000, 1521: 10 * 60_000 };
export const LOOKS = { 3672: [['a1_1_findspymaster'], [], /never/], 3673: [[], [], /never/], 1521: [['a1_1_findspymaster'], [], /never/] };
/** [CSS width, CSS height, density]. A browser's bars take 135 points of a 2160 high screen. */
export const UHD = { whole: [3840, 2025, 1], half: [2560, 1305, 1.5] };
export const WIDE = [1920, 945, 1], LOW = [1920, 470, 1], DENSE = [1280, 630, 1.5], PLAIN = [1280, 630, 1];
/** The town from the shore: roofs stand against the sky a little above the horizon. */
export const TOWN = { x: -11300, y: -70900, z: 700 };
/** A map may be this much coarser than the one before; and it may not wander by more than this without a change of the window. */
export const SAME = 1.15;
/** The share of the sharpness of a new load that is still "as sharp". */
export const SHARP = 0.85;

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'harness-out', 's2451', RENDERER);

/** What the engine says of its shadow maps before, after a wait without a change, in the low window, and after it: { wrong: null or what }, or { unjudged }. A map's side is what one of its points covers (units). */
export function coarser(before, still, low, after) {
  const more = (x, y) => Math.max(x.texel / y.texel, x.texel0 / y.texel0), drift = Math.max(more(still, before), more(before, still));
  if (drift > SAME) return { unjudged: `the shadows changed ${drift.toFixed(1)} times over without a change of the window` };
  if (more(low, before) <= SAME) return { unjudged: `the low window did not make the shadows coarser (${more(low, before).toFixed(2)}): there is nothing to come back from` };
  const worst = more(after, { texel: Math.max(before.texel, still.texel), texel0: Math.max(before.texel0, still.texel0) });
  return { wrong: worst > SAME ? `a point of the shadow covers ${worst.toFixed(1)} times as much as before (${before.texel0}/${before.texel} -> ${after.texel0}/${after.texel})` : null };
}
/** How sharp a picture of letters is: the mean step between neighbours in a row, of those that are a step at all (a flat paper says nothing). */
export function edgeOf(img) {
  let sum = 0, n = 0;
  const lum = (i) => (img.data[i] * 2 + img.data[i + 1] * 5 + img.data[i + 2]) / 8;
  for (let y = 0; y < img.height; y++) for (let x = 1; x < img.width; x++) {
    const p = (y * img.width + x) * 4, d = Math.abs(lum(p) - lum(p - 4));
    if (d >= 8) { sum += d; n++; }
  }
  return n >= 200 ? sum / n : null;
}
/** The piece round (fx, fy) of `img`, at most w x h points, as they are. */
export function piece(img, fx, fy, w, h) {
  const cw = Math.min(w, img.width), ch = Math.min(h, img.height), x0 = Math.min(img.width - cw, Math.max(0, Math.round(img.width * fx - cw / 2))), y0 = Math.min(img.height - ch, Math.max(0, Math.round(img.height * fy - ch / 2)));
  const data = Buffer.alloc(cw * ch * 4);
  for (let y = 0; y < ch; y++) for (let i = 0; i < cw * 4; i++) data[y * cw * 4 + i] = img.data[((y0 + y) * img.width + x0) * 4 + i];
  return { width: cw, height: ch, data };
}

async function size(ctx, c, [width, height, density]) {
  await c.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: density, mobile: false, screenWidth: width, screenHeight: height });
  await ctx.sleep(2_000);
  const page = await c.eval('[innerWidth, innerHeight, devicePixelRatio].join(" x ")');
  if (page !== `${width} x ${height} x ${density}`) throw new Unjudged(`the page is ${page} and should be ${width} x ${height} x ${density}`);
}
/** Points drawn for each point of the screen, along one side. */
async function drawn(ctx, c, name) {
  const d = JSON.parse(await c.eval('(function(){var k=document.getElementById("canvas"),r=k.getBoundingClientRect();return JSON.stringify({w:k.width,h:k.height,share:k.width/(r.width*devicePixelRatio),gui:String(window.__guiScale)});})()'));
  ctx.log(`   ${name}: ${d.w} x ${d.h} drawn, ${d.share.toFixed(2)} of a point for each of the screen's along a side; scale of the windows ${d.gui}`);
}
/** A picture and a piece of it point by point. -> the piece */
async function shot(c, name, fx, fy, w = 960, h = 540) {
  const file = join(OUT, `${name}.png`);
  await c.screenshot(file);
  const cut = piece(decodePng(readFileSync(file)), fx, fy, w, h);
  writeFileSync(join(OUT, `${name}-1to1.png`), encodePng(cut));
  return cut;
}
async function journal(ctx, c) {
  await c.cmd('ui:Journal');
  await c.waitFor('window.omw.state.uiMode === "Journal"', 20_000, 'the journal is open');
  await ctx.sleep(3_000);
}
/** One player at noon on the shore, with a page in the journal, in a window of `screen`. */
async function one(ctx, P, tag, screen, page) {
  mkdirSync(OUT, { recursive: true });
  const [c] = await players(ctx, P, `s51${tag}`, ['a'], { steps: 0, at: 'noon' });
  await P.setup('the window', async () => {
    if (page) await stageByHook(ctx, c, 'a1_1_findspymaster', 1, 'a page to read');
    await size(ctx, c, screen);
  });
  return c;
}

export const PARTS = {
  async 3672(ctx, P) {
    const c = await one(ctx, P, 'uhd', UHD.whole, true);
    for (const [name, screen] of Object.entries(UHD)) {
      await P.setup(name, async () => {
        await closeWindows(ctx, c);
        await size(ctx, c, screen);
        await reloadPage(c); // a player's page starts in its size
        await c.dismissTour().catch(() => {});
        await hour(ctx, c, 'noon');
        await stand(ctx, c, SHORE);
        await look(c, TOWN, 0);
        await ctx.sleep(8_000);
        await drawn(ctx, c, name);
      });
      const roofs = edgeOf(await shot(c, `3672-${name}-roofs`, 0.5, 0.5));
      if (roofs === null) throw new Unjudged(`${name}: there is no edge of a roof in the piece that was cut out`);
      ctx.log(`   ${name}: the roofs' edges step by ${roofs.toFixed(1)} of 255`);
      await P.setup(`${name}: the journal`, () => journal(ctx, c));
      const edge = edgeOf(await shot(c, `3672-${name}-journal`, 0.35, 0.35));
      if (edge === null) throw new Unjudged(`${name}: there are no letters where the journal's page should be`);
      ctx.log(`   ${name}: the letters' edges step by ${edge.toFixed(1)} of 255`);
    }
  },
  async 3673(ctx, P) {
    const c = await one(ctx, P, 'low', WIDE, false);
    const stats = async (what) => {
      const s = JSON.parse(await c.eval('JSON.stringify(window.__omwShadowStats||null)'));
      if (!s?.light || !(s.texel > 0) || !(s.texel0 > 0)) throw new Unjudged(`${what}: the engine casts no sun's shadow here, or does not count them (${JSON.stringify(s)})`);
      ctx.log(`   ${what}: a point of the near map covers ${s.texel0} units, of the whole ${s.texel}`);
      return s;
    };
    // A fresh page: a shadow map only ever grew before the mend, and the shore was walked and rested on in this one.
    await P.setup('a fresh page', async () => { await reloadPage(c); await c.dismissTour().catch(() => {}); await hour(ctx, c, 'noon'); await stand(ctx, c, SHORE); await look(c, TOWN, 0); await ctx.sleep(10_000); });
    const before = await stats('before');
    await shot(c, '3673-1-before', 0.5, 0.7);
    await ctx.sleep(8_000);
    const still = await stats('without a change of the window');
    await size(ctx, c, LOW);
    await ctx.sleep(5_000);
    const low = await stats('in the low window');
    await size(ctx, c, WIDE);
    await ctx.sleep(8_000);
    const after = await stats('back in the old window');
    await shot(c, '3673-2-after', 0.5, 0.7);
    const says = coarser(before, still, low, after);
    if (says.unjudged) throw new Unjudged(says.unjudged);
    if (says.wrong) P.fault(says.wrong);
  },
  async 1521(ctx, P) {
    const c = await one(ctx, P, 'dense', PLAIN, true);
    const page = async (name) => { await P.setup(name, () => journal(ctx, c)); await drawn(ctx, c, name); const e = edgeOf(await shot(c, `1521-${name}`, 0.35, 0.35, 720, 480)); if (e === null) throw new Unjudged(`${name}: no letters in the picture`); ctx.log(`   ${name}: the letters' edges step by ${e.toFixed(1)} of 255`); return e; };
    await page('1-before');
    await size(ctx, c, DENSE);
    await ctx.sleep(3_000);
    const after = await page('2-after');
    await P.setup('a new load', async () => { await closeWindows(ctx, c); await reloadPage(c); await c.dismissTour().catch(() => {}); await ctx.sleep(3_000); });
    const fresh = await page('3-new-load');
    if (after < SHARP * fresh) P.fault(`the letters are ${Math.round(100 * after / fresh)} % as sharp as after a new load`);
  },
};

export default (ctx) => runParts(ctx, SEYDA, { id: 's2451', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2451_ONLY);
