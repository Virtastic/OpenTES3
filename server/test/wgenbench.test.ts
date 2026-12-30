// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The half of s2581 (the WebGPU engine's baseline and the gate of its step 1, OT3-2581/2582) that needs no browser:
// the gate on good and bad runs, the pixel comparison, what a sample says, and that the names it reads are written by
// the engine and the page. Skips without wasm-build/ or play/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..');
const LIB = join(ROOT, 'wasm-build', 'wgen-bench.mjs');
const FILE = join(ROOT, 'wasm-build', 'mp-scenarios', 's2581-wgen-baseline.mjs');
const opts = existsSync(LIB) && existsSync(join(ROOT, 'play', 'index.html')) && existsSync(join(ROOT, 'openmw', 'apps')) ? {} : { skip: 'wasm-build/, play/ or openmw/ is not part of the server image' };
// The two evening scripts name their commit first: in a copy without git they say nothing else.
const gitOpts = 'skip' in opts || spawnSync('git', ['-C', ROOT, 'rev-parse', 'HEAD']).status === 0 ? opts : { skip: 'needs a git checkout' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = async (): Promise<Any> => import(LIB);
const scenario = async (): Promise<Any> => import(FILE);
const read = (...p: string[]): string => readFileSync(join(ROOT, ...p), 'utf8');

type Num = { cull?: number; rend?: number; engine?: number; p50?: number; p95?: number; gpu?: number | null; drew?: boolean };
const view = (name: string, n: Num = {}): Any => {
  const j = n.cull ?? 16;
  return { name, judged: { n: 300, p50: j, p95: j + 4, mean: j }, phases: { rend: n.rend ?? j + 2 }, engine: n.engine ?? j + 12,
    frame: { frames: 300, p50: n.p50 ?? j + 12, p95: n.p95 ?? j + 18 }, gpuMs: n.gpu === undefined ? 5 : n.gpu, newAlways: n.drew ?? true, dead: null };
};
const boot = (side: string, street: Num = {}, other: Num = {}): Any => ({ side, views: [view('Balmora/street', street), view('Vivec/canton', other)] });
const good = { cull: 10 };
const run = (tier: string, on: Num = good, more: Any = {}): Any => ({ tier, hasNew: true, faults: [], pictures: [{ name: 'Balmora/street', pass: true }],
  boots: [boot('off'), boot('on', on, good), boot('on', on, good), boot('off')], ...more });
const all = (on: Num = good): Any[] => ['low', 'low', 'mid', 'mid'].map((t) => run(t, on));

test('the gate: 25% less on low and mid in four pairs is a go', opts, async () => {
  const { gateVerdict } = await lib();
  const v = gateVerdict(all());
  assert.deepEqual(v.failures, []);
  assert.equal(v.pass, true);
  assert.match(v.lines[0], /^low Balmora\/street: .* 37\.5% less/);
  // how many draws are recorded again a frame stands beside it, also when they never stop
  const busy = all();
  for (const r of busy) for (const b of r.boots) b.views[0].keepRecords = b.side === 'off' ? 300 : 12;
  assert.match(gateVerdict(busy).lines[1], /^low Balmora\/street: draws recorded again a frame, off 300, 300, 300, 300; on 12, 12, 12, 12$/);
  assert.match(v.lines[1], /off not said/);
});

test('a run with more parts than the plain switch is told apart, and judged with them only when they were asked for', opts, async () => {
  const { gateVerdict, ofTheGate, pairsOf, bootFaults } = await lib();
  const cast = (r: Any): Any => { const b = r; b.parts = ['shadow']; for (const x of b.boots) if (x.side === 'on') Object.assign(x, { side: 'more', parts: ['shadow'] }); return b; };
  const runs = [run('low'), run('low'), cast(run('mid')), cast(run('mid'))];
  assert.deepEqual(gateVerdict(runs).failures, []);
  assert.deepEqual(runs.map((r) => ofTheGate(r, 'shadow')), [true, true, true, true]);
  assert.deepEqual(runs.map((r) => ofTheGate(r)), [true, true, false, false]);
  const both = { tier: 'mid', parts: ['shadow'], boots: [boot('off'), boot('on', { cull: 12 }), boot('more', { cull: 9 }), boot('more', { cull: 9 }), boot('on', { cull: 12 }), boot('off')] };
  assert.equal(ofTheGate(both, 'shadow'), false, 'what the part brings is no run of the gate');
  assert.deepEqual([pairsOf(both), pairsOf(both, 'more')].map((ps) => ps.map((p: Any) => p.on.views[0].judged.p50)), [[12, 12], [9, 9]]);
  assert.equal(ofTheGate({ tier: 'low', boots: [boot('ceiling')] }), false);
  // today's path cast all of it: that boot measured nothing of the part
  const more = { ...boot('more'), parts: ['shadow'] };
  assert.match(bootFaults(more, true)[0], /today's path cast every shadow/);
  more.views[0].wgen = { sun: { maps: 3, old: 0 } };
  assert.deepEqual(bootFaults(more, true), []);
  more.views[1].newAlways = false;
  assert.match(bootFaults(more, true)[0], /^more Vivec.*without a draw of the new path/);
});

test('the gate: each condition fails by itself', opts, async () => {
  const { gateVerdict } = await lib();
  const fails = (runs: Any[], re: RegExp): void => {
    const v = gateVerdict(runs);
    assert.equal(v.pass, false);
    assert.ok(v.failures.some((f: string) => re.test(f)), `${re} not in: ${v.failures.join(' | ')}`);
  };
  fails([], /low: 0 pairs/);
  fails(all().slice(0, 3), /mid: 2 pairs that count, 4 are needed/);
  fails(all({ cull: 13 }), /18\.\d% less, 25\.0% is asked/); // 16 -> 13
  const onePair = all();
  onePair[0].boots[1] = boot('on', { cull: 14 }, good);
  fails(onePair, /a pair with 12\.5% less/);
  fails(all({ cull: 10, rend: 16 }), /moved, not gone: rend fell by 2 of 6 ms/);
  fails(all({ cull: 10, engine: 27 }), /moved, not gone: the engine frame/);
  fails(all({ cull: 10, p95: 60 }), /low Balmora\/street: frame p95 34 -> 60 ms/);
  fails(all({ cull: 10, gpu: 6 }), /low Balmora\/street: GPU 5 -> 6 ms/);
  fails(all({ cull: 10, gpu: null }), /low Balmora\/street: GPU/); // no reading is no pass
  const noisy = all();
  noisy[0].boots[3] = boot('off', { cull: 17 });
  fails(noisy, /does not count, its off boots are 6\.3% apart/);
  fails(all().map((r) => ({ ...r, hasNew: false })), /no new path/);
  fails(all().map((r) => ({ ...r, faults: ['on Vivec: x'] })), /on Vivec: x/);
  fails(all().map((r) => ({ ...r, pictures: [] })), /no pictures were compared/);
  fails(all().map((r) => ({ ...r, pictures: [{ name: 'x', pass: false, why: 'a patch' }] })), /picture x: a patch/);
  // high need not be 25% lower, but it must not be slower
  assert.equal(gateVerdict([...all(), run('high', { cull: 16 }), run('high', { cull: 16 })]).pass, true);
  fails([...all(), run('high', { cull: 18 }), run('high', { cull: 18 })], /high Balmora\/street: frame p50/);
});

test('the share step 1 can take: solid statics and live objects, main view and each map of the sun', opts, async () => {
  const { stepOneShare } = await lib();
  const r = (pass: string, kind: string, surface: string, leaves: number): Any => ({ pass, kind, surface, leaves });
  const s = stepOneShare({ frames: 100, shadowWidths: [1000, 6000], rows: [{ ...r('scene', 'pagedNear', 'solid', 200), kept: 200 }, r('scene', 'pagedFar', 'solid', 40), r('scene', 'pagedNear', 'cutout', 60),
    r('scene', 'liveObject', 'solid', 10), r('scene', 'actor', 'solid', 90), r('shadow0', 'pagedNear', 'solid', 50), r('shadow1', 'liveStatic', 'solid', 30), r('shadow1', 'actor', 'solid', 20), r('other', 'interface', 'blended', 500)] });
  assert.equal(s.total, 1000);
  assert.deepEqual(s.passes, [{ pass: 'scene', width: null, paged: 240, live: 10, full: 40, all: 400 }, { pass: 'shadow0', width: 1000, paged: 50, live: 0, full: 50, all: 50 }, { pass: 'shadow1', width: 6000, paged: 0, live: 30, full: 30, all: 50 }]);
  assert.equal(s.main, 0.25);
  assert.equal(s.shadows, 0.08);
  assert.ok(Number.isNaN(stepOneShare(null).main)); // nothing counted is no share
});

test('the ceiling: what each hidden kind costs, and a hook that hid nothing', opts, async () => {
  const { ceilingOf } = await lib();
  const row = (what: string, p50: number, draws: number): Any => ({ name: `Balmora/street, ${what}`, judged: { p50 }, draws });
  const rows = [row('everything', 10, 1000), row('no statics', 7, 700), row('no actors', 8, 800), row('no statics or their shadows', 6, 600), row('no world', 2, 50), row('everything again', 10.4, 1000)];
  assert.deepEqual(ceilingOf(rows), { all: 10.2, apart: 0.4, statics: 3.2, staticsAndShadows: 4.2, actors: 2.2, world: 8.2, share: 0.31, fault: null });
  const old = ceilingOf([rows[0], rows[4], rows[5]]); // an engine without the hook
  assert.equal(old.statics, null); assert.equal(old.share, null); assert.equal(old.world, 8.2); assert.equal(old.fault, null);
  assert.match(ceilingOf([rows[0], row('no statics', 10, 1000), rows[5]]).fault, /not hidden: 1000 draws with them, 1000 without/);
});

test('can step 1 reach the gate: the ceiling times the solid share', opts, async () => {
  const { ceilingVerdict } = await lib();
  const r = (pass: string, kind: string, surface: string, leaves: number): Any => ({ pass, kind, surface, leaves });
  const count = { rows: [r('scene', 'pagedNear', 'solid', 60), r('scene', 'liveStatic', 'solid', 20), r('scene', 'pagedNear', 'cutout', 20), r('scene', 'actor', 'solid', 500), r('shadow0', 'pagedNear', 'solid', 10), r('shadow1', 'pagedFar', 'cutout', 10)] };
  const of = (statics: number | null, staticsAndShadows: number | null, apart = 0.1) => ceilingVerdict({ all: 10, apart, statics, staticsAndShadows }, count);
  assert.deepEqual([of(4, 5).main, of(4, 5).both, of(4, 5).verdict], [0.32, 0.37, 'can']); // 4 x 80 of 100; + 1 x 10 of 20
  assert.equal(of(2.5, 5).verdict, 'with shadows'); // 20%, 32.5%
  assert.equal(of(1, 2).verdict, 'cannot');
  assert.equal(of(3.2, 4, 0.1).verdict, 'again'); // 25.6%, and the rows are 1% apart
  assert.equal(of(2, 3.8, 0.1).verdict, 'again'); // 16%, but 25% with the maps
  assert.equal(of(null, null).verdict, null); // no hook
  assert.equal(ceilingVerdict({ all: 10, apart: 0, statics: 4, staticsAndShadows: 5 }, { rows: [] }).verdict, null); // nothing counted
  assert.match(of(1, 2).say, /step 1 CANNOT reach it/);
});

test('an "on" boot that fell back to the old path is no measurement', opts, async () => {
  const { bootFaults } = await lib();
  assert.deepEqual(bootFaults(boot('on'), true), []);
  assert.match(bootFaults(boot('on', { drew: false }), true)[0], /without a draw of the new path/);
  assert.deepEqual(bootFaults(boot('on', { drew: false }, { drew: false }), false), []); // today's engine: off against off
  assert.equal(bootFaults({ side: 'off', views: [] }, false).length, 1);
  assert.equal(bootFaults({ side: 'off', error: 'pose', views: [] }, false).length, 1);
  assert.equal(bootFaults({ side: 'off', views: [{ name: 'x', judged: { n: 0 } }] }, false).length, 1);
});

test('a sample: the new path\'s own work counts, and the longest frame says what it held', opts, async () => {
  const { readSample, crossed } = await lib();
  const s = readSample({ f: [[4, 6, 0, null, 0, 0], [4, 6, 1, 20, 20, 50], [5, 30, 1, 60, 80, 50]], raf: [20, 60], eng: [18, 20],
    p0: { n: 100, ms: { rend: 1000, upd: 200 } }, p1: { n: 200, ms: { rend: 2200, upd: 500 } } });
  assert.deepEqual(s.judged, { n: 3, p50: 11, p95: 36, mean: 19 });
  assert.deepEqual(s.phases, { rend: 12, upd: 3 });
  assert.equal(s.engine, 19);
  assert.deepEqual(s.longest, { ms: 60, at: 80, cull: 5, draw: 30, extra: 1 });
  assert.equal(s.newAlways, false); // the first frame was drawn without the new path
  assert.equal(readSample({ f: [] }).newAlways, false);
  assert.equal(crossed({ axis: 'x', at: -16384 }, { x: -15263 }, { x: -16500 }), true);
  assert.equal(crossed({ axis: 'x', at: -16384 }, { x: -15263 }, { x: -16000 }), false);
  assert.equal(crossed({ axis: 'x', at: -16384 }, { x: -15263 }, null), false);
});

test('a view is measured when the still draws are no longer recorded again', opts, async () => {
  const { recordsSettled, gateVerdict } = await lib();
  assert.equal(recordsSettled([]), false);
  assert.equal(recordsSettled([5]), false);
  assert.equal(recordsSettled([400, 120]), false); // falling
  assert.equal(recordsSettled([2, 400]), false); // it has just begun
  assert.equal(recordsSettled([400, 120, 40, 38]), true);
  assert.equal(recordsSettled([1, 0]), true);
  assert.equal(recordsSettled([undefined, undefined]), false); // an engine that does not say
  const runs = all();
  runs[0].boots[0].views[0].recordsSettled = false;
  assert.ok(gateVerdict(runs).failures.some((f: string) => /still being recorded again/.test(f)));
});

test('two pictures: what moves is left out, a patch is not', opts, async () => {
  const { pictureVerdict } = await lib();
  const W = 100, H = 60;
  const pic = (...rects: [number, number, number, number, number][]): Any => {
    const data = new Uint8Array(W * H * 4).fill(100);
    for (const [x, y, w, h, c] of rects) for (let v = y; v < y + h; v++) for (let u = x; u < x + w; u++) data[(v * W + u) * 4] = c;
    return { width: W, height: H, data };
  };
  const old = pic();
  assert.equal(pictureVerdict([old, pic(), pic(), old]).pass, true);
  assert.equal(pictureVerdict([old, pic([0, 0, W, H, 102]), pic(), old]).pass, true); // 2 of 255
  assert.equal(pictureVerdict([old, pic([0, 0, W, H, 103]), pic(), old]).pass, false);
  // a 4x4 patch is 0.27% of this small picture: both rules see it
  const patch = pictureVerdict([old, pic(), pic([10, 20, 4, 4, 200]), old]);
  assert.equal(patch.pass, false);
  assert.deepEqual(patch.patches, [{ x: 10, y: 20, w: 4, h: 4, pixels: 16, frame: 2 }]);
  // the same place moves between the two old ones: left out, with its neighbours
  const moved = pictureVerdict([old, pic(), pic([9, 19, 6, 6, 200]), pic([10, 20, 4, 4, 200])]);
  assert.equal(moved.pass, true);
  assert.equal(moved.masked, 0.006);
  const all = pictureVerdict([old, pic(), pic(), pic([0, 0, W, 30, 200])]);
  assert.match(all.why, /moves, not compared/);
  assert.throws(() => pictureVerdict([old, { width: 1, height: 1, data: new Uint8Array(4) }, old, old]), /size differs/);
});

test('s2581: the boots, their pages, and the walk over the border', opts, async () => {
  const s = await scenario(), { PLACES } = await lib();
  assert.deepEqual(s.plan({}), { tier: 'mid', sides: ['off', 'on', 'on', 'off'], street: false, places: PLACES });
  assert.deepEqual(s.plan({ S2581_STREET: '1' }).places.map((p: Any) => [p.scene, p.views.map((v: Any) => v.name)]), [['Balmora', ['street']]]);
  assert.throws(() => s.plan({ S2581_SIDES: 'off,new' }), /"new" is none of/);
  assert.throws(() => s.plan({ MEASURE_TIER: 'ultra' }));
  srcMatch(read('ci', 'jenkins', 'run-harness.sh'), /S\[0-9\]/); // passes S<id>_* and MEASURE_* on into the container
  assert.equal(s.skyIsClear('{"current":0,"next":-1,"transition":0}'), true);
  for (const sky of ['{"current":0,"next":4,"transition":0.5}', '{"current":3}', '']) assert.equal(s.skyIsClear(sky), false);
  assert.deepEqual([s.skyIsClear('{"current":4,"next":-1}', 4), s.skyIsClear('{"current":0,"next":-1}', 4)], [true, false]);
  // The door in rain: the sun's shadows are off outside there, and indoors never by the weather, so the maps change at every door.
  srcMatch(readFileSync(FILE, 'utf8'), /if \(boot\.firstOfSide\) await outOfTheHouse\(ctx, c, side, views, RAIN\);/);
  srcMatch(read('openmw', 'components', 'sceneutil', 'shadow.cpp'), /void ShadowManager::enableOutdoorMode\(\)[\s\S]{0,250}if \(mSunGate\.mSuppressed\)\s*mShadowTechnique->disableShadows\(true\);/);
  assert.doesNotMatch(s.query('low', 'off'), /wgen|wgcount/);
  // no page without shadows: its shaders are not baked, and it would be drawn by WebGL2 (fa9f1157, low)
  for (const side of s.SIDES) assert.doesNotMatch(s.query('low', side), /noshadow/);
  assert.equal(s.query('low', 'ceiling'), s.query('low', 'off'));
  assert.match(s.query('low', 'on'), /&tier=low&perfstats=1&wgperf=0&grass=0&meshround=0&wgen=1$/);
  assert.match(s.query('low', 'check'), /&wgen=check$/);
  assert.match(s.query('low', 'count'), /&meshround=0&wgcount=1$/); // the gate's numbers: today's path
  assert.match(s.query('low', 'countnew'), /&meshround=0&wgen=1&wgcount=1$/);
  const glue = read('wasm-build', 'webgpu', 'osg', 'gen_glue.cpp');
  assert.throws(() => s.plan({ S2581_SIDES: 'off,more' }), /S2581_PARTS/);
  assert.throws(() => s.plan({ S2581_SIDES: 'off,more', S2581_PARTS: 'moon' }), /"moon" is none of/);
  process.env.S2581_PARTS = 'shadow,ground';
  try {
    for (const side of ['more', 'pictures']) assert.match(s.query('mid', side), /&wgen=1&wgenshadow=1&wgenground=1$/);
    assert.match(s.query('mid', 'on'), /&wgen=1$/, '"on" stays the plain switch, or nothing is compared');
    assert.doesNotMatch(s.query('mid', 'off'), /wgen/);
  } finally { delete process.env.S2581_PARTS; }
  for (const q of Object.values(s.PARTS) as string[]) assert.ok(glue.includes(`[?&]${q.slice(1).replace(/cell$/, '(cell')}`), q);
  srcMatch(glue, /\[\?&\]wgen=\(1\|check\)/); // the page asks for what the glue knows, and reads what it writes
  for (const field of ['shapes', 'compared', 'differ']) srcMatch(glue, new RegExp(`w\\.${field} = `));
  assert.doesNotMatch(s.query('low', 'ceiling'), /noassets/);
  process.env.S2581_NOPACK = '1';
  try { assert.match(s.query('low', 'ceiling'), /&noassets=1$/); } finally { delete process.env.S2581_NOPACK; }
  srcMatch(read('play', 'index.html'), /\[\?&\]noassets\\b[\s\S]{0,1800}'\/mods\/' \+ ASSET_PACK_NAME/); // the switch, and where the pack is mounted
  srcMatch(read('play', 'index.html'), /ASSET_PACK_NAME = 'openmw-web-assets\.bsa'/);
  assert.equal(s.windowSize, '1920,1080');
  assert.equal(PLACES[0].views[0].name, 'street');
  assert.ok(PLACES.at(-1).interior && PLACES.slice(0, -1).every((p: Any) => !p.interior), 'the room is last');
  const v = PLACES[0].views[0], b = PLACES[0].walk.border;
  assert.equal(Math.abs(b.at % 8192), 0);
  const speed = Math.sin((v.yaw * Math.PI) / 180), away = (b.at - v.x) / speed; // straight ahead, x is the sine of the yaw
  assert.ok(away > 0 && away < 2000, `the border is ${Math.round(away)} units ahead`);
});

test('counted with ?wgen=1 and without: the triangles of both paths together, row by row', opts, async () => {
  const { countsApart, stepOneShare } = await lib();
  const r = (pass: string, kind: string, surface: string, triangles: number, freshTriangles?: number): Any =>
    ({ pass, kind, surface, leaves: triangles ? 2 : 0, kept: 0, triangles, untold: 0, ...(freshTriangles ? { fresh: 3, freshTriangles } : {}) });
  const old = { shadowWidths: [1000, 6000], rows: [r('scene', 'pagedNear', 'solid', 9000), r('scene', 'pagedNear', 'cutout', 700), r('scene', 'actor', 'solid', 4000), r('shadow1', 'pagedNear', 'solid', 5000)] };
  // The new path took the solid ones; the window met the two maps the other way round.
  const now = { shadowWidths: [6000, 1000], rows: [r('scene', 'pagedNear', 'solid', 1000, 8000), r('scene', 'pagedNear', 'cutout', 700), r('scene', 'actor', 'solid', 4000), r('shadow0', 'pagedNear', 'solid', 0, 5000)] };
  assert.deepEqual(countsApart(old, now), { old: 18700, now: 18700, fresh: 13000, apart: [] });
  now.rows[2].triangles = 4500; now.rows[0].freshTriangles = 6000;
  assert.deepEqual(countsApart(old, now).apart, [{ row: 'scene pagedNear solid', old: 9000, now: 7000 }, { row: 'scene actor solid', old: 4000, now: 4500 }]);
  assert.deepEqual(countsApart(old, { rows: old.rows.slice(1) }).apart[0], { row: 'scene pagedNear solid', old: 9000, now: 0 });
  assert.equal(stepOneShare(old).total, 8, 'the leaves are today\'s path alone');
  // So the share of step 1 is told where today's path drew everything, and nowhere else.
  const s = await scenario(), said = (n: Any, today: boolean): string[] => { const l: string[] = []; s.sayCount({ log: (t: string) => { l.push(t); } }, 'a view', n, 1, today); return l; };
  assert.deepEqual([said(old, true), said(now, false)].map((l) => l.filter((t) => /step1|%/.test(t)).length), [1, 0]);
  assert.equal(said(now, false).length, now.rows.length, 'its rows are told all the same');
  srcMatch(readFileSync(FILE, 'utf8'), /today = boot\.side !== 'countnew';\s*sayCount\(ctx, name, n, draws, today\);\s*boot\.views\.push\(\{ name, count: n, \.\.\.\(today \? \{ stepOne/);
});

test('the counter with ?wgen=1: asked once a pass, what was drawn and not what is claimed, and the new path\'s own drawable is no leaf', opts, () => {
  const glue = read('wasm-build', 'webgpu', 'osg', 'gen_glue.cpp'), bridge = read('wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp');
  assert.equal((glue.match(/GenBridge::counting\(\)/g) ?? []).length, 2, 'the main view and a map of the sun');
  srcMatch(glue, /mDraws->run\([^;]*;\s*scene->givePass\(\);\s*if \(OmwWgpu::GenBridge::counting\(\)\)\s*count\(\*mCamera, mParts, \[this\]\(std::uint32_t slot\) \{ return mDraws->ran\(slot\); \}\);/);
  srcMatch(glue, /if \(!OmwWgpu::GenBridge::counting\(\)\)\s*return mSun->draw\(camera, groupAt\);/);
  srcMatch(bridge, /if \(counting\(\) && _drawable && _drawable != gOurs && /);
  srcMatch(read('wasm-build', 'webgpu', 'gen', 'gen_record.cpp'), /bool Draws::ran\(std::uint32_t slot\) const/);
});

test('s2581: the names it reads are written', opts, async () => {
  const src = readFileSync(FILE, 'utf8') + readFileSync(LIB, 'utf8');
  const engine = read('openmw', 'apps', 'openmw', 'engine.cpp'), page = read('play', 'index.html');
  const scene = read('wasm-build', 'webgpu', 'wgpu_scene.cpp'), bridge = read('wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp');
  srcMatch(engine, /globalThis\.__omwPhase\.cull = \$0/);
  srcMatch(engine, /globalThis\.__omwPhase\.draw = \$1/);
  srcMatch(engine, /ms\.rend = \$11/);
  srcMatch(engine, /globalThis\.__omwPhases = p/);
  srcMatch(engine, /p\.n = \$0/);
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'vismask.hpp'), /Mask_Actor = \(1 << 3\),\s*Mask_Player = \(1 << 4\)/);
  for (const f of ['omw_debug_hide_actors', 'omw_debug_hide_mask']) { srcMatch(engine, new RegExp(`${f}\\(`)); srcMatch(src, new RegExp(`_${f}`)); }
  srcMatch(page, /window\.__frameMs = /);
  srcMatch(engine, /omw_debug_hide_mask\(unsigned int hide, int everywhere\)[\s\S]{0,300}SceneUtil::setWebMainViewHidden\(hide\)/);
  const shadows = read('openmw', 'components', 'sceneutil', 'mwshadowtechnique.cpp'); // held before the maps are fitted
  srcMatch(shadows, /cullShadowReceivingScene\(&cv\);[\s\S]{0,1500}cv\.setCalculatedFarPlane\(sWebHeldFar\);[\s\S]{0,600}Frustum frustum\(&cv/);
  srcMatch(shadows, /cv->getTraversalMask\(\) & ~sWebMainHidden/);
  srcMatch(page, /window\.__omwRenderer = dec;/);
  srcMatch(src, /v\.renderer\?\.chosen !== 'webgpu' \|\| !\(v\.presented > 0\)/); // who drew, not who was asked for
  srcMatch(page, /var omwGpuMem = /);
  for (const k of ['frame', 'keepRecords', 'keptHeld', 'draws', 'keptDraws', 'leaves', 'unkept', 'gpuMs', 'gpuShadow', 'gpuBefore', 'gpuScene', 'gpuPost', 'gpuCanvas']) srcMatch(scene, new RegExp(`[{ .]${k}(?:: | = )`), k);
  srcMatch(bridge, /wgcount=1/);
  srcMatch(bridge, /bool counting\(\)\s*\{\s*return gCounting;/); // one plain bool a leaf while nobody counts
  srcMatch(bridge, /void setCounting\(bool on\)\s*\{\s*gCounting = on;/); // its export is in engine.cpp: the link script gives the bridge no OMW_TEST_HOOKS
  srcMatch(bridge, /namespace MWRender::WebGpu\s*\{\s*void setCounting\(bool on\)/);
  srcMatch(engine, /#if defined\(OMW_TEST_HOOKS\) && defined\(OMW_WEBGPU\)\s*namespace MWRender::WebGpu\s*\{\s*void setCounting\(bool on\);[\s\S]{0,600}omw_debug_wgcount\(int on\)/);
  srcMatch(src, /_omw_debug_wgcount/);
  assert.equal((src.match(/_omw_debug_hide_mask\(/g) ?? []).length, 1); // one place hides kinds, and it refuses a page with ?wgen=1
  srcMatch(src, /wgen=1[^\n]*location\.search[\s\S]{0,300}_omw_debug_hide_mask\(/);
  srcMatch(bridge, /globalThis\.__omwWgCount = /);
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'vismask.hpp'), /Mask_Static = \(1 << 11\)/);
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'objects.cpp'), /s\.main = \$0/);
});

test('the counter\'s names: the cameras and the paging it tells apart', opts, () => {
  srcMatch(read('openmw', 'components', 'misc', 'constants.hpp'), /SceneCamera = "SceneCam"/);
  srcMatch(read('openmw', 'components', 'sceneutil', 'mwshadowtechnique.cpp'), /setName\("ShadowCamera"\)/);
  const water = read('openmw', 'apps', 'openmw', 'mwrender', 'water.cpp');
  for (const n of ['RefractionCamera', 'ReflectionCamera']) srcMatch(water, new RegExp(`setName\\("${n}"\\)`));
  // only a chunk of the active grid gets a cull callback, and a chunk's mask is Mask_Static alone
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'objectpaging.cpp'), /if \(activeGrid\)[\s\S]{0,400}group->addCullCallback\(new SceneUtil::LightListCallback\)/);
});

test('the gate takes pictures from a run that made only pictures, and its faults', opts, async () => {
  const { gateVerdict } = await lib();
  const bare = all().map((r) => ({ ...r, pictures: [] }));
  const looked = (more: Any = {}): Any => ({ tier: 'low', hasNew: false, faults: [], boots: [{ side: 'pictures', views: [] }], pictures: [{ name: 'Vivec/canton', pass: true }], ...more });
  assert.deepEqual(gateVerdict([...bare, looked()]).failures, []);
  assert.match(gateVerdict([...bare, looked({ pictures: [{ name: 'x', pass: false, why: 'a patch' }] })]).failures.join('\n'), /^picture x: a patch$/);
  assert.match(gateVerdict([...bare, looked({ faults: ['pictures: the live switch did not go back'] })]).failures.join('\n'), /live switch/);
});

// The first evening after the release (wasm-build/wgen-evening.sh). Only its refusals and its dry run are run here.
const EVENING = join(ROOT, 'wasm-build', 'wgen-evening.sh');
test('the evening script waits for the release and for quiet, and measures in the order that decides', gitOpts, () => {
  const marks = tmpDir('wgen-evening-');
  const go = (...a: string[]) => {
    const r = spawnSync('bash', [EVENING, ...a], { encoding: 'utf8', timeout: 20_000, env: { ...process.env, WGEN_MARKS: marks } });
    return { status: r.status, out: r.stdout + r.stderr };
  };
  const early = go();
  assert.equal(early.status, 1);
  srcMatch(early.out, /STOP: the release is not out/);
  writeFileSync(join(marks, 'RELEASED'), '');
  writeFileSync(join(marks, 'QUIET'), 'a gate run');
  srcMatch(go().out, /STOP: somebody bakes or measures .*a gate run/);
  assert.equal(readFileSync(join(marks, 'QUIET'), 'utf8'), 'a gate run', 'the mark of another is never taken away');
  rmSync(join(marks, 'QUIET'));
  mkdirSync(join(marks, 'hold'));
  writeFileSync(join(marks, 'hold', 'quiet-january-only'), '');
  srcMatch(go().out, /STOP: January still waits/); // else other worktrees' tests run beside a measurement
  assert.ok(existsSync(join(marks, 'hold', 'quiet-january-only')) && !existsSync(join(marks, 'QUIET')));
  srcMatch(go('lunch').out, /STOP: no step "lunch"/);
  const dry = go('--dry-run');
  assert.equal(dry.status, 0, dry.out);
  const sides = [...dry.out.matchAll(/MEASURE_TIER=(\w+) S2581_SIDES=([\w,]+)/g)].map((m) => `${m[1]} ${m[2]}`);
  assert.deepEqual(sides.slice(0, 7), ['low ceiling', 'mid ceiling', 'high ceiling', 'low check', 'mid check', 'low pictures', 'mid pictures']);
  assert.deepEqual(sides.slice(7, 10), ['mid off,on,more,more,on,off', 'high off,on,more,more,on,off', 'mid pictures']);
  assert.equal(dry.out.match(/S2581_PARTS=shadow/g)?.length, 3);
  assert.equal(dry.out.match(/S2581_DOOR=1/g)?.length, 2);
  assert.ok(sides.slice(10).length === 4 && sides.slice(10).every((x) => / off,on,on,off$/.test(x)), sides.join('; '));
  const parts = go('--dry-run', 'parts'); // only when asked: each part alone before the next one joins it
  assert.deepEqual([...parts.out.matchAll(/S2581_SIDES=(\w+).*?S2581_PARTS=([\w,]+)/g)].map((m) => `${m[1]} ${m[2]}`), ['check ground', 'pictures ground', 'check ground,cut', 'pictures ground,cut'], parts.out);
  // the harness image is made once, the disk has a floor, and QUIET is made only where there is none
  const sh = readFileSync(EVENING, 'utf8');
  srcMatch(sh, /set -C; echo "\$mark" > "\$MARKS\/QUIET"/);
  srcMatch(sh, /"HARNESS_BUILD_IMAGE=\$\(\(1 - made\)\)"/);
  // what it started ends with it, before its mark goes; it looks before each step; 24 GB before the engine's build
  srcMatch(sh, /trap 'end_child; ! still_mine \|\| rm -f "\$MARKS\/QUIET"' EXIT/);
  srcMatch(sh, /say "== \$s"\n  alone\n/);
  // QUIET stops everybody's tests: only what plays or measures may hold it, never a bake
  srcMatch(sh, /if on_card "\$s"; then quiet_on; else quiet_off; fi\n  say "== \$s"/);
  srcMatch(sh, /^on_card\(\) \{ case "\$1" in ceiling\|check\|pictures\|why\|casters\|parts\|gate\) return 0;; esac; return 1; \}$/m);
  // the engine is linked with the OSG that players get (OT3-1505)
  srcMatch(dry.out, /--build-context openmw-builder64:1=docker-image:\/\/openmw-builder64:bufferwalk .*OMW_WEBGPU=1/);
  srcMatch(sh, /DISK_FLOOR:-16\}/);
  srcMatch(sh, /room 28 8\n/);
  for (const m of sh.matchAll(/^.*(?:npm ci --|measure\.mjs --why|wgsl-bake\.mjs \|\|).*$/gm)) if (!m[0].startsWith('#')) assert.match(m[0], /long bash ci\/capped\.sh/);
  assert.doesNotMatch(sh, /prune|docker (rmi|image rm|builder|buildx)/, 'it takes away nothing: it cannot know whose it is');
  // one lane, no retry, the shaders and their copies before the image
  assert.equal(dry.out.match(/HARNESS_LANES=1 HARNESS_RETRY=0/g)?.length, 14);
  const at = ['wgen-compile.sh', 'wgsl-bake.mjs', 'gen-wgsl.mjs --pack', 'TEST_HOOKS=1 --build-arg OMW_WEBGPU=1', 'S2581_SIDES=ceiling'].map((x) => dry.out.indexOf(x));
  assert.ok(at.every((x, i) => x > (at[i - 1] ?? 0)), at.join(' '));
});

test('the evening script ends what it started when it is ended itself', opts, async () => {
  // Its own three functions, with a child that has a child, as run-harness.sh has a docker client.
  const sh = readFileSync(EVENING, 'utf8'), dir = tmpDir('wgen-ends-');
  const part = (from: string, to: string) => { const a = sh.indexOf(from), b = sh.indexOf(to, a); assert.ok(a > 0 && b > a, from); return sh.slice(a, b); };
  writeFileSync(join(dir, 't.sh'), `set -euo pipefail
MARKS='${dir}'; OUT='${dir}'; DRY=0; FLOOR=0; disk_gb() { echo 100; }; die() { echo "STOP: $*"; exit 1; }
${part('still_mine() {', '# By what run-harness.sh')}${part('mark=""; child=""', 'alone() {')}${part('long() {', 'build() {')}
mark=ours; echo ours > "$MARKS/QUIET"
${part("trap 'end_child;", 'fi\nfree_gb')}
long bash -c 'sleep 60 & echo $! > ${dir}/grandchild; wait' || true
`);
  const run = spawn('bash', [join(dir, 't.sh')], { stdio: 'ignore' });
  const left = new Promise((r) => run.on('exit', r));
  for (let i = 0; i < 100 && !(existsSync(join(dir, 'grandchild')) && readFileSync(join(dir, 'grandchild'), 'utf8').trim()); i++) await new Promise((r) => setTimeout(r, 50));
  const pid = Number(readFileSync(join(dir, 'grandchild'), 'utf8'));
  const lives = () => { try { return !/^State:\s+Z/m.test(readFileSync(`/proc/${pid}/status`, 'utf8')); } catch { return false; } };
  assert.ok(pid > 1 && lives());
  run.kill('SIGTERM');
  await left;
  for (let i = 0; i < 40 && lives(); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(!lives(), 'the child of the child has ended too');
  assert.ok(!existsSync(join(dir, 'QUIET')), 'and its own mark is gone');
});

test('the compile step before any bake uses the flags of the bake', opts, () => {
  const compile = read('wasm-build', 'wgen-compile.sh'), link = read('wasm-build', 'link-openmw.sh'), configure = read('configure-openmw.sh');
  for (const flag of ['-pthread', '-fwasm-exceptions', '-msimd128', '--use-port=emdawnwebgpu', '-std=c++17', '-std=c++20', '-D_LIBCPP_ENABLE_CXX17_REMOVED_FEATURES',
    '-DBT_USE_DOUBLE_PRECISION', 'mygui_char_traits_fix.h', 'gl_compat.h', '/MYGUI', 'deps/src/bullet3/src', 'deps/src/boost_1_85_0']) {
    assert.ok(link.includes(flag), `link-openmw.sh no longer has ${flag}`);
    assert.ok(compile.includes(flag), `wgen-compile.sh lacks ${flag}`);
  }
  for (const flag of ['-DOMW_WEBGPU', '-DOMW_TEST_HOOKS']) assert.ok(configure.includes(flag) && compile.includes(flag), flag);
  // the same files as the bake: a new directory there is a new line here
  assert.deepEqual([...link.matchAll(/"\$ROOT"\/(wasm-build\/webgpu\/[\w/*.]+\.cpp)/g)].map((m) => m[1]).filter((f) => !compile.includes(f!)), []);
  for (const f of configure.match(/-Wno-[\w=-]+/g) ?? []) assert.ok(compile.includes(f), f);
});

test('the compile step starts only when it may, knows every file of the branch, and the evening reads what it said', gitOpts, () => {
  const marks = tmpDir('wgen-compile-'), script = join(ROOT, 'wasm-build', 'wgen-compile.sh');
  const go = (...a: string[]) => {
    const r = spawnSync('bash', [script, ...a], { encoding: 'utf8', timeout: 20_000, env: { ...process.env, WGEN_MARKS: marks, YAML_INC: join(marks, 'none') } });
    return { status: r.status, out: r.stdout + r.stderr };
  };
  srcMatch(go().out, /STOP: the release is not out/);
  writeFileSync(join(marks, 'RELEASED'), '');
  writeFileSync(join(marks, 'QUIET'), 'a gate run');
  srcMatch(go().out, /STOP: somebody bakes or measures/);
  rmSync(join(marks, 'QUIET'));
  mkdirSync(join(marks, 'hold'));
  writeFileSync(join(marks, 'hold', 'quiet-january-only'), '');
  srcMatch(go().out, /STOP: January still waits/);
  rmSync(join(marks, 'hold', 'quiet-january-only'));
  srcMatch(go().out, /STOP: (no yaml-cpp headers|\d+ GB of disk free, 14 are asked for)/); // and with that it never gets to docker
  srcMatch(readFileSync(script, 'utf8'), /may\n\[ -d "\$YAML_INC\/yaml-cpp" \][^\n]*\n(?:docker image inspect)/);
  // the table: only its last line counts, and only for this commit
  const git = (...a: string[]) => spawnSync('git', ['-C', ROOT, ...a], { encoding: 'utf8' });
  const sha = git('rev-parse', '--short=12', 'HEAD').stdout.trim();
  assert.notEqual(go('--verdict').status, 0);
  mkdirSync(join(marks, 'january', 'after'), { recursive: true });
  const table = join(marks, 'january', 'after', `compile-${sha}.txt`);
  writeFileSync(table, 'ok      3s card plain a.cpp | \nNOT all compiled: 1 of 2 steps failed\n');
  assert.notEqual(go('--verdict').status, 0);
  writeFileSync(table, 'ok      3s card plain a.cpp | \nall compiled: 1 steps of x against y\n');
  assert.equal(go('--verdict').status, 0);
  // the list is of git's, so it needs the branch it is compared with
  if (git('rev-parse', '-q', '--verify', 'ot3-january').status !== 0) return;
  const list = go('--list');
  assert.equal(list.status, 0, list.out.slice(-300));
  const lines = list.out.trim().split('\n');
  assert.deepEqual(lines.slice(0, 2), ['card self self:good', 'card self self:bad']);
  assert.ok(lines.slice(2).every((x) => /^(card|osg|leaf) plain wasm-build\/webgpu\/|^engine (plain|hooks) openmw\//.test(x)), lines.join(' '));
  assert.equal(lines.filter((x) => x.startsWith('engine plain')).length, lines.filter((x) => x.startsWith('engine hooks')).length);
});

test('out of a house: when the new path has the street again', opts, async () => {
  const { backOnTheStreet, bootFaults } = await lib();
  const steps = [[900, 0, 200, 4, 0, 0], [950, 30, 200, 4, 2, 0.4], [1000, 92, 210, 5, 0, 1.25], [4000, 100, 240, 5, 0, 0]];
  assert.deepEqual(backOnTheStreet(steps), { outsideMs: 900, most: 100, firstMs: 950, mostMs: 1000, skipped: 1, missing: 2, recordMs: 1.25 });
  assert.deepEqual(backOnTheStreet([]), { outsideMs: null, most: 0, firstMs: null, mostMs: null, skipped: 0, missing: 0, recordMs: 0 });
  const row = { name: 'Balmora, out of a house', judged: { n: 9 }, newAlways: false, walkedOut: true };
  assert.deepEqual(bootFaults({ side: 'on', views: [{ ...row, door: { most: 100 } }] }, true), []);
  assert.match(bootFaults({ side: 'on', views: [{ ...row, door: { most: 0 } }] }, true).join(), /never drew the street again/);
  assert.deepEqual(bootFaults({ side: 'off', views: [{ ...row, door: { most: 0 } }] }, true), []);
});
