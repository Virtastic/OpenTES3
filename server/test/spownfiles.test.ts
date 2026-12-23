// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1085: "Use your Morrowind files" (single player with the player's own Data Files). A folder one
// step off was "not found there", the browser's own words were shown for its refusals, and nothing said
// that Windows keeps browsers out of Program Files, where Steam puts the game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const file = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(file) ? {} : { skip: 'play/ is not part of the server image' };
type Tree = { [name: string]: Tree | string };
type El = { textContent: string; disabled?: boolean; onclick?: () => Promise<void>; onchange?: () => void; files?: unknown[]; [k: string]: unknown };

/** A directory handle over a plain object, as Chromium hands it out. */
function dir(name: string, t: Tree): Record<string, unknown> {
  return {
    kind: 'directory', name,
    async *entries() {
      for (const [n, v] of Object.entries(t)) yield [n, typeof v === 'string' ? { kind: 'file', name: n, getFile: async () => ({ size: v.length, text: v }) } : dir(n, v)];
    },
  };
}
const err = (name: string, message: string): Error => Object.assign(new Error(message), { name });
/** The panel on a page whose folder picker answers as told; returns what was mounted and the note. */
async function panel(o: { pick?: () => Promise<unknown>; platform?: string; files?: string[] }) {
  const mounted: string[] = [];
  let ini: Promise<unknown> | null = null; // OT3-2657: the Morrowind.ini the page would read
  const els = new Map<string, El>();
  const el = (id: string): El => { if (!els.has(id)) els.set(id, { textContent: '', focus() {}, click() {}, setAttribute() {} }); return els.get(id)!; };
  const wrap = { style: {}, setAttribute() {}, querySelector: (q: string) => (q === '#omw-local-again' ? null : el(q)), querySelectorAll: () => [] };
  const put = (p: string): void => { mounted.push(p); };
  const win: Record<string, unknown> = { __omwSpModsReady: Promise.resolve(), showDirectoryPicker: o.pick };
  const nav = { platform: o.platform ?? 'Win32', userAgent: o.platform ? '' : 'Windows NT 10.0' };
  const html = readFileSync(file, 'utf8'), from = html.indexOf('       function mountLocalMorrowind(){');
  const body = html.slice(from, html.indexOf('\n       }\n', from) + 10); // the function's own closing line
  new Function('window', 'navigator', 'document', 'StreamFS', 'FS', 'ENV', 'append', 'fatalOverlay', 'addRunDependency', 'removeRunDependency',
    'indexedDB', 'location', 'buildLoadOrder', 'mountAssetPack', 'omwTextsUse', 'omwTextsFile', `${body}\nmountLocalMorrowind();`)(
    win, nav, { createElement: () => wrap, body: { appendChild() {} } },
    { init() {}, mountLocal: put, mountBlob: put }, { mkdirTree() {}, analyzePath: () => ({ exists: false }) }, {}, () => {}, () => {}, () => {}, () => {},
    { open() { throw new Error('no store'); } }, { search: '' }, () => ({ fbarch: [], content: [] }), () => new Promise(() => {}),
    (t: Promise<unknown> | null) => { ini = t; }, async (f: { text?: string; rel?: string }) => f.text ?? f.rel);
  await new Promise((r) => setTimeout(r, 20));
  if (o.files) {
    const d = el('#omw-local-dir');
    d.files = o.files.map((p) => ({ webkitRelativePath: p, rel: p, name: p.split('/').pop(), size: 1 }));
    d.onchange!();
  } else await el('#omw-local-pick').onclick!();
  await new Promise((r) => setTimeout(r, 30));
  return { mounted: mounted.sort(), note: el('#omw-local-note').textContent, ini: await ini };
}
const data: Tree = { 'Morrowind.esm': 'x', 'Morrowind.bsa': 'x', Music: { 'a.mp3': 'x' } };
const all = ['/mwdata/Morrowind.bsa', '/mwdata/Morrowind.esm', '/mwdata/Music/a.mp3'];

test('1085: the game is found in the folder, in the install, and up to three folders down', opts, async () => {
  const trees: Tree[] = [data, { 'Data Files': data }, { Morrowind: { 'Data Files': data, 'x.txt': 'x' } }, { common: { Morrowind: { 'Data Files': data } } }];
  for (const [i, t] of trees.entries()) {
    assert.deepEqual((await panel({ pick: async () => dir('picked', t) })).mounted, all, `directory handle, ${i} down`);
  }
  for (const pre of ['Data Files/', 'Morrowind/Data Files/', 'common/Morrowind/Data Files/', 'steam/common/Morrowind/Data Files/']) {
    assert.deepEqual((await panel({ files: ['Morrowind.esm', 'Morrowind.bsa', 'Music/a.mp3'].map((f) => pre + f).concat('Data Files/notes.txt'.startsWith(pre) ? [] : [`${pre.split('/')[0]}/other.txt`]) })).mounted, all, `Firefox, ${pre}`);
  }
});

test('2657: Morrowind.ini is seen inside Data Files or right beside it, when the page may look there, and no other one', opts, async () => {
  const pick = async (t: Tree) => (await panel({ pick: async () => dir('picked', t) })).ini;
  assert.equal(await pick(data), null, 'Data Files itself: the folder above it is out of sight');
  assert.equal(await pick({ ...data, 'morrowind.INI': 'inside' }), 'inside');
  assert.equal(await pick({ 'Data Files': data, 'Morrowind.ini': 'beside' }), 'beside');
  assert.equal(await pick({ 'Morrowind.ini': 'too far up', Morrowind: { 'Data Files': data } }), null);
  assert.equal(await pick({ Morrowind: { 'Data Files': { ...data, 'Morrowind.ini': 'inside' }, 'Morrowind.ini': 'beside' } }), 'inside');
  const files = async (...f: string[]) => (await panel({ files: ['M/Data Files/Morrowind.esm', 'M/Data Files/Morrowind.bsa', ...f] })).ini;
  assert.equal(await files('M/x.txt'), null);
  assert.equal(await files('M/x.txt', 'M/MORROWIND.ini'), 'M/MORROWIND.ini');
  assert.equal(await files('M/Morrowind.ini', 'M/Data Files/Morrowind.ini'), 'M/Data Files/Morrowind.ini');
  assert.equal(await files('M/Data Files/Sub/Morrowind.ini'), null);
});

test('1085: what the player reads when it does not work', opts, async () => {
  const none = async (): Promise<unknown> => dir('picked', { Saves: { 'a.ess': 'x' } });
  assert.match((await panel({ pick: none })).note, /^Morrowind\.esm and Morrowind\.bsa were not found there\..*Program Files.*copy/i);
  assert.doesNotMatch((await panel({ pick: none, platform: 'MacIntel' })).note, /Program Files/, 'only on Windows');
  const refuse = (n: string, m: string) => async (): Promise<unknown> => { throw err(n, m); };
  assert.match((await panel({ pick: refuse('AbortError', 'The user aborted a request.') })).note, /Program Files/, 'Chrome shut its own "system files" box');
  assert.equal((await panel({ pick: refuse('AbortError', 'The user aborted a request.'), platform: 'MacIntel' })).note, '');
  assert.equal((await panel({ pick: refuse('NotAllowedError', "Failed to execute 'showDirectoryPicker' on 'Window': File picker already active.") })).note, '', 'a second press while the picker is open');
  const gone = async (): Promise<unknown> => ({ kind: 'directory', name: 'x', entries() { throw err('NotFoundError', 'A requested file or directory could not be found at the time an operation was processed.'); } });
  assert.match((await panel({ pick: gone })).note, /no longer there/);
});
