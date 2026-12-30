// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Finding 830: where s2096 goes to record the WebGPU pipelines a release ships (play/gpu-pipelines.txt), and with which
// settings. Pure, checked by server/test/webgpu-shippedlist.test.ts. The order matters: what is drawn first is prepared
// first, and only 256 of a variant are kept, so the tour follows a new player: the prison ship, creation, Seyda Neen, Balmora,
// then further out.
import { HOURS, placeNamed } from './drawup.mjs';
import { SPOTS, WEATHER } from './look-ab.mjs';
import { PLACES as WALK_PLACES } from './webgpu-walk.mjs';

/** `name` is what the page works out (index.html omwGpuListVariant). */
export const VARIANTS = [
  { id: 'high-hdr', name: 'maps=2 pbr=1 hdr=1', query: '&tier=high&hdr=1' },
  { id: 'high', name: 'maps=2 pbr=1 hdr=0', query: '&tier=high&hdr=0' },
  // an integrated GPU on mid or high: the caps the page puts on it, asked for one by one
  { id: 'igpu', name: 'maps=2 pbr=0 hdr=0', query: '&tier=high&pbr=0&hdr=0&gennormals=0&contact=0&distland=0&godrays=0&ssao=0&bloom=0&vd=12288&shadowres=2048&smaa=0&grain=0&suncap=1&meshround=0&shelter=0&agediron=0&calmleaves=1&cloudshade=0&fallripple=0&grainfar=0&ownshadow=0&rainlamps=0&splash=0&softrim=0&farhills=0' },
  { id: 'low', name: 'maps=1 pbr=0 hdr=0', query: '&tier=low' },
];
export function variantsOf(ids) {
  const want = String(ids ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const id of want) if (!VARIANTS.some((v) => v.id === id)) throw new Error(`no variant ${id} (${VARIANTS.map((v) => v.id).join(', ')})`);
  return want.length ? VARIANTS.filter((v) => want.includes(v.id)) : VARIANTS;
}

const at = (name) => {
  const p = placeNamed(name);
  if (!p) throw new Error(`no place ${name}`);
  return p.interior ? { name, interior: p.interior } : { name, spot: p.spot, region: p.region };
};
const STREET = at('seyda-street');
const ARRILLE = { cell: "Seyda Neen, Arrille's Tradehouse", outsideCell: '-2,-9', outside: { x: -12415, y: -70046, z: 427 } };
const { noon, dusk, night } = HOURS;

// No door leads the test hook in here: door:enter leaves out every door into the rooms of creation (shared.isChargenCell) and takes the
// warehouse's, from the front as from the back (65b8c54f, 24 December, all four settings). So a client begins inside, as in s821 and s630.
const OFFICE = 'Seyda Neen, Census and Excise Office';

/**
 * The legs, one client each, with an empty storage of its own; pipeline-list.mjs puts their files together in this order.
 * A stop: where (`spot`, `interior` through its door, `here`: where the player stands, `drive`: s2096 DRIVES does it; a leg with
 * a `startCell` begins there, and s2096 looks whether it did),
 * `yaw` to look round from, `hour`, `full`: left out of the short form.
 * A leg's `query` goes after the variant's.
 * `sky` forces a region's weather; that needs somebody to run the line on, so only stops in Seyda Neen have one (the
 * override stays for the regions further out). `weather`: wait until this sky is there. `acts`: s2096 ACTS.
 */
export const LEGS = [
  // Mid has high's part of the list but not its SMAA (OT3-2069): one leg draws the edge pass that mid has.
  { id: '1-new', newGame: true, query: '&smaa=0', stops: [
    { name: 'ship', here: true },
    { name: 'creation', drive: 'creation' },
    // Where chargen_shipdoor puts a new character (Morrowind.esm): live, 39 to 60 pipelines were made in one frame there.
    { name: 'ship-door', drive: 'offShip', yaw: 45 },
  ] },
  // The first room a new player goes into. The loot is gone from it, as for every character that comes back (finding 268).
  { id: '1-office', startCell: OFFICE, stops: [{ name: 'census-office', here: true }] },
  // OT3-1253: with ?wind=1 a plant's vertex carries one number more, so its pipelines are others. The first leg keeps the
  // page as it ships, this one bends the plants: whichever way the maintainer answers, both sorts are in the list.
  { id: '2-tour', query: '&wind=1', camera: 'fargoth', stops: [
    { ...STREET, name: 'seyda-noon', hour: noon, weather: WEATHER.clear, acts: ['windows', 'torch', 'weapon', 'spell', 'glow'],
      sky: [['Bitter Coast Region', WEATHER.clear], ['Ascadian Isles Region', WEATHER.clear], ['West Gash Region', WEATHER.clear],
        ['Ashlands Region', WEATHER.ash], ['Hirstaang Forest Region', WEATHER.snow], ['Moesring Mountains Region', WEATHER.blizzard], ['Felsaad Coast Region', WEATHER.clear]] },
    { name: 'arrille', interior: ARRILLE },
    { ...STREET, name: 'seyda-ghosts', yaw: placeNamed('seyda-street').yaw, acts: ['ghosts'] },
    { ...at('seyda-docks'), full: true },
    { name: 'under-water', spot: SPOTS.harbourdive },
    { ...STREET, name: 'seyda-dusk', hour: dusk, full: true },
    { ...STREET, name: 'seyda-night', hour: night },
    { ...STREET, name: 'seyda-rain', hour: noon, weather: WEATHER.rain, sky: [['Bitter Coast Region', WEATHER.rain]] },
    ...['foggy', 'overcast', 'thunder'].map((w) => ({ ...STREET, name: `seyda-${w}`, full: true, weather: WEATHER[w], sky: [['Bitter Coast Region', WEATHER[w]]] })),
    { name: 'balmora-port', spot: { x: -21319, y: -18232, z: 1300 } },
    at('balmora-street'),
    { name: 'caius-house', interior: WALK_PLACES.house },
    at('balmora-mages'),
    { ...at('balmora-street'), name: 'balmora-night', hour: night, full: true },
    { ...at('isles-fields'), hour: noon },
    at('vivec-canton'),
    at('vivec-waistworks'),
    { ...at('ghostgate'), weather: WEATHER.ash },
    at('arkngthand'),
    ...[
      { ...STREET, name: 'seyda-again', sky: [['Ashlands Region', WEATHER.blight]] },
      { ...at('ghostgate'), name: 'ghostgate-blight', weather: WEATHER.blight },
      { ...at('solstheim-ravenrock-shore'), weather: WEATHER.snow },
      { ...at('solstheim-moesring-blizzard'), weather: WEATHER.blizzard },
      { ...at('solstheim-skaal'), hour: night },
    ].map((s) => ({ ...s, full: true })),
  ] },
  { id: '3-mournhold', startCell: 'Mournhold, Great Bazaar', stops: [
    { name: 'great-bazaar', here: true, full: true },
    { name: 'great-bazaar-night', here: true, hour: night, full: true },
  ] },
];
/** S2096_ONLY: stops by name, in the order they are given and as often, as one leg with a file of its own behind the others: to put a missed
 *  stop into a recording, or to do one thing several times; `times` (S2096_TIMES): each time with a client of its own. All from one leg: its
 *  client begins where the leg does. Null without names. */
export function legsOnly(names, times = 1) {
  const want = String(names ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!want.length) return null;
  const all = LEGS.flatMap((l) => l.stops.map((s) => s.name));
  for (const name of want) if (!all.includes(name)) throw new Error(`no stop ${name} (${all.join(', ')})`);
  const from = LEGS.find((l) => want.every((name) => l.stops.some((s) => s.name === name)));
  if (!from) throw new Error(`${want.join(', ')}: not in one leg (${LEGS.map((l) => `${l.id}: ${l.stops.map((s) => s.name).join(' ')}`).join('; ')})`);
  const stops = want.map((name) => ({ ...from.stops.find((x) => x.name === name), full: false }));
  return Array.from({ length: Math.max(1, Number(times) || 1) }, (_, i) => ({ ...from, id: i ? `9-only-${i + 1}` : '9-only', stops }));
}
export const stopsOf = (leg, form) => leg.stops.filter((s) => form === 'full' || !s.full);

/** Minutes for one variant, boots included. The short form starts no stop after that and says which it left out; both end
 *  when the list is full: more is never read. */
export const BUDGET_MIN = { short: 25, full: 90 };
export function formOf(name) {
  const form = name || 'short';
  if (!(form in BUDGET_MIN)) throw new Error(`no form ${form} (${Object.keys(BUDGET_MIN).join(', ')})`);
  return form;
}
/** What each stop was worth: [{ name, added, s }] with new pipelines per minute, the best first. */
export const worth = (rows) => rows.map((r) => ({ ...r, perMin: Math.round((r.added * 600) / Math.max(1, r.s)) / 10 })).sort((a, b) => b.perMin - a.perMin);

/** Four headings round from the stop's `yaw` (0 without one), a little down, and one look up at the sky. */
export const LOOKS = [[0, 5], [90, 5], [180, 5], [270, 5], [270, -35]];
/** Fewer than this from a whole tour: something was not drawn, or not on WebGPU. */
export const MIN_RECORDS = 40;

/** What the page has recorded, as the file pipeline-list.mjs reads. `before`: this leg's file so far. A page that had to load
 *  again (a lost card) begins an empty list: what it drew with before stays, in its place. */
export function recordedFile(variant, stored, before = '') {
  const had = new Set(before.split('\n'));
  return before + (before ? '' : `= ${variant}\n`) + String(stored ?? '').split('\n').filter((l) => l && !had.has(l)).map((l) => `${l}\n`).join('');
}
export const recordsIn = (stored) => String(stored ?? '').split('\n').filter((l) => l.includes('\t')).length;
