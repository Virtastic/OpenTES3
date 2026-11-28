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
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const SCEN = join(ROOT, 'wasm-build', 'mp-scenarios', 's994-far-shore.mjs');
const VIEWDIST = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'viewdist.lua');
const QTW = join(ROOT, 'openmw', 'components', 'terrain', 'quadtreeworld.cpp');
const INDEX = join(ROOT, 'play', 'index.html');
const HARNESS = join(ROOT, 'ci', 'jenkins', 'run-harness.sh');
const JOURNEY = join(ROOT, 'wasm-build', 'mp-scenarios', 'JOURNEY.md');
const opts = [SCEN, VIEWDIST, QTW, INDEX, HARNESS, JOURNEY].every(existsSync) ? {} : { skip: 'wasm-build/, openmw/ or play/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

test('s994 reads the mirror viewdist.lua writes', opts, async () => {
  const { parseWhy, classify }: Any = await import(SCEN);
  const lua = readFileSync(VIEWDIST, 'utf8');
  // The Lua line, rebuilt for one sample: "%s %.1fms" .. ' c' .. ceiling .. ' d' .. downs .. ' u' .. ups
  assert.match(lua, /string\.format\('%s %\.1fms', s\.why, \(s\.frame or 0\) \* 1000\) \.\. ' c' \.\. tostring\(math\.floor\(ceiling\)\)\s*\.\. ' d' \.\. tostring\(s\.downs\) \.\. ' u' \.\. tostring\(s\.ups\)/);
  assert.ok(lua.includes("mp.set('viewDistanceWhy', why)"));
  assert.deepEqual(parseWhy('down 23.4ms c16384 d1 u0'), { why: 'down', frameMs: 23.4, ceiling: 16384, downs: 1, ups: 0, lowMs: null, futileRuns: null, restS: null });
  assert.deepEqual(parseWhy('up-undone 21.0ms c12288 d3 u4'), { why: 'up-undone', frameMs: 21, ceiling: 12288, downs: 3, ups: 4, lowMs: null, futileRuns: null, restS: null });
  assert.equal(parseWhy(''), null);
  assert.equal(parseWhy('down 23.4ms'), null);
  // OT3-978: the frames it was last lowered on, appended when there were any
  assert.match(lua, /if s\.downFrame then why = why \.\. string\.format\(' l%\.1fms', s\.downFrame \* 1000\) end/);
  assert.deepEqual(parseWhy('down 23.4ms c16384 d0 u0'), { why: 'down', frameMs: 23.4, ceiling: 16384, downs: 0, ups: 0, lowMs: null, futileRuns: null, restS: null });
  assert.deepEqual(parseWhy('futile 26.5ms c16384 d4 u1 l27.1ms'), { why: 'futile', frameMs: 26.5, ceiling: 16384, downs: 4, ups: 1, lowMs: 27.1, futileRuns: null, restS: null });
  assert.equal(parseWhy('futile-paid 24.0ms c16384 d5 u1 l24.0ms')?.why, 'futile-paid');
  // OT3-986: the futility verdict's backoff, appended when there is one
  assert.match(lua, /if \(s\.futileRuns or 0\) > 0 then why = why \.\. ' f' \.\. tostring\(s\.futileRuns\) \.\. ' r' \.\. tostring\(math\.floor\(s\.restS\)\) \.\. 's' end/);
  assert.deepEqual(parseWhy('futile 26.5ms c16384 d8 u4 l26.5ms f3 r120s'), { why: 'futile', frameMs: 26.5, ceiling: 16384, downs: 8, ups: 4, lowMs: 26.5, futileRuns: 3, restS: 120 });
  assert.equal(classify('futile 26.5ms c16384 d8 u4 l26.5ms f3 r120s', []).kind, 'capacity', 'the backoff does not hide the l field');
});

// OT3-978, s994 on 01d9ab99: "futile 26.5ms c16384 d4 u1" at 14336, every step down taken before the
// first sample, frames 26.5 ms over the 20 ms target -- and the verdict blamed the controller for
// lowering "on frames under target or never judged".
test('s994 calls a distance lowered on frames over target a capacity verdict, not the controller', opts, async () => {
  const { classify }: Any = await import(SCEN);
  assert.equal(classify('futile 26.5ms c16384 d4 u1', []).kind, 'capacity', 'the 01d9ab99 sample (no l field): frames over target now');
  assert.equal(classify('futile 26.5ms c16384 d4 u1 l27.1ms', []).kind, 'capacity', 'lowered on 27.1 ms');
  assert.equal(classify('down 23.0ms c16384 d1 u0 l23.0ms', [{ frameMs: 23 }]).kind, 'capacity');
  assert.match(classify('down 23.0ms c16384 d1 u0 l23.0ms', []).reason, /over the 20 ms target \(23 ms\)/);
  // the controller's fault: a step down at or under target, or under the ceiling never lowered
  const under = classify('futile 26.5ms c16384 d4 u1 l27.1ms', [{ frameMs: 19.5 }]);
  assert.equal(under.kind, 'controller');
  assert.match(under.reason, /at or under the 20 ms target \(19\.5 ms\)/);
  assert.equal(classify('down 18.0ms c16384 d2 u0 l19.9ms', []).kind, 'controller');
  assert.match(classify('start 15.0ms c16384 d0 u0', []).reason, /never lowered/);
  assert.equal(classify('futile 17.0ms c16384 d4 u1', []).kind, 'controller', 'frames under target now and still not climbed');
  assert.equal(classify('', []).kind, 'controller');
});

test('s994 runs alone: the harness hands it the lane count, the CPU cap and its own knobs', opts, () => {
  const text = readFileSync(HARNESS, 'utf8');
  assert.match(text, /-e HARNESS_LANES="\$HARNESS_LANES" -e HARNESS_CPUS="\$HARNESS_CPUS"/);
  // the env block, run as is: S994_CAPACITY_OK reaches the container (it was documented and never did)
  const start = text.indexOf('PASS_ENV=""'), end = text.indexOf('PEER_RES=', start);
  assert.ok(start >= 0 && end > start);
  const out = execFileSync('bash', ['-euo', 'pipefail', '-c', `${text.slice(start, end)}\nprintf '%s' "$PASS_ENV"`],
    { encoding: 'utf8', env: { PATH: process.env.PATH ?? '/usr/bin:/bin', S994_CAPACITY_OK: '1', S994_TIERS: 'high', S994X: 'no', SX_1: 'no' } });
  assert.deepEqual(out.trim().split(/\s+/).filter((x) => x !== '-e').sort(), ['S994_CAPACITY_OK', 'S994_TIERS']);
  const scen = readFileSync(SCEN, 'utf8');
  assert.match(scen, /process\.env\.HARNESS_LANES/);
  assert.match(scen, /os\.loadavg\(\)/);
  const row = readFileSync(JOURNEY, 'utf8').split('\n').find((l) => l.startsWith('| s994 |')) ?? '';
  assert.ok(row.includes('HARNESS_LANES=1'), 'JOURNEY.md s994 says it runs alone (HARNESS_LANES=1)');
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
