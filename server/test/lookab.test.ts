// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-955 / OT3-956 / OT3-957 / OT3-958: the plan of s990 (the look A/B of the OT3-917 audit's four
// graphics calls), wasm-build/look-ab.mjs, without a browser: which boots, which shots and diffs,
// how variants that boot alike share a boot, and -- run through play/index.html's own settings
// block -- that every variant's URL switch writes the engine key it is meant to and nothing else,
// so a picture labelled "complevel1" was drawn with composite map level 1.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const ROOT = join(import.meta.dirname, '..', '..');
const WB = join(ROOT, 'wasm-build');
const indexPath = join(ROOT, 'play', 'index.html');
const opts = existsSync(join(WB, 'look-ab.mjs')) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const page = existsSync(join(WB, 'look-ab.mjs')) && existsSync(indexPath) ? {} : { skip: 'wasm-build/ or play/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = async (): Promise<Any> => import(join(WB, 'look-ab.mjs'));

type Cfg = Map<string, string>; // "Section/key" -> value, a later line winning as the engine reads it
/** The page's settings block, from the render size to the settings.cfg write, run as it is
 *  (webgfxsettings.test.ts runs the same slice). */
function pageSettings(search: string): Cfg {
  const html = readFileSync(indexPath, 'utf8');
  const at = html.indexOf('var rW = (typeof window!==');
  const end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const ctx: Record<string, unknown> = {
    window: {}, navigator: { deviceMemory: 8, hardwareConcurrency: 8 }, location: { search },
    ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' }, append: () => {},
    StreamFS: { engineOpts: () => [], applySetting: (s: string) => s },
  };
  vm.runInNewContext(`${html.slice(at, end)}\nthis.__out = settingsCfg;`, ctx);
  const out: Cfg = new Map();
  let sec = '';
  for (const raw of String(ctx.__out).split('\n')) {
    const line = raw.trim();
    const m = /^\[(.+)\]$/.exec(line);
    if (m) { sec = m[1] ?? ''; continue; }
    const eq = line.indexOf('=');
    if (eq > 0) out.set(`${sec}/${line.slice(0, eq).trim()}`, line.slice(eq + 1).trim());
  }
  return out;
}

test('look-ab plan: four tickets, every variant x view shot once, alike boots shared, diffs against each baseline', opts, async () => {
  const m = await lib();
  const p = m.buildPlan();
  assert.deepEqual(p.tickets, ['OT3-955', 'OT3-956', 'OT3-957', 'OT3-958']);
  const keys = p.runs.map((r: Any) => r.key);
  assert.equal(new Set(keys).size, keys.length, 'one run per boot');
  assert.equal(new Set(p.runs.map((r: Any) => r.name)).size, p.runs.length, 'each boot its own account');
  assert.equal(p.runs.length, 16);
  // The default page on high is the baseline of three tickets, and boots once.
  const base = p.runs.find((r: Any) => r.query === '&tier=high' && r.weather === 'clear');
  assert.deepEqual(base.uses.map((u: Any) => u.ticket), ['OT3-955', 'OT3-956', 'OT3-957']);
  assert.deepEqual(base.views, ['grazing', 'coast', 'bay', 'shore', 'ground', 'street', 'hill-coast', 'hill-isles'], 'spawn views first, the hill last');
  assert.deepEqual(base.still, ['ground']);
  for (const r of p.runs) {
    const spots = r.views.map((v: Any) => m.VIEWS[v].spot);
    assert.deepEqual(spots, [...spots].sort((a: string, b: string) => (a === b ? 0 : a === 'spawn' ? -1 : 1)), `${r.name}: never back from the hill`);
    assert.ok(r.name.length <= 40 && /^look\d\d-(low|mid|high)$/.test(r.name), r.name);
    assert.ok(r.query.startsWith(`&tier=${r.tier}`), r.query);
  }
  // Every ticket: each variant shot at each of its views, under <ticket>-<variant>-<view>.png.
  const files = p.shots.map((s: Any) => s.file);
  assert.equal(new Set(files).size, files.length, 'file names are unique');
  for (const t of m.TICKETS) {
    for (const v of t.variants) for (const view of t.views) {
      const s = p.shots.find((x: Any) => x.ticket === t.id && x.variant === v.name && x.view === view);
      assert.ok(s, `${t.id} ${v.name} ${view} is shot`);
      assert.equal(s.file, `${t.id.toLowerCase()}-${v.name}-${view}.png`);
      assert.equal(Boolean(s.still), (t.still ?? []).includes(view));
      assert.ok(p.runs.find((r: Any) => r.key === s.run).views.includes(view));
    }
  }
  // 958 is the only weather question; the rest are forced clear for comparability.
  for (const r of p.runs) assert.equal(r.weather, r.uses.every((u: Any) => u.ticket === 'OT3-958') ? 'foggy' : 'clear', r.name);
  // Diffs: each non-baseline variant against its baseline, per view, both shot.
  for (const d of p.pairs) assert.ok(files.includes(d.a) && files.includes(d.b) && d.a !== d.b, JSON.stringify(d));
  const pair = (t: string, v: string) => p.pairs.filter((d: Any) => d.ticket === t && d.variant === v).map((d: Any) => d.base);
  assert.deepEqual(pair('OT3-955', 'high-all'), ['high-base', 'high-base', 'high-base']);
  assert.deepEqual(pair('OT3-956', 'mid-objshadow'), ['mid-base', 'mid-base']);
  assert.deepEqual(pair('OT3-956', 'low-shadowdist768'), ['low-base', 'low-base']);
  assert.deepEqual(pair('OT3-957', 'mid-refl2'), ['mid-base', 'mid-base', 'mid-base']);
  assert.deepEqual(pair('OT3-958', 'mid-fog40960'), ['mid-fog16384', 'mid-fog16384', 'mid-fog16384']);
  assert.deepEqual(pair('OT3-956', 'low-base'), [], 'a baseline is not diffed');
  assert.ok(m.planMinutes(p) > p.runs.length * 6, 'the budget covers every boot');
});

test('look-ab selection: tickets, variants pull their baseline in, weather switches, bad input refused', opts, async () => {
  const m = await lib();
  const one = m.buildPlan({ tickets: ['955'] });
  assert.deepEqual(one.tickets, ['OT3-955']);
  assert.equal(one.runs.length, 5);
  assert.deepEqual(m.buildPlan({ tickets: ['ot3-958'] }).tickets, ['OT3-958']);
  const v = m.buildPlan({ tickets: ['OT3-955'], variants: ['high-all'] });
  assert.deepEqual(v.runs.map((r: Any) => r.uses[0].variant), ['high-base', 'high-all'], 'a kept variant pulls in what it is diffed against');
  assert.equal(v.pairs.length, 3);
  const q = m.buildPlan({ variants: ['ot3-956:mid-objshadow'] });
  assert.deepEqual(q.runs.map((r: Any) => r.uses.map((u: Any) => `${u.ticket}:${u.variant}`).join(' ')), ['OT3-956:mid-objshadow', 'OT3-956:mid-base']);
  const asIs = m.buildPlan({ weatherOn: false });
  for (const r of asIs.runs) assert.equal(r.weather, r.uses[0].ticket === 'OT3-958' ? 'foggy' : null);
  assert.equal(asIs.runs.length, 16);
  for (const r of m.buildPlan({ tickets: ['958'], fogWeather: 'ash' }).runs) assert.equal(r.weather, 'ash');
  assert.throws(() => m.buildPlan({ tickets: ['999'] }), /unknown ticket "999"/);
  assert.throws(() => m.queryOf('ultra', {}), /unknown tier/);
  assert.throws(() => m.queryOf('high', { bloom: 1 }), /no URL switch "bloom"/);
  assert.throws(() => m.queryOf('high', { vlod: '0&evil=1' }), /not an integer/);
  assert.equal(m.queryOf('high', { vlod: 0, complevel: 1, compres: 1024 }), '&tier=high&complevel=1&compres=1024&vlod=0');
  assert.equal(m.queryOf('low', { vlod: -1 }), '&tier=low&vlod=-1');
});

test('look-ab helpers: rest hours, face targets, the settings read back, the contact sheet', opts, async () => {
  const m = await lib();
  assert.equal(m.restHoursTo(9, 12), 3);
  assert.equal(m.restHoursTo(20, 12), 16);
  assert.equal(m.restHoursTo(11.9, 12), 0);
  assert.equal(m.restHoursTo(23.95, 0), 0);
  assert.equal(m.restHoursTo(NaN, 12), 0);
  assert.deepEqual(m.faceTarget('coast', { x: -12288, y: -69632, z: 87 }), { x: -21288, y: -68132, z: 187 });
  assert.deepEqual(m.faceTarget('hill-isles', { x: -7737, y: -59620, z: 2800 }), { x: 6000, y: -66000, z: 1300 });
  assert.throws(() => m.faceTarget('nowhere', { x: 0, y: 0, z: 0 }), /unknown view/);
  const cfg = '[Terrain]\ncomposite map level = 1\nvertex lod mod = -1\n[Shadows]\nobject shadows = false\n[Water]\nreflection detail = 0\n[Fog]\ndistant land fog start = 12288\ndistant land fog end = 16384\n[Video]\ngamma = 1.2\n';
  const picked = m.pickSettings(cfg);
  assert.deepEqual(picked, { 'Terrain/composite map level': '1', 'Terrain/vertex lod mod': '-1', 'Shadows/object shadows': 'false',
    'Water/reflection detail': '0', 'Fog/distant land fog start': '12288', 'Fog/distant land fog end': '16384' });
  assert.deepEqual(m.settingsMismatch({ complevel: 1, vlod: -1 }, picked), []);
  assert.deepEqual(m.settingsMismatch({ objshadow: 1, compres: 1024 }, picked),
    ['[Shadows] object shadows = false, wanted true', '[Terrain] composite map resolution = (absent), wanted 1024']);
  const p = m.buildPlan({ tickets: ['957'] });
  const rows = p.shots.map((s: Any, i: number) => ({ ...s, frameP50: 10 + i, ssim: 0.9, diffShare: 0.05, ...(i === 0 ? { error: 'not at the hill' } : {}) }));
  const html = m.contactSheet(p, rows);
  assert.equal((html.match(/<img /g) ?? []).length, p.shots.length - 1);
  assert.match(html, /<h2>OT3-957: /);
  assert.match(html, /class="e">not at the hill</);
  assert.ok(!/<h2>OT3-955/.test(html), 'only the tickets in the plan');
});

test('look-ab variants through the page: each switch writes its engine key, and nothing else moves against the baseline', page, async () => {
  const m = await lib();
  const p = m.buildPlan();
  // A switch that moves a second key on purpose: ?fogend=N writes the start as 0.75 N too.
  const ALSO: Record<string, string[]> = { fogend: ['Fog/distant land fog start'] };
  for (const r of p.runs) {
    const cfg = pageSettings(`?stream${r.query}`);
    for (const e of m.expectedSettings(r.params)) assert.equal(cfg.get(`${e.section}/${e.key}`), e.value, `${r.name} ${r.query}: [${e.section}] ${e.key}`);
    const base = pageSettings(`?stream&tier=${r.tier}`);
    const moved = [...new Set([...cfg.keys(), ...base.keys()])].filter((k) => cfg.get(k) !== base.get(k)).sort();
    const want = Object.keys(r.params).flatMap((k) => [`${m.SETTING_OF[k][0]}/${m.SETTING_OF[k][1]}`, ...(ALSO[k] ?? [])]);
    // A switch whose value is the tier's default moves nothing (none planned): every planned one moves its key.
    assert.deepEqual(moved, [...new Set(want)].sort(), `${r.name} ${r.query}: the keys that differ from the default ${r.tier} page`);
  }
  // The baselines are what the tickets describe: sky-only water, no object shadows, the engine's
  // composite maps (no key written), vertex lod mod -1, the 16384 fog reference, low's 512 shadows.
  const high = pageSettings('?stream&tier=high'), low = pageSettings('?stream&tier=low');
  assert.equal(high.get('Water/reflection detail'), '0');
  assert.equal(high.get('Shadows/object shadows'), 'false');
  assert.equal(high.get('Terrain/composite map level'), undefined);
  assert.equal(high.get('Terrain/composite map resolution'), undefined);
  assert.equal(high.get('Terrain/vertex lod mod'), '-1');
  assert.equal(pageSettings('?stream&tier=mid').get('Fog/distant land fog end'), '16384');
  assert.equal(low.get('Shadows/maximum shadow map distance'), '512');
});

test('s990 is wired: a MEASURE_ON scenario over the look-ab plan, its id unique, documented', opts, () => {
  const s = readFileSync(join(WB, 'mp-scenarios', 's990-look-ab.mjs'), 'utf8');
  assert.match(s, /if \(!measuring\(\)\) \{ ctx\.log\('SKIP: a measurement scenario/);
  assert.match(s, /from '\.\.\/look-ab\.mjs'/);
  assert.match(s, /from '\.\.\/image-diff\.mjs'/);
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /\[time\]\\nscale = 0/);
  assert.match(s, /harness-out', 'look-ab'/);
  const ids = readdirSync(join(WB, 'mp-scenarios')).filter((f) => /^s990[-.]/.test(f));
  assert.deepEqual(ids, ['s990-look-ab.mjs'], 'the id is unique');
  assert.match(readFileSync(join(WB, 'mp-scenarios', 'JOURNEY.md'), 'utf8'), /\| s990 \| s990-look-ab\.mjs \| MEASUREMENT/);
  assert.match(readFileSync(join(ROOT, 'docs', 'MEASUREMENTS.md'), 'utf8'), /\| OT3-955[^\n]*SCENARIOS="s990"[^\n]*look-ab\/index\.json/);
});
