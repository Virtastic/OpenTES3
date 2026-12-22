// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 170: the screenshot key's file is handed to the player as a download and
// removed from the tab's IndexedDB-backed file system; the engine hands every written file over.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const engineUrl = new URL('../../openmw/apps/openmw/engine.cpp', import.meta.url);
const opts = existsSync(indexUrl) && existsSync(engineUrl) ? {} : { skip: 'play/ and openmw/ are not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

/* eslint-disable @typescript-eslint/no-explicit-any */
function load() {
  const m = /\/\*SHOTSAVE\*\/([\s\S]*?)\/\*END SHOTSAVE\*\//.exec(html);
  assert.ok(m, 'SHOTSAVE block present');
  const win: any = {};
  new Function('window', m[1]!)(win);
  return win.__omwScreenshot as (p: string, fs: any, doc: any) => boolean;
}

function fakes(files: Record<string, Uint8Array>) {
  const clicked: any[] = [];
  const fs = {
    readFile: (p: string) => { if (!files[p]) throw new Error('ENOENT'); return files[p]; },
    unlink: (p: string) => { delete files[p]; },
  };
  const doc = {
    body: { appendChild: () => {} },
    createElement: () => { const a: any = { style: {}, remove: () => {} }; a.click = () => clicked.push({ ...a }); return a; },
  };
  return { fs, doc, clicked, files };
}

test('a written screenshot is downloaded once and removed from the file system', opts, () => {
  const shot = load();
  const f = fakes({ '/userdata/data-home/openmw/screenshots/screenshot000.png': new Uint8Array([1, 2, 3]) });
  assert.equal(shot('/userdata/data-home/openmw/screenshots/screenshot000.png', f.fs, f.doc), true);
  assert.equal(f.clicked.length, 1);
  srcMatch(f.clicked[0].download, /^opentes3-\d{4}-\d\d-\d\dT[\d-]+Z\.png$/);
  srcMatch(String(f.clicked[0].href), /^blob:/);
  assert.deepEqual(Object.keys(f.files), []);
});

test('a missing file downloads nothing', opts, () => {
  const shot = load();
  const f = fakes({});
  assert.equal(shot('/nope.png', f.fs, f.doc), false);
  assert.equal(f.clicked.length, 0);
});

test('the engine hands every written screenshot to the page, the vanilla message after', opts, () => {
  const e = readFileSync(engineUrl, 'utf8');
  srcMatch(e, /struct ScreenCaptureToPage[\s\S]*?MAIN_THREAD_EM_ASM\([\s\S]*?__omwScreenshot\(UTF8ToString\(\$0\)\)[\s\S]*?mNext\(std::move\(filePath\)\)/);
  srcMatch(e, /ScreenCaptureToPage\{ mCfgMgr\.getScreenshotPath\(\),\s*#endif\s*Settings::general\(\)\.mNotifyOnSavedScreenshot/);
});

// Pass 111 review: the capture operation's callback gets the bare file name (screenshot000.png). Pass
// 110 handed that to the page, whose FS.readFile resolved it against the FS cwd: nothing downloaded
// through the hook, nothing unlinked; the only download was screencapture.cpp's own older EM_ASM block.
const capUrl = new URL('../../openmw/components/sceneutil/screencapture.cpp', import.meta.url);
test('the page gets the full path, and the capture has one download path', opts, () => {
  const e = readFileSync(engineUrl, 'utf8');
  const body = /struct ScreenCaptureToPage[\s\S]*?\n    \};/.exec(e)?.[0] ?? '';
  srcMatch(body, /mDir \/ Files::pathFromUnicodeString\(filePath\)/);
  srcMatch(body, /\}, full\.c_str\(\)\);/);
  srcMatch(readFileSync(capUrl, 'utf8'), /mCallback\(Files::pathToUnicodeString\(fileName\)\)/, 'callback still gets the bare name');
  srcNoMatch(readFileSync(capUrl, 'utf8'), /EM_ASM/, 'no second download in screencapture.cpp');
});
