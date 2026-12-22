// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1093: a stored settings.cfg with one line the engine's parser refuses ended every later start on the loading
// screen. The page drops such lines before the engine reads the file. The parser here is the engine's, line for line
// (openmw/components/settings/parser.cpp loadSettingsFile): what the page leaves must pass it, and lose nothing readable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const file = join(import.meta.dirname, '..', '..', 'play', 'index.html');
const page = { skip: existsSync(file) ? false : 'play/ is not part of the server image' };
const html = page.skip ? '' : readFileSync(file, 'utf8');
type Clean = (txt: string, defaults?: string) => { txt: string; dropped: number };
function clean(): Clean {
  const m = /function omwReadableSettings\(txt, defaults\)\{[\s\S]*?\n\}\n/.exec(html);
  assert.ok(m, 'omwReadableSettings is defined');
  return new Function(m![0] + '; return omwReadableSettings;')() as Clean;
}
function engineReads(txt: string): Map<string, string> {
  const out = new Map<string, string>(); let cat = '', n = 0;
  for (const raw of txt.split('\n')) {
    n++; let line = raw.trimStart();
    if (!line || line[0] === '#') continue;
    if (line[0] === '[') {
      const end = line.indexOf(']'); if (end < 0) throw new Error(`line ${n}: unterminated category`);
      cat = line.slice(1, end).trim(); line = line.slice(end + 1).trimStart();
    }
    if (!line) continue;
    if (!cat) throw new Error(`line ${n}: empty category name`);
    const eq = line.indexOf('='); if (eq < 0) throw new Error(`line ${n}: unterminated setting name`);
    const key = `[${cat}] ${line.slice(0, eq).trim()}`;
    if (out.has(key)) throw new Error(`line ${n}: duplicate setting`);
    out.set(key, line.slice(eq + 1).trim());
  }
  return out;
}

const GOOD = '# a comment\n[Camera]\nviewing distance = 5000\n\n[Video]\nantialiasing = 2\r\n[GUI] scaling factor = 1.5\n';

test('finding 1093: a readable file is left as it is', page, () => {
  const r = clean()(GOOD);
  assert.equal(r.txt, GOOD); assert.equal(r.dropped, 0); assert.equal(engineReads(r.txt).size, 3);
});

const BAD: [string, string, number][] = [
  ['cut in the middle of a line', '[Camera]\nviewing distance = 5000\n[Video]\nantiali', 1],
  ['not a settings file at all', '\u0000\u0001[[[ \u0007 =\n=\n', 0],
  ['a cut section name: its settings do not go to the section before', '[Camera]\nviewing distance = 5000\n[Vid\nantialiasing = 2\n', 1],
  ['a setting before any section', 'antialiasing = 2\n[Camera]\nviewing distance = 5000\n', 1],
  ['the same setting twice: the first stands', '[Camera]\nviewing distance = 5000\nviewing distance = 6000\n', 1],
  ['empty', '', 0],
];
for (const [name, txt, kept] of BAD)
  test('finding 1093: ' + name, page, () => {
    const r = clean()(txt); const got = engineReads(r.txt);
    assert.equal(got.size, kept);
    if (kept) assert.equal(got.get('[Camera] viewing distance'), '5000');
  });

test('finding 1093: it runs once the game files are there and before main(), on the bytes of the stored file', page, () => {
  const up = html.slice(html.indexOf('onRuntimeInitialized: function(){'), html.indexOf('window.omwRendererEngineReady(Module)'));
  assert.ok(up.includes("omwReadableSettings(new TextDecoder().decode(FS.readFile(ucfgR)), dflt)"));
  assert.ok(up.includes("dflt = atob(FS.readFile('/defaults.bin'"));
  assert.ok(up.includes("ENV.XDG_CONFIG_HOME || '') + '/openmw/settings.cfg'"), 'the config folder of this game, online or single player');
});

test('finding 1093: a word where the engine wants a number goes, any other value stays', page, () => {
  const defaults = '[Camera]\nviewing distance = 7168.0\nfield of view = 60.0\nnear clip = 1\n[Video]\nresolution x = 1280\nscreen = 0\n[Sound]\ndevice =\nhrtf = -1\n[Input]\ngrab cursor = true\n';
  const saved = '[Camera]\nviewing distance = banana\nfield of view = 75\nnear clip = -9e99\n[Video]\nresolution x =\nscreen = nan\n[Sound]\ndevice = Speakers\nhrtf = -1\n[Input]\ngrab cursor = maybe\n[New]\nunknown = x\n';
  const r = clean()(saved, defaults);
  assert.deepEqual([...engineReads(r.txt).keys()], ['[Camera] field of view', '[Sound] device', '[Sound] hrtf', '[Input] grab cursor', '[New] unknown']);
  assert.equal(r.dropped, 4);
});
