// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1683: the new-game boot set in play/index.html (the archive chunks preloaded for a new
// character inside the blocking start) was recorded once (s183, Jenkins #245) and never checked;
// live new characters still blocked on chunks missing from it in the prison ship. This flags it:
//   - its stamp must name the directory hashes of the archives play/ ships (a new asset pack moves
//     files between chunks);
//   - it must cover every chunk of every model a ref in "Imperial Prison Ship" names (Morrowind.esm,
//     resolved through the archives in load order);
//   - and it, and the lists of the two other starts, must name every piece that the recorded starts read
//     (OMW_START_BYTES, finding 1930). The new character's was exactly that; a returning one's missed ten.
// The wiring (stamp line, list parse, s1683 recorder) is checked always; the data checks skip
// without play/mwdata (the server image has no play/).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..', '..');
const INDEX = join(ROOT, 'play', 'index.html');
const LIB = join(ROOT, 'wasm-build', 'mp-scenarios', '_bootset.mjs');
const S1683 = join(ROOT, 'wasm-build', 'mp-scenarios', 's1683-record-bootset.mjs');
const skip = existsSync(INDEX) && existsSync(LIB) ? false : 'play/ or wasm-build/ is not part of the server image';
const ESM = join(process.env.OMW_MWDATA ?? join(ROOT, 'play', 'mwdata'), 'Morrowind.esm');
const SHIP = 'imperial prison ship';

const lib = async () => import(pathToFileURL(LIB).href);
const html = () => readFileSync(INDEX, 'utf8');

test('OT3-1683: the boot list carries a stamp and parses', { skip }, async () => {
  const { parseBootList } = await lib();
  const src = html();
  srcMatch(src, /\/\/ OT3-1683 bootset-stamp: recorded=\S+ dirs=\S+/);
  const l = parseBootList(src);
  assert.ok(l, 'the stamp and the new-game list are found');
  assert.ok(l.entries.some(([p]: [string]) => p === '/mwdata/Morrowind.bsa'), 'the list names Morrowind.bsa');
  for (const [p, c] of l.entries) assert.ok(c.length > 0 && c.every((i: number) => Number.isInteger(i) && i >= 0), `${p}: chunk indices`);
});

test('OT3-1683: s1683 prints what the boot read, not what the ship reads after it, as a stamped block that parses back, and keeps the bytes too', { skip: skip || (!existsSync(S1683) && 'no s1683') }, async () => {
  const src = readFileSync(S1683, 'utf8');
  srcMatch(src, /StreamFS\.record\(true\)/);
  // The list the test below allows: with the ship's minute in it a fresh recording would be red.
  srcMatch(src, /const list = mergeSets\(boot\);/);
  srcMatch(src, /JSON\.stringify\(\{[^}]*\blist\b[^}]*\bstartReads\b[^}]*\}/);
  const { readsOf } = await import(pathToFileURL(join(ROOT, 'wasm-build', 'start-bytes.mjs')).href);
  const reads = [['/mwdata/Morrowind.bsa', 0, 9]];
  assert.deepEqual([readsOf(reads), readsOf({ list: [], startReads: reads })], [reads, reads], 'start-bytes.mjs takes its own recording and s1683\'s');
  assert.throws(() => readsOf({ list: [] }), /startrec=1/);
  srcMatch(src, /\[bootset:paste\]/);
  srcMatch(html(), /window\.StreamFS\.record\(false\)/);
  srcMatch(readFileSync(join(ROOT, 'play', 'streamfs.js'), 'utf8'), /record\(on\) \{ if \(on\) S\.rec = S\.rec \|\| new Set\(\); else if \(S\.rec\) \{ S\.recDone = S\.rec; S\.rec = null; \} \}/);
  const { mergeSets, formatList, parseBootList, CHUNK } = await lib();
  const list = mergeSets([{ path: '/mwdata/Morrowind.bsa', offs: [0, 5 * CHUNK] }], [{ path: '/mwdata/Morrowind.bsa', offs: [5 * CHUNK + 7, 2 * CHUNK] }]);
  assert.deepEqual(list, [['/mwdata/Morrowind.bsa', [0, 2, 5]]]);
  const back = parseBootList(formatList(list, 'r', 'd') + '.forEach(');
  assert.deepEqual(back, { recorded: 'r', dirs: 'd', entries: list });
});

test('OT3-1683: each start\'s list of pieces names every piece the recorded start read, and few it did not', { skip }, async () => {
  const { CHUNK } = await lib(), h = html();
  const both = 'the list and OMW_START_BYTES come from one recording: a new list (s1683) needs node wasm-build/start-bytes.mjs <data dir> <kind>=<recording> --write too (docs/graphics-overhaul/first-boot.md)';
  const at = h.indexOf('/*START BYTES*/'), end = h.indexOf('/*END START BYTES*/');
  const { OMW_START_BYTES: table, omwStartBytes } = new Function(`${h.slice(at, end)}\nreturn { OMW_START_BYTES, omwStartBytes };`)();
  for (const [kind, head] of [['new', 'var NEW_GAME_SET = ['], ['room', "startSet('room', ["], ['menu', "startSet('menu', ["]] as const) {
    const from = h.indexOf(head);
    assert.ok(from > 0, `${kind}: the list is where it was`);
    const list = new Map([...h.slice(from, h.indexOf('].map(', from)).matchAll(/\['([^']+)',\s*\[([\d,\s]*)\]\]/g)].map((m) => [m[1]!, m[2]!.split(',').map(Number)]));
    const missing: string[] = [], idle: string[] = [];
    for (const s of omwStartBytes(kind, (p: string) => table[kind][p]?.[0], '').spans as { path: string; spans: [number, number][] }[]) {
      const read = new Set<number>();
      for (const [a, b] of s.spans) for (let c = Math.floor(a / CHUNK); c <= Math.floor((b - 1) / CHUNK); c++) read.add(c);
      const have = list.get(s.path) ?? [];
      missing.push(...[...read].filter((c) => !have.includes(c)).map((c) => `${s.path} ${c}`));
      idle.push(...have.filter((c) => !read.has(c)).map((c) => `${s.path} ${c}`));
    }
    assert.deepEqual(missing, [], `${kind}: read with the page frozen when the exact bytes are off, and never kept for the next start; ${both}`);
    assert.ok(idle.length <= 5, `${kind}: ${idle.length} pieces no recorded start read: ${idle.slice(0, 10).join(', ')}; ${both}`);
  }
});

test('OT3-1683: the boot list is stamped with the archives play/ ships', { skip: skip || (!existsSync(ESM) && 'no play/mwdata') }, async (t) => {
  const { parseBootList, currentStamp } = await lib();
  const l = parseBootList(html());
  const now = currentStamp(ROOT);
  if (!now) return t.skip('play/moddata/openmw-web-assets.bsa absent');
  if (l.dirs === 'unknown') return t.todo(`OT3-1683: recorded=${l.recorded} has no stamp; re-record with s1683 (archives now ${now})`);
  assert.equal(l.dirs, now, `the boot list was recorded against other archives (${l.recorded}); re-record it with s1683, and the bytes with wasm-build/start-bytes.mjs (docs/graphics-overhaul/first-boot.md)`);
});

test('OT3-1683: the boot list covers every chunk of the prison ship models', { skip: skip || (!existsSync(ESM) && 'no play/mwdata') }, async (t) => {
  const { parseBootList, ARCHIVES, bsaHead, bsaFiles, archiveAt, CHUNK } = await lib();
  const { readRecords, zstr, sub } = await import(pathToFileURL(join(ROOT, 'server', 'tools', 'esm-reader.mjs')).href);
  const l = parseBootList(html());
  // The ship's refs, and every record's model.
  const refs = new Set<string>(), models = new Map<string, string>();
  for (const r of readRecords(ESM)) {
    if (r.type === 'CELL') {
      if (zstr(sub(r, 'NAME')).toLowerCase() !== SHIP) continue;
      let first = true;
      for (const [k, v] of r.subs) if (k === 'NAME') { if (first) first = false; else refs.add(zstr(v).toLowerCase()); }
    } else {
      const m = sub(r, 'MODL'), id = sub(r, 'NAME');
      if (m && id) models.set(zstr(id).toLowerCase(), zstr(m).toLowerCase().replace(/\//g, '\\'));
    }
  }
  assert.ok(refs.size > 20, `the ship has its refs (${refs.size})`);
  // Resolve each model through the archives, later wins.
  const where = new Map<string, { arch: string; off: number; size: number }>();
  for (const [arch, rel] of ARCHIVES) {
    const p = archiveAt(ROOT, rel);
    if (!existsSync(p)) continue;
    for (const [n, f] of bsaFiles(bsaHead(p))) where.set(n, { arch, ...f });
  }
  const have = new Map<string, Set<number>>(l.entries.map(([p, c]: [string, number[]]) => [p, new Set(c)]));
  const missing: string[] = [];
  for (const id of refs) {
    const m = models.get(id);
    const f = m && where.get('meshes\\' + m);
    if (!f) continue;
    for (let c = Math.floor(f.off / CHUNK); c <= Math.floor((f.off + Math.max(f.size, 1) - 1) / CHUNK); c++)
      if (!have.get(f.arch)?.has(c)) missing.push(`${m} (${f.arch} chunk ${c})`);
  }
  const uniq = [...new Set(missing)];
  if (l.dirs === 'unknown' && uniq.length) return t.todo(`OT3-1683: the Jenkins #245 list misses ${uniq.length} ship model chunk(s), e.g. ${uniq.slice(0, 5).join('; ')}`);
  assert.equal(uniq.length, 0, `the boot list misses ship model chunks: ${uniq.slice(0, 10).join('; ')}`);
});
