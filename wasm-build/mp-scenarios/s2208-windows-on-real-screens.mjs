// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2208: PICTURES OF THE WINDOWS ON TWO REAL SCREENS (OT3-2956; docs/graphics-overhaul/interface-on-real-screens.md). For looking at, no verdict on the look.
//   small  911 x 422 CSS px at ratio 1.5 (a 1366x768 laptop, browser zoom 150 %): the race menu and Options. Right: both whole, with OK and the tabs.
//   dense  2560 x 1305 at ratio 1.5 (4K at 150 %): a journal page and the inventory, for how soft the text is today.
//   exact  1707 x 870 at ratio 1.5 (a 2560 wide screen at 150 %, 2560.5 pixels): small enough to be drawn pixel by pixel; no soft band in the middle (OT3-1521).
// PASS = the pictures were taken with their window open and the page had that size. The size is set over CDP and the page loaded again, as a
// player's page starts in it. SEAMS: ui: opens the windows, quest: writes the journal page. Options is a real click in the main menu.
// S2208_SCREENS=small takes the first alone. One client, about 4 minutes, estimated. Pictures: harness-out/s2208/.
// RETAIL DATA + managed peer + TEST_HOOKS; `small` is right only on an engine with 73dc00289. Unrun at commit time.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareImages, decodePng } from '../image-diff.mjs';
import { GUI_BOOT_QUERY, GUI_CELL, menuScanPoints } from '../webgpu-accept.mjs';
import { closeWindows } from './_dayone.mjs';
import { reloadPage } from './_journey.mjs';
import { stageByHook } from './_mq.mjs';
import { RETAIL } from './_phase.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 14 * 60_000;
export const windowSize = '1280,720';
/** Panels over a dark shop: one flat colour can fill most of a picture here (finding 1771's rule is for the world). */
export const allowFlatPictures = 'the windows cover the world in these pictures';
export const SCREENS = {
  small: { width: 911, height: 422, dpr: 1.5, shots: ['ChargenRace', 'options'] },
  dense: { width: 2560, height: 1305, dpr: 1.5, shots: ['Journal', 'Interface'] },
  exact: { width: 1707, height: 870, dpr: 1.5, shots: ['Journal', 'Interface'] },
};
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'harness-out', 's2208');
/** Options covers most of a small screen; a button lit by the mouse is a few hundredths. */
const CHANGED = 0.2;
const ESC = { key: 'Escape', code: 'Escape', keyCode: 27, text: '' };

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  mkdirSync(OUT, { recursive: true });
  const names = (process.env.S2208_SCREENS || Object.keys(SCREENS).join(',')).split(',');
  for (const n of names) assert.ok(SCREENS[n], `S2208_SCREENS: "${n}" is none of ${Object.keys(SCREENS).join(', ')}`);
  const c = await ctx.launchClient('screen', GUI_BOOT_QUERY, { startCell: GUI_CELL, retail: true, joinTimeoutMs: 420_000 });
  const mode = async () => String(await c.eval('window.omw.state.uiMode||"none"'));
  const until = async (want, ms) => { for (const end = Date.now() + ms; Date.now() < end; await ctx.sleep(250)) if (want(await mode())) return true; return false; };
  /** Options: down the main menu's buttons with the mouse until a click changes the picture and leaves the menu's mode (Options has no mode of its own). */
  const options = async () => {
    const file = join(OUT, 'menu.png'), picture = async () => { await c.screenshot(file); return decodePng(readFileSync(file)); };
    let menu = null;
    for (const p of menuScanPoints()) {
      if ((await mode()) !== 'MainMenu') {
        await c.eval(`document.getElementById('canvas').focus()`);
        await c.key(ESC);
        if (!await until((m) => m === 'MainMenu', 6_000)) continue;
        await ctx.sleep(1_500);
        menu = null;
      }
      menu ??= await picture();
      await c.clickCanvas(p.fx, p.fy);
      await ctx.sleep(1_200);
      if ((await mode()) === 'MainMenu' && compareImages(menu, await picture()).diffShare > CHANGED) return true;
    }
    return false;
  };
  const problems = [];
  for (const name of names) {
    const s = SCREENS[name];
    await c.cdp('Emulation.setDeviceMetricsOverride', { width: s.width, height: s.height, deviceScaleFactor: s.dpr, mobile: false, screenWidth: s.width, screenHeight: s.height });
    await reloadPage(c);
    await c.dismissTour().catch(() => {});
    const page = await c.eval('[innerWidth, innerHeight, devicePixelRatio].join(" x ")');
    const canvas = await c.eval('(function(){var k=document.getElementById("canvas"),r=k.getBoundingClientRect();return k.width+"x"+k.height+" shown at "+Math.round(r.width)+"x"+Math.round(r.height);})()');
    ctx.log(`${name}: page ${page}, canvas ${canvas}, scale of the interface ${await c.eval('String(window.__guiScale)')}`);
    if (page !== `${s.width} x ${s.height} x ${s.dpr}`) { problems.push(`${name}: the page is ${page}`); continue; }
    for (const shot of s.shots) {
      try {
        await closeWindows(ctx, c);
        if (shot === 'Journal') await stageByHook(ctx, c, 'a1_1_findspymaster', 1, 'a page to read');
        if (shot === 'options') assert.ok(await options(), `no click in the main menu opened Options (${await mode()})`);
        else { await c.cmd(`ui:${shot}`); assert.ok(await until((m) => m === shot, 15_000), `the window never came up (${await mode()})`); }
        await ctx.sleep(3_000);
        await c.screenshot(join(OUT, `${name}-${shot.toLowerCase()}.png`));
        ctx.log(`  ${name}-${shot.toLowerCase()}.png`);
      } catch (e) { problems.push(`${name} ${shot}: ${String(e?.message ?? e).split('\n')[0]}`); }
    }
    await closeWindows(ctx, c).catch(() => {});
  }
  assert.deepEqual(problems, []);
  ctx.log(`PASS: the pictures are in ${OUT}`);
}
