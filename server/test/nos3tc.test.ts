// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1151, finding 663: Morrowind's textures are S3TC (DXT). A GPU without it (Mali, Adreno: 45 of
// 1010 live sessions 2026-12-10..22, all on WebGL2 because WebGPU wants the same formats) refused every
// upload, and every such texture drew black. The engine never knew: the OSG patch says S3TC is always
// there. The page now asks the context, and ImageManager decodes the textures when it is not.
// The page half runs the page's own function; the size rule is compiled with the host c++.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { pageFn } from './pagecut';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const PAGE = join(ROOT, 'play', 'index.html');
const RES = join(ROOT, 'openmw', 'components', 'resource');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const page = existsSync(PAGE) ? {} : { skip: 'play/ is not in this build context' };
const engine = existsSync(RES) ? {} : { skip: 'openmw/ is not part of the server image' };

test('OT3-1151: the page tells the engine when the context has no S3TC, whatever else it lists', page, () => {
  const fn = pageFn(readFileSync(PAGE, 'utf8'), 'omwGlS3tc');
  assert.ok(fn, 'omwGlS3tc is in the page');
  const run = (listed: string[], real: string[]) => {
    const window: Record<string, unknown> = {}, log: string[] = [];
    window.__omwLog = (t: string) => log.push(t);
    new Function('window', `${fn}; return omwGlS3tc;`)(window)({
      getSupportedExtensions: () => listed, getExtension: (n: string) => (real.includes(n) ? {} : null),
    });
    return { no: window.__omwGlNoS3tc, log: log.join('\n') };
  };
  const S3 = 'WEBGL_compressed_texture_s3tc';
  assert.equal(run([S3], [S3]).no, false);
  // Mali and Adreno list compressed formats, none of them S3TC. The old check looked for any.
  const mali = run(['WEBGL_compressed_texture_astc', 'WEBGL_compressed_texture_etc'], ['WEBGL_compressed_texture_etc']);
  assert.equal(mali.no, true);
  srcMatch(mali.log, /^\[gl\] compressed texture formats: .*no S3TC/m);
  // Brave hides the list and still hands the extension out: nothing to decode.
  assert.equal(run([], [S3]).no, false);
  assert.equal(run([], []).no, true);
});

test('OT3-1151: that line reaches the server, and no panel says the trees are black', page, () => {
  const html = readFileSync(PAGE, 'utf8');
  const want = new Function(`var mode = 'default'; ${pageFn(html, 'want')}; return want;`)() as (t: string) => boolean;
  assert.equal(want('[gl] compressed texture formats: WEBGL_compressed_texture_etc; no S3TC, the engine decodes'), true);
  assert.ok(!html.includes('Your browser is hiding a graphics feature'));
});

const DRIVER = `
#include <components/resource/s3tcdecode.hpp>
#include <cstdio>
#include <vector>
static int checks = 0, failed = 0;
#define CHECK(c) do { ++checks; if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
using namespace Resource;
int main()
{
    // Full size up to 1024; past it the first stored level that fits (8x the memory of DXT1).
    CHECK(s3tcDecodeLevel(256, 256, 9) == 0);
    CHECK(s3tcDecodeLevel(1024, 512, 11) == 0);
    CHECK(s3tcDecodeLevel(2048, 1024, 12) == 1);
    CHECK(s3tcDecodeLevel(4096, 4096, 13) == 2);
    CHECK(s3tcDecodeLevel(4096, 4096, 1) == 0); // no smaller level stored
    CHECK(s3tcDecodeLevel(4096, 4096, 2) == 1);
    // Where a level starts and how big it is, as the DDS stores them.
    CHECK(s3tcLevelOffset(S3tcFormat::Dxt1Rgb, 2048, 1024, 0) == 0);
    CHECK(s3tcLevelOffset(S3tcFormat::Dxt1Rgb, 2048, 1024, 1) == 2048u * 1024 / 2);
    CHECK(s3tcLevelOffset(S3tcFormat::Dxt5, 8, 8, 2) == 64u + 16);
    CHECK(s3tcLevelOffset(S3tcFormat::Dxt5, 8, 8, 4) == 64u + 16 + 16 + 16);
    // Finding 664: what the renderer uploads as it is. The free demo's scroll and book pages are not.
    CHECK(s3tcUploads(256, 256));
    CHECK(s3tcUploads(2048, 4));
    CHECK(!s3tcUploads(600, 406));
    CHECK(!s3tcUploads(500, 256));
    std::printf("%d checks, %d failed\\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
`;

test('OT3-1151: a big texture is decoded from the stored level that fits (host c++)', !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : engine, () => {
  const out = tmpDir('omw-nos3tc-');
  try {
    const src = join(out, 't.cpp'), exe = join(out, 't');
    writeFileSync(src, DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', '-I', join(ROOT, 'openmw'), '-o', exe, src, join(RES, 's3tcdecode.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('OT3-1151: ImageManager decodes on the page\'s word, for WebGL2 only, before the missing-mips rule', engine, () => {
  const im = readFileSync(join(RES, 'imagemanager.cpp'), 'utf8');
  srcMatch(im, /__omwGlNoS3tc/);
  srcMatch(im, /chosen === 'webgpu'/);
  const use = im.indexOf('decodeWithoutS3tc(*image)');
  assert.ok(use > 0 && use < im.indexOf('decodeForMips(*image'), 'every S3TC image, not only the ones without mips');
  assert.ok(use > im.indexOf('image->flipVertical()'), 'after the flip');
});

test('finding 664: a compressed texture with a side that is no power of two is decoded too, and the GUI shows it at its own size', engine, () => {
  const im = readFileSync(join(RES, 'imagemanager.cpp'), 'utf8');
  srcMatch(im, /!s3tcUploads\(image->s\(\), image->t\(\)\)/);
  const gui = readFileSync(join(ROOT, 'openmw', 'components', 'myguiplatform', 'myguitexture.cpp'), 'utf8');
  const load = gui.slice(gui.indexOf('void OSGTexture::loadFromFile('), gui.indexOf('void OSGTexture::saveToFile('));
  srcMatch(load, /mTexture->setResizeNonPowerOfTwoHint\(false\);/);
});
