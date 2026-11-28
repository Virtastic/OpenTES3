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
  assert.deepEqual(base.path, ['inland', 'grazing', 'coast', 'bay', 'shore', 'ground', 'street', 'hill-coast', 'hill-isles'],
    'the baseline passes inland (shot by no ticket of its own) on the way, as every spawn run does');
  for (const r of p.runs) {
    const spots = r.views.map((v: Any) => m.VIEWS[v].spot);
    assert.deepEqual(spots, [...spots].sort((a: string, b: string) => (a === b ? 0 : a === 'spawn' ? -1 : 1)), `${r.name}: never back from the hill`);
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
  // 958 is the only weather question; the rest are forced clear for comparability.
  for (const r of p.runs) assert.equal(r.weather, r.uses.every((u: Any) => u.ticket === 'OT3-958') ? 'foggy' : 'clear', r.name);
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
  assert.match(html, /<h2>OT3-957: /);
  assert.match(html, /class="e">not at the hill</);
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
    assert.match(String(m.hourCheck({ h0: 9, rest: 3, hour, want: 12 })), /want 12; rest:3 from 9/, `hour ${hour}`);
  }
  assert.match(m.hourCheck({ h0: 9, rest: 3, hour: 9.02, want: 12, when: 'after the last shot' }), /after the last shot/);
  assert.equal(m.hourCheck({ h0: 9, rest: 3, hour: 12, want: 12 }), null);
  assert.equal(m.hourCheck({ h0: 9, rest: 3, hour: 11.9, want: 12 }), null);
  assert.equal(m.hourCheck({ h0: 11.9, rest: 0, hour: 11.9, want: 12 }), null, 'already there: no rest, no problem');
  assert.equal(m.hourCheck({ h0: 20, rest: 4, hour: 0.1, want: 0 }), null, 'across midnight');
  assert.match(m.hourCheck({ h0: 20, rest: 4, hour: 23.5, want: 0 }), /no rest|rest:4/);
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
  const ALSO: Record<string, string[]> = { fogend: ['Fog/distant land fog start'] };
  for (const r of p.runs) {
    const cfg = pageSettings(`?stream${r.query}`);
    for (const e of m.expectedSettings(r.params)) assert.equal(cfg.get(`${e.section}/${e.key}`), e.value, `${r.name} ${r.query}: [${e.section}] ${e.key}`);
    const base = pageSettings(`?stream&tier=${r.tier}`);
    const moved = [...new Set([...cfg.keys(), ...base.keys()])].filter((k) => cfg.get(k) !== base.get(k)).sort();
    // A switch whose value is the tier's default moves nothing (OT3-985 made object shadows the mid/high
    // default, so s990's historical OT3-956 objshadow=1 variants now equal their base): every other moves its key.
    const want = Object.entries(r.params)
      .filter(([k, v]) => base.get(`${m.SETTING_OF[k][0]}/${m.SETTING_OF[k][1]}`) !== m.SETTING_OF[k][2](v))
      .flatMap(([k]) => [`${m.SETTING_OF[k][0]}/${m.SETTING_OF[k][1]}`, ...(ALSO[k] ?? [])]);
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
  assert.equal(high.get('Terrain/composite map resolution'), undefined);
  assert.equal(high.get('Terrain/vertex lod mod'), '-1');
  assert.equal(pageSettings('?stream&tier=mid').get('Fog/distant land fog end'), '24576');
  assert.equal(low.get('Shadows/maximum shadow map distance'), '512');
});

test('s990 is wired: a MEASURE_ON scenario over the look-ab plan, its id unique, documented', opts, () => {
  const s = readFileSync(join(WB, 'mp-scenarios', 's990-look-ab.mjs'), 'utf8');
  assert.match(s, /if \(!measuring\(\)\) \{ ctx\.log\('SKIP: a measurement scenario/);
  assert.match(s, /from '\.\.\/look-ab\.mjs'/);
  assert.match(s, /from '\.\.\/image-diff\.mjs'/);
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /export const serverRules = SERVER_RULES;/);
  assert.match(s, /hourCheck\(\{ h0, rest, hour: out\.hour, want: HOUR \}\)/);
  assert.match(s, /hourCheck\(\{ h0, rest, hour: out\.hourEnd, want: HOUR, when: 'after the last shot' \}\)/);
  assert.match(s, /harness-out', 'look-ab'/);
  // The camera is set up and every pose read back and settled (OT3-955..958 after 17eabffd).
  assert.match(s, /runLine\(ctx, c, 'fargoth', 'DisableVanityMode'\)/);
  assert.match(s, /runLine\(ctx, c, 'fargoth', 'PCForce1stPerson'\)/);
  assert.match(s, /poseCheck\(want, await poseNow\(c\)\)/);
  assert.match(s, /settleVerdict\(samples, /);
  assert.match(s, /for \(const view of run\.path\)/);
  assert.match(s, /poseSpread\(/);
  assert.ok(!/faceTarget|snapTo\(/.test(s), 'no relative aim, no loose snap');
  const ids = readdirSync(join(WB, 'mp-scenarios')).filter((f) => /^s990[-.]/.test(f));
  assert.deepEqual(ids, ['s990-look-ab.mjs'], 'the id is unique');
  assert.match(readFileSync(join(WB, 'mp-scenarios', 'JOURNEY.md'), 'utf8'), /\| s990 \| s990-look-ab\.mjs \| MEASUREMENT/);
  assert.match(readFileSync(join(ROOT, 'docs', 'MEASUREMENTS.md'), 'utf8'), /\| OT3-955[^\n]*SCENARIOS="s990"[^\n]*look-ab\/index\.json/);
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
  assert.match(m.faceCommand({ x: 0, y: 0, z: 0 }, 90, 0), /^face:100000\.0,0\.0,100\.0$/, 'no exponent, no -0');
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
  assert.match(orbit.off.join('; '), /camera mode Vanity \(wanted FirstPerson\); camera yaw -101/);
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
  assert.match(stale.off.join('; '), /no pitch .*rebake.*no camera .*rebake/);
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
  assert.match(cap.reason, /^cap 30000 ms: pagingGroups \d+ -> \d+/);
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
  assert.match(src, /export const THICK = new Set\(\['foggy'/);
  assert.match(src, /sceneStats\(decodePng\(readFileSync\(first\)\), \{ maxDominant: THICK\.has\(run\.weather\) \? 0\.8 : 0\.5 \}\)/);
});
