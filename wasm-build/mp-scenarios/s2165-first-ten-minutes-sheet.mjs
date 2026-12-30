// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2165 (OT3-2598): THE FIRST TEN MINUTES, a picture sheet. A MEASUREMENT: it SKIPS unless MEASURE_ON=1.
// s2145 has the dock, the creek, the shop and Balmora. This has what every new player sees before them and nobody has a
// picture of: the prison ship, the window where the face is chosen, the dock as one comes off the boat, the census office,
// its yard, the captain, the first street. A new character in creation a boot (the ship and the office are then as a new
// player finds them); the boots are s2145's (retail-sheet.mjs: our engine imitating retail, then high, mid, low).
//
//   MEASURE_ON=1 HARNESS_LANES=1 HARNESS_RETRY=0 HARNESS_RENDERER=webgpu [S2165_BOOTS=retail,high,low] [S2165_VIEWS=ship-bunk,office] \
//     SCENARIOS=s2165 ENGINE_TAG=... PEER_TAG=... bash ci/jenkins/run-harness.sh
//
// Out: harness-out/s2165/index.html, <boot>-<view>.png, index.json. About 14 minutes a boot at worst (an estimate).
// SEAMS: the walks are snapto:, the hatch is door:enter, the race window is opened by the ui: hook, the office door is PositionCell.
// The views keep more than 100 units from Socucius and 108 from where the dock guard stops, whose scripts open a creation
// window there. The captain and the street bring a tutorial box (within 300 units of him or his door): it is answered.
// FAILS: a setting that did not reach settings.cfg, a boot on another renderer than its column says, a sky that is not Clear, a view not reached or with a window over it, a frame that is no scene, a
// shader that did not compile, a WebGPU error or a shader the bake lacks. How it looks is for the eye.
//
// RETAIL DATA REQUIRED; a TEST_HOOKS engine. Run on 65b8c54f (2026-12-24): 24 of 24 pictures, high and low in 8.4 minutes.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RETAIL } from './_phase.mjs';
import { measuring } from './_measure.mjs';
import { answerBoxes, cellOf, chargenNameOwn, chargenPicks, closeWindows, leaveShip, uiModeOf } from './_dayone.mjs';
import { errMsg, faultLines } from './_abrun.mjs';
import { forceWeather, pinViewDistance, reachPose, settleScene, setupCamera } from './_fixedpose.mjs';
import { awaitSky, engineStamp } from './_webgpuab.mjs';
import { jump } from './_trib.mjs';
import { wgslMisses } from './_wgproof.mjs';
import { ARRIVE, AT, OFFICE, REC, ROUTES, SEYDA, SHIP } from './s1290-four-new-players-tutorial.mjs';
import { decodePng, detailShare, isRoom, sceneStats } from '../image-diff.mjs';
import { webgpuMode } from '../gpu-modes.mjs';
import { SERVER_RULES, SHADER_ERROR_RE } from '../look-ab.mjs';
import { CLEAR, settingsSections } from '../drawup.mjs';
import { HIDE_PAGE_NOTES, isScene } from '../webgpu-walk.mjs';
import { cfgProblems } from '../light-looks.mjs';
import { darkness, retailHook, sheetPlan } from '../retail-sheet.mjs';

const EYE = 118; // a standing eye above the floor, about
/** Stand at `from` and look at `to`. */
const look = (cell, from, to, what) => {
  const dx = to[0] - from[0], dy = to[1] - from[1], deg = 180 / Math.PI;
  return { cell, what, pose: { x: from[0], y: from[1], z: from[2], yaw: Math.round(Math.atan2(dx, dy) * deg * 10) / 10,
    pitch: Math.round(Math.atan2(from[2] + EYE - to[2], Math.hypot(dx, dy)) * deg * 10) / 10 } };
};
const level = (p) => [p[0], p[1], p[2] + EYE];
const ship = ROUTES.ship.pts;

const WAKE = [61, -135, -107]; // where the game puts a new player: Jiub's front
/** In the order a new player meets them. `window`: that creation window is the picture. */
export const VIEWS = {
  'ship-wake': { cell: SHIP, what: 'The prison ship, the first picture of the game (wherever the camera looks)' },
  'ship-bunk': look(SHIP, WAKE, [18, -65, -108 + 110], 'The hold: Jiub, close'),
  'ship-hold': look(SHIP, ship[2], level(ship[3]), 'The hold, along it'),
  race: { cell: SHIP, window: 'ChargenRace', what: 'The window where the face is chosen' },
  'ship-deck': look(SHIP, ship[9], level(ship[11]), 'The middle deck, back to the hatch'),
  hatch: look(SEYDA, ARRIVE.hatch, level(AT.dockGuard), 'Off the boat: the dock, the office behind it'),
  dock: look(SEYDA, ROUTES.toCustoms.pts[1], level(AT.customs), 'On the dock, before the office'),
  yard: look(SEYDA, ROUTES.toBarrel.pts[0], AT.barrel, 'The yard between the two halves of the office'),
  street: look(SEYDA, [ARRIVE.exitDoor[0], ARRIVE.exitDoor[1], ARRIVE.exitDoor[2]], [-12288, -69632, ARRIVE.exitDoor[2] + 60], 'Out of the last door: the first street'),
  // a player reported that there is no silt strider (25 December): a_siltstrider stands at -8800, -70531 and reaches past the platform
  strider: look(SEYDA, [-9600, -69700, 110], [-8800, -70531, 500], 'The silt strider and its platform, from the shore of the town'),
  'strider-deck': look(SEYDA, [-8600, -70110, 840], [-8800, -70531, 940], 'The silt strider, from the platform'),
  office: look(OFFICE, ROUTES.toSocucius.pts[0], [AT.socucius[0], AT.socucius[1], AT.socucius[2] + 100], 'The census office: Socucius Ergalla at his desk'),
  desk: look(OFFICE, [60, -100, 193], AT.papers, 'The desk, close (its papers appear once Socucius has finished)'),
  captain: look(OFFICE, ROUTES.toCaptain.pts[0], [AT.captain[0], AT.captain[1], AT.captain[2] + 100], 'Sellus Gravius, close'),
};

const list = (k, d) => (process.env[k] || d).split(',').map((s) => s.trim()).filter(Boolean);
export const plan = (boots = list('S2165_BOOTS', 'retail,high,mid,low'), views = list('S2165_VIEWS', Object.keys(VIEWS).join(','))) => {
  for (const v of views) if (!VIEWS[v]) throw new Error(`unknown view ${v} (${Object.keys(VIEWS).join(', ')})`);
  return { boots: sheetPlan({ boots }).boots, views: Object.keys(VIEWS).filter((v) => views.includes(v)) };
};
export const minutes = (p) => Math.ceil(p.boots.length * (2.5 + 2.5 + p.views.length * 0.7));

const OUT = join(dirname(dirname(fileURLToPath(import.meta.url))), 'harness-out', 's2165');
export const windowSize = '1280,720'; // the creation windows are clicked by their place in it (_dayone.mjs)
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 75 * 60_000; // a hang must not eat the evening; four boots are expected to take 30 to 40 min
export const serverRules = SERVER_RULES; // frozen clock: every boot has the hour a new character starts at

const READ_CFG = "(function(){try{var fs=(typeof FS!=='undefined')?FS:(window.Module&&Module.FS);return fs?fs.readFile('/settings.cfg',{encoding:'utf8'}):''}catch(e){return ''}})()";
const hourOf = async (c) => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"').catch(() => '{}')) || '{}').gameHour);
const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

const sheet = (shots, p, head) => `<!doctype html><meta charset="utf-8"><title>The first ten minutes</title>
<style>:root{color-scheme:light dark}body{font:15px system-ui,sans-serif;margin:16px}.r{display:grid;grid-template-columns:repeat(${p.boots.length},1fr);gap:8px}
figure{margin:0}img{width:100%;height:auto;display:block}figcaption{font-size:13px}</style><h1>The first ten minutes</h1><p>${esc(head)}</p>
${p.views.map((v) => `<h2>${esc(VIEWS[v].what)}</h2><div class="r">${p.boots.map((b) => {
    const s = shots[b.name]?.[v];
    return `<figure>${s ? `<a href="${s.file}"><img src="${s.file}" alt="${esc(`${b.title}: ${VIEWS[v].what}`)}"></a>` : '<p>no picture</p>'}<figcaption><b>${esc(b.title)}</b>${s ? `<br>brightness ${s.darkness.mean} of 255, nearly black ${s.darkness.dark}%` : ''}</figcaption></figure>`;
  }).join('')}</div>`).join('\n')}
`;

/** Nothing over the picture: the opening's boxes are answered, a creation window that came by itself is closed. */
async function bare(ctx, c) {
  for (let i = 0; i < 4; i++) {
    await answerBoxes(ctx, c);
    if ((await uiModeOf(c)) === 'none') {
      await ctx.sleep(1000); // the box fades, or the next one comes
      if ((await uiModeOf(c)) === 'none') return;
    }
    await closeWindows(ctx, c).catch(() => {});
  }
  throw new Error(`a window is over the picture (uiMode=${await uiModeOf(c)})`);
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1)'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const p = plan(), ours = webgpuMode(process.env.SMOKE_GL) ? 'webgpu' : 'webgl2';
  mkdirSync(OUT, { recursive: true });
  const failures = [], shots = {};
  ctx.log(`${p.boots.length} boots, ${p.views.length} views each, about ${minutes(p)} min; ours on ${ours}`);

  async function bootOnce(boot) {
    const fail = (m) => { failures.push(`${boot.name}: ${m}`); ctx.log(`  ${boot.name}: FAIL ${m}`); };
    const c = await ctx.launchClient(`first${boot.name}`, boot.query, { retail: true, newGame: true, joinTimeoutMs: 420_000,
      charId: 'c' + randomBytes(12).toString('hex'), renderer: boot.renderer ?? ours, newDocScript: boot.hook ? retailHook() : undefined });
    /** One failure costs its own picture, not the rest of the boot. */
    const step = async (what, fn) => { try { await fn(); return true; } catch (e) { fail(`${what}: ${errMsg(e)}`); return false; } };
    const keep = async (name) => {
      const file = `${boot.name}-${name}.png`;
      await c.screenshot(join(OUT, file));
      const img = decodePng(readFileSync(join(OUT, file))), stats = sceneStats(img), dark = darkness(img);
      const inside = VIEWS[name].cell !== SEYDA, share = inside ? detailShare(img) : null; // the ship's hold is dark and brown: too few colours for isScene
      if (!(inside ? isRoom(stats, share) : isScene(stats))) fail(`${name}: not a rendered scene (${stats.colours} colours, brightness ${stats.meanLum}, one colour holds ${stats.fineDominant}${inside ? `, detail in ${share} of the tiles` : ''})`);
      (shots[boot.name] ??= {})[name] = { file, darkness: dark, hour: await hourOf(c) };
      ctx.log(`VIEW ${name} [${boot.name}]: brightness ${dark.mean}, nearly black ${dark.dark}%, hour ${shots[boot.name][name].hour} -> ${file}`);
    };
    const views = async (names, rec) => {
      for (const name of names) {
        if (!p.views.includes(name)) continue;
        try {
          await bare(ctx, c);
          await reachPose(ctx, c, VIEWS[name].pose, { snap: true, rec });
          await settleScene(ctx, c, { minS: 5, quietS: 3, capS: 45 });
          await bare(ctx, c);
          const cell = await cellOf(c);
          if (cell.toLowerCase() !== VIEWS[name].cell.toLowerCase()) throw new Error(`in "${cell}"`);
          await keep(name);
        } catch (e) { fail(`${name}: ${errMsg(e)}`); }
      }
    };
    try {
      for (const m of cfgProblems(boot, settingsSections(await c.eval(READ_CFG).catch(() => '')))) fail(m);
      const want = boot.renderer ?? ours, got = c.renderer?.chosen ?? 'unknown';
      if (got !== want) throw new Error(`asked for ${want} and ran ${got}: its pictures would stand in the wrong column`);
      await step('the name', () => chargenNameOwn(ctx, c, 'Liria')); // Jiub asks about 5 s in, so before any picture
      await c.dismissTour(5_000).catch(() => {});
      await c.eval(HIDE_PAGE_NOTES).catch(() => {});
      if (p.views.includes('ship-wake')) await step('ship-wake', async () => {
        await settleScene(ctx, c, { minS: 5, quietS: 3, capS: 45 });
        await bare(ctx, c);
        await keep('ship-wake'); // nobody has moved yet
      });
      await step('the camera', async () => {
        await setupCamera(ctx, c, REC.jiub);
        const pin = await pinViewDistance(ctx, c, { to: 'max' });
        if (!pin.ok) fail(pin.problem);
      });
      await views(['ship-bunk', 'ship-hold'], REC.jiub);
      if (p.views.includes('race')) await step('race', async () => {
        await bare(ctx, c);
        await c.cmd('ui:ChargenRace');
        await c.waitFor('window.omw.state.uiMode === "ChargenRace"', 20_000, 'the race window');
        await ctx.sleep(4000); // the head is loaded and drawn
        await answerBoxes(ctx, c); // the guard's box can come up over the window
        await keep('race');
      });
      await step('the creation windows', () => chargenPicks(ctx, c, 0));
      await closeWindows(ctx, c).catch(() => {});
      await views(['ship-deck'], REC.jiub);
      const ashore = await step('leaving the ship', () => leaveShip(ctx, c));
      if (ashore) {
        await step('the sky', async () => {
          await bare(ctx, c);
          if (!(await forceWeather(ctx, c, ['Bitter Coast Region'], CLEAR)).length) throw new Error('Clear not filed');
          const sky = await awaitSky(ctx, c, CLEAR, { timeoutS: 180 });
          if (sky.mirror && !sky.arrived) throw new Error(`not Clear after ${sky.waitedS} s: ${sky.reason}`);
        });
        await views(['hatch', 'dock', 'yard', 'street', 'strider', 'strider-deck'], 'fargoth');
      }
      const [x, y, z] = ARRIVE.customs;
      if (await step('into the office', () => jump(ctx, c, ashore ? 'fargoth' : REC.jiub, OFFICE, { x, y, z }, 'the walk there is s1290\'s')))
        await views(['office', 'desk', 'captain'], REC.captain);
      for (const l of [...new Set(c.logMatches(SHADER_ERROR_RE).map((x) => x.trim()))].slice(0, 3)) fail(`a shader that did not compile: ${l.slice(0, 200)}`);
      if (c.renderer?.chosen === 'webgpu') {
        for (const l of faultLines(c)) fail(l);
        for (const l of [...new Set(wgslMisses(c).map((x) => x.trim()))].slice(0, 5)) fail(`a shader the bake lacks: ${l.slice(0, 200)}`);
      }
    } finally { await c.close?.(); }
  }

  for (const boot of p.boots) {
    ctx.log(`BOOT ${boot.name} (${boot.query})`);
    try { await bootOnce(boot); } catch (e) { failures.push(`${boot.name}: ${errMsg(e)}`); ctx.log(`  ${boot.name}: FAIL ${errMsg(e)}`); }
    // after every boot, so a run that is cut short leaves what it has
    const engine = engineStamp(), when = new Date().toISOString();
    writeFileSync(join(OUT, 'index.html'), sheet(shots, p, `The left column is our engine imitating retail, not the original program. Clear sky. Engine ${engine ?? '?'}, ${when}`));
    writeFileSync(join(OUT, 'index.json'), JSON.stringify({ engine, when, shots, failures }, null, 1) + '\n');
  }
  ctx.log(`the sheet: ${join(OUT, 'index.html')}`);
  const hours = [...new Set(Object.values(shots).flatMap((v) => Object.values(v)).map((s) => Math.round(s.hour * 4) / 4))];
  if (hours.length > 1) ctx.log(`NOTE: the pictures have ${hours.length} hours: ${hours.join(', ')}`);
  assert.equal(failures.length, 0, failures.slice(0, 20).join('; '));
}
