// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Finding 830: where s2096 goes to record the WebGPU pipelines a release ships (play/gpu-pipelines.txt), and with which
// settings. Pure, checked by server/test/webgpu-shippedlist.test.ts. The order matters: what is drawn first is prepared
// first, and only 256 of a variant are kept, so the tour follows a new player: Seyda Neen, Balmora, then further out.
import { HOURS, placeNamed } from './drawup.mjs';
import { SPOTS, WEATHER } from './look-ab.mjs';
import { PLACES as WALK_PLACES } from './webgpu-walk.mjs';

/** One client each, with an empty storage. `name` is what the page works out (index.html omwGpuListVariant). */
export const VARIANTS = [
  { id: 'high-hdr', name: 'maps=2 pbr=1 hdr=1', query: '&tier=high&hdr=1' },
  { id: 'high', name: 'maps=2 pbr=1 hdr=0', query: '&tier=high&hdr=0' },
  // an integrated GPU on mid or high: the caps the page puts on it, asked for one by one
  { id: 'igpu', name: 'maps=2 pbr=0 hdr=0', query: '&tier=high&pbr=0&hdr=0&gennormals=0&contact=0&distland=0&godrays=0&bloom=0&vd=12288&shadowres=2048' },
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

/**
 * The stops, in order. `sky` forces a region's weather; that needs somebody to run the line on, so only stops in Seyda Neen
 * have one (the override stays for the regions further out). `weather`: wait until this sky is there. `acts`: see s2096.
 */
export const STOPS = [
  // Where chargen_shipdoor puts a new character (Morrowind.esm): live, 39 to 60 pipelines were made in one frame there.
  { name: 'ship-door', spot: { x: -8482, y: -73627, z: 320 }, yaw: 45, hour: noon },
  { ...STREET, name: 'seyda-noon', hour: noon, weather: WEATHER.clear, acts: ['windows', 'torch', 'weapon', 'spell'],
    sky: [['Bitter Coast Region', WEATHER.clear], ['Ascadian Isles Region', WEATHER.clear], ['West Gash Region', WEATHER.clear],
      ['Ashlands Region', WEATHER.ash], ['Hirstaang Forest Region', WEATHER.snow], ['Moesring Mountains Region', WEATHER.blizzard], ['Felsaad Coast Region', WEATHER.clear]] },
  { name: 'arrille', interior: ARRILLE },
  at('seyda-docks'),
  { name: 'under-water', spot: SPOTS.harbourdive },
  { ...STREET, name: 'seyda-dusk', hour: dusk },
  { ...STREET, name: 'seyda-night', hour: night },
  ...['foggy', 'overcast', 'rain', 'thunder'].map((w) => ({ ...STREET, name: `seyda-${w}`, hour: noon, weather: WEATHER[w], sky: [['Bitter Coast Region', WEATHER[w]]] })),
  { name: 'balmora-port', spot: { x: -21319, y: -18232, z: 1300 } },
  at('balmora-street'),
  { name: 'caius-house', interior: WALK_PLACES.house },
  at('balmora-mages'),
  { ...at('balmora-street'), name: 'balmora-night', hour: night },
  { ...at('isles-fields'), hour: noon },
  at('vivec-canton'),
  at('vivec-waistworks'),
  at('arkngthand'),
  { ...at('ghostgate'), weather: WEATHER.ash },
  { ...STREET, name: 'seyda-again', sky: [['Ashlands Region', WEATHER.blight]] },
  { ...at('ghostgate'), name: 'ghostgate-blight', weather: WEATHER.blight },
  { ...at('solstheim-ravenrock-shore'), weather: WEATHER.snow },
  { ...at('solstheim-moesring-blizzard'), weather: WEATHER.blizzard },
  { ...at('solstheim-skaal'), hour: night },
];
/** Four headings round from the stop's `yaw` (0 without one), a little down, and one look up at the sky. */
export const LOOKS = [[0, 5], [90, 5], [180, 5], [270, 5], [270, -35]];
/** Fewer than this from a whole tour: something was not drawn, or not on WebGPU. */
export const MIN_RECORDS = 40;

/** What the page has recorded, as the file pipeline-list.mjs reads. */
export const recordedFile = (variant, stored) => `= ${variant}\n${stored}`;
export const recordsIn = (stored) => String(stored ?? '').split('\n').filter((l) => l.includes('\t')).length;
