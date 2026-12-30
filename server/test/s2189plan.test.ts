// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2189 judges finding 1512 from pictures: a body in the box counts, noise is not judged, the control must be empty; the place
// is open land of the right length, and _pagecfg.mjs puts a setting into what the page itself makes of its address.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { ROOT, SCEN_DIR } from './esmfacts';

const NAME = 's2189-a-friend-across-the-land.mjs', FILE = join(SCEN_DIR, NAME);
const opts = { skip: !existsSync(FILE) };
type At = { x: number; y: number }; type Img = { width: number; height: number; data: Uint8Array };
interface Plan { median3: (i: Img[]) => Img; changed: (a: Img, b: Img | Img[]) => number; judge: (s: { there: number; still: number }, w: boolean) => string | null;
  VIEWER: At; FRIEND: At; AWAY: At; PLACES: number; PRICE_BOTS: number; priceOf: (r: { places: number; p50: number; draws: number; far: number }[]) => { not?: string; people?: number; draws?: number; ms?: number; each?: number };
  lost: (looks: (string | number)[][][], places?: number) => number; RANGE: number; LAND: number; SIDE: number; BOX: { x: number; y: number; w: number; h: number }; BOTS: number }
const plan = async () => await import(FILE) as Plan;
const img = (paint: (x: number, y: number) => number): Img => {
  const width = 400, height = 200, data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.fill(paint(x, y), (y * width + x) * 4, (y * width + x) * 4 + 4);
  return { width, height, data };
};

test('s2189: a body where B stands counts, noise and the crosshair do not', opts, async () => {
  const p = await plan(), empty = img(() => 90), at = (cx: number) => img((x, y) => (Math.abs(x - cx) < 5 && Math.abs(y - 100) < 13 ? 30 : 90));
  assert.ok(p.changed(empty, at(150)) > 150, 'B, 50 pixels left of the middle');
  assert.equal(p.changed(empty, at(200)), 0, 'the crosshair');
  assert.equal(p.changed(empty, p.median3([empty, at(150), empty])), 0, 'one picture of three with somebody running by');
  const post = img((x, y) => (x === 150 && Math.abs(y - 100) < 30 ? 60 : 90)); // the weather went on: a post's edge, no body
  assert.equal(p.changed(at(150), [empty, empty]), p.changed(at(150), empty));
  assert.equal(p.changed(post, [empty, post]), 0, 'what is there without B as well is not B');
  assert.equal(p.judge({ there: 150, still: 3 }, true), null);
  assert.throws(() => p.judge({ there: 4, still: 3 }, true), /is not drawn/);
  assert.equal(p.judge({ there: 4, still: 3 }, false), null);
  assert.throws(() => p.judge({ there: 150, still: 3 }, false), /far players = 0/);
  assert.match(p.judge({ there: 150, still: 60 }, true)!, /not still/);
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => f.startsWith('s2189-')), [NAME]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2189 | ${NAME} |`), 'a row in JOURNEY.md');
});

test('s2189: B is past the range, before the land ends, in a cell A has, and in the box; no near bot is', opts, async () => {
  const p = await plan(), off = (b: At) => Math.hypot(b.x - p.VIEWER.x, b.y - p.VIEWER.y), cell = (n: number) => Math.floor(n / 8192);
  assert.ok(off(p.FRIEND) > p.RANGE * 1.1 && off(p.FRIEND) * 1.12 < p.LAND, String(off(p.FRIEND)));
  for (const b of [p.FRIEND, p.AWAY]) assert.ok(Math.abs(cell(b.x) - cell(p.VIEWER.x)) <= 1 && Math.abs(cell(b.y) - cell(p.VIEWER.y)) <= 1);
  for (const fov of [60]) { // vertical, of 1080 lines; seen at x -60 to -46 of 993 lines
    const px = -(p.SIDE / off(p.FRIEND)) * 540 / Math.tan((fov * Math.PI) / 360);
    assert.ok(px - 8 > p.BOX.x && px + 8 < p.BOX.x + p.BOX.w, `${fov}: ${px}`);
  }
  const dir = (b: At) => Math.atan2(b.y - p.VIEWER.y, b.x - p.VIEWER.x) * 180 / Math.PI;
  let far = 1; // B
  for (let i = 0; i < p.BOTS; i++) { // soak.ts layoutPos, cluster, round the middle of -2,-9
    const r = 1800 * Math.sqrt(i / (p.BOTS - 1)), th = i * 2.399963229728653, b = { x: -12_288 + r * Math.cos(th), y: -69_632 + r * Math.sin(th) };
    if (off(b) > p.RANGE && off(b) < p.LAND) far++; else assert.ok(Math.abs(dir(b) - dir(p.FRIEND)) > 8, `bot ${i} is drawn in the box`);
  }
  assert.ok(far >= 8, `${far} far bodies`);
});

// OT3-3529: S2189_PRICE=5,24,24,5.
test('s2189, the price of far people: more people drawn or no verdict; the crowd stands past the range and in the picture', opts, async () => {
  const p = await plan(), run = (places: number, p50: number, draws: number, far = 27) => ({ places, p50, draws, far });
  const good = p.priceOf([run(5, 20, 700), run(24, 30, 1100), run(24, 32, 1080), run(5, 21, 710)]);
  assert.deepEqual([good.not, good.people, good.draws, good.ms, good.each], [undefined, 19, 385, 10.5, 10.5 / 19]);
  assert.match(p.priceOf([run(5, 20, 700), run(24, 20, 705)]).not!, /only 5 draws more/);
  assert.match(p.priceOf([run(5, 20, 700), run(24, 30, NaN)]).not!, /not counted/);
  assert.match(p.priceOf([run(5, 20, 700), run(24, 30, 1100, 12)]).not!, /12 people/);
  assert.match(p.priceOf([run(24, 20, 700)]).not!, /one number/);
  const dir = (x: number, y: number) => Math.atan2(y - p.VIEWER.y, x - p.VIEWER.x) * 180 / Math.PI;
  let far = 0;
  for (let i = 0; i < p.PRICE_BOTS; i++) { // soak.ts layoutPos, as below
    const r = 1800 * Math.sqrt(i / (p.PRICE_BOTS - 1)), th = i * 2.399963229728653, x = -12_288 + r * Math.cos(th), y = -69_632 + r * Math.sin(th), d = Math.hypot(x - p.VIEWER.x, y - p.VIEWER.y);
    if (d > p.RANGE && d < p.LAND * 0.9) far++;
    assert.ok(Math.abs(dir(x, y) - dir(p.FRIEND.x, p.FRIEND.y)) < 35, `bot ${i} is out of the picture`);
  }
  assert.ok(far >= 24, `${far} past the range`);
  // OT3-3725: a place counts as lost when somebody nearer has it and the loser is still out there
  const at = (...d: number[]) => d.map((x, i) => [String(i), x]);
  assert.equal(p.lost([at(1, 2, 3, 4, 5, 6), at(1, 2, 3, 4, 6, 5), at(1, 2, 3, 4, 6, 5)]), 1);
  assert.equal(p.lost([at(1, 2, 3), at(3, 2, 1)]), 0, 'fewer people than places');
  assert.equal(p.lost([at(1, 2, 3, 4, 5, 6), at(1, 2, 3, 4)]), 0, 'gone altogether');
  if (existsSync(PAGE)) assert.match(readFileSync(PAGE, 'utf8'), new RegExp(`\\n +low: [^\\n]* farPlayers: '${p.PLACES}',`), 'the first picture is taken with what the page gives low');
});

const PAGE = join(ROOT, 'play', 'index.html'), STREAM = join(ROOT, 'play', 'streamfs.js');
test('_pagecfg: a row more in what the page lays over its settings', { skip: opts.skip || !existsSync(PAGE) || !existsSync(STREAM) }, async () => {
  const { settingsScript } = await import(join(SCEN_DIR, '_pagecfg.mjs')) as { settingsScript: (r: string[][]) => string };
  const own = { engineOpts(s: string) { return this === own && s.includes('atlas') ? [['Models', 'texture atlas', 'true']] : []; } };
  const win: { StreamFS?: typeof own } = {};
  vm.runInNewContext(settingsScript([['Game', 'far players', '0']]), { window: win });
  win.StreamFS = own;
  assert.equal(JSON.stringify(win.StreamFS.engineOpts('?atlas=1')), '[["Models","texture atlas","true"],["Game","far players","0"]]');
  assert.match(readFileSync(STREAM, 'utf8'), /^ {2}window\.StreamFS = \{/m);
  const html = readFileSync(PAGE, 'utf8');
  assert.match(html, /StreamFS\.engineOpts\(location\.search\)\.forEach\(function\(o\)\{\s*settingsCfg = StreamFS\.applySetting\(settingsCfg, o\[0\], o\[1\], o\[2\]\);/);
  assert.ok(html.includes("'far players = ' + TIER.farPlayers"));
});
