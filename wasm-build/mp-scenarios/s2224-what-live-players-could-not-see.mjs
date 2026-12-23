// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2224 (OT3-3246, finding 1681): THE LOSSES LIVE PLAYERS HAD THAT NO OTHER SCENARIO SHOWS, one VERDICT line each. The list with the live numbers
// is docs/graphics-overhaul/missing-textures-checklist.md; the rest of it is s2003, s1999, s1715, s2205, s2148, s1911, s1712 and s2135.
//   1681  (OT3-1800, OT3-1834; 15 live sessions) Enchanted and mended gear, torches and lanterns were not drawn on WebGPU, and an
//         inventory opened with some of them on threw the page over to WebGL2. OUTFITS holds one thing for every kind of
//         material a worn or held thing of the game has. Each outfit is worn in the world, then on the figure of the inventory
//         window: no shader is missing or stood in for, no draw is left out, the figure is there, the page stays on WebGPU.
//   1680  (OT3-2979) What a page lacked is in the server's log when the player leaves: the "[miss] ... end=1" line arrives and
//         holds zeros for this session. That is the line the release is judged by.
//   664   (OT3-1983; 16 live sessions, 15 of them on WebGPU) The pages of books in the free demo: the journal's page is a
//         compressed texture of 500 x 256. Once on each renderer: the page is parchment and the engine did not drop it.
// NOT HERE: a card without EXT_clip_control (s1999), a real enchantment's sparkle (only that it is drawn), Firefox.
// RETAIL DATA, the sim peer, a WebGPU container, TEST_HOOKS (equip:, cam:3p, ui:). About 8 minutes, a guess. Unrun at commit time.
//   HARNESS_RENDERER=webgpu HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS=s2224 ... bash ci/jenkins/run-harness.sh
// Out: harness-out/s2224/<outfit>-worn.png, <outfit>-figure.png, book-<renderer>-<before|after>.png
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng } from '../image-diff.mjs';
import { FIGURE_MIN, figureShare } from '../webgpu-accept.mjs';
import { acceptSkip, bootClient } from './_abrun.mjs';
import { verdicts } from './_verdicts.mjs';
import { WGSL_GAP, decision, healthWindows, lines } from './_wgproof.mjs';

const OUT = join(dirname(dirname(dirname(fileURLToPath(import.meta.url)))), 'wasm-build', 'harness-out', 's2224');
export const managedPeer = true;
export const windowSize = '1280,720'; // FIGURE_BOXES are measured on it
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const CLAIMS = {
  1681: 'every kind of worn and held thing is drawn on WebGPU, in the world and on the figure',
  1680: 'the server\'s log says on leaving that the page lacked nothing',
  664: 'the pages of the demo\'s journal are there on both renderers',
};
/** [record, slot] (types.Actor.EQUIPMENT_SLOT). server/test/s2224plan.test.ts holds them against the game's files. */
export const OUTFITS = {
  // a mirror (environment map), blended, blended with holes, a part without a texture, flames that add and smoke that does not
  torch: [['ebony_cuirass_soscean', 1], ['daedric_helm_clavicusvile', 0], ['indoril_almalexia_boots', 7], ['fiend tanto', 16], ['torch', 17]],
  // fur with holes and no blending, a burning blade, blended glass around a flame
  lantern: [['bm bear helmet eddard', 0], ['indoril_almalexia_gauntlet_l', 5], ['indoril_almalexia_gauntlet_r', 6], ['sword of almalexia', 16], ['light_com_lantern_01', 17]],
  // particles with a glow map of their own, plain cloth and steel under an enchantment
  shield: [['bm_bear_helmet_snow', 0], ['bm_mace_aevar_uni', 16], ['robe of st roris', 11], ['shield_of_light', 17]],
};
/** The left page of the journal, which is empty in a new game. */
export const PAGE_BOX = { x: 0.34, y: 0.3, w: 0.11, h: 0.3 };
const STEP = 60_000;
const SPACE = { key: ' ', code: 'Space', keyCode: 32, text: ' ' };
const JOURNAL = { key: 'j', code: 'KeyJ', keyCode: 74, text: 'j' };
const mode = (want) => `String(window.omw.state.uiMode||"none") === "${want}"`;
const NPOT = /not a power of two/i;

/** The last "[miss] ... end=1" of a server log: { tex, mesh, gpu, land, run, now, renderer } or null. Pure. */
export function endLine(log) {
  const all = [...String(log).matchAll(/\[miss\] tex=(\d+) mesh=(\d+) gpu=(\d+)\/(\d+) (\S+) \d+s land=(\d+) run=(\d+) wait=(\d+) now=(\d) end=1/g)];
  if (!all.length) return null;
  const [, tex, mesh, gpu, windows, renderer, land, run, wait, now] = all.at(-1);
  return { tex: +tex, mesh: +mesh, gpu: +gpu, windows: +windows, land: +land, run: +run, wait: +wait, now: +now, renderer };
}

export const JUDGE = {
  /** One outfit in one place. `gaps`: the engine's lines about a shader that is not there; `health`: the worst 5 s window. */
  1681({ where, gaps, health, figure, chosen }) {
    assert.equal(chosen, 'webgpu', `${where}: the page left WebGPU`);
    assert.deepEqual(gaps, [], `${where}: a shader is missing`);
    assert.ok(health, `${where}: the engine sent no numbers`);
    for (const k of ['missModules', 'missTextures', 'skippedDraws', 'texSkipped', 'asyncFail']) assert.equal(health[k], 0, `${where}: ${k}`);
    if (figure !== undefined) assert.ok(figure >= FIGURE_MIN, `${where}: the figure fills ${Math.round(figure * 1000) / 10} % of its box`);
  },
  1680(end) {
    assert.ok(end, 'no "[miss] ... end=1" line reached the server');
    assert.equal(end.renderer, 'webgpu');
    assert.ok(end.windows > 5, `only ${end.windows} windows were counted`);
    for (const k of ['tex', 'mesh', 'land', 'now']) assert.equal(end[k], 0, `${k}=${end[k]} on leaving`);
    assert.ok(end.gpu <= 1, `something was drawn without its texture or shader in ${end.gpu} windows`); // the first may be caught half loaded
  },
  /** The page's place before the journal opened, and with it open. Parchment is about 243, 237, 215 in the texture itself. */
  664({ renderer, before, after, dropped }) {
    assert.deepEqual(dropped, [], `${renderer}: the engine would not take a texture`);
    assert.ok(Math.abs(after.meanLum - before.meanLum) > 5 || after.dominant !== before.dominant, `${renderer}: nothing changed, the journal did not open`);
    const [r, g, b] = after.dominantRgb;
    assert.ok(after.meanLum > 180 && r >= 200 && r >= b && g >= b, `${renderer}: no parchment behind the text: mean ${Math.round(after.meanLum)}, most ${after.dominantRgb}`);
  },
};

async function gear(ctx, v) {
  const c = await v.need('a player on WebGPU', () => bootClient(ctx, 'webgpu', 's2224-gear'));
  const shot = async (name) => { const f = join(OUT, `${name}.png`); await c.frameStats({ x: 0, y: 0, w: 1, h: 1 }, f); return f; };
  await c.cmd('cam:3p');
  await healthWindows(ctx, c, 2); // the arrival's own windows are not the gear's
  for (const [name, things] of Object.entries(OUTFITS)) {
    await v.beat([1681], name, async () => {
      const from = lines(c).length;
      const gaps = () => lines(c).slice(from).filter((l) => WGSL_GAP.test(l)).map((l) => l.trim());
      for (const [id, slot] of things) {
        await c.cmd(`equip:${id}:${slot}`);
        await c.waitFor(`String(window.omw.state.equippedIds||"").toLowerCase().indexOf(${JSON.stringify(id.toLowerCase())}) >= 0`, 30_000, `${id} is on`);
      }
      await ctx.sleep(3_000); // its files, and the shaders it is the first to ask for
      const world = await healthWindows(ctx, c, 2);
      await shot(`${name}-worn`);
      JUDGE[1681]({ where: `${name}, in the world`, gaps: gaps(), health: world, chosen: (await decision(c))?.chosen });
      await c.cmd('ui:Interface');
      await c.waitFor(mode('Interface'), 30_000, 'the inventory is open');
      await ctx.sleep(3_000);
      const doll = await healthWindows(ctx, c, 2);
      const figure = figureShare(decodePng(readFileSync(await shot(`${name}-figure`))), 'inventory');
      ctx.log(`  ${name}: figure ${Math.round(figure * 1000) / 10} % of its box; ${JSON.stringify(doll)}`);
      JUDGE[1681]({ where: `${name}, on the figure`, gaps: gaps(), health: doll, figure, chosen: (await decision(c))?.chosen });
    });
    await c.cmd('svc:close:Interface');
    await c.waitFor(mode('none'), 30_000, 'the inventory is closed').catch(() => {});
  }
  await v.beat([1680], 'leaving the page', async () => {
    const { mark } = ctx.serverLogSince(0);
    await c.eval('window.__omwAllowLeave = true; setTimeout(function(){ location.href = "about:blank"; }, 50); 1');
    let end = null;
    for (const by = Date.now() + 20_000; !end && Date.now() < by; await ctx.sleep(1_000)) end = endLine(ctx.serverLogSince(mark).text);
    ctx.log(`  the last line of the page: ${JSON.stringify(end)}`);
    JUDGE[1680](end);
  });
  c.close();
}

async function book(ctx, v, renderer) {
  await v.beat([664], `the journal on ${renderer}`, async () => {
    const c = await ctx.launchClient(`s2224-book-${renderer}`, '', { rawPath: `/index.html?nomw&renderer=${renderer}`, renderer, noAuto: true, noJoin: true });
    try {
      await c.waitFor('window.__omwBoot && window.__omwBoot.firstFrame !== undefined', bootTimeoutMs, 'first frame');
      await c.eval("document.getElementById('canvas').focus(); 1");
      const running = '!!(window.Module && Module.__omwRunning)';
      for (const by = Date.now() + STEP; !(await c.eval(running)) && Date.now() < by; await ctx.sleep(3_000)) await c.key(SPACE);
      assert.ok(await c.eval(running), 'the demo never started');
      await c.dismissTour(2_000).catch(() => {}); // no card is due in the demo; one that comes up is not the picture
      await ctx.sleep(8_000);
      const before = await c.frameStats(PAGE_BOX, join(OUT, `book-${renderer}-before.png`));
      await c.key(JOURNAL);
      await ctx.sleep(4_000);
      const after = await c.frameStats(PAGE_BOX, join(OUT, `book-${renderer}-after.png`));
      ctx.log(`  the page's place on ${renderer}: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
      JUDGE[664]({ renderer, before, after, dropped: lines(c).filter((l) => NPOT.test(l)).slice(0, 3).map((l) => l.trim()) });
    } finally { c.close(); }
  });
}

export default async function run(ctx) {
  const why = acceptSkip(ctx);
  if (why) { ctx.log(`SKIP: ${why}`); return; }
  mkdirSync(OUT, { recursive: true });
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    await gear(ctx, v);
    for (const r of ['webgpu', 'webgl2']) await book(ctx, v, r);
  });
}
