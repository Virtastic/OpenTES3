// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2216 plays findings 1773 and 1775 in Firefox: what it judges, the script it puts before every page, and the ladder it counts on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, SCEN_DIR } from './esmfacts';
import { srcMatch } from './srcassert';

const NAME = 's2216-the-card-lost-while-you-play.mjs', FILE = join(SCEN_DIR, NAME), gone = !existsSync(FILE);
const page = () => readFileSync(join(ROOT, 'play', 'index.html'), 'utf8');

test('s2216: a tab that stands still fails, and the way round is counted per browser', { skip: gone }, async () => {
  const { cameBack, ladder } = await import(FILE);
  cameBack({ joined: true, frames: 570, round: 1, firefox: true });
  cameBack({ joined: true, frames: 570, round: 0, firefox: false });
  assert.throws(() => cameBack({ joined: true, frames: 0, round: 1, firefox: true }), /stands still: 0/);
  assert.throws(() => cameBack({ joined: true, frames: 570, round: 0, firefox: true }), /0 visits/);
  assert.throws(() => cameBack({ joined: false, frames: 0, round: 1, firefox: true }), /not in the world/);
  ladder(['webgpu', 'webgl2']); ladder(['webgpu', 'webgpu', 'webgl2']);
  assert.throws(() => ladder(['webgl2']), /first loss ended on webgl2/);
  assert.throws(() => ladder(['webgpu', 'webgpu', 'webgpu']), /still on webgpu/);
});

test('s2216: the line it waits for is the one the page writes', { skip: gone }, async () => {
  const { backLine } = await import(FILE);
  srcMatch(page(), /append\('\[renderer\] back to=' \+ to \+ ' why=' \+ omwToken\(r\.why, 60\) \+ ' fam=' \+ omwBrowserFamily\(navigator\.userAgent\) \+ ' after='/);
  srcMatch(page(), /__omwGpuStep\('webgpu', 'device-lost'\)/);
  const line = '[renderer] back to=webgpu why=device-lost fam=firefox after=41';
  assert.equal(backLine(['[cfg] x', line], 'webgpu', true), line);
  assert.equal(backLine([line], 'webgl2', true), null);
  assert.equal(backLine([line], 'webgpu', false), null);
});

test('s2216: the ladder ends on WebGL2 after two losses, or three when the first came late', { skip: gone }, async () => {
  const { LOSSES } = await import(FILE), html = page();
  const from = html.indexOf(' var OMW_GPU_RETRY_GAP_MS ='), to = html.indexOf(' // OT3-1732 (W6): the marker a WebGPU start leaves');
  assert.ok(from > 0 && to > from);
  const early = Number(/var OMW_GPU_LOST_EARLY_MS = (\d+) \* 1000/.exec(html)![1]) * 1000;
  const plan = new Function('OMW_GPU_LOST_EARLY_MS', html.slice(from, to) + '\nreturn omwGpuLostPlan;')(early) as (c: object) => { retry: boolean; lighter: boolean };
  for (const [runMs, losses] of [[60_000, 2], [400_000, 3]] as const) {
    let rec = null as { n: number; at: number; lighter: boolean } | null, n = 0;
    for (let now = 1e12; n < 9; now += 90_000) {
      n++;
      const p = plan({ message: 'Device was destroyed', runMs, hidden: false, rtMs: -1, rec, now });
      if (!p.retry) break;
      rec = { n: (rec?.n ?? 0) + 1, at: now, lighter: p.lighter || !!rec?.lighter };
    }
    assert.equal(n, losses, `first loss after ${runMs / 1000} s`);
    assert.ok(n <= LOSSES);
  }
});

test('s2216: the script before the page keeps the devices and counts the way round', { skip: gone }, async () => {
  const { KEEP_DEVICES } = await import(FILE);
  const mem = new Map<string, string>(), store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, x: string) => { mem.set(k, x); } };
  const open = (pathname: string) => {
    class GPUAdapter { async requestDevice(o: unknown) { return { o }; } }
    const window: { __s2216?: unknown[] } = {};
    new Function('window', 'location', 'sessionStorage', 'GPUAdapter', KEEP_DEVICES)(window, { pathname }, store, GPUAdapter);
    return { window, a: new GPUAdapter() };
  };
  const { window, a } = open('/index.html');
  const d = await a.requestDevice(7);
  assert.deepEqual(d, { o: 7 });
  assert.equal(window.__s2216![0], d);
  assert.equal(mem.size, 0);
  open('/gpu-back.html'); open('/gpu-back.html');
  assert.equal(mem.get('s2216.round'), '2');
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => f.startsWith('s2216-')), [NAME]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2216 | ${NAME} |`), 'a row in JOURNEY.md');
});
