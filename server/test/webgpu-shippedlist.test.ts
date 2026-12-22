// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 830 (OT3-2302): a first visit had no list of WebGPU pipelines to prepare, so everything new to a new player
// appeared late or cost a hitch. A release ships a recorded list (play/gpu-pipelines.txt). Here: the page's half (which
// part fits, when it is left out, that nothing waits for the file), the wiring in the scene, the tool that writes the list,
// and the build. The rules themselves run on the host in wasm-build/webgpu/test/scene_logic_test.cpp ("830: ...").
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { boot, HW, indexUrl, rendererBlock, html } from './rendererboot';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const TOOL = join(ROOT, 'wasm-build', 'webgpu', 'pipeline-list.mjs');
const page = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const tree = existsSync(TOOL) && existsSync(join(ROOT, 'Dockerfile')) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

const HIGH = 'number of shadow maps = 2\n[Shaders]\npbr lite = true\n[Post Processing]\nenabled = true\nweb float scene = true\n';
const LIST = 'omw-pipelines 2\n= maps=2 pbr=1 hdr=1\n';

test('830: the part of the list follows the settings the baked shaders depend on', page, () => {
  const { omwGpuListVariant: v } = new Function(`${rendererBlock('RENDERER')}; return { omwGpuListVariant };`)() as Any;
  assert.equal(v(HIGH), 'maps=2 pbr=1 hdr=1');
  assert.equal(v('number of shadow maps = 1\n'), 'maps=1 pbr=0 hdr=0');
  assert.equal(v(HIGH.replace('enabled = true', 'enabled = false')), 'maps=2 pbr=1 hdr=0', 'no post chain, no float scene');
  assert.equal(v(''), 'maps=1 pbr=0 hdr=0');
  // The names stand for the define sets of the bake: a new define that a setting turns on needs a new part here.
  srcMatch(read('wasm-build', 'webgpu', 'permutations.mjs'),
    /GLOBAL_DEFINE_SETS = SHADOW_MAP_COUNTS\.flatMap\(\(n\) => PBR_LITE_VALUES\.flatMap\(\(pbr\) => SCENE_DITHER_VALUES\.map\(\(dither\) =>/);
});

/** One page start on WebGPU; `net` answers the fetch of the list (pending until it is called). */
async function start(o: { search?: string; ls?: Map<string, string>; ss?: Map<string, string>; gpu?: unknown; renderer?: string; version?: string; cfg?: string } = {}) {
  const timers: { f: () => void; ms: number }[] = [], events: Record<string, () => void> = {}, asked: string[] = [];
  let answer: (r: unknown) => void = () => {}, refuse: (e: unknown) => void = () => {};
  const b = boot(o.search ?? '', { stored: o.renderer ?? 'webgpu', gpu: o.gpu ?? HW(), ls: o.ls, ss: o.ss, globals: {
    __ENGINE_VER: o.version ?? 'e1', setTimeout: (f: () => void, ms: number) => { if (ms === 30_000 || ms === 1500) timers.push({ f, ms }); else setImmediate(f); }, addEventListener: (t: string, f: () => void) => { events[t] = f; },
    fetch: (url: string) => {
      if (url === '/worlds') return Promise.resolve({ ok: false });
      asked.push(url);
      return new Promise((res, rej) => { answer = res; refuse = rej; });
    } } });
  if (o.ls && !o.ls.has('opentes3.renderer')) o.ls.set('opentes3.renderer', o.renderer ?? 'webgpu');
  await b.g.omwSelectRenderer();
  b.g.omwGpuListStart(o.cfg ?? HIGH, o.search ?? '');
  const list = b.g.__omwGpuList as { state: string; text: string; variant: string; on?: (s: string) => void };
  await tick();
  return { b, list, asked, events, timers, answer: async (text: string, ok = true) => { answer({ ok, text: async () => text }); await tick(); }, refuse: async () => { refuse(new Error('net')); await tick(); } };
}
const tick = () => new Promise((r) => setImmediate(r));

test('830: the file is fetched beside the engine, and whatever comes back, nothing waits and nothing breaks', page, async () => {
  const a = await start();
  assert.deepEqual([a.list.state, a.list.variant, a.asked], ['loading', 'maps=2 pbr=1 hdr=1', ['gpu-pipelines.txt']]);
  await a.answer(LIST);
  assert.deepEqual([a.list.state, a.list.text], ['here', LIST]);
  for (const [text, ok] of [['<!doctype html><title>404', true], ['', true], [LIST, false]] as const) {
    const b = await start(); await b.answer(text, ok);
    assert.deepEqual([b.list.state, b.list.text], ['none', '']);
  }
  const c = await start(); await c.refuse(); assert.equal(c.list.state, 'none');
  const d = await start(); // no answer at all
  const limit = d.timers.find((t) => t.ms === 30_000); assert.ok(limit); limit.f();
  assert.equal(d.list.state, 'none');
  await d.answer(LIST); assert.equal(d.list.state, 'none', 'too late');
  srcMatch(html, /window\.omwGpuListStart\(settingsCfg, __fxQ\)/);
  assert.ok(html.indexOf("window.omwGpuListStart(settingsCfg") > html.indexOf("FS.writeFile('/settings.cfg', settingsCfg)"), 'the settings as the engine gets them');
});

test('830: not on WebGL2, not when switched off', page, async () => {
  const gl = await start({ renderer: 'webgl2' });
  assert.deepEqual([gl.list.state, gl.asked], ['none', []]);
  for (const q of ['?wgprewarm=0', '?a=1&wgshipped=0#x']) {
    const a = await start({ search: q });
    assert.deepEqual([a.list.state, a.asked], ['none', []], q);
    assert.ok(a.b.logs.some(([t]) => /shipped pipelines not used: switched off/.test(t)));
  }
});

test('830: a card that is lost while the list is made does not get it again; leaving the page is no loss', page, async () => {
  const KEY = 'opentes3.gpuList';
  const a = await start(); await a.answer(LIST);
  a.list.on!('running'); assert.equal(a.b.ls.get(KEY), 'e1');
  a.b.g.omwWebGpuDeviceLost(1, 'GPU process was lost');
  a.timers.find((t) => t.ms === 1500)!.f(); a.events['pagehide']?.(); // the reload
  assert.equal(a.b.reloaded(), 1); assert.equal(a.b.ls.get(KEY), 'e1', 'the mark stays');
  const again = await start({ ls: a.b.ls, ss: a.b.ss });
  assert.deepEqual([again.b.g.__omwRenderer.chosen, again.list.state, again.asked], ['webgpu', 'none', []], 'back on WebGPU, without the list');
  assert.deepEqual((await start({ ls: a.b.ls })).asked, [], 'in a new tab too');
  assert.equal((await start({ ls: a.b.ls, version: 'e2' })).asked.length, 1, 'another engine may try');
  // no room on the card, and a tab the system killed, which says nothing at all
  const full = await start(); await full.answer(LIST); full.list.on!('running');
  full.b.g.omwWebGpuError(3, 'out of memory'); full.events['pagehide']?.();
  assert.equal(full.b.ls.get(KEY), 'e1');
  const killed = await start(); await killed.answer(LIST); killed.list.on!('running');
  assert.deepEqual((await start({ ls: killed.b.ls })).asked, []);
  // finished, or left by the player: nothing to remember
  const done = await start(); await done.answer(LIST); done.list.on!('running'); done.list.on!('done');
  done.b.g.omwWebGpuDeviceLost(1, 'later'); assert.equal(done.b.ls.has(KEY), false);
  const left = await start(); await left.answer(LIST); left.list.on!('running'); left.events['pagehide']!();
  assert.equal(left.b.ls.has(KEY), false); assert.equal((await start({ ls: left.b.ls })).asked.length, 1);
});

test('830: the scene takes the list when it is there, prepares it off the main thread, and an entry that does not fit is no error', tree, () => {
  const s = read('wasm-build', 'webgpu', 'wgpu_scene.cpp');
  const cut = (from: string, to: string) => { const i = s.indexOf(from), j = s.indexOf(to, i); assert.ok(i > 0 && j > i, from); return s.slice(i, j); };
  const tick = cut('void shippedTick(', 'static void shippedState(');
  srcMatch(tick, /if \(l && l\.state === "loading"\) return 0;[^]*?if \(!raw\)\s*return;/); // asked again next frame, nothing waits
  srcMatch(tick, /shippedPrewarm\([^;]*omw::wg::hasFeature\(WGPUFeatureName_ClipDistances\), prewarmKept\.entries\(\),/);
  srcMatch(tick, /st\.inFlight = prewarmInFlightFor\(variant\);\s*st\.add\(more\.size\(\), prewarmList\.empty\(\) \? kShippedHold : 0, fallbackSet >= 0\);/);
  const pre = cut('void prewarmTick()', '// ---- buffers');
  srcMatch(pre, /const std::size_t now = st\.toStart\(pipelineStats\.asyncPending, fallbackSet >= 0\);/);
  srcNoMatch(pre, /wgpuDeviceCreateRenderPipeline\(|createNow\(/);
  // An uncaught error that names a shader or a pipeline sends the tab to WebGL2 (index.html omwGpuErrorFatal).
  srcMatch(pre, /if \(now > 0\)\s*wgpuDevicePushErrorScope\([^;]*WGPUErrorFilter_Validation\);\s*for \([^]*?if \(now > 0\)\s*\{[^}]*?cb\.callback = onPrewarmScope;[^}]*?wgpuDevicePopErrorScope\(/);
  srcNoMatch(pre.slice(pre.indexOf('PushErrorScope'), pre.indexOf('PopErrorScope')), /\breturn;/, 'every scope is closed');
  srcMatch(pre, /if \(shippedRead && st\.phase == PrewarmState::Ready && !prewarmList\.empty\(\)\)\s*\{\s*shippedState\("done"\);/);
});

test('830: no draw stays left out because a pipeline never lands', tree, () => {
  const s = read('wasm-build', 'webgpu', 'wgpu_scene.cpp');
  const pf = s.slice(s.indexOf('WGPURenderPipeline pipelineFor('), s.indexOf('WGPURenderPipeline createNow('));
  srcMatch(pf, /if \(!slot\.failed && need != PipelineNeed::Now\)[^\n]*\n\s*\{\s*if \(!slot\.wait\.over\(frameSerial\)\)\s*\{[^}]*return nullptr;\s*\}[^}]*\}[^]*?slot\.pipeline = createNow\(d\);/);
});

const rec = (tool: Any, v: string, f: string, extra = '00'): string => {
  const le = (n: bigint) => (n.toString(16).padStart(16, '0').match(/../g) as string[]).reverse().join('');
  return `${v}\t${f}\t${le(tool.fnv1a64(v))}${le(tool.fnv1a64(f))}${extra}\t1`;
};

test('830: the tool puts recorded runs together, first drawn first, and says what the bake can use', tree, async () => {
  const tool: Any = await import(TOOL);
  const logic = read('wasm-build', 'webgpu', 'scene_logic.hpp');
  srcMatch(logic, new RegExp(`constexpr int kPrewarmFormat = ${tool.FORMAT};`));
  srcMatch(logic, new RegExp(`constexpr std::size_t kPrewarmMaxEntries = ${tool.MAX_ENTRIES};`));
  assert.equal(tool.fnv1a64('a'), 0xaf63dc4c8601ec8cn);
  const A = rec(tool, 'a.vert.wgsl', 'a.frag.wgsl'), B = rec(tool, 'templates/b.vert.wgsl', 'a.frag.wgsl'), C = rec(tool, 'a.vert.wgsl', 'gone.frag.wgsl');
  const dir = tmpDir('omw-list-'), wgsl = join(dir, 'wgsl', 'out');
  mkdirSync(wgsl, { recursive: true }); mkdirSync(join(dir, 'wgsl', 'templates')); mkdirSync(join(dir, 'rec'));
  for (const f of ['out/a.vert.wgsl', 'out/a.frag.wgsl', 'templates/b.vert.wgsl']) writeFileSync(join(dir, 'wgsl', f), '');
  const run = (...a: string[]) => { const r = spawnSync(process.execPath, [TOOL, ...a, '--wgsl', wgsl], { encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; };
  const out = join(dir, 'list.txt');
  assert.equal(run('write', join(dir, 'rec'), '--out', out).code, 1, 'nothing recorded: no list is written');
  assert.equal(existsSync(out), false);
  writeFileSync(join(dir, 'rec', '1.txt'), `= maps=2 pbr=1 hdr=1\n#3\n${B}\n${A}\n${B}\n`);
  writeFileSync(join(dir, 'rec', '2.txt'), `= maps=2 pbr=1 hdr=1\n#1\n${C}\n${A}\nbroken\n= maps=1 pbr=0 hdr=0\n${A}\n`);
  assert.equal(run('write', join(dir, 'rec'), '--out', out).code, 0);
  assert.deepEqual(readFileSync(out, 'utf8').split('\n').filter((l) => !l.startsWith('#')),
    ['omw-pipelines 2', '= maps=1 pbr=0 hdr=0', A, '= maps=2 pbr=1 hdr=1', B, A, C, '']);
  // `check` tells, and stops a build only for a file that is no list
  const c = run('check', out);
  assert.equal(c.code, 0); srcMatch(c.out, /WARN maps=2 pbr=1 hdr=1: 3 pipelines, 2 of them in this shader bake/); srcMatch(c.out, /record the list again \(s2096\)/);
  assert.equal(run('check', join(dir, 'none.txt')).code, 0);
  writeFileSync(out, '<html>'); assert.equal(run('check', out).code, 1);
});

test('830: a build carries the list beside the page, outside the engine hash, and works without one', tree, () => {
  srcMatch(read('Dockerfile'), /^COPY play\/index\.html [^\n]*play\/gpu-pipelines\.txt \/srv\/$/m);
  assert.equal(existsSync(join(ROOT, 'play', 'gpu-pipelines.txt')), true, 'the COPY needs the file, recorded or not');
  srcMatch(read('play', 'gpu-pipelines.txt'), /^omw-pipelines 2\n/);
  srcNoMatch(read('wasm-build', 'version-engine.sh'), /gpu-pipelines/, 'recording a list does not change the engine or the pin');
  srcMatch(read('deploy', 'Caddyfile'), /@html \{\n[^\n]*path [^\n]*\/gpu-pipelines\.txt/, 'revalidated, never a stale copy');
  const build = read('deploy', 'build-prod.sh');
  const check = build.indexOf('pipeline-list.mjs" check'), bake = build.indexOf('wgsl-bake.mjs"'), image = build.indexOf('docker build');
  assert.ok(bake > 0 && check > bake && image > check, 'judged against the fresh shader bake, before the image');
  srcMatch(read('deploy', 'lib', 'verify-images.sh'), /\/srv\/gpu-pipelines\.txt/);
  srcMatch(read('docs', 'RELEASE-2026-12-25.md'), /pipeline-list\.mjs write/);
});

test('830: the recording tour: every part of the list, places and weathers that exist, the start first', tree, async () => {
  const t: Any = await import(join(ROOT, 'wasm-build', 'pipeline-tour.mjs'));
  const { VARIANT_RE, parseList, MAX_ENTRIES }: Any = await import(TOOL);
  assert.deepEqual(t.VARIANTS.map((v: Any) => v.name).sort(), ['maps=1 pbr=0 hdr=0', 'maps=2 pbr=0 hdr=0', 'maps=2 pbr=1 hdr=0', 'maps=2 pbr=1 hdr=1']);
  for (const v of t.VARIANTS) { srcMatch(v.name, VARIANT_RE); srcMatch(v.query, /^(&[a-z]+=[a-z0-9]+)+$/); }
  // OT3-2069: SMAA is for high on a discrete GPU. Mid shares high's part of the list and keeps edgeaa, and the machine that
  // records is a discrete GPU also when it stands in for an integrated one. Both ways are recorded.
  srcMatch(t.VARIANTS.find((v: Any) => v.id === 'igpu').query, /&smaa=0\b/);
  assert.deepEqual(t.LEGS.map((l: Any) => l.query ?? ''), ['&smaa=0', '', '']);
  srcMatch(read('wasm-build', 'mp-scenarios', 's2096-pipeline-list-tour.mjs'), /`\$\{variant\.query\}\$\{leg\.query \?\? ''\}\$\{EXTRA\}&wgprewarm=0`/);
  assert.deepEqual(t.variantsOf('low, igpu').map((v: Any) => v.id), ['igpu', 'low']);
  assert.equal(t.variantsOf('').length, 4);
  assert.throws(() => t.variantsOf('lwo'), /no variant lwo/);
  // What a new player sees first is recorded first: the ship, creation, the step off it, then the town.
  assert.deepEqual(t.LEGS.map((l: Any) => l.id), ['1-new', '2-tour', '3-mournhold'], 'pipeline-list.mjs reads the files in this order');
  const stops = (form: string) => t.LEGS.flatMap((l: Any) => t.stopsOf(l, form).map((x: Any) => x.name));
  const short = stops('short'), full = stops('full');
  assert.deepEqual(short.slice(0, 6), ['ship', 'creation', 'ship-door', 'seyda-noon', 'arrille', 'census-office']);
  assert.deepEqual(short, full.filter((n: string) => short.includes(n)), 'the short form is the full one with stops left out');
  assert.ok(short.length < full.length && full.includes('great-bazaar') && !short.includes('great-bazaar'));
  assert.equal(t.BUDGET_MIN.short, 25);
  assert.throws(() => t.formOf('shrot'), /no form shrot/); assert.equal(t.formOf(undefined), 'short');
  // The ranking a run prints: new pipelines per minute, the best first; a stop that gave nothing last.
  assert.deepEqual(t.worth([{ name: 'a', added: 4, s: 120 }, { name: 'b', added: 0, s: 30 }, { name: 'c', added: 30, s: 60 }]).map((r: Any) => [r.name, r.perMin]),
    [['c', 30], ['a', 2], ['b', 0]]);
  const STOPS = t.LEGS.flatMap((l: Any) => t.stopsOf(l, 'full'));
  assert.equal(new Set(STOPS.map((s: Any) => s.name)).size, STOPS.length, 'one name each');
  const forced = new Map<string, number>();
  for (const s of STOPS) {
    assert.ok(s.interior ? s.interior.cell && s.interior.outside : s.here || s.drive || Number.isFinite(s.spot?.x), s.name);
    // A weather is forced through somebody standing near: in Seyda Neen, before the stop that waits for it.
    for (const [region, w] of s.sky ?? []) { assert.match(s.name, /^seyda-/); assert.ok(Number.isInteger(w)); forced.set(region, w); }
    if (s.weather !== undefined) assert.equal(forced.get(s.region), s.weather, `${s.name} waits for a sky somebody has forced`);
  }
  assert.ok(short.includes('seyda-ghosts') && Number.isFinite(STOPS.find((s: Any) => s.name === 'seyda-ghosts').yaw), 'OT3-2475: a ghost near by has pipelines of its own');
  const src = read('wasm-build', 'mp-scenarios', 's2096-pipeline-list-tour.mjs');
  for (const a of STOPS.flatMap((s: Any) => s.acts ?? [])) srcMatch(src, new RegExp(`^  ${a}: async \\(ctx, c(, stop)?\\) =>`, 'm'));
  for (const a of STOPS.map((x: Any) => x.drive).filter(Boolean)) srcMatch(src, new RegExp(`^  ${a}: async \\(ctx, c\\) =>`, 'm'));
  srcMatch(src, /&wgprewarm=0/);
  const one = parseList(t.recordedFile('maps=1 pbr=0 hdr=0', `#1\n${rec({ fnv1a64: (await import(TOOL) as Any).fnv1a64 }, 'a.vert.wgsl', 'a.frag.wgsl')}\n`));
  assert.equal(one.variants.get('maps=1 pbr=0 hdr=0').length, 1);
  assert.ok(t.MIN_RECORDS < MAX_ENTRIES);
  assert.equal(typeof (await import(join(ROOT, 'wasm-build', 'mp-scenarios', 's2096-pipeline-list-tour.mjs')) as Any).default, 'function');
  srcMatch(read('wasm-build', 'mp-scenarios', 's1714-prewarm-two-boots.mjs'), /launchClient\('prewarm', '&wgshipped=0'/);
});
