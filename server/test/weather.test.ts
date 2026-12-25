// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// #53: a weather holder that goes indoors stops re-saying its weather (the engine stops the
// outdoor sim in an interior) but never declares a region change, so the region froze for
// everyone outside. After 3x the 60 s re-say with no WorldWeather, the seat is released and
// the longest-present other occupant inherits; a lone silent holder keeps it (nothing to gain).

import test from 'node:test';
import assert from 'node:assert/strict';
import { WeatherRegions, HOLDER_SILENCE_MS } from '../src/core/weather';
import type { Player, Roster } from '../src/core/players';

function fakePlayer(id: number): Player {
  const sent: { name: string; body: Record<string, unknown> }[] = [];
  return {
    id, name: `P${id}`, accountKey: `p${id}`, inWorld: true,
    peer: { sendEvent: (name: string, body: Record<string, unknown>) => sent.push({ name, body }), sent },
  } as unknown as Player;
}
const sentOf = (p: Player) => (p.peer as unknown as { sent: { name: string; body: Record<string, unknown> }[] }).sent;
const lastAuthority = (p: Player) => sentOf(p).filter((e) => e.name === 'WorldWeatherAuthority').at(-1)?.body;

function harness() {
  let now = 1_000_000;
  const players = new Map<number, Player>();
  const roster = {
    get: (id: number) => players.get(id),
    inWorld: () => [...players.values()],
  } as unknown as Roster;
  const weather = new WeatherRegions({ roster, weather: {}, save: () => {}, now: () => now });
  const add = (id: number) => { const p = fakePlayer(id); players.set(id, p); return p; };
  const tick = (ms: number) => { now += ms; weather.sweepSilent(); return weather.drain(); };
  const say = (p: Player, region: string) =>
    weather.handleWeather(p, new Map<string, unknown>([['region', region], ['current', 3]]) as never);
  const enter = (p: Player, region: string) =>
    weather.changeRegion(p, new Map<string, unknown>([['region', region]]) as never);
  return { weather, add, tick, say, enter };
}

test('a silent holder with company hands the region to the longest-present occupant', async () => {
  const h = harness();
  const [a, b, c] = [h.add(1), h.add(2), h.add(3)];
  h.enter(a, 'Ascadian Isles');
  await h.tick(10_000);
  h.enter(b, 'Ascadian Isles');
  await h.tick(10_000);
  h.enter(c, 'Ascadian Isles');
  await h.tick(0);
  assert.equal(h.weather.holderOf('Ascadian Isles'), 1);

  // The holder keeps talking: no handoff however long it goes on.
  for (let i = 0; i < 5; i++) { h.say(a, 'Ascadian Isles'); await h.tick(60_000); }
  assert.equal(h.weather.holderOf('Ascadian Isles'), 1, 'a talking holder is never replaced');

  // Then it goes indoors and says nothing for three re-say periods.
  await h.tick(HOLDER_SILENCE_MS - 1);
  assert.equal(h.weather.holderOf('Ascadian Isles'), 1, 'not yet');
  await h.tick(1);
  assert.equal(h.weather.holderOf('Ascadian Isles'), 2, 'the longest-present other occupant inherits');
  assert.deepEqual(lastAuthority(b), { region: 'Ascadian Isles', holderId: 2 });
  assert.deepEqual(lastAuthority(a), { region: 'Ascadian Isles', holderId: 2 }, 'the old holder is told who holds it now');
  assert.deepEqual(lastAuthority(c), { region: 'Ascadian Isles', holderId: 2 });

  // The old holder's late weather packet is now a non-holder's and is dropped.
  const heard = (p: Player) => sentOf(p).filter((e) => e.name === 'WorldWeather').length;
  const [bBefore, cBefore] = [heard(b), heard(c)];
  h.say(a, 'Ascadian Isles');
  await h.tick(0);
  assert.equal(heard(b), bBefore);
  // The new holder's is relayed.
  h.say(b, 'Ascadian Isles');
  await h.tick(0);
  assert.equal(heard(c), cBefore + 1);
});

test('a lone silent holder keeps the seat', async () => {
  const h = harness();
  const a = h.add(1);
  h.enter(a, 'Sheogorad');
  await h.tick(0);
  const before = sentOf(a).length;
  await h.tick(HOLDER_SILENCE_MS * 3);
  assert.equal(h.weather.holderOf('Sheogorad'), 1);
  assert.equal(sentOf(a).length, before, 'no churn for a solo player indoors');
});

test('the silence clock is per region and restarts on a grant', async () => {
  const h = harness();
  const [a, b] = [h.add(1), h.add(2)];
  h.enter(a, 'Ascadian Isles');
  h.enter(b, 'Ascadian Isles');
  await h.tick(0);
  await h.tick(HOLDER_SILENCE_MS);
  assert.equal(h.weather.holderOf('Ascadian Isles'), 2);
  // B inherited just now: it gets its own full silence window before being judged.
  await h.tick(HOLDER_SILENCE_MS - 1);
  assert.equal(h.weather.holderOf('Ascadian Isles'), 2);
  await h.tick(1);
  assert.equal(h.weather.holderOf('Ascadian Isles'), 1, 'and hands back when it too goes quiet');
});

// OT3-200: an event sets the sky; the holder must apply it too, so it goes as a `restore`.
test('force() sets a region\'s weather for everyone, holder included, and persists it', async () => {
  const h = harness();
  const [a, b] = [h.add(1), h.add(2)];
  h.enter(a, 'Ashlands Region');
  h.enter(b, 'Ashlands Region');
  await h.tick(0);
  h.weather.force('Ashlands Region', 7);
  await h.tick(0);
  for (const p of [a, b]) {
    assert.deepEqual(sentOf(p).filter((e) => e.name === 'WorldWeather').at(-1)?.body, { region: 'Ashlands Region', current: 7, restore: true });
  }
  assert.deepEqual(h.weather.currentWeather('Ashlands Region'), { current: 7 });
  h.weather.force('Ashlands Region', 999); // not a weather id
  await h.tick(0);
  assert.deepEqual(h.weather.currentWeather('Ashlands Region'), { current: 7 });
});

// OT3-582: region names and region weather are judged against the content's region table
// (weather-regions.json). Before it, any client claimed any empty region's weather and invented
// names filled the world's persisted 256-region bound.
import { RegionTable } from '../src/core/regiontable';
import { MAX_NEW_REGIONS_PER_ACCOUNT, PENDING_REGION_MS } from '../src/core/weather';
import { metrics } from '../src/metrics';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDataDir } from './helpers';
// @ts-expect-error plain ESM tool, no types
import { buildWeatherRegions } from '../tools/weather-regions.mjs';

const BLIGHT = 7;
const TABLE = new RegionTable({
  // clear, cloudy, foggy, overcast, rain, thunder, ash, blight, snow, blizzard
  regions: { 'ascadian isles region': [40, 30, 10, 10, 10, 0, 0, 0, 0, 0], 'red mountain region': [0, 0, 0, 0, 0, 0, 80, 20, 0, 0] },
  cells: { '1,-5': 'ascadian isles region', '2,2': 'red mountain region' },
});
const pe = (kind: string) => metrics.protocolErrors.get({ kind }) ?? 0;

function tabled(opts: { table?: RegionTable; check?: 'enforce' | 'observe' | 'off'; weather?: Record<string, { current: number }> } = {}) {
  let now = 1_000_000;
  const players = new Map<number, Player>();
  const roster = { get: (id: number) => players.get(id), inWorld: () => [...players.values()] } as unknown as Roster;
  const store = opts.weather ?? {};
  const table = opts.table;
  const weather = new WeatherRegions({ roster, weather: store, save: () => {}, now: () => now,
    ...(table ? { regionTable: () => table } : {}), weatherCheck: () => opts.check ?? 'observe' });
  const add = (id: number, cellKey?: string, account?: string) => {
    const p = fakePlayer(id);
    (p as { cellKey?: string }).cellKey = cellKey;
    if (account) (p as { accountKey: string }).accountKey = account;
    players.set(id, p);
    return p;
  };
  const tick = (ms: number) => { now += ms; weather.sweepSilent(); return weather.drain(); };
  const enter = (p: Player, region: string) => weather.changeRegion(p, new Map<string, unknown>([['region', region]]) as never);
  const say = (p: Player, region: string, current: number) =>
    weather.handleWeather(p, new Map<string, unknown>([['region', region], ['current', current]]) as never);
  return { weather, add, tick, enter, say, store };
}

test('OT3-582: a region the content does not have is refused, never held, saved or replayed', async () => {
  const h = tabled({ table: TABLE, weather: { 'Old Junk': { current: 1 } } });
  const a = h.add(1, '1,-5');
  const before = pe('region_unknown');
  h.enter(a, 'Invented Region');
  await h.tick(0);
  assert.equal(h.weather.holderOf('Invented Region'), undefined);
  assert.equal(h.weather.regionOf(1), undefined);
  assert.equal(pe('region_unknown') - before, 1);
  // A name saved before the table is nobody's region: a joiner is not handed it.
  const j = h.add(2, '1,-5');
  h.weather.sendSyncTo(j);
  assert.equal(sentOf(j).filter((e) => e.name === 'WorldWeather' && e.body['region'] === 'Old Junk').length, 0);
});

test("OT3-582: a client cannot claim a real region it is not in; an honest declaration that overtakes its cell change waits for it", async () => {
  const h = tabled({ table: TABLE });
  const a = h.add(1, '1,-5'); // the server has A in the Ascadian Isles
  h.enter(a, 'Red Mountain Region');
  await h.tick(0);
  assert.equal(h.weather.holderOf('Red Mountain Region'), undefined, 'not where the server has the player');
  const before = pe('region_not_here');
  await h.tick(PENDING_REGION_MS);
  assert.equal(h.weather.holderOf('Red Mountain Region'), undefined);
  assert.equal(pe('region_not_here') - before, 1, 'the waiting claim is dropped and counted');

  // Honest: the declaration arrives first, the cell change a moment later.
  const b = h.add(2, '1,-5');
  h.enter(b, 'Red Mountain Region');
  await h.tick(0);
  assert.equal(h.weather.holderOf('Red Mountain Region'), undefined);
  (b as { cellKey?: string }).cellKey = '2,2';
  await h.tick(1000);
  assert.equal(h.weather.holderOf('Red Mountain Region'), 2, 'the declaration lands with the cell change');
  // And one where the server has it already is immediate (any case: the engine id is lowercase).
  const c = h.add(3, '1,-5');
  h.enter(c, 'Ascadian Isles Region');
  await h.tick(0);
  assert.equal(h.weather.holderOf('Ascadian Isles Region'), 3);
});

test('OT3-582: a holder saying a weather its region never rolls is counted (observe) or refused (enforce); stored weather carries on', async () => {
  for (const check of ['observe', 'enforce'] as const) {
    const h = tabled({ table: TABLE, check });
    const a = h.add(1, '1,-5');
    const b = h.add(2, '1,-5');
    h.enter(a, 'ascadian isles region');
    h.enter(b, 'ascadian isles region');
    await h.tick(0);
    assert.equal(h.weather.holderOf('ascadian isles region'), 1);
    const heard = () => sentOf(b).filter((e) => e.name === 'WorldWeather').length;
    const before = pe('region_weather_implausible');
    const n = heard();
    h.say(a, 'ascadian isles region', BLIGHT);
    await h.tick(0);
    assert.equal(pe('region_weather_implausible') - before, 1, check);
    assert.equal(heard() - n, check === 'enforce' ? 0 : 1, check);
    assert.equal(h.store['ascadian isles region']?.current, check === 'enforce' ? undefined : BLIGHT, check);
    // A weather the region rolls is relayed.
    h.say(a, 'ascadian isles region', 1);
    await h.tick(0);
    assert.equal(h.store['ascadian isles region']?.current, 1);
  }
  // A staff event's blight is the region's stored weather: the holder carries it on.
  const h = tabled({ table: TABLE, check: 'enforce' });
  const a = h.add(1, '1,-5');
  h.enter(a, 'ascadian isles region');
  await h.tick(0);
  h.weather.force('ascadian isles region', BLIGHT);
  await h.tick(0);
  const before = pe('region_weather_implausible');
  h.say(a, 'ascadian isles region', BLIGHT);
  await h.tick(0);
  assert.equal(pe('region_weather_implausible') - before, 0);
  // Red Mountain rolls blight: plausible there.
  const r = h.add(2, '2,2');
  h.enter(r, 'red mountain region');
  await h.tick(0);
  h.say(r, 'red mountain region', BLIGHT);
  await h.tick(0);
  assert.equal(h.store['red mountain region']?.current, BLIGHT);
});

test('OT3-582: without a table one account cannot fill the world-wide region bound', async () => {
  const h = tabled();
  const a = h.add(1, '0,0', 'flooder');
  for (let i = 0; i < MAX_NEW_REGIONS_PER_ACCOUNT + 10; i++) h.enter(a, `Invented ${i}`);
  await h.tick(0);
  assert.equal(h.weather.regionOf(1), `Invented ${MAX_NEW_REGIONS_PER_ACCOUNT - 1}`, 'the last admitted one');
  // Another account still enters a region nobody declared; one already known costs nothing.
  const b = h.add(2, '0,0', 'honest');
  h.enter(b, 'Invented 0');
  h.enter(b, 'Bitter Coast Region');
  await h.tick(0);
  assert.equal(h.weather.regionOf(2), 'Bitter Coast Region');
});

test('OT3-582: weather-regions.mjs lists each region with its chances and each exterior cell with its region', () => {
  const sub = (name: string, data: Buffer) => { const hd = Buffer.alloc(8); hd.write(name, 0, 'latin1'); hd.writeUInt32LE(data.length, 4); return Buffer.concat([hd, data]); };
  const z = (s: string) => Buffer.from(s + '\0', 'latin1');
  const rec = (type: string, subs: Buffer[]) => { const body = Buffer.concat(subs); const hd = Buffer.alloc(16); hd.write(type, 0, 'latin1'); hd.writeUInt32LE(body.length, 4); return Buffer.concat([hd, body]); };
  const cellData = (flags: number, gx = 0, gy = 0) => { const b = Buffer.alloc(12); b.writeUInt32LE(flags, 0); b.writeInt32LE(gx, 4); b.writeInt32LE(gy, 8); return b; };
  const esm = (...r: Buffer[]) => Buffer.concat([rec('TES3', [sub('HEDR', Buffer.alloc(300))]), ...r]);
  const dir = tmpDataDir();
  writeFileSync(join(dir, 'A.esm'), esm(
    rec('REGN', [sub('NAME', z('Ascadian Isles Region')), sub('FNAM', z('Ascadian Isles')), sub('WEAT', Buffer.from([40, 30, 10, 10, 10, 0, 0, 0]))]),
    rec('CELL', [sub('NAME', z('')), sub('DATA', cellData(0x02, 1, -5)), sub('RGNN', z('Ascadian Isles Region')), sub('FRMR', Buffer.alloc(4))]),
    rec('CELL', [sub('NAME', z('Shop')), sub('DATA', cellData(0x01)), sub('RGNN', z('Ascadian Isles Region'))]),
  ));
  writeFileSync(join(dir, 'B.esp'), esm(
    rec('REGN', [sub('NAME', z('Ascadian Isles Region')), sub('WEAT', Buffer.from([10, 10, 10, 10, 10, 10, 10, 10, 10, 10]))]),
    rec('CELL', [sub('NAME', z('')), sub('DATA', cellData(0x02, 1, -5))]), // no RGNN: keeps its region
  ));
  const t = buildWeatherRegions([join(dir, 'A.esm'), join(dir, 'B.esp')]);
  assert.deepEqual(t.regions, { 'ascadian isles region': [10, 10, 10, 10, 10, 10, 10, 10, 10, 10] });
  assert.deepEqual(t.cells, { '1,-5': 'ascadian isles region' });
  const rt = new RegionTable(t);
  assert.equal(rt.has('Ascadian Isles Region'), true);
  assert.equal(rt.regionOfCell('1,-5'), 'ascadian isles region');
  assert.equal(rt.regionOfCell('shop'), undefined);
});

// Finding 721 (OT3-1063): Mournhold's streets are INTERIOR cells with a sky and a region of their own
// ("behaves like exterior"). The region table listed exterior cells only, so a declaration from there was
// never where the server had the player: nobody held Mournhold's weather, and two friends side by side each
// stood under the weather their own game rolled (live 2026-12-18 20:05:46, weather.region_not_here).
const esmSub = (name: string, data: Buffer) => { const hd = Buffer.alloc(8); hd.write(name, 0, 'latin1'); hd.writeUInt32LE(data.length, 4); return Buffer.concat([hd, data]); };
const esmZ = (s: string) => Buffer.from(s + '\0', 'latin1');
const esmRec = (type: string, subs: Buffer[]) => { const body = Buffer.concat(subs); const hd = Buffer.alloc(16); hd.write(type, 0, 'latin1'); hd.writeUInt32LE(body.length, 4); return Buffer.concat([hd, body]); };
const esmCell = (name: string, flags: number, region?: string) => {
  const d = Buffer.alloc(12); d.writeUInt32LE(flags, 0);
  return esmRec('CELL', [esmSub('NAME', esmZ(name)), esmSub('DATA', d), ...(region ? [esmSub('RGNN', esmZ(region))] : [])]);
};

test('finding 721: two friends in Mournhold stand under one sky: the first there holds its weather, the other hears it', async () => {
  const dir = tmpDataDir();
  const file = join(dir, 'T.esm');
  writeFileSync(file, Buffer.concat([esmRec('TES3', [esmSub('HEDR', Buffer.alloc(300))]),
    esmRec('REGN', [esmSub('NAME', esmZ('Mournhold Region')), esmSub('WEAT', Buffer.from([40, 30, 10, 10, 10, 0, 0, 0]))]),
    esmCell('Mournhold, Great Bazaar', 0x81, 'Mournhold Region'), // interior, behaves like exterior
    esmCell('Mournhold, Godsreach', 0x81, 'Mournhold Region'),
    esmCell('Mournhold, Godsreach', 0x81), // a later file without RGNN keeps the region
    esmCell('Mournhold, Craftsmen\'s Hall', 0x01, 'Mournhold Region'), // a room: no sky, so no weather
  ]));
  const table = new RegionTable(buildWeatherRegions([file]));
  assert.equal(table.regionOfCell('mournhold, great bazaar'), 'mournhold region');
  assert.equal(table.regionOfCell('mournhold, godsreach'), 'mournhold region');
  assert.equal(table.regionOfCell("mournhold, craftsmen's hall"), undefined);

  const h = tabled({ table });
  const a = h.add(1, 'mournhold, great bazaar');
  const b = h.add(2, 'mournhold, godsreach');
  h.enter(a, 'mournhold region');
  h.enter(b, 'mournhold region');
  await h.tick(0);
  assert.equal(h.weather.holderOf('mournhold region'), 1);
  h.say(a, 'mournhold region', 4); // rain
  await h.tick(0);
  assert.deepEqual(sentOf(b).filter((e) => e.name === 'WorldWeather').at(-1)?.body, { region: 'mournhold region', current: 4 });
  // Still judged by where the server has the player: nobody claims it from Vvardenfell.
  const c = h.add(3, '1,-5');
  h.enter(c, 'mournhold region');
  await h.tick(PENDING_REGION_MS);
  assert.equal(h.weather.regionOf(3), undefined);
});

const retail721 = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))]
  .find((d): d is string => !!d && existsSync(join(d, 'Tribunal.esm')) && existsSync(join(d, 'Morrowind.esm')));
test('finding 721, retail: each of Mournhold\'s five outdoor districts has its region', { skip: retail721 ? false : 'no retail Tribunal.esm' }, () => {
  const t = new RegionTable(buildWeatherRegions([join(retail721!, 'Morrowind.esm'), join(retail721!, 'Tribunal.esm')]));
  for (const c of ['godsreach', 'great bazaar', 'plaza brindisi dorom', 'royal palace: courtyard', 'temple courtyard'])
    assert.equal(t.regionOfCell(`mournhold, ${c}`), 'mournhold region', c);
  assert.equal(t.regionOfCell('mournhold, royal palace: reception area'), undefined, 'a room');
  assert.equal(t.has('mournhold region'), true);
});
