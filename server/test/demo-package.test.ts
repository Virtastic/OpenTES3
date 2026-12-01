// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1072: the free ?nomw demo is its own preload package, out of openmw.data.
//
// openmw.data preloaded the whole of fsroot/, demo included (fsroot/gamedata, 144 MB of 205 MB;
// 18.5 MB of its 33.5 MB brotli), and it lives in the versioned e/<hash>/ dir: every online
// player downloaded the demo on the first visit and again after every release, and never read
// it. Now:
//   - link-openmw.sh preloads fsroot/ minus gamedata* into openmw.data and calls package-demo.sh,
//     which writes openmw-demo.{data,js} with emscripten's own file_packager;
//   - version-engine.sh puts the demo at demo/<its own hash>/ and stamps __DEMO_VERSION__;
//   - play/index.html loads openmw-demo.js only on ?nomw, before openmw.js, and
//     Module.locateFile sends openmw-demo.data to demo/<hash>/;
//   - the Dockerfile, make_br.sh, run-harness.sh and the gates carry the two files.
// The Caddy and client-routes cache rules are in caddy-immutable / client-routes tests, the
// served-package gate in sp-gate.test.ts.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const PKG = join(ROOT, 'wasm-build', 'package-demo.sh');
const VER = join(ROOT, 'wasm-build', 'version-engine.sh');
const INDEX = join(ROOT, 'play', 'index.html');
const wasmOpts = existsSync(join(ROOT, 'wasm-build', 'link-openmw.sh')) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const pageOpts = existsSync(INDEX) ? {} : { skip: 'play/ is not part of the server image' };

// --- package-demo.sh ------------------------------------------------------------------------

/** A repo-shaped tree (fsroot with the demo and engine files) and a stub file_packager that
 *  records its argv and cwd and writes what the real one would: the .data and a loader naming
 *  each preloaded file as "/gamedata/<rel>". */
function packFixture(opt: { demo?: boolean; leak?: boolean } = {}) {
  const root = tmpDir('demo-pkg-');
  mkdirSync(join(root, 'fsroot', 'resources'), { recursive: true });
  writeFileSync(join(root, 'fsroot', 'resources', 'x.lua'), 'engine');
  mkdirSync(join(root, 'fsroot', 'gamedata'), { recursive: true });
  if (opt.demo !== false) {
    mkdirSync(join(root, 'fsroot', 'gamedata', 'meshes'));
    writeFileSync(join(root, 'fsroot', 'gamedata', 'Land.esp'), 'demo esp');
    writeFileSync(join(root, 'fsroot', 'gamedata', 'meshes', 'a.nif'), 'demo nif');
  }
  const out = join(root, 'build'); mkdirSync(out);
  const log = join(root, 'packager.log');
  const stub = join(root, 'fake-packager.sh');
  writeFileSync(stub, `#!/bin/bash
{ echo "cwd=$PWD"; for a in "$@"; do echo "arg=$a"; done; } > ${JSON.stringify(log)}
target="$1"; shift
js=""; src=""
while [ $# -gt 0 ]; do
  case "$1" in
    --preload) src="\${2%@*}"; shift ;;
    --js-output=*) js="\${1#--js-output=}" ;;
  esac
  shift
done
: > "$target"
{ echo "var Module = typeof Module != 'undefined' ? Module : {};"
  (cd "$src" && find . -type f | sort) | while read -r f; do cat "$src/$f" >> "$target"; echo "{\\"filename\\": \\"/gamedata/\${f#./}\\"}"; done
  ${opt.leak ? 'echo \'{"filename": "/resources/x.lua"}\'' : 'true'}
} > "$js"
`);
  chmodSync(stub, 0o755);
  return { root, out, log, stub };
}

function pack(f: ReturnType<typeof packFixture>, env: Record<string, string> = {}) {
  return spawnSync('bash', [PKG], { encoding: 'utf8', env: { ...process.env, ROOT: f.root, OUT: f.out, FILE_PACKAGER: f.stub, ...env } });
}

test('package-demo.sh: openmw-demo.{data,js} from fsroot/gamedata only, at /gamedata, through file_packager', wasmOpts, () => {
  const f = packFixture();
  const r = pack(f);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const log = readFileSync(f.log, 'utf8').split('\n');
  assert.ok(log.includes(`cwd=${f.out}`), 'run from the build dir, so the package is named by its basename');
  const args = log.filter((l) => l.startsWith('arg=')).map((l) => l.slice(4));
  assert.deepEqual(args, ['openmw-demo.data', '--preload', `${f.root}/fsroot/gamedata@/gamedata`, '--js-output=openmw-demo.js', '--no-node', '--quiet']);
  const js = readFileSync(join(f.out, 'openmw-demo.js'), 'utf8');
  assert.match(js, /"\/gamedata\/Land\.esp"/);
  assert.match(js, /"\/gamedata\/meshes\/a\.nif"/);
  assert.doesNotMatch(js, /resources/);
  assert.ok(readFileSync(join(f.out, 'openmw-demo.data'), 'utf8').includes('demo esp'));
});

test('package-demo.sh: an empty demo is fatal for an image build, a warning (and no package) otherwise', wasmOpts, () => {
  const f = packFixture({ demo: false });
  const req = pack(f, { OMW_DEMO_REQUIRED: '1' });
  assert.equal(req.status, 1);
  assert.match(req.stderr, /FATAL: .*fsroot\/gamedata is missing or empty/);
  const opt = pack(f);
  assert.equal(opt.status, 0);
  assert.match(opt.stderr, /WARN: .*no openmw-demo package/);
  assert.equal(existsSync(join(f.out, 'openmw-demo.data')) || existsSync(join(f.out, 'openmw-demo.js')), false);
  assert.equal(existsSync(f.log), false, 'the packager is not run on an empty demo');
});

test('package-demo.sh: a loader that names engine files is refused (the split must hold both ways)', wasmOpts, () => {
  const r = pack(packFixture({ leak: true }));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /carries engine files/);
});

// --- link-openmw.sh ---------------------------------------------------------------------------

test('link-openmw.sh: openmw.data is fsroot minus gamedata*, then the demo package; the split is checked on the output', wasmOpts, () => {
  const s = read('wasm-build', 'link-openmw.sh');
  const preload = s.match(/--preload-file "\$ROOT\/fsroot@\/"[^\n]*/g) ?? [];
  assert.equal(preload.length, 1, 'one fsroot preload');
  assert.match(preload[0]!, / --exclude-file "\$ROOT\/fsroot\/gamedata\*"( |$)/);
  const link = s.indexOf('--preload-file "$ROOT/fsroot@/"');
  const guard = s.indexOf("if grep -q '/gamedata' openmw.js; then");
  const demo = s.indexOf('bash "$ROOT/wasm-build/package-demo.sh"');
  assert.ok(link > 0 && guard > link && demo > guard, 'link, then the /gamedata guard, then the demo package');
  for (const fn of ['FS_createPath', 'FS_createDataFile', 'addRunDependency', 'removeRunDependency']) {
    assert.ok(s.includes(fn), `the loader's ${fn} is checked as exported`);
  }
  // The exclude glob, judged the way file_packager judges it (fnmatch on the walked path): the demo
  // dir and any gamedata.<x> copy (the gitignored retail gamedata.old-retail-DONOTSHIP) are out,
  // everything else in fsroot stays.
  const py = spawnSync('python3', ['-I', '-c', `
import fnmatch, sys
pat = "/build/fsroot/gamedata*"
for p, want in (("/build/fsroot/gamedata", True), ("/build/fsroot/gamedata.old-retail-DONOTSHIP", True),
                ("/build/fsroot/resources", False), ("/build/fsroot/icu", False), ("/build/fsroot/openmw.cfg", False)):
    if fnmatch.fnmatch(p, pat) != want: sys.exit("%s: %s" % (p, not want))
`], { encoding: 'utf8' });
  if (py.error) return; // no python3 here: the static half above still ran
  assert.equal(py.status, 0, py.stderr);
});

// --- version-engine.sh ------------------------------------------------------------------------

function playTree(demo: string | null) {
  const play = tmpDir('demo-ver-');
  for (const f of ['openmw.js', 'openmw.wasm', 'openmw.data', 'openmw.js.br', 'openmw.wasm.br', 'openmw.data.br', 'streamfs.js']) writeFileSync(join(play, f), `engine ${f}`);
  if (demo !== null) for (const f of ['openmw-demo.js', 'openmw-demo.data', 'openmw-demo.js.br', 'openmw-demo.data.br']) writeFileSync(join(play, f), `${demo} ${f}`);
  writeFileSync(join(play, 'index.html'), 'var __ENGINE_VER = "__ENGINE_VERSION__";\nvar __DEMO_VER = "__DEMO_VERSION__";\n<script src="streamfs.js"></script>\n');
  return play;
}
function version(play: string) {
  const r = spawnSync('sh', [VER], { encoding: 'utf8', env: { ...process.env, PLAY: play } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const html = readFileSync(join(play, 'index.html'), 'utf8');
  return { r, html, engine: /__ENGINE_VER = "([^"]*)"/.exec(html)![1]!, demo: /__DEMO_VER = "([^"]*)"/.exec(html)![1]! };
}

test('version-engine.sh: the demo goes to demo/<its own hash>/ and the page is stamped with it', wasmOpts, () => {
  const play = playTree('v1');
  const v = version(play);
  assert.match(v.demo, /^[0-9a-f]{12}$/);
  assert.deepEqual(readdirSync(join(play, 'demo', v.demo)).sort(), ['openmw-demo.data', 'openmw-demo.data.br', 'openmw-demo.js', 'openmw-demo.js.br']);
  assert.deepEqual(readdirSync(join(play, 'e', v.engine)).sort(), ['openmw.data', 'openmw.data.br', 'openmw.js', 'openmw.js.br', 'openmw.wasm', 'openmw.wasm.br', 'streamfs.js']);
  assert.ok(!readdirSync(play).some((f) => f.startsWith('openmw')), 'nothing left at the root (the CDN purge lists root files)');
  assert.match(v.html, new RegExp(`src="e/${v.engine}/streamfs\\.js"`));
});

test('version-engine.sh: the demo hash and the engine hash are independent', wasmOpts, () => {
  const a = version(playTree('v1'));
  const b = version(playTree('v2'));
  assert.equal(a.engine, b.engine, 'a demo change does not move the engine (nor the pin)');
  assert.notEqual(a.demo, b.demo, 'a demo change is a new demo URL (immutable caching stays safe)');
});

test('version-engine.sh: no demo package leaves the page unstamped for it and the engine versioned', wasmOpts, () => {
  const play = playTree(null);
  const v = version(play);
  assert.equal(v.demo, '__DEMO_VERSION__');
  assert.match(v.engine, /^[0-9a-f]{12}$/);
  assert.match(v.r.stderr, /no openmw-demo/);
  assert.equal(existsSync(join(play, 'demo')), false);
});

// --- the builds that carry it -----------------------------------------------------------------

test('Dockerfile, make_br.sh, run-harness.sh: the demo package is built, compressed, shipped and staged', wasmOpts, () => {
  const d = read('Dockerfile');
  assert.match(d, /OMW_DEMO_REQUIRED=1 bash wasm-build\/link-openmw\.sh/);
  assert.match(d, /cp "\$BUILD_DIR"\/openmw-demo\.js "\$BUILD_DIR"\/openmw-demo\.data play\//);
  assert.match(d, /COPY --from=builder \/build\/play\/openmw-demo\.js \/build\/play\/openmw-demo\.js\.br \/build\/play\/openmw-demo\.data \/build\/play\/openmw-demo\.data\.br \/srv\//);
  assert.ok(d.indexOf('openmw-demo.data.br /srv/') < d.indexOf('sh /tmp/version-engine.sh'), 'in /srv before version-engine.sh moves it');
  const br = read('wasm-build', 'make_br.sh');
  assert.match(br, /"\$ROOT"\/play\/openmw-demo\.js "\$ROOT"\/play\/openmw-demo\.data/);
  assert.match(br, /openmw-demo\.js\|openmw-demo\.data\) q="\$ENGINE_Q"/);
  const h = read('ci', 'jenkins', 'run-harness.sh');
  assert.match(h, /ls \/srv\/demo/);
  assert.match(h, /for f in openmw-demo\.js openmw-demo\.data openmw-demo\.js\.br openmw-demo\.data\.br; do\n\s*docker cp "\$cid:\/srv\/demo\/\$dhash\/\$f"/);
  assert.match(read('.dockerignore'), /^play\/openmw-demo\.\*$/m, 'the staged demo stays out of the build context');
  assert.match(read('deploy', 'lib', 'verify-images.sh'), /grep -q "\/gamedata" "\$d\/openmw\.js"/, 'a prod image with the demo back in openmw.data is refused');
});

test('the CDN purge needs no demo entry: it lists root files and /ui only, and the demo is content-addressed', wasmOpts, () => {
  const s = read('deploy', 'lib', 'cdn-purge.sh');
  assert.match(s, /find \. -maxdepth 1 -type f; find \.\/ui -type f;/);
});

// --- play/index.html ------------------------------------------------------------------------

const html = existsSync(INDEX) ? readFileSync(INDEX, 'utf8') : '';
/** The inline <script> that appends openmw.js. */
function loaderScript(): string {
  const at = html.indexOf('// Load the version-stamped engine loader from the versioned dir');
  assert.ok(at > 0, 'engine loader script present');
  const end = html.indexOf('</script>', at);
  return html.slice(at, end);
}
type El = { tag: string; src: string; onload: null | (() => void); onerror: null | (() => void) };
function bootPage(demoBoot: boolean, selectRenderer?: () => unknown) {
  const appended: El[] = []; const fatal: string[] = [];
  const ctx: Record<string, unknown> = {
    __ENGINE_DIR: 'e/aaaaaaaaaaaa/', __DEMO_DIR: 'demo/bbbbbbbbbbbb/',
    document: { createElement: (tag: string): El => ({ tag, src: '', onload: null, onerror: null }), body: { appendChild: (e: El) => { appended.push(e); } } },
    fatalOverlay: (t: string) => { fatal.push(t); },
    Promise,
  };
  ctx['window'] = ctx;
  ctx['__omwDemoBoot'] = demoBoot;
  if (selectRenderer) ctx['omwSelectRenderer'] = selectRenderer;
  vm.runInNewContext(loaderScript(), ctx);
  return { appended, fatal };
}
const tick = () => new Promise((r) => setImmediate(r));

test('index.html: an online or retail boot requests no demo bytes', pageOpts, async () => {
  const b = bootPage(false);
  await tick();
  assert.deepEqual(b.appended.map((e) => e.src), ['e/aaaaaaaaaaaa/openmw.js']);
});

test('index.html: a ?nomw boot loads openmw-demo.js first, and openmw.js only once it has run', pageOpts, async () => {
  const b = bootPage(true);
  await tick();
  assert.deepEqual(b.appended.map((e) => e.src), ['demo/bbbbbbbbbbbb/openmw-demo.js'], 'the engine waits for the demo loader');
  b.appended[0]!.onload!();
  await tick();
  assert.deepEqual(b.appended.map((e) => e.src), ['demo/bbbbbbbbbbbb/openmw-demo.js', 'e/aaaaaaaaaaaa/openmw.js']);
  assert.deepEqual(b.fatal, []);
});

test('index.html: a ?nomw boot behind the WebGPU probe still waits for both', pageOpts, async () => {
  let release!: () => void;
  const b = bootPage(true, () => new Promise<void>((r) => { release = r; }));
  b.appended[0]!.onload!();
  await tick();
  assert.equal(b.appended.length, 1, 'the renderer has not been chosen yet');
  release();
  await tick();
  assert.equal(b.appended[1]?.src, 'e/aaaaaaaaaaaa/openmw.js');
});

test('index.html: a demo package that will not load says so and never starts the engine', pageOpts, async () => {
  const b = bootPage(true);
  b.appended[0]!.onerror!();
  await tick(); await tick();
  assert.deepEqual(b.fatal, ['The free demo failed to load']);
  assert.equal(b.appended.length, 1, 'no openmw.js: the engine would boot without /gamedata');
});

test('index.html: locateFile sends the demo package to demo/<hash>/ and the engine to e/<hash>/; ?nomw alone is a demo boot', pageOpts, () => {
  const lf = /locateFile: (function\(path\)\{[^\n]*\}),\n/.exec(html);
  assert.ok(lf, 'locateFile present');
  const locate = vm.runInNewContext(`(${lf[1]})`, { __ENGINE_DIR: 'e/aaaaaaaaaaaa/', __DEMO_DIR: 'demo/bbbbbbbbbbbb/' }) as (p: string) => string;
  assert.equal(locate('openmw.data'), 'e/aaaaaaaaaaaa/openmw.data');
  assert.equal(locate('openmw.wasm'), 'e/aaaaaaaaaaaa/openmw.wasm');
  assert.equal(locate('openmw-demo.data'), 'demo/bbbbbbbbbbbb/openmw-demo.data');
  // The stamp and its unstamped fallback, as the engine's own.
  assert.match(html, /var __DEMO_VER = "__DEMO_VERSION__";\n\s*var __DEMO_DIR = \(__DEMO_VER\.charAt\(0\) === "_"\) \? "" : \("demo\/" \+ __DEMO_VER \+ "\/"\);/);
  const db = /window\.__omwDemoBoot = ([^;\n]+);/.exec(html);
  assert.ok(db);
  const isDemo = (search: string) => vm.runInNewContext(db[1]!, { location: { search } }) as boolean;
  assert.equal(isDemo('?nomw'), true);
  assert.equal(isDemo('?nomw&safe=1'), true);
  assert.equal(isDemo(''), false);
  assert.equal(isDemo('?src=local'), false);
  assert.equal(isDemo('?mp=1'), false);
  // The same test every other ?nomw branch of the page (and spsaves.js sourceOf) uses.
  assert.ok(html.includes('if (/[?&]nomw\\b/.test(location.search)) ENV.OPENMW_EXAMPLE_SUITE'));
});
