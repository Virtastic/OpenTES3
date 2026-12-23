// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1347 (OT3-2857): A SINGLE-PLAYER START TO THE TITLE MENU read the archives one piece of 2 MB at a time with the
// page frozen: the boot fetched the archives' pieces ahead for online players only (finding 924 and the new character's list).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';

const ROOT = join(import.meta.dirname, '..', '..');
const page = join(ROOT, 'play', 'index.html');
const skip = existsSync(page) ? false : 'play/ is not in this build context';
const DATA = process.env.OMW_MWDATA || join(ROOT, 'play', 'mwdata');
const PACK = join(DATA, '..', 'moddata', 'openmw-web-assets.bsa');
const noData = skip || (existsSync(join(DATA, 'Morrowind.bsa')) && existsSync(PACK) ? false : 'no retail data or asset pack here');
const MB2 = 2 * 1024 * 1024;
const html = () => readFileSync(page, 'utf8');

/** What the page's list blocks ask for when only `flag` is set: archive -> pieces. */
function asked(flag: string): Map<string, number[]> {
  const s = html(), pre: { path: string; offs: number[] }[] = [], window: Record<string, boolean> = { [flag]: true };
  for (const m of s.matchAll(/if \(window\.(__omw(?:NewGame|BootRoom|TitleMenu))\) (startSet\('\w+', \[\s*\['\/mwdata\/Morrowind\.bsa'[\s\S]*?\]\s*\]\.map\([^\n]*\.forEach\(function\(f\)\{[^\n]*\}\);)/g))
    vm.runInNewContext(`if (window.${m[1]}) ${m[2]}`, { window, pre, startSet: (_: string, l: unknown[]) => l, StreamFS: { chunk: MB2 } });
  return new Map(pre.map((p) => [p.path, p.offs.map((o) => o / MB2)]));
}

test('finding 1347: a start to the title menu fetches its archive pieces ahead; the other starts keep their own list', { skip }, () => {
  const s = html();
  const at = s.indexOf('   arguments: (function(a){ window.__omwSkipMenu');
  const src = s.slice(at + '   arguments: '.length, s.indexOf('\n   })()),', at) + '\n   })())'.length);
  const start = (search: string, hash: string) => {
    const window: Record<string, any> = {}, store = { removeItem() {} };
    const bootParam = (k: string) => new URLSearchParams((search + '&' + hash).replace(/^[?#]/, '').replace(/[?#]/g, '&')).get(k);
    vm.runInNewContext(src, { window, location: { search, hash }, bootParam, sessionStorage: store, localStorage: store, decodeURIComponent });
    return ['__omwNewGame', '__omwBootRoom', '__omwTitleMenu'].filter((k) => window[k]);
  };
  assert.deepEqual(start('?src=hosted', '#mwdata=1'), ['__omwTitleMenu']);
  assert.deepEqual(start('', '#mp=w'), ['__omwBootRoom']);
  assert.deepEqual(start('', '#mp=w&mpnew=1'), ['__omwNewGame']);
  assert.deepEqual(start('?start=Seyda+Neen', ''), []);
  assert.equal(asked('__omwTitleMenu').size, 4, 'three archives of the game and the pack');
});

test('finding 1347: what the live start waited for is in the list, with the archives\' directories', { skip: noData }, async () => {
  const { bsaHead } = await import(pathToFileURL(join(ROOT, 'wasm-build', 'mp-scenarios', '_bootset.mjs')).href);
  const list = asked('__omwTitleMenu');
  // The pieces that start waited for, as its log lines give them (2026-12: 30 lines, which is all a page writes; its
  // browser held the content files and not the archives). The other two of the 30 were a loading picture, gone since 923.
  const live: Record<string, number[]> = {
    '/mwdata/Morrowind.bsa': [2, 3, 4, 5, 7, 11, 12, 13, 96, 105, 106, 107, 119, 122, 123, 128, 130, 132, 141, 144, 146, 148],
    '/mwdata/Bloodmoon.bsa': [46, 49, 53], '/mods/openmw-web-assets.bsa': [7, 8, 48], '/mwdata/Tribunal.bsa': [],
  };
  for (const [mount, path] of [['/mwdata/Morrowind.bsa', join(DATA, 'Morrowind.bsa')], ['/mwdata/Tribunal.bsa', join(DATA, 'Tribunal.bsa')],
    ['/mwdata/Bloodmoon.bsa', join(DATA, 'Bloodmoon.bsa')], ['/mods/openmw-web-assets.bsa', PACK]] as const) {
    const have = list.get(mount) ?? [], directory = Array.from({ length: Math.ceil(bsaHead(path).length / MB2) }, (_, c) => c);
    assert.deepEqual([...directory, ...live[mount]!].filter((c) => !have.includes(c)), [], `${mount}: pieces this start would read one at a time`);
    assert.ok(have.every((c) => c * MB2 < statSync(path).size), `${mount}: a piece past its end`);
  }
  assert.ok([...list.values()].flat().length <= 50, 'the list stays what the start reads');
});
