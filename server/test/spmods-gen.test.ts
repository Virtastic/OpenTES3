// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-293 s303: the harness's from-scratch test mods (wasm-build/mp-scenarios/_spmods.mjs)
// read back by the readers the product uses: the TES3 header reader (core/esm.ts + modlib),
// the BSA writer/reader (core/bsa-pack.ts, byte for byte), the server's zip reader
// (core/zip.ts) and the browser's (play/spmods.js zipEntries/zipStream/pickRoot), and the
// single-player boot cfg (play/spmods.js buildCfg with the real modlib).
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { readMasters } from '../src/core/esm';
import { readBsaNames, writeBsa } from '../src/core/bsa-pack';
import { listEntries, readEntry } from '../src/core/zip';
import * as modlib from '../src/modlib/index';

const ROOT = join(import.meta.dirname, '..', '..');
const GEN = join(ROOT, 'wasm-build', 'mp-scenarios', '_spmods.mjs');
const SPMODS = join(ROOT, 'play', 'spmods.js');
const opts = existsSync(GEN) && existsSync(SPMODS) ? {} : { skip: 'wasm-build/ and play/ are not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const gen = async (): Promise<Any> => import(GEN);
const tmp = (): string => tmpDir('s303-gen-');
function loadSpMods(): Any {
  const g: Record<string, unknown> = { Blob, TextDecoder, TextEncoder, DecompressionStream, Uint8Array, Map, Set, Promise, Date, JSON, Math, DOMException,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } };
  g.globalThis = g;
  vm.runInNewContext(readFileSync(SPMODS, 'utf8'), g);
  return g.OmwSpMods;
}

// Every record and sub-record of a TES3 file, lengths checked to the last byte (the rule
// ESMReader enforces: a sub-record never runs past its record, a record never past the file).
function walk(b: Buffer): { tag: string; subs: { tag: string; data: Buffer }[] }[] {
  const out = [];
  let o = 0;
  while (o < b.length) {
    assert.ok(o + 16 <= b.length, `record head cut short at ${o}`);
    const tag = b.toString('latin1', o, o + 4), size = b.readUInt32LE(o + 4), end = o + 16 + size;
    assert.ok(end <= b.length, `${tag} at ${o} claims ${size} bytes past the end`);
    const subs = [];
    for (let p = o + 16; p < end;) {
      assert.ok(p + 8 <= end, `${tag}: sub-record head cut short`);
      const st = b.toString('latin1', p, p + 4), n = b.readUInt32LE(p + 4);
      assert.ok(p + 8 + n <= end, `${tag}/${st} runs past its record`);
      subs.push({ tag: st, data: b.subarray(p + 8, p + 8 + n) });
      p += 8 + n;
    }
    out.push({ tag, subs });
    o = end;
  }
  return out;
}

test('tes3Plugin: a TES3 header the product reads, then well-formed GLOB records', opts, async () => {
  const G = await gen();
  const buf: Buffer = G.tes3Plugin({ description: 'unit', globals: [{ id: 's303_x', value: 11 }, { id: 's303_order', value: 2 }] });
  const recs = walk(buf);
  assert.deepEqual(recs.map((r) => r.tag), ['TES3', 'GLOB', 'GLOB']);
  const hedr = recs[0]!.subs[0]!;
  assert.equal(hedr.tag, 'HEDR');
  assert.equal(hedr.data.length, 300);
  assert.ok(Math.abs(hedr.data.readFloatLE(0) - 1.3) < 1e-6);
  assert.equal(hedr.data.readUInt32LE(296), 2, 'HEDR record count');
  assert.ok(buf.includes(G.TOKEN), 'the token is in the plugin bytes');
  const g = recs[1]!.subs;
  assert.deepEqual(g.map((s) => s.tag), ['NAME', 'FNAM', 'FLTV']);
  assert.equal(g[0]!.data.toString('latin1'), 's303_x\0');
  assert.equal(g[1]!.data.toString('latin1'), 'f');
  assert.equal(g[2]!.data.readFloatLE(0), 11);
  assert.equal(recs[2]!.subs[2]!.data.readFloatLE(0), 2);

  const dir = tmp(), p = join(dir, 'a.esp');
  writeFileSync(p, buf);
  assert.deepEqual(readMasters(p), []);
  assert.deepEqual(modlib.parseMasters(new Uint8Array(buf)), []);
  assert.equal(modlib.tes3BodySize(new Uint8Array(buf)), recs[0]!.subs.reduce((n, s) => n + 8 + s.data.length, 0));
  // The masters path, so the header layout is checked where it carries data too.
  const withM: Buffer = G.tes3Plugin({ masters: [{ name: 'Other.esm', size: 5 }], globals: [] });
  writeFileSync(p, withM);
  assert.deepEqual(readMasters(p), ['Other.esm']);
  assert.deepEqual(walk(withM).map((r) => r.tag), ['TES3']);
});

test('bsa: byte for byte what core/bsa-pack.ts writes, and the data reads back', opts, async () => {
  const G = await gen();
  const files = [{ name: 's303/inbsa.txt', bytes: G.textFile('in bsa') }, { name: 'S303\\Other.TXT', bytes: Buffer.from('xyz') }];
  const mine: Buffer = G.bsa(files);
  const dir = tmp();
  const src = files.map((f, i) => { const p = join(dir, `f${i}`); writeFileSync(p, f.bytes); return { name: f.name, path: p, size: f.bytes.length }; });
  const out = join(dir, 'ref.bsa');
  assert.deepEqual(await writeBsa(out, src), [out]);
  assert.ok(mine.equals(readFileSync(out)), 'the in-memory BSA differs from writeBsa');
  const names = readBsaNames(mine);
  assert.deepEqual(names.map((n) => n.name).sort(), ['s303\\inbsa.txt', 's303\\other.txt']);
  // The data block: offsets are relative to its start (12 + hashOffset + 8 * count).
  const count = mine.readUInt32LE(8), dataAt = 12 + mine.readUInt32LE(4) + 8 * count;
  for (let i = 0; i < count; i++) {
    const size = mine.readUInt32LE(12 + 8 * i), off = mine.readUInt32LE(16 + 8 * i);
    const want = files.find((f) => f.name.replace(/\//g, '\\').toLowerCase() === names[i]!.name)!.bytes;
    assert.ok(mine.subarray(dataAt + off, dataAt + off + size).equals(want), `${names[i]!.name} data`);
  }
});

test('zip: the server reader and the browser reader both get the files back', opts, async () => {
  const G = await gen();
  const set = G.s303Mods();
  const z: Buffer = G.zip(set.lua.files);
  const dir = tmp(), p = join(dir, 'm.zip');
  writeFileSync(p, z);
  const ents = listEntries(p);
  assert.deepEqual(ents.map((e) => e.path), set.lua.files.map((f: Any) => f.rel));
  for (const [i, e] of ents.entries()) assert.ok(readEntry(p, e).equals(set.lua.files[i].bytes), `${e.path} (core/zip.ts)`);

  const M = loadSpMods(), blob = new Blob([z]);
  const r = await M.zipEntries(blob);
  assert.equal(r.ok, true, r.why);
  const pick = M.pickRoot(modlib, r.entries);
  assert.equal(pick.ok, true, pick.why);
  assert.equal(pick.root, '');
  assert.deepEqual([...pick.files.map((f: Any) => f.rel)], set.lua.files.map((f: Any) => f.rel));
  for (const f of pick.files) {
    const got = Buffer.from(await new Response(await M.zipStream(blob, f.src)).arrayBuffer());
    assert.ok(got.equals(set.lua.files.find((x: Any) => x.rel === f.rel).bytes), `${f.rel} (spmods.js)`);
  }
});

test('luaMod + parseProbe: the script names every global and file, the probe line parses', opts, async () => {
  const G = await gen();
  const set = G.s303Mods();
  const lua = set.lua.files[1].bytes.toString('latin1');
  for (const id of set.globals) assert.ok(lua.includes(JSON.stringify(id)), id);
  for (const f of set.files) assert.ok(lua.includes(JSON.stringify(f)), f);
  srcMatch(set.lua.files[0].bytes.toString('latin1'), /^GLOBAL: scripts\/s303\/probe\.lua$/m);
  const line = `[log] [scripts/s303/probe.lua]:\t${G.PROBE_TAG} g.s303_a=11 g.s303_b=nil g.s303_order=2 f.s303/loose.txt=${set.expect['s303/loose.txt']} f.s303/inbsa.txt=missing`;
  assert.deepEqual(G.parseProbe(line), { g: { s303_a: '11', s303_b: 'nil', s303_order: '2' },
    f: { 's303/loose.txt': set.expect['s303/loose.txt'], 's303/inbsa.txt': 'missing' } });
  assert.equal(G.fileSig(Buffer.from([1, 2, 3])), '3:6');
  // Nothing the probe prints contains the token.
  assert.ok(!line.includes(G.TOKEN));
  for (const kind of ['plugins', 'lua', 'loose', 'bsa']) for (const f of set[kind].files) assert.ok(f.bytes.includes(G.TOKEN), `${kind}: ${f.rel} has no token`);
});

test('the s303 set through the boot cfg: plugins in order, the scripts, the data dirs, the archive', opts, async () => {
  const G = await gen();
  const set = G.s303Mods(), M = loadSpMods();
  const mods = ['plugins', 'lua', 'loose', 'bsa'].map((k) => {
    const list = set[k].files.map((f: Any) => ({ p: f.rel, s: f.bytes.length }));
    return Object.assign(M.describe(modlib, modlib.slugify(set[k].name), set[k].name, '', list), { fileList: list });
  });
  const base = { dataDir: '/gamedata', content: ['openmw-template.omwgame', 'Land.esp', 'ExampleSuite.omwaddon'], archives: [] };
  const lines = ['data=/gamedata', ...base.content.map((c) => 'content=' + c)];
  const cfg = (ms: Any[]): string[] => M.buildCfg(modlib, lines, { base, pack: null, operatorMods: [], operator: {}, playerMods: ms, playerRoot: '/omwspmods', safe: false }).lines;
  const c1: string[] = [...cfg(mods)];
  assert.deepEqual(c1.filter((l) => l.startsWith('content=')).map((l) => l.slice(8)),
    [...base.content, 's303-a.esp', 's303-b.omwaddon', 's303.omwscripts']);
  for (const m of mods) assert.ok(c1.includes('data=/omwspmods/' + m.slug), `data dir for ${m.name}`);
  assert.ok(c1.includes('fallback-archive=s303.bsa'));
  // Reorder the two plugins (as the manager's Up/Down) and switch one off.
  const doc = { version: 2, entries: [], mods };
  const moved = M.movePlugin(doc, 0, 1, 0);
  assert.deepEqual([...cfg(moved.mods)].filter((l) => /^content=s303-/.test(l)), ['content=s303-b.omwaddon', 'content=s303-a.esp']);
  moved.mods[0].plugins[1].enabled = false;
  assert.deepEqual([...cfg(moved.mods)].filter((l) => /^content=s303-/.test(l)), ['content=s303-b.omwaddon']);
});
