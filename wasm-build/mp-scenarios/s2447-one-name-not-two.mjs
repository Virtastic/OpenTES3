// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2447 (OT3-3644): ONE NAME, NOT TWO. While the game's own boxed label names a friend, our plate over the same friend goes. Two
// players 150 units apart look at each other on the shore of Seyda Neen: A with ?onename=1, B without it (the control).
//   1. A looks at B: no plate of B's on A's screen for 4 s, sampled every 250 ms.
//   2. B looks at A: B draws A's plate, as always.
//   3. A turns 25 degrees aside, B still in the picture: B's plate is back. A turns back: gone again.
//   4. B says something while A looks at B: A's screen has the line, without B's name.
// FOR THE EYE, both files side by side: `a-looks-at-b` must show ONE name, in the game's box; `b-looks-at-a` shows two; in
// `a-looks-aside` the plate stands over B; in `a-hears-b` the line stands over B and the name only in the box.
// A label that is not on the picture `a-looks-at-b` makes verdict 1 worthless: then the label's ray missed B.
// RETAIL DATA + a TEST_HOOKS engine with mp.labelled (OT3-3644). WRITTEN, NOT RUN (2026-12-25).
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { poseOf } from './_journey.mjs';
import { setupCamera } from './_fixedpose.mjs';
import { openPass } from './_webgpuab.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
const A = 's2447a', B = 's2447b', APART = 150, LINE = 'Wait for me';

const has = (text) => `(JSON.parse(window.omw.state.platesTexts||'[]')).some(function(t){ return String(t).toLowerCase().indexOf(${JSON.stringify(text.toLowerCase())}) >= 0; })`;
const texts = (c) => c.eval("window.omw.state.platesTexts||'[]'");

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const pass = openPass(ctx, { dir: 's2447', title: 's2447 one name, not two', ticket: 'OT3-3644', sampleS: 1,
    intro: 'One name on A\'s screen, two on B\'s.' });
  const a = await ctx.launchClient(A, '&onename=1', { ...BOOT, startCell: 'Seyda Neen' });
  const b = await ctx.launchClient(B, '&onename=0', { ...BOOT, startCell: 'Seyda Neen' });
  for (const c of [a, b]) {
    pass.client(c);
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, `${c.name} is settled`);
    await c.dismissTour().catch(() => {});
    await c.cmd('plates:on');
    await setupCamera(ctx, c);
  }
  const p = await poseOf(a);
  await b.cmd(`snapto:${Math.round(p.x + APART)},${Math.round(p.y)},${Math.round(p.z + 8)}`);
  await ctx.sleep(4_000);
  /** `c` looks at the other's chest, `aside` degrees beside it. */
  const look = async (c, other, aside = 0) => {
    const [me, o] = [await poseOf(c), await poseOf(other)], r = aside * Math.PI / 180, dx = o.x - me.x, dy = o.y - me.y;
    await c.cmd(`face:${Math.round(me.x + dx * Math.cos(r) - dy * Math.sin(r))},${Math.round(me.y + dx * Math.sin(r) + dy * Math.cos(r))},${Math.round(o.z + 90)}`);
    await ctx.sleep(2_000); // the turn, the fade and the once-a-second mirror
  };
  const none = async (what) => {
    for (const until = Date.now() + 4_000; Date.now() < until; await ctx.sleep(250)) {
      assert.equal(await a.eval(has(B)), false, `${what}: B's plate stands on A's screen: ${await texts(a)}`);
    }
    ctx.log(`ok: ${what}: no plate of B's`);
  };

  await look(a, b);
  await look(b, a);
  const d = await poseOf(a), e = await poseOf(b), apart = Math.hypot(d.x - e.x, d.y - e.y);
  assert.ok(apart > 120 && apart < 180, `A and B stand ${Math.round(apart)} units apart, not about ${APART}: the label reaches 192`);
  await pass.shot(a, 'a-looks-at-b', { what: 'the switch on: one name, in the box' });
  await none('1. A looks at B');
  await b.waitFor(has(A), 30_000, '2. B, without the switch, draws A\'s plate');
  await pass.shot(b, 'b-looks-at-a', { what: 'the switch off: the name twice' });

  await look(a, b, 25);
  await a.waitFor(has(B), 10_000, '3. A looks aside: B\'s plate is back');
  await pass.shot(a, 'a-looks-aside', { what: 'nobody under the crosshair: the plate' });
  await look(a, b);
  await none('3. A looks back');

  await b.cmd(`chat:${LINE}`);
  await a.waitFor(has(LINE), 8_000, '4. B\'s line stands on A\'s screen');
  assert.equal(await a.eval(has(B)), false, `4. the line carries B's name while the label shows it: ${await texts(a)}`);
  await pass.shot(a, 'a-hears-b', { what: 'the line over B, the name in the box', settle: false });

  for (const c of [a, b]) await pass.endClient(c);
  pass.finish();
  assert.equal(pass.failures.length, 0, pass.failures.join('; '));
  ctx.log('PASS: one name on the screen of the player with the switch on, and only that plate went');
}
