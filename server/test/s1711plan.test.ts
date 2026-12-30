// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1065 (hotfix 15 WebGPU proof, docs/graphics-overhaul/hotfix15-webgpu-proof.md section 3):
// s1711-s1716 pinned without a browser. One scenario per id; every probe and line they read exists
// in the engine / page sources they target (wgpu_scene.cpp, omw_webgpu.cpp, play/index.html,
// global.lua); s1711's fed lines are judged by the page's own omwWgslMissFatal exactly as the
// scenario expects; s1715's seed is what omwPinnedUserSettings drops on each renderer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { MW } from './esmfacts';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const PAGE = join(ROOT, 'play', 'index.html');
const SCENE = join(ROOT, 'wasm-build', 'webgpu', 'wgpu_scene.cpp');
const DEVICE = join(ROOT, 'wasm-build', 'webgpu', 'omw_webgpu.cpp');
const GLOBAL = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'global.lua');
const IDS = ['s1711', 's1712', 's1713', 's1714', 's1715', 's1716'];
const skip = [DIR, PAGE, SCENE, DEVICE, GLOBAL].every(existsSync) ? false : 'wasm-build/, play/ or openmw/ is not in this build context';
const fileOf = (id: string) => join(DIR, readdirSync(DIR).find((n) => n.startsWith(`${id}-`))!);
const load = async (p: string) => await import(pathToFileURL(p).href) as Record<string, any>;

function pageFn(name: string): string {
  const html = readFileSync(PAGE, 'utf8');
  const i = html.indexOf(`function ${name}(`);
  assert.ok(i >= 0, `${name} not in play/index.html`);
  let depth = 0, j = html.indexOf('{', i);
  for (; j < html.length; j++) { if (html[j] === '{') depth++; else if (html[j] === '}' && --depth === 0) break; }
  return html.slice(i, j + 1);
}

test('s1711-s1716: one scenario per id', { skip }, () => {
  for (const id of IDS) assert.equal(readdirSync(DIR).filter((n) => n.startsWith(`${id}-`)).length, 1, id);
});

test('s1711-s1716: the probes and lines they read exist in the sources', { skip }, () => {
  const scene = readFileSync(SCENE, 'utf8'), dev = readFileSync(DEVICE, 'utf8'), page = readFileSync(PAGE, 'utf8'), lua = readFileSync(GLOBAL, 'utf8');
  for (const fn of ['omw_wgpu_last_draws', 'omw_wgpu_pipelines_async', 'omw_wgpu_prewarm']) assert.match(scene, new RegExp(`EMSCRIPTEN_KEEPALIVE double ${fn}\\(`), fn);
  assert.match(scene, /localStorage\.setItem\(mine, /);
  assert.match(readFileSync(join(ROOT, 'wasm-build', 'webgpu', 'scene_logic.hpp'), 'utf8'), /kPrewarmStoragePrefix = "omw\.wgpu\.prewarm\/"/);
  assert.match(scene, /\[\?&\]wgprewarm=0/);
  assert.match(scene, /missModules: \$0, missTextures: \$1/);
  assert.match(dev, /\[gpu\] limits: maxTextureDimension2D=%u \(adapter %u\)/);
  assert.match(page, /append\('\[renderer\] webgpu failed: ' \+ why/);
  assert.match(page, /'\[cfg\] saved settings reset to the page values \(' \+ \(isWgpu \? 'webgpu' : 'webgl2'\) \+ '\): ' \+ pin\.removed\.join\(', '\)/);
  assert.match(page, /var __userRoot = '\/userdata';/);
  assert.match(lua, /\[mp\] default start released \(/);
  assert.match(lua, /\[mp\] placement done \(/);
});

test('s1716: the things of January only by name, each in a direction of its own, and they exist in the game', { skip }, async () => {
  const s = await load(fileOf('s1716')), names = (o: Record<string, string>) => s.viewsOf(o).views.map((v: any) => v.name);
  assert.deepEqual(names({}), s.VIEWS.map((v: any) => v.name), 'as before without S1716_VIEWS');
  assert.deepEqual(names({ S1716_VIEWS: 'hopesfire,glass-armour' }), ['glass-armour', 'hopesfire']);
  assert.deepEqual([s.viewsOf({}).mark, s.viewsOf({ S1716_QUERY: 'pbr=0' })].map((x) => x.query ? [x.query, x.mark] : x), ['', ['&tier=high&pbr=0', '-pbr0']]);
  assert.throws(() => names({ S1716_VIEWS: 'nope' }), /is none of/);
  assert.throws(() => s.viewsOf({ S1716_QUERY: 'pbr=0;x' }), /S1716_QUERY/);
  const at = s.MORE.map((v: any) => v.at);
  assert.ok(at.every((a: number, i: number) => i === 0 || a - at[i - 1] >= 50), 'what was placed stays, so no two in one direction');
  assert.deepEqual(s.MORE.filter((v: any) => v.range > 500).map((v: any) => v.at), [240, 340], 'the two large ones do not stand in each other\'s picture');
  const code = readFileSync(fileOf('s1716'), 'utf8');
  assert.ok(code.includes('${taken} of ${plan.views.length} views taken'), 'the PASS line counts the pictures of this run');
  assert.ok(code.includes("if (!taken) failures.push('no picture was taken')"), 'no picture is no PASS');
  assert.deepEqual([s.viewsOf({}).asked, s.viewsOf({ S1716_VIEWS: 'hopesfire' }).asked], [false, true]);
  assert.ok(code.includes('plan.asked ? failures.push('), 'a view asked for by name and skipped is no PASS');
  if (!MW) return;
  const { readRecords, zstr } = await load(join(ROOT, 'server', 'tools', 'esm-reader.mjs')), have = new Set<string>();
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) if (existsSync(join(MW, f)))
    for (const r of readRecords(join(MW, f))) if (/^(STAT|ACTI|ARMO|WEAP)$/.test(r.type)) have.add(zstr(r.subs.find((x: any) => x[0] === 'NAME')[1]).toLowerCase());
  for (const v of s.MORE) if (!v.needs || existsSync(join(MW, v.needs))) assert.ok(have.has(v.place.toLowerCase()), `${v.place} is no record of the game`);
});

test('s1711: the page sends the fed objects.frag miss to WebGL2 and leaves the sky.frag one', { skip }, async () => {
  const s = await load(fileOf('s1711'));
  const c: Record<string, any> = {};
  vm.runInNewContext(`var OMW_WGSL_SCENE_TEMPLATE = /(^|\\/)(objects|terrain|groundcover)\\.(vert|frag)$/;\n${pageFn('omwWgslMissFatal')}\nthis.f = omwWgslMissFatal;`, c);
  assert.match(readFileSync(PAGE, 'utf8'), /var OMW_WGSL_SCENE_TEMPLATE = \/\(\^\|\\\/\)\(objects\|terrain\|groundcover\)\\\.\(vert\|frag\)\$\/;/);
  assert.equal(c.f(s.FATAL_MISS), 'compatibility/objects.frag 0123456789abcdef');
  assert.equal(c.f(s.CONTROL_MISS), '');
  assert.equal(s.FELL_LINE, '[renderer] webgl2 (fallback from webgpu, asked by url: failed-this-tab:wgsl-miss)');
});

test('s1713: nobody but levelled spots at the default start, and its readers fit the lines', { skip }, async () => {
  const s = await load(fileOf('s1713'));
  assert.match('[log] [17:11:09.603 I] Loading cell Ashlands Region (0, 0)', s.DEFAULT_START);
  assert.doesNotMatch('Loading cell Ashlands Region (0, -1)', s.DEFAULT_START);
  assert.match(readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwworld', 'scene.cpp'), 'utf8'), /"Loading cell " << cell\.getCell\(\)->getDescription\(\)/);
  const ev = (event: string, cellKey: string) => JSON.stringify({ ts: 't', level: 'info', event, id: 2, cellKey });
  assert.deepEqual(s.cellsAfterResume([ev('player.cell_change', '0,0'), ev('player.resume', '-2,-9'), ev('player.cell_change', '-2,-9')].join('\n')), ['-2,-9']);
  assert.deepEqual(s.cellsAfterResume([ev('player.resume', '-2,-9'), ev('player.cell_change', '0,0')].join('\n')), ['0,0']);
  const mw = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => d && existsSync(join(d, 'Morrowind.esm')));
  if (!mw) return; // the release line is printed only for somebody held (global.lua bootQuietTick)
  const { readRecords, sub, zstr } = await load(join(ROOT, 'server', 'tools', 'esm-reader.mjs'));
  const kind = new Map<string, string>(), near: string[] = [];
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(join(mw, f))) {
    if (['NPC_', 'CREA', 'LEVC'].includes(r.type)) kind.set(zstr(sub(r, 'NAME')).toLowerCase(), r.type);
    if (r.type !== 'CELL') continue;
    const d = sub(r, 'DATA');
    if (d.readUInt32LE(0) & 1 || Math.abs(d.readInt32LE(4)) > 1 || Math.abs(d.readInt32LE(8)) > 1) continue;
    let inRef = false;
    for (const [n, b] of r.subs) { if (n === 'FRMR') inRef = true; else if (inRef && n === 'NAME') near.push(zstr(b).toLowerCase()); }
  }
  const kinds = near.map((id) => kind.get(id)).filter(Boolean);
  assert.ok(kinds.length > 40, `${kinds.length} actor spots around 0,0`);
  assert.deepEqual([...new Set(kinds)], ['LEVC']);
});

test('s1715: the seed lands, and the page drops exactly the expected keys per renderer', { skip }, async () => {
  const s = await load(fileOf('s1715'));
  const c: Record<string, any> = {};
  vm.runInNewContext(`${pageFn('omwPinnedUserSettings')}\nthis.pin = omwPinnedUserSettings;`, c);
  const base = '[Video]\nresolution x = 1280\n\n[Shaders]\nmax lights = 32\n';
  const txt = s.seedCfg(base, s.SEED);
  assert.deepEqual(s.seededLeft(txt, s.SEED).sort(), [...s.PINNED_WEBGPU].sort());
  assert.match(txt, /resolution x = 1280/);
  assert.equal((txt.match(/max lights/g) || []).length, 1, 'the seed replaces, not duplicates');
  const g = c.pin(txt, true), l = c.pin(txt, false);
  assert.deepEqual([...g.removed].sort(), [...s.PINNED_WEBGPU].sort());
  assert.deepEqual([...l.removed], s.PINNED_WEBGL2);
  assert.deepEqual(s.seededLeft(g.txt, s.SEED), []);
  assert.deepEqual(s.seededLeft(l.txt, s.SEED).sort(), ['clamp lighting = true', 'wobbly shores = false']);
  // The engine's save, which __omwSync asks for first, comments out what it did not load (settings/parser.cpp).
  assert.match(readFileSync(join(ROOT, 'openmw', 'components', 'settings', 'parser.cpp'), 'utf8'), /finder == written\.end\(\)\)\s*\{\s*ostream << "# invalid setting: "/);
  let file = '';
  const page: Record<string, any> = { FS: { mkdirTree: () => 0, writeFile: (_: string, t: string) => { file = t; } }, Module: { _omw_save_settings: () => { file = file.replace(/^(?=\w)/gm, '# invalid setting: '); } } };
  page.window = page;
  page.__omwSync = () => page.Module._omw_save_settings();
  assert.equal(vm.runInNewContext(s.seedExpr(txt), page), 'ok');
  page.__omwSync(); // as the page goes
  assert.deepEqual(s.seededLeft(file, s.SEED).sort(), [...s.PINNED_WEBGPU].sort());
});

test('_wgproof editUrl keeps valueless switches and the fragment', { skip }, async () => {
  const w = await load(join(DIR, '_wgproof.mjs'));
  assert.equal(w.editUrl('http://h/index.html?stream&novid&start=Seyda%20Neen&mp=ws%3A#mphome=x', { start: null, wgprewarm: 0 }),
    'http://h/index.html?stream&novid&mp=ws%3A&wgprewarm=0#mphome=x');
  assert.equal(w.editUrl('http://h/i?a&wgprewarm=0', { wgprewarm: null }), 'http://h/i?a');
  assert.deepEqual(w.limitsOf(['x', '[gpu] limits: maxTextureDimension2D=16384 (adapter 16384)']), { max: 16384, adapter: 16384, line: '[gpu] limits: maxTextureDimension2D=16384 (adapter 16384)' });
});

test('_wgproof keeps the page lines #log has dropped, and tells a void from a drawn frame', { skip }, async () => {
  const w = await load(join(DIR, '_wgproof.mjs'));
  let seen: ((ms: any[]) => void) | null = null;
  const watched: string[] = [], logEl = { id: 'log', textContent: '' };
  class MutationObserver { constructor(f: (ms: any[]) => void) { seen = f; } observe(o: any): void { watched.push(o.id); } disconnect(): void { /* the test calls it */ } }
  const page: Record<string, any> = { MutationObserver, document: { id: 'document', getElementById: () => logEl }, JSON };
  page.window = page;
  vm.runInNewContext(w.KEEP_PAGE_LINES, page);
  const add = (...t: string[]) => seen!([{ target: logEl, addedNodes: t.map((textContent) => ({ textContent })) }]);
  add('[renderer] webgl2 (x)\n', 'plain\n');
  add('[gpu] later\n');
  logEl.textContent = 'plain\n[gpu] later\n'; // the renderer line is past the 400
  assert.deepEqual(watched, ['document', 'log']);
  const c = { eval: async (e: string) => vm.runInNewContext(e, page) };
  assert.deepEqual(await w.pageLines(c), ['[renderer] webgl2 (x)', '[gpu] later', 'plain', '']);
  page.__pageKept = undefined;
  assert.deepEqual(await w.pageLines(c), ['plain', '[gpu] later', '']);
  assert.match(readFileSync(PAGE, 'utf8'), /while \(logEl\.childNodes\.length > 400\)/);
  const f = (colours: number, dominant: number, meanLum: number) => w.notScene({ colours, dominant, meanLum });
  assert.deepEqual([f(85, 0.4, 60), f(199, 0.24, 49), f(241, 0.56, 15.9)], ['', '', '']); // real frames of past runs
  for (const v of [f(206, 0.93, 6), f(190, 0.95, 120), f(20, 0.5, 30)]) assert.match(v, /not a rendered scene/);
});

test('s1716: the scan exemplar records are the ones placed', { skip }, async () => {
  const s = await load(fileOf('s1716'));
  const placed = s.VIEWS.filter((v: any) => v.place).map((v: any) => v.place);
  assert.deepEqual(placed, ['Flora_treedead_MH_01', 'ex_common_dormer_round', 'in_strong_platform',
    'VFX_FrostShield', 'VFX_LightningShield', 'VFX_AlterationArea', 'VFX_MysticismArea', 'BM_ice_troll']);
  assert.deepEqual(s.VIEWS.filter((v: any) => v.cast).map((v: any) => v.cast), ['frost shield', 'lightning shield']);
  const scan = join(ROOT, 'docs', 'graphics-overhaul', 'webgpu-permutation-scan.md');
  if (existsSync(scan)) for (const m of ['flora_treedead_mh_01.nif', 'ex_common_dormer_round.nif', 'in_strong_portal_chamber.nif', 'xice troll.nif', 'magic_area_alt.nif', 'magic_area_myst.nif', 'frost_shield.nif'])
    assert.ok(readFileSync(scan, 'utf8').includes(m), `${m} not in the scan`);
});

// A session can be Joined before its WebGPU device is there (s1997 on rc-2e333f58), and prewarmTick reads the list with
// the first recorded frame: phase 0 before that is no answer, for the boot that must be ready nor for ?wgprewarm=0.
test('s1714: the prewarm is read once the boot draws', { skip }, async () => {
  const s = await load(fileOf('s1714'));
  let drawing = false;
  const c = { waitFor: async (e: string) => { drawing ||= /_omw_wgpu_last_draws\(\) > 0/.test(e); },
    eval: async (e: string) => (/_omw_wgpu_prewarm\((\d)\)/.test(e) && drawing ? [1, 39, 4, 2, 0][Number(/\((\d)\) :/.exec(e)![1])]! : 0) };
  assert.deepEqual(await s.prewarmDrawing(c, 'boot 2'), { phase: 1, total: 39, started: 4, done: 2, failed: 0 });
  const src = readFileSync(fileOf('s1714'), 'utf8').split('export default')[1]!;
  assert.equal(src.match(/await prewarmDrawing\(c, /g)?.length, 3, 'boot 1, ?wgprewarm=0 and boot 2');
  const scene = readFileSync(SCENE, 'utf8');
  assert.match(scene, /I\.pipelineStats\.beginFrame\(frameNumber\);\s*I\.prewarmTick\(\);/, 'the list is read in beginFrame');
  assert.match(scene, /double omw_wgpu_last_draws\(\)/);
});
