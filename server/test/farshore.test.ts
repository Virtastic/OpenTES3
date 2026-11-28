// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-978: the far shore across the Seyda Neen bay was not drawn for minutes after arrival (s990 on
// 17eabffd: on 15 of 16 boots). The cause is the OT3-212 view-distance controller holding the
// distance under the tier's ceiling; its behaviour is tested by the Lua runner (viewdistctl.lua).
// This ties the pieces the harness reads together, without a browser: s994's parser against the
// mirror viewdist.lua writes, the engine's terrain view publish, and the tier ceilings s994 expects
// against the ones play/index.html writes.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const SCEN = join(ROOT, 'wasm-build', 'mp-scenarios', 's994-far-shore.mjs');
const VIEWDIST = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'viewdist.lua');
const QTW = join(ROOT, 'openmw', 'components', 'terrain', 'quadtreeworld.cpp');
const INDEX = join(ROOT, 'play', 'index.html');
const opts = [SCEN, VIEWDIST, QTW, INDEX].every(existsSync) ? {} : { skip: 'wasm-build/, openmw/ or play/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

test('s994 reads the mirror viewdist.lua writes', opts, async () => {
  const { parseWhy }: Any = await import(SCEN);
  const lua = readFileSync(VIEWDIST, 'utf8');
  // The Lua line, rebuilt for one sample: "%s %.1fms" .. ' c' .. ceiling .. ' d' .. downs .. ' u' .. ups
  assert.match(lua, /string\.format\('%s %\.1fms', s\.why, \(s\.frame or 0\) \* 1000\) \.\. ' c' \.\. tostring\(math\.floor\(ceiling\)\)\s*\.\. ' d' \.\. tostring\(s\.downs\) \.\. ' u' \.\. tostring\(s\.ups\)/);
  assert.ok(lua.includes("mp.set('viewDistanceWhy', why)"));
  assert.deepEqual(parseWhy('down 23.4ms c16384 d1 u0'), { why: 'down', frameMs: 23.4, ceiling: 16384, downs: 1, ups: 0 });
  assert.deepEqual(parseWhy('up-undone 21.0ms c12288 d3 u4'), { why: 'up-undone', frameMs: 21, ceiling: 12288, downs: 3, ups: 4 });
  assert.equal(parseWhy(''), null);
  assert.equal(parseWhy('down 23.4ms'), null);
});

test('the engine publishes its terrain view once per rebuilt view, web only', opts, () => {
  const src = readFileSync(QTW, 'utf8');
  const accept = src.slice(src.indexOf('void QuadTreeWorld::accept('), src.indexOf('void QuadTreeWorld::ensureQuadTreeBuilt('));
  const publish = accept.indexOf('globalThis.__omwTerrainStats = s;');
  assert.ok(publish > 0, 'accept() publishes __omwTerrainStats');
  const guard = accept.lastIndexOf('if (needsUpdate && isCullVisitor)', publish);
  assert.ok(guard > 0 && accept.lastIndexOf('#ifdef __EMSCRIPTEN__', guard) > 0, 'only on a rebuilt view, under __EMSCRIPTEN__');
  for (const k of ['s.rebuilds', 's.builds', 's.buildMs', 's.viewDistance', 's.entries'])
    assert.ok(accept.includes(k + ' = '), k);
  // the builds are counted where a chunk is built, not where a cached one is reused
  const load = src.slice(src.indexOf('void QuadTreeWorld::loadRenderingNode('), src.indexOf('void QuadTreeWorld::accept('));
  assert.ok(load.indexOf('sWebTerrainStats.mBuilds += 1;') > load.indexOf('entry.mRenderingNode = pat;'));
});

test("s994's tier ceilings are the page's", opts, () => {
  const html = readFileSync(INDEX, 'utf8');
  const scen = readFileSync(SCEN, 'utf8');
  const ceil = /const CEILING = \{ low: (\d+), mid: (\d+), high: (\d+) \}/.exec(scen);
  assert.ok(ceil);
  for (const [i, tier] of ['low', 'mid', 'high'].entries()) {
    const m = new RegExp(`${tier}:\\s*\\{ vd: '(\\d+)'`).exec(html);
    assert.ok(m, tier);
    assert.equal(Number(m[1]), Number(ceil[i + 1]), `${tier} ceiling`);
  }
});
