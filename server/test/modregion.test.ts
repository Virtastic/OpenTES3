// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-83: ModRegion (endgame blight) is saved, relayed and replayed; a script's ChangeWeather on
// a non-holder is forwarded to the region holder instead of being overwritten by its next say.

import test from 'node:test';
import assert from 'node:assert/strict';
import { WeatherRegions } from '../src/core/weather';
import { CellStore } from '../src/persist/cellstore';
import type { Player, Roster } from '../src/core/players';
import { tmpDataDir } from './helpers';

type Sent = { name: string; body: Record<string, unknown> };
function fakePlayer(id: number): Player {
  const sent: Sent[] = [];
  return {
    id, name: `P${id}`, accountKey: `p${id}`, inWorld: true,
    peer: { sendEvent: (name: string, body: Record<string, unknown>) => sent.push({ name, body }), sent },
  } as unknown as Player;
}
const sentOf = (p: Player) => (p.peer as unknown as { sent: Sent[] }).sent;
const named = (p: Player, name: string) => sentOf(p).filter((e) => e.name === name).map((e) => e.body);
const luaArray = (xs: number[]) => new Map<number, number>(xs.map((x, i) => [i + 1, x]));
const body = (entries: [string, unknown][]) => new Map<string, unknown>(entries) as never;

function harness(store: { weather: Record<string, never>; modRegions: Record<string, number[]> } = { weather: {}, modRegions: {} }) {
  const players = new Map<number, Player>();
  const roster = { get: (id: number) => players.get(id), inWorld: () => [...players.values()] } as unknown as Roster;
  let saves = 0;
  const weather = new WeatherRegions({ roster, weather: store.weather, modRegions: store.modRegions, save: () => { saves++; } });
  const add = (id: number) => { const p = fakePlayer(id); players.set(id, p); return p; };
  const enter = (p: Player, region: string) => weather.changeRegion(p, body([['region', region]]));
  return { weather, add, enter, store, saves: () => saves };
}

const BLIGHT = [0, 0, 0, 0, 0, 0, 0, 0, 100, 0];

test('ModRegion is saved, relayed to everyone else and replayed at join', async () => {
  const h = harness();
  const [a, b] = [h.add(1), h.add(2)];
  h.weather.handleModRegion(a, body([['region', 'red mountain region'], ['chances', luaArray(BLIGHT)]]));
  assert.deepEqual(h.store.modRegions['red mountain region'], BLIGHT);
  assert.equal(h.saves(), 1);
  assert.deepEqual(named(b, 'WorldModRegion'), [{ region: 'red mountain region', chances: BLIGHT }]);
  assert.deepEqual(named(a, 'WorldModRegion'), [], 'the sender already applied it');

  // A repeat (the same script re-running) neither saves nor relays again.
  h.weather.handleModRegion(a, body([['region', 'red mountain region'], ['chances', luaArray(BLIGHT)]]));
  assert.equal(h.saves(), 1);
  assert.equal(named(b, 'WorldModRegion').length, 1);

  const c = h.add(3);
  h.weather.sendSyncTo(c);
  assert.deepEqual(named(c, 'WorldModRegion'), [{ region: 'red mountain region', chances: BLIGHT }]);
});

test('malformed ModRegion bodies are dropped', () => {
  const h = harness();
  const [a, b] = [h.add(1), h.add(2)];
  for (const chances of [
    luaArray([]), luaArray([101]), luaArray([-1]), luaArray([1.5]), luaArray(new Array(11).fill(0)),
    new Map([[2, 5]]), 'x',
  ]) {
    h.weather.handleModRegion(a, body([['region', 'r'], ['chances', chances]]));
  }
  h.weather.handleModRegion(a, body([['region', ''], ['chances', luaArray(BLIGHT)]]));
  assert.deepEqual(h.store.modRegions, {});
  assert.deepEqual(named(b, 'WorldModRegion'), []);
});

test('a non-holder script ChangeWeather is forwarded to the holder, not lost', async () => {
  const h = harness();
  const [a, b] = [h.add(1), h.add(2)];
  h.enter(a, 'ascadian isles');
  h.enter(b, 'ascadian isles');
  await h.weather.drain();
  assert.equal(h.weather.holderOf('ascadian isles'), 1);

  h.weather.handleScriptWeather(b, body([['region', 'ascadian isles'], ['current', 4]]));
  await h.weather.drain();
  assert.deepEqual(named(a, 'WorldWeatherScript'), [{ region: 'ascadian isles', current: 4 }]);

  // The holder's own script change needs no forward: its tick says it.
  h.weather.handleScriptWeather(a, body([['region', 'ascadian isles'], ['current', 5]]));
  await h.weather.drain();
  assert.equal(named(a, 'WorldWeatherScript').length, 1);
  assert.equal(named(b, 'WorldWeatherScript').length, 0);
});

test('a script ChangeWeather for a region nobody holds becomes its saved weather', async () => {
  const h = harness();
  const [a, b] = [h.add(1), h.add(2)];
  h.weather.handleScriptWeather(a, body([['region', 'bitter coast region'], ['current', 2]]));
  await h.weather.drain();
  assert.deepEqual(h.weather.currentWeather('bitter coast region'), { current: 2 });
  assert.deepEqual(named(b, 'WorldWeather'), [{ region: 'bitter coast region', current: 2 }]);
  assert.deepEqual(named(a, 'WorldWeather'), []);
  // ...and the next claimant is handed it back.
  h.enter(b, 'bitter coast region');
  await h.weather.drain();
  assert.deepEqual(named(b, 'WorldWeather').at(-1), { region: 'bitter coast region', current: 2, restore: true });

  h.weather.handleScriptWeather(a, body([['region', 'x'], ['current', 999]]));
  await h.weather.drain();
  assert.equal(h.weather.currentWeather('x'), undefined);
});

test('ModRegion chances survive a server restart', async () => {
  const dir = tmpDataDir();
  let cs = new CellStore(dir);
  await cs.ready();
  const m7 = cs.worldM7();
  const h = harness({ weather: m7.weather as never, modRegions: (m7.modRegions ??= {}) });
  const a = h.add(1);
  h.weather.handleModRegion(a, body([['region', 'red mountain region'], ['chances', luaArray(BLIGHT)]]));
  cs.saveShared();
  await cs.close();

  cs = new CellStore(dir);
  await cs.ready();
  assert.deepEqual(cs.worldM7().modRegions, { 'red mountain region': BLIGHT });
  const after = harness({ weather: cs.worldM7().weather as never, modRegions: cs.worldM7().modRegions! });
  const b = after.add(2);
  after.weather.sendSyncTo(b);
  assert.deepEqual(named(b, 'WorldModRegion'), [{ region: 'red mountain region', chances: BLIGHT }]);
  await cs.close();
});

// OT3-278: [sharing] weatherOverrides = "character". A quest's weather is the character's sky.
function personalHarness() {
  const players = new Map<number, Player>();
  const docs = new Map<string, Record<string, unknown>>();
  const views = new Map<number, string>();
  let t = 1_000_000;
  const roster = { get: (id: number) => players.get(id), inWorld: () => [...players.values()] } as unknown as Roster;
  const store = { weather: {} as Record<string, never>, modRegions: {} as Record<string, number[]> };
  const weather = new WeatherRegions({
    roster, weather: store.weather, modRegions: store.modRegions, save: () => {}, now: () => t,
    mode: () => 'character',
    docs: {
      getCached: (c: string) => docs.get(c) as never,
      update: (c: string, fn: (d: never) => void) => { const d = docs.get(c) ?? {}; docs.set(c, d); fn(d as never); },
    },
    viewCharOf: (p) => views.get(p.id),
  });
  const add = (id: number, extra: Record<string, unknown> = {}) => {
    const p = fakePlayer(id);
    Object.assign(p, { charId: `c${id}` }, extra);
    players.set(id, p);
    return p;
  };
  return { weather, add, store, docs, views, tick: (ms: number) => { t += ms; } };
}

test('OT3-278: a ModRegion is the writer\'s own sky: on its doc, relayed to nobody, replayed only to it', () => {
  const h = personalHarness();
  const [a, b] = [h.add(1), h.add(2)];
  h.weather.handleModRegion(a, body([['region', 'red mountain region'], ['chances', luaArray(BLIGHT)]]));
  assert.deepEqual(h.store.modRegions, {}, 'the shared sky never hears it');
  assert.deepEqual((h.docs.get('c1') as { weatherOverrides: unknown }).weatherOverrides, { modRegions: { 'red mountain region': BLIGHT } });
  assert.deepEqual(named(b, 'WorldModRegion'), []);
  assert.deepEqual(named(b, 'WeatherOverrides'), []);
  // Join: A gets its own set back, B (still at Seyda Neen) gets none of A's.
  h.weather.sendSyncTo(a);
  h.weather.sendSyncTo(b);
  assert.deepEqual(named(a, 'WeatherOverrides'), [{ modRegions: { 'red mountain region': BLIGHT }, weather: {} }]);
  assert.deepEqual(named(b, 'WeatherOverrides'), [{ modRegions: {}, weather: {} }]);
  assert.deepEqual(named(b, 'WorldModRegion'), []);
});

test('OT3-278: a world-wide ModRegion saved before the rule is not replayed to everyone', () => {
  const h = personalHarness();
  h.store.modRegions['red mountain region'] = BLIGHT;
  const b = h.add(2);
  h.weather.sendSyncTo(b);
  assert.deepEqual(named(b, 'WorldModRegion'), []);
});

test('OT3-278: a script ChangeWeather is stored on the character, never forwarded to the holder, and lapses', async () => {
  const h = personalHarness();
  const [a, b] = [h.add(1), h.add(2)];
  h.weather.changeRegion(a, body([['region', 'mournhold region']]));
  h.weather.changeRegion(b, body([['region', 'mournhold region']]));
  await h.weather.drain();
  h.weather.handleScriptWeather(b, body([['region', 'mournhold region'], ['current', 7]]));
  await h.weather.drain();
  assert.deepEqual(named(a, 'WorldWeatherScript'), [], 'the holder (shared sky) never hears it');
  assert.equal(h.weather.currentWeather('mournhold region'), undefined);
  h.weather.sendOverridesTo(b);
  assert.deepEqual(named(b, 'WeatherOverrides').at(-1), { modRegions: {}, weather: { 'mournhold region': 7 } });
  h.tick(61 * 60_000);
  h.weather.sendOverridesTo(b);
  assert.deepEqual(named(b, 'WeatherOverrides').at(-1), { modRegions: {}, weather: {} });
});

test('OT3-278: the sim peer\'s copy of a client quest script changes no sky and is told the rule', async () => {
  const h = personalHarness();
  const peer = h.add(9, { system: true, charId: '' });
  const b = h.add(2);
  h.weather.handleModRegion(peer, body([['region', 'red mountain region'], ['chances', luaArray(BLIGHT)]]));
  h.weather.handleScriptWeather(peer, body([['region', 'red mountain region'], ['current', 0]]));
  await h.weather.drain();
  assert.deepEqual(h.store.modRegions, {});
  assert.equal(h.weather.currentWeather('red mountain region'), undefined);
  assert.deepEqual(named(b, 'WorldModRegion'), []);
  assert.deepEqual(named(b, 'WorldWeather'), []);
  h.weather.sendSyncTo(peer);
  assert.deepEqual(named(peer, 'WeatherOverrides'), [{ modRegions: {}, weather: {} }]);
});

test('OT3-278: a party follower sees the anchor\'s overrides, and is updated when the anchor\'s change', () => {
  const h = personalHarness();
  const [a, f, o] = [h.add(1), h.add(2), h.add(3)];
  h.views.set(f.id, 'c1'); // f follows a
  h.weather.handleModRegion(a, body([['region', 'red mountain region'], ['chances', luaArray(BLIGHT)]]));
  assert.deepEqual(named(f, 'WeatherOverrides'), [{ modRegions: { 'red mountain region': BLIGHT }, weather: {} }]);
  assert.deepEqual(named(o, 'WeatherOverrides'), []);
  assert.deepEqual(named(a, 'WeatherOverrides'), [], 'the writer already applied it');
});

test('OT3-278: a character holds at most MAX_PERSONAL_REGIONS overrides', () => {
  const h = personalHarness();
  const a = h.add(1);
  for (let i = 0; i < 40; i++) h.weather.handleModRegion(a, body([['region', `r${i}`], ['chances', luaArray([1])]]));
  const o = (h.docs.get('c1') as { weatherOverrides: { modRegions: Record<string, unknown> } }).weatherOverrides;
  assert.equal(Object.keys(o.modRegions).length, 32);
});

// Finding 2952: the page lets its ChangeWeather go when the shared weather moves on; a later join must not bring it back.
test('finding 2952: a ChangeWeather the shared weather has moved on from is not said again at a join', async () => {
  const h = personalHarness();
  const [a, b, c] = [h.add(1), h.add(2), h.add(3)];
  const say = async (p: Player, current: number, next?: number) => {
    h.weather.handleWeather(p, body([['region', 'bitter coast region'], ['current', current], ...(next === undefined ? [] : [['next', next] as [string, unknown]])]));
    await h.weather.drain();
  };
  const held = (p: Player) => { h.weather.sendOverridesTo(p); return named(p, 'WeatherOverrides').at(-1)!.weather; };
  h.weather.changeRegion(a, body([['region', 'bitter coast region']]));
  await say(a, 0);
  h.tick(1000);
  h.weather.handleScriptWeather(b, body([['region', 'Bitter Coast Region'], ['current', 1]])); // the opening's, as the script spells it
  h.weather.handleModRegion(c, body([['region', 'Bitter Coast Region'], ['chances', luaArray(BLIGHT)]]));
  h.weather.handleScriptWeather(c, body([['region', 'Bitter Coast Region'], ['current', 7]]));
  h.tick(60_000);
  await say(a, 0); // the same weather, said again
  assert.deepEqual(held(b), { 'Bitter Coast Region': 1 }, 'it holds while the shared weather is the one it was set over');
  h.tick(60_000);
  await say(a, 0, 4); // rain is coming: B's page has let go
  assert.deepEqual(held(b), {}, 'over');
  h.tick(60_000);
  await say(a, 4);
  assert.deepEqual(held(b), {}, 'and it stays over');
  assert.deepEqual(held(c), { 'Bitter Coast Region': 7 }, 'a region the quest changed for good follows no shared weather');
  h.weather.handleScriptWeather(b, body([['region', 'Bitter Coast Region'], ['current', 1]]));
  assert.deepEqual(held(b), { 'Bitter Coast Region': 1 }, 'a new one holds');
  assert.equal('movedAt' in named(b, 'WorldWeather').at(-1)!, false, 'the page is told no more than before');
});

test('finding 2951: who says the region\'s weather has none of their own there any more', async () => {
  const h = personalHarness();
  const a = h.add(1);
  h.weather.changeRegion(a, body([['region', 'bitter coast region']]));
  await h.weather.drain();
  h.weather.handleScriptWeather(a, body([['region', 'Bitter Coast Region'], ['current', 1]]));
  h.tick(40 * 60_000);
  h.weather.handleWeather(a, body([['region', 'bitter coast region'], ['current', 4]])); // the region has rolled
  await h.weather.drain();
  h.weather.sendOverridesTo(a);
  assert.deepEqual(named(a, 'WeatherOverrides').at(-1), { modRegions: {}, weather: {} });
});
