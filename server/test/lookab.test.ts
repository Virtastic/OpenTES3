// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-955 / OT3-956 / OT3-957 / OT3-958: the plan of s990 (the look A/B of the OT3-917 audit's four
// graphics calls), wasm-build/look-ab.mjs, without a browser: which boots, which shots and diffs,
// how variants that boot alike share a boot, and -- run through play/index.html's own settings
// block -- that every variant's URL switch writes the engine key it is meant to and nothing else,
// so a picture labelled "complevel1" was drawn with composite map level 1.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { withPageFns } from './pagecut';

const ROOT = join(import.meta.dirname, '..', '..');
const WB = join(ROOT, 'wasm-build');
const indexPath = join(ROOT, 'play', 'index.html');
const opts = existsSync(join(WB, 'look-ab.mjs')) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const page = existsSync(join(WB, 'look-ab.mjs')) && existsSync(indexPath) ? {} : { skip: 'wasm-build/ or play/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = async (): Promise<Any> => import(join(WB, 'look-ab.mjs'));

/** play/streamfs.js's own StreamFS (engineOpts, applySetting), run as streamfs-engineopts.test.mjs does. */
function streamFs(): Any {
  const window: Any = {};
  vm.runInNewContext(readFileSync(join(ROOT, 'play', 'streamfs.js'), 'utf8'), { window, location: { search: '' }, navigator: {}, console });
  return window.StreamFS;
}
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
    StreamFS: streamFs(),
  };
  // The engine switches from the URL (OT3-964 ?meshalpha=) go through StreamFS as the page writes them.
  vm.runInNewContext(`${withPageFns(html, html.slice(at, end))}\nStreamFS.engineOpts(location.search).forEach(function(o){ settingsCfg = StreamFS.applySetting(settingsCfg, o[0], o[1], o[2]); });\nthis.__out = settingsCfg;`, ctx);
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

test('look-ab plan: every ticket, every variant x view shot once, alike boots shared, diffs against each baseline', opts, async () => {
  const m = await lib();
  const p = m.buildPlan();
  assert.deepEqual(p.tickets, ['OT3-955', 'OT3-956', 'OT3-957', 'OT3-958', 'OT3-925', 'OT3-918', 'OT3-964', 'OT3-1108', 'OT3-1104', 'OT3-1126', 'OT3-1175', 'OT3-1110', 'OT3-1110-dusk', 'OT3-1110-night', 'OT3-1131', 'OT3-1185', 'OT3-2612', 'OT3-1192', 'OT3-1157', 'OT3-1199', 'OT3-1216', 'OT3-1186', 'OT3-1186-dusk', 'OT3-1186-dawn', 'OT3-2489', 'OT3-1115', 'OT3-1306', 'OT3-1335', 'OT3-1170', 'OT3-1174', 'OT3-1260']);
  const keys = p.runs.map((r: Any) => r.key);
  assert.equal(new Set(keys).size, keys.length, 'one run per boot');
  assert.equal(new Set(p.runs.map((r: Any) => r.name)).size, p.runs.length, 'each boot its own account');
  assert.equal(p.runs.length, 83); // OT3-2612's two (+2); OT3-1123: ?meshsmooth=1 (+1); OT3-2489: ?volfog=1 on low (+1); // OT3-1192's base is ?ssao=0 since SSAO is on by default (+1); OT3-1110 (+4) and OT3-1170 (+2) on top of the Group C plan; // + OT3-1131 part 2: ?meshmerge=0, ?meshrepair=0, ?meshfoliage=1; + OT3-1175: Overcast x2 and Clear ?wxlight=0 (the Clear default is the noon base boot); + OT3-1185's two; + OT3-1192's ?ssao=1 (its Overcast base is OT3-1175's Overcast default boot); + OT3-1157's two; + OT3-1199's three (its bases shared) and OT3-1216's five rain boots; + OT3-1186's eight (ash x4, dusk x2, dawn x2) and OT3-1115's two; + OT3-1306 (9) and OT3-1335 (4), the realistic water on against off; + OT3-1170's two
  // The default page on high at the scenario's hour is the baseline of five tickets, and boots once
  // (OT3-925's base is the same page at the sun's hour: another boot).
  const base = p.runs.find((r: Any) => r.query === '&tier=high' && r.weather === 'clear' && r.hour === null);
  assert.deepEqual(base.uses.map((u: Any) => u.ticket), ['OT3-955', 'OT3-956', 'OT3-957', 'OT3-918', 'OT3-1175', 'OT3-1110', 'OT3-1157', 'OT3-1199']);
  assert.deepEqual(base.views, ['inland', 'grazing', 'coast', 'bay', 'shore', 'ground', 'street', 'hill-coast', 'hill-isles', 'balmora-street', 'glass-closeup', 'vivec-walls'], 'spawn views first, the hill, then Balmora, the glass (OT3-1199) and Vivec (OT3-1157)');
  assert.deepEqual(base.still, ['ground']);
  assert.deepEqual(base.path, ['inland', 'grazing', 'coast', 'bay', 'shore', 'ground', 'street', 'hill-coast', 'hill-isles', 'balmora-street', 'glass-closeup', 'vivec-walls'],
    'the baseline poses at the same views as before OT3-918 (inland was passed unshot; it is shot now; OT3-1157 and OT3-1199 add Balmora, the glass and Vivec at the end)');
  for (const r of p.runs) {
    const spots = r.path.map((v: Any) => m.VIEWS[v].spot);
    const visits = spots.filter((x: string, i: number) => i === 0 || spots[i - 1] !== x);
    assert.equal(new Set(visits).size, visits.length, `${r.name}: never back to a spot (${visits.join(' > ')})`);
    if (spots.includes('spawn')) assert.equal(spots[0], 'spawn', `${r.name}: the spawn views first`);
    assert.ok(r.name.length <= 40 && /^look\d\d-(low|mid|high)$/.test(r.name), r.name);
    assert.ok(r.query.startsWith(`&tier=${r.tier}`), r.query);
    for (const v of r.views) assert.ok(r.path.includes(v), `${r.name}: ${v} is on the path`);
    assert.deepEqual(r.path, m.pathOf(r.views));
  }
  // A run reaches each view after the same steps as every other run that shoots it.
  for (const s of p.shots) {
    const prefixes = p.runs.filter((r: Any) => r.views.includes(s.view))
      .map((r: Any) => r.path.slice(0, r.path.indexOf(s.view) + 1).filter((v: string) => m.VIEWS[v].spot === m.VIEWS[s.view].spot).join('>'));
    assert.equal(new Set(prefixes).size, 1, `${s.view}: one way there (${[...new Set(prefixes)].join(' | ')})`);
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
  // 958 (fog), 1216 (wetness in rain), 1186 (an ash storm in the Ashlands and Foggy at dawn on the
  // Bitter Coast) and 1192 (Overcast) ask their weather; OT3-1175 names its weather per variant
  // (Overcast and Clear); OT3-1260's storm is an ash storm. The rest are forced clear for comparability.
  const askedWeather: Record<string, string> = { 'OT3-958': 'foggy', 'OT3-1216': 'rain', 'OT3-1186': 'ash', 'OT3-1186-dawn': 'foggy', 'OT3-1192': 'overcast', 'OT3-1260': 'ash' };
  for (const r of p.runs) {
    const asked = new Set(r.uses.map((u: Any) => (u.ticket === 'OT3-1175' && u.variant.includes('overcast') ? 'overcast' : askedWeather[u.ticket] ?? 'clear')));
    assert.equal(asked.size, 1, `${r.name}: one weather`);
    assert.equal(r.weather, [...asked][0], r.name);
  }
  // Diffs: each non-baseline variant against its baseline, per view, both shot.
  for (const d of p.pairs) assert.ok(files.includes(d.a) && files.includes(d.b) && d.a !== d.b, JSON.stringify(d));
  const pair = (t: string, v: string) => p.pairs.filter((d: Any) => d.ticket === t && d.variant === v).map((d: Any) => d.base);
  assert.deepEqual(pair('OT3-955', 'high-all'), ['high-base', 'high-base', 'high-base']);
  assert.deepEqual(pair('OT3-956', 'mid-objshadow'), ['mid-base', 'mid-base']);
  assert.deepEqual(pair('OT3-956', 'low-shadowdist768'), ['low-base', 'low-base']);
  assert.deepEqual(pair('OT3-957', 'mid-refl2'), ['mid-base', 'mid-base', 'mid-base']);
  assert.deepEqual(pair('OT3-958', 'mid-fog40960'), ['mid-fog24576', 'mid-fog24576', 'mid-fog24576']);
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
  for (const r of asIs.runs) assert.equal(r.weather, r.uses[0].ticket === 'OT3-958' ? 'foggy' : r.uses[0].ticket === 'OT3-1175' ? r.uses[0].variant.includes('overcast') ? 'overcast' : 'clear' : r.uses[0].ticket === 'OT3-1192' ? 'overcast' : r.uses[0].ticket === 'OT3-1216' ? 'rain' : r.uses[0].ticket === 'OT3-1186' ? 'ash' : r.uses[0].ticket === 'OT3-1186-dawn' ? 'foggy' : r.uses[0].ticket === 'OT3-1260' ? 'ash' : null);
  assert.equal(asIs.runs.length, 84, 'OT3-1175 names its weather per variant, so its Clear default is not the as-is base boot');
  for (const r of m.buildPlan({ tickets: ['958'], fogWeather: 'ash' }).runs) assert.equal(r.weather, 'ash');
  assert.throws(() => m.buildPlan({ tickets: ['999'] }), /unknown ticket "999"/);
  assert.throws(() => m.queryOf('ultra', {}), /unknown tier/);
  assert.throws(() => m.queryOf('high', { bloom: 1 }), /no URL switch "bloom"/);
  assert.throws(() => m.queryOf('high', { vlod: '0&evil=1' }), /not an integer/);
  assert.throws(() => m.queryOf('high', { ppchain: 'bloomlinear&evil=1' }), /not a technique list/);
  assert.throws(() => m.queryOf('high', { ppchain: '' }), /not a technique list/);
  assert.equal(m.queryOf('high', { sunglare: 1 }), '&tier=high&sunglare=1');
  assert.equal(m.queryOf('high', { sunglare: 0 }), '&tier=high&sunglare=0');
  assert.equal(m.queryOf('high', { ppchain: 'bloomlinear,adjustments' }), '&tier=high&ppchain=bloomlinear,adjustments');
  assert.throws(() => m.buildPlan({ tickets: ['999'] }), /OT3-925, OT3-918, OT3-964/, 'the refusal lists the new tickets');
  // OT3-964: ?glcount=1 is a page switch with no engine key; any other value is refused.
  assert.equal(m.queryOf('high', { meshalpha: 0, glcount: 1 }), '&tier=high&glcount=1&meshalpha=0');
  assert.throws(() => m.queryOf('high', { glcount: 2 }), /page switch glcount=2/);
  assert.deepEqual(m.expectedSettings({ meshalpha: 0, glcount: 1 }), [{ section: 'Models', key: 'mesh fix alpha', value: 'false' }]);
  assert.equal(m.queryOf('high', { vlod: 0, complevel: 1, compres: 1024 }), '&tier=high&complevel=1&compres=1024&vlod=0');
  assert.equal(m.queryOf('low', { vlod: -1 }), '&tier=low&vlod=-1');
});

test('look-ab helpers: rest hours, the settings read back, the contact sheet', opts, async () => {
  const m = await lib();
  assert.equal(m.restHoursTo(9, 12), 3);
  assert.equal(m.restHoursTo(20, 12), 16);
  assert.equal(m.restHoursTo(11.9, 12), 0);
  assert.equal(m.restHoursTo(23.95, 0), 0);
  assert.equal(m.restHoursTo(NaN, 12), 0);
  assert.throws(() => m.poseOf('nowhere'), /unknown view/);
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
  srcMatch(html, /<h2>OT3-957: /);
  srcMatch(html, /class="e">not at the hill</);
  assert.ok(!/<h2>OT3-955/.test(html), 'only the tickets in the plan');
});

/** A scenario's serverRules as mp-harness.mjs merges them: a bare key is in [rules], a header
 *  opens its section, the last line per key wins. Section -> key -> raw value. */
function rulesOf(text: string): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  let cur = 'rules';
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const h = /^\[([^\]]+)\]$/.exec(line);
    if (h) { cur = h[1]!; continue; }
    const kv = /^([A-Za-z0-9_-]+)\s*=\s*(.*)$/.exec(line);
    assert.ok(kv, `a key = value line: ${line}`);
    if (!out.has(cur)) out.set(cur, new Map());
    out.get(cur)!.set(kv[1]!, kv[2]!);
  }
  return out;
}

// OT3-979: every 17eabffd boot logged "hour 9 -> 9.1x (want 12)": the 3 h rest was filed as the
// character's offset and, under the shipped restSky = "shared", only whole days of it reach the
// rester's clock (m7.ts offsetBody -> TimeOffset {hours: 3, sky: 0}; worldtime.test.ts proves
// both rules), so world.lua handed the 3 h back and slewed to 9. s990 runs with the whole rest
// shown and fails a boot whose clock is not at the hour it asked for.
test('look-ab clock: s990 rests under restSky = personal on a frozen clock, and a wrong hour is a problem', opts, async () => {
  const m = await lib();
  const rules = rulesOf(m.SERVER_RULES);
  assert.equal(rules.get('rules')?.get('restSky'), '"personal"', 'the rester\'s clock shows the whole rest (OT3-278 offsetBody sky = hours)');
  assert.equal(rules.get('time')?.get('scale'), '0', 'the world clock is frozen');
  // The 17eabffd readings, a clock left at the start hour, nothing read: all problems.
  for (const hour of [9.16, 9.11, 9.21, 9.02, 9, NaN]) {
    srcMatch(String(m.hourCheck({ h0: 9, rest: 3, hour, want: 12 })), /want 12; rest:3 from 9/, `hour ${hour}`);
  }
  srcMatch(m.hourCheck({ h0: 9, rest: 3, hour: 9.02, want: 12, when: 'after the last shot' }), /after the last shot/);
  assert.equal(m.hourCheck({ h0: 9, rest: 3, hour: 12, want: 12 }), null);
  assert.equal(m.hourCheck({ h0: 9, rest: 3, hour: 11.9, want: 12 }), null);
  assert.equal(m.hourCheck({ h0: 11.9, rest: 0, hour: 11.9, want: 12 }), null, 'already there: no rest, no problem');
  assert.equal(m.hourCheck({ h0: 20, rest: 4, hour: 0.1, want: 0 }), null, 'across midnight');
  srcMatch(m.hourCheck({ h0: 20, rest: 4, hour: 23.5, want: 0 }), /no rest|rest:4/);
  assert.equal(m.hourOff(23.9, 0.1), 0.2);
  assert.equal(m.hourOff(12, 0), 12);
  assert.ok(Number.isNaN(m.hourOff(NaN, 12)));
  // The window a rest is skipped in is the window the check accepts: never a skipped rest that fails.
  for (let h = 0; h < 24; h += 0.05) {
    if (m.restHoursTo(h, 12) === 0) assert.equal(m.hourCheck({ h0: h, rest: 0, hour: h, want: 12 }), null, `h0 ${h}`);
  }
});

test('look-ab variants through the page: each switch writes its engine key, and nothing else moves against the baseline', page, async () => {
  const m = await lib();
  const p = m.buildPlan();
  // A switch that moves a second key on purpose: ?fogend=N writes the start as 0.75 N too.
  // OT3-1157: ?gennormals=N writes the tier's memory cap and frame target with the level.
  const ALSO: Record<string, string[]> = { fogend: ['Fog/distant land fog start'], gennormals: ['Shaders/web generated maps budget', 'Shaders/web generated maps frame ms'],
    // OT3-1199: ?pbr=1 writes PBR-lite with all its parts (the tier's, or the switches').
    pbr: ['Shaders/pbr ambient specular', 'Shaders/pbr glass', 'Shaders/pbr painted', 'Shaders/pbr wetness'],
    // OT3-2059: an HDR scene gives the lamps' share of the ambient 0.12, a plain one 0.08.
    floatscene: ['Shaders/web lamp ambient'] };
  for (const r of p.runs) {
    const cfg = pageSettings(`?stream${r.query}`);
    for (const e of m.expectedSettings(r.params)) assert.equal(cfg.get(`${e.section}/${e.key}`) ?? '(absent)', e.value, `${r.name} ${r.query}: [${e.section}] ${e.key}`);
    const base = pageSettings(`?stream&tier=${r.tier}`);
    const moved = [...new Set([...cfg.keys(), ...base.keys()])].filter((k) => cfg.get(k) !== base.get(k)).sort();
    // A switch whose value is the tier's default moves nothing (OT3-985 made object shadows the mid/high
    // default, so s990's historical OT3-956 objshadow=1 variants now equal their base): every other moves its key.
    const want = Object.entries(r.params).filter(([k]) => !(k in m.PAGE_ONLY))
      .filter(([k, v]) => (base.get(`${m.SETTING_OF[k][0]}/${m.SETTING_OF[k][1]}`) ?? '(absent)') !== m.SETTING_OF[k][2](v))
      // An ALSO key moves with its switch unless the base page already writes it (rows 33/34, maintainer
      // 2026-12-10: the default high page writes PBR-lite's parts and the generated maps' budget itself).
      .flatMap(([k]) => [`${m.SETTING_OF[k][0]}/${m.SETTING_OF[k][1]}`, ...(ALSO[k] ?? []).filter((a) => base.get(a) === undefined || cfg.get(a) !== base.get(a))]);
    // OT3-1197: low's storm fog goes where the haze is asked for (never both).
    if (String(r.params.volfog) === '1' && base.get('Fog/web storm fog') === 'true') want.push('Fog/web storm fog');
    assert.deepEqual(moved, [...new Set(want)].sort(), `${r.name} ${r.query}: the keys that differ from the default ${r.tier} page`);
  }
  // The baselines are what the tickets decided: sky-only water, object shadows on mid and high (OT3-985,
  // s993: no worse swim) and off on low, the engine's composite maps (no key written), vertex lod mod -1,
  // the 24576 fog reference (OT3-958), low's 512 shadows.
  const high = pageSettings('?stream&tier=high'), low = pageSettings('?stream&tier=low');
  assert.equal(high.get('Water/reflection detail'), '0');
  assert.equal(high.get('Shadows/object shadows'), 'true');
  assert.equal(pageSettings('?stream&tier=mid').get('Shadows/object shadows'), 'true');
  assert.equal(low.get('Shadows/object shadows'), 'false');
  assert.equal(pageSettings('?stream&tier=high&objshadow=0').get('Shadows/object shadows'), 'false', '?objshadow=0 turns them off (QA)');
  assert.equal(pageSettings('?stream&tier=low&objshadow=1').get('Shadows/object shadows'), 'true', '?objshadow=1 turns them on (QA)');
  assert.equal(high.get('Terrain/composite map level'), undefined);
  assert.equal(high.get('Terrain/composite map resolution'), '1024', 'OT3-2065: distant land on high');
  assert.equal(pageSettings('?stream&tier=high&distland=0').get('Terrain/composite map resolution'), undefined, '?distland=0');
  assert.equal(high.get('Terrain/vertex lod mod'), '0', 'OT3-1128: distant hills keep their shape (the maintainer, 2026-12-27)');
  assert.equal(pageSettings('?stream&tier=mid').get('Fog/distant land fog end'), '24576');
  assert.equal(low.get('Shadows/maximum shadow map distance'), '512');
  // Real water per tier (maintainer 2026-12-09, REALWATER_TIER_DEFAULTS): mid and high on, low only the
  // free colour; ?caustics=0&uwcolor=0&foam=0 turns it all off per player.
  const water = (q: string) => ['web caustics', 'web water colour', 'web shore foam'].map((k) => pageSettings(`?stream${q}`).get(`Water/${k}`));
  assert.deepEqual(water('&tier=high'), ['true', '2', 'true']);
  assert.deepEqual(water('&tier=mid'), ['true', '2', 'true']);
  assert.deepEqual(water('&tier=low'), ['false', '2', 'false']); // the shore tint brings the free colour (OT3-2489)
  for (const t of ['low', 'mid', 'high']) assert.deepEqual(water(`&tier=${t}&caustics=0&uwcolor=0&foam=0`), ['false', '0', 'false'], t);
});

test('s990 is wired: a MEASURE_ON scenario over the look-ab plan, its id unique, documented', opts, () => {
  const s = readFileSync(join(WB, 'mp-scenarios', 's990-look-ab.mjs'), 'utf8');
  srcMatch(s, /if \(!measuring\(\)\) \{ ctx\.log\('SKIP: a measurement scenario/);
  srcMatch(s, /from '\.\.\/look-ab\.mjs'/);
  srcMatch(s, /from '\.\.\/image-diff\.mjs'/);
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /export const serverRules = SERVER_RULES;/);
  srcMatch(s, /hourCheck\(\{ h0, rest, hour: out\.hour, want \}\)/);
  srcMatch(s, /hourCheck\(\{ h0, rest, hour: out\.hourEnd, want, when: 'after the last shot' \}\)/);
  srcMatch(s, /harness-out', 'look-ab'/);
  // The camera is set up and every pose read back and settled (OT3-955..958 after 17eabffd).
  srcMatch(s, /runLine\(ctx, c, 'fargoth', 'DisableVanityMode'\)/);
  srcMatch(s, /runLine\(ctx, c, 'fargoth', 'PCForce1stPerson'\)/);
  srcMatch(s, /poseCheck\(want, await poseNow\(c\)\)/);
  srcMatch(s, /settleVerdict\(samples, /);
  srcMatch(s, /for \(const view of run\.path\)/);
  srcMatch(s, /poseSpread\(/);
  assert.ok(!/faceTarget|snapTo\(/.test(s), 'no relative aim, no loose snap');
  const ids = readdirSync(join(WB, 'mp-scenarios')).filter((f) => /^s990[-.]/.test(f));
  assert.deepEqual(ids, ['s990-look-ab.mjs'], 'the id is unique');
  srcMatch(readFileSync(join(WB, 'mp-scenarios', 'JOURNEY.md'), 'utf8'), /\| s990 \| s990-look-ab\.mjs \| MEASUREMENT/);
  srcMatch(readFileSync(join(ROOT, 'docs', 'MEASUREMENTS.md'), 'utf8'), /\| OT3-955[^\n]*SCENARIOS="s990"[^\n]*look-ab\/index\.json/);
});

/** player.lua's face: handler, as written (the eye at z + 100, yaw atan2(dx, dy), pitch -asin(dz / len)). */
function luaFace(cmd: string, at: { x: number; y: number; z: number }): { yaw: number; pitch: number } {
  const mm = /^face:(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)$/.exec(cmd);
  assert.ok(mm, `face: parses as player.lua matches it: ${cmd}`);
  const dx = Number(mm[1]) - at.x, dy = Number(mm[2]) - at.y, dz = Number(mm[3]) - (at.z + 100);
  const len = Math.hypot(dx, dy, dz);
  return { yaw: Math.atan2(dx, dy), pitch: len > 0 ? -Math.asin(dz / len) : 0 };
}
const rad = (d: number) => (d * Math.PI) / 180;

test('look-ab poses: every view an absolute pose, face: turns to its yaw/pitch from wherever the body stands', opts, async () => {
  const m = await lib();
  const lua = readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'player.lua'), 'utf8');
  assert.ok(lua.includes("local fx, fy, fz = cmd:match('^face:(-?[%d.]+),(-?[%d.]+),(-?[%d.]+)$')")
    && lua.includes('tonumber(fz) - (p.z + 100)'), 'luaFace above is player.lua\'s face: (eye at z + 100)');
  for (const [name, v] of Object.entries(m.VIEWS) as [string, Any][]) {
    if (v.walkout) continue; // OT3-1110: faces where the door puts the body (look-ab walkout test)
    const pose = m.poseOf(name);
    assert.deepEqual([pose.x, pose.y], [m.SPOTS[v.spot].x, m.SPOTS[v.spot].y], `${name}: at its spot`);
    assert.ok(Math.abs(v.yaw) <= 180 && Math.abs(v.pitch) < 60, `${name}: a sane angle`);
    // From the spot, and from a body that slid a few units / stands higher: the same angles.
    for (const at of [{ x: pose.x, y: pose.y, z: 87 }, { x: pose.x + 5, y: pose.y - 7, z: 2790 }]) {
      const got = luaFace(m.faceCommand(at, v.yaw, v.pitch), at);
      assert.ok(Math.abs(m.angleDiff(got.yaw / rad(1), v.yaw)) < 0.02, `${name}: yaw ${got.yaw / rad(1)} vs ${v.yaw}`);
      assert.ok(Math.abs(got.pitch / rad(1) - v.pitch) < 0.02, `${name}: pitch ${got.pitch / rad(1)} vs ${v.pitch}`);
    }
  }
  // The 17eabffd views kept their meaning: the coast looks west, the bay south, the street east.
  assert.ok(m.VIEWS.coast.yaw < -45 && m.VIEWS.coast.yaw > -135);
  assert.ok(Math.abs(m.VIEWS.bay.yaw) > 135);
  assert.ok(m.VIEWS.street.yaw > 45 && m.VIEWS.street.yaw < 135);
  assert.equal(m.snapCommand(m.poseOf('hill-coast')), 'snapto:-7737,-59620,6000');
  assert.equal(m.angleDiff(179, -179), -2);
  assert.equal(m.angleDiff(-170, 170), 20);
  srcMatch(m.faceCommand({ x: 0, y: 0, z: 0 }, 90, 0), /^face:100000\.0,0\.0,100\.0$/, 'no exponent, no -0');
});

test('OT3-1110: the hdr boots (float scene, filmic, adaptation) at noon, dusk and night', opts, async () => {
  const m = await lib();
  // The hdr variants: float scene, filmic and adaptation, read back from settings.cfg.
  assert.deepEqual(m.expectedSettings({ floatscene: 1, filmic: 1, adapt: 1 }).map((e: Any) => `${e.key}=${e.value}`).sort(),
    ['web eye adaptation=true', 'web filmic=true', 'web float scene=true']);
  const p = m.buildPlan({ tickets: ['1110'] });
  assert.deepEqual(p.runs.map((r: Any) => `${r.query}|${r.hour}`), [
    '&tier=high|null', '&tier=high&floatscene=1|null', '&tier=high&adapt=1&filmic=1&floatscene=1|null',
    '&tier=high|19', '&tier=high&adapt=1&filmic=1&floatscene=1|19', '&tier=high|23', '&tier=high&adapt=1&filmic=1&floatscene=1|23']);
  const night = p.runs.find((r: Any) => r.hour === 23 && r.query.includes('adapt=1'));
  assert.deepEqual(night.asserts, ['shaders', 'levels'], 'the night hdr boot keeps the dark levels without the dither');
  const hdrNoon = p.runs.find((r: Any) => r.hour === null && r.query.includes('adapt=1'));
  assert.deepEqual(hdrNoon.uses.map((u: Any) => u.ticket), ['OT3-1110']);
});

test('look-ab pose check: position, body and camera read back within tolerance, or a reason', opts, async () => {
  const m = await lib();
  const want = m.poseOf('street'); // yaw 78.7, pitch 3.7
  const mirror = (o: Any = {}) => ({ x: want.x + 2, y: want.y - 3, z: 87, yaw: rad(78.9), pitch: rad(3.5),
    cam: { mode: 'FirstPerson', yaw: rad(78.9), pitch: rad(3.5) }, ...o });
  const good = m.poseCheck(want, mirror());
  assert.equal(good.ok, true, good.off.join('; '));
  assert.deepEqual([good.measured.x, good.measured.z, good.measured.yaw, good.measured.pitch, good.measured.cam.mode], [want.x + 2, 87, 78.9, 3.5, 'FirstPerson']);
  // The 17eabffd failure: the vanity orbit turned the camera, the body stood where face: put it.
  const orbit = m.poseCheck(want, mirror({ cam: { mode: 'Vanity', yaw: rad(-101), pitch: rad(3.5) } }));
  assert.equal(orbit.ok, false);
  assert.equal(orbit.camera, true);
  assert.equal(orbit.turned, false);
  srcMatch(orbit.off.join('; '), /camera mode Vanity \(wanted FirstPerson\); camera yaw -101/);
  const moved = m.poseCheck(want, mirror({ x: want.x + 40 }));
  assert.deepEqual([moved.ok, moved.moved, moved.turned], [false, true, false]);
  const turned = m.poseCheck(want, mirror({ yaw: rad(81), cam: { mode: 'FirstPerson', yaw: rad(81), pitch: rad(3.5) } }));
  assert.deepEqual([turned.ok, turned.turned, turned.camera], [false, true, true]);
  // Yaw wraps: wanted -179.5, measured 179.8 is 0.7 degrees off.
  const wrap = m.poseCheck({ ...want, yaw: -179.5 }, mirror({ yaw: rad(179.8), cam: { mode: 'FirstPerson', yaw: rad(179.8), pitch: rad(3.5) } }));
  assert.equal(wrap.ok, true, wrap.off.join('; '));
  // An engine baked before the mirror had pitch and cam: never a pass, and says to rebake.
  const stale = m.poseCheck(want, { x: want.x, y: want.y, z: 87, yaw: rad(78.7) });
  assert.equal(stale.ok, false);
  srcMatch(stale.off.join('; '), /no pitch .*rebake.*no camera .*rebake/);
  assert.equal(m.poseCheck(want, null).ok, false);
});

test('look-ab settle: waits for the streamed loads and the paging to stop and the frame to steady, within a minimum and a cap', opts, async () => {
  const m = await lib();
  const o = { minMs: 6000, quietMs: 4000, capMs: 30000 };
  const s = (t: number, k: Any = {}) => ({ t, misses: 10, bytes: 1000, inFlight: 0, pagingGroups: 50, pagingInstances: 400, frameMs: 20, ...k });
  const run = (f: (t: number) => Any) => { const xs: Any[] = []; let v: Any; for (let t = 0; t <= 40000; t += 500) { xs.push(f(t)); v = m.settleVerdict(xs, o); if (v.done) return v; } return v; };
  // Quiet from the start: done at the minimum.
  const q = run((t) => s(t));
  assert.deepEqual([q.done, q.settled, q.atMs], [true, true, 6000]);
  // Paging chunks still being built until 9 s (the far trees): done 4 s after the last one.
  const pg = run((t) => s(t, { pagingGroups: 50 + Math.min(t, 9000) / 500, pagingInstances: 400 + Math.min(t, 9000) / 50 }));
  assert.deepEqual([pg.settled, pg.atMs], [true, 13000]);
  // A streamed fetch at 5 s, then a read in flight from 8 to 9 s: quiet 4 s after the read ended.
  const sf = run((t) => s(t, { misses: t >= 5000 ? 11 : 10, bytes: t >= 5000 ? 3000 : 1000, inFlight: t >= 8000 && t <= 9000 ? 1 : 0 }));
  assert.deepEqual([sf.settled, sf.atMs], [true, 13500]);
  // The frame mean jumping (composite maps compiling) holds the settle until it is steady.
  const fr = run((t) => s(t, { frameMs: t < 10000 ? (t % 1000 ? 20 : 45) : 21 }));
  assert.equal(fr.settled, true);
  assert.ok(fr.atMs >= 13500, String(fr.atMs));
  // Never quiet: gives up at the cap and says what kept moving.
  const cap = run((t) => s(t, { pagingGroups: t }));
  assert.deepEqual([cap.done, cap.settled, cap.atMs], [true, false, 30000]);
  srcMatch(cap.reason, /^cap 30000 ms: pagingGroups \d+ -> \d+/);
  // An engine with no paging counter (null) is judged on the rest.
  assert.equal(run((t) => s(t, { pagingGroups: null, pagingInstances: null })).settled, true);
  assert.deepEqual(m.settleVerdict([], o), { done: false, settled: false, atMs: 0, reason: 'no sample yet' });
  assert.deepEqual(m.counterDelta(s(0), s(1, { misses: 14, pagingGroups: 60 })),
    { misses: 4, stallMs: null, bytes: 0, hits: null, evictions: null, pagingGroups: 10, pagingInstances: 0 });
  // The sample expression is one the page can run, and reads what the verdict needs.
  assert.doesNotThrow(() => new vm.Script(m.SETTLE_SAMPLE));
  for (const k of ['misses', 'bytes', 'inFlight', 'pagingGroups', 'pagingInstances', 'frameMs']) assert.ok(m.SETTLE_SAMPLE.includes(`${k}:`), k);
  assert.ok(m.SETTLE_SAMPLE.includes('window.__omwPagingStats') && m.SETTLE_SAMPLE.includes('F.waiting()'));
  // ...and it runs against a page with StreamFS and the paging stats as the engine publishes them.
  const page = { performance: { now: () => 1234.4 }, window: { StreamFS: { stats: () => ({ misses: 3, stallMs: 12.6, bytes: 99, hits: 7, evictions: 0 }), waiting: () => ({ n: 1 }) },
    __omwPagingStats: { groups: 5, instances: 40 }, __frameMs: 16.5, __omwMem: { heapMb: 1500 } } };
  assert.deepEqual(JSON.parse(vm.runInNewContext(m.SETTLE_SAMPLE, page)),
    { t: 1234, misses: 3, stallMs: 13, bytes: 99, hits: 7, evictions: 0, inFlight: 1, pagingGroups: 5, pagingInstances: 40, frameMs: 16.5, heapMb: 1500 });
  const bare = JSON.parse(vm.runInNewContext(m.SETTLE_SAMPLE, { performance: { now: () => 1 }, window: {} }));
  assert.deepEqual([bare.misses, bare.pagingGroups, bare.inFlight], [0, null, 0]);
});

test('look-ab pose spread: a named view is the same camera on every boot', opts, async () => {
  const m = await lib();
  const p = (o: Any = {}) => ({ x: -12288, y: -69632, z: 87, yaw: 78.7, pitch: 3.7, ...o });
  const same = m.poseSpread([
    { view: 'street', boot: 'look01-high', pose: p() },
    { view: 'street', boot: 'look01-high', pose: p() }, // the same shot under another ticket
    { view: 'street', boot: 'look06-high', pose: p({ x: -12290, yaw: 79.2, pitch: 3.4 }) },
    { view: 'bay', boot: 'look01-high', pose: p({ yaw: 179.6 }) },
    { view: 'bay', boot: 'look11-high', pose: p({ yaw: -179.8 }) },
  ]);
  const street = same.find((v: Any) => v.view === 'street');
  assert.deepEqual([street.boots, street.ok, street.spread.xy, street.spread.yaw], [2, true, 2, 0.5]);
  const bay = same.find((v: Any) => v.view === 'bay');
  assert.deepEqual([bay.ok, bay.spread.yaw], [true, 0.6], 'yaw across +-180 is a small spread');
  // The snap landed on a roof on one boot: the views differ though each matched its x/y/yaw/pitch.
  const roof = m.poseSpread([{ view: 'ground', boot: 'a', pose: p() }, { view: 'ground', boot: 'b', pose: p({ z: 400 }) }]);
  assert.deepEqual([roof[0].ok, roof[0].spread.z], [false, 313]);
});

test('OT3-958: a thick weather frame that is mostly fog is still a scene for s990 (look14-mid Foggy coast, 52% one colour)', opts, async () => {
  const { sceneStats } = await import(join(WB, 'image-diff.mjs'));
  // 100x10: 52% one fog colour, the rest a spread of colours (> 200 distinct), mid luminance.
  const w = 100, h = 10, data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const fog = i < 520, o = i * 4;
    data[o] = fog ? 160 : (i * 37) % 256; data[o + 1] = fog ? 170 : (i * 53) % 256; data[o + 2] = fog ? 180 : (i * 91) % 256; data[o + 3] = 255;
  }
  const img = { width: w, height: h, data };
  assert.equal(sceneStats(img).scene, false, 'the clear-weather rule still flags it');
  assert.equal(sceneStats(img, { maxDominant: 0.8 }).scene, true, 'the thick-weather rule takes it');
  const src = readFileSync(join(WB, 'mp-scenarios', 's990-look-ab.mjs'), 'utf8');
  srcMatch(src, /export const THICK = new Set\(\['foggy'/);
  srcMatch(src, /sceneStats\(img, \{ maxDominant: THICK\.has\(run\.weather\) \|\| VIEWS\[view\]\.sky \? 0\.8 : 0\.5 \}\)/);
});

// OT3-925 (b14215c9): [Video] web sun glare draws the sun flash and the glare on WebGL2, on by
// default since the maintainer's call of 2026-11-30. s990 shoots the default page facing the sun at
// SUN_HOUR, from the hill, against the same pose with ?sunglare=0 (the old look), and fails unless
// the glare draws: the default frame brighter and warmer by the glare's own wash.
const engineSrc = (rel: string) => join(ROOT, 'openmw', rel);
const sunSrc = existsSync(engineSrc('apps/openmw/mwworld/weather.cpp')) && existsSync(engineSrc('apps/openmw/mwrender/renderingmanager.cpp'))
  && existsSync(engineSrc('apps/openmw/mwrender/skyutil.cpp')) && existsSync(join(WB, 'look-ab.mjs')) ? {} : { skip: 'openmw/ or wasm-build/ is not part of the server image' };

test('OT3-925: the sun model is the engine\'s, and hill-sun faces the sun inside the glare cone at a daytime hour', sunSrc, async () => {
  const m = await lib();
  const weather = readFileSync(engineSrc('apps/openmw/mwworld/weather.cpp'), 'utf8');
  const rm = readFileSync(engineSrc('apps/openmw/mwrender/renderingmanager.cpp'), 'utf8');
  // The formula sunPosition copies (weather.cpp's orbit, the "hardcoded constant from Morrowind",
  // setSunDirection's flip and height) and the glare fade's peak.
  assert.ok(weather.includes('orbit = 1.f - 2.f * t;') && weather.includes('const osg::Vec3f sunDir(-400.f * orbit, 75.f, -100.f);'), 'weather.cpp sun orbit');
  assert.ok(weather.includes('float peakHour = mSunriseTime + (mTimeSettings.mNightStart - mSunriseTime) / 2;'), 'weather.cpp glare peak');
  assert.ok(weather.includes('mTimeSettings.mNightStart = mSunsetTime + mSunsetDuration;'));
  assert.ok(rm.includes('osg::Vec3f position = -direction;') && rm.includes('position.z() = 400.f - std::abs(position.x());'), 'renderingmanager.cpp sun position');
  const cfg = readFileSync(engineSrc('files/openmw.cfg'), 'utf8');
  for (const [k, v] of [['Sunrise_Time', 6], ['Sunset_Time', 18], ['Sunset_Duration', 2], ['Sun_Glare_Fader_Angle_Max', 30]] as const) {
    srcMatch(cfg, new RegExp(`^fallback=Weather_${k},${v}(\\.0)?$`, 'm'), k);
  }
  // Noon: 75 deg up, south-east (the s990 hour is no hour to face the sun at); peak 13: due south.
  const noon = m.sunPosition(12);
  assert.ok(Math.abs(noon.elev - 74.6) < 0.1 && Math.abs(noon.yaw - 142.7) < 0.1, JSON.stringify(noon));
  assert.ok(Math.abs(m.sunPosition(13).yaw - 180) < 1e-9 || Math.abs(m.sunPosition(13).yaw + 180) < 1e-9);
  assert.ok(m.sunPosition(7).yaw < 90 + 20 && m.sunPosition(19).yaw < -90, 'east in the morning, west in the evening');
  assert.equal(m.sunGlareFade(13), 1);
  assert.equal(m.sunGlareFade(5), 0);
  assert.equal(m.sunGlareFade(21), 0);
  // SUN_HOUR: a daytime sun, low, with a real fade.
  assert.ok(m.SUN_HOUR >= 8 && m.SUN_HOUR <= 18, 'daytime (the day colours: 8 to 18)');
  const sun = m.sunPosition(m.SUN_HOUR);
  assert.ok(sun.elev > 10 && sun.elev < 30, `low enough to keep land in the frame: ${sun.elev}`);
  assert.ok(m.sunGlareFade(m.SUN_HOUR) > 0.2, String(m.sunGlareFade(m.SUN_HOUR)));
  // hill-sun looks at it, SUN_ABOVE_DEG below: inside the 30 deg glare cone and the 30 deg half
  // of the vertical field of view, also at the ends of the rest's 0.25 h window.
  const v = m.VIEWS['hill-sun'];
  assert.equal(v.spot, 'hill');
  assert.equal(v.sky, true);
  const dir = (yaw: number, up: number) => [Math.cos(rad(up)) * Math.sin(rad(yaw)), Math.cos(rad(up)) * Math.cos(rad(yaw)), Math.sin(rad(up))];
  const look = dir(v.yaw, -v.pitch);
  for (const h of [m.SUN_HOUR - m.HOUR_TOL, m.SUN_HOUR, m.SUN_HOUR + m.HOUR_TOL]) {
    const s = m.sunPosition(h);
    const sd = dir(s.yaw, s.elev);
    const ang = Math.acos(look.reduce((a: number, x: number, i: number) => a + x * sd[i]!, 0)) / rad(1);
    if (h === m.SUN_HOUR) assert.ok(Math.abs(ang - m.SUN_ABOVE_DEG) < 0.2, `hour ${h}: ${ang} deg from the sun`);
    assert.ok(ang < 12, `hour ${h}: ${ang} deg from the sun, well inside the cone and the frame`);
  }
  const settings = readFileSync(engineSrc('files/settings-default.cfg'), 'utf8');
  srcMatch(settings, /^field of view = 60\.0$/m, 'the vertical field of view SUN_ABOVE_DEG is chosen for');
  // The glare's colour and alpha as SunGlareCallback draws them (skyutil.cpp), which glareVerdict's thresholds assume.
  const sky = readFileSync(engineSrc('apps/openmw/mwrender/skyutil.cpp'), 'utf8');
  assert.ok(sky.includes('float fade = value * mSunGlareFaderMax;') && sky.includes('fade *= mTimeOfDayFade * mGlareView * visibleRatio;'));
  assert.ok(sky.includes('blendFunc->setSource(osg::BlendFunc::SRC_ALPHA);') && sky.includes('blendFunc->setDestination(osg::BlendFunc::ONE);'), 'additive');
});

test('OT3-925: two boots at the sun\'s hour (?sunglare=0 and the default), their own, the default asserted to draw the glare', opts, async () => {
  const m = await lib();
  const p = m.buildPlan({ tickets: ['925'] });
  assert.deepEqual(p.tickets, ['OT3-925']);
  // The default is on (2026-11-30): the default page must draw the glare, ?sunglare=0 is the old look.
  assert.deepEqual(p.runs.map((r: Any) => [r.query, r.hour, r.weather, r.asserts]), [
    ['&tier=high&sunglare=0', m.SUN_HOUR, 'clear', []],
    ['&tier=high', m.SUN_HOUR, 'clear', ['glare']],
  ]);
  for (const r of p.runs) assert.deepEqual(r.path, ['hill-coast', 'hill-isles', 'hill-sun'], 'the hill views in order, as every hill run');
  assert.deepEqual(p.pairs.map((d: Any) => [d.view, d.base, d.variant, d.asserts]), [['hill-sun', 'high-nosunglare', 'high-base', ['glare']]]);
  assert.deepEqual(m.expectedSettings({ sunglare: 0 }), [{ section: 'Video', key: 'web sun glare', value: 'false' }]);
  assert.deepEqual(m.expectedSettings({ sunglare: 1 }), [{ section: 'Video', key: 'web sun glare', value: 'true' }]);
  // In the full plan the noon base and the sun's base are two boots of the same page.
  const all = m.buildPlan();
  const highs = all.runs.filter((r: Any) => r.query === '&tier=high' && r.weather === 'clear');
  assert.deepEqual(highs.map((r: Any) => r.hour), [null, m.SUN_HOUR, m.NIGHT_HOUR, m.DUSK_HOUR]);
  assert.ok(m.planMinutes(p) >= 2 * 6);
  assert.equal(m.buildPlan({ tickets: ['925'], variants: ['high-base'] }).runs.length, 2, 'the variant pulls its base in');
  // Only the sun's boot carries the glare assert: the noon high-base boot the other tickets share does not.
  assert.deepEqual(highs.map((r: Any) => r.asserts), [[], ['glare'], ['levels'], []]);
});

test('OT3-925: glareVerdict passes the wash the engine adds and nothing else', opts, async () => {
  const m = await lib();
  const base = { r: 96, g: 128, b: 170, lum: 0 };
  base.lum = 0.2126 * base.r + 0.7152 * base.g + 0.0722 * base.b;
  // SunGlareCallback's wash facing the sun at SUN_HOUR: 0.5 (fader max) x cone x time of day,
  // colour 222,95,39 doubled and clamped.
  const alpha = 0.5 * (1 - m.SUN_ABOVE_DEG / 30) * m.sunGlareFade(m.SUN_HOUR);
  const col = [Math.min(1, 2 * 222 / 255), 2 * 95 / 255, 2 * 39 / 255];
  const add = (c: number, i: number) => Math.min(255, c + 255 * alpha * col[i]!);
  const lit = { r: add(base.r, 0), g: add(base.g, 1), b: add(base.b, 2), lum: 0 };
  lit.lum = 0.2126 * lit.r + 0.7152 * lit.g + 0.0722 * lit.b;
  const ok = m.glareVerdict(base, lit);
  assert.equal(ok.ok, true, ok.reason);
  assert.ok(ok.dLum > 2 * m.GLARE_MIN.lum && ok.dWarm > 2 * m.GLARE_MIN.warm, `margin: ${JSON.stringify(ok)}`);
  // Nothing drawn (the pre-b14215c9 WebGL2): the frames alike but for a cloud.
  const same = m.glareVerdict(base, { ...base, r: base.r + 1, lum: base.lum + 0.5 });
  assert.equal(same.ok, false);
  srcMatch(same.reason, /^no sun glare against the base: luminance \+0\.5 \(wanted >= \+6\), red - blue \+1 \(wanted >= \+4\)$/);
  // Brighter but white (a cloud bank moved in front of the base's sun): not the glare.
  const white = m.glareVerdict(base, { r: base.r + 20, g: base.g + 20, b: base.b + 20, lum: base.lum + 20 });
  assert.equal(white.ok, false);
  srcMatch(white.reason, /red - blue \+0/);
  assert.equal(m.glareVerdict(null, lit).ok, false);
  // channelMeans over a decoded image (what s990 hands it).
  const img = { width: 2, height: 1, data: new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255]) };
  assert.deepEqual(m.channelMeans(img), { r: 127.5, g: 0, b: 127.5, lum: 36.3 });
});

test('OT3-925: s990 rests each boot to its own hour, judges the clocks per hour, and fails a variant whose glare does not draw', opts, async () => {
  const m = await lib();
  assert.equal(m.hourSpreadOf([{ want: 12, hour: 12 }, { want: 12, hour: 12.1 }, { want: 8, hour: 8.05 }, { want: 8, hour: 8 }]), 0.1, 'noon and morning boots are not one spread');
  assert.equal(m.hourSpreadOf([{ want: 12, hour: 12 }, { want: 12, hour: 9.1 }]), 2.9);
  assert.equal(m.hourSpreadOf([{ want: 0, hour: 23.9 }, { want: 0, hour: 0.1 }]), 0.2, 'across midnight');
  const s = readFileSync(join(WB, 'mp-scenarios', 's990-look-ab.mjs'), 'utf8');
  srcMatch(s, /const want = run\.hour \?\? HOUR;/);
  srcMatch(s, /restHoursTo\(h0, want\)/);
  srcMatch(s, /hourSpreadOf\(runs\.map\(\(r\) => \(\{ want: r\.wantHour, hour: r\.hour \}\)\)\)/);
  srcMatch(s, /if \(p\.asserts\.includes\('glare'\)\) \{[\s\S]*?row\.glare = glareVerdict\(baseRow\?\.means, row\.means\);/);
  srcMatch(s, /\.concat\(glareFails\)/);
  srcMatch(s, /maxDominant: THICK\.has\(run\.weather\) \|\| VIEWS\[view\]\.sky \? 0\.8 : 0\.5/);
  const html = m.contactSheet(m.buildPlan({ tickets: ['925'] }), [
    { ticket: 'OT3-925', variant: 'high-nosunglare', view: 'hill-sun', file: 'a.png', frameP50: 16 },
    { ticket: 'OT3-925', variant: 'high-base', view: 'hill-sun', file: 'b.png', frameP50: 17, ssim: 0.7, diffShare: 0.9, glare: { ok: false, dLum: 0.2, dWarm: 0 } },
  ]);
  srcMatch(html, /glare: luminance 0\.2, red - blue 0 \(NOT DRAWN\)/);
});

test('OT3-925: a boot whose frame threw names the exception, not the timeout of the next command', opts, async () => {
  const m = await lib();
  // The look925 run on b7c67860: the ?sunglare=1 boot's console, as the harness's jsErrors() keeps it.
  const trap = "EXC: [pump] frame threw: TypeError: Cannot read properties of null (reading 'createQueryEXT')\n    at _emscripten_glGenQueriesEXT (http://127.0.0.1:8910/openmw.js:1:266982)";
  assert.equal(m.engineStopped([trap]), "[pump] frame threw: TypeError: Cannot read properties of null (reading 'createQueryEXT')");
  assert.equal(m.engineStopped(['EXC: ResizeObserver loop limit exceeded']), null, 'a page exception that did not stop the engine');
  assert.equal(m.engineStopped([]), null);
  assert.equal(m.engineStopped(undefined), null);
  assert.ok(m.engineStopped(['[pump] frame threw: ' + 'x'.repeat(1000)])!.length <= 300);
  // s990 reports it in the boot's error and fails a boot whose frame threw even when its steps passed.
  const s = readFileSync(join(WB, 'mp-scenarios', 's990-look-ab.mjs'), 'utf8');
  srcMatch(s, /const stopped = engineStopped\(c\?\.jsErrors\?\.\(\)\);\n\s+const msg = stopped \? `the engine stopped \(\$\{stopped\}\); then: \$\{errMsg\(e\)\}` : errMsg\(e\);/);
  srcMatch(s, /if \(stopped\) \{ out\.engineStopped = stopped; out\.problems\.push\(`the engine stopped: \$\{stopped\}`\);/);
});

// OT3-918 (53e84629): bloomlinear.omwfx's `sample` locals became `texel`; the proof is a WebGL2
// boot with the technique in the chain whose console says no shader or technique failed.
test('OT3-918: one boot with ?ppchain=bloomlinear,adjustments beside the noon base, asserted free of shader and technique errors', opts, async () => {
  const m = await lib();
  const p = m.buildPlan({ tickets: ['918'] });
  assert.deepEqual(p.tickets, ['OT3-918']);
  assert.deepEqual(p.runs.map((r: Any) => [r.query, r.hour, r.asserts]), [['&tier=high', null, []], ['&tier=high&ppchain=bloomlinear,adjustments', null, ['shaders']]]);
  assert.deepEqual(p.pairs.map((d: Any) => [d.view, d.variant, d.asserts]), [['inland', 'high-bloomlinear', ['shaders']], ['coast', 'high-bloomlinear', ['shaders']]]);
  assert.deepEqual(m.expectedSettings({ ppchain: 'bloomlinear,adjustments' }), [{ section: 'Post Processing', key: 'chain', value: 'bloomlinear,adjustments' }]);
  // In the full plan its base is the noon high-base boot the other tickets share: one extra boot.
  const all = m.buildPlan();
  assert.ok(all.runs.find((r: Any) => r.query === '&tier=high' && r.hour === null).uses.some((u: Any) => u.ticket === 'OT3-918'));
  // Every technique in the chain is one the engine ships.
  for (const t of 'bloomlinear,adjustments'.split(',')) {
    const f = join(ROOT, 'openmw', 'files', 'data', 'shaders', `${t}.omwfx`);
    if (existsSync(join(ROOT, 'openmw'))) assert.ok(existsSync(f), f);
  }
});

// OT3-1131 (our MOP rebuild): the before/after of the alpha pass over every placed world mesh, the
// same two boots as OT3-964's (shared in the full plan), the after one asserted free of NIF errors.
test('OT3-1131: ?meshalpha=0 against the default page, both counting GL calls, on the flora views; the after boot asserts nif', opts, async () => {
  const m = await lib();
  const p = m.buildPlan({ tickets: ['1131'] });
  assert.deepEqual(p.tickets, ['OT3-1131']);
  assert.deepEqual(p.runs.map((r: Any) => [r.query, r.asserts]), [['&tier=high&glcount=1&meshalpha=0', []], ['&tier=high&glcount=1', ['nif']], ['&tier=high&glcount=1&meshmerge=0', []], ['&tier=high&glcount=1&meshrepair=0', []], ['&tier=high&glcount=1&meshfoliage=1', []], ['&tier=high&glcount=1&meshsmooth=1', []]]);
  assert.deepEqual([...new Set(p.pairs.map((d: Any) => d.view))], ['hill-isles', 'isles-trees', 'bc-ferns', 'bc-pond', 'gash-chokeweed', 'rr-colony', 'ash-trees']);
  // Part 2: the node collapse's before (?meshmerge=0) is diffed against the default page (after).
  assert.deepEqual([...new Set(p.pairs.map((d: Any) => `${d.base}>${d.variant}`))], ['high-meshalpha0>high-meshalpha1', 'high-meshalpha1>high-meshmerge0', 'high-meshalpha1>high-meshrepair0', 'high-meshalpha1>high-meshfoliage1', 'high-meshalpha1>high-meshsmooth1']);
  assert.deepEqual(m.expectedSettings({ meshfoliage: 1 }), [{ section: 'Models', key: 'mesh foliage normals', value: 'true' }]);
  assert.deepEqual(m.expectedSettings({ meshsmooth: 1 }), [{ section: 'Models', key: 'mesh smooth normals', value: 'true' }]); // OT3-1123
  assert.deepEqual(m.expectedSettings({ meshrepair: 0 }), [{ section: 'Models', key: 'mesh repair', value: 'false' }]);
  assert.deepEqual(m.poseOf('ash-trees'), { spot: 'ashtrees', x: 123835, y: -1066, z: 3000, yaw: 0, pitch: 4 });
  assert.deepEqual(m.expectedSettings({ meshmerge: 0, glcount: 1 }), [{ section: 'Models', key: 'mesh merge nodes', value: 'false' }]);
  assert.deepEqual(m.poseOf('rr-colony'), { spot: 'ravenrock', x: -193943, y: 157900, z: 2500, yaw: 0, pitch: 3 });
  assert.ok(m.ASSERTS.includes('nif'));
  // In the full plan it adds no boot: OT3-964's two boots are the same pages (the after is also
  // OT3-1108's base; OT3-1126 rides both).
  const all = m.buildPlan();
  const before = all.runs.find((r: Any) => r.query === '&tier=high&glcount=1&meshalpha=0');
  assert.deepEqual(before.uses.map((u: Any) => u.ticket).sort(), ['OT3-1126', 'OT3-1131', 'OT3-964']);
  assert.deepEqual(before.asserts, []);
  const after = all.runs.find((r: Any) => r.query === '&tier=high&glcount=1');
  assert.deepEqual(after.uses.map((u: Any) => u.ticket).sort(), ['OT3-1108', 'OT3-1126', 'OT3-1131', 'OT3-964']);
  assert.ok(after.asserts.includes('nif'));
  // s1350 is s990 with this ticket by default.
  const s1350 = readFileSync(join(WB, 'mp-scenarios', 's1350-mop-flora.mjs'), 'utf8');
  srcMatch(s1350, /process\.env\.MEASURE_LOOK_TICKETS \?\?= 'OT3-1131'/);
  srcMatch(s1350, /await import\('\.\/s990-look-ab\.mjs'\)/);
});

test('OT3-1131: nifErrors reads NIF load failures and mesh fix mismatches, and nothing else', opts, async () => {
  const m = await lib();
  const bad = [
    "[12:00:01.123 E] Failed to load 'meshes/f/flora_bc_fern_02.nif': NIFFile Error: Unknown record type, using marker_error instead",
    '[12:00:01.124 W] Mesh fixes meshes/o/flora_wickwheat_04.nif: 0 applied, 2 did not match',
    '[12:00:01.124 W] Mesh fixes meshes/b/b_n_dark elf_f_hair_08.nif: 0 applied, 1 did not match',
    '[12:00:01.125 W] Mesh fixes meshes/f/flora_tree_04.nif: 0 applied, 0 did not match, hash differs (file is 0011)',
    '[12:00:01.126 E] Mesh fix list meshfixes/meshfixes.yaml ignored: bad file',
  ];
  const ok = [
    'Mesh fix list: 323 meshes',
    '[12:00:01.127 V] Mesh fixes meshes/o/flora_wickwheat_04.nif: 3 applied',
    "Failed to load 'textures/tx_missing.dds'",
    '[cfg] Models mesh fix collision = false (server)',
  ];
  assert.deepEqual(m.nifErrors([...ok, ...bad, bad[0]]), bad);
  assert.deepEqual(m.nifErrors(ok), []);
  assert.deepEqual(m.nifErrors(undefined), []);
  const s = readFileSync(join(WB, 'mp-scenarios', 's990-look-ab.mjs'), 'utf8');
  srcMatch(s, /out\.nifErrors = nifErrors\(c\?\.logMatches\?\.\(NIF_ERROR_RE\) \?\? \[\]\);/);
  srcMatch(s, /if \(run\.asserts\?\.includes\('nif'\)\) \{[\s\S]*?else if \(out\.nifErrors\.length\) out\.problems\.push\(/);
});

test('OT3-918: shaderErrors reads OSG\'s compile/link failures, the compilers\' reserved-word errors and the fx errors, and nothing else', opts, async () => {
  const m = await lib();
  const bad = [
    '[12:00:01.123 W] FRAGMENT glCompileShader "bloomlinear_nomipmap" FAILED',
    "[12:00:01.124 W] ERROR: 0:31: 'sample' : Illegal use of reserved word",
    "ERROR: 0:31: 'sample' : Reserved word",
    '[12:00:01.125 W] glLinkProgram 0x5f2a10"bloomlinear" FAILED',
    'WebGL: INVALID_OPERATION: useProgram: program not valid',
    "[12:00:00.900 E] Failed parsing technique 'bloomlinear' unexpected token",
    "Could not load technique, file does not exist 'shaders/bloomlinear.omwfx'",
    'Technique bloomlinear requires GLSL version 330 which is unsupported by your hardware.',
  ];
  const ok = [
    'Post-processing enabled (GLES path).',
    'Reloaded technique : shaders/bloomlinear.omwfx',
    '[tier] high (auto)',
    'glCompileShader took 3 ms', // not a failure
    '[cfg] render resolution 1280x720',
  ];
  assert.deepEqual(m.shaderErrors([...ok, ...bad, bad[0], `  ${bad[3]}  `]), bad, 'each error once, trimmed, in order; the rest ignored');
  assert.deepEqual(m.shaderErrors(ok), []);
  assert.deepEqual(m.shaderErrors(undefined), []);
  for (const l of bad) assert.ok(m.SHADER_ERROR_RE.test(l), l);
  // s990 reads the whole boot's console with it, records it per boot and fails the asserting run.
  const s = readFileSync(join(WB, 'mp-scenarios', 's990-look-ab.mjs'), 'utf8');
  srcMatch(s, /out\.shaderErrors = shaderErrors\(c\?\.logMatches\?\.\(SHADER_ERROR_RE\) \?\? \[\]\);/);
  srcMatch(s, /if \(run\.asserts\?\.includes\('shaders'\)\) \{[\s\S]*?else if \(out\.shaderErrors\.length\) out\.problems\.push\(/);
  // The page writes the chain from ?ppchain= (decoded) unless ?pp=0.
  const html = existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : '';
  if (html) assert.ok(html.includes("var m=/[?&]ppchain=([^&]*)/.exec(location.search);") && html.includes('decodeURIComponent(m[1])'), 'the page\'s ?ppchain= switch');
});

test('OT3-1108: the actors A/B -- the default page, ?noactors=1 and ?noactors=1&noshadow=1, all counting GL calls, at the town views', opts, async () => {
  const m = await lib();
  const p = m.buildPlan({ tickets: ['1108'] });
  assert.deepEqual(p.tickets, ['OT3-1108']);
  assert.deepEqual(p.runs.map((r: Any) => r.query), ['&tier=high&glcount=1', '&tier=high&glcount=1&noactors=1', '&tier=high&glcount=1&noactors=1&noshadow=1']);
  for (const r of p.runs) {
    assert.deepEqual(r.views, ['ground', 'street', 'balmora-street']);
    assert.equal(r.path[r.path.length - 1], 'balmora-street', 'Balmora after the spawn views, never back');
    assert.equal(r.weather, 'clear');
  }
  assert.deepEqual(p.pairs.filter((d: Any) => d.variant === 'high-noactors').map((d: Any) => d.base), ['high-glcount', 'high-glcount', 'high-glcount']);
  // The default page with ?glcount=1 is one boot for OT3-964's after, OT3-1108's base and OT3-1126's and OT3-1131's after.
  const all = m.buildPlan();
  const shared = all.runs.find((r: Any) => r.query === '&tier=high&glcount=1');
  assert.deepEqual(shared.uses.map((u: Any) => u.ticket), ['OT3-964', 'OT3-1108', 'OT3-1126', 'OT3-1131']);
  // The pose is drawup.mjs's balmora-street, in a region the weather is forced in.
  const d = await import(join(WB, 'drawup.mjs'));
  const place = d.PLACES.find((x: Any) => x.name === 'balmora-street');
  assert.deepEqual([m.SPOTS.balmora.x, m.SPOTS.balmora.y], [place.spot.x, place.spot.y]);
  assert.deepEqual([m.VIEWS['balmora-street'].yaw, m.VIEWS['balmora-street'].pitch], [place.yaw, place.pitch]);
  assert.ok(m.REGIONS.includes(place.region));
  // ?noactors=1 is a page switch (no engine key, only 1); ?noshadow writes [Shadows] enable shadows.
  assert.equal(m.queryOf('high', { noactors: 1, glcount: 1 }), '&tier=high&glcount=1&noactors=1');
  assert.throws(() => m.queryOf('high', { noactors: 2 }), /page switch noactors=2/);
  assert.deepEqual(m.expectedSettings({ noactors: 1, noshadow: 1 }), [{ section: 'Shadows', key: 'enable shadows', value: 'false' }]);
});

test('OT3-1108: the engine actor counter read per frame, and the share of the draws', opts, async () => {
  const m = await lib();
  assert.doesNotThrow(() => new Function(`return ${m.ACTOR_SAMPLE}`));
  const a = { main: 1000, shadow: 400, other: 0, actors: 100, frame: 400 };
  const b = { main: 1600, shadow: 640, other: 0, actors: 160, frame: 460 };
  assert.deepEqual(m.actorDrawsOf(a, b), { main: 10, shadow: 4, other: 0, actors: 1, frames: 60 });
  assert.equal(m.actorDrawsOf(null, b), null, 'no counter: an engine before OT3-1108');
  assert.equal(m.actorDrawsOf(b, b), null, 'no frame passed');
  assert.equal(m.actorDrawsOf({ ...a, main: 0 }, { ...a, main: 0, frame: 404 }).main, 0, 'hidden actors draw nothing');
  assert.equal(m.actorShare({ draw: 1500 }, { draw: 1100 }), 0.267);
  assert.equal(m.actorShare(null, { draw: 1100 }), null);
  assert.equal(m.actorShare({ draw: 0 }, { draw: 0 }), null);
});

test('OT3-1108: s990 reads the counter on every shot and fails a ?noactors=1 boot whose actors still draw', opts, () => {
  const s = readFileSync(join(WB, 'mp-scenarios', 's990-look-ab.mjs'), 'utf8');
  srcMatch(s, /actorDrawsOf\(ad0, JSON\.parse\(String\(await c\.eval\(ACTOR_SAMPLE\)/);
  srcMatch(s, /if \(run\.params\.noactors && !\(actorDraws && actorDraws\.main === 0\)\)/);
  srcMatch(s, /row\.actorShare = actorShare\(baseRow\?\.glDraws, row\.glDraws\)/);
});

test('OT3-1108: the page -- ?noactors=1 calls the engine hook every frame when it exists, and the telemetry carries actorDraws=', page, () => {
  const html = readFileSync(indexPath, 'utf8');
  const block = /\/\*GLPERF\*\/([\s\S]*?)\/\*END GLPERF\*\//.exec(html)![1]!;
  const L = new Function(`${block}; return { omwActorDrawsTelemetry, omwNoActors };`)();
  const calls: number[] = [];
  const M = { _omw_debug_hide_actors: (h: number) => { calls.push(h); return 0; } };
  assert.equal(L.omwNoActors('?stream&tier=high&noactors=1', M), true);
  assert.deepEqual(calls, [1]);
  assert.equal(L.omwNoActors('?stream&tier=high&noactors=10', M), false, 'only =1');
  assert.equal(L.omwNoActors('?stream&tier=high', M), false);
  assert.equal(L.omwNoActors('?noactors=1', {}), false, 'a release engine has no hook: nothing happens');
  assert.deepEqual(calls, [1]);
  assert.equal(L.omwActorDrawsTelemetry({ main: 100, shadow: 50, actors: 10, frame: 100 }, { main: 400, shadow: 150, actors: 40, frame: 110 }),
    ' actorDraws=30 actorShadowDraws=10 actorsDrawn=3');
  assert.equal(L.omwActorDrawsTelemetry(null, { main: 1, frame: 4 }), '');
  assert.equal(L.omwActorDrawsTelemetry({ main: 1, frame: 4 }, { main: 1, frame: 4 }), '');
  // Wired: the pump re-applies it each frame, the telemetry line takes the window's growth.
  srcMatch(html, /window\.__omwNoActors = omwNoActors\(location\.search, Module\)/);
  srcMatch(html, /\+ omwActorDrawsTelemetry\(lastActorDraws, \(lastActorDraws = globalThis\.__omwActorDraws \|\| null\)\)/);
});

test('OT3-1104: two night boots (?dither=0 and the default), the default asserted to have every dark level', opts, async () => {
  const m = await lib();
  const p = m.buildPlan({ tickets: ['1104'] });
  assert.deepEqual(p.tickets, ['OT3-1104']);
  assert.equal(m.NIGHT_HOUR, 23, 'the s992 night stills\' hour');
  assert.deepEqual(p.runs.map((r: Any) => [r.query, r.hour, r.weather, r.asserts]), [
    ['&tier=high&dither=0', m.NIGHT_HOUR, 'clear', []],
    ['&tier=high', m.NIGHT_HOUR, 'clear', ['levels']],
  ]);
  assert.deepEqual(p.pairs.map((d: Any) => [d.view, d.base, d.variant, d.asserts]), ['ground', 'street', 'hill-coast'].map((v) => [v, 'high-nodither', 'high-base', ['levels']]));
  assert.deepEqual(m.expectedSettings({ dither: 0 }), [{ section: 'Shaders', key: 'web scene dither', value: 'false' }]);
  assert.deepEqual(m.expectedSettings({ dither: 1 }), [{ section: 'Shaders', key: 'web scene dither', value: 'true' }]);
  assert.equal(m.queryOf('high', { dither: 0 }), '&tier=high&dither=0');
  // The verdict: gaps fail, a full range passes, a shot with nothing in the range says so.
  assert.deepEqual([m.LEVELS_FROM, m.LEVELS_TO], [3, 30]);
  assert.equal(m.levelsVerdict({ gaps: [5, 7, 9], pixels: 900, empty: false }).ok, false);
  srcMatch(m.levelsVerdict({ gaps: [5, 7, 9], pixels: 900, empty: false }).reason, /5, 7, 9/);
  assert.equal(m.levelsVerdict({ gaps: [], pixels: 900, empty: false }).ok, true);
  assert.equal(m.levelsVerdict({ gaps: [3, 4], pixels: 0, empty: true }).ok, true);
  assert.equal(m.levelsVerdict(null).ok, false);
  // s990 judges the pair with it and fails the run on a posterized default shot.
  const s = readFileSync(join(WB, 'mp-scenarios', 's990-look-ab.mjs'), 'utf8');
  srcMatch(s, /if \(p\.asserts\.includes\('levels'\)\) \{[\s\S]*?levelsVerdict\(gb\)/);
  srcMatch(s, /rows\.filter\(\(r\) => r\.levels && !r\.levels\.ok\)/);
});

test('OT3-1126: the Bitter Coast tree views ride the OT3-964 boots (?meshalpha=0 before, the default after), aimed at the tree', opts, async () => {
  const m = await lib();
  const p = m.buildPlan({ tickets: ['1126'] });
  assert.deepEqual(p.tickets, ['OT3-1126']);
  assert.deepEqual(p.runs.map((r: Any) => [r.query, r.hour, r.weather, r.views]), [
    ['&tier=high&glcount=1&meshalpha=0', null, 'clear', ['bc-tree', 'bctree-near']],
    ['&tier=high&glcount=1', null, 'clear', ['bc-tree', 'bctree-near']],
  ]);
  // At the bc spot the run passes the 964 views first (the same steps on every boot), then walks under the tree.
  for (const r of p.runs) assert.deepEqual(r.path, ['bc-pond', 'bc-ferns', 'bc-tree', 'bctree-near']);
  assert.deepEqual(p.pairs.map((d: Any) => [d.view, d.base, d.variant]), [['bc-tree', 'high-meshalpha0', 'high-meshalpha1'], ['bctree-near', 'high-meshalpha0', 'high-meshalpha1']]);
  // In the full plan the two tickets share their two boots: no new boot (the after is also OT3-1108's base).
  const all = m.buildPlan();
  const flora = all.runs.filter((r: Any) => r.uses.some((u: Any) => u.ticket === 'OT3-1126'));
  assert.equal(flora.length, 2);
  assert.deepEqual(flora.map((r: Any) => r.query), ['&tier=high&glcount=1&meshalpha=0', '&tier=high&glcount=1']);
  assert.deepEqual(flora.map((r: Any) => r.uses.map((u: Any) => u.ticket)), [['OT3-964', 'OT3-1126', 'OT3-1131'], ['OT3-964', 'OT3-1108', 'OT3-1126', 'OT3-1131']]);
  for (const r of flora) {
    assert.ok(r.views.includes('bc-tree') && r.views.includes('gash-chokeweed'));
  }
  // Both views face the flora_bc_tree_01 copy at -54494,-43853 (the retail CELL ref) within 2 degrees.
  const tree = { x: -54494, y: -43853 };
  for (const v of ['bc-tree', 'bctree-near']) {
    const at = m.SPOTS[m.VIEWS[v].spot];
    const yaw = (Math.atan2(tree.x - at.x, tree.y - at.y) * 180) / Math.PI;
    assert.ok(Math.abs(m.angleDiff(yaw, m.VIEWS[v].yaw)) < 2, `${v}: yaw ${m.VIEWS[v].yaw} vs the tree at ${yaw.toFixed(1)}`);
    assert.ok(m.VIEWS[v].pitch < 0, `${v}: looks up into the crown`);
  }
  const near = Math.hypot(tree.x - m.SPOTS.bctree.x, tree.y - m.SPOTS.bctree.y), far = Math.hypot(tree.x - m.SPOTS.bc.x, tree.y - m.SPOTS.bc.y);
  assert.ok(near < 500 && far > 1500 && far < 2500, `near ${near.toFixed(0)} u, far ${far.toFixed(0)} u`);
});

test('OT3-1185: two boots of their own (?vmdepth=0 / ?vmdepth=1) at the house wall with a weapon drawn, the control 200 units back', opts, async () => {
  const m = await lib();
  const p = m.buildPlan({ tickets: ['1185'] });
  assert.deepEqual(p.runs.map((r: Any) => r.query), ['&tier=high&vmdepth=0', '&tier=high&vmdepth=1']);
  for (const r of p.runs) {
    assert.deepEqual(r.path, ['fp-wall-claymore', 'fp-wall-longsword', 'fp-wall-hands', 'fp-back-claymore']);
    assert.equal(r.weather, 'clear');
  }
  assert.deepEqual(p.pairs.map((d: Any) => [d.view, d.base, d.variant]), [
    ['fp-wall-claymore', 'high-vmdepth0', 'high-vmdepth1'], ['fp-wall-longsword', 'high-vmdepth0', 'high-vmdepth1'],
    ['fp-wall-hands', 'high-vmdepth0', 'high-vmdepth1'], ['fp-back-claymore', 'high-vmdepth0', 'high-vmdepth1']]);
  // The full plan's shared high baseline does not take these views (its own boots).
  const base = m.buildPlan().runs.find((r: Any) => r.query === '&tier=high' && r.hour === null);
  assert.ok(!base.views.some((v: string) => v.startsWith('fp-')));
  // The wall pose faces the door's wall (north) and stands where the collision box would stop a walk into it.
  const door = { x: -15259, y: -12649 };
  const wall = m.poseOf('fp-wall-claymore');
  assert.equal(wall.yaw, 0);
  assert.ok(Math.abs(wall.x - door.x) < 1 && door.y - wall.y > 29 && door.y - wall.y < 60, JSON.stringify(wall));
  assert.equal(m.poseOf('fp-back-claymore').y, wall.y - 200);
  // The switch reaches the engine, both ways.
  assert.deepEqual(m.expectedSettings({ vmdepth: 0 }), [{ section: 'Camera', key: 'web viewmodel depth', value: 'false' }]);
  assert.deepEqual(m.expectedSettings({ vmdepth: 1 }), [{ section: 'Camera', key: 'web viewmodel depth', value: 'true' }]);
  for (const [q, v] of [['?tier=high&vmdepth=0', 'false'], ['?tier=high&vmdepth=1', 'true']] as const) assert.equal(pageSettings(q).get('Camera/web viewmodel depth'), v);
});

test('OT3-2612: a weapon of each class in the hands, ?weaponclose=0 against 1, and only the 1 writes the setting', opts, async () => {
  const m = await lib(), p = m.buildPlan({ tickets: ['2612'] });
  assert.deepEqual(p.runs.map((r: Any) => r.query), ['&tier=high&weaponclose=0', '&tier=high&weaponclose=1']);
  for (const r of p.runs) assert.deepEqual([...r.path].sort(), ['axe', 'claymore', 'dagger', 'flamesword', 'longsword', 'mace', 'spear', 'staff'].map((n) => `fp-back-${n}`));
  for (const v of p.runs[0].path) assert.ok(m.VIEWS[v].hold.stance === 'weapon' && m.VIEWS[v].spot === 'wallback', v);
  const line = { section: 'Models', key: 'weapon close up' };
  assert.deepEqual([m.expectedSettings({ weaponclose: 0 }), m.expectedSettings({ weaponclose: 1 })], [[{ ...line, value: '(absent)' }], [{ ...line, value: 'true' }]]);
  assert.deepEqual(['0', '1'].map((n) => pageSettings(`?tier=high&weaponclose=${n}`).get('Models/weapon close up')), [undefined, 'true']);
});

test('OT3-1185: holdCommands: equip with nothing drawn, then the stance; nothing when the hands already match', opts, async () => {
  const m = await lib();
  const none = { item: null, stance: 'none' };
  assert.deepEqual(m.holdCommands(none, { item: 'iron claymore', stance: 'weapon' }), { cmds: ['equip:iron claymore:16', 'stance:weapon'], next: { item: 'iron claymore', stance: 'weapon' } });
  const clay = { item: 'iron claymore', stance: 'weapon' };
  assert.deepEqual(m.holdCommands(clay, { item: 'iron claymore', stance: 'weapon' }).cmds, []);
  assert.deepEqual(m.holdCommands(clay, { item: 'iron longsword', stance: 'weapon' }).cmds, ['stance:none', 'equip:iron longsword:16', 'stance:weapon']);
  assert.deepEqual(m.holdCommands(clay, { stance: 'spell' }), { cmds: ['stance:spell'], next: { item: 'iron claymore', stance: 'spell' } });
  assert.deepEqual(m.holdCommands(clay, undefined), { cmds: ['stance:none'], next: { item: 'iron claymore', stance: 'none' } }, 'a view without hold: nothing drawn');
  assert.deepEqual(m.holdCommands(none, undefined).cmds, []);
  assert.throws(() => m.holdCommands(none, { stance: 'fists' }), /unknown stance/);
  // Every hold view names a known stance and the mirror word for it.
  for (const v of Object.values(m.VIEWS) as Any[]) if (v.hold) assert.ok(v.hold.stance in m.STANCE_MIRROR, JSON.stringify(v.hold));
});

// OT3-1192 (O3) / OT3-1133: screen-space ambient occlusion, on by default on mid and high since the
// maintainer's call 2026-12-09 (?ssao=0 off). The look check is a pair of Overcast boots (?ssao=0,
// then ?ssao=1 = the high default chain 'ssao,godrays,adjustments'), the after one asserted free of shader and technique errors; the page's own
// settings block is what makes the switch real, the technique is shipped twice and bakes to WGSL.
test('OT3-1192: s990 has the Overcast ssao pair, ssao is in the default chain on high and mid, never on low, ?ssao=0 off', opts, async () => {
  const m = await lib();
  const p = m.buildPlan({ tickets: ['1192'] });
  assert.deepEqual(p.tickets, ['OT3-1192']);
  assert.deepEqual(p.runs.map((r: Any) => [r.query, r.weather, r.asserts]), [['&tier=high&ssao=0', 'overcast', []], ['&tier=high&ssao=1', 'overcast', ['shaders']]]);
  assert.deepEqual([...p.runs[0].views].sort(), ['balmora-street', 'ground', 'hill-isles', 'street']);
  assert.deepEqual(m.expectedSettings({ ssao: 1 }), [{ section: 'Post Processing', key: 'chain', value: 'ssao,godrays,adjustments' }]);
  assert.deepEqual(m.expectedSettings({ ssao: 0 }), [{ section: 'Post Processing', key: 'chain', value: 'godrays,adjustments' }]);
  // The page's own settings block: ssao is in the default chain on mid and high (2026-12-09), never on
  // low unless ?ssao=force; ?ssao=0 turns it off, ?ppchain= wins, and the technique exists twice.
  const chain = (q: string): string | undefined => pageSettings(`?stream${q}`).get('Post Processing/chain');
  assert.equal(chain('&tier=high'), 'ssao,godrays,adjustments');
  assert.equal(chain('&tier=mid'), 'ssao,adjustments');
  assert.equal(chain('&tier=low'), 'adjustments');
  assert.equal(chain('&tier=high&ssao=1'), 'ssao,godrays,adjustments');
  assert.equal(chain('&tier=mid&ssao=1'), 'ssao,adjustments');
  assert.equal(chain('&tier=low&ssao=1'), 'adjustments');
  assert.equal(chain('&tier=low&ssao=force'), 'ssao,adjustments');
  assert.equal(chain('&tier=high&ssao=0'), 'godrays,adjustments');
  assert.equal(chain('&tier=mid&ssao=0'), 'adjustments');
  assert.equal(chain('&tier=high&ssao=1&ppchain=bloomlinear,adjustments'), 'bloomlinear,adjustments');
  const a1 = join(ROOT, 'openmw', 'files', 'data', 'shaders', 'ssao.omwfx'), a2 = join(ROOT, 'fsroot', 'resources', 'vfs', 'shaders', 'ssao.omwfx');
  if (existsSync(a1)) assert.equal(readFileSync(a2, 'utf8'), readFileSync(a1, 'utf8'), 'the technique is the same file in both places');
});

test('OT3-1157: generated normal maps, ?gennormals=2 and ?gennormals=1 against the default page, at noon (interiors are s1280\'s)', opts, async () => {
  const m = await lib();
  const p = m.buildPlan({ tickets: ['1157'] });
  assert.deepEqual(p.tickets, ['OT3-1157']);
  const views = ['balmora-street', 'vivec-walls'];
  assert.deepEqual(p.runs.map((r: Any) => [r.query, r.hour, r.weather, r.views, r.asserts]), [
    ['&tier=high', null, 'clear', views, []],
    ['&tier=high&gennormals=2', null, 'clear', views, ['shaders']],
    ['&tier=high&gennormals=1', null, 'clear', views, ['shaders']],
  ]);
  assert.deepEqual(p.pairs.map((d: Any) => [d.view, d.base, d.variant]),
    ['high-gennormals2', 'high-gennormals1'].flatMap((v) => views.map((view) => [view, 'high-base', v])));
  assert.deepEqual(m.expectedSettings({ gennormals: 2 }), [{ section: 'Shaders', key: 'web generated normal maps', value: '2' }]);
  assert.deepEqual(m.expectedSettings({ gennormals: 1 }), [{ section: 'Shaders', key: 'web generated normal maps', value: '1' }]);
  // In the full plan the base is the shared noon boot; only the two 'on' boots are new.
  const all = m.buildPlan();
  assert.equal(all.runs.filter((r: Any) => r.uses.some((u: Any) => u.ticket === 'OT3-1157')).length, 3);
  // On by default since 2026-12-10 (row 34): the plain high page writes level 2, so the ?gennormals=2
  // boot is the base's look and ?gennormals=1 the cut step (high 2 -> 1); ?gennormals=0 is the off leg.
  assert.equal(pageSettings('?tier=high').get('Shaders/web generated normal maps'), '2');
  assert.equal(pageSettings('?tier=mid').get('Shaders/web generated normal maps'), '1');
  assert.equal(pageSettings('?tier=low').get('Shaders/web generated normal maps'), undefined);
  assert.equal(pageSettings('?tier=high&gennormals=0').get('Shaders/web generated normal maps'), undefined);
  assert.equal(pageSettings('?tier=high&gennormals=2').get('Shaders/web generated normal maps'), '2');
});

test('OT3-1170: two night boots of their own (?glowlit=1 / ?glowlit=0) with Fireblade and an Iron Flamesword drawn', opts, async () => {
  const m = await lib();
  const p = m.buildPlan({ tickets: ['1170'] });
  assert.deepEqual(p.runs.map((r: Any) => [r.query, r.hour]), [['&tier=high&glowlit=1', 1], ['&tier=high&glowlit=0', 1]]);
  for (const r of p.runs) assert.deepEqual(r.path, ['fp-glow-fireblade', 'fp-glow-flamesword'], 'only its own views');
  assert.deepEqual(p.pairs.map((d: Any) => [d.view, d.base, d.variant]), [['fp-glow-fireblade', 'high-glowlit1', 'high-glowlit0'], ['fp-glow-flamesword', 'high-glowlit1', 'high-glowlit0']]);
  assert.deepEqual(m.VIEWS['fp-glow-fireblade'].hold, { item: 'fireblade', stance: 'weapon' });
  assert.deepEqual(m.expectedSettings({ glowlit: 1 }), [{ section: 'Shaders', key: 'enchant glow emissive', value: 'false' }]);
  assert.deepEqual(m.expectedSettings({ glowlit: 0 }), [{ section: 'Shaders', key: 'enchant glow emissive', value: 'true' }]);
  for (const [q, v] of [['?tier=high&glowlit=1', 'false'], ['?tier=high&glowlit=0', 'true']] as const) assert.equal(pageSettings(q).get('Shaders/enchant glow emissive'), v);
});

test('OT3-1174: two low boots of their own (the old ripple map against the sleeping 512 one), on the shore and in Balmora', opts, async () => {
  const m = await lib();
  const p = m.buildPlan({ tickets: ['1174'] });
  assert.deepEqual(p.runs.map((r: Any) => r.query), ['&tier=low&ripplemap=1024&ripplesleep=0', '&tier=low&ripplemap=512&ripplesleep=1']);
  for (const r of p.runs) assert.deepEqual(r.views, ['shore', 'balmora-street']);
  assert.deepEqual(m.expectedSettings({ ripplemap: 512, ripplesleep: 1 }), [
    { section: 'Water', key: 'ripple map size', value: '512' }, { section: 'Water', key: 'web ripple sleep', value: 'true' }]);
  assert.equal(pageSettings('?tier=low&ripplemap=1024&ripplesleep=0').get('Water/ripple map size'), '1024');
  assert.equal(pageSettings('?tier=low&ripplemap=1024&ripplesleep=0').get('Water/web ripple sleep'), 'false');
  assert.equal(pageSettings('?tier=low&ripplemap=512&ripplesleep=1').get('Water/ripple map size'), '512');
});

test('OT3-1260: two ash-storm boots of their own (?eyefade=0 / ?eyefade=1) at the street and in Balmora', opts, async () => {
  const m = await lib();
  const p = m.buildPlan({ tickets: ['1260'] });
  assert.deepEqual(p.runs.map((r: Any) => [r.query, r.weather]), [['&tier=high&eyefade=0', 'ash'], ['&tier=high&eyefade=1', 'ash']]);
  assert.deepEqual(m.expectedSettings({ eyefade: 0 }), [{ section: 'Shaders', key: 'weather particle eye fade', value: 'false' }]);
  assert.equal(pageSettings('?tier=high&eyefade=0').get('Shaders/weather particle eye fade'), 'false');
  assert.equal(pageSettings('?tier=high&eyefade=1').get('Shaders/weather particle eye fade'), 'true');
});
