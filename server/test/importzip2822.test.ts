// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2822: "Download all" writes a zip, and nothing took it back. The two scripts of the page read it here as they do there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import vm from 'node:vm';

const play = (f: string) => new URL(`../../play/${f}`, import.meta.url);
const opts = existsSync(play('spsaves.js')) ? {} : { skip: 'play/ is not part of the server image' };
type Inside = { ok: boolean; why?: string; saves?: { name: string; from: string; time: number; bytes(): Promise<Uint8Array> }[] };
type S = { savesIn(f: File): Promise<Inside>; zipStore(f: { name: string; data: Uint8Array; time?: number }[]): Uint8Array<ArrayBuffer> };
function page(): S {
  const g: Record<string, unknown> = { Blob, Response, DecompressionStream, Promise, Map, Set, Date, Array, Uint8Array, Uint32Array, ArrayBuffer, DataView, TextDecoder, TextEncoder, setTimeout, clearTimeout };
  g.globalThis = g;
  for (const f of ['spmods.js', 'spsaves.js']) vm.runInNewContext(readFileSync(play(f), 'utf8'), g);
  return g.OmwSpSaves as S;
}
const data = (n: number) => new Uint8Array(3000).fill(n);
const at = new Date(2026, 5, 9, 21, 14, 36).getTime();

test('2822: what "Download all" writes comes back whole: names, bytes, times, and which folder each lay in', opts, async () => {
  const S = page(), names = ['mw/Zack/Quicksave.omwsave', 'mw/Zack (2)/Quicksave.omwsave', 'mw/Zack/\u0418.omwsave', 'demo/Zack/1.omwsave'];
  const zip = S.zipStore([...names.map((name, i) => ({ name, data: data(i), time: at + i * 2000 })), { name: 'mw/Zack/read me.txt', data: data(9) }]);
  const r = await S.savesIn(new File([zip], 'saves.zip'));
  assert.equal(r.ok, true, r.why);
  assert.deepEqual([...r.saves!].map((s) => s.name), ['Quicksave.omwsave', 'Quicksave.omwsave', '\u0418.omwsave', '1.omwsave']);
  assert.deepEqual([...r.saves!].map((s) => s.time), [0, 1, 2, 3].map((i) => at + i * 2000));
  const from = [...r.saves!].map((s) => s.from);
  assert.equal(from[0], from[2]);
  assert.equal(new Set(from).size, 3, 'each folder is one hero');
  for (const [i, s] of [...r.saves!].entries()) assert.ok(Buffer.from(await s.bytes()).equals(Buffer.from(data(i))), names[i]);
  const other = await S.savesIn(new File([zip], 'saves of august.zip'));
  assert.notEqual(other.saves![0]!.from, from[0], 'another zip, another hero');
});

test('2822: a zip packed by somebody else, a single save, a damaged zip, and a zip without a save', opts, async () => {
  const S = page(), stored = S.zipStore([{ name: 'Zack/1.omwsave', data: data(5), time: at }]);
  // The same entry deflated, as Windows and macOS write it: method 8 and the new length, in both heads.
  const body = new Uint8Array(deflateRawSync(data(5))), n = 'Zack/1.omwsave'.length, head = stored.slice(0, 30 + n), tail = stored.slice(30 + n + 3000);
  const h = new DataView(head.buffer), t = new DataView(tail.buffer);
  h.setUint16(8, 8, true); h.setUint32(18, body.length, true);
  t.setUint16(10, 8, true); t.setUint32(20, body.length, true); t.setUint32(46 + n + 16, 30 + n + body.length, true);
  const r = await S.savesIn(new File([head, body, tail], 'x.zip'));
  assert.equal(r.ok, true, r.why);
  assert.ok(Buffer.from(await r.saves![0]!.bytes()).equals(Buffer.from(data(5))));

  const one = await S.savesIn(new File([data(7)], '1.omwsave', { lastModified: at }));
  assert.deepEqual([one.saves!.length, one.saves![0]!.name, one.saves![0]!.from, one.saves![0]!.time], [1, '1.omwsave', '', at]);

  const bad = stored.slice();
  bad[30 + n + 100]! ^= 1;
  await assert.rejects((await S.savesIn(new File([bad], 'x.zip'))).saves![0]!.bytes(), /damaged/);
  assert.match((await S.savesIn(new File([S.zipStore([{ name: 'a.txt', data: data(1) }])], 'x.zip'))).why!, /no \.omwsave/);
});
