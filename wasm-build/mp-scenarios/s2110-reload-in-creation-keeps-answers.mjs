// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2110: A PAGE RELOADED IN CHARACTER CREATION OFFERS THE ANSWERS AGAIN (finding 1213, OT3-2365).
// A new character is named and given a race, class and birthsign (rows far from the template's), then the page
// is reloaded. The opening starts again: on the ship, in creation, with nothing applied yet. Every window is
// then confirmed WITHOUT choosing anything in it, and the character must be the one chosen before.
// Seam: race, class and sign windows are opened by the ui: hook (the walk to the people who ask is s590's).
//
// RETAIL DATA REQUIRED. Engine with OT3-2365 (C++ rebake and the page).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { answerBoxes, chargenNameOwn, chargenPicks, uiModeOf, whoami } from './_dayone.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
export const windowSize = '1280,720';
export const bootTimeoutMs = 420_000;
const NAME = 'Again';

// Only the OK button, rightmost of the bottom row; no click in the list.
async function okOnly(ctx, c, mode, w, h, fixed) {
  await answerBoxes(ctx, c);
  for (let i = 0; i < 3 && (await uiModeOf(c)) !== mode; i++) {
    await c.cmd(`ui:${mode}`);
    await c.waitFor(`window.omw.state.uiMode === ${JSON.stringify(mode)}`, 15_000, `${mode} opened`).catch(() => {});
  }
  assert.equal(await uiModeOf(c), mode, `the ${mode} window never opened`);
  await ctx.sleep(800);
  const tries = fixed ? [fixed] : [14, 22, 30, 38].flatMap((dx) => [12, 18, 24].map((dy) => [w - dx, h - dy]));
  for (const [x, y] of [...tries, ...tries]) {
    const p = await c.eval(`(function(){ var cv = document.getElementById('canvas'), r = cv.getBoundingClientRect();
      return { x: r.left + (Math.floor((cv.width - ${w}) / 2) + ${x}) * r.width / cv.width, y: r.top + (Math.floor((cv.height - ${h}) / 2) + ${y}) * r.height / cv.height }; })()`);
    await c.clickAt(p.x, p.y);
    await ctx.sleep(1000);
    if ((await uiModeOf(c)) !== mode) return;
    await answerBoxes(ctx, c);
  }
  throw new Error(`no click on ${mode}'s OK button closed it`);
}

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  const charId = 'c' + randomBytes(12).toString('hex');
  const a = await ctx.launchClient('again', '', { retail: true, newGame: true, joinTimeoutMs: 420_000, charId });
  await a.dismissTour(15_000);
  const template = await whoami(a);
  await chargenNameOwn(ctx, a, NAME);
  await chargenPicks(ctx, a, 54); // the fourth row of each list
  const chosen = await whoami(a);
  ctx.log(`template ${JSON.stringify(template)}, chosen ${JSON.stringify(chosen)}`);
  assert.equal(chosen.name, NAME);
  assert.ok(chosen.race !== template.race && chosen.class !== template.class, 'the choices differ from the template, or this proves nothing');

  await a.eval('window.__omwAllowLeave = true');
  await a.reload();
  await a.waitFor("window.omw && window.omw.state && window.omw.state.state === 'Joined' && window.omw.state.cell", 420_000, 'the reloaded page is in the world');
  assert.equal(String(await a.eval('window.omw.state.cell')).toLowerCase(), 'imperial prison ship', 'the opening starts again');
  assert.notEqual(await a.eval('window.omw.state.chargenDone'), '1', 'still in creation');
  await a.dismissTour(15_000);
  const fresh = await whoami(a);
  assert.equal(fresh.race, template.race, 'nothing is applied before the player confirms it');

  await chargenNameOwn(ctx, a, ''); // Enter alone: an empty field would refuse it
  await okOnly(ctx, a, 'ChargenRace', 640, 433, [616, 411]);
  await okOnly(ctx, a, 'ChargenClassPick', 491, 316);
  await okOnly(ctx, a, 'ChargenBirth', 527, 378);
  const again = await whoami(a);
  ctx.log(`after the reload ${JSON.stringify(again)}`);
  for (const k of ['name', 'race', 'class', 'sign']) assert.equal(again[k], chosen[k], `the ${k} window did not offer the answer given before the reload`);
  assert.deepEqual(a.luaErrors(), [], 'no Lua error');
}
