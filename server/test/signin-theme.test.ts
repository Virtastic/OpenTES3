// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-692: the sign-in page (/play) wears the shared Morrowind theme. The gateway serves it, and
// on a bare gateway (the harness, a server with no engine container in front) the engine's /ui/
// path does not exist, so the gateway carries its own copy in web/ui. These keep that copy equal
// to the one the engine image serves (play/ui) and check the gateway can serve it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readWebFile, versionAssetUrls } from '../src/net/admin/static';

const WEB_UI = join(process.cwd(), 'web', 'ui');
const PLAY_UI = join(process.cwd(), '..', 'play', 'ui');
// play/ is not in the peer image's build context (its test step has server/ only).
const both = existsSync(join(PLAY_UI, 'omw-theme.css')) ? {} : { skip: 'play/ui is not part of the server image' };

test('web/ui/omw-theme.css is byte-identical to play/ui/omw-theme.css', both, () => {
  const a = readFileSync(join(WEB_UI, 'omw-theme.css'));
  const b = readFileSync(join(PLAY_UI, 'omw-theme.css'));
  assert.ok(a.equals(b), 'copy play/ui/omw-theme.css to server/web/ui/omw-theme.css');
});

test('web/ui/fonts holds the same fonts and licences as play/ui/fonts', both, () => {
  const names = readdirSync(join(PLAY_UI, 'fonts')).sort();
  assert.deepEqual(readdirSync(join(WEB_UI, 'fonts')).sort(), names);
  for (const n of names) {
    const same = readFileSync(join(WEB_UI, 'fonts', n)).equals(readFileSync(join(PLAY_UI, 'fonts', n)));
    assert.ok(same, `copy play/ui/fonts/${n} to server/web/ui/fonts/${n}`);
  }
});

test('the gateway serves the theme and its fonts with the right types', () => {
  const css = readWebFile('ui/omw-theme.css');
  assert.ok(css, 'web/ui/omw-theme.css');
  srcMatch(css.type, /^text\/css/);
  // The stylesheet names its fonts relative to itself: /admin/static/ui/fonts/<name>.
  for (const m of css.body.toString('utf8').matchAll(/url\("([^"]+)"\)/g)) {
    const f = readWebFile(join('ui', m[1]!));
    assert.ok(f, `ui/${m[1]} is served`);
    assert.equal(f.type, 'font/ttf', `ui/${m[1]} type`);
  }
  for (const lic of ['MysticCardsFontLicense.txt', 'DemonicLettersFontLicense.txt']) {
    assert.ok(readWebFile(join('ui', 'fonts', lic)), `the OFL licence ships beside its font: ${lic}`);
  }
});

test('/play links the gateway copy of the theme, content-versioned, and opts in with class="mw"', () => {
  const raw = readFileSync(join(process.cwd(), 'web', 'play.html'), 'utf8');
  const html = versionAssetUrls(raw);
  srcMatch(html, /<link rel="stylesheet" href="\/admin\/static\/ui\/omw-theme\.css\?v=[0-9a-f]{12}">/);
  srcMatch(raw, /<body class="mw">/);
  // What the harness, host-gate.sh and play.js look for.
  for (const id of ['options', 'note', 'noclient', 'name']) srcMatch(raw, new RegExp(`id="${id}"`), id);
  srcMatch(raw, /13 or older/, 'the minimum age is stated (DECISIONS-V2 OT3-425)');
  // play.js: the provider buttons are the theme's, the first one primary; still a.prov.
  const js = readFileSync(join(process.cwd(), 'web', 'play.js'), 'utf8');
  srcMatch(js, /class="prov mw-button mw-button-large\$\{i \? '' : ' mw-button-primary'\}"/);
  srcMatch(js, /closest\('a\.prov'\)/);
});
