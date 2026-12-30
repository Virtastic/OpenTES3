// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2198: A FILM OF THE FIRST THIRTY SECONDS AND OF FOUR DOORS, FOR THE EYE (docs/graphics-overhaul/first-thirty-seconds-and-doors.md, section 2:
// eight things that may come late, flash or be drawn wrong first; nobody has ever seen them on pictures). On the low tier, then on high:
// a new player with an empty browser cache, a picture every 200 ms (film.mjs).
//   entry      from 2 s before the loading screen goes until 30 s after it: 15 s standing, then a run down the street (rows 2 and 3)
//   shop-in    into Arrille's Tradehouse, where a friend stands: 5 s (rows 2, 4, 6, 7 and 8)
//   shop-out   out again into a clear day (row 6)
//   cave-in    into Addamasartus (rows 2, 4 and 6)
//   storm-out  out of the cave into the storm: ash on low (its dust is there from the first picture), rain on high (row 5: the ground is wet at once; low has no wet ground)
// JUDGED: every place was reached and filmed. HOW IT LOOKS is for the eye: harness-out/s2198/index.html; there and in the log also every second
// or more in which the screen did not change. The zero of a door's film is the moment the page knows the new cell, a little before the screen clears.
// SEAMS (logged): ?skipintro, the first-join card hidden, snapto: before a door (its first second is the snap's), ChangeWeather. The hour is the world's own.
// NOT COVERED: the ship's hatch (row 1, s905), a slow line (everything comes from this machine), Firefox.
// Retail data + managed peer + TEST_HOOKS, idle machine (a loaded one makes its own late things). HARNESS_RENDERER=webgpu. S2198_TIERS=low,high.
// About 11 minutes for both tiers, estimated. Unrun at commit time.
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { film, filmSheet, stills } from '../film.mjs';
import { HIDE_PAGE_NOTES } from '../webgpu-walk.mjs';
import { CAVE, enterDoor, toughen } from './_journey.mjs';
import { forceWeather } from './_fixedpose.mjs';
import { BOOT, RETAIL, SEYDA } from './_phase.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
export const windowSize = '1280,720';
export const TIERS = (process.env.S2198_TIERS ?? 'low,high').split(',').map((t) => t.trim()).filter((t) => /^(low|mid|high)$/.test(t));
export const SHOP = { cell: "Seyda Neen, Arrille's Tradehouse", outsideCell: '-2,-9', outside: { x: -12415, y: -70046, z: 427 } };
const REGION = 'Bitter Coast Region', CLEAR = 0;
export const STORM = (tier) => (tier === 'low' ? { id: 6, name: 'ash storm' } : { id: 4, name: 'rain' });
export const FILMS = {
  entry: { what: 'the loading screen goes; 15 s standing, then a run', look: 'Things or ground that are missing and then there; the dead getting up; doors swinging; torches by day.', ms: 30_000, least: 40 },
  'shop-in': { what: "into Arrille's Tradehouse, a friend stands there", look: 'People jumping from one place to another; the friend with a strange body or without clothes; too dark at first; things missing.', ms: 5_000, least: 5 },
  'shop-out': { what: 'out into a clear day', look: 'Too bright at first; things missing.', ms: 5_000, least: 5 },
  'cave-in': { what: 'into the cave Addamasartus', look: 'Too dark at first; people jumping; things missing.', ms: 5_000, least: 5 },
  'storm-out': { what: 'out of the cave into a storm (low: ash, high: rain)', look: 'Low: dust that is missing in the first pictures. High: ground that is dry at first and darkens over some seconds.', ms: 7_000, least: 5 },
};
const OUT = join(dirname(dirname(fileURLToPath(import.meta.url))), 'harness-out', 's2198');
const CLEARED = "(function(){var el=document.getElementById('loading');return !el || el.classList.contains('hide') || el.style.display === 'none';})()";
const NO_CARD = "(function(){var s=document.createElement('style');s.textContent='#omw-tour{display:none!important}';document.head.appendChild(s);"
  + "setInterval(function(){var t=document.getElementById('omw-tour');if(t&&t.classList.contains('show'))document.getElementById('omw-tour-x').click();},200);return 1;})()"; // it holds the game while it is up (finding 2584)
const OUTDOORS = '/^-?\\d+,-?\\d+$/.test(String(window.omw.state.cell||""))';

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  mkdirSync(OUT, { recursive: true });
  const films = [], failures = [];
  try {
    const b = await ctx.launchClient('friend', '&tier=low', BOOT);
    await b.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, 'the friend is settled');
    await enterDoor(ctx, b, SHOP);
    await b.cmd('walk:0,1,700'); // out of the doorway, into the room
    for (const tier of TIERS) {
      /** Films what `go` does; `go` answers when the zero is reached, `then` runs after it. */
      const shoot = async (c, id, go, then = async () => {}) => {
        const { what, look, ms, least } = FILMS[id];
        const reel = await film(c, OUT, { name: `${tier}-${id}`, what, look, everyMs: 200, fromMs: -2_000 });
        try {
          await go();
          reel.zero();
          const t0 = Date.now();
          await then();
          await ctx.sleep(Math.max(0, t0 + ms - Date.now()));
        } catch (e) { failures.push(`${tier} ${id}: ${String(e.message ?? e).split('\n')[0]}`); }
        const f = await reel.stop();
        films.push(f);
        const stood = stills(f.frames.map((x) => x.ms));
        ctx.log(`FILM ${f.name}: ${f.frames.length} pictures; stood still ${stood.map((s) => `${s.ms} ms from ${s.from}`).join(', ') || 'never for a second'}`);
        if (f.frames.filter((x) => x.ms >= 0).length < least) failures.push(`${tier} ${id}: only ${f.frames.length} pictures`);
      };
      const a = await ctx.launchClient(`new-${tier}`, `&tier=${tier}`, { ...BOOT, noJoin: true }); // back at once: the film has to be running when the screen goes
      await a.eval(NO_CARD);
      await a.eval(HIDE_PAGE_NOTES).catch(() => {});
      await shoot(a, 'entry', async () => {
        await a.waitFor(`window.omw && window.omw.state.state === "Joined" && ${CLEARED}`, 420_000, `${a.name}: the loading screen goes`);
      }, async () => {
        await ctx.sleep(15_000);
        await a.cmd('walk:0,1,12000:run');
      });
      await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled');
      await toughen(ctx, a, 2); // the slaver by the cave's entrance
      const filed = await forceWeather(ctx, a, [REGION], CLEAR);
      if (!filed.length) failures.push(`${tier}: the clear sky was not set`);
      const outside = async () => { await a.cmd('door:enter'); await a.waitFor(OUTDOORS, 60_000, `${a.name} outdoors`); };
      await shoot(a, 'shop-in', () => enterDoor(ctx, a, SHOP));
      await ctx.sleep(3_000);
      await shoot(a, 'shop-out', outside);
      if (!(await forceWeather(ctx, a, [REGION], STORM(tier).id)).length) failures.push(`${tier}: the ${STORM(tier).name} was not set`);
      await shoot(a, 'cave-in', () => enterDoor(ctx, a, CAVE));
      await ctx.sleep(3_000);
      await shoot(a, 'storm-out', outside);
      await forceWeather(ctx, a, [REGION], CLEAR); // the next one's first thirty seconds are not in the storm
      a.close();
    }
  } finally {
    writeFileSync(join(OUT, 'index.html'), filmSheet('s2198: the first thirty seconds, and four doors', films));
    ctx.log(`the films: harness-out/s2198/index.html (${films.reduce((n, f) => n + f.frames.length, 0)} pictures)`);
  }
  assert.deepEqual(failures, [], 'not everything was filmed');
  ctx.log(`PASS: ${films.length} films, to be looked at`);
}
