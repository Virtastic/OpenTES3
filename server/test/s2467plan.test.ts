// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1245: what s2467 (Mournhold's windows at night) looks at and judges: both cameras stand on ground and see glass that burns at the
// hours of the run, traced through the retail files; the judge finds a dark window, a shining wall, and lamps that never go out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..'), LOOKS = join(ROOT, 'wasm-build', 'window-looks.mjs'), TOOLS = join(ROOT, 'server', 'tools');
const opts = existsSync(LOOKS) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const DATA = [process.env['OMW_MWDATA'], join(ROOT, 'play', 'mwdata')].find((d) => d && ['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa', 'Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].every((f) => existsSync(join(d, f))));
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const looks = async (): Promise<Any> => import(LOOKS);

test('s2467: only what is warmer and brighter in every frame counts', opts, async () => {
  const { STRONG, warmShare } = await looks(), W = 10;
  const pic = (...spots: [number, number[]][]): Any => { const data = Buffer.alloc(4 * W * W, 40); for (const [i, c] of spots) c.forEach((v, k) => { data[4 * i + k] = v; }); return { width: W, height: W, data }; };
  const lamp: [number, number[]] = [5, [120, 90, 60]], walker = [160, 120, 40];
  assert.equal(warmShare([pic(), pic()], [pic(lamp), pic(lamp)]), 0.01);
  assert.equal(warmShare([pic(), pic()], [pic([7, walker]), pic([8, walker])]), 0, 'somebody in gold armour walks past');
  assert.equal(warmShare([pic(lamp)], [pic(lamp)]), 0, 'a lamp of the street that both have');
  assert.equal(warmShare([pic()], [pic([5, [60, 90, 120]])]), 0, 'blue is no lamp');
  const cloud: [number, number[]][] = [22, 23, 32, 33].map((i) => [i, [200, 200, 200]]), sky: [number, number[]][] = [22, 23, 32, 33].map((i) => [i, [90, 130, 190]]);
  assert.equal(warmShare([pic(...sky)], [pic(...cloud, lamp)]), 0.05, 'a white cloud where blue sky was looks warm');
  const cells = new Uint8Array(25).fill(1); cells[6] = 0; // the four pixels of the cloud, in a grid half as fine
  assert.equal(warmShare([pic(...sky)], [pic(...cloud, lamp)], { where: { width: 5, height: 5, cells } }), 0.01, 'the sky is left out, the lamp is not');
  assert.equal(warmShare([pic()], [pic([5, [75, 65, 50]])], { rise: STRONG }), 0, 'a halo on the wall is not strong');
  const panes = { width: W, height: W, cells: new Uint8Array(W * W) }; panes.cells[5] = 1;
  const stands: [number, number[]] = [44, walker];
  assert.equal(warmShare([pic(), pic()], [pic(stands), pic(stands)]), 0.01, 'somebody who stands still in one boot only looks like a lamp');
  assert.equal(warmShare([pic(), pic()], [pic(stands), pic(stands)], { where: panes }), 0, 'but not at the glass');
  assert.equal(warmShare([pic(), pic()], [pic(stands, lamp), pic(stands, lamp)], { where: panes }), 0.01, 'a pane that shines is found');
  assert.throws(() => warmShare([pic()], [{ width: 1, height: 1, data: Buffer.alloc(4) }]), /size/);
});

test('s2467: the judge', opts, async () => {
  const { HOURS, VIEWS, judge } = await looks();
  const good = (): Any[] => VIEWS.flatMap((v: Any) => HOURS.map((h: Any) => ({ view: v.name, name: h.name, ...{ noon: { lit: 0, glass: 0, share: 0, strong: 0 }, dusk: { lit: 1, glass: 0.004, share: 0.002, strong: 0.001 }, evening: { lit: 5, glass: 0.02, share: 0.06, strong: 0.01 }, late: { lit: 2, glass: 0.0015, share: 0.0007, strong: 0.0004 } }[h.name as string] })));
  assert.deepEqual(judge(good()), []);
  assert.deepEqual(judge(good().map((r) => (r.name === 'noon' ? { ...r, strong: 0.0035 } : r))), [], 'five people who stand still at noon');
  const with_ = (name: string, change: Any): string[] => judge(good().map((r) => (r.view === 'street' && r.name === name ? { ...r, ...change } : r)));
  for (const [name, change, want] of [['noon', { share: 0.001 }, /brighter at the windows/], ['noon', { strong: 0.02 }, /no lamp burns.*strongly/], ['evening', { share: 0.0001 }, /only 0\.010% shines/], ['late', { share: 0 }, /only 0\.000% shines/],
    ['evening', { share: 0.2, strong: 0.2 }, /something else shines/], ['late', { glass: 0.02, share: 0.05 }, /nobody went to bed/], ['dusk', { share: null }, /no pair/]] as const) {
    const bad = with_(name, change);
    assert.ok(bad.length && bad.every((b) => b.startsWith('street')) && bad.some((b) => want.test(b)), `${name} ${JSON.stringify(change)}: ${bad.join('; ')}`);
  }
});

test('s2467: both cameras stand on ground and see what they are there for, by the retail files', { ...opts, ...(DATA ? {} : { skip: 'no retail data (OMW_MWDATA or play/mwdata)' }), timeout: 600_000 }, async () => {
  const { ALIKE, CELL, HOURS, VIEWS } = await looks(), { fromFiles, litAt } = await import(join(TOOLS, 'window-glow.mjs')) as Any, { burning, seenFrom } = await import(join(TOOLS, 'window-view.mjs')) as Any;
  const views = seenFrom(DATA, CELL, fromFiles(DATA).filter((w: Any) => w.where === CELL && w.lit), VIEWS);
  VIEWS.forEach((v: Any, i: number) => {
    const { ground, seen, solid, panes } = views[i], sky = solid.cells.filter((c: number) => !c).length / solid.cells.length;
    assert.ok(sky > 0.02 && sky < 0.7, `${v.name}: ${sky} of the picture is sky`);
    const all = [...seen.values()].reduce((n: number, s: any) => n + s, 0), kept = panes.cells.reduce((n: number, c: number) => n + c, 0) / panes.cells.length;
    assert.ok(kept >= all && kept < 3 * all, `${v.name}: the glass is ${all}, its grid ${kept}`);
    assert.ok(ground !== null && v.z - ground > 80 && v.z - ground < 200, `${v.name}: the ground is at ${ground}`);
    const at = (name: string, late = 0): Any => burning(seen, HOURS.find((h: Any) => h.name === name).hour + late, litAt);
    assert.equal(at('noon').lit, 0);
    for (const off of [-0.25, 0, 0.25]) { // as far as the clock may be from the hour asked for
      const evening = at('evening', off), late = at('late', off);
      assert.ok(evening.glass > 0.004, `${v.name} evening ${off}: ${evening.glass}`);
      assert.ok(late.glass > 5 * ALIKE && late.glass < 0.4 * evening.glass, `${v.name} late ${off}: ${late.glass} of ${evening.glass}`);
    }
  });
});
