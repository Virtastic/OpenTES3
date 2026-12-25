// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s1871 plays HT_MineCure for two strangers (finding 480). Its verdicts hang on four of Aryon's lines, the queen's own
// script and the spell he teaches. This pins them on the retail masters (skipped without them), without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const NAME = 's1871-two-cures-for-aryons-queen.mjs';
const FILE = join(DIR, NAME);
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const src = () => readFileSync(FILE, 'utf8');

test('s1871: one scenario of that id, B casts after A, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1871-/.test(f)), [NAME]);
  srcMatch(src(), /cureUntil70\(ctx, a\)[\s\S]*A's cure moved B[\s\S]*cureUntil70\(ctx, b\)/, 'A casts, B is checked, B casts');
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /^\| s1871 \| s1871-two-cures-for-aryons-queen\.mjs \|/m, 'JOURNEY.md has the row');
});

type Info = { id: string; actor?: string; result: string; conds: { type: string; fn: string; cmp: string; name: string; value: number | null }[] };

test('s1871 on the retail masters: Aryon\'s lines, the queen\'s script, the spell and the places', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => {
    scripts: Map<string, string>; dials: Map<string, { infos: Map<string, Info> }>; refsById: Map<string, { refKey: string; cell: string }[]> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const { loadExtras } = await import('../tools/quest-plans.mjs' as string) as { loadExtras: (f: string[]) => { order: Map<string, { list: string[] }> } };
  const { readRecords, sub, zstr } = await import('../tools/esm-reader.mjs' as string) as {
    readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; sub: (r: unknown, t: string) => Buffer; zstr: (b: Buffer) => string };
  const files = defaultContentList(MW!);
  const db = load(files);
  const s = src();
  const id = (k: string) => new RegExp(`\\b${k}: '(\\d+)'`).exec(s)![1]!;
  const infos = db.dials.get('mudan-mul egg mine')!.infos;
  const line = (k: string) => { const i = infos.get(id(k)); assert.ok(i, `INFO ${k}`); assert.equal(i.actor, 'aryon', k); return i; };
  srcMatch(line('offer').result, /Journal HT_MineCure 10[\s\S]*Choice/i);
  assert.equal(line('offer').conds.length, 0, 'the offer asks nothing: no seam needed');
  srcMatch(line('taught').result, /Journal HT_MineCure 20[\s\S]*AddSpell "?cure_blight_target/i);
  assert.equal(line('taught').conds.find((c) => c.fn === '50')?.value, 1, 'choice 1');
  srcMatch(line('done').result, /Journal HT_MineCure 100/i);
  assert.equal(line('done').conds.find((c) => c.name === 'ht_minecure')?.value, 70);
  assert.ok(line('dead').conds.some((c) => c.type === '6' && c.name === 'kwama queen_mudan'), 'the dead line reads her dead count');
  const order = loadExtras(files).order.get('mudan-mul egg mine')!.list;
  assert.ok(order.indexOf(id('done')) < order.indexOf(id('dead')), 'the paying line answers before the dead line');

  srcMatch(db.scripts.get('kwamaqueenmudan')!, /GetBlightDisease == 0[\s\S]*Journal HT_MineCure 70/i, 'the queen\'s script waits for the cure');
  let cure: { effect: number; range: number } | undefined, blighted = false;
  for (const f of files) for (const r of readRecords(f)) {
    if (r.type !== 'SPEL' && r.type !== 'CREA') continue;
    const name = zstr(sub(r, 'NAME')).toLowerCase();
    if (r.type === 'SPEL' && name === 'cure_blight_target') { const e = sub(r, 'ENAM'); cure = { effect: e.readInt16LE(0), range: e.readInt32LE(4) }; }
    if (r.type === 'CREA' && name === 'kwama queen_mudan') blighted = r.subs.some(([t]) => t === 'NPCS');
  }
  assert.deepEqual(cure, { effect: 70, range: 2 }, 'Cure Blight Disease, cast at a target');
  assert.ok(blighted, 'the queen carries a disease to begin with');

  assert.deepEqual((db.refsById.get('kwama queen_mudan') ?? []).map((r) => r.cell), ['mudan-mul egg mine']);
  const places = [...s.matchAll(/name: (?:"([^"]+)"|'([^']+)'), at: \[[^\]]+\], via: '([^']+)'/g)].map((m) => [m[1] ?? m[2]!, m[3]!] as const);
  assert.equal(places.length, 2);
  for (const [name, via] of places) assert.ok((db.refsById.get(via) ?? []).some((r) => r.cell === name.toLowerCase()), `${via} has a ref in "${name}"`);
});
