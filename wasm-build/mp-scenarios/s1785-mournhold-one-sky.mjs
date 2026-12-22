// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1785: TWO FRIENDS IN MOURNHOLD STAND UNDER ONE SKY (finding 721). Mournhold's streets are interior
// cells with a sky and a region. The server's region table did not list them, so nobody held the
// region's weather and each game kept its own.
//   1. A stands in the Great Bazaar, B in Godsreach: two cells, one region.
//   2. Exactly one of them holds the region's weather (before the fix: nobody).
//   3. The holder's sky turns to rain, then to clear (the weather: hook): the other's game draws the
//      same weather each time. Two changes, so a sky that happened to match cannot pass.
//   4. The server refused no region declaration.
// Needs the phase tables (run-harness.sh builds them): without weather-regions.json the server judges
// no region and the old code passes too.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: both cells are valid ?start= cells; a weather change is
// drawn within 120 s.
// SKIPS without Tribunal.esm. RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT, RETAIL, ROOT } from './_phase.mjs';
import { STEP, LONG, srvMatching } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
const REGION = 'mournhold region', RAIN = 4, CLEAR = 0;

export default async function run(ctx) {
  if (!RETAIL || !existsSync(join(ROOT, 'play', 'mwdata', 'Tribunal.esm'))) { ctx.log('SKIP: Morrowind.esm + Tribunal.esm required in play/mwdata'); return; }
  const a = await ctx.launchClient('sky-a', '', { ...BOOT, startCell: 'Mournhold, Great Bazaar' });
  const b = await ctx.launchClient('sky-b', '', { ...BOOT, startCell: 'Mournhold, Godsreach' });

  // --- 1. one region.
  for (const c of [a, b]) await c.waitFor(`String(window.omw.state.region||"").toLowerCase() === ${JSON.stringify(REGION)}`, LONG, `${c.name} is in ${REGION}`);

  // --- 2. one holder, the same for both.
  for (const c of [a, b]) await c.waitFor('!["", "none"].includes(String(window.omw.state.weatherHolder||""))', STEP, `${c.name}: somebody holds the weather of ${REGION}`);
  const holds = async (c) => (await c.eval('window.omw.state.isWeatherHolder')) === 'true';
  const [ha, hb] = [await holds(a), await holds(b)];
  assert.notEqual(ha, hb, `one of the two holds the region (A ${ha}, B ${hb})`);
  const [holder, other] = ha ? [a, b] : [b, a];

  // --- 3. the holder's weather is the other's.
  for (const w of [RAIN, CLEAR]) {
    await holder.cmd(`weather:${w}`);
    await other.waitFor(`(() => { const s = JSON.parse(window.omw.state.skyWeather||'null'); return !!s && (s.next ?? s.current) === ${w}; })()`,
      120_000, `${other.name} draws the holder's weather ${w}`);
  }

  // --- 4. quiet.
  const refused = srvMatching(ctx, /weather\.region_not_here/).filter((e) => String(e.region).toLowerCase() === REGION);
  assert.equal(refused.length, 0, `the server refused ${REGION}: ${JSON.stringify(refused).slice(0, 300)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: ${holder.name} held the weather of ${REGION} and ${other.name} saw the same sky turn to rain and clear`);
}
