// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2083: the F2 window saves the whole list of effects, and that list won over the server's [fx] off list and over
// the lighter start after the graphics memory ran out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pageFn } from './pagecut';

const file = join(import.meta.dirname, '..', '..', 'play', 'index.html');
const page = { skip: existsSync(file) ? false : 'play/ is not part of the server image' };
const html = page.skip ? '' : readFileSync(file, 'utf8');
type Fit = (txt: string, off: string[]) => { txt: string; was: string };
const fit: Fit = (txt, off) => {
  const src = pageFn(html, 'omwSavedChain');
  assert.ok(src, 'omwSavedChain is defined');
  return (new Function(src + '; return omwSavedChain;')() as Fit)(txt, off);
};
const saved = (chain: string): string => `[Post Processing]\nchain = ${chain}\nenabled = true\n[Other]\nchain = ssao\n`;
const REST = '[Post Processing]\nenabled = true\n[Other]\nchain = ssao\n';

test('finding 2083: a saved list with an effect that is switched off goes, so the page\'s own list holds', page, () => {
  for (const [chain, off] of [['ssao,adjustments', 'ssao'], ['godrays, adjustments', 'godrays'], ['bloomlinear,adjustments', 'bloom'],
    ['bloomlinear,adjustments', 'hdr']] as const) { // bloom needs the bright scene (index.html __bloom)
    const r = fit(saved(chain), [off]);
    assert.equal(r.txt, REST, `${chain} without ${off}`);
    assert.equal(r.was, chain);
  }
});

test('finding 2083: any other saved list stays as the player left it', page, () => {
  for (const [chain, off] of [['ssao,adjustments', []], ['adjustments', ['ssao', 'godrays', 'bloom', 'hdr']], ['', ['ssao']],
    ['ssao,adjustments', ['volfog', 'foam']]] as [string, string[]][]) {
    const r = fit(saved(chain), off);
    assert.equal(r.txt, saved(chain)); assert.equal(r.was, '');
  }
});

test('finding 2083: the start uses it with the list that also holds the lighter start\'s effects', page, () => {
  const at = html.indexOf('function __mountUserStore(){');
  assert.match(html.slice(at, at + 9000), /omwSavedChain\(FS\.readFile\(ucfgC, \{encoding:'utf8'\}\), __fxOff\)/);
  assert.match(html, /var __fxOff = omwFxOffNorm\(\{ off: \(window\.__omwFxOff \|\| \[\]\)\.concat\(omwRtFxOff\(/);
});
