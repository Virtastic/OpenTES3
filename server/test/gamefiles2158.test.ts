// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Findings 2158, 2159 and 2161: the box "Add your Morrowind files" of the online game, for people whose folder is not the one
// expected: one above Data Files, one with an old copy lying in it, a Morrowind without its expansions; and where the help sends them.
// The page's own wizard runs here, once with the folder handles of Chromium and once with the file list of Firefox.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const url = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(url) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(url) ? readFileSync(url, 'utf8') : '';
const THREE = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'], NEED = THREE.map((name) => ({ name, size: 1, required: true }));

/** Names are paths; the value tells one copy of a file from another. */
type Files = Record<string, string>;
const notFound = (): Error => Object.assign(new Error('gone'), { name: 'NotFoundError' });
function handle(name: string, files: Files): Record<string, unknown> {
  const kids = new Map<string, Record<string, unknown>>();
  for (const [p, text] of Object.entries(files)) {
    const [head, ...rest] = p.split('/') as [string, ...string[]];
    if (!rest.length) kids.set(head, { kind: 'file', name: head, getFile: async () => ({ name: head, size: text.length, text }) });
    else if (!kids.has(head)) kids.set(head, handle(head, Object.fromEntries(Object.entries(files).filter(([q]) => q.startsWith(`${head}/`)).map(([q, t]) => [q.slice(head.length + 1), t]))));
  }
  const get = async (n: string, kind: string): Promise<unknown> => { const k = kids.get(n); if (k?.kind !== kind) throw notFound(); return k; };
  return { kind: 'directory', name, async *entries() { yield* kids; }, getFileHandle: (n: string) => get(n, 'file'), getDirectoryHandle: (n: string) => get(n, 'directory') };
}

/** Picks the folder; what reached the server (the copy of each file) and the last words on the screen. */
async function give(browser: 'chromium' | 'firefox', files: Files, had: string[] = []): Promise<{ sent: Record<string, string>; note: string; ready: boolean; pickers: number; during: string }> {
  const from = html.indexOf('         function needs(f){'), to = html.indexOf('         (async function(){\n           var files;', from);
  assert.ok(from > 0 && to > from, 'the wizard is found');
  const sent: Record<string, string> = {}, els = new Map<string, Record<string, unknown>>();
  const el = (): Record<string, unknown> => ({ style: {}, className: '', classList: { add() {}, remove() {} }, querySelector: () => el(), appendChild() {}, focus() {}, click() {}, files: [] });
  const $ = (id: string): Record<string, unknown> => { if (!els.has(id)) els.set(id, el()); return els.get(id)!; };
  const reply = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
  const api = async (path: string, o: { body?: string } = {}) => reply({ ok: true, files: NEED, url: `up:${(JSON.parse(o.body ?? '{}') as { name?: string }).name ?? path}` });
  const put = async (u: string, o: { body: { text: string } }) => { sent[u.slice(3)] = o.body.text; return reply({}); };
  let pickers = 0, during = '';
  const click = (): Promise<void> => ($('lkwiz-pick').onclick as () => Promise<void>)();
  const picker = async () => {
    const root = handle('picked', files), entries = root.entries as () => AsyncIterable<unknown>;
    if (++pickers === 1) root.entries = async function* () { during = `${String($('lkwiz-note').textContent)} ${String($('lkwiz-pick').disabled)}`; void click(); yield* entries(); }; // clicked again while it looks
    return root;
  };
  const win = { __omwMPEnabled: true, ...(browser === 'chromium' ? { showDirectoryPicker: picker } : {}) };
  const run = new Function('location', 'document', 'api', 'fetch', 'window', 'hashFile', 'append', 'signedOut', 'MEDIA_EXT_RE',
    `${html.slice(from, to)}; return runWizard;`)({}, { getElementById: $, createElement: el }, api, put, win, async () => 'ab', () => {}, () => {}, /\.mp3$/) as (n: unknown, h: string[]) => Promise<unknown>;
  void run(NEED, had);
  $('lkwiz-pick').disabled = false; // the three boxes are ticked
  if (browser === 'chromium') await click();
  else {
    $('lkwiz-dir').files = Object.entries(files).map(([p, text]) => ({ name: p.split('/').pop(), size: text.length, text, webkitRelativePath: `picked/${p}` }));
    ($('lkwiz-dir').onchange as () => void)();
  }
  await new Promise((r) => setTimeout(r, 50));
  return { sent, note: String($('lkwiz-note').textContent), ready: $('lkwiz-pick').disabled === false, pickers, during };
}
const at = (folder: string, text: string): Files => Object.fromEntries(THREE.map((n) => [folder + n, text]));
const good = Object.fromEntries(THREE.map((n) => [n, 'good']));

test('2158: the game is found in Data Files, in the folder around it and further up, in both kinds of browser', opts, async () => {
  for (const browser of ['chromium', 'firefox'] as const) {
    for (const folder of ['', 'Data Files/', 'Morrowind/Data Files/', 'common/Morrowind/Data Files/']) {
      const r = await give(browser, { ...at(folder, 'good'), 'readme.txt': 'x' });
      assert.deepEqual(r.sent, good, `${browser}, "${folder}": ${r.note}`);
    }
  }
});

test('2158: an old copy in a folder beside or below is not taken for the game', opts, async () => {
  for (const browser of ['chromium', 'firefox'] as const) {
    const below = await give(browser, { ...at('', 'good'), 'Backup/Morrowind.esm': 'old', 'zz/Tribunal.esm': 'old' });
    assert.deepEqual(below.sent, good, `${browser}, below: ${below.note}`);
    const beside = await give(browser, { 'A backup/Morrowind.esm': 'old', ...at('Data Files/', 'good'), 'zz/Morrowind.esm': 'old' });
    assert.deepEqual(beside.sent, good, `${browser}, beside: ${beside.note}`);
    const renamed = await give(browser, { 'MORROWIND.ESM': 'good', 'tribunal.esm': 'good', 'Bloodmoon.ESM': 'good' }); // a disk that tells capitals apart
    assert.deepEqual(renamed.sent, good, `${browser}, capitals: ${renamed.note}`);
  }
});

test('2158: while the folders are looked through the box says so, and a second click opens no second picker', opts, async () => {
  const r = await give('chromium', { 'photos/a.jpg': 'x' });
  assert.equal(r.during, 'Reading your folder… true'); assert.equal(r.pickers, 1); assert.equal(r.ready, true);
});

test('2158: a folder without the game is still named as such', opts, async () => {
  for (const browser of ['chromium', 'firefox'] as const) {
    const r = await give(browser, { 'photos/a.jpg': 'x' });
    assert.deepEqual(r.sent, {}); assert.equal(r.ready, true); assert.match(r.note, /Pick the folder that holds Morrowind\.esm/, browser);
  }
});

test('2159: Morrowind without its expansions: told what is needed, not to pick the folder they just picked', opts, async () => {
  for (const browser of ['chromium', 'firefox'] as const) {
    for (const [has, lacks] of [[['Morrowind.esm'], /Tribunal and Bloodmoon/], [['Morrowind.esm', 'Tribunal.esm'], /Bloodmoon/]] as const) {
      const r = await give(browser, Object.fromEntries(has.map((n) => [n, 'good'])));
      assert.deepEqual(r.sent, {}); assert.equal(r.ready, true);
      assert.match(r.note, lacks, browser); assert.match(r.note, /expansion/); assert.match(r.note, /Game of the Year/);
      assert.doesNotMatch(r.note, /Pick the folder that holds Morrowind\.esm/, `${browser}: that is the folder they picked`);
    }
  }
});

test('2159: Morrowind.esm sent by an earlier try is not said to be in the folder picked now', opts, async () => {
  for (const files of [{ 'photos/a.jpg': 'x' }, { 'Tribunal.esm': 'good' }] as Files[]) {
    const r = await give('firefox', files, ['morrowind.esm']);
    assert.deepEqual(r.sent, {}); assert.equal(r.ready, true); assert.doesNotMatch(r.note, /Morrowind is in that folder/); assert.match(r.note, /Bloodmoon/);
  }
  assert.doesNotMatch((await give('chromium', { 'Tribunal.esm': 'good' }, ['morrowind.esm'])).note, /Morrowind is in that folder/);
});

test('2161: the help names places that exist, and the discs, the Xbox app, a Mac and a Chromebook', opts, () => {
  const help = html.slice(html.indexOf('<div id="lkhelp"'), html.indexOf('<div id="lkwiz"')).replace(/<!--[\s\S]*?-->/g, '').replace(/\s+/g, ' ');
  // Neither shop has a Mac version, and GOG none for Linux (store pages of both, read 2026-12-23).
  for (const wrong of [/Morrowind\.app/, /Contents\/Resources/, /~\/Library\/Application Support\/Steam/, /~\/GOG Games/]) assert.doesNotMatch(help, wrong);
  for (const right of [/C:\\Program Files \(x86\)\\Bethesda Softworks\\Morrowind\\Data Files/, /C:\\XboxGames/, /Mac/, /Chromebook/]) assert.match(help, right);
});
