// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1189: what the page's own settings ask of WebGPU is baked (wasm-build/webgpu/pagestarts.mjs). The page's settings
// writer runs here for every start without a ?switch and with each switch on each tier; its settings become the engine's
// shader defines, and each must be in the corpus. The bake runs the same check first and ends on a gap.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..'), DIR = join(ROOT, 'wasm-build', 'webgpu');
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const MWRENDER = ['openmw', 'apps', 'openmw', 'mwrender'], CATEGORIES = ['openmw', 'components', 'settings', 'categories'];
const opts = [join(DIR, 'keycheck.mjs'), join(ROOT, 'play', 'index.html'), join(ROOT, ...MWRENDER, 'water.cpp'), join(ROOT, 'fsroot', 'resources', 'shaders')].every((p) => existsSync(p))
  ? {} : { skip: 'wasm-build/, openmw/, play/ or fsroot/ is not part of the server image' };
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (f: string): Promise<Any> => import(join(DIR, f));
const input = async () => {
  const m = await load('permutations.mjs');
  return { html: read('play', 'index.html'), config: JSON.parse(read('wasm-build', 'webgpu', 'keycheck.json')), perms: m.permutations() as Any[], sets: m.GLOBAL_DEFINE_SETS as Any[] };
};
/** `text` with one place changed: a pattern that finds nothing would prove nothing. */
const swap = (text: string, from: string, to: string) => { assert.equal(text.split(from).length, 2, from); return text.replace(from, () => to); };

test('OT3-1189: every start of the page, and every ?switch on every tier, asks only for baked shaders, or keycheck.json says where not', opts, async () => {
  const k = await load('keycheck.mjs'), r = k.checkAll();
  const text = k.report(r);
  assert.equal(text, '', `\n${text}\n(node wasm-build/webgpu/keycheck.mjs --all)`);
  assert.ok(r.starts > 500, `${r.starts} starts`);
});

test('OT3-1189: a setting that players have by default and nobody bakes is found, and so is a switch with the wrong name', opts, async () => {
  const { checkStarts } = await load('pagestarts.mjs'), all = await input();
  const run = (o: Any) => checkStarts({ ...all, ...o }), has = (list: string[], re: RegExp) => assert.ok(list.some((x) => re.test(x)), `${re}: ${list.slice(0, 3).join(' / ') || 'nothing found'}`);
  // The low tier's thin rain (OT3-2503) without its water: water has no nearest shader, so every low start is on WebGL2.
  const wet = run({ perms: all.perms.filter((p) => !(/^water/.test(p[0]) && p[1].rainRippleDetail === '1')) }).problems;
  has(wet, /^a start without a switch \(low, card\): water 512 realistic refraction, rain detail 1 is not baked for shadows 0, pbr 0, dither 1$/);
  assert.ok(wet.every((x: string) => /\(low, /.test(x)), 'the others have no thin rain');
  // Two defaults of the page, and one of the engine that the page does not write.
  has(run({ html: swap(all.html, "location.search)||[])[1] || '32')", "location.search)||[])[1] || '16')") }).problems, /^a start without a switch \(high, card\): no baked set of global defines has maxLights=16$/);
  has(run({ html: swap(all.html, "'sky blending = true\\n'", "'sky blending = false\\n'") }).problems, /has skyBlending=0$/);
  has(run({ defaultsText: read('openmw', 'files', 'settings-default.cfg').replace('\nweather light = true\n', '\nweather light = false\n') }).problems, /has weatherLight=0$/);
  // Only a list of the server's switches leads there: PBR off with the HDR scene on.
  has(run({ sets: all.sets.filter((g) => !(g.shadow_texture_unit_list === '0,1' && g.pbrLite === '0' && g.sceneDither === '0')) }).problems, /^a start without a switch \(high, card, pbr off\): no baked set of global defines has /);
  // The names in keycheck.json.
  const { config } = all, { dither, ...baked } = config.switches.baked, { 'hdr=1': hdr, ...partly } = config.partly;
  assert.ok(dither && hdr.low === 'water');
  const s = run({ config: { ...config, switches: { ...config.switches, baked, neutral: [...config.switches.neutral, 'dither'] }, partly: { ...partly, 'foam=1': { mid: 'water' } } } }).switches;
  has(s, /^\?dither=0 is called neutral, but it changes a shader define on low$/);
  has(s, /^\?hdr=1 on low: water 512 realistic refraction, rain detail 1 is not baked .* partly says nothing, it is 'water'\)$/);
  has(s, /^keycheck\.json partly: \?foam=1 on mid is baked now \(remove it\)$/);
});

test('OT3-1189: the check knows every setting and every define the engine\'s own lines read', opts, async () => {
  const p = await load('pagestarts.mjs'), src = readFileSync(join(DIR, 'pagestarts.mjs'), 'utf8');
  const rm = read(...MWRENDER, 'renderingmanager.cpp'), water = read(...MWRENDER, 'water.cpp'), shadow = read('openmw', 'components', 'sceneutil', 'shadow.cpp');
  const part = (s: string, from: string, to: string) => { const a = s.indexOf(from), b = s.indexOf(to, a); assert.ok(a >= 0 && b > a, `${from} .. ${to}`); return s.slice(a, b); };
  const globals = part(rm, 'globalDefines = Shader::getDefaultDefines();', '.setGlobalDefines(globalDefines);');
  const surface = part(water, 'void Water::createShaderWaterStateSet(', 'getProgram("water", defineMap)') + part(water, 'bool Water::reflectionIsSkyOnly()', '\n    }');
  const shadows = part(shadow, 'ShadowManager::getShadowDefines(', '\n    }');
  const names = (cat: string, f: string) => new Map([...read(...CATEGORIES, `${f}.hpp`).matchAll(/\b(m\w+)\{\s*mIndex,\s*"([^"]+)",\s*"([^"]+)"/g)].map((m) => [`${cat}.${m[1]}`, `${m[2]}/${m[3]}`]));
  const used = new Set([...(globals + surface).matchAll(/Settings::(\w+)\(\)\.(m\w+)/g)].map((m) => `${m[1]}.${m[2]}`));
  for (const m of shadows.matchAll(/settings\.(m\w+)/g)) used.add(`shadows.${m[1]}`);
  const all = new Map([...names('shaders', 'shaders'), ...names('fog', 'fog'), ...names('water', 'water'), ...names('groundcover', 'groundcover'), ...names('shadows', 'shadows')]);
  const unknown = [...used].filter((u) => !all.has(u) || !src.includes(`'${all.get(u)}'`)).map((u) => all.get(u) ?? u);
  assert.ok(used.size >= 20, `${used.size} settings read`);
  assert.deepEqual(unknown, [], 'settings the defines depend on: add them to pagestarts.mjs');
  const defines = new Set([...globals.matchAll(/globalDefines\["(\w+)"\]/g), ...shadows.matchAll(/definesWithShadows\["(\w+)"\]/g)].map((m) => m[1]!));
  const known = new Set([...Object.keys(p.globalDefines(new Map())), 'useGLES', 'perspectiveShadowMaps']); // no setting changes these two
  assert.deepEqual([...defines].filter((d) => !known.has(d)), [], 'defines: add them to pagestarts.mjs globalDefines');
  // What an Options control can write of these is pinned on WebGPU, or every value of it is baked.
  const pins = new Set([...read('openmw', 'apps', 'openmw', 'mwgui', 'webgpupins.hpp').matchAll(/\{ "([^"]+)", "([^"]+)" \}/g)].map((m) => `${m[1]}/${m[2]}`));
  const layout = read('openmw', 'files', 'data', 'mygui', 'openmw_settings_window.layout');
  const shown = [...layout.matchAll(/key="SettingCategory" value="([^"]+)"\/>\s*<UserString key="SettingName" value="([^"]+)"/g)].map((m) => `${m[1]}/${m[2]}`);
  assert.ok(shown.length > 20);
  assert.deepEqual(shown.filter((s) => src.includes(`'${s}'`) && !pins.has(s)), ['Water/shader', 'Water/refraction']); // off: water of its own, and waterRefraction 0
});

test('OT3-1189: the bake checks first, ends on what players would meet and leaves no old list behind', opts, async () => {
  const k = await load('keycheck.mjs');
  const ok = { missing: [], stale: [], problems: [], impossible: [], switches: [] };
  assert.deepEqual([ok, { ...ok, switches: ['x'], stale: ['x'] }, { ...ok, missing: [{}] }, { ...ok, problems: ['x'] }].map(k.stopsBake), [false, false, true, true]);
  const main = readFileSync(join(DIR, 'permutations.mjs'), 'utf8').split('async function main(argv) {')[1] ?? '';
  srcMatch(main, /if \(!await mayBake\(outPath, \{ warn: process\.env\.OMW_KEYCHECK === 'warn' \}\)\) return 1;\s*const x = expandAll\(\);/);
  srcMatch(read('deploy', 'build-prod.sh'), /run node "\$REPO\/wasm-build\/webgpu\/permutations\.mjs"\s*run node "\$REPO\/wasm-build\/webgpu\/wgsl-bake\.mjs"/);
});

test('OT3-1189: a gap and a check that breaks both end the bake with a reason, take the old list away, and go on under warn', opts, async (t) => {
  const { mayBake } = await load('permutations.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'keycheck-')), old = join(dir, 'corpus.host.json');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const said: string[] = [];
  t.mock.method(console, 'error', (s: string) => { said.push(s); });
  const check = (checkAll: () => unknown) => async () => ({ checkAll, report: () => '', stopsBake: (r: Any) => r.gap });
  const cases: [string, () => Promise<unknown>, RegExp | null][] = [
    ['good', check(() => ({ gap: false })), null],
    ['gap', check(() => ({ gap: true })), /shaders this list lacks/],
    ['breaks', check(() => { throw new TypeError('screen.orientation is undefined'); }), /check itself broke[^]*screen\.orientation is undefined/],
    ['does not load', async () => { throw new Error('no such module'); }, /check itself broke[^]*no such module/],
  ];
  for (const [name, from, reason] of cases) for (const warn of [false, true]) {
    writeFileSync(old, '{}');
    said.length = 0;
    const goesOn = !reason || warn;
    assert.equal(await mayBake(old, { warn, load: from }), goesOn, `${name}, warn ${warn}`);
    assert.equal(existsSync(old), goesOn, `${name}, warn ${warn}: the old list`);
    if (reason) assert.match(said.join('\n'), reason, name); else assert.deepEqual(said, [], name);
  }
});

test('OT3-1189: a scenario on the low tier is told which switches start the page again on WebGL2 there', opts, async () => {
  const { offBake } = await import(join(ROOT, 'wasm-build', 'mp-scenarios', '_bakeswitch.mjs')) as Any;
  assert.deepEqual(offBake('&tier=low&hdr=1&pbr=0&dither=0'), ['hdr=1', 'dither=0']);
  assert.deepEqual(offBake('&tier=mid&hdr=1&dither=0'), []);
  assert.deepEqual(offBake('&ripplemap=512&shadowmaps=1'), ['ripplemap=512'], 'no generated maps with one shadow map, but the page stays');
  assert.deepEqual(offBake('&tier=low&ripplemap=512'), []);
});
