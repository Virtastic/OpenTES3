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

const ROOT = join(import.meta.dirname, '..', '..');
const FILE = join(ROOT, 'wasm-build', 'outdoor-looks.mjs');
const opts = existsSync(FILE) && existsSync(join(ROOT, 'play', 'index.html')) ? {} : { skip: 'play/ and wasm-build/ are not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const plan = async (): Promise<Any> => import(FILE);

test('the outdoor looks have their pairs, and the ones waiting for a yes stand first and are off by default', opts, async () => {
  const m = await plan(), page = outdoorLooksOf();
  for (const name of ['seastate', 'grasstint', 'wind', 'shore', 'stars', 'distland', 'smaa', 'ownstage', 'todease', 'blizzard', 'mirror', 'farlamps', 'farhills', 'plume', 'grain', 'relief', 'watercut', 'rainlite', 'lowfog', 'together']) assert.ok(m.LOOKS[name], `${name} has a pair`);
  const named = Object.entries<Any>(m.LOOKS).flatMap(([name, l]) => Object.keys(l.switches ?? { [name]: 1 }).map((n) => [n, l]));
  for (const [name] of named) assert.ok(page[name], `${name} is a look of the page`); // the lamp and moon looks have pairs of their own
  const decides = Object.values(m.LOOKS).map((l: Any) => !!l.decides);
  assert.deepEqual(decides, [...decides].sort((a, b) => Number(b) - Number(a)), 'waiting ones first');
  for (const [name, l] of named) if (l.decides) assert.equal(page[name]?.tiers, l.onAt ?? '', `${name} is off by default${l.onAt ? `, but at ${l.onAt}` : ''}`);
});

test('each client\'s switches write the lines the scenario reads back: every look of the run off but its own', opts, async () => {
  const m = await plan();
  for (const c of m.outdoorPlan({ tiers: ['low', 'mid', 'high'] })) {
    const lines = bootPage(`?stream${c.query}`).text.split('\n');
    for (const l of c.lines) assert.equal(lines.includes(l.line), l.wants, `${c.name} ${c.tier}: ${l.line}`);
    assert.deepEqual(c.lines.filter((l: Any) => l.wants).map((l: Any) => l.look).sort(), c.on.flatMap((n: string) => Object.keys(m.LOOKS[n].switches ?? { [n]: 1 })).sort(), c.name);
  }
});

test('the plan: shared clients, yet every picture has its pair and differs in one look only', opts, async () => {
  const m = await plan(), names = Object.keys(m.LOOKS), low = names.filter((n) => m.LOOKS[n].only);
  assert.deepEqual(m.outdoorPlan({ looks: low }), [], 'high has no picture of a look that only low has');
  const clients = [...m.outdoorPlan(), ...m.outdoorPlan({ looks: low, tiers: ['low'] })];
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
