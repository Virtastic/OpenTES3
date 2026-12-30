// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1865: every player's page held 49 MB of WebGPU shader text. The bake now packs it (each different line once,
// about 7 MB), the link ships the pack alone, and the bridge puts a module together when it is asked for. Here: what
// comes out of the pack is what went in, read by the packer's own reader and by the engine's; a damaged pack never
// gives another text; the link and the bridge use the pack. (Every byte of a pack changed: wg_shaderpack_test.cpp.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch, srcNoMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'webgpu');
const LINK = join(ROOT, 'wasm-build', 'link-openmw.sh');
const opts = existsSync(join(DIR, 'wgpu_scene.cpp')) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const CXX = process.env.CXX || 'c++';
const cxx = opts.skip ? opts : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };
const packer = async () => import(join(DIR, 'wgsl-pack.mjs'));
const read = (p: string) => readFileSync(join(DIR, p), 'utf8');

/** Made-up modules: shared functions, lines repeated in one file, empty lines, empty files, no last newline. */
function corpus(): Map<string, Buffer> {
  const f = new Map<string, Buffer>();
  const part = (n: number) => `fn part${n}() {\n${Array.from({ length: 9 }, (_, i) => `let v${i % 4} = f(${n}, ${i % 3});`).join('\n')}\n}\n`;
  for (let i = 0; i < 60; i++) {
    const h = (i * 7919).toString(16).padStart(16, '0');
    f.set(`${h}.frag.wgsl`, Buffer.from(`// own ${i}\n${part(i % 11)}${part(i % 7)}${part(i % 11)}`));
    f.set(`${h}.frag.wgsl.reflect`, Buffer.from(`omw-wgsl-reflect 1\nstage fragment\nentry main\nuniform 0 0 ${i % 5} vec4 0 x\n`));
  }
  f.set('aa.vert.wgsl', Buffer.from('fn a() {\n}\n}\n\n\nno newline at the end'));
  f.set('aa.vert.wgsl.reflect', Buffer.alloc(0));
  f.set('aa.vert.clip.wgsl', Buffer.from('\n'));
  f.set('aa.vert.clip.wgsl.reflect', Buffer.from('\n\n\n'));
  f.set('bb.vert.wgsl', Buffer.from('one line'));
  f.set('bytes.vert.wgsl', Buffer.from(Array.from({ length: 1024 }, (_, i) => i & 255)));
  f.set('twin.vert.wgsl', f.get('aa.vert.wgsl')!);
  return f;
}
/** The first difference, not two whole corpora. */
function sameFiles(got: (name: string) => Buffer | null | undefined, want: Map<string, Buffer>, when: string) {
  for (const [name, b] of want) {
    const g = got(name);
    assert.ok(g, `${when}: ${name} is missing`);
    assert.ok(g.equals(b), `${when}: ${name} is not what went in (${g.length} bytes, ${b.length} expected)`);
  }
}

test('OT3-1865: every module comes back from the pack byte for byte, and equal lines are kept once', opts, async () => {
  const p = await packer(), files = corpus();
  const pack: Buffer = p.packModules(files);
  const back: Map<string, Buffer | null> = p.unpackModules(pack);
  assert.equal(back.size, files.size);
  sameFiles((n) => back.get(n), files, 'unpacked');
  const raw = [...files.values()].reduce((n, b) => n + b.length, 0);
  assert.ok(pack.length < raw / 2, `${pack.length} bytes for ${raw}`);
  assert.equal(pack.toString('latin1').split('fn part3() {').length, 2, 'a line stands in it once');
  assert.ok(p.packModules([...files].reverse()).equals(pack), 'the order of the files does not matter');
  assert.throws(() => p.packModules([['a.wgsl', Buffer.alloc(0)], ['a.wgsl', Buffer.alloc(0)]]), /two modules/);
  assert.throws(() => p.packModules([['a\nb.wgsl', Buffer.alloc(0)]]), /cannot be called/);
});

test('OT3-1865: a real bake comes back whole too, at a fifth of its size or less', opts, async (t) => {
  const out = join(DIR, 'wgsl', 'out');
  if (!existsSync(join(out, 'manifest.json'))) return t.skip('no local WGSL bake (wasm-build/webgpu/wgsl/out is gitignored)');
  const p = await packer();
  const files = new Map(readdirSync(out).filter((f) => /\.wgsl(\.reflect)?$/.test(f)).map((f) => [f, readFileSync(join(out, f))] as [string, Buffer]));
  const pack: Buffer = p.packModules(files), back: Map<string, Buffer | null> = p.unpackModules(pack);
  sameFiles((n) => back.get(n), files, 'unpacked');
  const raw = [...files.values()].reduce((n, b) => n + b.length, 0);
  assert.ok(pack.length < raw / 5, `${pack.length} bytes for ${raw}`);
});

test('OT3-1865: the engine reads the packer\'s pack: the same bytes, or nothing', cxx, async () => {
  const p = await packer(), files = corpus(), dir = tmpDir('omw-packcat-');
  try {
    const exe = join(dir, 'packcat'), at = join(dir, 'modules.pack'), got = join(dir, 'got');
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-o', exe, join(DIR, 'test', 'packcat.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 3000));
    const cat = (pack: Buffer, names: string[]) => {
      rmSync(got, { recursive: true, force: true }); mkdirSync(got);
      writeFileSync(at, pack);
      const r = spawnSync(exe, [at, got], { input: names.map((n) => `${n}\n`).join(''), encoding: 'utf8', timeout: 60_000 });
      return { status: r.status, said: r.stdout.trimEnd().split('\n') };
    };
    const names = [...files.keys()], good: Buffer = p.packModules(files);
    const r = cat(good, [...names, 'aa.frag.wgsl', 'templates/compatibility/gui.frag.wgsl']);
    assert.equal(r.status, 0);
    assert.deepEqual(r.said.slice(-2), ['absent', 'absent']);
    assert.equal(r.said.slice(0, -2).findIndex((s) => s !== 'ok'), -1);
    sameFiles((n) => readFileSync(join(got, n)), files, 'the engine');

    // One letter of one line: the modules that use it are damaged, both readers agree, and the rest is untouched.
    const bad = Buffer.from(good);
    bad.writeUInt8('X'.charCodeAt(0), bad.indexOf('fn part3() {') + 3);
    const back: Map<string, Buffer | null> = p.unpackModules(bad), d = cat(bad, names);
    assert.equal(d.status, 0);
    const uses = names.filter((n) => files.get(n)!.includes('fn part3() {'));
    assert.ok(uses.length > 0 && uses.length < names.length);
    assert.deepEqual(names.filter((_, i) => d.said[i] === 'damaged'), uses);
    assert.deepEqual(names.filter((n) => back.get(n) === null), uses);
    assert.deepEqual(uses.filter((n) => existsSync(join(got, n))), [], 'a damaged text is not handed out');

    // Cut short, or no pack at all: refused as a whole.
    for (const cut of [good.subarray(0, good.length - 1), good.subarray(0, good.length >> 1), Buffer.alloc(0), Buffer.from('<!doctype html>')]) {
      const c = cat(cut, names);
      assert.equal(c.status, 3, `${cut.length} bytes were taken for a pack`);
      srcMatch(c.said[0]!, /^refused: /);
      assert.throws(() => p.unpackModules(cut), /shader pack: /);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('OT3-1865: the bake writes the pack with the two files the bridge reads beside it', opts, async () => {
  const p = await packer(), dir = tmpDir('omw-writepack-');
  try {
    const out = join(dir, 'out'), pack = join(dir, 'pack');
    mkdirSync(out);
    const files = corpus();
    for (const [n, b] of files) writeFileSync(join(out, n), b);
    writeFileSync(join(out, 'manifest.json'), '{}');
    writeFileSync(join(out, 'fallback.idx'), '0\taa\tkey\n');
    writeFileSync(join(out, 'content.hash'), '0123456789abcdef\n');
    const r = p.writePack(out, pack);
    assert.equal(r.modules, files.size);
    assert.deepEqual(readdirSync(pack).sort(), ['content.hash', 'fallback.idx', 'modules.pack']);
    assert.equal(readFileSync(join(pack, 'modules.pack')).length, r.bytes);
    for (const f of ['content.hash', 'fallback.idx']) assert.ok(readFileSync(join(pack, f)).equals(readFileSync(join(out, f))), f);
    p.clearPack(pack);
    assert.deepEqual(readdirSync(pack), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const bake = read('wgsl-bake.mjs');
  srcMatch(bake, /clearPack\(packDir\);[\s\S]*await bake\(corpus, tools, outDir\);[\s\S]*'content\.hash'\)[\s\S]*writePack\(outDir, packDir\);/);
});

test('OT3-1865: the link ships the pack and not the 49 MB; an output without its own pack stops the build', opts, () => {
  const link = readFileSync(LINK, 'utf8');
  const from = link.indexOf('  if [ -d "$ROOT/wasm-build/webgpu/wgsl/out" ]'), to = link.indexOf('  WEBGPU_LINK=(--use-port', from);
  assert.ok(from > 0 && to > from, 'the WGSL part of link-openmw.sh is not where it was');
  const dir = tmpDir('omw-linkpack-');
  try {
    const wgsl = join(dir, 'wasm-build', 'webgpu', 'wgsl');
    const run = () => {
      const r = spawnSync('bash', ['-c', `set -euo pipefail\nROOT='${dir}'\n${link.slice(from, to)}\nprintf '%s\\n' \${WGSL_PRELOAD[@]+"\${WGSL_PRELOAD[@]}"}`], { encoding: 'utf8' });
      return { status: r.status, out: r.stdout, err: r.stderr };
    };
    const put = (d: string, files: Record<string, string>) => { mkdirSync(join(wgsl, d), { recursive: true }); for (const [n, t] of Object.entries(files)) writeFileSync(join(wgsl, d, n), t); };
    put('templates', {});
    let r = run(); // no shader bake at all: said, as before
    assert.equal(r.status, 0, r.err);
    srcMatch(r.out, /no wasm-build\/webgpu\/wgsl\/pack: /);
    put('out', { 'content.hash': 'new\n' });
    r = run();
    assert.equal(r.status, 1, 'an output of an older bake, with no pack');
    srcMatch(r.err, /FATAL: .*wgsl\/pack/);
    put('pack', { 'content.hash': 'old\n', 'modules.pack': 'x' });
    assert.equal(run().status, 1, 'the pack of another bake');
    put('pack', { 'content.hash': 'new\n', 'modules.pack': '' });
    assert.equal(run().status, 1, 'an empty pack');
    put('pack', { 'modules.pack': 'x' });
    r = run();
    assert.equal(r.status, 0, r.err);
    assert.deepEqual(r.out.trimEnd().split('\n').filter((l) => l.includes('@')),
      [`${wgsl}/pack@/resources/shaders/wgsl`, `${wgsl}/templates@/resources/shaders/wgsl/templates`]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('OT3-1865: the bridge asks the pack for every module and sidecar, and lets the page\'s copy go', opts, () => {
  const s = read('wgpu_scene.cpp');
  srcMatch(s, /if \(!readShader\(rel, code\)\)\s*return nullptr;/);
  srcMatch(s, /if \(!readShader\(rel \+ "\.reflect", reflect\) \|\| !parseReflection\(/);
  srcMatch(s, /if \(!mImpl->readShader\(rel, code\) \|\| !mImpl->readShader\(rel \+ "\.reflect", reflect\) \|\| !parseReflection\(/);
  assert.deepEqual([...s.matchAll(/[^\w]readFile\((wgslRoot[^,]*),/g)].map((m) => m[1]), ['wgslRoot + "/content.hash"', 'wgslRoot + "/" + rel', 'wgslRoot + "/fallback.idx"']);
  srcMatch(s, /else if \(root == kWgslRoot\)\s*std::remove\(path\.c_str\(\)\);/);
  srcMatch(s, /r == Read::Ok \|\| \(r == Read::Absent && readFile\(/); // a damaged one ends as a missing file does
  srcNoMatch(read('wg_shaderpack.hpp'), /#include <emscripten|webgpu\.h>/);
});
