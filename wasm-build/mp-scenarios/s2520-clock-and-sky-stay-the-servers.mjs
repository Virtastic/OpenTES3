// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2520 (OT3-3838; findings 2950, 2952, 2953, 2603): CLOCK AND SKY STAY WHAT THE SERVER HOLDS. The world stands still at 09:00 on
// 16 Last Seed ([time] scale = 0), so what each character's clock has to read is known to the minute: that, plus their own rests.
//   1. LOGIN: both read 09:00, the 16th, under a 09:00 sky, and draw the same weather.
//   2. A RESTS 30 h: A reads 15:00 on the 17th under the 09:00 sky; B's clock does not move.
//   3. THE WEATHER TURNS to rain: both draw it.
//   4. A LOST LINE (netdrop, the same page resumes): A's hour, day, month and year, the sky's hour and the rain are the same.
//   5. A DOOR: A goes into the tavern; it clears outside meanwhile; A comes out under the clear sky, the clock where it was.
//   6. ANOTHER REGION and back: Seyda Neen, then Pelagiad again; B's sky is not touched by A's coming and going.
//   7. A FRESH PAGE: all of it once more.
//   The server has filed A's rest once, and none for B.
// Not to be seen here: the sky WHILE the line is down (the mirror stops with it): Lua runner, "finding 2950".
// SEAMS: moves by Position (no door is clicked), the rest and the weather by their hooks.
// RETAIL DATA + managed peer + TEST_HOOKS. 27 December (jan-rc6): 1 and 2 held; 3 could not be asked, the simulator held the weather.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SEYDA } from './_phase.mjs';
import { STEP, LONG, relogFresh, srv } from './_journey.mjs';
import { scriptMove } from './_contract.mjs';
import { sameBack } from './_deadline.mjs';
import { room } from './_mq.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n[time]\nscale = 0\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

const TAVERN = room('Pelagiad, Halfway Tavern', { x: 234, y: -261, z: 86 });
const PUBLICAN = 'yakum hairshashishi', DRALAS = 'dralas gilu', FARGOTH = 'fargoth'; // who runs the line that moves the player
const STREET = 'Player->Position 1205 -56978 1410 0'; // Pelagiad, 0,-7 (s1096)
const SEYDA_NEEN = 'Player->Position -12415 -70046 427 0'; // -2,-9, before the tradehouse (s1066)
const RAIN = 4, CLEAR = 0, REST = 30;
const FRESH = { gameHour: 9, day: 16, month: 8, year: 427 }, RESTED = { gameHour: 15, day: 17, month: 8, year: 427 }, SKY = 9;

const clockOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"')) || '{}');
const skyHourOf = async (c) => Number(await c.eval('String(window.omw.state.skyHour||"")') || NaN);
const heading = `(() => { const s = JSON.parse(window.omw.state.skyWeather||'null'); return s ? (s.next ?? s.current) : null; })()`;
const same = (t, want) => Math.abs(Number(t.gameHour) - want.gameHour) < 0.1 && ['day', 'month', 'year'].every((k) => Number(t[k]) === want[k]);

/** `c` reads `want` under the 09:00 sky for ten seconds on end (a word that comes late would move it). */
async function reads(ctx, c, want, what) {
  let last = '', since = 0;
  for (const until = Date.now() + 60_000; Date.now() < until; await ctx.sleep(500)) {
    const [t, sky] = [await clockOf(c), await skyHourOf(c)];
    last = `${JSON.stringify(t)}, sky ${sky}`;
    if (!same(t, want) || Math.abs(sky - SKY) > 0.1) { since = 0; continue; }
    since ||= Date.now();
    if (Date.now() - since >= 10_000) { ctx.log(`  ${what}: ${c.name} reads ${last}`); return; }
  }
  assert.fail(`${what}: ${c.name} should read ${JSON.stringify(want)} under a ${SKY}:00 sky, reads ${last}`);
}
const draws = (c, w, what) => c.waitFor(`${heading} === ${w}`, 150_000, `${what}: ${c.name} draws weather ${w}`);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const boot = { ...BOOT, startCell: TAVERN.cell };
  let a = await ctx.launchClient('hour-a', '', boot);
  const b = await ctx.launchClient('hour-b', '', boot);
  const out = (c, what) => scriptMove(ctx, c, PUBLICAN, STREET, /^0,-7$/, what);
  // Whoever holds the region's weather turns it. Where the simulator holds it (27 December: in Pelagiad) no page can, and what is asked is
  // that both draw one weather, the one that was there, after every step. Returns the weather to be seen from here on.
  let unturned = 0;
  const turn = async (w) => {
    for (const until = Date.now() + 20_000; Date.now() < until; await ctx.sleep(1_000)) {
      for (const c of [a, b]) if ((await c.eval('window.omw.state.isWeatherHolder')) === 'true') { await c.cmd(`weather:${w}`); return w; }
    }
    unturned++;
    const is = await b.eval(heading);
    ctx.log(`  NOT JUDGED: a change to weather ${w}: player ${await b.eval('window.omw.state.weatherHolder')}, the simulator, holds it here; it stays ${is}`);
    assert.ok(Number.isFinite(is), 'B draws a weather');
    return is;
  };

  // --- 1. login.
  for (const c of [a, b]) { await reads(ctx, c, FRESH, '1 login'); await out(c, 'out of the tavern'); }
  const first = await b.eval(heading);
  await a.waitFor(`${heading} !== null && ${heading} === ${JSON.stringify(first)}`, 150_000, `1 login: A draws B's weather (${first})`);

  // --- 2. a rest is A's alone.
  await a.cmd(`rest:${REST}`);
  await ctx.sleep(3_000);
  await reads(ctx, a, RESTED, '2 rest');
  await reads(ctx, b, FRESH, '2 rest');

  // --- 3. the weather is everybody's.
  const wet = await turn(RAIN);
  for (const c of [a, b]) await draws(c, wet, '3 weather');

  // --- 4. a lost line.
  const road = await sameBack(a, await a.eval('window.omw.state.playerId'));
  assert.equal(road, 'resume', `4: the same page came back (road: ${road})`);
  await reads(ctx, a, RESTED, '4 lost line');
  for (const c of [a, b]) await draws(c, wet, '4 lost line');

  // --- 5. a door, and a change of weather behind it.
  await scriptMove(ctx, a, DRALAS, `Player->PositionCell ${TAVERN.at.x} ${TAVERN.at.y} ${TAVERN.at.z} 0 "${TAVERN.cell}"`, TAVERN.re, 'into the tavern');
  const dry = await turn(CLEAR);
  await draws(b, dry, '5 door');
  await out(a, 'out again');
  await draws(a, dry, '5 door');
  await reads(ctx, a, RESTED, '5 door');

  // --- 6. another region and back.
  await scriptMove(ctx, a, DRALAS, SEYDA_NEEN, new RegExp(`^${SEYDA}$`), 'to Seyda Neen');
  await reads(ctx, a, RESTED, '6 region');
  await scriptMove(ctx, a, FARGOTH, STREET, /^0,-7$/, 'back to Pelagiad');
  await ctx.sleep(10_000);
  for (const c of [a, b]) await draws(c, dry, '6 region');
  await reads(ctx, b, FRESH, '6 region');

  // --- 7. a fresh page.
  a = await relogFresh(ctx, a, 'hour-a', boot);
  await reads(ctx, a, RESTED, '7 fresh page');
  for (const c of [a, b]) await draws(c, dry, '7 fresh page');

  const rests = srv(ctx, 'time.personal');
  assert.equal(rests.length, 1, `the server filed ${rests.length} rests, not A's one: ${JSON.stringify(rests).slice(0, 400)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: hour, day, month, year and weather were the server's after the login, a lost line, a door, another region and a fresh page${unturned ? '; a CHANGE of weather was not seen' : ''}`);
}
