// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3548: what a long frame waited for (wasm-build/long-frames.mjs, s2093 with S2093_WHY=1), and the clock of Firefox's test display,
// which made every wait of a Firefox run a multiple of 25.2 ms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const DIR = join(import.meta.dirname, '..', '..', 'wasm-build');
const opts = existsSync(join(DIR, 'long-frames.mjs')) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const lib = () => import(join(DIR, 'long-frames.mjs')) as Promise<any>;

test('each long frame gets the one thing that filled half of it, and a loading screen none', opts, async () => {
  const { whyLong } = await lib();
  const at = [0, 17, 317, 334, 534, 551, 801, 818, 968, 985, 1135, 1152, 1302, 1319];
  const got = whyLong({ f: [...at.map((t) => [t, 0]), [2319, 1]],
    e: [[18, 300, 0, 0, 0, 0, 0], [552, 560, 0, 1, 0, 0, 0], [819, 959, 0, 0, 0, 2, 64], [1320, 2300, 0, 0, 0, 0, 0]], h: [[17, 300], [340, 530], [819, 959], [1320, 2300]],
    p: [[560, 230]], q: [[560, 235], [1153, 140]], n: [700, 790], l: [[990, 138, { lua: 100, rend: 30, gui: 1 }]], miss: [[20, 260, 'x', 0, 1, 0]] });
  assert.deepEqual(got.map((x: any) => [x.ms, x.cause]), [[300, 'file'], [250, 'graphics'], [200, 'held'], [150, 'engine'], [150, 'nothing'], [150, 'card']]);
  assert.equal(got[3].part, 'lua 100, rend 30');
  assert.deepEqual([got[1].made.landed, got[1].made.mods, got[3].made.texKB], [2, 1, 64]);
});

test('a frame handed out while the engine works, its callback late, does not hide the engine', opts, async () => {
  const { whyLong } = await lib();
  // The engine works from 1 to 285; the next frame is dated 17 and its callback runs at 286; the one after is dated 300.
  const got = whyLong({ f: [[0, 0], [17, 0], [300, 0]], e: [[1, 285, 1, 0, 0, 0, 0], [287, 295, 0, 0, 0, 0, 0]], h: [[1, 285]] });
  assert.deepEqual(got.map((x: any) => [x.ms, x.cause, x.eng, x.made.sync]), [[283, 'engine', 276, 1]]);
});

const slice = (s: string, why: string, states: string, flags: string, mallocKB: number, budget: string, total: number, pid = 42) => ['MajorGC:', String(pid).padStart(7), '0x0x7f0011223344', s.padStart(10),
  why.padEnd(20), states, flags, '81920'.padStart(8), String(mallocKB).padStart(8), '  3', '  9', ' 12', budget.padStart(6), String(total).padStart(6), ' 0.123', '    40'].join(' ');

test("Firefox's own log: the page's process alone, a line that is not understood is counted, no log is null", opts, async () => {
  const { gcLog } = await lib();
  // Column by column as js/src/gc/Statistics.cpp of 162 prints it. NOT from a real log.
  const log = ['MajorGC: PID     Runtime        Timestamp  Reason               States FSNR SizeKB   MllcKB   Zs  Cs  Rs  Budget total  bgwrk  evct4m',
    slice('9.300000', 'ALLOC_TRIGGER', '0 -> 0', 'F N ', 524288, '', 180), slice('29.300000', 'CC_FINISHED', '1 -> 4', '    ', 10240, '5.0', 170), slice('3.0', 'X', '0 -> 0', '    ', 1024, '', 90, 7),
    'MajorGC:      42 something else', 'MajorGC:      42 0x0x7f0011223344 TOTALS:       2 slices:   350      0', ''].join('\n');
  const stat = (t: number) => `42 (Isolated Web Co (x)) S ${Array(18).fill(0).join(' ')} ${t} 0 0`;
  const files: Record<string, string> = { log, '/proc/uptime': '1000.00 5', '/proc/42/stat': stat(95000), '/proc/42/comm': 'Isolated Web Co\n', '/proc/7/stat': stat(90000), '/proc/7/comm': 'firefox\n' };
  const read = (p: string) => files[p] ?? assert.fail(p);
  // The machine came up at 1,000,000, the process 950 s later; the page began at 1,950,000.
  const gc = gcLog('log', 1_950_000, { now: 2_000_000, read });
  assert.deepEqual(gc.slices.map((g: any) => [g.at, g.ms, g.why, g.mallocMB]), [[9300, 180, 'ALLOC_TRIGGER', 512], [29300, 170, 'CC_FINISHED', 10]]);
  assert.deepEqual([gc.bad, gc.others, gc.raw.length], [1, { firefox: 1 }, 4]);
  assert.equal(gcLog('nowhere', 0, { read: () => { throw new Error('ENOENT'); } }), null);
});

test('a slice is used once, for the stretch it fits, and names the frame only when it filled half of it', opts, async () => {
  const { whyLong } = await lib();
  const g = (at: number, ms: number) => ({ at, ms, why: 'W', mallocMB: 1 });
  const engine = [1, 201, 0, 0, 0, 0, 0], f = [[0, 0], [210, 0], [800, 1], [900, 0], [1010, 0]];
  // An engine frame of 200 and, a second later, a slice of 100 with a stretch of its own: whichever is asked first.
  const two = whyLong({ f, e: [engine], h: [[1, 201], [902, 1003]] }, { slices: [g(700, 100)] });
  assert.deepEqual(two.map((x: any) => [x.ms, x.cause]), [[210, 'engine'], [110, 'collector']]);
  assert.match(two[1].gc, /slice of 100 ms W, 1 MB, 0 ms off/);
  // A slice inside the engine's frame that filled most of it, and one that is a quarter of the gap.
  assert.equal(whyLong({ f: f.slice(0, 2), e: [engine], h: [[1, 201]] }, { slices: [g(100, 150)] })[0].cause, 'collector');
  const quarter = whyLong({ f: f.slice(0, 2), h: [[1, 201]] }, { slices: [g(100, 50)] })[0];
  assert.deepEqual([quarter.cause, /slice of 50 ms/.test(quarter.gc)], ['held', true]);
  assert.equal(whyLong({ f: f.slice(0, 2), h: [[1, 201]] }, { slices: [g(100, 60), g(110, 60)] })[0].cause, 'collector'); // two that add up
});

test('the clocks are one distance apart: a slice goes where that puts it, not to the length that fits best, and one that fits nowhere stays out', opts, async () => {
  const { fitSlices, whyLong, whyLines } = await lib();
  const g = (at: number, ms: number) => ({ at, ms, why: 'W', mallocMB: 1 });
  // 300 ms apart. The slice of 100 lies in the stretch of 130; an engine frame of 102 is a second away. The slice of 40 has no stretch.
  const h = [[1000, 1060], [2000, 2070], [3000, 3130], [4000, 4102], [5000, 5080]], slices = [g(760, 60), g(1770, 70), g(2815, 100), g(4780, 80), g(6000, 40)];
  const { fits, clock, left } = fitSlices(h, slices);
  assert.deepEqual([clock, left], [300, 0]); // the slice of 40 is after the last stretch: not of this time
  assert.deepEqual(fits.map(([x, s]: any) => [s.ms, x[0]]), [[100, 3000], [80, 5000], [70, 2000], [60, 1000]]);
  assert.equal(fitSlices(h, [...slices, g(3300, 40)]).left, 1);
  const t = { f: [[2990, 0], [3140, 0], [3990, 1], [3995, 0], [4110, 0]], e: [[4000, 4102, 0, 0, 0, 0, 0]], h };
  const gc = { slices, bad: 0, others: {} };
  assert.deepEqual(whyLong(t, gc).map((x: any) => [x.ms, x.cause]), [[150, 'collector'], [115, 'engine']]);
  assert.match(whyLines('x', t, gc)[0], /clocks 300 ms apart in 4 of them, at most 0 ms off, 0 fit nowhere: the collector's count holds only while/);
  assert.deepEqual(fitSlices([], slices), { fits: [], clock: null, left: 0 });
});

test('the line says from where a frame counts as over 100 ms on this display, and what was made', opts, async () => {
  const { whyLines } = await lib();
  const f = [0, 25.2, 50.4, 75.6, 151.2, 176.4, 277.2].map((ts) => [ts, 0]);
  const [head, first] = whyLines('Balmora', { f, e: [[177, 185, 1, 2, 3, 5, 2048]], p: [[185, 90]], n: [200, 201, 202, 203] });
  assert.match(head, /^WHY Balmora: 1 over 100 ms, 2 over 75: the browser's graphics process 1 \| display step 25\.2 ms \| pipelines on the spot 1, async 3, landed 4, shaders 2, textures 5 \(2 MB\) \| collector not logged$/);
  assert.match(first, /^ {2}101 ms at 0\.3 s: the browser's graphics process \| .*graphics process 90, card 0 \| on the spot 1, async 3, landed 4, shaders 2, textures 5 \(2048 KB\)$/);
});

test("the recorder in the page asks behind the engine's frame, which runs after the tick, and keeps stretches", opts, async () => {
  const { WHY, TAKE_WHY, whyLong } = await lib();
  let t = 0, raf: (ts: number) => void = () => assert.fail('no frame was asked for'), beat = () => {}, engine = 0;
  const sent: string[] = [], answers = { async: [] as (() => void)[], scope: [] as (() => void)[], done: [] as (() => void)[] };
  const later = (k: keyof typeof answers) => ({ then: (ok: () => void) => { answers[k].push(ok); } });
  class GPUQueue { writeTexture() { return 'w'; } onSubmittedWorkDone() { sent.push('done'); return later('done'); } }
  class GPUDevice { queue = new GPUQueue(); createRenderPipeline() { return 'p'; } createShaderModule() { return 'm'; } createRenderPipelineAsync() { return later('async'); }
    pushErrorScope() { sent.push('push'); } popErrorScope() { sent.push('pop'); return later('scope'); } }
  const w: any = { GPUDevice, GPUQueue, performance: { now: () => t, timeOrigin: 5 }, __omwHeld: { engine: (ms: number) => { engine += ms; } }, __omwHitch: { f: [0, 0] },
    setInterval: (f: () => void) => { beat = f; }, requestAnimationFrame: (f: (ts: number) => void) => { raf = f; }, JSON, Math };
  w.window = w; vm.createContext(w); vm.runInContext(WHY, w); vm.runInContext(WHY, w);
  const d = new GPUDevice();
  t = 10; raf(10); beat();
  // The page's order: the tick, then the engine's frame as a task of its own, then __omwHeld.engine().
  assert.equal(d.createRenderPipeline(), 'p'); d.createShaderModule(); d.createRenderPipelineAsync(); sent.push('work');
  assert.equal((d.queue as any).writeTexture({}, {}, { bytesPerRow: 1024, rowsPerImage: 4 }), 'w');
  t = 40; w.__omwHeld.engine(28);
  assert.deepEqual(sent, ['work', 'push', 'pop', 'done']);
  t = 41; raf(27); // dated 27, called at 41
  // The graphics process is busy with that work: the next frame's question goes out all the same, and the picture comes late.
  t = 50; beat(); w.__omwHeld.engine(5);
  assert.equal(sent.filter((x) => x === 'pop').length, 2);
  for (t = 55; t < 230; t += 5) beat();
  t = 230; answers.scope[0]!(); answers.async[0]!(); beat(); t = 231; answers.scope[1]!(); t = 235; answers.done[0]!(); beat(); t = 237; raf(237);
  const got = JSON.parse(vm.runInContext(TAKE_WHY, w) as string);
  assert.deepEqual(got.f, [[10, 0], [27, 0], [237, 0]]);
  assert.deepEqual(got.e, [[12, 40, 1, 1, 1, 1, 4], [45, 50, 0, 0, 0, 0, 0]]);
  assert.deepEqual([got.h, got.p, got.q, got.n], [[[10, 40]], [[40, 190], [50, 181]], [[40, 195]], [230]]);
  assert.deepEqual([got.origin, engine], [5, 33]);
  assert.deepEqual(whyLong(got).map((x: any) => [x.ms, x.cause, x.made.landed]), [[210, 'graphics', 1]]);
  const next = JSON.parse(vm.runInContext(TAKE_WHY, w) as string);
  assert.deepEqual([next.f, next.e, next.p], [[[237, 0]], [], []]);
});

test('s2093 asks why only when told to, and the page hook it reads is still there', opts, async () => {
  const s = readFileSync(join(DIR, 'mp-scenarios', 's2093-webgpu-smooth-balmora.mjs'), 'utf8');
  assert.match(s, /ASK_WHY = process\.env\.S2093_WHY === '1'/);
  assert.match(s, /newDocScript: ASK_WHY \? `\$\{RECORD\}\$\{WHY\};` : RECORD/);
  const page = join(DIR, '..', 'play', 'index.html');
  if (existsSync(page)) assert.ok(readFileSync(page, 'utf8').includes('window.__omwHeld.engine(b - a)'));
});

test('FIREFOX_PREFS, which tells suspects apart, reaches the container', { skip: existsSync(join(DIR, '..', 'ci', 'jenkins', 'run-harness.sh')) ? false : 'ci/ is not in this build context' }, () => {
  const names = /compgen -e \| grep -E '(\^\(.*\)\$)'/.exec(readFileSync(join(DIR, '..', 'ci', 'jenkins', 'run-harness.sh'), 'utf8'));
  assert.ok(names, 'the list of names is no longer where it was');
  for (const n of ['FIREFOX_PREFS', 'S2093_WHY', 'S2093_QUERY']) assert.match(n, new RegExp(names[1]!));
});

test("Firefox's test display shows about 58 pictures a second, not 39", opts, async () => {
  const { DISPLAY_CLOCK, westonArgs } = await import(join(DIR, 'firefox-cdp.mjs')) as any;
  // weston 13: 16 ms (backend-headless/headless.c), then a frame less the window, in whole ms and at least one (libweston/compositor.c).
  const step = (window: number) => 16 + Math.max(1, Math.trunc(1000 / 60 - window));
  assert.equal(step(7), 25); // its default: what every run before had
  const at = /^\[core\]\nrepaint-window=(\d+)\n$/.exec(DISPLAY_CLOCK);
  assert.ok(at && step(+at[1]!) === 17, DISPLAY_CLOCK);
  const args = westonArgs('omw', '/x/weston.ini');
  assert.ok(args.includes('--config=/x/weston.ini') && !args.includes('--no-config'), args.join(' '));
});
