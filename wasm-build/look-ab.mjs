// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-955 / OT3-956 / OT3-957 / OT3-958: the pure half of s990 (the look A/B of the OT3-917
// audit's four graphics calls). Which tickets, which variants of each one's setting, which fixed
// views, and how the boots are shared: kept out of the scenario so server/test can pin the plan
// (and that every variant's URL switch writes the engine key it is meant to) without a browser.
//
// A VARIANT is a quality tier (?tier=) plus the page's existing QA switches (play/index.html, all
// written only when present in the URL): ?complevel= ?compres= ?vlod= (terrain, 4301e40a),
// ?objshadow=1 ?shadowdist= (shadows), ?refldetail= (water), ?fogend= (land fog, 3b02aea0).
// A RUN is one boot of one retail WebGL2 client: one tier, one set of switches and one forced
// weather. Variants of different tickets that boot the same way (high with no switch is the
// baseline of 955, 956 and 957) share one run, and that run takes every view any of them wants.
// A VIEW is a fixed turn (face:) from a fixed spot: the Seyda Neen start (offsets from the pose
// the character stands at) or a hilltop one cell north-east of it (absolute targets), the highest
// land the LAND records give near Seyda Neen (cell -1,-8, WNAM 22): it looks south-west over Seyda
// Neen and the Bitter Coast and east over the Ascadian Isles.

/** Weather indices on the wire (core.weather.records order, the ChangeWeather argument). */
export const WEATHER = { clear: 0, cloudy: 1, foggy: 2, overcast: 3, rain: 4, thunder: 5, ash: 6, blight: 7, snow: 8, blizzard: 9 };

/** The regions a run's weather is forced in (the spawn is Bitter Coast; the hill may be either). */
export const REGIONS = ['Bitter Coast Region', 'Ascadian Isles Region'];

/** Where the views stand. `spawn` is wherever the character starts in Seyda Neen. */
export const SPOTS = {
  spawn: null,
  // snapto: with onGround (the engine traces down onto the land), so z is only a start height.
  hill: { x: -7737, y: -59620, z: 6000 },
};

// dx/dy/dz: the target relative to the pose (+y is north, inland from Seyda Neen). x/y: an
// absolute target, dz still relative to the pose's height (negative = looking down).
export const VIEWS = {
  inland: { spot: 'spawn', dx: 400, dy: 9000, dz: 250, what: 'inland to the horizon: distant terrain and the fog edge (s988)' },
  grazing: { spot: 'spawn', dx: 2500, dy: 5000, dz: -700, what: 'down onto the land 1-2 cells out: the composite-mapped chunks (s988)' },
  coast: { spot: 'spawn', dx: -9000, dy: 1500, dz: 100, what: 'west along the Bitter Coast, water in front (s988)' },
  bay: { spot: 'spawn', dx: -2000, dy: -6000, dz: -350, what: 'south down onto the bay: the waterline and what the water reflects' },
  shore: { spot: 'spawn', dx: 6000, dy: -3000, dz: -150, what: 'east along the shoreline: docks and the shore across the water' },
  ground: { spot: 'spawn', dx: 900, dy: 1200, dz: -450, what: 'the ground among the Seyda Neen buildings, where their shadows fall' },
  street: { spot: 'spawn', dx: 3000, dy: 600, dz: -100, what: 'east down the street: buildings, NPCs and their shadows at distance' },
  'hill-coast': { spot: 'hill', x: -20000, y: -71000, dz: -1500, what: 'from the hill, south-west over Seyda Neen and the Bitter Coast' },
  'hill-isles': { spot: 'hill', x: 6000, y: -66000, dz: -1500, what: 'from the hill, east over the Ascadian Isles' },
};
const VIEW_ORDER = Object.keys(VIEWS);

/**
 * The four tickets. variants[0] is the baseline (the default page on that tier) unless
 * `baseline` names another; every other variant is diffed against it per view. `still`: views
 * shot twice 1 s apart while standing still (the shadow swim, OT3-956).
 */
export const TICKETS = [
  {
    id: 'OT3-955', what: 'composite map level / resolution and vertex lod mod: the land about one cell out',
    weather: 'clear', views: ['grazing', 'hill-coast', 'hill-isles'],
    variants: [
      { name: 'high-base', tier: 'high', params: {} },
      { name: 'high-complevel1', tier: 'high', params: { complevel: 1 } },
      { name: 'high-compres1024', tier: 'high', params: { compres: 1024 } },
      { name: 'high-vlod0', tier: 'high', params: { vlod: 0 } },
      { name: 'high-all', tier: 'high', params: { complevel: 1, compres: 1024, vlod: 0 } },
    ],
  },
  {
    id: 'OT3-956', what: 'object shadows (buildings, trees) and the shadow distance per tier',
    weather: 'clear', views: ['ground', 'street'], still: ['ground'],
    variants: [
      { name: 'high-base', tier: 'high', params: {} },
      { name: 'high-objshadow', tier: 'high', params: { objshadow: 1 } },
      { name: 'mid-objshadow', tier: 'mid', params: { objshadow: 1 }, against: 'mid-base' },
      { name: 'mid-base', tier: 'mid', params: {}, baseline: true },
      { name: 'low-base', tier: 'low', params: {}, baseline: true },
      { name: 'low-shadowdist768', tier: 'low', params: { shadowdist: 768 }, against: 'low-base' },
    ],
  },
  {
    id: 'OT3-957', what: 'water reflection detail: sky only (0) against statics+terrain (2) and world (3)',
    weather: 'clear', views: ['coast', 'bay', 'shore'],
    variants: [
      { name: 'high-base', tier: 'high', params: {} },
      { name: 'high-refl2', tier: 'high', params: { refldetail: 2 } },
      { name: 'high-refl3', tier: 'high', params: { refldetail: 3 } },
      { name: 'mid-base', tier: 'mid', params: {}, baseline: true },
      { name: 'mid-refl2', tier: 'mid', params: { refldetail: 2 }, against: 'mid-base' },
    ],
  },
  {
    id: 'OT3-958', what: 'the land fog reference in a thick weather (Foggy, the Bitter Coast at Seyda Neen)',
    weather: 'foggy', views: ['inland', 'coast', 'grazing'],
    variants: [
      { name: 'mid-fog16384', tier: 'mid', params: {} },
      { name: 'mid-fog24576', tier: 'mid', params: { fogend: 24576 } },
      { name: 'mid-fog40960', tier: 'mid', params: { fogend: 40960 } },
    ],
  },
];

/**
 * The engine setting each switch writes (play/index.html's settings block), as
 * [section, key, value-of(param)]. server/test runs the page's block with each planned variant
 * and checks these lines, so a plan can only use a switch that really reaches the engine.
 */
export const SETTING_OF = {
  complevel: ['Terrain', 'composite map level', (v) => String(v)],
  compres: ['Terrain', 'composite map resolution', (v) => String(v)],
  vlod: ['Terrain', 'vertex lod mod', (v) => String(v)],
  objshadow: ['Shadows', 'object shadows', (v) => (Number(v) === 1 ? 'true' : 'false')],
  shadowdist: ['Shadows', 'maximum shadow map distance', (v) => String(v)],
  refldetail: ['Water', 'reflection detail', (v) => String(v)],
  fogend: ['Fog', 'distant land fog end', (v) => String(v)],
};

/** The settings lines a variant's switches must produce: [{ section, key, value }]. */
export function expectedSettings(params) {
  return Object.entries(params ?? {}).map(([k, v]) => {
    const s = SETTING_OF[k];
    if (!s) throw new Error(`no URL switch "${k}" is known to s990 (SETTING_OF)`);
    return { section: s[0], key: s[1], value: s[2](v) };
  });
}

/** The page query of a variant: &tier=<tier> then its switches in name order. */
export function queryOf(tier, params) {
  if (!/^(low|mid|high)$/.test(tier)) throw new Error(`unknown tier "${tier}"`);
  const p = Object.entries(params ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [k, v] of p) {
    if (!SETTING_OF[k]) throw new Error(`no URL switch "${k}" is known to s990 (SETTING_OF)`);
    if (!/^-?\d+$/.test(String(v))) throw new Error(`switch ${k}=${v} is not an integer`);
  }
  return `&tier=${tier}` + p.map(([k, v]) => `&${k}=${v}`).join('');
}

const lc = (s) => String(s).toLowerCase();
/** "955", "ot3-955" and "OT3-955" all name OT3-955. */
export const ticketMatches = (t, sel) => lc(sel).replace(/^ot3-/, '') === lc(t.id).replace(/^ot3-/, '');
export const slugOf = (t) => lc(t.id);
export const shotFile = (t, variant, view, suffix = '') => `${slugOf(t)}-${variant}-${view}${suffix}.png`;
export const STILL_SUFFIX = '-still1s';

/** The variant each non-baseline variant is diffed against (its `against`, else the ticket's first). */
export function baselineOf(t, v) {
  if (v.baseline) return null;
  const name = v.against ?? t.variants[0].name;
  if (name === v.name) return null;
  if (!t.variants.some((x) => x.name === name)) throw new Error(`${t.id} ${v.name}: baseline ${name} is not a variant`);
  return name;
}

/**
 * The runs (boots) of a selection, deduplicated.
 *   tickets: ['955', ...] (empty / undefined = all); variants: names to keep (empty = all);
 *   weatherOn: false = no run forces a weather except the ones whose ticket is about a weather
 *   (the clear forcing is for comparability, not for the question); fogWeather: the thick
 *   weather of OT3-958's runs instead of foggy (ash, blight, blizzard: WEATHER's names).
 * Returns { tickets, runs: [{ key, name, tier, params, query, weather, views: [..], still: [..],
 *   uses: [{ ticket, variant }] }], shots: [{ ticket, variant, view, run, file, still }],
 *   pairs: [{ ticket, view, base, variant, a, b }] }. Views are in VIEW_ORDER, so every spawn
 *   view is shot before the run moves to the hill.
 */
export function buildPlan({ tickets, variants, weatherOn = true, fogWeather = null } = {}) {
  const tsel = (tickets ?? []).map(String).filter(Boolean);
  const vsel = (variants ?? []).map(String).filter(Boolean);
  const chosen = TICKETS.filter((t) => !tsel.length || tsel.some((s) => ticketMatches(t, s)));
  for (const s of tsel) if (!TICKETS.some((t) => ticketMatches(t, s))) throw new Error(`unknown ticket "${s}" (s990 knows ${TICKETS.map((t) => t.id).join(', ')})`);
  const runs = new Map();
  const shots = [], pairs = [];
  for (const t of chosen) {
    for (const v of t.views) if (!VIEWS[v]) throw new Error(`${t.id}: unknown view ${v}`);
    const keep = t.variants.filter((v) => !vsel.length || vsel.includes(v.name) || vsel.includes(`${slugOf(t)}:${v.name}`));
    // A diff needs its baseline shot too: a kept variant pulls its baseline in.
    const names = new Set(keep.map((v) => v.name));
    for (const v of keep) { const b = baselineOf(t, v); if (b) names.add(b); }
    const vs = t.variants.filter((v) => names.has(v.name));
    for (const v of vs) {
      const weather = t.weather === 'clear' ? (weatherOn ? 'clear' : null) : (fogWeather ?? t.weather);
      if (weather !== null && !(weather in WEATHER)) throw new Error(`${t.id}: unknown weather ${weather}`);
      const query = queryOf(v.tier, v.params);
      const key = `${v.tier}|${query}|${weather ?? 'as-is'}`;
      let r = runs.get(key);
      if (!r) {
        r = { key, name: '', tier: v.tier, params: { ...v.params }, query, weather, views: [], still: [], uses: [] };
        runs.set(key, r);
      }
      r.uses.push({ ticket: t.id, variant: v.name });
      for (const view of t.views) {
        if (!r.views.includes(view)) r.views.push(view);
        const still = (t.still ?? []).includes(view);
        if (still && !r.still.includes(view)) r.still.push(view);
        shots.push({ ticket: t.id, variant: v.name, view, run: key, file: shotFile(t, v.name, view), still: still ? shotFile(t, v.name, view, STILL_SUFFIX) : null });
      }
    }
    for (const v of vs) {
      const b = baselineOf(t, v);
      if (!b) continue;
      for (const view of t.views) pairs.push({ ticket: t.id, view, base: b, variant: v.name, a: shotFile(t, b, view), b: shotFile(t, v.name, view) });
    }
  }
  const list = [...runs.values()];
  list.forEach((r, i) => {
    r.views.sort((a, b) => VIEW_ORDER.indexOf(a) - VIEW_ORDER.indexOf(b));
    r.name = `look${String(i + 1).padStart(2, '0')}-${r.tier}`;
  });
  return { tickets: chosen.map((t) => t.id), runs: list, shots, pairs };
}

/** Hours to rest from GameHour h0 to reach `target` (0..24): 0 when already within 15 minutes. */
export function restHoursTo(h0, target) {
  if (!Number.isFinite(h0) || !Number.isFinite(target)) return 0;
  const d = (((target - h0) % 24) + 24) % 24;
  return d < 0.25 || d > 23.75 ? 0 : Math.round(d * 100) / 100;
}

/** The face: target of a view from a pose (world units, rounded). */
export function faceTarget(view, pose) {
  const v = typeof view === 'string' ? VIEWS[view] : view;
  if (!v) throw new Error(`unknown view ${view}`);
  const x = v.x !== undefined ? v.x : pose.x + v.dx;
  const y = v.y !== undefined ? v.y : pose.y + v.dy;
  return { x: Math.round(x), y: Math.round(y), z: Math.round(pose.z + v.dz) };
}

/** Minutes a plan takes, generously: boot, settle, weather, then per view settle + sample. */
export function planMinutes(plan, { bootMin = 6, settleS = 15, weatherS = 90, spotSettleS = 4, sampleS = 5, hillS = 25 } = {}) {
  let s = 0;
  for (const r of plan.runs) {
    s += bootMin * 60 + settleS + (r.weather !== null ? weatherS + 60 : 0) + 30;
    if (r.views.some((v) => VIEWS[v].spot === 'hill')) s += hillS + 60 + (r.weather !== null ? weatherS : 0);
    s += r.views.length * (spotSettleS + sampleS + 4) + r.still.length * 3;
  }
  return Math.ceil(s / 60) + 15;
}

/** The settings of interest out of a settings.cfg text: { "Section/key": value }. */
export function pickSettings(text) {
  const want = new Set(Object.values(SETTING_OF).map(([s, k]) => `${s}/${k}`).concat(['Fog/distant land fog start', 'Camera/viewing distance', 'Shadows/shadow map resolution']));
  const out = {};
  let sec = '';
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.trim();
    const m = /^\[(.+)\]$/.exec(line);
    if (m) { sec = m[1]; continue; }
    const eq = line.indexOf('=');
    if (eq < 0 || line.startsWith('#')) continue;
    const k = `${sec}/${line.slice(0, eq).trim()}`;
    if (want.has(k)) out[k] = line.slice(eq + 1).trim(); // a later line wins, as the engine reads it
  }
  return out;
}

/** The expected lines a run's switches must have produced, missing or different: [] when applied. */
export function settingsMismatch(params, picked) {
  return expectedSettings(params).filter((e) => picked[`${e.section}/${e.key}`] !== e.value)
    .map((e) => `[${e.section}] ${e.key} = ${picked[`${e.section}/${e.key}`] ?? '(absent)'}, wanted ${e.value}`);
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * A contact sheet: one table per ticket, a row per view, a column per variant, each cell the
 * shot (relative path) with its frame p50 and, against its baseline, ssim / share differing.
 * rows: the index's shots ({ ticket, variant, view, file, frameP50, ssim, diffShare, error }).
 */
export function contactSheet(plan, rows) {
  const by = new Map(rows.map((r) => [`${r.ticket}|${r.variant}|${r.view}`, r]));
  let h = '<!doctype html><meta charset="utf-8"><title>s990 look A/B</title>'
    + '<style>body{font:13px system-ui,sans-serif;background:#111;color:#ddd;margin:16px}table{border-collapse:collapse;margin-bottom:24px}'
    + 'td,th{border:1px solid #333;padding:4px;vertical-align:top}img{width:420px;display:block}a{color:#9cf}.e{color:#f88}</style>'
    + '<h1>s990 look A/B (OT3-955..958)</h1>';
  for (const t of TICKETS.filter((x) => plan.tickets.includes(x.id))) {
    const vs = [...new Set(plan.shots.filter((s) => s.ticket === t.id).map((s) => s.variant))];
    h += `<h2>${esc(t.id)}: ${esc(t.what)}</h2><table><tr><th>view</th>${vs.map((v) => `<th>${esc(v)}</th>`).join('')}</tr>`;
    for (const view of t.views) {
      h += `<tr><th>${esc(view)}<br><small>${esc(VIEWS[view].what)}</small></th>`;
      for (const v of vs) {
        const r = by.get(`${t.id}|${v}|${view}`);
        if (!r || r.error) { h += `<td class="e">${esc(r?.error ?? 'not shot')}</td>`; continue; }
        const d = Number.isFinite(r.ssim) ? `, ssim ${r.ssim} / ${Math.round(r.diffShare * 1000) / 10}% differ` : '';
        h += `<td><a href="${esc(r.file)}"><img src="${esc(r.file)}" loading="lazy"></a>frame p50 ${r.frameP50 ?? '?'} ms${d}</td>`;
      }
      h += '</tr>';
    }
    h += '</table>';
  }
  return h + '\n';
}
