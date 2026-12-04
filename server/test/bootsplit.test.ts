// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1549: the boot timeline splits the download into dataFetched / wasmFetched / dataEnd / wasmCompiled.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const pageUrl = new URL('../../play/index.html', import.meta.url);
const src = existsSync(pageUrl) ? readFileSync(pageUrl, 'utf8') : '';
const opts = src ? {} : { skip: 'play/ is not part of the server image' };

function fn<T>(name: string): T {
  const m = new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}\\n').exec(src);
  assert.ok(m, name + ' is defined');
  return new Function(m![0] + '; return ' + name + ';')() as T;
}

test('resource timing gives wasmFetched/dataEnd and the KB on the wire', opts, () => {
  const f = fn<(e: unknown[]) => Record<string, number>>('omwBootResourceMarks');
  assert.deepEqual(f([]), {});
  assert.deepEqual(f([
    { name: 'https://x/openmw.js', responseEnd: 10, transferSize: 5000 },
    { name: 'https://x/openmw.wasm?v=abc', responseEnd: 4321.6, transferSize: 40 * 1024 * 1024 },
    { name: 'https://x/openmw.data', responseEnd: 9000.2, transferSize: 0 },
    { name: 'https://x/openmw.wasm', responseEnd: 99999, transferSize: 1 },
  ]), { wasmFetched: 4322, wasmKB: 40960, dataEnd: 9000, dataKB: 0 });
});

test('only a wasm source counts for wasmCompiled', opts, () => {
  const f = fn<(s: unknown) => boolean>('omwIsWasmSource');
  assert.equal(f(undefined), false);
  assert.equal(f(new ArrayBuffer(8)), true);
  assert.equal(f(new Uint8Array(8)), true);
  assert.equal(f(Promise.resolve(1)), true);
  assert.equal(f({}), false);
});

test('the four marks are taken where the spec says and reach the [boot] line', opts, () => {
  assert.ok(/WebAssembly\[name\] = function/.test(src) && src.includes("wrap('instantiateStreaming'); wrap('instantiate');"));
  assert.ok(src.includes("window.__omwMark('wasmCompiled')"));
  const ss = src.indexOf('setStatus: (t)=>'), ri = src.indexOf("window.__omwMark('runtimeInit');");
  assert.ok(src.slice(ss, ri).includes("window.__omwMark('dataFetched')"));
  // at runtimeInit, into __omwBoot, which the [boot] line (written later, at release) prints
  const rm = src.indexOf('omwBootResourceMarks(performance', ri);
  assert.ok(rm > ri && rm - ri < 600 && src.slice(rm, rm + 400).includes('window.__omwBoot[k] = RM[k]'));
  assert.ok(src.includes("var B = window.__omwBoot || {};") && src.includes("append('[boot] ' + Object.keys(B)"));
  // the wrapper is installed before openmw.js is appended
  assert.ok(src.indexOf("wrap('instantiateStreaming')") < src.indexOf('openmw.js'));
});
