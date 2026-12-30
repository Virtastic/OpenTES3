// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// The plan of s2145, "retail against ours": one pose, four boots. Pure: the browser half is
// mp-scenarios/s2145-retail-sheet.mjs, the test server/test/retailsheet.test.ts.
//
// The left picture is OUR ENGINE IMITATING RETAIL, not the original program: retail's data, weather table and light sum,
// with everything we added switched off. The sheet says so above every row.
import { HOURS, placeNamed } from './drawup.mjs';
import { SPOTS, VIEWS as LOOK_VIEWS } from './look-ab.mjs';

const at = (place, pitch) => { const p = placeNamed(place); return { region: p.region, pose: { ...p.spot, yaw: p.yaw, pitch: pitch ?? p.pitch } }; };
const tree = LOOK_VIEWS['bc-tree'];

/** Noon, Clear, and one room: in the order they are shot. */
export const HOUR = HOURS.noon;
export const VIEWS = {
  street: { ...at('seyda-street'), what: 'Seyda Neen, east down the street', look: 'The shaded side of walls and banks: how dark, and is anything black.' },
  crowns: { region: 'Bitter Coast Region', pose: { ...SPOTS[tree.spot], yaw: tree.yaw, pitch: tree.pitch }, what: 'Bitter Coast trees at 28 m', look: 'Dark green leaves with gaps between them, no black lumps.' },
  water: { ...at('seyda-docks'), what: 'Seyda Neen, along the pier', look: 'The water near the posts and far out: colour, what it mirrors, where it meets the shore.' },
  town: { ...at('balmora-street'), what: 'Balmora, down the street', look: 'People and walls in the shade; how far one sees.' },
  room: { interior: { cell: "Seyda Neen, Arrille's Tradehouse", outsideCell: '-2,-9', outside: { x: -12415, y: -70046, z: 427 } }, yaw: -176.6, pitch: 8,
    what: "Arrille's Tradehouse, Arrille behind his counter", look: 'His face, the corners, the light of the candles.' },
};

/** What the page writes for everyone and has no switch for: put in its place by retailHook. [section, key, value]. */
export const RETAIL_SETTINGS = [
  ['Water', 'shader', 'false'],                          // the animated water texture, see-through, no mirror
  ['Shaders', 'force per pixel lighting', 'false'],      // light at the corners of a triangle, as fixed function did
  ['Shaders', 'classic falloff', 'true'],                // the lamps' own 1 / (3 d / r)
  ['Shaders', 'match sunlight to sun', 'false'],
  ['Shaders', 'apply lighting to environment maps', 'false'],
  ['Shaders', 'minimum interior brightness', '0.0'],     // rooms as dark as their record says
  ['Fog', 'radial fog', 'false'],                        // fog by depth, not by distance
  ['Terrain', 'object paging active grid', 'false'],     // every object picks its own eight lamps
  ['General', 'anisotropy', '0'],
];

const RETAIL = '&tier=high&renderer=webgl2&vd=7168&dt=0&modernfog=0&volfog=0&noshadow=1&gamma=1'
  + '&ppchain=adjustments&hdr=0&postaa=0&contact=0&cloudshade=0&maxlights=8&clamplight=1&gennormals=0&nomaps=1&pbr=0&nosoft=1'
  + '&skin=0&lampamb=0&lampshadow=0&roomshape=0&shadeshape=0&skycurve=0&dullrock=0&agediron=0&farflame=0&lavalight=0&softdark=0&cleanhair=0&peoplecap=0&moonlight=0&moonsoft=0&suncap=0&snowsoft=0&lampcolour=0&flameglow=0&flamebreath=0&daycolour=0&wxlight=0&stars=0&starlite=0&seastate=0&ripplebody=0&whitewater=0&fallfoam=0&fallripple=0&fallspeed=0&shore=0&bodysplash=0&wakefoam=0&caustics=0&foam=0&uwcolor=0&wind=0&grasstint=0&plume=0&plumewind=0&snugshadow=0&ownshadow=0&shelter=0&dryroof=0&farpose=0&swapease=0&calmleaves=0&calmflash=0&ashnight=0&fulldust=0&steamfade=0&eventrail=0&ashstream=0&evenlight=0&grit=0&splash=0&rainlamps=0&farrain=0&windowlight=0&distland=0&dither=0&meshalpha=0&smaa=0&grain=0&softrim=0&relief=0&meshsmooth=0&meshflat=0&meshround=0&weaponclose=0&ghosts=0&watercull=0'
  + '&waterhue=0&treeshade=0&wetshade=0&grainfar=0&todease=0&blizzard=0&farlamps=0&smallfar=0&farleave=0&farhills=0&watercut=0&refrdist=0&smoothmap=0&legturn=0&bodyslope=0&onename=0';

/** One client each, left to right. `cfg`: settings lines it must have written ("Section/key" -> value). */
export const BOOTS = [
  { name: 'retail', title: 'Our engine imitating retail (not the original program)', renderer: 'webgl2', query: RETAIL, hook: true,
    cfg: { ...Object.fromEntries(RETAIL_SETTINGS.filter(([s]) => s !== 'General').map(([s, k, v]) => [`${s}/${k}`, v])),
      'Shadows/enable shadows': 'false', 'Camera/viewing distance': '7168.0', 'Terrain/distant terrain': 'false', 'Fog/use distant fog': 'false',
      'Video/gamma': '1', 'Post Processing/chain': 'adjustments', 'Shaders/max lights': '8', 'Shaders/clamp lighting': 'true' } },
  { name: 'high', title: 'Ours, high', query: '&tier=high', cfg: { 'Shadows/enable shadows': 'true', 'Water/shader': 'true', 'Camera/viewing distance': '24576.0' } },
  { name: 'mid', title: 'Ours, mid', query: '&tier=mid', cfg: { 'Shadows/enable shadows': 'true', 'Water/shader': 'true', 'Camera/viewing distance': '12288.0' } },
  { name: 'low', title: 'Ours, low', query: '&tier=low', cfg: { 'Shadows/enable shadows': 'true', 'Water/shader': 'true', 'Camera/viewing distance': '8192.0' } },
];

/** What the left side still does not do as the original did. On the sheet, so nobody takes it for a photograph of it. */
export const NOT_RETAIL = [
  'It is our engine with retail\'s data files, weather table and light sum, drawn by WebGL2; the original is a Direct3D 8 program from 2002.',
  'Retail\'s water had a mirror on cards with pixel shaders; the left side shows its plain water, the look of the option switched off.',
  'Sky, clouds, animation and mesh repairs are our engine\'s. Leaves are blended as in retail (?meshalpha=0).',
  'No brightness is added on the left (gamma 1); ours draws with 1.2.',
];

/** Runs before the page's own scripts: the settings above follow the page's own switches (StreamFS.engineOpts) into settings.cfg. */
export const retailHook = (settings = RETAIL_SETTINGS) => `(function(S){var v;Object.defineProperty(window,'StreamFS',{configurable:true,enumerable:true,get:function(){return v;},`
  + `set:function(x){v=x;if(x&&typeof x.engineOpts==='function'){var f=x.engineOpts;x.engineOpts=function(q){return f.call(x,q).concat(S);};}}});})(${JSON.stringify(settings)});`;

/** The boots asked for (all by default); the views in order. Throws on an unknown one. */
export function sheetPlan({ boots = [], views = [] } = {}) {
  for (const b of boots) if (!BOOTS.some((x) => x.name === b)) throw new Error(`unknown boot ${b} (${BOOTS.map((x) => x.name).join(', ')})`);
  for (const v of views) if (!VIEWS[v]) throw new Error(`unknown view ${v} (${Object.keys(VIEWS).join(', ')})`);
  return { boots: BOOTS.filter((b) => !boots.length || boots.includes(b.name)), views: Object.keys(VIEWS).filter((v) => !views.length || views.includes(v)) };
}

/** Minutes, an estimate: a boot 2.5 (s988: two boots and six pictures in 4), the clock and a Clear sky 2, a view 0.9. */
export const sheetMinutes = (plan) => Math.ceil(plan.boots.length * (2.5 + 2 + plan.views.length * 0.9));

/**
 * How dark a picture is, the HUD's strip left out: mean brightness (0..255), and the share of the picture that is black
 * (under 8) and nearly black (under 16).
 */
export function darkness(img, { hud = 0.2 } = {}) {
  const ch = img.data.length / (img.width * img.height), rows = Math.floor(img.height * (1 - hud));
  let sum = 0, black = 0, dark = 0;
  const n = rows * img.width;
  for (let i = 0; i < n; i++) {
    const o = i * ch, l = 0.2126 * img.data[o] + 0.7152 * img.data[o + 1] + 0.0722 * img.data[o + 2];
    sum += l;
    if (l < 8) black++;
    if (l < 16) dark++;
  }
  return { mean: Math.round(sum / n * 10) / 10, black: Math.round(black / n * 1000) / 10, dark: Math.round(dark / n * 1000) / 10 };
}

const median = (l) => (l.length ? Math.round(l.sort((a, b) => a - b)[l.length >> 1]) : null);
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * OT3-2521: a map drawn through the haze is nearly white. The five views of 2026-12-22: 30 to 33 on the left side and on low, 135
 * to 224 on mid and high; indoors 0.
 */
export const MAP_LIGHT_MAX = 80;

/** Median brightness (0..255) of the minimap in the corner of a picture. The HUD's sizes are pixels: a window of 1920x1080. */
export function minimapLight(img, { far = 75, near = 15 } = {}) {
  const ch = img.data.length / (img.width * img.height), l = [];
  for (let y = img.height - far; y < img.height - near; y++)
    for (let x = img.width - far; x < img.width - near; x++) {
      const o = (y * img.width + x) * ch;
      l.push(luma(img.data[o], img.data[o + 1], img.data[o + 2]));
    }
  return median(l);
}

/** The same of a cell's picture on the world map (GlobalMap::getTile: 16 bits a pixel, the first says painted); null: not painted. */
export function tileLight(base64) {
  const b = Buffer.from(String(base64 ?? ''), 'base64'), l = [];
  for (let i = 0; i + 1 < b.length; i += 2) {
    const v = b.readUInt16BE(i);
    if (v & 0x8000) l.push(luma(...[10, 5, 0].map((s) => ((v >> s) & 31) * 255 / 31)));
  }
  return median(l);
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** The page to show. shots[boot][view] = { file, renderer, darkness, frame }. */
export function retailSheet(shots, { boots = BOOTS, views = Object.keys(VIEWS), engine = '', when = '' } = {}) {
  const cell = (b, v) => {
    const s = shots[b.name]?.[v];
    const img = s?.file ? `<a href="${esc(s.file)}"><img src="${esc(s.file)}" alt="${esc(`${b.title}: ${VIEWS[v].what}`)}"></a>` : '<p>no picture</p>';
    const d = s?.darkness;
    return `<figure>${img}<figcaption><b>${esc(b.title)}</b>${d ? `<br>brightness ${d.mean} of 255, nearly black ${d.dark}% of the picture, black ${d.black}%` : ''}${s?.renderer ? `<br>${esc(s.renderer)}` : ''}</figcaption></figure>`;
  };
  return `<!doctype html><meta charset="utf-8"><title>Retail against ours</title>
<style>:root{color-scheme:light dark}body{font:15px system-ui,sans-serif;margin:16px;background:Canvas;color:CanvasText}
.r{display:grid;grid-template-columns:repeat(${boots.length},1fr);gap:8px}figure{margin:0}img{width:100%;height:auto;display:block}figcaption{font-size:13px}small{font-weight:normal;opacity:.75}</style>
<h1>Retail against ours</h1>
<p><b>The left column is our engine imitating retail. It is not a picture of the original program.</b></p>
<ul>${NOT_RETAIL.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
<p>Everything outdoors at ${HOUR}:00 under a Clear sky. ${esc([engine && `Engine ${engine}`, when].filter(Boolean).join(', '))}</p>
${views.map((v) => `<h2>${esc(VIEWS[v].what)}</h2><p>${esc(VIEWS[v].look)}</p><div class="r">${boots.map((b) => cell(b, v)).join('')}</div>`).join('\n')}
`;
}
