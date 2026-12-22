// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s1872 plays HR_ShishiReport for a Redoran with a stranger beside them (finding 620). Its verdicts hang on four lines, the
// script the first one starts, and who stands in Shishi. Pinned here on the retail masters (skipped without them).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const NAME = 's1872-redoran-at-shishi-with-a-stranger.mjs';
const FILE = join(DIR, NAME);
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const src = () => readFileSync(FILE, 'utf8');

test('s1872: one scenario of that id, the stranger as the control, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1872-/.test(f)), [NAME]);
  srcMatch(src(), /if \(hurtB <= 0\) f\.add/, 'a stranger nobody attacks is a finding: without it an empty room would pass');
  srcMatch(src(), /relogFresh\(ctx, a[\s\S]*judged\(ctx, f, a, hurtA3/, 'the calm is checked again after a relog');
  srcMatch(src(), /const who = await sideFights\(c\);\s*if \(who\.length\) f\.add/, "a wound beside an ally who fights is a finding, somebody else's blow is not");
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /^\| s1872 \| s1872-redoran-at-shishi-with-a-stranger\.mjs \|/m, 'JOURNEY.md has the row');
});

type Info = { id: string; actor?: string; result: string; conds: { type: string; fn: string; name: string; value: number | null }[] };

test('s1872 on the retail masters: the lines, the calming script and the people', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => {
    scripts: Map<string, string>; dials: Map<string, { infos: Map<string, Info> }>; refsById: Map<string, { refKey: string; cell: string }[]> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const { readRecords, sub, zstr } = await import('../tools/esm-reader.mjs' as string) as {
    readRecords: (f: string) => Iterable<{ type: string }>; sub: (r: unknown, t: string) => Buffer; zstr: (b: Buffer) => string };
  const files = defaultContentList(MW!);
  const db = load(files);
  const s = src();
  const id = (k: string) => new RegExp(`\\b${k}: '(\\d+)'`).exec(s)![1]!;
  const infos = db.dials.get('shishi report')!.infos;
  const line = (k: string, who: string) => { const i = infos.get(id(k)); assert.ok(i, `INFO ${k}`); assert.equal(i.actor, who, k); return i; };
  const take = line('take', 'theldyn virith');
  srcMatch(take.result, /Journal HR_ShishiReport 10[\s\S]*StartScript ShishiOdirniranFights/i);
  assert.deepEqual(take.conds.map((c) => [c.name, c.value]), [['hr_kagouti', 100]], 'the only seam the line needs');
  const report = line('report', 'brerama selas');
  srcMatch(report.result, /Journal HR_ShishiReport 30[\s\S]*Player->AddItem "bk_ShishiReport" 1/i);
  assert.equal(report.conds.find((c) => c.name === 'hr_shishireport')?.value, 10);
  srcMatch(line('menu', 'theldyn virith').result, /Choice .* 1 .* 2/i);
  const paid = line('paid', 'theldyn virith');
  srcMatch(paid.result, /Journal HR_ShishiReport 100/i);
  assert.equal(paid.conds.find((c) => c.fn === '50')?.value, 1, 'choice 1');
  assert.ok(paid.conds.some((c) => c.name === 'bk_shishireport'), 'the report is asked for');

  srcMatch(db.scripts.get('shishiodirniranfights')!, /else[\s\S]*"brerama selas"->SetFight 40/i, 'a Redoran is spared by Brerama');
  const fights = new Map<string, number>();
  for (const f of files) for (const r of readRecords(f)) if (r.type === 'NPC_') fights.set(zstr(sub(r, 'NAME')).toLowerCase(), sub(r, 'AIDT')?.readUInt8(2));
  assert.equal(fights.get('brerama selas'), 90, 'hostile to everybody else: the control');

  assert.deepEqual((db.refsById.get('brerama selas') ?? []).map((r) => r.cell), ['shishi']);
  assert.deepEqual((db.refsById.get('theldyn virith') ?? []).map((r) => r.cell), ['ald velothi, outpost']);
  const places = [...s.matchAll(/name: (?:"([^"]+)"|'([^']+)'), at: \[[^\]]+\], via: '([^']+)'/g)].map((m) => [m[1] ?? m[2]!, m[3]!] as const);
  assert.equal(places.length, 2);
  for (const [name, via] of places) assert.ok((db.refsById.get(via) ?? []).some((r) => r.cell === name.toLowerCase()), `${via} has a ref in "${name}"`);
});
