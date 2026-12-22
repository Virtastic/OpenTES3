// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1094: openmw.data carried the ICU data twice. link-openmw.sh stages fsroot/icudt68l.dat (the
// gitignored build input) into fsroot/icu/icudt68l.dat and then preloaded the whole of fsroot/,
// so the manifest held /icudt68l.dat AND /icu/icudt68l.dat, 28,566,176 bytes each. The engine
// reads /icu only (openmw/apps/openmw/main.cpp u_setDataDirectory("/icu") under __EMSCRIPTEN__),
// and the copies sit 28 MB apart, past brotli's window: ~7.1 MB brotli for nothing, on every
// online first visit and every release.
//
// The post-link guards of link-openmw.sh run here against fake openmw.js manifests, in both the
// minified and the plain form emscripten writes; they also hold OT3-1072's /gamedata guard.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const LINK = join(ROOT, 'wasm-build', 'link-openmw.sh');
const opts = existsSync(LINK) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const link = existsSync(LINK) ? readFileSync(LINK, 'utf8') : '';

/** The guard block: from the "split, checked" comment to the demo package call (exclusive). */
function guards(): string {
  const a = link.indexOf('# The split, checked on what was built');
  const b = link.indexOf('OUT="$BUILD" ROOT="$ROOT"', a);
  assert.ok(a > 0 && b > a, 'guard block present');
  return link.slice(a, b);
}

const EXPORTS = 'Module["FS_createPath"]=FS_createPath;Module["FS_createDataFile"]=FS_createDataFile;'
  + 'Module["addRunDependency"]=addRunDependency;Module["removeRunDependency"]=removeRunDependency;'
  // OT3-1502, OT3-1506: the marks of the audio and GL glue overrides the same guard block looks for
  + 'var omwPlaying,omwIbo0;';
function runGuards(files: string[], plain = false) {
  const dir = tmpDir('icu-once-');
  const manifest = files.map((f) => plain ? `{"filename": "${f}", "start": 0, "end": 1}` : `{filename:"${f}",start:0,end:1}`).join(',');
  writeFileSync(join(dir, 'openmw.js'), `${EXPORTS}loadPackage({files:[${manifest}]});`);
  return spawnSync('bash', ['-c', `set -euo pipefail\n${guards()}\necho GUARDS-PASSED`], { cwd: dir, encoding: 'utf8' });
}

const CORE = ['/openmw.cfg', '/resources/vfs/scripts/mp/player.lua', '/icu/icudt68l.dat'];

test('link-openmw.sh leaves the staging copy fsroot/icudt68l.dat out of the preload', opts, () => {
  const line = /--preload-file "\$ROOT\/fsroot@\/"[^\n]*/.exec(link)![0];
  srcMatch(line, /--exclude-file "\$ROOT\/fsroot\/icudt68l\.dat"/);
  // fnmatch is exact for a pattern without wildcards: the staged /icu copy is untouched.
  srcNoMatch(line, /icu\/icudt68l/);
});

test('the post-link guards: one ICU file at /icu, no demo; minified and plain manifests', opts, () => {
  for (const plain of [false, true]) {
    const ok = runGuards(CORE, plain);
    assert.equal(ok.status, 0, ok.stderr);
    srcMatch(ok.stdout, /GUARDS-PASSED/);
    const twice = runGuards([...CORE, '/icudt68l.dat'], plain);
    assert.equal(twice.status, 1);
    srcMatch(twice.stderr, /staging copy \/icudt68l\.dat/);
    const none = runGuards(CORE.filter((f) => !f.startsWith('/icu/')), plain);
    assert.equal(none.status, 1);
    srcMatch(none.stderr, /no \/icu\/icudt68l\.dat/);
    const demo = runGuards([...CORE, '/gamedata/Land.esp'], plain);
    assert.equal(demo.status, 1, 'OT3-1072: the demo back in openmw.data is refused');
    srcMatch(demo.stderr, /names \/gamedata/);
  }
});

test('the page points ICU_DATA at the same /icu the engine uses', { skip: !existsSync(join(ROOT, 'play', 'index.html')) && 'play/ absent' }, () => {
  const html = readFileSync(join(ROOT, 'play', 'index.html'), 'utf8');
  srcMatch(html, /ENV\.ICU_DATA='\/icu';/);
  const cpp = join(ROOT, 'openmw', 'apps', 'openmw', 'main.cpp');
  if (existsSync(cpp)) srcMatch(readFileSync(cpp, 'utf8'), /u_setDataDirectory\("\/icu"\);/);
});

test('verify-images.sh refuses a prod image with the ICU data twice or not at /icu', { skip: !existsSync(join(ROOT, 'deploy', 'lib', 'verify-images.sh')) && 'deploy/ absent' }, () => {
  const v = readFileSync(join(ROOT, 'deploy', 'lib', 'verify-images.sh'), 'utf8');
  srcMatch(v, /grep -q "\\"\/icu\/icudt68l\.dat\\"" "\$d\/openmw\.js" \|\| \{ echo "FAIL/);
  srcMatch(v, /if grep -q "\\"\/icudt68l\.dat\\"" "\$d\/openmw\.js"; then echo "FAIL/);
});
