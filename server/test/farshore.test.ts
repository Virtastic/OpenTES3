// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-978: the far shore across the Seyda Neen bay was not drawn for minutes after arrival (s990 on
// 17eabffd: on 15 of 16 boots). The cause is the OT3-212 view-distance controller holding the
// distance under the tier's ceiling; its behaviour is tested by the Lua runner (viewdistctl.lua).
// This ties the pieces the harness reads together, without a browser: s994's parser against the
// mirror viewdist.lua writes, the engine's terrain view publish, and the tier ceilings s994 expects
// against the ones play/index.html writes.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const SCEN = join(ROOT, 'wasm-build', 'mp-scenarios', 's994-far-shore.mjs');
const VIEWDIST = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'viewdist.lua');
const VIEWDISTCTL = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'viewdistctl.lua');
const QTW = join(ROOT, 'openmw', 'components', 'terrain', 'quadtreeworld.cpp');
const INDEX = join(ROOT, 'play', 'index.html');
const HARNESS = join(ROOT, 'ci', 'jenkins', 'run-harness.sh');
const JOURNEY = join(ROOT, 'wasm-build', 'mp-scenarios', 'JOURNEY.md');
const opts = [SCEN, VIEWDIST, VIEWDISTCTL, QTW, INDEX, HARNESS, JOURNEY].every(existsSync) ? {} : { skip: 'wasm-build/, openmw/ or play/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

test('s994 reads the mirror viewdist.lua writes', opts, async () => {
  const { parseWhy, classify }: Any = await import(SCEN);
  const lua = readFileSync(VIEWDIST, 'utf8');
  // The Lua line, rebuilt for one sample: "%s %.1fms" .. ' c' .. ceiling .. ' d' .. downs .. ' u' .. ups
  srcMatch(lua, /string\.format\('%s %\.1fms', s\.why, \(s\.frame or 0\) \* 1000\) \.\. ' c' \.\. tostring\(math\.floor\(ceiling\)\)\s*\.\. ' d' \.\. tostring\(s\.downs\) \.\. ' u' \.\. tostring\(s\.ups\)/);
  assert.ok(lua.includes("tell('viewDistanceWhy', why)") && lua.includes('local tell = online and mp.set'));
  assert.deepEqual(parseWhy('down 23.4ms c16384 d1 u0'), { why: 'down', frameMs: 23.4, ceiling: 16384, downs: 1, ups: 0, lowMs: null, futileRuns: null, restS: null });
  assert.deepEqual(parseWhy('up-undone 21.0ms c12288 d3 u4'), { why: 'up-undone', frameMs: 21, ceiling: 12288, downs: 3, ups: 4, lowMs: null, futileRuns: null, restS: null });
  assert.equal(parseWhy(''), null);
  assert.equal(parseWhy('down 23.4ms'), null);
  // OT3-978: the frames it was last lowered on, appended when there were any
  srcMatch(lua, /if s\.downFrame then why = why \.\. string\.format\(' l%\.1fms', s\.downFrame \* 1000\) end/);
  assert.deepEqual(parseWhy('down 23.4ms c16384 d0 u0'), { why: 'down', frameMs: 23.4, ceiling: 16384, downs: 0, ups: 0, lowMs: null, futileRuns: null, restS: null });
  assert.deepEqual(parseWhy('futile 26.5ms c16384 d4 u1 l27.1ms'), { why: 'futile', frameMs: 26.5, ceiling: 16384, downs: 4, ups: 1, lowMs: 27.1, futileRuns: null, restS: null });
  assert.equal(parseWhy('futile-paid 24.0ms c16384 d5 u1 l24.0ms')?.why, 'futile-paid');
  // OT3-986: the futility verdict's backoff, appended when there is one
  srcMatch(lua, /if \(s\.futileRuns or 0\) > 0 then why = why \.\. ' f' \.\. tostring\(s\.futileRuns\) \.\. ' r' \.\. tostring\(math\.floor\(s\.restS\)\) \.\. 's' end/);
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
  // (OT3-978 band: the reason names the line a step down needs, 22 ms, not the 20 ms target)
  srcMatch(classify('down 23.0ms c16384 d1 u0 l23.0ms', []).reason, /over the line it lowers at \(23 ms; a step down over 22 ms/);
  // the controller's fault: a step down at or under target, or under the ceiling never lowered
  const under = classify('futile 26.5ms c16384 d4 u1 l27.1ms', [{ frameMs: 19.5 }]);
  assert.equal(under.kind, 'controller');
  srcMatch(under.reason, /at or under the 20 ms target \(19\.5 ms\)/);
  assert.equal(classify('down 18.0ms c16384 d2 u0 l19.9ms', []).kind, 'controller');
  srcMatch(classify('start 15.0ms c16384 d0 u0', []).reason, /never lowered/);
  assert.equal(classify('futile 17.0ms c16384 d4 u1', []).kind, 'controller', 'frames under target now and still not climbed');
  assert.equal(classify('', []).kind, 'controller');
});

// OT3-978, s994 on 644b6c49 (Arc, 1 lane, idle): high stepped down once at +16 s on a 20.6 ms
// estimate (the l field), then the frames eased; the samples after the step read "down <eased> ...
// l20.6ms" and each was noted as a lowering of its own, so the verdict was "lowered on frames at or
// under the 20 ms target (19.4, 19, 18.7, 18.4 ms): the controller held it down". The l field is the
// frame the decision was taken on; 20.6 ms is over the target, inside the 22 ms step-down band.
const RUN_644B = ['down 20.6ms c16384 d1 u0 l20.6ms', 'down 19.4ms c16384 d1 u0 l20.6ms', 'down 19.0ms c16384 d1 u0 l20.6ms',
  'down 18.7ms c16384 d1 u0 l20.6ms', 'down 18.4ms c16384 d1 u0 l20.6ms'];
const LAST_644B = 'down 18.4ms c16384 d1 u0 l20.6ms';

test('s994 judges a lowering by the frames it was taken on (l), not the samples after it', opts, async () => {
  const { classify, noteLowering, parseWhy }: Any = await import(SCEN);
  // as 644b6c49's run() built them: one entry per distinct mirror string
  const asRun = RUN_644B.map((raw, i) => ({ at: 16 + i, why: raw, ...parseWhy(raw) }));
  const v = classify(LAST_644B, asRun);
  assert.notEqual(v.kind, 'controller', `not the controller's fault: ${v.reason}`);
  assert.equal(v.kind, 'edge', 'over the 20 ms target, inside the 22 ms band');
  srcMatch(v.reason, /inside the 10% band \(20\.6 ms, not over 22 ms\)/);
  srcNoMatch(v.reason, /19\.4|18\.4/, 'the eased samples are not the frames it lowered on');
  // one lowering per d count: the later samples of the same step are not lowerings of their own
  const noted: Any[] = [];
  RUN_644B.forEach((raw, i) => noteLowering(noted, 16 + i, raw));
  assert.equal(noted.length, 1);
  assert.deepEqual([noted[0].at, noted[0].downs, noted[0].lowMs, noted[0].raw], [16, 1, 20.6, RUN_644B[0]]);
  assert.equal(noteLowering(noted, 21, 'up-probe 17.0ms c16384 d1 u1 l20.6ms'), null, 'not a lowering');
  assert.ok(noteLowering(noted, 22, 'up-undone 21.0ms c16384 d2 u1 l21.0ms'), 'a new lowering (d2)');
  assert.equal(classify(LAST_644B, noted.slice(0, 1)).kind, 'edge');
  // the final mirror alone (no sample caught it) says the same
  assert.equal(classify(LAST_644B, []).kind, 'edge');
  // consistent with the controller's line: a step down over 22 ms is capacity, at 22 or under (over
  // 20) is the edge, an undone climb over 20 ms is capacity (climbs are judged against the target)
  assert.equal(classify('down 22.1ms c16384 d1 u0 l22.1ms', []).kind, 'capacity');
  assert.equal(classify('down 22.0ms c16384 d1 u0 l22.0ms', []).kind, 'edge');
  assert.equal(classify('up-undone 20.6ms c16384 d1 u1 l20.6ms', []).kind, 'capacity');
  // a lowering at or under the target is still the controller's, whatever the samples after it
  assert.equal(classify('down 21.0ms c16384 d1 u0 l19.8ms', [{ why: 'down', frameMs: 23, lowMs: 19.8, downs: 1 }]).kind, 'controller');
  // two lowerings: a step down over the line and one inside the band -> the band's edge
  assert.equal(classify('down 21.0ms c16384 d2 u0 l21.0ms', [{ why: 'down', frameMs: 24, lowMs: 24, downs: 1 }]).kind, 'edge');
  // an engine without the l field: the sample's estimate is all there is
  assert.equal(classify('down 23.0ms c16384 d1 u0', [{ why: 'down', frameMs: 23, lowMs: null, downs: 1 }]).kind, 'capacity');
});

test("s994's step-down line is the controller's (viewdistctl.lua DOWN_LINE)", opts, async () => {
  const { DOWN_LINE_MS }: Any = await import(SCEN);
  const lua = readFileSync(VIEWDISTCTL, 'utf8');
  const target = /^M\.TARGET = 1 \/ (\d+)/m.exec(lua);
  const over = /^M\.DOWN_OVER = ([0-9.]+)/m.exec(lua);
  assert.ok(target && over, 'viewdistctl.lua states TARGET and DOWN_OVER');
  srcMatch(lua, /^M\.DOWN_LINE = M\.TARGET \* \(1 \+ M\.DOWN_OVER\)/m);
  assert.ok(Math.abs((1000 / Number(target[1])) * (1 + Number(over[1])) - DOWN_LINE_MS) < 1e-9, `${DOWN_LINE_MS} ms`);
  // and the step down is armed by it, not by the target
  srcMatch(lua, /local downLine = target \* \(1 \+ \(ceiling <= M\.LOW_CEILING and M\.LOW_DOWN_OVER or M\.DOWN_OVER\)\)/);
  srcMatch(lua, /if f > downLine then s\.slowSince = s\.slowSince or s\.clock/);
  // OT3-2295: s994 plays on high; only the low tier's ceiling has a target of its own.
  const low = /^M\.LOW_CEILING = (\d+)/m.exec(lua);
  assert.equal(low?.[1], /^ *low: +\{ vd: '(\d+)'/m.exec(readFileSync(join(ROOT, 'play', 'index.html'), 'utf8'))?.[1], "the page's low tier");
  const scen = readFileSync(SCEN, 'utf8');
  srcMatch(scen, /noteLowering\(lowered, s, last\.why\)/, 'run() notes lowerings once per d count');
  srcMatch(scen, /v\.kind !== 'controller' && process\.env\.S994_CAPACITY_OK === '1'/, 'S994_CAPACITY_OK accepts capacity and edge');
});

test('s994 runs alone: the harness hands it the lane count, the CPU cap and its own knobs', opts, () => {
  const text = readFileSync(HARNESS, 'utf8');
  srcMatch(text, /-e HARNESS_LANES="\$HARNESS_LANES" -e HARNESS_CPUS="\$HARNESS_CPUS"/);
  // the env block, run as is: S994_CAPACITY_OK reaches the container (it was documented and never did)
  const start = text.indexOf('PASS_ENV=""'), end = text.indexOf('PEER_RES=', start);
  assert.ok(start >= 0 && end > start);
  const out = execFileSync('bash', ['-euo', 'pipefail', '-c', `${text.slice(start, end)}\nprintf '%s' "$PASS_ENV"`],
    { encoding: 'utf8', env: { PATH: process.env.PATH ?? '/usr/bin:/bin', S994_CAPACITY_OK: '1', S994_TIERS: 'high', S994X: 'no', SX_1: 'no' } });
  assert.deepEqual(out.trim().split(/\s+/).filter((x) => x !== '-e').sort(), ['S994_CAPACITY_OK', 'S994_TIERS']);
  const scen = readFileSync(SCEN, 'utf8');
  srcMatch(scen, /process\.env\.HARNESS_LANES/);
  srcMatch(scen, /os\.loadavg\(\)/);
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
