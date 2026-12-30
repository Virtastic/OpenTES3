// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2060: s2005's plan and verdicts (wasm-build/light-looks.mjs) without a browser: every light look has its pair, the
// one the maintainer has seen and the five still to decide come first, the two sides of a pair differ in that look's switch alone, each boot's settings
// are the ones the page really writes, and the counters catch a switch that did nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { srcMatch } from './srcassert';
import { withPageFns } from './pagecut';
import { MW } from './esmfacts';

const ROOT = join(import.meta.dirname, '..', '..'), WB = join(ROOT, 'wasm-build');
const opts = existsSync(join(WB, 'light-looks.mjs')) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const page = existsSync(join(ROOT, 'play', 'index.html')) ? opts : { skip: 'play/ is not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = async (): Promise<Any> => import(join(WB, 'light-looks.mjs'));
/** The query with one switch on: named off there already (the looks that are on by default since 2026-12-27), or added. */
const withOn = (q: string, sw: string): string => { const off = `&${sw.split('=')[0]}=0`; return `${q}&`.includes(`${off}&`) ? q.replace(off, `&${sw}`) : `${q}&${sw}`; };

test('the pairs: what the maintainer decides first; both sides exist and differ in one switch', opts, async () => {
  const m = await lib();
  assert.deepEqual(m.LOOKS.slice(0, 6).map((l: Any) => l.name), ['moonlight', 'indoorshadow', 'suncap', 'daycolour', 'meshround', 'meshflat']);
  const params = (b: string) => new URLSearchParams(m.BOOTS[b].query.slice(1));
  const own: Record<string, string> = { 'lightquad-a': 'lightquad', 'lightquad-b': 'lightquad', lowmoonlight: 'moonlight', lowroomshape: 'roomshape', lowlavalight: 'lavalight', lowsoftdark: 'softdark' };
  for (const l of m.LOOKS.filter((x: Any) => x.asked)) assert.equal(params(l.a).get('wet'), params(l.b).get('wet'), `${l.name}: the same ground`); // two computers, or two switches at once
  for (const l of m.LOOKS.filter((x: Any) => !x.cost && !x.asked)) { // a `cost` pair differs in every look: its own test below
    const a = params(l.a), b = params(l.b), name = own[l.name] ?? l.name;
    assert.equal(a.get('tier'), b.get('tier'), l.name);
    for (const p of [a, b]) assert.equal(p.get('wet'), p.get('tier') === 'high' ? '0' : null, `${l.name}: no rain left on one side's ground`);
    assert.notEqual(a.get(name), b.get(name), `${l.name}: the switch itself`);
    // What else differs acts elsewhere: moonlight outdoors by night, contact outdoors by day, the lamp looks indoors.
    const where = (v: string) => (m.VIEWS[v].interior ? 'in' : m.VIEWS[v].night ? 'night' : 'day');
    const acts: Record<string, string> = { moonlight: 'night', contact: 'day', suncap: 'day', lampamb: 'in', lampshadow: 'in', roomshape: 'in', lavalight: 'in', softdark: 'in', peoplecap: 'in', skin: 'in', grain: 'in', indoorshadow: 'in', lightquad: 'in', meshround: 'in', meshflat: 'in' };
    for (const k of new Set([...a.keys(), ...b.keys()])) {
      if (k === name || a.get(k) === b.get(k) || (k === 'skin' && !a.has('skin'))) continue; // skin is on by default on high
      for (const v of l.views) assert.notEqual(where(v), acts[k], `${l.name} at ${v}: ?${k}= differs too`);
    }
    for (const v of l.views) { assert.ok(m.VIEWS[v], v); if (acts[name]) assert.equal(where(v), acts[name], `${l.name} shows at ${v}`); }
  }
});

test('the plan: twenty-three boots for all, only the needed ones for one look, the clock rested forward, rooms last', opts, async () => {
  const m = await lib();
  const p = m.lightPlan();
  assert.equal(p.boots.length, 23);
  assert.deepEqual(m.lightPlan(['peoplecap']).boots.map((b: Any) => [b.name, b.views]), [['after', ['arrille', 'mages-torch']], ['people', ['arrille', 'mages-torch']]]);
  assert.deepEqual(m.lightPlan(['lowmoonlight']).boots.map((b: Any) => [b.name, b.views.length]), [['lownight', 4], ['lowmoon', 4]]);
  assert.deepEqual(m.lightPlan(['lowroomshape', 'lowlavalight']).boots.map((b: Any) => [b.name, b.views.length]), [['lownight', 4], ['lowshape', 2], ['lowlava', 2]]);
  assert.deepEqual(m.lightPlan(['softdark']).boots.map((b: Any) => [b.name, b.views]), [['after', ['tower-stair', 'tower-hall']], ['dark', ['tower-stair', 'tower-hall']]]);
  assert.deepEqual(m.lightPlan(['grain']).boots.map((b: Any) => [b.name, b.views]), [['grainoff', ['arrille', 'arrille-wall']], ['grainon', ['arrille', 'arrille-wall']]]);
  assert.deepEqual(p.boots[0].views, ['seyda-morning', 'balmora-afternoon', 'balmora-moonless', 'balmora-moon', 'docks-moon', 'canton-moon', 'arrille', 'mages', 'waistworks']);
  assert.deepEqual(m.lightPlan(['indoorshadow']).boots.map((b: Any) => b.name), ['low', 'lowflat']);
  assert.throws(() => m.lightPlan(['moon']), /unknown look moon/);
  assert.ok(m.lightMinutes(p) > 100 && m.lightMinutes(p) < 470, `${m.lightMinutes(p)} min`);
});

test('what all looks cost together: only when asked for, high first; the release as it is against the live build\'s looks', page, async () => {
  const m = await lib(), html = readFileSync(join(ROOT, 'play', 'index.html'), 'utf8');
  const p = m.lightPlan(['all-high', 'all-mid', 'all-low']);
  assert.deepEqual(p.boots.map((b: Any) => b.name), ['highlive', 'highall', 'midlive', 'midall', 'lowlive', 'lowall']);
  for (const b of p.boots) assert.deepEqual(b.views, ['balmora-noon', 'hill-noon', 'mages'], b.name);
  const at = html.indexOf('var rW = (typeof window!=='), end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  const effects = (query: string): string[] => {
    const ctx: Any = { window: { __omwFxOff: [] }, navigator: { deviceMemory: 8, hardwareConcurrency: 8 }, location: { search: `?stream${query}` },
      ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' }, append: () => {}, StreamFS: { engineOpts: () => [], applySetting: (s: string) => s }, OMW_FX_EFFECTS: [], OMW_HDR_TIER_DEFAULTS: true, omwGl: { renderer: 'ANGLE (Intel, Intel(R) Arc(tm) A750 Graphics)' } };
    vm.runInNewContext(withPageFns(html, `${html.slice(at, end)}\nthis.__out = omwFxFromSettings(settingsCfg);`), ctx);
    return Object.keys(ctx.__out).filter((k) => ctx.__out[k]);
  };
  const free = ['ghosts', 'idlegestures', 'lampcolour', 'ownstage', 'rainlite', 'watercull']; // no pixels, nothing without the filmic curve, or a saving
  for (const t of ['high', 'mid', 'low']) {
    assert.deepEqual(effects(m.BOOTS[`${t}live`].query).filter((k) => !free.includes(k)), [], `${t}: a look is still on beside the live build's`);
    assert.deepEqual(effects(m.BOOTS[`${t}all`].query), effects(`&tier=${t}`), `${t}: the release as it is`);
  }
  assert.ok(effects('&tier=high').length > 18);
});

test('a reading of several windows: the median, without the one long frame of each; none without a timed window', opts, async () => {
  const m = await lib();
  const w = (gpuMs: number, gpuMaxMs: number, gpuPost: number): Any => ({ gpuMs, gpuMaxMs, gpuTimed: 10, gpuShadow: 0, gpuBefore: 0, gpuScene: 2, gpuPost, gpuCanvas: 0.1, draws: 100, frameMs: 9 });
  const r = m.medianPerf([w(5.3, 8, 1), w(5, 5, 1.2), w(7, 7, 3)]);
  assert.equal(r.windows, 3); assert.equal(Math.round(r.gpuMs * 100), 500); assert.equal(r.gpuPost, 1.2);
  assert.equal(m.medianPerf([{ gpuMs: null, gpuTimed: 0 }]), null);
  assert.match(m.partsNote(r, m.medianPerf([w(7, 7, 3)])), /^GPU 5\.00 -> 7\.00 ms \(\+2\.00\): .*effects 1\.20 -> 3\.00/);
  assert.match(m.partsNote(null, r), /not measured/);
});

test('a torch lit for a picture is put away before the next view, or the boot ends there (OT3-2871)', opts, () => {
  srcMatch(readFileSync(join(WB, 'mp-scenarios', 's2005-light-looks-ab.mjs'), 'utf8'),
    /\} catch \(e\) \{\n[^\n]*\{ fail\(`\$\{name\}: \$\{errMsg\(e\)\}`\); break; \}[\s\S]{0,500}?if \(v\.holds\) \{\s*await c\.cmd\(`unequip:\$\{CARRIED_LEFT\}`\);\s*await c\.waitFor\([^\n]*< 0`, 30_000/);
});

test('the repaired meshes: three single pictures in boots that go there anyway, each at a place of its own (OT3-2480)', opts, async () => {
  const m = await lib();
  const night = ['daycolour', 'indoorshadow', 'suncap', 'grain'], bare = m.lightPlan(night), p = m.lightPlan([...night, 'meshes']);
  assert.deepEqual(p.boots.map((b: Any) => b.name), bare.boots.map((b: Any) => b.name), 'no boot more');
  assert.deepEqual(bare.stops, []);
  const added = p.boots.flatMap((b: Any, i: number) => b.views.filter((v: string) => !bare.boots[i].views.includes(v)).map((v: string) => [b.name, v]));
  assert.deepEqual(added.sort(), [...m.MESH_STOPS].sort());
  const views = (n: string) => p.boots.find((b: Any) => b.name === n).views;
  for (const [boot, view] of m.MESH_STOPS) {
    const v = m.VIEWS[view], before = views(boot)[views(boot).indexOf(view) - 1];
    assert.ok(v.stand && [v.stand.x, v.stand.y, v.stand.z, v.yaw, v.pitch].every(Number.isFinite), view);
    assert.ok(Math.hypot(v.stand.x, v.stand.y) > 0, `${view}: a real place, not a placeholder`);
    if (view !== 'barrow-rock') assert.equal(m.VIEWS[before].interior.cell, v.interior.cell, `${view} follows a view of its own room`);
  }
  assert.equal(views('after').at(-1), 'barrow-rock');
  srcMatch(readFileSync(join(WB, 'mp-scenarios', 's2005-light-looks-ab.mjs'), 'utf8'), /v\.stand \? 500 : 3000[\s\S]*reachPose\(ctx, c, want, \{ snap: !!v\.stand \}\);\n\s*if \(!here && v\.stand\) await ctx\.sleep\(3000\);/);
  const html = m.lookSheet([{ look: 'meshes', view: 'mages-stairs', renderer: 'webgpu', a: null, b: 'm.png', diff: null, notes: [] }], 'T');
  assert.match(html, /Repaired meshes/); assert.match(html, /src="m\.png"/);
});

test('rooms with foes: every tomb, ruin and lava room is marked, and a view whose player died is never a picture of the place he woke in (2026-12-23)', opts, async () => {
  const m = await lib();
  const rooms = m.LOOKS.filter((l: Any) => /roomshape|lavalight/.test(l.name)).flatMap((l: Any) => l.views);
  assert.ok(rooms.length >= 5);
  for (const v of [...rooms, 'barrow-rock']) assert.ok(m.VIEWS[v].foes, v);
  const src = readFileSync(join(WB, 'mp-scenarios', 's2005-light-looks-ab.mjs'), 'utf8');
  srcMatch(src, /VIEWS\[n\]\.foes\) \? await toughen\(/);
  srcMatch(src, /shot\.cell\.toLowerCase\(\) !== roomOf\(v\)\.toLowerCase\(\)\) throw/);
});

test('medium for the release notes: haze by day and moonlight by night, two boots, only when asked for (OT3-1186, OT3-1142)', opts, async () => {
  const m = await lib(), p = m.lightPlan(['midmoon', 'midhaze']);
  assert.deepEqual(p.boots.map((b: Any) => [b.name, b.views]), [['midbare', ['balmora-moon', 'hill-morning']], ['midnote', ['balmora-moon', 'hill-morning']]]);
  for (const b of p.boots) assert.match(b.query, /tier=mid/);
  assert.ok(!m.lightPlan().looks.some((l: Any) => l.asked));
  const three = m.lightPlan(['midmoon', 'midhaze', 'laptop', 'laptopmoon']);
  assert.deepEqual(three.boots.map((b: Any) => b.name), ['laptop', 'midbare', 'midnote'], 'one boot more, and first: most players have it');
  for (const [look, a] of [['moonsoft', 'after'], ['midmoonsoft', 'midnote'], ['laptopmoonsoft', 'laptop'], ['lowmoonsoft', 'lowmoon']] as const) { // OT3-3617
    const l = m.LOOKS.find((x: Any) => x.name === look);
    assert.equal(l.a, a);
    assert.equal(m.BOOTS[l.b].query, withOn(m.BOOTS[a].query, 'moonsoft=1'), `${look}: one switch`);
    assert.deepEqual(m.BOOTS[l.b].cfg, { ...m.BOOTS[a].cfg, 'Shaders/web moon soft': 'true' }, `${look}: and the settings of its partner`);
  }
  const near = m.lightPlan(['laptop', 'laptopshadow']);
  assert.deepEqual(near.boots.map((b: Any) => b.name), ['laptop', 'laptopnear', 'midnote']);
  assert.equal(near.boots[1].query, `${near.boots[0].query}&shadowdist=3072`, 'the shadow distance alone');
  const snug = m.lightPlan(['laptopsnug']).boots;
  assert.deepEqual(snug.map((b: Any) => b.query), [near.boots[0].query, withOn(near.boots[0].query, 'snugshadow=1')], 'the snug fit alone (OT3-3353)');
  const both = m.lightPlan(['laptopboth']).boots;
  assert.deepEqual(both.map((b: Any) => [b.query, [...b.views].sort()]), ['0', '1'].map((v) =>
    [near.boots[0].query.replace('&suncap=1', '') + `&suncap=${v}&daycolour=${v}`, ['balmora-noon', 'skaal-noon']]), 'the sun cap and the colours, both off and both on, on the laptop of above');
  assert.deepEqual(m.lightPlan(['highsnow']).boots.map((b: Any) => [b.name, b.views]), [['after', ['skaal-noon']], ['colour', ['skaal-noon']]], 'snow under the film curve (OT3-1317)');
  assert.deepEqual(three.boots[0].views, ['balmora-noon', 'balmora-moon', 'hill-morning', 'tomb-hall']);
});

test('the pairs of January: `after` with one switch more or less, and a dense screen without its size is no pair', opts, async () => {
  const m = await lib(), want: Record<string, string> = { glass: 'glass=0', bones: 'barebones=0', packmodels: 'noassets=1', highsnug: 'snugshadow=1', fullres: 'fullres=1' };
  const p = m.lightPlan(Object.keys(want));
  assert.equal(p.boots.length, 6, 'one common boot and one each');
  for (const l of p.looks) {
    const other = l.a === 'after' ? l.b : l.a;
    assert.ok(l.asked && [l.a, l.b].includes('after'), l.name);
    assert.equal(m.BOOTS[other].query, withOn(m.BOOTS.after.query, want[l.name]!), l.name);
  }
  assert.equal(m.VIEWS['balmora-long'].pose.yaw, 188.5, 'along the street and nearly along the light');
  srcMatch(readFileSync(join(WB, 'mp-scenarios', 's2005-light-looks-ab.mjs'), 'utf8'), /if \(!SCREEN \|\| drawn\.full !== all \|\| !drawn\.after \|\| drawn\.after === all\) failures\.push/);
});

test('OT3-1195: small flames far off: one switch apart, a hall behind three doors, eight frames of each side', opts, async () => {
  const m = await lib(), p = m.lightPlan(['farflame']), v = m.VIEWS['council-hall'];
  assert.deepEqual(p.boots.map((b: Any) => [b.name, b.views]), [['after', ['mages', 'council-hall']], ['farflame', ['mages', 'council-hall']]], 'the hall last: nothing has to find its way out again');
  assert.equal(m.BOOTS.farflame.query, withOn(m.BOOTS.after.query, 'farflame=1'));
  assert.equal(m.BOOTS.lowflame.query, withOn(m.BOOTS.lownight.query, 'farflame=1'), 'low cuts off what is brighter than white: a picture of its own');
  assert.deepEqual(m.lightPlan(['lowfarflame']).boots.map((b: Any) => [b.name, b.views]), [['lownight', ['mages', 'council-hall']], ['lowflame', ['mages', 'council-hall']]]);
  assert.equal(m.roomOf(v), 'Ald-ruhn, Redoran Council Hall');
  assert.equal(m.roomOf(m.VIEWS.mages), m.VIEWS.mages.interior.cell);
  const src = readFileSync(join(WB, 'mp-scenarios', 's2005-light-looks-ab.mjs'), 'utf8');
  srcMatch(src, /await enterDoor\(ctx, c, v\.interior\); await goThrough\(c, v\.through\);/);
  srcMatch(src, /for \(let i = 0; i < \(v\.frames \?\? 0\); i\+\+\)/);
});

test('OT3-1190: the repaired hair: one switch apart, every model of the list on one\'s own head, and that view the last of its boot', opts, async () => {
  const m = await lib(), p = m.lightPlan(['cleanhair', 'farflame']);
  assert.deepEqual(p.boots.map((b: Any) => [b.name, b.views.at(-1)]), [['after', 'hair-noon'], ['cleanhair', 'hair-noon'], ['farflame', 'council-hall']]);
  assert.equal(m.BOOTS.cleanhair.query, withOn(m.BOOTS.after.query, 'cleanhair=1'));
  assert.equal(m.VIEWS['hair-noon'].figures, m.HAIRS);
  assert.deepEqual([[0, Math.PI], [3, 3 - Math.PI], [1, 1], [1, 1 + 2 * Math.PI], [0, undefined]].map(([a, b]) => m.opposite(a, b)), [true, true, false, false, false]);
  const root = join(WB, '..'), yaml = readFileSync(join(root, 'openmw', 'files', 'data', 'meshfixes', 'meshfixes.yaml'), 'utf8');
  const listed = yaml.split(/^  - mesh: /m).filter((e) => /switch: hair\}/.test(e.replace(/^#.*$/gm, ''))).map((e) => /^meshes\/b\/(.+)\.nif\n/.exec(e)?.[1]);
  if (listed.length) assert.deepEqual(m.HAIRS.map((h: Any) => h.hair).sort(), listed.sort()); // none until their hashes were counted
  const src = readFileSync(join(WB, 'mp-scenarios', 's2005-light-looks-ab.mjs'), 'utf8');
  srcMatch(src, /if \(v\.figures\) await figuresHere\(c, name, boot\.name\);/);
  srcMatch(readFileSync(join(root, 'openmw', 'files', 'data', 'scripts', 'mp', 'player.lua'), 'utf8'), /cmd:match\('\^cam:round:\(-\?%d\+\):\(%d\+\)\$'\)/);
});

test('OT3-3500: a room first, and then the street: the same page on both sides, high and medium, and a wider near map fails the pair', opts, async () => {
  const m = await lib(), p = m.lightPlan(['fromroom', 'midfromroom']);
  assert.deepEqual(p.boots.map((b: Any) => [b.name, b.via ?? null]), [['after', null], ['fromroom', 'arrille'], ['midstreet', null], ['midfromroom', 'arrille']]);
  for (const l of p.looks) assert.equal(m.BOOTS[l.a].query, m.BOOTS[l.b].query, l.name);
  for (const b of p.boots) for (const v of b.views) assert.ok(!m.VIEWS[v].interior, `${b.name}: outdoors only, so no other room comes first`);
  const side = (width0: number) => ({ casts: true, stats: { width0 } });
  assert.deepEqual(p.looks.map((l: Any) => l.near), [4096, 2048]);
  const at = (...w: (number | null)[]) => w.map((width0) => (width0 === null ? null : { width0, split: 1700 })), level = at(4096, 4096);
  assert.equal(m.lookUpProblem(level, at(4096, 8192, 4096, 4096), 4096), null);
  assert.equal(m.lookUpProblem(at(2048, 2048), at(2048, 2048, 4096, 2048), 2048), null);
  assert.match(m.lookUpProblem(level, at(4096, 4096, 4096, 4096), 4096), /^not shown/, 'an end that moved out, but not far enough for the next size, shows nothing');
  assert.match(m.lookUpProblem(at(4096, 8192), at(8192), 4096), /4096 and then 8192 units wide in the street, not 4096/);
  assert.ok(m.lookUpProblem(at(4096, null), at(8192), 4096), 'a reading that failed is no PASS');
  assert.match(m.lookUpProblem(level, at(null, null, null, null), 4096), /^not shown/);
  srcMatch(readFileSync(join(WB, 'mp-scenarios', 's2005-light-looks-ab.mjs'), 'utf8'), /const over = UP \?\? VIEWS\['balmora-over'\]\.pose/);
  assert.equal(m.shadowProblem('size', 'balmora-long', side(4096), side(4096), 4096), null);
  assert.match(m.shadowProblem('size', 'balmora-long', side(16384), side(16384), 4096), /not 4096/, 'both wrong is wrong');
  const over = m.VIEWS['balmora-over'].pose, landing = (await import(join(WB, 'drawup.mjs'))).placeNamed('balmora-landing');
  assert.deepEqual([landing.spot.x, landing.spot.y, landing.spot.z, landing.yaw, landing.pitch, landing.optIn], [over.x, over.y, over.z, over.yaw, over.pitch, true]);
  assert.match(m.shadowProblem('size', 'balmora-long', side(16384), side(4096), 4096), /16384 units wide on the left and 4096/);
  assert.match(m.shadowProblem('size', 'balmora-long', side(0), side(0), 4096), /0 units/);
  srcMatch(readFileSync(join(WB, 'mp-scenarios', 's2005-light-looks-ab.mjs'), 'utf8'), /if \(boot\.via\) [^]*?await enterDoor\(ctx, c, r\.interior\)[^]*?const start = placeNamed/);
});

test('low, the savings and what they pay for: only when asked for, each side one switch or one named set apart (OT3-956, OT3-2489, OT3-2487)', opts, async () => {
  const m = await lib(), names = ['lowfarshadow', 'lowshore', 'lowaniso', 'lowplan'], p = m.lightPlan(names);
  assert.ok(!m.lightPlan().looks.some((l: Any) => names.includes(l.name)));
  assert.deepEqual(p.boots.map((b: Any) => b.name), ['lownow', 'lowfar', 'lowshore', 'lowshore8', 'lowplan']);
  const apart = (l: Any) => {
    const [a, b] = [l.a, l.b].map((n: string) => new URLSearchParams(m.BOOTS[n].query.slice(1)));
    assert.deepEqual([...a!.keys()], [...b!.keys()], `${l.name}: both sides name the same switches`);
    return [...a!.keys()].filter((k) => a!.get(k) !== b!.get(k)).map((k) => `${k} ${a!.get(k)} ${b!.get(k)}`);
  };
  const far = ['shadowdist 512 768', 'shadowfade 0.6 0.8'], shore = ['shore 0 1', 'foam 0 1'], eight = ['aniso 16 8'];
  assert.deepEqual(p.looks.map(apart), [far, shore, eight, ['indoorshadow 1 0', ...far, ...shore, ...eight]]);
  for (const l of p.looks) assert.ok(l.cost && !l.on, `${l.name}: timed, and off`);
  assert.ok(m.LOOKS.find((l: Any) => l.name === 'lowplan').views.some((v: string) => m.VIEWS[v].interior), 'the indoor saving is seen indoors');
});

test('low as the pairs have it is low as the page has it: a default that changes must change here too', page, async () => {
  const m = await lib(), html = readFileSync(join(ROOT, 'play', 'index.html'), 'utf8');
  const tier = /^ +low: +\{[^\n]*shadowDist: '(\d+)', +shadowFade: '([\d.]+)'/m.exec(html);
  const now = new URLSearchParams(m.BOOTS.lownow.query.slice(1));
  assert.deepEqual([now.get('shadowdist'), now.get('shadowfade')], [tier?.[1], tier?.[2]]);
  const s2009 = (await import(join(WB, 'outdoor-looks.mjs')) as Any).LOOKS.shore.scenes;
  for (const [view, scene] of [['point-noon', 'shore-point'], ['beach-dusk', 'shore-dusk']]) {
    const { x, y, z, yaw, pitch, hour } = s2009.find((s: Any) => s.name === scene);
    assert.deepEqual({ ...m.VIEWS[view!].pose, hour: m.VIEWS[view!].hour }, { x, y, z, yaw, pitch, hour }, view);
  }
});

test('the spells: cast in a boot that stands there anyway, at noon and in a dark room, the room last (OT3-2749)', opts, async () => {
  const m = await lib();
  const night = ['daycolour', 'indoorshadow', 'suncap', 'grain', 'contact', 'meshes'], bare = m.lightPlan(night), p = m.lightPlan([...night, 'spells']);
  assert.deepEqual(bare.spells, []);
  assert.deepEqual(p.boots, bare.boots, 'no boot and no view more');
  const views = p.boots.find((b: Any) => b.name === 'after').views;
  assert.deepEqual(p.spells, [['after', 'docks-noon'], ['after', 'barrow-rock']]);
  assert.equal(m.VIEWS['docks-noon'].hour, 12);
  assert.equal(views.at(-1), 'barrow-rock', 'nothing there puts the camera back');
  for (const s of m.SPELLS) assert.ok(s.at.every((ms: number, i: number) => ms > (s.at[i - 1] ?? 0)), s.name);
  const html = m.lookSheet([{ look: 'spells', view: 'docks-noon', renderer: 'webgpu', what: 'w', files: ['s0.png', 's1.png'], notes: [] }], 'T');
  assert.match(html, /src="s1\.png"/);
});

test('the spells are what the retail game has: a fire shield on oneself, fire over an area at a target', { skip: opts.skip || !MW }, async () => {
  const m = await lib();
  const { readRecords, zstr } = await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs')) as Any;
  const found: Record<string, number[][]> = {};
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) if (r.type === 'SPEL')
    found[zstr(r.subs.find((s: Any) => s[0] === 'NAME')[1]).toLowerCase()] = r.subs.filter((s: Any) => s[0] === 'ENAM').map((s: Any) => [s[1].readInt16LE(0), s[1].readInt32LE(4), s[1].readInt32LE(8), s[1].readInt32LE(12)]);
  const [shield, area] = m.SPELLS;
  assert.deepEqual(found[shield.spell], [[4, 0, 0, shield.lasts]]); // Fire Shield, self
  assert.deepEqual(found[area.spell]!.map((e) => e.slice(0, 3)), [[14, 2, 10]]); // Fire Damage, target, 10 feet
});

test('an engine without this checkout\'s mesh fix list is a failure with its reason (OT3-2480)', opts, async () => {
  const { meshListProblem } = await lib();
  const yaml = 'version: 1\nmeshes:\n  - mesh: meshes/x/a.nif\n    hash: 01\n  - mesh: meshes/x/A.nif\n    hash: 02\n  - mesh: meshes/x/b.nif\n    hash: 03\n';
  const read = '[log] [23:00:00.000 I] Mesh fix list: 2 meshes';
  assert.equal(meshListProblem([read], yaml), null, 'two entries for one mesh count once, as in the engine');
  assert.match(meshListProblem(['[log] [E] Mesh fix list meshfixes/meshfixes.yaml ignored, error: bad'], yaml), /ignored, error: bad/);
  assert.match(meshListProblem(['[log] [I] Mesh fix list: 327 meshes'], yaml), /327 meshes, 2 in this checkout/);
  assert.match(meshListProblem([], yaml), /never said/);
  assert.match(meshListProblem([read, '[W] Mesh fixes meshes/x/a.nif: 1 applied, 2 did not match'], yaml), /did not match/);
  // OT3-1190: names with a space in them, alike up to it
  const elves = 'version: 1\nmeshes:\n  - mesh: meshes/b/b_n_dark elf_f_hair_08.nif\n    hash: 01\n  - mesh: meshes/b/b_n_dark elf_m_hair_09.nif\n    hash: 02\n';
  assert.equal(meshListProblem([read], elves), null, 'two meshes');
  assert.match(meshListProblem([read, '[W] Mesh fixes meshes/b/b_n_dark elf_f_hair_08.nif: 0 applied, 1 did not match'], elves), /did not match/);
  srcMatch(readFileSync(join(WB, 'mp-scenarios', 's2005-light-looks-ab.mjs'), 'utf8'), /if \(list\) fail\(`the repaired meshes: /);
});

test('each boot writes the settings the plan expects of it', page, async () => {
  const m = await lib();
  const { settingsSections } = await import(join(WB, 'drawup.mjs')) as Any;
  const html = readFileSync(join(ROOT, 'play', 'index.html'), 'utf8');
  const at = html.indexOf('var rW = (typeof window!=='), end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  // The second round: the server's config has [fx] off = ["contact", "ssao"].
  for (const off of [[], ['contact', 'ssao']]) for (const [name, b] of Object.entries<Any>(m.BOOTS)) {
    const ctx: Any = { window: { __omwFxOff: off }, navigator: { deviceMemory: 8, hardwareConcurrency: 8 }, location: { search: `?stream${b.query}` },
      ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' }, append: () => {}, StreamFS: { engineOpts: () => [], applySetting: (s: string) => s }, OMW_FX_EFFECTS: ['ssao', 'contact'], OMW_HDR_TIER_DEFAULTS: true, omwGl: { renderer: 'ANGLE (Intel, Intel(R) Arc(tm) A750 Graphics)' } };
    vm.runInNewContext(`${withPageFns(html, html.slice(at, end))}\nthis.__out = settingsCfg;`, ctx);
    const got = settingsSections(ctx.__out);
    assert.deepEqual(m.cfgProblems(b, got, off), [], `${name}, off: ${off}`);
    if (off.length && name === 'highall') assert.equal(m.cfgProblems(b, got).length, 2, 'without the list both are missed');
  }
  assert.match(m.cfgProblems(m.BOOTS.room, {})[0], /web lamp ambient is null/);
});

test('the counters: a moon where he is, no shadows without him, a light the lamps turned', opts, async () => {
  const m = await lib();
  const at = (dx: number, dy: number, dz: number, elev: number) => ({ casts: true, stats: { light: true, dx, dy, dz, elev, frame: 9 } });
  const none = { casts: false, stats: { light: false, frame: 9 } }, sun = at(0.9, -0.2, -0.3, 18);
  assert.equal(m.shadowProblem('moon', 'balmora-moon', sun, at(0.15, -0.45, -0.88, 62)), null); // day 2, 01:00
  assert.match(m.shadowProblem('moon', 'balmora-moon', sun, sun), /not where Masser is/);
  assert.match(m.shadowProblem('moon', 'balmora-moon', sun, none), /though Masser is up/);
  assert.equal(m.shadowProblem('moon', 'balmora-moonless', sun, none), null);
  assert.match(m.shadowProblem('moon', 'balmora-moonless', sun, sun), /Masser is down/);
  assert.equal(m.shadowProblem('none', 'arrille', sun, none), null);
  assert.match(m.shadowProblem('none', 'arrille', sun, sun), /still drawn/);
  assert.equal(m.shadowProblem('turned', 'arrille', sun, at(0.1, 0.3, -0.95, 71)), null);
  assert.match(m.shadowProblem('turned', 'arrille', sun, sun), /turned 0\.0 degrees/);
  assert.match(m.shadowProblem('turned', 'arrille', { casts: false }, { casts: false }), /TEST_HOOKS/);
  assert.equal(m.shadowProblem(undefined, 'arrille', none, none), null);
  assert.equal(m.castsNow({ frame: 8 }, { frame: 16, light: true }), true);
  assert.equal(m.castsNow({ frame: 8, light: true }, { frame: 8, light: true }), false, 'old counters: the pass is skipped');
  const down = { dx: 0, dy: 0, dz: -1 }, turned = (deg: number) => ({ dx: Math.sin(deg * Math.PI / 180), dy: 0, dz: -Math.cos(deg * Math.PI / 180) });
  const eased = m.turnsOf([{ t: 0, ...down }, { t: 130, ...down }, { t: 490, ...turned(41.1) }]);
  assert.ok(Math.abs(eased.most - 41.1) < 0.01 && eased.ms === 360, 'the biggest turn and its time');
  assert.equal(eased.jumps.length, 0, '41.1 degrees in 0.36 s is the ease at 23 fps');
  assert.equal(m.turnsOf([{ t: 0, ...down }, { t: 130, ...turned(41.1) }]).jumps.length, 1, 'the same turn in 0.13 s is a jump');
  assert.deepEqual(m.slowFrames([50, 50, 210, 50, 50]), [{ ms: 210, at: 0.3 }]);
  assert.deepEqual(m.slowFrames([]), []);
  assert.match(m.longestNote({ t: 240, ms: { lua: 20, rend: 190, gc: 1 } }), /240 ms, rend 190, lua 20$/);
  assert.match(m.longestNote(null), /no frame of 100 ms/);
});

test('the canton at night is seen from open ground, not from between two rocks in the moon\'s shade (2026-12-22)', opts, async () => {
  const { pose } = (await lib()).VIEWS['canton-moon'];
  assert.ok(Math.hypot(pose.x - 45070, pose.y + 77827) > 1000, 'terrain_rock_ai_12 and _06 stand there');
  assert.ok(pose.yaw > 150 && pose.yaw < 210, 'it looks south, at the sides the moon lights');
});

test('what a pair costs is said from the GPU\'s own clock, the shadow pass by itself', opts, async () => {
  const { costNote } = await lib();
  assert.equal(costNote({ gpuMs: 6.04, gpuShadow: 1.2 }, { gpuMs: 5.96, gpuShadow: 0 }), 'GPU 6.0 -> 6.0 ms, the shadow pass 1.2 -> 0.0');
  assert.equal(costNote(null, { gpuMs: 5 }), 'GPU time not measured');
});

test('the sheet: every look asked for, before and after, and a missing picture says so', opts, async () => {
  const m = await lib();
  const html = m.lookSheet([{ look: 'moonlight', view: 'docks-moon', renderer: 'webgpu', a: 'a.png', b: null, diff: null, notes: ['x < y'] }], 'T');
  assert.match(html, /src="a\.png"/); assert.match(html, /no picture/); assert.match(html, /x &lt; y/); assert.match(html, /on in this build/);
  assert.ok(!html.includes('contact shadows'), 'looks without rows are left out');
});

test('s2005 runs this plan: a measurement, both renderers, listed', opts, () => {
  const s = readFileSync(join(WB, 'mp-scenarios', 's2005-light-looks-ab.mjs'), 'utf8');
  srcMatch(s, /if \(!measuring\(\)\) \{ ctx\.log\('SKIP: a measurement scenario/);
  srcMatch(s, /from '\.\.\/light-looks\.mjs'/);
  srcMatch(s, /wgslMisses\(c\)/, 'a missing shader fails the run');
  srcMatch(readFileSync(join(WB, 'mp-scenarios', 'JOURNEY.md'), 'utf8'), /^\| s2005 \| s2005-light-looks-ab\.mjs \|/m);
});

test('the asset pack without and with: only when asked for, the two sides differ in ?noassets alone, and a boot says which it had', opts, async () => {
  const m = await lib(), p = m.lightPlan(['pack-mid', 'pack-low']);
  assert.deepEqual(p.boots.map((b: Any) => b.name), ['midraw', 'midall', 'lowraw', 'lowall'].sort((x, y) => Object.keys(m.BOOTS).indexOf(x) - Object.keys(m.BOOTS).indexOf(y)));
  for (const b of p.boots) assert.deepEqual([...b.views].sort(), ['balmora-noon', 'canton-noon', 'eight-plates'], b.name);
  for (const t of ['mid', 'low']) assert.equal(m.BOOTS[`${t}raw`].query, `${m.BOOTS[`${t}all`].query}&noassets=1`);
  assert.ok(!m.lightPlan().looks.some((l: Any) => l.name.startsWith('pack-')));
  const cfg = 'data=/mods\nfallback-archive=Morrowind.bsa\nfallback-archive=openmw-web-assets.bsa\ncontent=Morrowind.esm';
  assert.equal(m.packProblem(cfg, '&tier=mid'), null); assert.equal(m.packProblem('fallback-archive=Morrowind.bsa', '&tier=mid&noassets=1'), null);
  assert.match(m.packProblem('fallback-archive=Morrowind.bsa', '&tier=mid'), /no asset pack/); assert.match(m.packProblem(cfg, '&noassets=1'), /though/);
});

test('triangles: only what is drawn while it counts, copies too, and the two draw calls are handed back', opts, async () => {
  const m = await lib(), seen: string[] = [];
  class Pass { draw() { seen.push('d'); } drawIndexed() { seen.push('x'); } }
  const own = [Pass.prototype.draw, Pass.prototype.drawIndexed], pass: Any = new Pass(), queue: (() => void)[] = [];
  const raf = (f: () => void) => { queue.push(f); };
  const out = vm.runInNewContext(m.countTriangles(2), { self: { GPURenderPassEncoder: Pass }, GPURenderPassEncoder: Pass, requestAnimationFrame: raf, Promise, Math, JSON }) as Promise<string>;
  pass.draw(999); // before the first frame: not counted
  for (let i = 0; queue.length; i++) { queue.shift()!(); if (queue.length) { pass.drawIndexed(300, 2); pass.draw(30); } }
  assert.deepEqual(JSON.parse(await out), { frames: 2, draws: 2, tris: 210 });
  assert.deepEqual([Pass.prototype.draw, Pass.prototype.drawIndexed], own); assert.equal(seen.length, 5);
});

test('the Eight Plates are entered by their street door (Morrowind.esm)', MW ? opts : { skip: 'no retail data' }, async () => {
  const m = await lib(), v = m.VIEWS['eight-plates'].interior;
  assert.ok([v.outside.x, v.outside.y, v.outside.z, m.VIEWS['eight-plates'].yaw].every(Number.isFinite));
  assert.equal(v.outsideCell, `${Math.floor(v.outside.x / 8192)},${Math.floor(v.outside.y / 8192)}`);
});

test('the room a spell is cast in comes last in its boot: indoors the camera stays behind the player', opts, async () => {
  const m = await lib();
  for (const only of [[], ['roomshape', 'lavalight', 'grain', 'meshes', 'spells', 'peoplecap']]) {
    const p = m.lightPlan(only), after = p.boots.find((b: Any) => b.name === 'after').views;
    assert.equal(after.at(-1), 'barrow-rock'); assert.ok(after.includes('lava-wall') && after.includes('dwemer-hall'));
  }
});

test('with the asset pack an entry whose file the pack replaces is no fault of the list; any other is', opts, async () => {
  const m = await lib(), yaml = '  - mesh: meshes/a.nif\n  - mesh: meshes/b.nif\n', read = 'Mesh fix list: 2 meshes';
  const other = '[W] Mesh fixes meshes/a.nif: 0 applied, 0 did not match, hash differs (file is 5c22)', wrong = '[W] Mesh fixes meshes/b.nif: 1 applied, 2 did not match';
  assert.match(m.meshListProblem([read, other], yaml), /hash differs/);
  assert.equal(m.meshListProblem([read, other], yaml, true), null);
  assert.match(m.meshListProblem([read, other, wrong], yaml, true), /meshes\/b\.nif/);
});

test('OT3-3512: the name of a model may have a space: two of them are two, and one that does not fit is seen', opts, async () => {
  const { meshListProblem } = await lib(), yaml = '  - mesh: meshes/i/test _a.nif\n    hash: 01\n  - mesh: meshes/i/test _b.nif\n    hash: 02\n', read = '[I] Mesh fix list: 2 meshes';
  assert.equal(meshListProblem([read], yaml), null);
  assert.match(meshListProblem([read, '[W] Mesh fixes meshes/i/test _b.nif: 0 applied, 1 did not match'], yaml), /test _b\.nif/);
});
