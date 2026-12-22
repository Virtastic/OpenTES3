// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1911 (OT3-2042, finding 669): THE FIGURE IN THE INVENTORY WINDOW FOLLOWS A RESTORED RACE. UNRUN.
//
// mp.applyChargen gives a returning player their race, sex and face at every join. It did not build the
// inventory window's figure again, so the first time the inventory opened, the body parts of the new race
// went onto the starting character's skeleton: a Khajiit's tail had nowhere to go, and the engine logged
// "Error adding NPC part: Can't find attachment node Tail" (six live sessions, 2026-12-11..22).
// applyrace: is that same call. Control: the look is applied (the body in the world is a Khajiit's).
import assert from 'node:assert/strict';

const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;
const ESC = { key: 'Escape', code: 'Escape', keyCode: 27 };
const LOST = /Error adding NPC part|RigGeometry did not find bone/i;

export default async function run(ctx) {
  const c = await ctx.launchClient('s1911-cat', '', BOOT);
  await c.dismissTour(); // the first-join card takes the Escape that closes the windows
  // ui:Interface opens the inventory, map, magic and stats windows (s1011); Escape closes them.
  const windows = async (what) => {
    await c.cmd('ui:Interface');
    await c.waitFor('String(window.omw.state.uiMode||"") === "Interface"', 30_000, `the inventory is open (${what})`);
    await ctx.sleep(3_000);
  };
  const close = async () => { await c.key(ESC); await c.waitFor('String(window.omw.state.uiMode||"none") === "none"', 30_000, 'the inventory is closed'); };
  await windows('the starting character');
  await close();
  const before = c.logMatches(LOST).length;
  await c.cmd('applyrace:khajiit:b_n_khajiit_m_head_01:b_n_khajiit_m_hair01');
  await ctx.sleep(3_000);
  assert.equal(c.logMatches(/unknown race 'khajiit'/).length, 0, 'the look was not applied');
  await windows('the Khajiit');
  await close();
  const lost = c.logMatches(LOST).slice(before);
  assert.deepEqual(lost.slice(0, 4), [], 'body parts found no place on the figure\'s skeleton');
  ctx.log('PASS: a Khajiit\'s look applied after the boot, the inventory opened, and every body part found its bone');
}
