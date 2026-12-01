// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: /import-save, the page a player moving from morrowind.virtastic.app (its
// /export-save page) imports their single-player .omwsave files on. It must reuse
// play/spsaves.js (the IndexedDB layout, the game routing and the running-game lock live there),
// work on any origin (no hostname baked in), be served at /import-save by the engine container's
// Caddy, ship in the engine image, and be reachable from the front page's saves window.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const REPO = join(import.meta.dirname, '..', '..');
const PAGE = join(REPO, 'play', 'import-save.html');
const skip = existsSync(PAGE) ? false : 'play/ is not part of the server image';

function page(): string { return readFileSync(PAGE, 'utf8'); }
function inlineScripts(html: string): string[] {
  return [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
}

test('import-save.html loads the alias first, then spsaves.js, and imports through OmwSpSaves.importSave', { skip }, () => {
  const html = page();
  const first = html.search(/<script\b/);
  assert.equal(html.indexOf('<script src="storagealias.js"></script>'), first, 'storagealias.js is its first script');
  const lib = html.indexOf('<script src="spsaves.js"></script>');
  assert.ok(lib > first, 'loads play/spsaves.js');
  const code = inlineScripts(html).join('\n');
  assert.match(code, /S\.importSave\(/, 'imports through OmwSpSaves.importSave');
  assert.ok(html.indexOf(code.slice(0, 40)) > lib, 'the page script runs after spsaves.js');
  // The IDBFS logic is spsaves.js's: the page never opens a database or writes one itself.
  assert.doesNotMatch(code, /indexedDB\.open|FILE_DATA|objectStore|\/omwsp\//);
  assert.doesNotMatch(code, /fetch\(|XMLHttpRequest|sendBeacon/, 'nothing is uploaded');
  for (const c of inlineScripts(html)) new vm.Script(c);
});

test('import-save.html: pick or drop several files; result per file; Play now; game files; single player only', { skip }, () => {
  const html = page();
  assert.match(html, /<input id="im-file" type="file" accept="\.omwsave" multiple/);
  assert.match(html, /addEventListener\('drop'/);
  assert.match(html, /addEventListener\('dragover'/);
  assert.match(html, /Imported as ' \+/, 'says which character');
  assert.match(html, /'the free demo' : 'Morrowind'/, 'says which game');
  assert.match(html, /Not imported: /, 'says why a file was refused (the running-game refusal included)');
  assert.match(html, /<a [^>]*href="\/\?play=sp"[^>]*>Play now<\/a>/, 'Play now opens the single-player step');
  assert.match(html, /Tribunal/); assert.match(html, /Bloodmoon/); assert.match(html, /content list/);
  assert.match(html, /single player only/i);
  assert.match(html, /not to Morrowind Online/);
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.match(html, /<link rel="stylesheet" href="\/ui\/omw-theme\.css">/);
});

test('import-save.html bakes in no hostname: every link and script is same-origin', { skip }, () => {
  const html = page().replace(/<!--[\s\S]*?-->/g, '');
  for (const m of html.matchAll(/\b(?:href|src|action)="([^"]*)"/g)) {
    assert.doesNotMatch(m[1]!, /^(?:[a-z]+:)?\/\//i, `${m[1]} is relative`);
  }
  assert.doesNotMatch(html, /https?:\/\//, 'no absolute URL');
  assert.doesNotMatch(html, /opentes3\.com/, 'no hostname of this site');
  assert.doesNotMatch(html, /location\.(?:host|hostname)\s*[=!]==?\s*['"]/, 'no hostname check');
});

test('the old site\'s export name "<character> - <file>" loses the character prefix; any other name is kept', { skip }, () => {
  const code = inlineScripts(page()).join('\n');
  const fn = /function cleanName\(name, player\)\{[\s\S]*?\n {3}\}/.exec(code);
  assert.ok(fn, 'cleanName present');
  const cleanName = vm.runInNewContext(`(${fn[0]})`) as (n: string, p: string) => string;
  assert.equal(cleanName('Nerevar - Quicksave.omwsave', 'Nerevar'), 'Quicksave.omwsave');
  assert.equal(cleanName('nerevar2 - 3.omwsave', 'Nerevar'), '3.omwsave');
  assert.equal(cleanName('Ald-Ruhn Guy - Autosave.omwsave', 'Ald-Ruhn Guy'), 'Autosave.omwsave');
  assert.equal(cleanName('Quicksave.omwsave', 'Nerevar'), 'Quicksave.omwsave');
  assert.equal(cleanName('Nerevarine - x.omwsave', 'Nerevar'), 'Nerevarine - x.omwsave', 'a longer name is not a prefix');
  assert.equal(cleanName('Nerevar - .omwsave', 'Nerevar'), 'Nerevar - .omwsave', 'never an empty name');
});

const caddyfile = join(REPO, 'deploy', 'Caddyfile');
test('deploy/Caddyfile serves /import-save statically (not the gateway) and revalidates it', { skip: !existsSync(caddyfile) && 'deploy/ is not in this image' }, () => {
  const c = readFileSync(caddyfile, 'utf8');
  assert.match(c, /@importsave path \/import-save\n\s*rewrite @importsave \/import-save\.html/);
  const gw = /@gateway path ([^\n]+)/.exec(c)![1]!.split(/\s+/);
  assert.ok(!gw.includes('/import-save'), '/import-save is static: it must work with the gateway down');
  const html = /@html \{\n\s*path ([^\n]+)/.exec(c)![1]!.split(/\s+/);
  assert.ok(html.includes('/import-save'), 'the pretty path gets no-cache like the page itself');
  // Local dev (play/server.py) answers the same path.
  const dev = readFileSync(join(REPO, 'play', 'server.py'), 'utf8');
  assert.match(dev, /== '\/import-save':\n\s*self\.path = '\/import-save\.html'/);
});

test('the engine image ships the page, the deploy purges its URL, and the front page links it', { skip }, () => {
  const docker = readFileSync(join(REPO, 'Dockerfile'), 'utf8');
  assert.match(docker, /^COPY play\/index\.html .*play\/import-save\.html .*\/srv\/$/m);
  const purge = join(REPO, 'deploy', 'lib', 'cdn-purge.sh');
  if (existsSync(purge)) assert.match(readFileSync(purge, 'utf8'), /\$PUBLIC_HOST\/import-save"/);
  const launcher = readFileSync(join(REPO, 'play', 'launcher.html'), 'utf8');
  const saves = /<div class="modal-bd" id="sv-bd"[\s\S]*?<\/div>\n<\/div>/.exec(launcher)![0];
  assert.match(saves, /for="sv-file">Import a save<\/label>/);
  assert.match(saves, /<a id="sv-from" href="\/import-save">Coming from morrowind\.virtastic\.app\?<\/a>/);
});
