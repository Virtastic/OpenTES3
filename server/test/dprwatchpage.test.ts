// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1703 (finding 241): moving the window to a monitor with another scale changes
// devicePixelRatio with no 'resize' event; the canvas kept the old monitor's pixel count.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { pageFn } from './pagecut';
import { srcMatch } from './srcassert';

const path = join(process.cwd(), '..', 'play', 'index.html');

test('a devicePixelRatio change re-runs the resize path (finding 241)', { skip: !existsSync(path) }, () => {
  const html = readFileSync(path, 'utf8');
  const src = pageFn(html, 'omwWatchDpr');
  assert.ok(src, 'a DPR watcher exists');
  const ctx: { omwWatchDpr?: (w: unknown, f: () => void) => void } = {};
  vm.runInNewContext(src + '\nthis.omwWatchDpr = omwWatchDpr;', ctx);
  const queries: { q: string; hs: Set<() => void> }[] = [];
  const win = {
    devicePixelRatio: 1.5,
    matchMedia(q: string) {
      const e = { q, hs: new Set<() => void>() };
      queries.push(e);
      return { addEventListener: (_: string, h: () => void) => e.hs.add(h), removeEventListener: (_: string, h: () => void) => e.hs.delete(h) };
    },
  };
  let n = 0, tick = () => {};
  ctx.omwWatchDpr!({ ...win, get devicePixelRatio() { return win.devicePixelRatio; }, setInterval: (f: () => void) => { tick = f; } }, () => { n++; });
  assert.equal(queries.length, 1);
  assert.equal(queries[0]!.q, '(resolution: 1.5dppx)');
  win.devicePixelRatio = 1; // dragged to the 100% monitor
  for (const h of [...queries[0]!.hs]) h();
  assert.equal(n, 1, 'one resize per change');
  assert.equal(queries[0]!.hs.size, 0, 'the old query is released');
  assert.equal(queries[1]!.q, '(resolution: 1dppx)', 're-armed at the new ratio');
  win.devicePixelRatio = 2;
  for (const h of [...queries[1]!.hs]) h();
  assert.equal(n, 2, 'and the next move is seen too');
  tick();
  assert.equal(n, 2, 'told once');
  win.devicePixelRatio = 1; tick(); tick();
  assert.equal(n, 3, 'finding 1318: the ratio changed and the browser sent no event');
  srcMatch(html, /omwWatchDpr\(window, function\(\)\{ window\.dispatchEvent\(new Event\('resize'\)\); \}\);/);
});
