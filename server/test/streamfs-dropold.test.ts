// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2208: a new version of an archive has a new name in the player's browser, so its pieces never mix with the old one's.
// The old one's (up to 0.6 GB) are thrown away at the next start, and nothing else is. And the recording a new order is
// made from: which files inside the archives were read, in turn. The real code of play/streamfs.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bsa, game, SFS, skip } from './streamfsgame';

/* eslint-disable @typescript-eslint/no-explicit-any */
async function drop(stored: string[], cached: string[], keys: string[], held: string[] = [], noFlags: string[] = []) {
  const src = /function workerSource\(\) \{\s*return `([\s\S]*?)`;\s*\}/.exec(readFileSync(SFS, 'utf8'))![1]!.replace(/\\\\/g, '\\');
  const opfsName = new Function(`${/const opfsName = [\s\S]*?\n {6}\};/.exec(src)![0]}; return opfsName;`)() as (k: string) => string;
  const disk = new Set(stored.flatMap((k) => [opfsName(k) + '.dat', ...(noFlags.includes(k) ? [] : [opfsName(k) + '.map'])])), cache = new Set(cached.map((k) => 'https://sfs.chunk/' + encodeURIComponent(k) + '/2097152'));
  const locked = new Set(held.map(opfsName)), dir = { getDirectoryHandle: async () => dir, async *entries() { for (const n of [...disk]) yield [n, {}]; },
    removeEntry: async (n: string) => { if (locked.has(n.slice(0, -4))) throw Object.assign(new Error('held'), { name: 'NoModificationAllowedError' }); if (!disk.delete(n)) throw Object.assign(new Error('none'), { name: 'NotFoundError' }); } };
  const c = { keys: async () => [...cache].map((url) => ({ url })), delete: async (r: { url: string }) => cache.delete(r.url) }, caches = { has: async () => cache.size > 0, open: async () => c };
  const got = await new Promise<any>((ok) => (new Function('postMessage', 'fetch', 'caches', 'navigator', `let onmessage;\n${src}\nreturn onmessage;`)(ok, null, caches, { storage: { getDirectory: async () => dir } }) as any)({ data: { dropOld: 7, keys } }));
  assert.equal(got.gave, 7);
  return { gone: got.bytes, files: disk.size, left: stored.filter((k) => disk.has(opfsName(k) + '.dat') && disk.has(opfsName(k) + '.map')), cached: [...cache].map((u) => decodeURIComponent(u.slice(18)).replace(/\/\d+$/, '')) };
}
const NOW = ['/mwdata/Morrowind.1h0dzmpae3.bsa@310420368@2097152', '/data/openmw-web-assets.1j1n6tyra6.bsa@119415247@2097152'];
const OLD = ['/mwdata/Morrowind.bsa?v=54tgsw.mclzr9xc@310420368@2097152', '/data/openmw-web-assets.bsa@119415247@2097152', '/data/openmw-web-assets.1j1aaaaaaa.bsa@119415247@2097152'];
const OTHER = ['/mwdata/Morrowind.esm?v=1bj6lx.mclzr9xc@79837557@2097152', '/mwdata/Tribunal.bsa?v=12oygw.mclzr9xc@64986032@2097152', '/mwdata/mods/x/Morrowind.bsa?v=1.mclzr9xc@1@2097152', '/mwdata/Sound/Fx/a.wav?v=1.mclzr9xc@1@2097152'];

test('the earlier versions of the mounted archives go, from both stores, and nothing else', { skip }, async () => {
  const r = await drop([...OLD, ...NOW, ...OTHER], [...OLD, ...NOW, ...OTHER], NOW);
  assert.deepEqual(r.left, [...NOW, ...OTHER]);
  assert.deepEqual(r.cached, [...NOW, ...OTHER]);
  assert.equal(r.gone, 6);
});

test('after going back it is the other way round, and a file another tab holds stays', { skip }, async () => {
  const back = [OLD[0]!, OLD[1]!];
  assert.deepEqual((await drop([...OLD, ...NOW], [], back)).left, back);
  const r = await drop([...OLD, ...NOW], [], NOW, [OLD[0]!]);
  assert.deepEqual(r.left, [OLD[0], ...NOW]);
});

test('a big file whose flags are gone (a page that died in between) goes too', { skip }, async () => {
  const r = await drop([...OLD, ...NOW], [], NOW, [], [OLD[0]!]);
  assert.deepEqual([r.left, r.files, r.gone], [NOW, 4, 3]);
});

test('the page names the mounted archives, without those it is not sure of', { skip }, async () => {
  const b = bsa({ 'meshes/a.nif': new Uint8Array(100) }), g = game({ 'Morrowind.bsa': b, 'Tribunal.bsa': b, 'Morrowind.esm': b });
  await g.SF.dropOld();
  await g.SF.dropOld(['/mwdata/Tribunal.bsa']);
  const asked = g.told.filter((m) => m.dropOld).map((m) => [...m.keys].map((k: string) => k.replace(/@.*/, '').split('/').pop()));
  assert.deepEqual(asked, [['Morrowind.bsa', 'Tribunal.bsa'], ['Morrowind.bsa']]);
});

test('nothing is written down where nobody asked for a recording', { skip }, async () => {
  const b = bsa({ 'meshes/a.nif': new Uint8Array(100).fill(1) });
  const read = async (search: string) => {
    const g = game({ 'Morrowind.bsa': b }, undefined, search), node = g.SF.mount('/mwdata/Tribunal.bsa', 'mwdata/Morrowind.bsa', b.length);
    await g.SF.preload([{ path: '/mwdata/Tribunal.bsa' }]);
    node.stream_ops.read(null, new Uint8Array(100), 0, 100, b.length - 100);
    return [...g.SF.recordedNames()];
  };
  assert.deepEqual(await read(''), []);
  assert.deepEqual(await read('?startrec=1'), ['meshes/a.nif']);
});

test('the recording names each file read, in turn, once', { skip }, async () => {
  const b = bsa({ 'meshes/a.nif': new Uint8Array(100).fill(1), 'meshes/b.nif': new Uint8Array(100).fill(2), 'meshes/c.nif': new Uint8Array(100).fill(3) });
  const g = game({ 'Morrowind.bsa': b }, undefined, '?startrec=1'), node = g.SF.mount('/mwdata/Tribunal.bsa', 'mwdata/Morrowind.bsa', b.length);
  await g.SF.preload([{ path: '/mwdata/Tribunal.bsa' }]); // into memory: a read that waits would need a worker on a thread of its own
  const at = Object.fromEntries(['a', 'b', 'c'].map((n, i) => [n, b.length - 300 + 100 * i])), read = (pos: number, n: number) => node.stream_ops.read(null, new Uint8Array(n), 0, n, pos);
  read(0, 12); read(at.c!, 100); read(at.a! + 40, 10); read(at.c! + 50, 10);
  g.SF.record(false);
  read(at.b!, 100);
  assert.deepEqual([...g.SF.recordedNames()], ['meshes/c.nif', 'meshes/a.nif']);
  g.SF.record(true);
  read(at.b!, 100);
  assert.deepEqual([...g.SF.recordedNames()], ['meshes/b.nif'], 'the next recording starts empty');
});
