// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1065: the before/after pictures of the outdoor looks (s2009, wasm-build/outdoor-looks.mjs): every
// look of the page's table has its pair, the ones that wait for the maintainer's yes come first, each switch
// writes the line the scenario reads back, and every scene is a sane pose in a region whose weather is forced.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bootPage, outdoorLooksOf } from './outdoorpage';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..');
const FILE = join(ROOT, 'wasm-build', 'outdoor-looks.mjs');
const opts = existsSync(FILE) && existsSync(join(ROOT, 'play', 'index.html')) ? {} : { skip: 'play/ and wasm-build/ are not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const plan = async (): Promise<Any> => import(FILE);

test('the outdoor looks have their pairs, and the ones whose pictures still decide stand first (most are on since 2026-12-27, the maintainer\'s word)', opts, async () => {
  const m = await plan(), page = outdoorLooksOf();
  for (const name of ['seastate', 'grasstint', 'treeshade', 'wetshade', 'softrim', 'wind', 'shore', 'waterhue', 'stars', 'starlite', 'distland', 'smaa', 'snoweye', 'ownstage', 'todease', 'blizzard', 'calmflash', 'shelter', 'dryroof', 'ashnight', 'fulldust', 'steamfade', 'ashstream', 'evenlight', 'grit', 'splash', 'rainlamps', 'farrain', 'windowlight', 'plumewind', 'mirror', 'farlamps', 'farpose', 'swapease', 'calmleaves', 'farbeasts', 'smallfar', 'sharpland', 'farhills', 'groundpass', 'plume', 'grain', 'grainfar', 'relief', 'watercut', 'watercull', 'refrdist', 'ripplebody', 'whitewater', 'fallfoam', 'fallripple', 'fallspeed', 'bodysplash', 'wakefoam', 'rainlite', 'lowfog', 'stormfog', 'meshround', 'meshflat', 'worldedge', 'lowsky', 'stormsight', 'lownight', 'together']) assert.ok(m.LOOKS[name], `${name} has a pair`);
  const named = Object.entries<Any>(m.LOOKS).flatMap(([name, l]) => Object.keys(l.switches ?? { [name]: 1 }).map((n) => [n, l]));
  const elsewhere = ['caustics', 'wet']; // switches of the page's water and materials, on for medium and high
  for (const [name] of named) assert.ok(page[name] || elsewhere.includes(name), `${name} is a look of the page`); // the lamp and moon looks have pairs of their own
  const decides = Object.values(m.LOOKS).map((l: Any) => !!l.decides);
  assert.deepEqual(decides, [...decides].sort((a, b) => Number(b) - Number(a)), 'waiting ones first');
});

test('each client\'s switches write the lines the scenario reads back: every look of the run off but its own', opts, async () => {
  const m = await plan();
  const asked = Object.keys(m.LOOKS).filter((n) => m.LOOKS[n].asked), tiers = ['low', 'mid', 'high'], every = m.outdoorPlan({ tiers });
  assert.deepEqual(asked, ['softrim', 'treeshade', 'wetshade', 'rimwind', 'grainfar', 'caustics', 'wet', 'rainmid']);
  for (const c of every) assert.ok(!/[?&](softrim|treeshade|wetshade|rimwind|grainfar|caustics|wet)=0/.test(c.query), `${c.name}: what only runs when asked for is not switched off either`);
  for (const c of [...every, ...m.outdoorPlan({ looks: asked, tiers })]) {
    const lines = bootPage(`?stream${c.query}`).text.split('\n');
    for (const l of c.lines) assert.equal(lines.includes(l.line), l.wants, `${c.name} ${c.tier}: ${l.line}`);
    assert.deepEqual(c.lines.filter((l: Any) => l.wants).map((l: Any) => l.look).sort(), c.on.flatMap((n: string) => Object.keys(m.LOOKS[n].switches ?? { [n]: 1 })).sort(), c.name);
  }
});

test('OT3-1275, OT3-1278: the wet ground under trees is judged with the painted shade told apart on both sides, in one run with that look too', opts, async () => {
  const p = (await plan()).outdoorPlan({ looks: ['treeshade', 'wetshade'] });
  assert.deepEqual(p.map((c: Any) => [c.name, c.query]), [['before treeshade', '&tier=high&treeshade=0&wetshade=0'], ['after treeshade', '&tier=high&treeshade=1&wetshade=0'],
    ['before wetshade', '&tier=high&treeshade=1&wetshade=0'], ['after wetshade', '&tier=high&treeshade=1&wetshade=1']]);
});

test('the plan: shared clients, yet every picture has its pair and differs in one look only', opts, async () => {
  const m = await plan(), names = Object.keys(m.LOOKS), low = names.filter((n) => m.LOOKS[n].only);
  assert.deepEqual(m.outdoorPlan({ looks: low }), [], 'high has no picture of a look that only low has');
  const clients = [...m.outdoorPlan(), ...m.outdoorPlan({ looks: names.filter((n) => m.LOOKS[n].asked) }), ...m.outdoorPlan({ looks: low, tiers: ['low'] })];
  const shown = (c: Any) => c.groups.flatMap((g: Any) => g.scenes);
  for (const [look, l] of Object.entries<Any>(m.LOOKS)) for (const s of l.scenes) {
    const [before, ...more] = clients.filter((c: Any) => c.side === 'before' && shown(c).some((x: Any) => x.name === s.name));
    const [after, ...rest] = clients.filter((c: Any) => c.side === 'after' && shown(c).some((x: Any) => x.name === s.name));
    assert.ok(before && after && !more.length && !rest.length, `${s.name}: one before, one after`);
    assert.deepEqual([before.base, before.on], [after.base, []], `${s.name}: the before has everything off`);
    assert.ok(after.on.includes(look), s.name);
    for (const other of after.on) assert.ok(other === look || m.SHARE.some((x: string[]) => x.includes(look) && x.includes(other)), `${s.name}: ${other} may be on beside ${look}`);
    assert.ok(m.REGIONS.includes(s.region), `${s.name}: region`);
    assert.ok(Math.abs(s.pitch) <= 60 && s.hour >= 0 && s.hour < 24 && s.what.length > 20, s.name);
  }
  assert.deepEqual([...new Set(clients.flatMap((c: Any) => c.on))].sort(), [...names].sort());
  const files = clients.flatMap((c: Any) => shown(c).map((s: Any) => m.shotName({ ...c, look: s.look }, s)));
  assert.equal(new Set(files).size, files.length, 'no picture written twice');
  assert.throws(() => m.outdoorPlan({ looks: ['nope'] }), /unknown look/);
  // one surface fills these: s2009 judges them by a rule of their own, and no other scene may use it
  assert.deepEqual(Object.values<Any>(m.LOOKS).flatMap((l) => l.scenes).filter((x: Any) => x.close).map((x: Any) => x.name), ['grain-wall', 'grain-post', 'grain-planks', 'grain-ground', 'relief-fort']);
  // the spawn's region is entered from another one, whose weather a teleport sets at once
  for (const c of clients) for (const g of c.groups) {
    const r = g.scenes.map((s: Any) => s.region === m.SPAWN_REGION);
    assert.ok(r.lastIndexOf(false) < (r.indexOf(true) < 0 ? r.length : r.indexOf(true)), `${c.name} ${g.weather}`);
  }
  assert.notEqual(m.HOP.region, m.SPAWN_REGION);
});

test('OT3-2609: scenes in one cell name one region, or the weather is forced on a region the camera does not stand in', opts, async () => {
  const m = await plan(), cells = new Map<string, Any>();
  for (const s of Object.values<Any>(m.LOOKS).flatMap((l) => l.scenes)) {
    const cell = `${Math.floor(s.x / 8192)},${Math.floor(s.y / 8192)}`, first = cells.get(cell) ?? s;
    cells.set(cell, first);
    assert.equal(s.region, first.region, `${s.name} and ${first.name}, cell ${cell}`);
  }
  assert.ok(cells.size > 20);
});

test('cloudy weather on mid and high: two clients a tier, one switch apart, at the place low is shown at', opts, async () => {
  const m = await plan(), clients = m.outdoorPlan({ looks: ['cloudyday'], tiers: ['high', 'mid'] });
  assert.deepEqual(clients.map((c: Any) => [c.side, c.query]), ['high', 'mid'].flatMap((t) => [['before', `&tier=${t}&daycolour=0`], ['after', `&tier=${t}&daycolour=1`]]));
  assert.deepEqual(clients[0].groups.map((g: Any) => g.weather), ['clear', 'cloudy']);
  const at = (l: string) => m.LOOKS[l].scenes.map((s: Any) => [s.x, s.y, s.z, s.yaw, s.pitch, s.hour, s.weather]);
  assert.deepEqual(at('cloudyday'), at('together'));
});

test('the three looks to judge: four clients, well under an hour, and stopped only long after', opts, async () => {
  const m = await plan(), three = m.outdoorPlan({ looks: ['seastate', 'grasstint', 'wind'] });
  assert.deepEqual(three.map((c: Any) => c.name), ['before grasstint', 'after grasstint', 'before wind+seastate', 'after wind+seastate']);
  assert.ok(m.outdoorExpected(three) < 50, String(m.outdoorExpected(three)));
  assert.ok(m.outdoorMinutes(three) > 2 * m.outdoorExpected(three));
});

test('dawn, dusk and blizzard: one client pair, half an hour, and the pictures of a run have frames', opts, async () => {
  const m = await plan(), two = m.outdoorPlan({ looks: ['todease', 'blizzard'] });
  assert.deepEqual(two.map((c: Any) => c.name), ['before todease+blizzard', 'after todease+blizzard']);
  assert.ok(m.outdoorExpected(two) < 35, String(m.outdoorExpected(two)));
  for (const s of m.LOOKS.blizzard.scenes) assert.ok(s.weather === 'blizzard' && s.hour === 12 && s.frames > 1, s.name);
  for (const s of m.LOOKS.todease.scenes) assert.ok(s.weather !== 'blizzard', s.name);
  const page = m.outdoorSheet([{ look: 'blizzard', scene: 'x', tier: 'high', hour: 5.75, before: { file: 'a.png', files: ['a.png', 'b.png'], p50: 1 }, after: null, diff: null }], 'webgpu');
  assert.ok(page.includes('a.png') && page.includes('b.png') && page.includes('5:45,'));
});

test('OT3-2511: the relief pair is entered twice, for a wall shows its generated map when it loads the second time', opts, async () => {
  const m = await plan(), pair = m.outdoorPlan({ looks: ['relief'] });
  assert.deepEqual(pair.map((c: Any) => [c.name, c.query]), [['before relief', '&tier=high&genframems=200&relief=0'], ['after relief', '&tier=high&genframems=200&relief=1']]);
  for (const c of pair) for (const s of c.groups.flatMap((g: Any) => g.scenes)) assert.equal(s.made, true, s.name);
  assert.ok(!m.outdoorPlan({ looks: ['grain'] }).some((c: Any) => c.groups.some((g: Any) => g.scenes.some((s: Any) => s.made))));
  assert.deepEqual(m.LOOKS.relief.scenes.filter((x: Any) => !x.differs).map((x: Any) => x.name), ['relief-dwemer'], 'only the control may look alike');
  assert.ok(m.outdoorExpected(pair) < 42, String(m.outdoorExpected(pair)));
  const s2009 = readFileSync(join(ROOT, 'wasm-build', 'mp-scenarios', 's2009-outdoor-looks-ab.mjs'), 'utf8');
  const made = s2009.indexOf('await makeMaps(ctx, c, s)');
  assert.ok(made > 0 && made < s2009.indexOf('await snapToSpot(ctx, c, s);', made), 'made first, then entered again');
  // a map made after the second entry is one the wall does not show, and a full budget empties the queue
  assert.ok(s2009.indexOf('await mapsHeld(ctx, c, s, made.maps)') < s2009.indexOf('await shoot(c'));
  assert.ok(s2009.includes('Generated maps: budget of') && readFileSync(join(ROOT, 'openmw', 'components', 'resource', 'generatedmaps.cpp'), 'utf8').includes('"Generated maps: budget of "'));
  // far enough from every scene that its cells are dropped: the next cell but one, at least
  for (const s of m.LOOKS.relief.scenes) assert.ok(Math.max(Math.abs(s.x - m.HOP.x), Math.abs(s.y - m.HOP.y)) > 3 * 8192, s.name);
});

test('dawn, the sun on the sea floor and wet ground: one client pair a tier, the rain last, and low has neither of the two (OT3-1515, OT3-1315, OT3-1216)', opts, async () => {
  const m = await plan(), looks = ['todease', 'caustics', 'wet'], p = m.outdoorPlan({ looks });
  assert.deepEqual(p.map((c: Any) => [c.side, c.query]), [['before', '&tier=high&todease=0&caustics=0&wet=0'], ['after', '&tier=high&todease=1&caustics=1&wet=1']]);
  for (const c of p) assert.deepEqual(c.groups.map((g: Any) => g.weather === 'rain').indexOf(true), c.groups.length - 1, 'what the rain wetted is in no dry picture');
  assert.deepEqual(m.outdoorPlan({ looks: ['caustics', 'wet'], tiers: ['low'] }), []);
  assert.deepEqual(m.outdoorPlan({ scenes: ['wet-street'] }).map((c: Any) => c.query), ['&tier=high&wet=0', '&tier=high&wet=1'], 'by the name of a scene too');
  for (const s of m.LOOKS.todease.scenes) assert.ok(s.weather === 'clear' && (s.hour < 8 || s.hour > 17), `${s.name}: no floor lit from above, no rain`);
});

test('OUTDOOR_SCENES: only the pictures asked for are taken again, and the page keeps the others', opts, async () => {
  const m = await plan(), again = m.outdoorPlan({ scenes: ['sea-fog', 'wind-fog'] });
  assert.deepEqual(again.map((c: Any) => c.name), ['before wind+seastate', 'after wind+seastate']);
  assert.deepEqual(again[0].groups.map((g: Any) => g.scenes.map((s: Any) => s.name)), [['wind-fog', 'sea-fog']]);
  assert.throws(() => m.outdoorPlan({ scenes: ['nope'] }), /unknown scene/);
  assert.throws(() => m.outdoorPlan({ looks: ['wind'], scenes: ['sea-fog'] }), /unknown scene/);
  const row = (look: string, scene: string, n: number) => ({ look, scene, tier: 'high', n });
  assert.deepEqual(m.mergeRows([row('wind', 'wind-fog', 1), row('seastate', 'sea-storm', 1), row('seastate', 'sea-fog', 1), row('gone', 'x', 1)], [row('seastate', 'sea-fog', 2)]),
    [row('wind', 'wind-fog', 1), row('seastate', 'sea-storm', 1), row('seastate', 'sea-fog', 2)]);
});

test('OT3-1253: on low the wind is filmed in the clients of the lighter rain: no boot of its own, one place in two weathers', opts, async () => {
  const m = await plan(), scenes = ['rain-shore', 'rain-sea', 'wind-isles-storm', 'wind-isles-clear'];
  const clients = m.outdoorPlan({ looks: ['rainlite', 'wind'], tiers: ['low'], scenes });
  assert.deepEqual(clients.map((c: Any) => [c.side, [...c.on].sort()]), [['before', []], ['after', ['rainlite', 'wind']]]);
  for (const c of clients) assert.deepEqual(c.groups.flatMap((g: Any) => g.scenes.map((s: Any) => s.name)).sort(), [...scenes].sort());
  const [storm, clear] = ['wind-isles-storm', 'wind-isles-clear'].map((n) => m.LOOKS.wind.scenes.find((s: Any) => s.name === n));
  assert.deepEqual([storm.x, storm.y, storm.yaw, storm.pitch, storm.hour], [clear.x, clear.y, clear.yaw, clear.pitch, clear.hour]);
  for (const s of [storm, clear]) assert.ok(s.clip >= 10 && s.clip <= 15, `${s.name}: a film of 10 to 15 seconds`);
  // three looks: only those that all go with each other share a client (sea state and lighter rain do not)
  for (const c of m.outdoorPlan({ looks: ['seastate', 'wind', 'rainlite'], tiers: ['low'] })) assert.ok(!(c.on.includes('seastate') && c.on.includes('rainlite')));
});

test('OT3-1065: the three open looks at once, on against off, in the run that films the wind anyway: one boot more, and last', opts, async () => {
  const m = await plan(), scenes = ['rain-shore', 'rain-sea', 'wind-isles-storm', 'wind-isles-clear'], all = [...scenes, 'together-clear', 'together-cloudy'];
  const without = m.outdoorPlan({ looks: ['rainlite', 'wind'], tiers: ['low'], scenes }), clients = m.outdoorPlan({ looks: ['rainlite', 'wind', 'together'], tiers: ['low'], scenes: all });
  assert.deepEqual(clients.map((c: Any) => c.query), ['&tier=low&wind=0&lowfog=0&daycolour=0&rainlite=0', '&tier=low&wind=1&lowfog=0&daycolour=0&rainlite=1', '&tier=low&wind=1&lowfog=1&daycolour=1&rainlite=0']);
  assert.deepEqual(clients[2].groups.map((g: Any) => [g.weather, g.scenes.map((s: Any) => s.name)]), [['clear', ['together-clear']], ['cloudy', ['together-cloudy']]]);
  const [a, b] = m.LOOKS.together.scenes;
  assert.deepEqual([a.x, a.y, a.yaw, a.pitch, a.hour], [b.x, b.y, b.yaw, b.pitch, b.hour], 'one place in two weathers');
  assert.ok(m.outdoorExpected(clients) - m.outdoorExpected(without) <= 10, String(m.outdoorExpected(clients) - m.outdoorExpected(without)));
});

test('OT3-2509: a scene with a clip is on the page as a film beside its pictures, and the hidden page notes stay out of them', opts, async () => {
  const m = await plan(), b = { look: 'wind', tier: 'high', side: 'after' }, clip = m.clipName(b, { name: 'wind-trees-storm' });
  assert.equal(clip, 'wind-high-wind-trees-storm-after.webm');
  assert.ok(m.LOOKS.wind.scenes.some((s: { clip?: number }) => s.clip));
  const row = (c: string | null) => m.outdoorSheet([{ look: 'wind', scene: 'x', tier: 'high', hour: 12, before: null, after: { file: 'a.png', files: ['a.png'], p50: 1, clip: c }, diff: null }], 'webgpu');
  assert.ok(row(clip).includes(`<video src="${clip}"`));
  assert.ok(!row(null).includes('<video src'));
  const s2009 = readFileSync(join(ROOT, 'wasm-build', 'mp-scenarios', 's2009-outdoor-looks-ab.mjs'), 'utf8');
  assert.ok(s2009.indexOf('c.eval(HIDE_PAGE_NOTES)') > 0 && s2009.indexOf('c.eval(HIDE_PAGE_NOTES)') < s2009.indexOf('await shoot(c'));
});

test('finding 1351: a torn mesh over the sky and a page that went on in WebGL2 fail the run', opts, async () => {
  const m = await plan(), width = 100, height = 100, data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([120, 160, 230, 255], i);
  const s = m.LOOKS.grasstint.scenes.find((x: Any) => x.name === 'grass-grazelands');
  assert.ok(m.skyCovered({ width, height, data }) <= s.openSky);
  for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) data.set([88, 104, 84, 255], (y * width + x) * 4); // the colour of the plates
  assert.ok(m.skyCovered({ width, height, data }) > s.openSky);
  assert.equal(m.rendererLeft('webgpu', { chosen: 'webgpu' }), '');
  assert.match(m.rendererLeft('webgpu', { chosen: 'webgl2' }, ['[gpu] wgsl miss: compatibility/groundcover.frag 0']), /on webgl2, not webgpu; .*groundcover/);
  assert.match(m.rendererLeft('webgpu', null), /unknown/);
  const sc = readFileSync(join(ROOT, 'wasm-build', 'mp-scenarios', 's2009-outdoor-looks-ab.mjs'), 'utf8');
  assert.match(sc, /rendererLeft\(RENDERER, /);
  assert.match(sc, /skyCovered\(decodePng\(/);
});

test('the sea: a picture of water and sky alone is a scene, an empty one is not (2026-12-23)', opts, async () => {
  const m = await plan();
  for (const [colours, dominant, meanLum] of [[189, 0.22, 66.6], [187, 0.302, 91.1]]) assert.ok(m.seaDrawn({ colours, dominant, meanLum }));
  for (const st of [null, { colours: 60, dominant: 0.3, meanLum: 60 }, { colours: 190, dominant: 0.7, meanLum: 60 }, { colours: 190, dominant: 0.3, meanLum: 4 }]) assert.ok(!m.seaDrawn(st));
  assert.ok(m.seasAlike({ colours: 189 }, { colours: 187 }) && !m.seasAlike({ colours: 260 }, { colours: 130 }));
  const sea = m.outdoorPlan({ looks: ['seastate'], tiers: ['mid', 'high'], scenes: ['sea-ashwind', 'sea-storm'] });
  for (const b of sea) for (const g of b.groups) for (const s of g.scenes) assert.ok(s.sea, s.name);
});

test('OT3-1196: the rings in the water: standing, and right after a run there and back, so that the wake lies before the eye', opts, async () => {
  const m = await plan(), p = m.outdoorPlan({ looks: ['ripplebody'], tiers: ['low'] });
  assert.deepEqual(p.map((c: Any) => c.query), ['&tier=low&ripplebody=0', '&tier=low&ripplebody=1']);
  assert.deepEqual(p[0].groups.flatMap((g: Any) => g.scenes.map((s: Any) => [s.name, s.wade ?? 0, s.pitch])), [['ring-stand', 0, 30], ['ring-run', 700, 30]]);
  const s2009 = readFileSync(join(ROOT, 'wasm-build', 'mp-scenarios', 's2009-outdoor-looks-ab.mjs'), 'utf8'), wade = s2009.indexOf('if (s.wade) { // out');
  assert.ok(wade > s2009.indexOf('await atPose(ctx, c, s, { snap: false });') && wade < s2009.indexOf('await shoot(c'), 'the run comes between the pose and the pictures');
});

test('OT3-1209, 2884, 2885, 1205: the looks that change the whole picture each have a start of their own, and the clouds a minute to drift', opts, async () => {
  const m = await plan(), looks = ['shadeshape', 'cloudshade', 'dullrock', 'skycurve'];
  for (const l of looks) assert.ok(!m.SHARE.flat().includes(l), l);
  assert.deepEqual(m.outdoorPlan({ looks }).map((c: Any) => c.name), ['before shadeshape', 'after shadeshape', 'before skycurve+cloudshade+dullrock', 'after skycurve', 'after cloudshade', 'after dullrock'], 'one after each, and shadeshape has its own before');
  assert.deepEqual(m.outdoorPlan({ looks, tiers: ['low'] }).map((c: Any) => c.query), ['&tier=low&mirror=1&shadeshape=0&skycurve=0', '&tier=low&mirror=1&shadeshape=1&skycurve=0', '&tier=low&shadeshape=0&skycurve=0', '&tier=low&shadeshape=0&skycurve=1']);
  // Without ?mirror=1 the water mirrors the sky alone (reflection detail 0): a picture of houses in it would show none.
  const wet = m.outdoorPlan({ looks }).filter((c: Any) => c.groups.some((g: Any) => g.scenes.some((s: Any) => /in the water/.test(s.what))));
  assert.deepEqual(wet.map((c: Any) => /&mirror=1/.test(c.query)), [true, true], 'the houses in the water, before and after');
  for (const c of m.outdoorPlan({ looks })) assert.ok(c.groups.every((g: Any, i: number) => g.weather !== 'rain' || i === c.groups.length - 1), `${c.name}: what the rain wetted is in no dry picture`);
  const scene = (l: string, n: string) => m.LOOKS[l].scenes.find((s: Any) => s.name === n);
  for (const s of m.LOOKS.cloudshade.scenes) assert.deepEqual([s.frames, s.gap], s.weather === 'cloudy' ? [2, 60] : [undefined, undefined], s.name);
  const with60 = m.outdoorPlan({ looks: ['cloudshade'], scenes: ['cloudshade-isles'] }), without = with60.map((c: Any) => ({ ...c, groups: c.groups.map((g: Any) => ({ ...g, scenes: g.scenes.map((s: Any) => ({ ...s, gap: undefined })) })) }));
  assert.equal(m.outdoorMinutes(with60) - m.outdoorMinutes(without), 2, 'the minute is in the time a run may take');
  srcMatch(readFileSync(join(ROOT, 'wasm-build', 'mp-scenarios', 's2009-outdoor-looks-ab.mjs'), 'utf8'), /if \(i\) await ctx\.sleep\(1000 \* \(s\.gap \?\? 0\.7\)\);/);
  // Towards the sun and away from it, where look-ab.mjs puts it at that hour.
  const { sunPosition } = await import(join(ROOT, 'wasm-build', 'look-ab.mjs')) as Any;
  const off = (s: Any) => Math.abs(((s.yaw - sunPosition(s.hour).yaw + 540) % 360) - 180);
  for (const s of [scene('skycurve', 'sky-dawn-sun'), scene('skycurve', 'sky-dusk-sun'), scene('dullrock', 'rock-dusk')]) assert.ok(off(s) < 2, `${s.name}: ${off(s)}`);
  for (const s of [scene('skycurve', 'sky-dawn-away'), scene('skycurve', 'sky-dusk-away')]) assert.ok(off(s) > 178, `${s.name}: ${off(s)}`);
});

test('the picture evening: named scenes let more looks into one start, every scene has a name of its own, and Dagoth Ur\'s door is the first of the storm', opts, async () => {
  const m = await plan(), looks = ['stormsight', 'windowlight', 'lowsky'], names = Object.values<Any>(m.LOOKS).flatMap((l) => l.scenes.map((s: Any) => s.name));
  assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), [], 'OUTDOOR_SCENES would take both');
  for (const p of m.EVENING) {
    assert.ok(p.length === 2 && p[0] !== p[1] && p.every((l: string) => m.LOOKS[l]), p.join('+'));
    assert.equal(m.LOOKS[p[0]].base ?? '', m.LOOKS[p[1]].base ?? '', p.join('+'));
  }
  const on = (scenes: string[]) => m.outdoorPlan({ looks, scenes, tiers: ['low'] }).map((c: Any) => c.on);
  assert.deepEqual(on(['sight-door', 'win-pelagiad', 'lowsky-rain']), [[], ['stormsight', 'windowlight'], ['lowsky']]);
  assert.deepEqual(on([]), [[], ['stormsight'], ['windowlight'], ['lowsky']], 'with all scenes one shows in the pictures of the other');
  for (const [pair, scenes] of [[['softrim', 'windowlight'], ['softrim-under', 'win-pelagiad-noon']], [['dullrock', 'flameglow'], ['rock-dusk', 'fire-night']],
    [['lowsky', 'softrim'], ['lowsky-rain', 'softrim-under-night']]] as const)
    assert.ok(m.outdoorPlan({ looks: [...pair], scenes: [...scenes], tiers: ['high'] }).every((c: Any) => c.on.length < 2), `${pair.join('+')}: ivy with a soft rim stands beside the lit windows; the dull edge takes shine from the ground before a fire; the low sky darkens a clear night at 23:00`);
  const crater = m.LOOKS.stormsight.scenes.filter((s: Any) => /^sight-(door|rim)/.test(s.name));
  assert.deepEqual(crater.map((s: Any) => [s.name, s.x, s.y, s.yaw, s.pitch, s.weather, s.hour, s.frames]),
    [['sight-door', 20898, 71292, -117, 4, 'blight', 12, 3], ['sight-rim-east', 24300, 69300, -83, 14, 'blight', 12, 3], ['sight-rim-north', 20700, 73600, -177, 18, 'blight', 12, 3]]);
});

test('OUTDOOR_COST: one look, one scene, one tier; on against off, whichever came first', opts, async () => {
  const m = await plan(), p = m.outdoorPlan({ looks: ['wind'], tiers: ['low'], scenes: ['wind-isles-storm'] });
  assert.deepEqual(p.map((b: Any) => [b.side, b.groups.length, b.groups[0].scenes.length]), [['before', 1, 1], ['after', 1, 1]]);
  assert.deepEqual(m.partsPerFrame({ n: 10, ms: { lua: 20, rend: 50 } }, { n: 20, ms: { lua: 50, rend: 150 } }), { lua: 3, rend: 10 });
  assert.equal(m.partsPerFrame({ n: 10, ms: {} }, { n: 10, ms: {} }), null);
  const off = { turn: 'off', p50: 20, engine: 19, parts: { lua: 3, rend: 9 }, gpu: 2, draws: 520 }, on = { ...off, turn: 'on', p50: 22, engine: 21.5 };
  assert.deepEqual(m.slowerBy(off, on), { p50: 2, engine: 2.5, lua: 0, rend: 0, gpu: 0, draws: 0 });
  assert.deepEqual(m.slowerBy(on, off), m.slowerBy(off, on));
  assert.equal(m.slowerBy(off, off), null);
});
