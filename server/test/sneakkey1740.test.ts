// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1740 (OT3-2804): Ctrl + W, sneaking forward, is the browser's "close the tab". The page puts Sneak on C in the stored
// keys, once, before the engine reads them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { pageFn } from './pagecut';

const ROOT = join(import.meta.dirname, '..', '..'), INPUT = join(ROOT, 'openmw', 'apps', 'openmw', 'mwinput');
const file = join(ROOT, 'play', 'index.html');
const page = { skip: existsSync(file) ? false : 'play/ is not part of the server image' };
const eng = { skip: existsSync(INPUT) ? false : 'openmw/ is not part of the server image' };
const html = page.skip ? '' : readFileSync(file, 'utf8');
const control = (n: number, inner: string): string => `    <Control name="${n}" autoChangeDirectionOnLimitsAfterStop="false" autoReverseToInitialValue="true" initialValue="0" stepSize="MAX" stepsPerSeconds="MAX">\n${inner}        <Channel number="${n}" direction="DIRECT" percentage="1" />\n    </Control>\n`;
const key = (k: number): string => `        <KeyBinder key="${k}" direction="INCREASE" />\n`;
const keys = (sneak: number, run = 225): string => `<?xml version="1.0" ?>\n<Controller>\n${control(17, key(run))}${control(24, key(sneak))}${control(25, key(62))}</Controller>\n`;

/** The page's own block, run over a made-up store. */
function start(files: Record<string, string>, stored = { failed: false, unread: [] as string[] }): Record<string, string> {
  const at = html.indexOf('// Finding 1740: before the engine reads the keys'), end = html.indexOf('// Finding 2080: online the server keeps the save', at);
  assert.ok(at > 0 && end > at);
  const dir = '/userdata/config/openmw/', errors: string[] = [];
  const FS = { analyzePath: (p: string) => ({ exists: p.slice(dir.length) in files }), readFile: (p: string) => files[p.slice(dir.length)]!, writeFile: (p: string, t: string) => { files[p.slice(dir.length)] = t; } };
  vm.runInNewContext(`${pageFn(html, 'omwSneakOnC')}\n${html.slice(at, end)}`, { __userRoot: '/userdata', FS, stored, append: (t: string, kind?: string) => { if (kind) errors.push(t); } });
  assert.deepEqual(errors, []);
  return files;
}

test('1740: stored keys have Sneak moved from the left Ctrl to C, and nothing else', page, () => {
  const f = start({ 'input_v3.xml': keys(224) });
  assert.equal(f['input_v3.xml'], keys(6));
  assert.ok('sneak_on_c' in f);
});

test('1740: a player\'s own choice stays: another key for Sneak, C in use, or Ctrl taken back afterwards', page, () => {
  assert.equal(start({ 'input_v3.xml': keys(29) })['input_v3.xml'], keys(29));
  assert.equal(start({ 'input_v3.xml': keys(224, 6) })['input_v3.xml'], keys(224, 6));
  assert.equal(start({ 'input_v3.xml': keys(224), sneak_on_c: '1\n' })['input_v3.xml'], keys(224));
  const ctrlRuns = keys(6, 224).replace('key="6"', 'key="29"');
  assert.equal(start({ 'input_v3.xml': ctrlRuns })['input_v3.xml'], ctrlRuns, 'Ctrl on another action is not Sneak');
});

test('1740: a store that could not be read is left alone, and old keys wait for the engine\'s copy', page, () => {
  assert.deepEqual(start({ 'input_v3.xml': keys(224) }, { failed: false, unread: ['x'] }), { 'input_v3.xml': keys(224) });
  assert.deepEqual(start({}, { failed: true, unread: [] }), {});
  assert.deepEqual(start({ 'input_v2.xml': keys(224) }), { 'input_v2.xml': keys(224) });
});

test('1740: without stored keys only Sneak gets one, every control in the place the engine looks for it', page, () => {
  const txt = start({})['input_v3.xml']!;
  assert.deepEqual([...txt.matchAll(/<Control name="(\d+)"/g)].map((m) => Number(m[1])), Array.from({ length: 25 }, (_, i) => i));
  assert.deepEqual([...txt.matchAll(/<Channel number="(\d+)"/g)].map((m) => Number(m[1])), Array.from({ length: 25 }, (_, i) => i));
  assert.deepEqual([...txt.matchAll(/<KeyBinder key="(\d+)"/g)].map((m) => m[1]), ['6']);
  assert.ok(txt.includes(control(24, key(6))));
});

test('1740: the engine still numbers Sneak 24, has C free, and gives a control without a key its default', eng, () => {
  assert.match(readFileSync(join(INPUT, 'actions.hpp'), 'utf8'), /A_Sneak = 24,/);
  const src = readFileSync(join(INPUT, 'bindingsmanager.cpp'), 'utf8');
  assert.deepEqual([...src.matchAll(/defaultKeyBindings\[(\w+)\] = SDL_SCANCODE_C;/g)].map((m) => m[1]).filter((a) => a !== 'A_Sneak'), []);
  assert.match(src, /if \(!controlExists \|\| force\s+\|\| \(mInputBinder->getKeyBinding\(control, ICS::Control::INCREASE\) == SDL_SCANCODE_UNKNOWN/);
});
