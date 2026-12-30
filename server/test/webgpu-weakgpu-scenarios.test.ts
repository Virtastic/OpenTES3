// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The halves of s1999 (a weak GPU stays on WebGPU) and s2000 (kept draws without shadows, a missing shader, a
// freed texture) that need no browser: a run costs an engine bake. The page scripts run against small stand-ins
// of the browser's own classes; the verdicts get a good log and the log of each defect; every line and number
// they judge by is looked up in the engine's or the page's source. Skips without wasm-build/ or play/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const opts = existsSync(join(DIR, '_abrun.mjs')) && existsSync(join(ROOT, 'play', 'index.html')) ? {} : { skip: 'wasm-build/ or play/ is not part of the server image' };
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const weakGpu = async (): Promise<Any> => import(join(DIR, 's1999-weak-gpu-stays-on-webgpu.mjs'));
const near = async (): Promise<Any> => import(join(DIR, 's2000-webgpu-near-shader-kept-draws.mjs'));
const storage = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k) };
};
/** The page's own function `name`, by itself. */
function pageFn(name: string): string {
  const page = read('play', 'index.html');
  const at = page.indexOf(`function ${name}(`);
  assert.ok(at >= 0, `${name} is gone from play/index.html`);
  let depth = 0;
  for (let i = page.indexOf('{', at); i < page.length; i++) {
    if (page[i] === '{') depth++;
    else if (page[i] === '}' && --depth === 0) return page.slice(at, i + 1);
  }
  throw new Error(`no end of ${name}`);
}

test('s1999: its script takes clip control away, caps the buffers, and the page still offers clip control', opts, async () => {
  const s = await weakGpu();
  class WebGL2RenderingContext {
    getExtension(n: string): unknown { return { name: n }; }
    getSupportedExtensions(): string[] { return ['EXT_clip_control', 'EXT_color_buffer_float']; }
  }
  class GPUSupportedLimits { get maxBufferSize(): number { return 1 << 30; } }
  class GPUDevice { limits = new GPUSupportedLimits(); createBuffer(d: Any): Any { return d; } }
  class Navigator {}
  let seen: ((ms: Any[]) => void) | null = null;
  class MutationObserver { constructor(f: (ms: Any[]) => void) { seen = f; } observe(): void { /* the test calls it */ } }
  const box: Any = { WebGL2RenderingContext, GPUSupportedLimits, GPUDevice, Navigator, MutationObserver, document: {}, sessionStorage: storage({ [s.KILLED_FLAG]: '1' }), localStorage: storage(), Date };
  box.window = box;
  runInNewContext(`${s.WEAK_GPU}\n${pageFn('omwGlWithClipControl')}\n${pageFn('omwBootPending')}\n${pageFn('omwStartMemorySizes')}
    var OMW_MEM_MB = 1536, OMW_MEM_MIN_MB = 512; var OMW_BOOT_PENDING_MS = 900000;`, box);

  const log = (id: string, ...t: string[]) => seen!([{ target: { id }, addedNodes: t.map((textContent) => ({ textContent })) }]);
  log('log', '[renderer] boot-pending: x\n', '[boot] memory start=512MB\n', 'other\n');
  log('chat', '[gpu] typed by a player');
  assert.deepEqual([...box.__omwWeak.page], ['[renderer] boot-pending: x', '[boot] memory start=512MB']);
  assert.equal(box.omwStartMemorySizes((new Navigator() as Any).deviceMemory, 32, '')[0], 512, 'OT3-1820: a small machine');

  const gl = new WebGL2RenderingContext();
  assert.equal(gl.getExtension('EXT_clip_control'), null);
  assert.deepEqual([...gl.getSupportedExtensions()], ['EXT_color_buffer_float']);
  assert.ok(gl.getExtension('EXT_color_buffer_float'));
  assert.ok(box.omwGlWithClipControl(gl).getExtension('EXT_clip_control').clipControlEXT, 'OT3-1835: the engine gets one that does nothing');
  assert.equal(box.__omwWeak.clipControlAsked, 2);

  const dev = new GPUDevice();
  assert.equal(dev.limits.maxBufferSize, s.BUFFER_CAP);
  assert.equal(dev.createBuffer({ size: s.BUFFER_CAP, usage: 32 }).usage, 32);
  assert.deepEqual([box.__omwWeak.tooBig.length, dev.createBuffer({ size: s.BUFFER_CAP + 4, usage: 32, label: 'omw-vertex-arena' }).usage], [0, 0]);
  assert.deepEqual([...box.__omwWeak.tooBig], [`omw-vertex-arena ${s.BUFFER_CAP + 4}`]);

  // The mark it writes is one the page takes for a killed tab, once.
  assert.equal(box.omwBootPending(box.localStorage.getItem(s.PENDING_KEY), Date.now(), 'this-tab'), 1);
  assert.equal(box.sessionStorage.getItem(s.KILLED_FLAG), null);
  // 24 MiB is past what the vertex arena starts with, and under what it doubles to.
  srcMatch(read('wasm-build', 'webgpu', 'wgpu_scene.cpp'), /"omw-vertex-arena", 16u << 20, 256u << 20/);
});

test('s1999: each defect fails its verdict, and the lines are the ones the page and the engine write', opts, async () => {
  const s = await weakGpu();
  const good = { chosen: 'webgpu', fellBack: false }, weak = { clipControlAsked: 1, tooBig: [] as string[] };
  const mem = { usedMb: 410, heapMb: 640 }, start = '[boot] memory start=512MB';
  const oom = '[gpu] rt-oom target=Shadow bytes=134217728 -> rung R2 (shadow maps halved)';
  const killed = ['[gpu] rt start at R2 (shadow maps halved), kept from an earlier session',
    '[renderer] boot-pending: the last WebGPU start on this browser ended without a word (tab killed or hung): starting at R4'];
  assert.deepEqual([s.bootProblems(good, [oom, start], weak, mem), s.stepDownProblems([oom]), s.killedProblems(killed)], [[], [], []]);
  assert.equal(s.bootProblems({ chosen: 'webgl2', fellBack: true }, [start], weak, mem).length, 1);
  assert.equal(s.bootProblems(good, [start, '[gpu] wgsl miss: compatibility/objects.vert a5414b3fb592423d'], weak, mem).length, 1); // OT3-1835 before
  assert.equal(s.bootProblems(good, [start], { ...weak, tooBig: ['omw-vertex-arena 33554432'] }, mem).length, 1); // OT3-1821 before
  assert.equal(s.bootProblems(good, ['[boot] memory start=1536MB'], weak, mem).length, 1); // OT3-1820 before
  assert.equal(s.bootProblems(good, [start], weak, { usedMb: 17592186044415, heapMb: 640 }).length, 1); // OT3-1819 before
  assert.equal(s.bootProblems(good, [start], weak, { heapMb: 640 }).length, 1);
  assert.equal(s.stepDownProblems([]).length, 1); // OT3-1822 before
  assert.equal(s.stepDownProblems([oom, oom, oom, oom]).length, 1);
  assert.equal(s.killedProblems([]).length, 2); // OT3-1732 before
  const page = read('play', 'index.html');
  srcMatch(page, /'\[gpu\] rt-oom target=' \+ target \+ ' bytes='/);
  srcMatch(page, /append\('\[boot\] memory start=' \+ r\.mb \+ 'MB'/);
  srcMatch(page, /'rung R' \+ omwRtRung\(rt\.mask\)/);
  srcMatch(page, /\[renderer\] boot-pending: the last WebGPU start on this browser ended without a word \(tab killed or hung\): starting at R'/);
  srcMatch(page, /'\[gpu\] rt start at R' \+ omwRtRung\(mask\) \+ ' \('/);
  assert.ok(page.includes(`'${s.PENDING_KEY}'`));
  srcMatch(read('wasm-build', 'webgpu', 'wg_rtguard.cpp'), /rtoomtest=\(\[A-Za-z\]\+\)/);
});

test('s2000: only shaders that nothing else needs are taken out, and the index forgets them', opts, async () => {
  const s = await near();
  const key = (t: string, n: number, more = '') => `compatibility/objects.${t}|diffuseMap=1|normalMap=${n}|parallax=0${more}`;
  const idx = [['0', 'aa', key('vert', 0)], ['0', 'bb', key('frag', 0)], ['0', 'cc', key('vert', 1)], ['0', 'dd', key('frag', 1)],
    ['1', 'cc', key('vert', 1)], ['0', 'ee', key('frag', 1, '|x=1')], ['0', 'ee', key('frag', 0, '|x=1')],
    ['0', 'ff', 'compatibility/terrain.frag|normalMap=1|parallax=0']].map((r) => r.join('\t') + '\n').join('');
  const cut = s.withoutNormalMaps(idx);
  assert.deepEqual(cut.drop, ['cc', 'dd']);
  assert.deepEqual(cut.index.split('\n').filter(Boolean).map((l: string) => l.split('\t')[1]), ['aa', 'bb', 'ee', 'ee', 'ff']);
  // The real keys spell it the same way.
  const real = join(ROOT, 'wasm-build', 'webgpu', 'wgsl', 'out', 'fallback.idx');
  if (existsSync(real)) assert.ok(s.withoutNormalMaps(readFileSync(real, 'utf8')).drop.length > 10);

  // In the page: nothing without the flag; with it, once the runtime is up, the files and the index change.
  const { packModules, unpackModules } = await import(join(ROOT, 'wasm-build', 'webgpu', 'wgsl-pack.mjs'));
  const modules = ['aa.vert.wgsl', 'cc.vert.wgsl', 'cc.vert.wgsl.reflect', 'cc.vert.clip.wgsl', 'dd.frag.wgsl', 'ff.frag.wgsl'];
  const files = new Map<string, string | Uint8Array>([['fallback.idx', idx], ['modules.pack', new Uint8Array(packModules(modules.map((n) => [n, Buffer.from(n)])))]]);
  const left = () => { const p: Map<string, Buffer | null> = unpackModules(Buffer.from(files.get('modules.pack') as Uint8Array)); return modules.filter((n) => p.get(n)?.toString() === n); };
  const name = (p: string) => p.slice(s.WGSL_DIR.length + 1);
  let tick: (() => void) | null = null;
  const box: Any = { sessionStorage: storage(), setInterval: (f: () => void) => { tick = f; return 1; }, clearInterval: () => { tick = null; }, Module: {},
    FS: { readFile: (p: string) => files.get(name(p)), writeFile: (p: string, t: string | Uint8Array) => files.set(name(p), t) } };
  box.window = box;
  runInNewContext(s.DROP_SCRIPT, box);
  assert.equal(tick, null);
  box.sessionStorage.setItem(s.DROP_FLAG, '1');
  runInNewContext(s.DROP_SCRIPT, box);
  tick!();
  assert.equal(left().length, 6, 'waits for the engine to have its files');
  box.Module.__omwRuntimeUp = true;
  tick!();
  assert.deepEqual({ ...box.__omwDropped }, { dropped: 2, files: 4, error: '' });
  assert.deepEqual(left(), ['aa.vert.wgsl', 'ff.frag.wgsl'], 'the pack is whole, and has these no more');
  assert.equal(files.get('fallback.idx'), cut.index);
  srcMatch(read('wasm-build', 'link-openmw.sh'), /dst=\/resources\/shaders\/wgsl;/);
  srcMatch(read('wasm-build', 'webgpu', 'wgsl-bake.mjs'), /`\$\{s\}\\t\$\{h\}\\t\$\{k\}`/);
});

test('s2000: each defect fails its verdict, and the lines and counters are the engine\'s', opts, async () => {
  const s = await near();
  assert.equal(s.keepVerdict({ leaves: 639, keptDraws: 560, keepRecords: 12 }).ok, true);
  assert.equal(s.keepVerdict({ leaves: 639, keptDraws: 0, keepRecords: 0 }).ok, false); // OT3-1874, live
  assert.equal(s.keepVerdict({ leaves: 639, keptDraws: 440, keepRecords: 168 }).ok, false); // OT3-1875, live records
  assert.equal(s.keepVerdict({ leaves: 639, keptDraws: 105, keepRecords: 0 }).ok, false); // OT3-1875, live kept
  assert.equal(s.keepVerdict({ leaves: 0, keptDraws: 0, keepRecords: 0 }).ok, false);
  assert.equal(s.keepVerdict(null).ok, false);
  const good = { all: ['[gpu] wgsl fallback: compatibility/objects.frag 0123456789abcdef -> fedcba9876543210 (x)'], dropped: { dropped: 9, files: 27, error: '' },
    health: { missTextures: 0, skippedDraws: 0, texSkipped: 0 }, unref: { images: 40, mb: 30, reloads: 1 } };
  assert.deepEqual(s.wholeProblems(good), []);
  assert.equal(s.wholeProblems({ ...good, all: [] }).length, 1);
  assert.equal(s.wholeProblems({ ...good, all: [...good.all, '[gpu] wgsl miss: compatibility/objects.frag 0123456789abcdef'] }).length, 1); // OT3-1801 before
  assert.equal(s.wholeProblems({ ...good, health: { ...good.health, missTextures: 3 } }).length, 1); // OT3-1653: a hole
  assert.equal(s.wholeProblems({ ...good, unref: null }).length, 1); // OT3-1653: does nothing
  assert.equal(s.wholeProblems({ ...good, dropped: null }).length, 1);
  const scene = read('wasm-build', 'webgpu', 'wgpu_scene.cpp'), bridge = read('wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp');
  srcMatch(scene, /"\[gpu\] wgsl fallback: " \+ std::string\(f\.templateName\) \+ " " \+ std::string\(f\.hash16\) \+ " -> "/);
  for (const k of ['leaves', 'keptDraws', 'keepRecords', 'missTextures', 'skippedDraws', 'texSkipped']) srcMatch(scene, new RegExp(`[{ ]${k}: \\$\\d`), k);
  srcMatch(bridge, /globalThis\.__omwUnref = \(\{ images: \$0/);
  srcMatch(read('play', 'index.html'), /wgunref=1\(\?:&\|\$\)/);
});
