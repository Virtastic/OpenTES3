// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-257 (WG15): the logic of the WebGPU-vs-WebGL2 measurement (s989) that needs no browser --
// the PNG decoder and the perceptual diff (wasm-build/image-diff.mjs), GPU memory from /proc
// (wasm-build/gpu-memory.mjs), the frame/boot summaries and the verdict (wasm-build/renderer-ab.mjs),
// and the wiring: the scenario, its docs, run-harness passing every MEASURE_* through.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

const ROOT = join(import.meta.dirname, '..', '..');
const WB = join(ROOT, 'wasm-build');
const opts = existsSync(join(WB, 'gpu-modes.mjs')) ? {} : { skip: 'wasm-build/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
type Img = { width: number; height: number; data: Uint8Array };

/** A PNG with the given colour type, each row stored with filter (y % 5): exercises every unfilter. */
function png(img: Img, type: 0 | 2 | 6): Buffer {
  const ch = type === 0 ? 1 : type === 2 ? 3 : 4;
  const stride = img.width * ch;
  const px: Any = Buffer.alloc(img.height * stride);
  const src: Any = img.data;
  for (let i = 0; i < img.width * img.height; i++) {
    const o = i * 4;
    if (ch === 1) px[i] = src[o];
    else for (let k = 0; k < ch; k++) px[i * ch + k] = src[o + k];
  }
  const raw = Buffer.alloc(img.height * (stride + 1));
  for (let y = 0; y < img.height; y++) {
    const f = y % 5;
    raw[y * (stride + 1)] = f;
    for (let x = 0; x < stride; x++) {
      const v: number = px[y * stride + x];
      const a: number = x >= ch ? px[y * stride + x - ch] : 0, up: number = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c: number = x >= ch && y > 0 ? px[(y - 1) * stride + x - ch] : 0;
      const e = a + up - c, pa = Math.abs(e - a), pb = Math.abs(e - up), pc = Math.abs(e - c);
      const pred = [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][f] ?? 0;
      raw[y * (stride + 1) + 1 + x] = (v - pred) & 255;
    }
  }
  const crcT: Any = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (k: string, body: Buffer) => {
    const kb = Buffer.from(k, 'latin1'), len = Buffer.alloc(4), cb = Buffer.alloc(4);
    len.writeUInt32BE(body.length); cb.writeUInt32BE(crc(Buffer.concat([kb, body])));
    return Buffer.concat([len, kb, body, cb]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(img.width, 0); ihdr.writeUInt32BE(img.height, 4); ihdr[8] = 8; ihdr[9] = type;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** A deterministic textured test picture (a "scene": many colours, nothing dominating). */
function scene(w: number, h: number, seed = 1): Img {
  const data = new Uint8Array(w * h * 4);
  let s = seed;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      const o = (y * w + x) * 4;
      data[o] = (x * 255 / w + (s & 15)) & 255; data[o + 1] = (y * 255 / h + ((s >> 4) & 15)) & 255;
      data[o + 2] = ((x + y) * 2 + ((s >> 8) & 31)) & 255; data[o + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}
const sameBytes = (a: Uint8Array, b: Uint8Array) => {
  if (a.length !== b.length) return `length ${a.length} vs ${b.length}`;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return `byte ${i}: ${a[i]} vs ${b[i]}`;
  return null;
};

test('image-diff: decodes Chrome-shaped PNGs (RGB, RGBA, gray; every row filter) and round-trips its own', opts, async () => {
  const m: Any = await import(join(WB, 'image-diff.mjs'));
  const img = scene(37, 23);
  for (const type of [2, 6] as const) {
    const d = m.decodePng(png(img, type));
    assert.equal(d.width, 37); assert.equal(d.height, 23);
    assert.equal(sameBytes(d.data, img.data), null, `colour type ${type}`);
  }
  const gray = m.decodePng(png(img, 0));
  assert.equal(gray.data[4 * 5], img.data[4 * 5]); assert.equal(gray.data[4 * 5 + 2], img.data[4 * 5], 'gray expands to r=g=b');
  assert.equal(sameBytes(m.decodePng(m.encodePng(img)).data, img.data), null);
  assert.throws(() => m.decodePng(Buffer.from('not a png at all')), /not a PNG/);
});

test('image-diff: same picture scores 1/0, driver noise passes, a missing object or a black frame does not', opts, async () => {
  const m: Any = await import(join(WB, 'image-diff.mjs'));
  const a = scene(320, 180);
  const same = m.compareImages(a, a);
  assert.equal(same.ssim, 1); assert.equal(same.diffShare, 0); assert.equal(same.meanDelta, 0);
  assert.deepEqual(m.parityVerdict(same), { pass: true, reasons: [] });

  // +-3 per channel everywhere (filtering/rounding differences between two GPU paths).
  const noisy = { ...a, data: a.data.map((v, i) => (i % 4 === 3 ? v : Math.max(0, Math.min(255, v + ((i * 7919) % 7) - 3)))) };
  const n = m.compareImages(a, noisy);
  assert.equal(n.diffShare, 0, 'noise below the perceptual threshold');
  assert.ok(n.ssim > 0.9, `ssim ${n.ssim}`);
  assert.equal(m.parityVerdict(n).pass, true);

  // A quarter of the frame gone black (an object or the terrain not drawn).
  const hole = { ...a, data: Uint8Array.from(a.data) };
  for (let y = 0; y < 90; y++) for (let x = 0; x < 160; x++) { const o = (y * 320 + x) * 4; hole.data[o] = hole.data[o + 1] = hole.data[o + 2] = 0; }
  const h = m.compareImages(a, hole);
  assert.ok(Math.abs(h.diffShare - 0.25) < 0.02, `diffShare ${h.diffShare}`);
  const v = m.parityVerdict(h, { minSsim: 0.8, maxDiffShare: 0.1 });
  assert.equal(v.pass, false);
  assert.ok(v.reasons.some((r: string) => /^2\d(\.\d)?% of pixels differ > 10%$/.test(r)), v.reasons.join('; '));

  const black = { width: 320, height: 180, data: new Uint8Array(320 * 180 * 4).fill(0).map((x, i) => (i % 4 === 3 ? 255 : 0)) };
  assert.equal(m.parityVerdict(m.compareImages(a, black)).pass, false);
  // ...and two black frames are in perfect parity, which is why every shot must be a scene too.
  assert.equal(m.parityVerdict(m.compareImages(black, black)).pass, true);
  assert.equal(m.sceneStats(black).scene, false);
  assert.equal(m.sceneStats(a).scene, true);

  assert.throws(() => m.compareImages(a, scene(160, 90)), /size differs: 320x180 vs 160x90/);
  const heat = m.diffImage(a, h);
  assert.equal(heat.width, 160); assert.equal(heat.height, 90);
  const at = (40 * 160 + 70) * 4; // inside the black quarter, where the picture is bright
  assert.equal(heat.data[at], 255, 'a differing pixel is marked'); assert.equal(heat.data[at + 1], 0);
  const out = (80 * 160 + 150) * 4; // outside it
  assert.ok(heat.data[out] < 255 && heat.data[out] === heat.data[out + 1], 'an equal pixel is the dimmed picture');
});

test('image-diff CLI: exit 1 outside the thresholds, JSON on stdout, the heat map written', opts, async () => {
  const m: Any = await import(join(WB, 'image-diff.mjs'));
  const dir = tmpDir('omw-imgdiff-');
  try {
    const a = scene(64, 64), b = { ...a, data: Uint8Array.from(a.data).fill(0, 0, 64 * 40 * 4) };
    writeFileSync(join(dir, 'a.png'), m.encodePng(a)); writeFileSync(join(dir, 'b.png'), m.encodePng(b));
    const ok = execFileSync(process.execPath, [join(WB, 'image-diff.mjs'), join(dir, 'a.png'), join(dir, 'a.png')], { encoding: 'utf8' });
    assert.equal(JSON.parse(ok).pass, true);
    let code = 0, out = '';
    try { execFileSync(process.execPath, [join(WB, 'image-diff.mjs'), join(dir, 'a.png'), join(dir, 'b.png'), '--out', join(dir, 'd.png')], { encoding: 'utf8' }); }
    catch (e: Any) { code = e.status; out = String(e.stdout); }
    assert.equal(code, 1);
    assert.equal(JSON.parse(out).pass, false);
    assert.equal(m.decodePng(readFileSync(join(dir, 'd.png'))).width, 32);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const I915 = (client: number, localKiB: number) => [
  'pos:\t0', 'flags:\t02100002', 'mnt_id:\t26', 'drm-driver:\ti915', `drm-client-id:\t${client}`, 'drm-pdev:\t0000:03:00.0',
  'drm-total-system0:\t4 MiB', 'drm-resident-system0:\t4 MiB', 'drm-total-stolen-system0:\t0',
  `drm-total-local0:\t${localKiB} KiB`, `drm-resident-local0:\t${localKiB / 2} KiB`, 'drm-engine-render:\t12345 ns',
].join('\n');

test('gpu-memory: DRM fdinfo per client (i915/xe regions, amdgpu legacy keys), the GPU process found below the browser', opts, async () => {
  const g: Any = await import(join(WB, 'gpu-memory.mjs'));
  assert.deepEqual(g.parseStat('4242 (chrome (gpu) x) S 4200 4242 1 0'), { pid: 4242, ppid: 4200 });
  assert.deepEqual([...g.descendants(1, [{ pid: 2, ppid: 1 }, { pid: 3, ppid: 2 }, { pid: 4, ppid: 9 }, { pid: 5, ppid: 3 }])].sort(), [2, 3, 5]);
  assert.equal(g.parseDrmFdinfo('pos:\t0\nflags:\t02\n'), null, 'not a DRM fd');
  const one = g.parseDrmFdinfo(I915(7, 512000));
  assert.equal(one.driver, 'i915'); assert.equal(one.clientId, '7');
  assert.deepEqual(one.regions.local0, { total: 512000 * 1024, resident: 256000 * 1024 });
  assert.deepEqual(one.regions.system0, { total: 4 * 1048576, resident: 4 * 1048576 });
  // Two fds of client 7 (counted once) and one of client 8.
  const m = g.drmMemory([I915(7, 512000), I915(7, 512000), I915(8, 102400), 'pos:\t0']);
  assert.equal(m.clients, 2);
  assert.equal(m.localBytes, (512000 + 102400) * 1024);
  assert.equal(m.totalBytes, (512000 + 102400) * 1024 + 8 * 1048576);
  assert.equal(g.drmMemory(['pos:\t0']), null);
  const amd = g.drmMemory(['drm-driver:\tamdgpu\ndrm-client-id:\t3\ndrm-memory-vram:\t2048 KiB\ndrm-memory-gtt:\t1024 KiB']);
  assert.equal(amd.localBytes, 2048 * 1024, 'amdgpu vram is device-local');
  assert.equal(amd.residentBytes, 3072 * 1024);
  assert.equal(g.rssOf('Name:\tchrome\nVmRSS:\t  204800 kB\n'), 204800 * 1024);

  // A fake /proc: browser 100 -> zygote 101 -> renderer 102; browser 100 -> gpu-process 103 (two
  // fds on the render node, one socket); an unrelated gpu-process 200 of another Chrome.
  const proc = tmpDir('omw-proc-');
  try {
    const mk = (pid: number, ppid: number, args: string[], fds: Record<string, [string, string]> = {}, rssKb = 1000) => {
      const d = join(proc, String(pid));
      mkdirSync(join(d, 'fd'), { recursive: true }); mkdirSync(join(d, 'fdinfo'));
      writeFileSync(join(d, 'stat'), `${pid} (chrome) S ${ppid} ${pid} 0 0`);
      writeFileSync(join(d, 'cmdline'), args.join('\0') + '\0');
      writeFileSync(join(d, 'status'), `Name:\tchrome\nVmRSS:\t${rssKb} kB\n`);
      for (const [fd, [target, info]] of Object.entries(fds)) { symlinkSync(target, join(d, 'fd', fd)); writeFileSync(join(d, 'fdinfo', fd), info); }
    };
    mk(100, 1, ['/opt/chrome', '--headless=new']);
    mk(101, 100, ['/opt/chrome', '--type=zygote']);
    mk(102, 101, ['/opt/chrome', '--type=renderer']);
    mk(103, 100, ['/opt/chrome', '--type=gpu-process', '--use-angle=gl-egl'],
      { 20: ['/dev/dri/renderD128', I915(11, 1048576)], 21: ['/dev/dri/renderD128', I915(11, 1048576)], 22: ['socket:[1]', 'drm-driver:\tbogus'] }, 300 * 1024);
    mk(200, 1, ['/opt/chrome', '--type=gpu-process'], { 5: ['/dev/dri/renderD128', I915(99, 999)] });
    writeFileSync(join(proc, 'self'), '');
    const r = g.gpuProcessMemory(100, { procRoot: proc });
    assert.equal(r.pid, 103); assert.equal(r.rssMb, 300); assert.equal(r.source, 'drm-fdinfo');
    assert.equal(r.drm.driver, 'i915'); assert.equal(r.drm.clients, 1); assert.equal(r.drm.localMb, 1024);
    assert.equal(r.drm.regions.local0.residentMb, 512);
    // Chrome's children write their title over the command line: one string, spaces, no NUL between (Chrome in the harness image, 2026-12-24).
    writeFileSync(join(proc, '103', 'cmdline'), '/opt/chrome --type=gpu-process --use-angle=gl-egl --field-trial-handle=3\0');
    assert.equal(g.gpuProcessMemory(100, { procRoot: proc }).drm?.localMb, 1024, 'found by its rewritten title');
    srcMatch(g.gpuProcessMemory(102, { procRoot: proc }).error, /no --type=gpu-process below pid 102/);
    srcMatch(g.gpuProcessMemory(1, { procRoot: join(proc, 'nope') }).error, /ENOENT/);
  } finally { rmSync(proc, { recursive: true, force: true }); }
});

test('renderer-ab: frame and boot summaries, perf-ab rows for perf-table, and the verdict', opts, async () => {
  const r: Any = await import(join(WB, 'renderer-ab.mjs'));
  const ms = [...Array(100)].map((_, i) => 10 + (i % 10)); // 10..19, ten of each
  ms.push(100, NaN, -1, 0);
  const f = r.frameSummary(ms);
  assert.equal(f.frames, 101);
  assert.equal(f.p50, 15); assert.equal(f.p95, 19); assert.equal(f.p99, 19); assert.equal(f.max, 100);
  assert.equal(r.frameSummary([]).p50, null);
  assert.deepEqual(r.bootSummary({ runtimeInit: 3500, firstFrame: 21234, netJoined: 18000 }, 30.456),
    { runtimeInitS: 3.5, firstFrameS: 21.23, joinedS: 18, releasedS: null, harnessJoinS: 30.46 });

  const run = (chosen: string, frame: number, extra: Any = {}) => ({ renderer: { chosen, adapter: chosen === 'webgpu' ? 'intel/gen-12hp' : null, reason: 'url' },
    boot: { firstFrameS: 20 }, frameMs: Array(50).fill(frame), shots: [{ spot: 'north', scene: { scene: true, colours: 900, dominant: 0.1, meanLum: 90 } }], ...extra });
  const pair = (spot: string, ssim: number, diffShare: number, pass: boolean, poseApart = 0) => ({ spot, ssim, diffShare, pass, reasons: pass ? [] : [`ssim ${ssim} < 0.8`], poseApart });
  const good = [{ scene: 'Seyda Neen', runs: { webgl2: run('webgl2', 10), webgpu: run('webgpu', 9) }, parity: [pair('north', 0.93, 0.01, true)] }];
  const v = r.abVerdict({ machine: 'arc', scenes: good });
  assert.equal(v.pass, true, v.failures.join('; '));
  assert.equal(v.rows.length, 2);
  assert.deepEqual(v.rows.map((x: Any) => [x.machine, x.scene, x.renderer, x.frameMsMedian, x.firstFrameS]), [['arc', 'Seyda Neen', 'webgl2', 10, 20], ['arc', 'Seyda Neen', 'webgpu', 9, 20]]);
  srcMatch(v.perf.verdict, /no worse on all 1/);
  assert.deepEqual(v.parity, { pairs: 1, passed: 1, worst: { scene: 'Seyda Neen', spot: 'north', ssim: 0.93, diffShare: 0.01 } });

  const bad = [
    { scene: 'Balmora', runs: { webgl2: run('webgl2', 10), webgpu: run('webgl2', 30) }, parity: [pair('east', 0.5, 0.4, false), pair('west', 0.95, 0, true, 300)] },
    { scene: 'Vivec', runs: { webgl2: { error: '[ab-gl2-vivec] timeout (420000ms) waiting for: Joined\nmore' }, webgpu: run('webgpu', 10, { shots: [{ spot: 'north', scene: { scene: false, colours: 3, dominant: 0.98, meanLum: 0 } }] }) }, parity: [] },
  ];
  const w = r.abVerdict({ machine: 'arc', scenes: bad, thresholds: { perfGate: false } });
  assert.equal(w.pass, false);
  assert.deepEqual(w.failures, [
    'Balmora webgpu: the client ran webgl2',
    'Balmora east: parity ssim 0.5 < 0.8',
    'Balmora west: the two runs stood 300 u apart (max 64): not the same view',
    'Vivec webgl2: [ab-gl2-vivec] timeout (420000ms) waiting for: Joined',
    'Vivec webgpu north: not a rendered scene (3 colours, 98% one colour, lum 0)',
  ]);
  // Frame time is reported, and fails only with the gate on.
  const slow = [{ scene: 'Seyda Neen', runs: { webgl2: run('webgl2', 10), webgpu: run('webgpu', 20) }, parity: [pair('north', 0.9, 0, true)] }];
  assert.equal(r.abVerdict({ machine: 'arc', scenes: slow }).pass, true);
  assert.deepEqual(r.abVerdict({ machine: 'arc', scenes: slow }).perf.worse, ['arc / Seyda Neen: frameMsMedian 20 vs 10 (+100%)', 'arc / Seyda Neen: frameMsP99 20 vs 10 (+100%)']);
  assert.deepEqual(r.abVerdict({ machine: 'arc', scenes: slow, thresholds: { perfGate: true } }).failures,
    ['perf: WebGPU worse: arc / Seyda Neen: frameMsMedian 20 vs 10 (+100%)', 'perf: WebGPU worse: arc / Seyda Neen: frameMsP99 20 vs 10 (+100%)']);

  // The rows are perf-ab lines: perf-table reads them back unchanged.
  const t: Any = await import(join(WB, 'perf-table.mjs'));
  const back = t.perfVerdict(t.parseLines(v.rows.map((x: Any) => JSON.stringify(x)).join('\n')), 0.05);
  assert.equal(back.table.length, 1); assert.equal(back.table[0].webgpu.frameMsMedian, 9);
});

test('s989 is wired: a MEASURE_ON scenario on both renderers per client, documented, its knobs reach the container', opts, () => {
  const s = readFileSync(join(WB, 'mp-scenarios', 's989-renderer-ab.mjs'), 'utf8');
  srcMatch(s, /if \(!measuring\(\)\) \{ ctx\.log\('SKIP: a measurement scenario/);
  srcMatch(s, /startCell: sc\.start \?\? scene, renderer,/, 'each run asks launchClient for its renderer');
  srcMatch(s, /from '\.\.\/image-diff\.mjs'/); srcMatch(s, /from '\.\.\/gpu-memory\.mjs'/); srcMatch(s, /from '\.\.\/renderer-ab\.mjs'/);
  srcMatch(s, /writeResult\(`measure-renderer-ab-\$\{TIER\}`/);
  srcMatch(s, /export const serverRules = SERVER_RULES;/, 'the clock is frozen (look-ab.mjs SERVER_RULES) so both runs see the same sky');
  const h = readFileSync(join(WB, 'mp-harness.mjs'), 'utf8');
  srcMatch(h, /chromePid: chrome\.pid,/);
  srcMatch(h, /'--headless=new', \.\.\.glArgs, \.\.\.\(Array\.isArray\(opts\.chromeArgs\) \? opts\.chromeArgs : \[\]\),/);
  srcMatch(readFileSync(join(WB, 'mp-scenarios', 'JOURNEY.md'), 'utf8'), /\| s989 \| s989-renderer-ab\.mjs \| MEASUREMENT/);
  srcMatch(readFileSync(join(ROOT, 'docs', 'MEASUREMENTS.md'), 'utf8'), /\| OT3-257 [^\n]*SCENARIOS="s989"[^\n]*measure-renderer-ab-<tier>\.json/);
  const ids = execFileSync('ls', [join(WB, 'mp-scenarios')], { encoding: 'utf8' }).split('\n').filter((f) => /^s989[-.]/.test(f));
  assert.deepEqual(ids, ['s989-renderer-ab.mjs'], 'the id is unique');

  // run-harness.sh's env block, run as is: every MEASURE_* and PERF_MACHINE set on the host is passed, once.
  const text = readFileSync(join(ROOT, 'ci', 'jenkins', 'run-harness.sh'), 'utf8');
  const start = text.indexOf('PASS_ENV=""'), end = text.indexOf('PEER_RES=', start);
  assert.ok(start >= 0 && end > start);
  const out = execFileSync('bash', ['-euo', 'pipefail', '-c', `${text.slice(start, end)}\nprintf '%s' "$PASS_ENV"`],
    { encoding: 'utf8', env: { PATH: process.env.PATH ?? '/usr/bin:/bin', MEASURE_ON: '1', MEASURE_TIER: 'low', MEASURE_SCENES: 'Seyda Neen', PERF_MACHINE: 'arc', MEASUREX: 'no' } });
  const passed = out.trim().split(/\s+/).filter((x) => x !== '-e');
  assert.deepEqual(passed.sort(), ['MEASURE_ON', 'MEASURE_SCENES', 'MEASURE_TIER', 'PERF_MACHINE']);
});

// OT3-960 (4): where s989's frame time goes -- CPU per Chrome process and thread, GPU engine busy.
test('OT3-960 gpu-memory: CPU time per Chrome process type and thread, GPU engine busy (i915 ns, xe cycles)', opts, async () => {
  const g: Any = await import(join(WB, 'gpu-memory.mjs'));
  // /proc/<pid>/stat: utime is field 14 and stime 15 (rest[11], rest[12] after the comm)
  const stat = (pid: number, comm: string, ppid: number, ticks: number) =>
    `${pid} (${comm}) S ${ppid} ${pid} 1 0 -1 4194560 100 0 0 0 ${ticks - Math.floor(ticks / 4)} ${Math.floor(ticks / 4)} 0 0 20 0 8 0 100 0`;
  assert.deepEqual(g.parseStatCpu(stat(42, 'Cr Gpu (main)', 7, 400)), { pid: 42, ppid: 7, comm: 'Cr Gpu (main)', ticks: 400 });
  assert.equal(g.parseStatCpu('garbage'), null);
  assert.equal(g.chromeProcessType(['/opt/chrome', '--type=gpu-process', '--x']), 'gpu-process');
  assert.equal(g.chromeProcessType(['/opt/chrome', '--headless=new']), 'browser');
  // DRM engine busy: i915 drm-engine-<e> ns (capacity is not busy time); xe drm-cycles / drm-total-cycles
  const i915 = g.parseDrmFdinfo('drm-driver:\ti915\ndrm-client-id:\t4\ndrm-engine-render:\t2000000000 ns\ndrm-engine-copy:\t5 ns\ndrm-engine-capacity-video:\t2\ndrm-total-local0:\t1 MiB');
  assert.deepEqual(i915.engines, { render: 2e9, copy: 5 });
  const xe = g.parseDrmFdinfo('drm-driver:\txe\ndrm-client-id:\t5\ndrm-cycles-rcs:\t300\ndrm-total-cycles-rcs:\t1000\ndrm-total-vram0:\t2 MiB');
  assert.deepEqual(xe.cycles, { rcs: { busy: 300, total: 1000 } });
  assert.deepEqual(Object.keys(xe.regions), ['vram0'], "old code: xe's drm-total-cycles-rcs read as a memory region");

  // A fake /proc at two moments: browser 100, renderer 102 (CrRendererMain + a worker), gpu 103 (CrGpuMain + VizCompositorThread, one DRM fd)
  const proc = tmpDir('omw-cpu-');
  try {
    const write = (ticks: Record<string, number>, renderNs: number) => {
      const mk = (pid: number, ppid: number, args: string[], threads: [number, string][], fds: Record<string, [string, string]> = {}) => {
        const d = join(proc, String(pid));
        rmSync(d, { recursive: true, force: true });
        mkdirSync(join(d, 'fd'), { recursive: true }); mkdirSync(join(d, 'fdinfo')); mkdirSync(join(d, 'task'));
        const total = threads.reduce((a, [tid, comm]) => a + (ticks[`${pid}/${comm}`] ?? 0) + 0 * tid, 0);
        writeFileSync(join(d, 'stat'), stat(pid, 'chrome', ppid, total));
        writeFileSync(join(d, 'cmdline'), args.join('\0') + '\0');
        for (const [tid, comm] of threads) {
          mkdirSync(join(d, 'task', String(tid)));
          writeFileSync(join(d, 'task', String(tid), 'stat'), stat(tid, comm, ppid, ticks[`${pid}/${comm}`] ?? 0));
        }
        for (const [fd, [target, info]] of Object.entries(fds)) { symlinkSync(target, join(d, 'fd', fd)); writeFileSync(join(d, 'fdinfo', fd), info); }
      };
      mk(100, 1, ['/opt/chrome', '--headless=new'], [[100, 'chrome']]);
      mk(102, 100, ['/opt/chrome', '--type=renderer'], [[102, 'CrRendererMain'], [110, 'DedicatedWorker']]);
      mk(103, 100, ['/opt/chrome', '--type=gpu-process'], [[103, 'CrGpuMain'], [111, 'VizCompositorTh']],
        { 20: ['/dev/dri/renderD128', `drm-driver:\ti915\ndrm-client-id:\t9\ndrm-engine-render:\t${renderNs} ns\ndrm-total-local0:\t1 MiB`] });
      mk(300, 1, ['/opt/chrome', '--type=gpu-process'], [[300, 'CrGpuMain']]); // another Chrome: not counted
    };
    write({ '100/chrome': 10, '102/CrRendererMain': 100, '102/DedicatedWorker': 50, '103/CrGpuMain': 20, '103/VizCompositorTh': 5, '300/CrGpuMain': 0 }, 1e9);
    const a = g.chromeCpuSnapshot(100, { procRoot: proc, now: () => 10_000 });
    assert.equal(a.procs.length, 3, 'the Chrome at 100 and its children only');
    // 10 s later: the renderer main thread used 9.5 s (0.95 core), the worker 2 s, the GPU process 3 s, the render engine 4 s busy
    write({ '100/chrome': 20, '102/CrRendererMain': 1050, '102/DedicatedWorker': 250, '103/CrGpuMain': 270, '103/VizCompositorTh': 55, '300/CrGpuMain': 9999 }, 5e9);
    const b = g.chromeCpuSnapshot(100, { procRoot: proc, now: () => 20_000 });
    const u = g.cpuUsage(a, b);
    assert.equal(u.wallS, 10);
    assert.deepEqual(u.byType.renderer, { cpuS: 11.5, processes: 1, cores: 1.15 });
    assert.deepEqual(u.byType['gpu-process'], { cpuS: 3, processes: 1, cores: 0.3 });
    assert.equal(u.byType.browser.cores, 0.01);
    assert.deepEqual(u.threads.slice(0, 3), [{ type: 'renderer', comm: 'CrRendererMain', cores: 0.95 }, { type: 'gpu-process', comm: 'CrGpuMain', cores: 0.25 },
      { type: 'renderer', comm: 'DedicatedWorker', cores: 0.2 }]);
    assert.deepEqual(u.gpuBusy, { render: 0.4 });
    assert.equal(g.cpuLine(u), 'cpu: gpu-process 0.3 cores (CrGpuMain 0.25), renderer 1.15 (CrRendererMain 0.95), browser 0.01; GPU busy render 0.4');
    srcMatch(g.cpuUsage(a, { error: 'x' }).error, /x/);
    srcMatch(g.cpuUsage(b, a).error, /no time/);
    srcMatch(g.cpuLine({ error: 'no Chrome pid' }), /not available \(no Chrome pid\)/);
    srcMatch(g.chromeCpuSnapshot(0).error, /no Chrome pid/);
    // xe: busy share from the cycle counters
    const xa = { at: 0, hz: 100, procs: [], gpuEngines: {}, gpuCycles: { rcs: { busy: 100, total: 1000 } } };
    const xb = { at: 1000, hz: 100, procs: [], gpuEngines: {}, gpuCycles: { rcs: { busy: 700, total: 2000 } } };
    assert.deepEqual(g.cpuUsage(xa, xb).gpuBusy, { rcs: 0.6 });

    // the s989 table: one row per scene and renderer, null where the box could not say
    const r: Any = await import(join(WB, 'renderer-ab.mjs'));
    const rows = r.cpuTable([{ scene: 'Seyda Neen', runs: {
      webgl2: { renderer: { chosen: 'webgl2', adapter: null }, frame: { p50: 16.7 }, cpu: u },
      webgpu: { renderer: { chosen: 'webgpu', adapter: 'intel/gen-12hp' }, frame: { p50: 12 }, cpu: { error: 'no Chrome pid' } },
      broken: { error: 'timeout' } } }]);
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0], { scene: 'Seyda Neen', renderer: 'webgl2', adapter: null, frameMsP50: 16.7, gpuProcessCores: 0.3, gpuMainCores: 0.25,
      rendererCores: 1.15, rendererMainCores: 0.95, browserCores: 0.01, gpuBusy: { render: 0.4 }, error: undefined });
    assert.deepEqual([rows[1].rendererCores, rows[1].gpuBusy, rows[1].error], [null, null, 'no Chrome pid']);
  } finally { rmSync(proc, { recursive: true, force: true }); }

  // s989 samples it per spot and per run, logs it and puts the table in the report
  const s = readFileSync(join(WB, 'mp-scenarios', 's989-renderer-ab.mjs'), 'utf8');
  srcMatch(s, /const cpu0 = chromeCpuSnapshot\(c\.chromePid\);\s*const w = await sampleWindow\(ctx, c, SAMPLE_S \* 1000\);/);
  srcMatch(s, /const cpu = cpuUsage\(cpu0, chromeCpuSnapshot\(c\.chromePid\)\);/);
  srcMatch(s, /run\.shots\.push\(\{ spot: v\.name, png, scene: stats, frame: w\.frame, engine: w\.engine, presented: w\.presented, cpu, wgpuPerf, glPerf, genMaps: gen, dead,/);
  srcMatch(s, /return \{ \.\.\.run, frame: frameSummary\(run\.frameMs\), engine: frameSummary\(engineMs\), memory, cpu \};/);
  srcMatch(s, /perf: verdict\.perf, cpu, parity:/);
});
