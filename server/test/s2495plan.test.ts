// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2495 (findings 2910 and 1214) without a browser: its judgement on made-up recordings, and the windows and the book it opens.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, journeyRow, journeyText, scenarioExports, scenarioFile, skipWithout } from './sideplan';

type Seg = { f: number[]; ev: unknown[]; miss: unknown[][] };
interface Scen { judgeHatch(s: Seg): string | null; judgeWindows(s: Seg, slow: string[]): string | null; LISTS: [string, number, number, number, number, number][]; LINE: { kbps: number } }
const file = scenarioFile('s2495'), skip = skipWithout(file);
const load = async () => await scenarioExports(file!) as unknown as Scen;
/** 20 s of pictures, 50 ms apart, but one of `ms`. */
const seg = (ms: number, miss: unknown[][] = []): Seg => { const f: number[] = []; for (let t = 0; t < 20_000; t += t === 5000 ? ms : 50) f.push(t, 0); return { f, ev: [[0, 'cell', null, 'imperial prison ship']], miss }; };
const read = (ms: number) => [5000, ms, 'https://h/mwdata/Morrowind.bsa?v=1', 108 << 21, 9000, 0, 216 << 20];

test('s2495 judges the hatch by its reads, the windows by pictures and reads', { skip }, async () => {
  const s = await load();
  assert.equal(s.judgeHatch(seg(4000, [read(300)])), null, 'a long picture without a read is the renderer\'s');
  assert.match(s.judgeHatch(seg(4000, [read(1200)]))!, /1\.2 s.*Morrowind\.bsa@226492416 1200 ms/);
  assert.match(s.judgeHatch(seg(4000, Array.from({ length: 8 }, () => read(400))))!, /together 3\.2 s/);
  assert.equal(s.judgeWindows(seg(400, [read(300)]), []), null);
  assert.match(s.judgeWindows(seg(4116, [read(4116)]), [])!, /a read stood still for 4\.1 s.*one picture took 4\.1 s \(asset-fetch/);
  assert.match(s.judgeWindows(seg(400), ['[sfs] slow read Morrowind.bsa@216MB 412 ms cell=x pf=0 in=bookart/efoulkefirmament_wizard.dds,icons/x.dds'])!, /was waited for/);
  assert.equal(s.judgeWindows(seg(400), ['[sfs] slow read Morrowind.bsa@216MB 412 ms cell=x pf=0 in=meshes/x.nif,bookart/a.dds']), null, 'a neighbour in the piece');
  assert.match(s.judgeWindows({ f: [0, 0, 50, 0], ev: [], miss: [] }, [])!, /never ran/);
});

test('s2495: the windows are as large as it takes them, and the row stands in the journey list', { skip }, async () => {
  const { LISTS } = await load();
  assert.match(journeyText(), journeyRow('s2495'));
  for (const [win, w, h, x, y, rows] of LISTS) {
    const f = join(ROOT, 'openmw/files/data/mygui', `openmw_chargen_${({ ChargenRace: 'race', ChargenClassPick: 'class', ChargenBirth: 'birth' } as Record<string, string>)[win]}.layout`);
    if (!existsSync(f)) return;
    const t = readFileSync(f, 'utf8'), at = /type="ListBox"[^>]*position="(\d+) (\d+) (\d+) (\d+)"/.exec(t)!.slice(1).map(Number) as [number, number, number, number];
    assert.ok(t.includes(`position="0 0 ${w} ${h}"`), win);
    assert.ok(x > at[0] && x < at[0] + at[2] - 20 && y > at[1] && y + 18 * (rows - 1) < at[1] + at[3], `${win}: every click is a row of the list`);
  }
});
