// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2215 takes the pictures of five changes nobody has seen (OT3-1065): its plan, its page, and the switches it leans on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCEN_DIR } from './esmfacts';

const FILE = join(SCEN_DIR, 's2215-five-changes-nobody-has-seen.mjs'), PAGE = join(SCEN_DIR, '..', '..', 'play', 'index.html');
const opts = { skip: !existsSync(FILE) };

test('s2215: every picture on the page is taken by its boot, and every picture taken is on the page', opts, async () => {
  const p = await import(FILE);
  const taken: string[] = p.BOOTS.flatMap((b: any) => b.groups.flatMap((g: any) => g.shots.map((s: string) => p.fileOf(b.name, s))));
  const shown = new Set<string>(p.ROWS.flatMap((r: any) => r.pictures.map(([b, s]: string[]) => p.fileOf(b, s))));
  assert.equal(new Set(taken).size, taken.length, 'no picture is taken twice');
  for (const f of shown) assert.ok(taken.includes(f), `${f} is shown but never taken`);
  for (const f of taken) assert.ok(shown.has(f) || f === 'other-wall-bare.png', `${f} is taken but never shown`);
  for (const b of p.BOOTS) for (const g of b.groups) for (const s of g.shots) assert.ok(p.SHOTS[s], `${s} is a known picture`);
});

test('s2215: hours only go on, and nothing stands in the rain before the dry pictures are taken', opts, async () => {
  const p = await import(FILE);
  for (const b of p.BOOTS) {
    const hours = b.groups.map((g: any) => g.hour);
    assert.deepEqual(hours, [...hours].sort((x: number, y: number) => x - y), b.name);
    const rain = b.groups.findIndex((g: any) => g.weather === 'rain');
    assert.ok(rain < 0 || rain === b.groups.length - 1, `${b.name}: rain is last, or what follows is wet`);
    for (const g of b.groups) for (const s of g.shots) assert.equal(!!p.SHOTS[s].wet, g.weather === 'rain', s);
  }
  const { pose } = p.SHOTS['wall-weapon'];
  assert.deepEqual(p.SHOTS['wall-bare'].pose, pose, 'the wall is seen from one spot with the weapon and without');
});

test('s2215: a run cut short keeps its page; a part of the boots can be asked for', opts, async () => {
  const p = await import(FILE);
  const html = p.pageOf(new Set(['now-clouds.png']), ['other: <x>']);
  assert.match(html, /src="now-clouds\.png"/);
  assert.match(html, /not taken/);
  assert.match(html, /other: &lt;x>/);
  assert.deepEqual(p.planOf({ S2215_BOOTS: 'now,mournhold', S2215_MINUTES: '12' }).boots.map((b: any) => b.name), ['now', 'mournhold']);
  assert.equal(p.planOf({ S2215_MINUTES: '12' }).minutes, 12);
  // OT3-3301: the dives alone, only when they are named, and their row stands on the page only then
  assert.deepEqual(p.planOf({}).boots.map((b: any) => b.name), ['now', 'mournhold', 'other']);
  assert.deepEqual(p.planOf({ S2215_BOOTS: 'dive' }).boots.map((b: any) => b.name), ['dive']);
  assert.ok(!html.includes('under water')); assert.match(p.pageOf(new Set(['dive-dive-clear.png'])), /under water[\s\S]*src="dive-dive-clear\.png"/);
  assert.throws(() => p.planOf({ S2215_BOOTS: 'nwo' }), /none of/);
  assert.throws(() => p.planOf({ S2215_MINUTES: 'x' }), /no number/);
});

test('s2215: the page still knows the switches of the control boot', { skip: opts.skip || !existsSync(PAGE) }, async () => {
  const p = await import(FILE), page = readFileSync(PAGE, 'utf8');
  assert.equal(p.BOOTS.find((b: any) => b.name === 'other').query, '&tier=high&wind=0&aniso=2&peoplecap=1&ssao=0');
  assert.ok(page.includes('[?&]aniso=(2|4|8|16)'), 'aniso=2 is taken');
  assert.ok(page.includes('peoplecap:  { q: /[?&]peoplecap=([01])'), 'peoplecap');
  assert.ok(page.includes('[?&]ssao=(0|1|force)'), 'ssao=0');
  assert.ok(page.includes("'web people cap = true"), 'the line the boot looks for');
});
