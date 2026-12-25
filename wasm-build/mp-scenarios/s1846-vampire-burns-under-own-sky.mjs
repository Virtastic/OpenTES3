// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1846: A VAMPIRE BURNS UNDER ITS OWN SKY. Finding 597 (OT3-2076). Sun Damage takes 5 health a second, half
// of it when the weather hides the sun (fMagicSunBlockedMult 0.5). The sim peer burns the avatar, and asked for
// the weather over its own parked player: every vampire of the world burned under that one sky.
//
// What it proves (two players with the vampires' "vampire sun damage" ability, outdoors by day, A in Balmora in
// the West Gash, B in Pelagiad on the Ascadian Isles, the peer's own player parked in Seyda Neen):
//   1. rain over A, clear sky over B: B loses clearly more health a second than A;
//   2. the weathers swapped: A loses clearly more than B.
// Before the fix both lose the same in both rounds, wherever the peer's player stands.
// NOT PROVEN HERE: the change into a vampire (s728) and the rate during a weather's transition.
// B stood in Seyda Neen until 2026-12-22: the peer, first in the Bitter Coast, holds that region's weather, and
// weather: on a client that does not hold its region changes its own screen only.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: weather: reaches the peer from a region's holder within 20 s; nobody attacks either player while they burn; learnspell: puts the ability on the avatar.
// RETAIL DATA + sim peer + TEST_HOOKS. Needs a peer with OT3-2076. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SEYDA } from './_phase.mjs';
import { barsOf, toughen } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const serverRules = '\n[time]\nscale = 0\n'; // a new world's 09:00 for the whole run (s728)

const BALMORA = '-3,-2', PELAGIAD = '0,-7'; // both ?start= at the middle of the cell, on dry open ground
const [CLEAR, RAIN] = [0, 4];
const WINDOW_S = 12;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('vs-a', '', { ...BOOT, startCell: BALMORA });
  const b = await ctx.launchClient('vs-b', '', { ...BOOT, startCell: PELAGIAD });
  for (const c of [a, b]) {
    await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 300_000, `${c.name}: the cell has a holder`);
    await c.waitFor('window.omw.state.isWeatherHolder === "true"', 60_000, `${c.name} holds the weather of its region (else weather: would change its own screen only)`);
    await toughen(ctx, c, 6);
  }
  const fill = async (c) => { const m = await barsOf(c); if (m) await c.cmd(`sethp:${Math.round(m.b)}`); };
  await Promise.all([a, b].map((c) => c.cmd('learnspell:vampire sun damage')));

  async function round(wa, wb, what) {
    await a.cmd(`weather:${wa}`);
    await b.cmd(`weather:${wb}`);
    for (const [c, w] of [[a, wa], [b, wb]]) {
      await c.waitFor(`(() => { const s = JSON.parse(window.omw.state.skyWeather||'null'); return !!s && (s.next ?? s.current) === ${w}; })()`, 30_000, `${c.name}: weather ${w} over its own head`);
    }
    for (let i = 0; i < 5; i++) { await Promise.all([fill(a), fill(b)]); await ctx.sleep(4_000); }
    await Promise.all([fill(a), fill(b)]);
    await ctx.sleep(2_000);
    const [a0, b0] = await Promise.all([barsOf(a), barsOf(b)]);
    const t0 = Date.now();
    await ctx.sleep(WINDOW_S * 1_000);
    const [a1, b1] = await Promise.all([barsOf(a), barsOf(b)]);
    const s = (Date.now() - t0) / 1000;
    const r = { a: (a0.c - a1.c) / s, b: (b0.c - b1.c) / s };
    ctx.log(`${what}: A ${a0.c} -> ${a1.c} (${r.a.toFixed(2)}/s), B ${b0.c} -> ${b1.c} (${r.b.toFixed(2)}/s) over ${s.toFixed(1)} s`);
    assert.ok(a1.c > 0 && b1.c > 0, `${what}: someone died, the rate means nothing`);
    assert.ok(r.a > 0.5 && r.b > 0.5, `${what}: the sun did not burn both of them`);
    return r;
  }
  const one = await round(RAIN, CLEAR, 'rain over A, clear over B');
  assert.ok(one.b > one.a * 1.4, `B under a clear sky burned at ${one.b.toFixed(2)}/s, A in the rain at ${one.a.toFixed(2)}/s: one sky for both`);
  const two = await round(CLEAR, RAIN, 'clear over A, rain over B');
  assert.ok(two.a > two.b * 1.4, `A under a clear sky burned at ${two.a.toFixed(2)}/s, B in the rain at ${two.b.toFixed(2)}/s: one sky for both`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.slice(0, 5).join('\n'));
  ctx.log('PASS: each vampire burns under the sky over its own head');
}
