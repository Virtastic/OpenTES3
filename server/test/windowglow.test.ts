// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1245: which street windows shine and when (server/tools/window-glow.mjs), on made-up streets; the C++ of the same rules
// (openmw/components/sceneutil/windowglow.hpp) gives the same hours; the tracked list is what the retail files give.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { srcMatch } from './srcassert';
import { glslCut, runGlsl } from './glslhost';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const TOOL = join(ROOT, 'server', 'tools', 'window-glow.mjs');
const YAML = join(ROOT, 'openmw', 'files', 'data', 'windows', 'windowglow.yaml');
const tool = existsSync(TOOL) && existsSync(join(ROOT, 'server', 'tools', 'mesh-cost.mjs')) ? {} : { skip: 'no server/tools' };
const DATA = [process.env['OMW_MWDATA'], join(ROOT, 'play', 'mwdata')].find((d) => d && existsSync(join(d, 'Morrowind.bsa')) && existsSync(join(d, 'Bloodmoon.esm')));
const gxx = !('skip' in tool) && existsSync(join(ROOT, 'openmw', 'components')) && spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0
  ? {} : { skip: 'no openmw/ or no host g++' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = async (): Promise<Any> => import(TOOL);

/** A street with one window per house: [house, what is inside, distance to the door]. */
const street = (houses: [string, Any[], number?][], scripts: string[] = []): Any => {
  const refs = new Map<string, Any>(), rooms = new Map<string, Any>();
  houses.forEach(([name, inside, far], i) => {
    const x = i * 10_000;
    refs.set(`d${i}`, { id: 'door', to: name, pos: [x, 0, 0, 0, 0, 0], scale: 1 });
    refs.set(`w${i}`, { id: `win${i}`, pos: [x + (far ?? 150), 0, 0, 0, 0, 0], scale: 1 });
    rooms.set(name, { refs: new Map(inside.map((r, k) => [k, r])) });
  });
  const objects = new Map<string, Any>([['door', { type: 'DOOR', path: 'meshes\\d\\door.nif' }], ['anna', { type: 'NPC_', path: '' }], ['body', { type: 'NPC_', path: '', dead: true }]]);
  houses.forEach((_, i) => objects.set(`win${i}`, { type: 'STAT', path: 'meshes\\x\\ex_common_window_03.nif' }));
  return { objects, scripts, streets: new Map([['0,0', { name: 'Town', inside: false, refs }]]), rooms };
};
const glass = (path: string): Any[] => (path.includes('stronghold') ? [{ file: 'tx_win_weather00' }] : path.includes('window') ? [{ file: 'tx_window_diamond_01' }] : []);

test('who is at home: people, or a bed and a name; not the dead, not a vacant house, not a ruin', tool, async () => {
  const { survey } = await lib();
  const anna = { id: 'anna' }, bed = { id: 'active_com_bed_01' };
  const why = Object.fromEntries(survey(street([
    ['Town, Inn', [anna]], ["Town, Bo's House", [bed]], ['Town, Loft', [bed, { id: 'cup', owner: 'bo' }]], ['Town, Shed', [{ id: 'cup', owner: 'bo' }]], ['Town, Attic', [bed]],
    ['Town, Tomb', [{ id: 'body' }, { id: 'rat' }]], ['Town, Vacant Manor', [anna]], ['An Abandoned Shack', [bed]], ['Town, Hall: Upstairs', []], ['Town, Hall', [anna]],
  ]), glass).map((w: Any) => [w.house, w.why]));
  const dark = 'nobody lives there';
  assert.deepEqual(why, { 'town, inn': null, "town, bo's house": null, 'town, loft': null, 'town, shed': dark, 'town, attic': dark, 'town, tomb': dark, 'town, vacant manor': dark,
    'an abandoned shack': dark, 'town, hall': null });
  const far = survey(street([['Town, Inn', [anna], 4000]]), glass);
  assert.equal(far[0].why, 'no house near');
  const ruin = street([['Town, Keep', [anna]]]); ruin.objects.get('win0').path = 'meshes\\x\\ex_stronghold_window00.nif';
  assert.equal(survey(ruin, glass)[0].why, 'a ruin');
});

test('the hours: by house, place and hour alone; not all at once; an inn late, a shack early', tool, async () => {
  const { hours, litAt, openLate, keyOf } = await lib();
  const homes = Array.from({ length: 200 }, (_, i) => hours(`town, house ${i}`, `${i},0,0`, 100));
  assert.ok(homes.every((h) => h && h[0] >= 18.2 && h[0] <= 20 && h[1] >= 21.5 && h[1] <= 24.3), 'lit between dusk and 20:00, out by 00:20');
  assert.deepEqual(hours('town, house 7', '7,0,0', 100), homes[7], 'nothing but the arguments counts');
  const lit = (h: number): number => homes.filter((x) => litAt(x, h) > 0).length;
  assert.equal(lit(12), 0); assert.equal(lit(5), 0); assert.equal(lit(21), 200);
  for (const h of [18.8, 19.3]) assert.ok(lit(h) > 10 && lit(h) < 190, `${h}: ${lit(h)}`);
  for (const h of [22.3, 23.1]) assert.ok(lit(h) > 10 && lit(h) < 190, `${h}: ${lit(h)}`);
  assert.ok(hours('town, the inn', '0,0,0', 100)[1] >= 24);
  for (const n of ["town, bo's tradehouse", 'town, guild of mages', 'x manor', "caldera, shenk's shovel"]) assert.ok(openLate(n), n);
  for (const n of ['x manor, slave shack', "town, dwinn's house", 'town, hallvard']) assert.ok(!openLate(n), n);
  const back = Array.from({ length: 400 }, (_, i) => hours('town, big manor', `${i},0,0`, 500)).filter((h) => !h).length;
  assert.ok(back > 60 && back < 140, `about a quarter of the far rooms are not used: ${back} of 400`);
  assert.equal(keyOf([1.5, -1.5, 0.49]), '2,-1,0');
  const w = [19, 25.5];
  assert.deepEqual([18.99, 19.025, 20, 0, 1.4, 1.475, 1.6].map((h) => Math.round(litAt(w, h) * 10) / 10), [0, 0.5, 1, 1, 1, 0.5, 0], 'past midnight, and three minutes to light a lamp');
  assert.equal(litAt(null, 21), 0);
});

test('the engine header gives the same hours as the tool', gxx, async () => {
  const { hours, litAt, openLate, keyOf } = await lib();
  const names = ["balmora, caius cosades' house", 'pelagiad, halfway tavern', 'x manor, slave shack', "town, dwinn's house", 'vivec, st. olms waistworks', 'town, größe'];
  const rows = names.flatMap((n) => [[1.5, -1.5, 0.5], [-18750.25, 12000.75, 420], [8191.9, -0.4, -88.5]].flatMap((p) => [120, 700].map((far) => ({ n, p, far }))));
  const dir = tmpDir('windowglow-'), exe = join(dir, 't');
  writeFileSync(join(dir, 't.cpp'), `#include <components/sceneutil/windowglow.hpp>
#include <cstdio>
#include <iostream>
int main() { using namespace SceneUtil::WindowGlow; std::string n; float x, y, z, far;
  while (std::getline(std::cin, n) && std::cin >> x >> y >> z >> far) { std::cin.ignore();
    const auto lit = hours(n, keyOf(x, y, z), far, openLate(n));
    if (!lit) { std::puts("dark"); continue; }
    std::printf("%.6f %.6f", lit->mFrom, lit->mTo); for (double h : { 12.0, 19.0, 21.0, 23.0, 0.5, 2.0 }) std::printf(" %.3f", litAt(*lit, h)); std::puts(""); } }`);
  execFileSync('g++', ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', '-I', join(ROOT, 'openmw'), join(dir, 't.cpp'), '-o', exe], { stdio: ['ignore', 'pipe', 'pipe'] });
  const out = execFileSync(exe, [], { input: rows.map((r) => `${r.n}\n${r.p.join(' ')} ${r.far}\n`).join(''), encoding: 'utf8' }).trim().split('\n');
  assert.equal(out.length, rows.length);
  rows.forEach((r, i) => {
    const lit = hours(r.n, keyOf(r.p), r.far), want = lit ? [lit[0].toFixed(6), lit[1].toFixed(6), ...[12, 19, 21, 23, 0.5, 2].map((h) => litAt(lit, h).toFixed(3))].join(' ') : 'dark';
    assert.equal(out[i], want, `${r.n} ${r.p} ${r.far} (late: ${openLate(r.n)})`);
  });
  assert.ok(out.includes('dark') && out.some((l) => l !== 'dark'));
});

test('the tracked list is what the tool makes of the retail files, and holds no places', !DATA || 'skip' in tool || !existsSync(YAML) ? { skip: 'no retail data (OMW_MWDATA or play/mwdata)' } : { timeout: 600_000 }, async () => {
  const { fromFiles, toYaml, litAt } = await lib();
  const windows = fromFiles(DATA);
  const text = readFileSync(YAML, 'utf8');
  assert.equal(toYaml(windows) === text, true, 'stale: node tools/window-glow.mjs --data-dir <Data Files> --write');
  assert.ok(text.length < 2500 && !/\bat:|-?\d{4,}\.?\d*,/.test(text.replace(/^#.*$/gm, '')), 'names and textures only');
  const of = (re: RegExp): Any[] => windows.filter((w: Any) => re.test(w.house) || re.test(w.place));
  for (const n of [/^hlormaren/i, /^kogoruhn/i, /^morvayn manor/, /vacant manor/]) assert.ok(of(n).length && of(n).every((w: Any) => !w.lit), `${n} is dark`);
  for (const n of [/halfway tavern/, /^balmora, council club/, /indrele rathryon/]) assert.ok(of(n).some((w: Any) => litAt(w.lit, 21) === 1), `${n} is lit at 21:00`);
  assert.equal(windows.filter((w: Any) => litAt(w.lit, 12) || litAt(w.lit, 5)).length, 0);
});

// ---- what draws it (?windowlight=1): apps/openmw/mwrender/windowlights.cpp, objectpaging.cpp, objects.cpp, objects.frag ----

test('every window of the retail files gets from the engine\'s rules, with the doors the engine finds, what the tool gives it', !DATA || 'skip' in gxx ? { skip: 'no retail data or no host g++' } : { timeout: 600_000 }, async () => {
  const { fromFiles, readWorld } = await lib();
  const windows = fromFiles(DATA), { streets } = readWorld(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(DATA!, f)));
  // Outside: the doors that stand in the records of the cells within 2,200 units and of the window's own (ObjectPaging::addDoorsAround).
  // In Mournhold: the doors of the loaded cell that lead indoors (Objects, lightWindows).
  const doorsOf = (cell: Any): string[] => [...(cell?.refs.values() ?? [])].filter((r: Any) => r.pos && r.to && !(cell.inside && streets.get(r.to)?.inside)).map((r: Any) => `${r.pos.slice(0, 3).join(' ')} ${r.to}`);
  const at = (p: number[]): string => p.join(' '), home = new Map<string, string>();
  for (const [key, cell] of streets) for (const r of cell.refs.values()) if (r.pos) home.set(`${cell.inside ? key : ''}|${r.id}|${at(r.pos)}`, key);
  const input = windows.map((w: Any) => {
    const own = home.get(`${w.where}|${w.id}|${at(w.pos)}`)!, cells = new Set([own]), g = (v: number): number => Math.floor(v / 8192);
    if (!w.where) for (let x = g(w.pos[0] - 2200); x <= g(w.pos[0] + 2200); x++) for (let y = g(w.pos[1] - 2200); y <= g(w.pos[1] + 2200); y++) cells.add(`${x},${y}`);
    const doors = [...cells].flatMap((k) => doorsOf(streets.get(k)));
    return `${at(w.pos.slice(0, 3))} ${doors.length}\n${doors.map((d) => `${d}\n`).join('')}`;
  }).join('');
  const list = (key: string): string[] => [...readFileSync(YAML, 'utf8').split(`\n${key}:\n`)[1]!.matchAll(/^ {2}- "(.*)"$|^(\w+):/gm)].reduce<{ on: boolean; out: string[] }>((a, m) => (m[2] ? { ...a, on: false } : a.on ? { on: true, out: [...a.out, m[1]!] } : a), { on: true, out: [] }).out;
  assert.equal(list('empty').length, 5); assert.equal(list('late').length, 4);
  const dir = tmpDir('windowdoors-'), exe = join(dir, 't'), names = (l: string[]): string => l.map((n) => JSON.stringify(n)).join(', ');
  writeFileSync(join(dir, 't.cpp'), `#include <components/sceneutil/windowglow.hpp>
#include <cstdio>
#include <iostream>
#include <set>
int main() { using namespace SceneUtil::WindowGlow; const std::set<std::string> empty{ ${names(list('empty'))} }, late{ ${names(list('late'))} }; float x, y, z; std::size_t n;
  while (std::cin >> x >> y >> z >> n) { std::vector<Door> doors(n); for (Door& d : doors) { std::cin >> d.mX >> d.mY >> d.mZ; std::cin.ignore(); std::getline(std::cin, d.mTo); }
    const Door* door = nearestDoor(doors, x, y, z); const std::string house = door ? houseOf(door->mTo) : "";
    if (!door || empty.contains(house)) { std::printf("%s|dark\\n", house.c_str()); continue; }
    const auto lit = hours(house, keyOf(x, y, z), farFrom(*door, x, y, z), openLate(house) || late.contains(house));
    if (lit) std::printf("%s|%.4f %.4f\\n", house.c_str(), lit->mFrom, lit->mTo); else std::printf("%s|dark\\n", house.c_str()); } }`);
  execFileSync('g++', ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', '-I', join(ROOT, 'openmw'), join(dir, 't.cpp'), '-o', exe], { stdio: ['ignore', 'pipe', 'pipe'] });
  const out = execFileSync(exe, [], { input, encoding: 'utf8' }).trim().split('\n');
  assert.equal(out.length, windows.length);
  windows.forEach((w: Any, i: number) => {
    const want = w.lit ? w.lit.map((h: number) => h.toFixed(4)).join(' ') : 'dark';
    if (w.why !== 'a ruin') assert.equal(out[i], `${w.house}|${want}`, `${w.place}: ${w.id} at ${at(w.pos)}`); // a ruin's texture has no glow in the list
  });
});

const TREES = [['openmw', 'files', 'shaders'], ['fsroot', 'resources', 'shaders']], src = (...p: string[]): string => readFileSync(join(ROOT, ...p), 'utf8');
const engine = existsSync(join(ROOT, 'openmw')) ? {} : { skip: 'openmw/ is not part of the server image' };

test('the pane\'s own picture decides where the light comes through: warm, leading dark, holes of the reed bright, never above white', gxx, async () => {
  const { PANES } = await lib(), num = (v: number): string => `${v.toFixed(6)}f`;
  const light = (tree: string[], pane: Any, colour: number[], lit = 1): number[] => runGlsl(
    `${glslCut(src(...tree, 'compatibility', 'objects.frag'), 'vec3 lampBehind(', 'lampBehind')}`.replace(/^/, 'vec3 windowGlow = vec3(0.0);\n'),
    `windowGlow = vec3(${[pane.glow * lit, pane.floor, pane.gain].map(num)}); vec3 c = lampBehind(vec3(${colour.map(num)})); printf("%.6f %.6f %.6f\\n", c.x, c.y, c.z);`)[0]!.split(' ').map(Number);
  const of = (texture: string): Any => PANES.find((p: Any) => p.texture === texture);
  assert.equal(glslCut(src(...TREES[0]!, 'compatibility', 'objects.frag'), 'vec3 lampBehind(', 'lampBehind'), glslCut(src(...TREES[1]!, 'compatibility', 'objects.frag'), 'vec3 lampBehind(', 'lampBehind'));
  const [amber, leaded, reed] = ['tx_glass_amber_02', 'tx_window_diamond_01', 'tx_shack_screen'].map(of), tree = TREES[0]!;
  const black = light(tree, amber, [0.05, 0.04, 0.02]);
  assert.ok(black[0]! > 0.15 && black[0]! > black[1]! && black[1]! > black[2]! && black[2]! > 0, `amber glass, painted nearly black, glows warm: ${black}`);
  assert.deepEqual(light(tree, leaded, [0.06, 0.06, 0.06]), [0, 0, 0], 'leading stays dark');
  assert.ok(light(tree, leaded, [0.45, 0.45, 0.4])[0]! > 0.3, 'its glass does not');
  assert.ok(light(tree, reed, [0.02, 0.02, 0.02])[0]! > 0.15, 'a hole of the weave');
  assert.deepEqual(light(tree, reed, [0.5, 0.45, 0.35]), [0, 0, 0], 'the reed itself');
  for (const p of PANES.filter((q: Any) => q.glow)) for (const v of [0, 0.3, 1]) assert.ok(light(tree, p, [v, v, v]).every((c) => c >= 0 && c <= 0.7), `${p.texture} at ${v}: a lamp, no neon`);
  assert.deepEqual(light(tree, amber, [1, 1, 1], 0), [0, 0, 0], 'the lamp is out');
});

test('off, nothing of it is there; on, both ways a window is drawn get it, before the fog', engine, () => {
  srcMatch(src('openmw', 'files', 'settings-default.cfg'), /\nweb window light = false\n/);
  srcMatch(src('openmw', 'apps', 'openmw', 'engine.cpp'), /if \(Settings::shaders\(\)\.mWebWindowLight\)\s*\{\s*MWRender::WindowLights::load\(\*mVFS\);[^]*mWorkQueue = new SceneUtil::WorkQueue/, 'read before a loading thread exists');
  for (const tree of TREES) {
    const f = src(...tree, 'compatibility', 'objects.frag');
    srcMatch(f, /vec3 windowLight = windowGlow\.x > 0\.0 \? lampBehind\(gl_FragData\[0\]\.xyz\) : vec3\(0\.0\);\s*gl_FragData\[0\]\.xyz \*= selfGrainScale\(/, 'by the texture as it was sampled');
    const add = f.indexOf('gl_FragData[0].xyz += windowLight;');
    assert.ok(add > f.indexOf('* lighting + specular;') && add < f.indexOf('applyFogAtPos(gl_FragData[0]'), 'on the lit colour, and the fog dims it');
  }
  const mw = (f: string): string => src('openmw', 'apps', 'openmw', 'mwrender', f), paging = mw('objectpaging.cpp');
  srcMatch(paging, /copyop\.copy\(cnode, trans\);\s*copyop\.mNodePath\.pop_back\(\);\s*if \(!pair\.second\.mWindowModel\.empty\(\)\)\s*\{\s*addDoorsAround\([^;]*;\s*windowLights->light\(\*trans,/);
  assert.ok(paging.indexOf('addDoors(refs, doors);') < paging.indexOf('getRefTracker().mBlacklist;'), 'a door that was moved is still its house\'s');
  // A pane packed into a texture atlas has no file name left to be known by: it stays out, or its window never shines.
  srcMatch(src('openmw', 'apps', 'openmw', 'engine.cpp'), /setAtlasKeeps\(\[lights\]\(std::string_view texture, std::string_view model\) \{\s*return lights->isPane\(texture, model\);/);
  srcMatch(src('openmw', 'components', 'resource', 'scenemanager.cpp'), /return \(mAtlasKeeps && mAtlasKeeps\(image\.getFileName\(\), path\.value\(\)\)\)\s*\|\| hasNamesakeMaps\(/);
  srcMatch(mw('objects.cpp'), /isQuasiExterior\(\)[^]*lights->light\(\*node, mesh,/);
  srcMatch(mw('renderingmanager.cpp'), /lights->update\(world->getTimeManager\(\)->getSkyTimeStamp\(\)\.getHour\(\)\);/);
  srcMatch(mw('renderingmanager.cpp'), /new osg::Uniform\("windowGlow", osg::Vec3f\(\)\)/);
  srcMatch(src('openmw', 'files', 'data', 'CMakeLists.txt'), /\n {4}windows\/windowglow\.yaml\n/);
  const link = join(ROOT, 'wasm-build', 'link-openmw.sh');
  if (existsSync(link)) srcMatch(readFileSync(link, 'utf8'), /\ncp "\$ROOT\/openmw\/files\/data\/windows\/windowglow\.yaml" "\$ROOT\/fsroot\/resources\/vfs\/windows\/windowglow\.yaml"\n/, 'the browser\'s data has the list');
});

const PACK = DATA && join(DATA, '..', 'moddata', 'openmw-web-assets.bsa');
test('the asset pack\'s houses have a pane the list knows on every window that shines, and the glass of its shared pictures is a part of each', !PACK || !existsSync(PACK) ? { skip: 'no asset pack' } : {}, async () => {
  const { fromFiles, drawnTextures, PANES } = await lib();
  const { openArchives, parseNif } = await import(pathToFileURL(join(import.meta.dirname, '..', 'tools', 'mesh-cost.mjs')).href);
  const paths = [...new Set<string>(fromFiles(DATA).filter((w: Any) => w.lit).map((w: Any) => String(w.path).toLowerCase()))], vfs = openArchives([PACK]);
  let shared = 0;
  try {
    for (const path of paths) {
      const file = vfs.read(path); if (!file) continue; // the game's own model stays
      let glass = 0, rest = 0;
      for (const { file: picture, data } of drawnTextures(parseNif(file))) {
        const pane = PANES.find((p: Any) => p.glow && p.texture === picture && (!p.only || path.includes(p.only)));
        if (!pane) continue;
        if (!pane.area) { glass++; continue; }
        const [u0, v0, u1, v1] = pane.area, tris = data.tris as ArrayLike<number>; assert.ok(tris?.length, `${path}: triangles`);
        for (let i = 0; i + 2 < tris.length; i += 3) [0, 1, 2].every((k) => { const u = data.uvs[2 * tris[i + k]!], v = data.uvs[2 * tris[i + k]! + 1]; return u >= u0 && u <= u1 && v >= v0 && v <= v1; }) ? glass++ : rest++;
        shared++; assert.ok(rest > glass, `${path}: ${glass} triangles of glass, ${rest} of wall: walls do not shine`);
      }
      assert.ok(glass > 0, `${path}: the pack's model has no pane the list knows: its window stays dark (Caldera, Pelagiad, 28 December)`);
    }
  } finally { vfs.close(); }
  assert.ok(shared >= 10, `${shared} models with glass in a shared picture`);
});

test('of a shared picture only the triangles painted with the glass get the lamp', engine, () => {
  const cpp = src('openmw', 'apps', 'openmw', 'mwrender', 'windowlights.cpp');
  srcMatch(cpp, /if \(!pane->mArea \|\| !Split\(shape, \*pane->mArea\)\.mGlass\.empty\(\)\)\s*mFound\.push_back/, 'a wall alone is no pane');
  srcMatch(cpp, /lampGroup->addChild\(with\(shape, split\.mGlass\)\);\s*if \(!split\.mRest\.empty\(\)\)\s*found\.mParent->addChild\(with\(shape, split\.mRest\)\);/);
  srcMatch(cpp, /return corner < at->size\(\) && area\.holds\(/);
});
