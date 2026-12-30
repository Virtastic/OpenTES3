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
import vm from 'node:vm';
import { adapter, boot, gpu, HW, indexUrl, rendererBlock, html } from './rendererboot';
import { withPageFns } from './pagecut';
import { tmpDir } from './tmpdirs';
import { doorAt, readEsm, type P } from './esmrooms';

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
  srcMatch(read('Dockerfile'), /^COPY play\/index\.html [^\n]*play\/gpu-pipelines\.txt play\/gen-wgsl\.txt\* \/srv\/$/m); // the last one may be missing (OT3-2589): only a wildcard may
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
  assert.deepEqual(t.LEGS.map((l: Any) => l.query ?? ''), ['&smaa=0', '', '&wind=1', '']); // OT3-1253: plants that bend have pipelines of their own
  srcMatch(read('wasm-build', 'mp-scenarios', 's2096-pipeline-list-tour.mjs'), /`\$\{variant\.query\}\$\{leg\.query \?\? ''\}\$\{EXTRA\}&wgprewarm=0`/);
  assert.deepEqual(t.variantsOf('low, igpu').map((v: Any) => v.id), ['igpu', 'low']);
  assert.equal(t.variantsOf('').length, 4);
  assert.throws(() => t.variantsOf('lwo'), /no variant lwo/);
  // What a new player sees first is recorded first: the ship, creation, the step off it, then the town.
  assert.deepEqual(t.LEGS.map((l: Any) => l.id), ['1-new', '1-office', '2-tour', '3-mournhold'], 'pipeline-list.mjs reads the files in this order');
  assert.deepEqual(t.LEGS.map((l: Any) => l.id), t.LEGS.map((l: Any) => l.id).sort(), 'which is the order of their names');
  const stops = (form: string) => t.LEGS.flatMap((l: Any) => t.stopsOf(l, form).map((x: Any) => x.name));
  const short = stops('short'), full = stops('full');
  assert.deepEqual(short.slice(0, 6), ['ship', 'creation', 'ship-door', 'census-office', 'seyda-noon', 'arrille']);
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
  const acts = STOPS.find((s: Any) => s.name === 'seyda-noon').acts;
  assert.ok(acts.indexOf('glow') > acts.indexOf('spell'), 'OT3-1177: the glow of a cast on a whole body, with the spell learned before it');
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

/** The settings.cfg the page writes (edgeaa.test.ts's way) with this graphics card and this many GB. */
function pageCfg(search: string, info: Any, gl: string, deviceMemory?: number, hardwareConcurrency = 16): string {
  const at = html.indexOf('var rW = (typeof window!=='), end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const ctx: Any = { window: { __omwRenderer: { chosen: 'webgpu', adapterInfo: info }, __omwGlRenderer: gl }, omwGl: { renderer: gl },
    navigator: { deviceMemory, hardwareConcurrency }, location: { search }, ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' },
    append: () => {}, StreamFS: { engineOpts: () => [], applySetting: (t: string) => t } };
  vm.runInNewContext(`${rendererBlock('RENDERER')}\n${rendererBlock('HDRTIER')}\n${withPageFns(html, html.slice(at, end))}\nthis.__out = settingsCfg;`, ctx);
  return String(ctx.__out);
}
const ARC = [{ vendor: 'intel', architecture: 'gen-12hp' }, 'ANGLE (Intel, Mesa Intel(R) Arc(tm) A750 Graphics (DG2), OpenGL ES 3.2)'] as const;
const UHD = [{ vendor: 'intel', architecture: 'gen-9' }, 'ANGLE (Intel, Intel(R) UHD Graphics 630, D3D11)'] as const;

test('830: on the machine that records, each variant of the tour is the one its page works out, and every player finds a part', { ...page, ...tree }, async () => {
  const t: Any = await import(join(ROOT, 'wasm-build', 'pipeline-tour.mjs')), tool: Any = await import(TOOL);
  const { omwGpuListVariant: v } = new Function(`${rendererBlock('RENDERER')}; return { omwGpuListVariant };`)() as Any;
  assert.deepEqual(tool.VARIANT_NAMES, t.VARIANTS.map((x: Any) => x.name).sort());
  // s2096 asserts this at every boot: a wrong name there costs the whole leg.
  for (const x of t.VARIANTS) for (const leg of t.LEGS)
    assert.equal(v(pageCfg(`?mp=1${x.query}${leg.query ?? ''}&wgprewarm=0`, ...ARC, 8, 32)), x.name, `${x.id} ${leg.id}`);
  const NV = [{ vendor: 'nvidia', architecture: 'ampere' }, 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060, D3D11)'] as const;
  const FIREFOX = [{ vendor: '', architecture: '' }, 'NVIDIA GeForce GTX 980, or similar'] as const, MASKED = [null, ''] as const;
  const seen = new Set<string>();
  for (const card of [ARC, UHD, NV, FIREFOX, MASKED]) for (const gb of [8, 4, undefined]) for (const cores of [4, 16]) {
    const name = v(pageCfg('?mp=1', card[0], card[1], gb, cores));
    assert.ok(tool.VARIANT_NAMES.includes(name), `${card[1]} ${gb} GB: ${name}`); seen.add(name);
  }
  assert.deepEqual([...seen].sort(), tool.VARIANT_NAMES);
  // The stand-in for an integrated card switches the same passes and looks as such a card does by itself.
  const looks = (cfg: string) => cfg.split('\n').map((l) => l.trim()).filter((l) => /^(web |chain = |.* = (true|false)$)/.test(l)).sort();
  assert.deepEqual(looks(pageCfg(`?mp=1${t.VARIANTS.find((x: Any) => x.id === 'igpu').query}`, ...ARC, 8)), looks(pageCfg('?mp=1', ...UHD, 8)));
});

const MASTER = [process.env.OMW_MWDATA ?? join(ROOT, 'play', 'mwdata')].map((d) => join(d, 'Morrowind.esm')).find((f) => existsSync(f));
test('830: every room of the tour is the one its door leads to, and none is a room door:enter leaves out', { skip: !MASTER && 'no retail data' }, async () => {
  const t: Any = await import(join(ROOT, 'wasm-build', 'pipeline-tour.mjs'));
  const lua = read('openmw', 'files', 'data', 'scripts', 'mp', 'shared.lua'), sealed = [...lua.slice(lua.indexOf('function shared.isChargenCell')).split('\nend')[0]!.matchAll(/k == '([^']+)'/g)].map((m) => m[1]!);
  assert.deepEqual(sealed, ['seyda neen, census and excise office', 'imperial prison ship']);
  srcMatch(read('openmw', 'files', 'data', 'scripts', 'mp', 'global.lua'), /if types\.Door\.isTeleport\(door\) and not \(okC and chargen\) then/);
  const stops: { name: string; interior: { cell: string; outsideCell: string; outside: P } }[] = t.LEGS.flatMap((l: Any) => l.stops).filter((s: Any) => s.interior);
  assert.ok(stops.length >= 5);
  const near = (cell: string) => { const [x, y] = cell.split(',').map(Number) as [number, number]; return [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => `${x + dx},${y + dy}`)); };
  const { rooms } = readEsm(MASTER!, [...new Set(['-2,-9', ...stops.map((s) => s.interior.outsideCell)].flatMap(near))]);
  // What the hook does (global.lua mpDoorEnter): the 3x3 cells round the player, no door into a room of creation, the nearest.
  const taken = (cell: string, at: P) => doorAt(near(cell).flatMap((k) => rooms.get(k) ?? []).filter((d) => !sealed.includes(String(d.cell ?? '').toLowerCase())), at);
  for (const { name, interior: r } of stops) {
    assert.ok(!sealed.includes(r.cell.toLowerCase()), `${name}: door:enter never goes in there`);
    const door = taken(r.outsideCell, r.outside);
    assert.equal(door.cell, r.cell, `${name}: from its spot the nearest door (${door.id}) leads there`);
  }
  // As on 65b8c54f, 24 December: from the front of the office and from behind it, the warehouse.
  for (const at of [{ x: -11056, y: -72286, z: 300 }, { x: -10199, y: -71534, z: 300 }]) assert.match(String(taken('-2,-9', at).cell), /Warehouse/);
  for (const l of t.LEGS) for (const s of l.stops) if (s.name === 'census-office') assert.ok(s.here && l.startCell.toLowerCase() === sealed[0]);
  srcMatch(read('wasm-build', 'mp-scenarios', 's2096-pipeline-list-tour.mjs'), /if \(leg\.startCell && began\.toLowerCase\(\) !== leg\.startCell\.toLowerCase\(\)\) throw/);
});
test('830: S2096_ONLY takes stops by name, in order and as often as said, into a file behind the others', tree, async () => {
  const t: Any = await import(join(ROOT, 'wasm-build', 'pipeline-tour.mjs'));
  assert.equal(t.legsOnly(''), null);
  const [leg, ...more] = t.legsOnly('under-water, seyda-docks,under-water');
  assert.equal(more.length, 0);
  assert.deepEqual(t.stopsOf(leg, 'short').map((s: Any) => s.name), ['under-water', 'seyda-docks', 'under-water'], 'also a stop the short form leaves out');
  assert.equal(leg.query, '&wind=1');
  assert.deepEqual(['high-9-only.txt', ...t.LEGS.map((l: Any) => `high-${l.id}.txt`)].sort().at(-1), 'high-9-only.txt', 'read last: what the tour met first stays first');
  assert.deepEqual(t.legsOnly('under-water', '3').map((l: Any) => l.id), ['9-only', '9-only-2', '9-only-3']);
  assert.throws(() => t.legsOnly('census'), /no stop census /);
  assert.deepEqual(t.legsOnly('census-office').map((l: Any) => [l.id, l.startCell, l.stops.length]), [['9-only', 'Seyda Neen, Census and Excise Office', 1]]);
  assert.throws(() => t.legsOnly('census-office,under-water'), /not in one leg/);
});

test('830: one tier recorded again keeps the others, and what is missing is said', tree, async () => {
  const tool: Any = await import(TOOL), t: Any = await import(join(ROOT, 'wasm-build', 'pipeline-tour.mjs'));
  const A = rec(tool, 'a.vert.wgsl', 'a.frag.wgsl'), B = rec(tool, 'b.vert.wgsl', 'a.frag.wgsl'), C = rec(tool, 'c.vert.wgsl', 'a.frag.wgsl');
  const dir = tmpDir('omw-list-'), out = join(dir, 'list.txt'), recorded = join(dir, 'rec'); mkdirSync(recorded);
  const write = () => { const r = spawnSync(process.execPath, [TOOL, 'write', recorded, '--out', out, '--wgsl', join(dir, 'no-bake')], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
  writeFileSync(out, `omw-pipelines 2\n= maps=1 pbr=0 hdr=0\n${A}\n= maps=2 pbr=1 hdr=1\n${B}\n`);
  writeFileSync(join(recorded, 'low-1-new.txt'), t.recordedFile('maps=1 pbr=0 hdr=0', `#1\n${C}\n`));
  writeFileSync(join(recorded, 'high-hdr-1-new.txt'), t.recordedFile('maps=2 pbr=1 hdr=1', '')); // begun, nothing drawn
  const said = write();
  assert.deepEqual(readFileSync(out, 'utf8').split('\n').filter((l) => !l.startsWith('#')), ['omw-pipelines 2', '= maps=1 pbr=0 hdr=0', C, '= maps=2 pbr=1 hdr=1', B, '']);
  srcMatch(said, /maps=2 pbr=1 hdr=1: not recorded this time, kept as it was/);
  srcMatch(said, /WARN nothing for maps=2 pbr=0 hdr=0, maps=2 pbr=1 hdr=0:/); srcMatch(said, /not compared with a shader bake/);
  // a list of another key format gives nothing to keep
  writeFileSync(out, `omw-pipelines 1\n= maps=2 pbr=1 hdr=1\n${B}\n`); srcNoMatch(write(), /kept as it was/);
  // a page that loaded again in the middle of a leg begins an empty list: the file keeps what was drawn before, in its place
  const first = t.recordedFile('maps=1 pbr=0 hdr=0', `#1\n${A}\n${B}\n`);
  assert.equal(t.recordedFile('maps=1 pbr=0 hdr=0', `#1\n${A}\n${B}\n${C}\n`, first), `= maps=1 pbr=0 hdr=0\n#1\n${A}\n${B}\n${C}\n`);
  assert.equal(t.recordedFile('maps=1 pbr=0 hdr=0', `#1\n${C}\n${A}\n`, first), `= maps=1 pbr=0 hdr=0\n#1\n${A}\n${B}\n${C}\n`);
  assert.equal(t.recordedFile('maps=1 pbr=0 hdr=0', '', first), first);
});

// The whole way on a made-up recording: what the engine's own code writes into the storage, s2096's file, the tool, the page's
// fetch, and the engine's own code again as it reads what the page hands over (wgpu_scene.cpp shippedTick).
const CXX = process.env.CXX || 'c++';
const engine = !tree.skip && !page.skip && spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: 'needs play/, wasm-build/ and a host C++ compiler' };
const DRIVER = String.raw`
#include "${join(ROOT, 'wasm-build', 'webgpu', 'scene_logic.cpp')}"
#include <cstdio>
#include <iostream>
#include <iterator>
using namespace OmwWgpu;
int main(int argc, char** argv)
{
    if (argc == 2) // record <n>: the storage's text after a session that drew with n pipelines, some of them twice
    {
        PrewarmList l;
        l.load("");
        for (int i = 0; i < std::atoi(argv[1]); ++i)
            for (int twice = 0; twice < 2; ++twice)
            {
                const bool clip = i % 5 == 2;
                const std::string v = "v" + std::to_string(i / 4) + (clip ? ".vert.clip.wgsl" : ".vert.wgsl"),
                                  f = i % 7 ? "f" + std::to_string(i % 3) + ".frag.wgsl" : "templates/quad.frag.wgsl";
                PipelineKey k;
                k.vertexModule = fnv1a64(v);
                k.fragmentModule = fnv1a64(f);
                k.attributes.resize(i % 9);
                for (std::size_t a = 0; a < k.attributes.size(); ++a)
                {
                    k.attributes[a].location = std::uint8_t(a);
                    k.attributes[a].buffer = std::uint8_t(a);
                    k.attributes[a].stride = 9 + 256 * std::uint32_t(a); // bytes that are a tab and a line end too
                    k.attributes[a].offset = 10;
                }
                k.state.blend = i % 2;
                k.state.depthBias = -i;
                k.colorFormats[0] = i % 2 ? TexFormat::RGBA16Float : TexFormat::BGRA8Unorm;
                k.depthFormat = i % 3 ? TexFormat::Depth32Float : TexFormat::Undefined;
                k.sampleCount = 1;
                l.use(v, f, k.encode());
            }
        std::printf("%s", l.text().c_str());
        return 0;
    }
    // take <clip distances 0|1> x: stdin is the page's variant, a line end, its text
    const std::string in{ std::istreambuf_iterator<char>(std::cin), {} };
    const std::size_t eol = in.find('\n');
    for (const PrewarmEntry& e : shippedPrewarm(in.substr(eol + 1), in.substr(0, eol), argv[1][0] == '1', {}, kPrewarmMaxEntries))
    {
        PipelineKey k;
        const bool ok = decodePipelineKey(e.key.data(), e.key.size(), k) && k.vertexModule == fnv1a64(e.vertexPath) && k.fragmentModule == fnv1a64(e.fragmentPath);
        std::printf("%s%s", ok ? "" : "BAD ", formatPrewarmLine(e).c_str());
    }
}
`;

test('830: a made-up recording goes the whole way: storage, s2096, the tool, the page, the engine; in Firefox without clip distances', engine, async () => {
  const t: Any = await import(join(ROOT, 'wasm-build', 'pipeline-tour.mjs')), tool: Any = await import(TOOL);
  const dir = tmpDir('omw-list-'), recorded = join(dir, 'rec'), wgsl = join(dir, 'wgsl', 'out'), out = join(dir, 'list.txt'), exe = join(dir, 'driver');
  mkdirSync(recorded); mkdirSync(wgsl, { recursive: true }); mkdirSync(join(dir, 'wgsl', 'templates'));
  writeFileSync(join(dir, 'driver.cpp'), DRIVER);
  const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-o', exe, join(dir, 'driver.cpp')], { encoding: 'utf8' });
  assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
  const drive = (args: string[], input = '') => { const r = spawnSync(exe, args, { input, encoding: 'utf8', timeout: 60_000 }); assert.equal(r.status, 0); return r.stdout; };
  const lines = (text: string) => text.split('\n').filter((l) => l.includes('\t'));

  const stored = drive(['60']), drawn = lines(stored);
  assert.equal(drawn.length, 60); srcMatch(stored, /^#1\n/);
  assert.ok(drawn.every((l) => tool.parseRecord(l)), 'the tool takes every line the engine writes');
  // the short form: two legs of one variant, the second meeting some of the first again; another variant beside it
  const high = t.VARIANTS.find((x: Any) => x.id === 'high-hdr'), low = t.VARIANTS.find((x: Any) => x.id === 'low');
  writeFileSync(join(recorded, 'high-hdr-1-new.txt'), t.recordedFile(high.name, `#1\n${drawn.slice(0, 20).join('\n')}\n`));
  writeFileSync(join(recorded, 'high-hdr-2-tour.txt'), t.recordedFile(high.name, `#1\n${drawn.slice(10).join('\n')}\n`));
  writeFileSync(join(recorded, 'low-1-new.txt'), t.recordedFile(low.name, `#1\n${drawn.slice(55).join('\n')}\n`));
  for (const l of drawn) for (const m of l.split('\t').slice(0, 2)) { writeFileSync(join(wgsl, m.startsWith('templates/') ? join('..', m) : m), ''); }
  const w = spawnSync(process.execPath, [TOOL, 'write', recorded, '--out', out, '--wgsl', wgsl], { encoding: 'utf8' });
  assert.equal(w.status, 0, w.stderr); srcMatch(w.stdout, /maps=2 pbr=1 hdr=1: 60 pipelines, 60 of them in this shader bake/);
  const file = readFileSync(out, 'utf8');

  /** The page gets `text` for the file; what the engine then prepares. */
  const prepares = async (text: string, clip: boolean, cfg = HIGH, features = ['texture-compression-bc']) => {
    const p = await start({ cfg, gpu: gpu(adapter(features)) }); await p.answer(text);
    return p.list.state === 'here' ? lines(drive([clip ? '1' : '0', 'x'], `${p.list.variant}\n${p.list.text}`)) : null;
  };
  assert.deepEqual(await prepares(file, true, HIGH, ['texture-compression-bc', 'clip-distances']), drawn, 'all of them, the first drawn first');
  assert.deepEqual(await prepares(file, true, 'number of shadow maps = 1\n'), drawn.slice(55), 'low gets its own part');
  assert.deepEqual(await prepares(file, true, HIGH.replace('pbr lite = true', 'pbr lite = false').replace('web float scene = true', '')), [], 'nobody recorded this one: nothing');
  // Firefox has no clip distances: the plain twin, and no record is damaged by the change of name
  const ff = (await prepares(file, false))!;
  assert.equal(ff.length, 60);
  assert.ok(ff.every((l) => !/\.clip\.|^BAD/.test(l) && tool.parseRecord(l)));
  assert.deepEqual(ff.map((l) => l.split('\t')[0]), drawn.map((l) => l.split('\t')[0]!.replace('.vert.clip.', '.vert.')));
  // a file cut off anywhere: what is whole is used, nothing is made up
  for (let at = 0; at < file.length; at += 397) {
    const got = await prepares(file.slice(0, at), true);
    assert.ok(got === null || got.every((l) => drawn.includes(l.replace(/\t\d+$/, '\t1'))), `cut at ${at}`);
  }
  // Windows line ends, and a list with more than the engine reads
  assert.deepEqual(await prepares(file.replaceAll('\n', '\r\n'), true), drawn);
  assert.equal(lines(drive(['400'])).length, tool.MAX_ENTRIES);
  // a list from another shader bake: the tool says so; the engine skips the names it has no module for (prewarmTick)
  const old = join(dir, 'old', 'out'); mkdirSync(old, { recursive: true });
  const c = spawnSync(process.execPath, [TOOL, 'check', out, '--wgsl', old], { encoding: 'utf8' });
  assert.equal(c.status, 0); srcMatch(c.stdout, /WARN maps=2 pbr=1 hdr=1: 60 pipelines, 0 of them in this shader bake/); srcMatch(c.stdout, /record the list again \(s2096\)/);
  const scene = read('wasm-build', 'webgpu', 'wgpu_scene.cpp');
  srcMatch(scene, /if \(have \|\| !vs \|\| !fs \|\| !decodePipelineKey\(e\.key\.data\(\), e\.key\.size\(\), key\)\)\s*\{\s*st\.onSkipped\(\);\s*continue;/);
});
