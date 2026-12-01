// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s871 (OT3-99): NAMEPLATES WITH A FACTION TITLE, A TOGGLE THAT PERSISTS, AND THEIR FRAME COST.
// nameplates.lua draws a plate over each other player in range (name, then the highest faction
// rank title global.lua resolves from core.factions); the page's Settings toggle stores the
// choice in localStorage and sends plates:on|off. titles.test.ts and the Lua runner prove the
// pieces; this proves them in an engine. player.lua times plates.update every frame and mirrors,
// once a second, platesOn / platesShown / platesSelected / platesTexts / platesCostMs.
//   1. TITLE. B joins the Fighters Guild (the faction: hook, what PCJoinFaction does) and stands
//      300 u in front of A, A facing B. A's plates show B's name with a Fighters Guild rank
//      title (one of the guild's ten rank names) on the line under it.
//   2. TOGGLE. A opens Social > Settings and clicks the nameplates button: platesOn false, no
//      plate shown, localStorage opentes3.plates = "0".
//   3. PERSISTS. A's page is reloaded (same browser profile): after the rejoin the engine is told
//      plates:off at boot (platesOn false, nothing shown) and the button offers "Show". A click
//      turns them back on and B's plate is back.
//   4. FRAME COST WITH 20 IN VIEW. 19 protocol bots (bots/soak.ts --attach, cluster layout round
//      the cell centre) join A's cell; A stands south of the cluster facing north. With 15+
//      players selected (in range: the update's work is per selected plate), the plates' own
//      mean cost per frame stays under COST_MS; the page's frame rate with plates on and off is
//      logged beside it. "No measurable cost" is judged on the cost the plates add, not on the
//      fps of a SwiftShader/loaded harness client, which swings more than any plate could.
//   5. (OT3-1040) THE WORK, TIMING-FREE, AND A LOAD FLOOR FOR THE TIMING. s871 failed its first
//      try in the 88b3e8a1 sweep (2 lanes) at 1.488 ms a frame (1.116 per 15 plates) with the
//      client at 18.6 fps with plates OFF; idle-box runs of the same plates (01d9ab99, c2ab0bde,
//      871d1e5d) were 0.80-0.93 ms at 23-26 fps. The cost is wall-clock time of one Lua call on
//      the page's main thread, so a starved client inflates it. Two checks now:
//      * timing-free, always judged: the plates mirror the work behind the cost
//        (platesBoxesPerFrame: plate boxes measured, only when a text changes; old code measured
//        every drawn plate every frame), which must stay under BOXES_PER_FRAME;
//      * the ms budget is judged when the client renders at least S871_REALTIME_FPS (20) frames
//        a second with plates OFF (the machine, not the plates); below it the cost is REPORTED,
//        NOT JUDGED (as s171 does with REALTIME_FPS), unless it is HARD_FACTOR times the budget,
//        which no load explains.
// RETAIL DATA + an engine baked with TEST_HOOKS=1 from a tree with this commit's player.lua and
// nameplates.lua (the plates mirror). WRITTEN WITHOUT A HARNESS RUN.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { poseOf } from './_journey.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const NPX = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const BOTS = 19;
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
export const serverRules = `
[server]
maxPlayers = 64
[content]
enforce = "off"
[limits]
maxConnsPerIp = 128
loginPerMinPerIp = 100000
maxVisiblePlayers = 0
`;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const STEP = 30_000;
const FACTION = 'fighters guild';
const RANKS = ['associate', 'apprentice', 'journeyman', 'swordsman', 'protector', 'defender', 'warder', 'guardian', 'champion', 'master'];
const SEYDA = '-2,-9';
const CENTRE = { x: -2 * 8192 + 4096, y: -9 * 8192 + 4096 }; // the soak cluster's centre
export const COST_MS = 1.0; // the plates' mean ms per frame with 15+ in range (a 60 fps frame is 16.7)
// OT3-1040: the client's frame rate with plates OFF below which the ms budget is reported, not
// judged (an idle box renders this crowd at 22-26 fps on the Arc; 88b3e8a1's 2 lanes gave 18.6).
export const REALTIME_FPS = Number(process.env.S871_REALTIME_FPS ?? 20);
export const HARD_FACTOR = 3; // a cost this many times the budget fails at any frame rate
export const BOXES_PER_FRAME = 1; // plate boxes measured a frame (texts are steady in the crowd)

/**
 * OT3-1040: judge the crowd measurement. samples: [{cost, sel, shown, boxes, shows}] (one a
 * second, from the plates mirror); fpsOff: the page's frame rate with plates off.
 * -> { mean, worst, sel, per15, boxes, realtime, fails: string[], note: string | null }
 */
export function judgePlates(samples, fpsOff, floor = REALTIME_FPS) {
  const avg = (f) => samples.reduce((s, x) => s + f(x), 0) / samples.length;
  const mean = avg((x) => x.cost);
  const worst = Math.max(...samples.map((x) => x.cost));
  const sel = avg((x) => x.sel);
  // The budget is for 15 plates; judge per plate so a crowd of 19 in range is not held to 15's cost.
  const per15 = (mean * 15) / sel;
  const fails = [];
  let note = null;
  if (!samples.every((x) => x.sel >= 15)) fails.push(`fewer than 15 players were in plate range during the measurement: ${JSON.stringify(samples)}`);
  const boxes = avg((x) => x.boxes);
  if (!samples.every((x) => Number.isFinite(x.boxes))) fails.push('the engine does not mirror platesBoxesPerFrame (an engine baked without OT3-1040)');
  else if (boxes >= BOXES_PER_FRAME) fails.push(`nameplates measure ${boxes.toFixed(2)} plate boxes a frame with steady texts (limit ${BOXES_PER_FRAME}: a box is measured when a text changes, not every frame)`);
  const realtime = Number.isFinite(fpsOff) && fpsOff >= floor;
  const costLine = `nameplates cost ${mean.toFixed(3)} ms a frame with ${sel.toFixed(1)} in range, ${per15.toFixed(3)} ms per 15 plates (budget ${COST_MS})`;
  if (per15 >= COST_MS) {
    if (realtime || per15 >= COST_MS * HARD_FACTOR) fails.push(costLine);
    else note = `NOT JUDGED here: ${costLine}, but the client rendered ${Number(fpsOff).toFixed(1)} fps with plates off (< ${floor}): the box is loaded and the wall-clock timing is inflated`;
  }
  return { mean, worst, sel, per15, boxes, realtime, fails, note };
}

const texts = async (c) => JSON.parse(String(await c.eval("window.omw.state.platesTexts||'[]'")) || '[]');
const fpsOf = (c) => c.evalAsync('new Promise(function(r){var n=0,t0=performance.now();function f(){n++; if(performance.now()-t0<3000) requestAnimationFrame(f); else r(n/((performance.now()-t0)/1000));} requestAnimationFrame(f);})');
async function openSettings(c) {
  await c.eval("window.omw.send('openui:social')");
  await c.waitFor("document.getElementById('omw-social').classList.contains('show')", STEP, 'the social panel opened');
  await c.eval(`(function(){ var t = document.querySelector('#omw-social [data-t="settings"]'); if (t) t.click(); return !!t; })()`);
  await c.waitFor(`document.querySelector('#omw-social [data-t="plates-toggle"]') !== null`, STEP, 'Settings shows the nameplates button');
}
async function clickToggle(c) {
  await openSettings(c);
  // The label the button OFFERED before the click (what the player read), then what it says after.
  // s871 on 468af73c read only the label after the click ("Hide nameplates" once turned back on)
  // and failed a persistence that had held: platesOn was false after the reload.
  const label = JSON.parse(String(await c.eval(`(function(){ var b = document.querySelector('#omw-social [data-t="plates-toggle"]'); var before = b.textContent; b.click(); return JSON.stringify({ before: before, after: b.textContent }); })()`)));
  // Close the panel the way it was opened (openui:social toggles it, index.html openSocial/closeSocial).
  // An open panel holds the engine in an interface mode, which the server counts as BUSY, and a busy
  // player cannot be challenged to a duel: s873 on 468af73c never got pvp.duel_start because the
  // Escape this used to press did not close the panel.
  await c.eval("window.omw.send('openui:social')");
  await c.waitFor("!document.getElementById('omw-social').classList.contains('show') && String(window.omw.state.uiMode||'none') === 'none'", STEP, `${c.name}: the social panel closed and the engine left its window`);
  return label;
}
/** A faces `p` from where it stands. */
const face = (c, p) => c.cmd(`face:${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z + 100)}`);

export default async function run(ctx) {
  const [a, b] = await Promise.all([ctx.launchClient('s871a', '', BOOT), ctx.launchClient('s871b', '', BOOT)]);
  for (const c of [a, b]) await c.waitFor('window.omw.state.state === "Joined"', 300_000, `${c.name} joined`);
  const idB = String(await b.eval('window.omw.state.playerId'));
  await a.waitFor(`JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(idB)}] !== undefined`, STEP, 'A puppets B');

  // 1. Title.
  await b.cmd(`faction:${FACTION}:1`);
  const pa = await poseOf(a);
  const spot = { x: Math.round(pa.x + 300), y: Math.round(pa.y), z: Math.round(pa.z + 8) };
  await b.cmd(`snapto:${spot.x},${spot.y},${spot.z}`);
  await ctx.sleep(4_000);
  await face(a, await poseOf(b));
  const bName = String(await b.eval('window.omw.state.selfName||""')) || 's871b';
  const plateOfB = `(JSON.parse(window.omw.state.platesTexts||'[]')).find(function(t){ return t.toLowerCase().indexOf(${JSON.stringify('s871b')}) === 0; })`;
  await a.waitFor(`(function(){ var t = ${plateOfB}; return !!t && t.split('\\n').length >= 2; })()`, 60_000, "A's plate over B carries a second line (the title)")
    .catch(async (e) => { throw new Error(`${e.message}\nA platesOn=${await a.eval('window.omw.state.platesOn')} shown=${await a.eval('window.omw.state.platesShown')} texts=${JSON.stringify(await texts(a))}`); });
  const plate = String(await a.eval(plateOfB));
  const lines = plate.split('\n');
  ctx.log(`B (${bName}) plate on A: ${JSON.stringify(plate)}`);
  assert.ok(lines.slice(1).some((l) => RANKS.includes(l.trim().toLowerCase())), `B's plate has no Fighters Guild rank title: ${JSON.stringify(lines)}`);

  // 2. Toggle off from the page.
  const pressed = await clickToggle(a);
  ctx.log(`clicked "${pressed.before}" -> "${pressed.after}"`);
  assert.match(pressed.before, /hide/i, `with plates on the button should offer to hide them, said "${pressed.before}"`);
  await a.waitFor("window.omw.state.platesOn === 'false' && window.omw.state.platesShown === '0'", 15_000, 'the engine hid every plate');
  assert.equal(await a.eval("localStorage.getItem('opentes3.plates')"), '0', 'the choice was not stored');

  // 3. It persists across a reload.
  await a.reload();
  await a.waitFor('window.omw.state.state === "Joined"', 300_000, 'A rejoined after the reload');
  await ctx.sleep(8_000); // the boot re-sends plates:<saved> once the character exists
  await a.waitFor("window.omw.state.platesOn === 'false'", 60_000, 'after the reload the engine is told plates:off')
    .catch(async (e) => { throw new Error(`${e.message} (platesOn=${await a.eval('window.omw.state.platesOn')}, stored=${await a.eval("localStorage.getItem('opentes3.plates')")})`); });
  assert.equal(String(await a.eval('window.omw.state.platesShown')), '0', 'plates are drawn after the reload although the player hid them');
  await face(a, await poseOf(b));
  const back = await clickToggle(a);
  assert.match(back.before, /show/i, `after the reload the button should offer to show the plates, said "${back.before}"`);
  assert.match(back.after, /hide/i, `after turning them back on the button should offer to hide them, said "${back.after}"`);
  await a.waitFor(`window.omw.state.platesOn === 'true' && !!${plateOfB}`, 30_000, "B's plate is back after turning them on");

  // 4. Frame cost with 20 players in view.
  await a.cmd(`snapto:${CENTRE.x},${CENTRE.y - 800},1200`);
  await ctx.sleep(4_000);
  await b.cmd(`snapto:${CENTRE.x + 200},${CENTRE.y - 1800},1200`);
  const soak = spawn(NPX, ['tsx', 'bots/soak.ts', '--attach', String(ctx.serverPort), '--onecell', '--cellkey', SEYDA,
    '--layout', 'cluster', '--bots', String(BOTS), '--minutes', '3', '--prefix', 's871_'],
    { cwd: join(ROOT, 'server'), stdio: ['ignore', 'pipe', 'pipe'] });
  const out = [];
  soak.stdout.on('data', (d) => out.push(String(d)));
  soak.stderr.on('data', (d) => out.push(String(d)));
  try {
    await a.waitFor(`Object.keys(JSON.parse(window.omw.state.puppets||"{}")).length >= ${BOTS}`, 120_000, `A puppets the crowd (${BOTS}+ players)`)
      .catch((e) => { throw new Error(`${e.message}\nsoak: ${out.join('').slice(-1500)}`); });
    await face(a, { x: CENTRE.x, y: CENTRE.y, z: 0 });
    await a.waitFor('Number(window.omw.state.platesSelected||0) >= 15', 60_000, '15+ players in plate range');
    const samples = [];
    for (let i = 0; i < 10; i++) {
      await ctx.sleep(1_100);
      samples.push({ cost: Number(await a.eval('window.omw.state.platesCostMs')), sel: Number(await a.eval('window.omw.state.platesSelected')), shown: Number(await a.eval('window.omw.state.platesShown')),
        boxes: Number(await a.eval("window.omw.state.platesBoxesPerFrame ?? 'NaN'")), shows: Number(await a.eval("window.omw.state.platesShowsPerFrame ?? 'NaN'")) });
    }
    const fpsOn = await fpsOf(a);
    await a.cmd('plates:off');
    await ctx.sleep(2_000);
    const fpsOff = await fpsOf(a);
    await a.cmd('plates:on');
    const j = judgePlates(samples, fpsOff);
    ctx.log(`plates with the crowd: ${JSON.stringify(samples)}`);
    ctx.log(`RESULT: plates cost mean ${j.mean.toFixed(3)} ms/frame (worst second ${j.worst.toFixed(3)}) over ${Math.min(...samples.map((x) => x.sel))}-${Math.max(...samples.map((x) => x.sel))} selected; ${j.boxes.toFixed(2)} boxes/frame; page fps on ${fpsOn.toFixed(1)}, off ${fpsOff.toFixed(1)} (${j.realtime ? 'judged' : `< ${REALTIME_FPS}: ms budget reported only`})`);
    if (j.note) ctx.log(j.note);
    assert.deepEqual(j.fails, [], j.fails.join('; '));
  } finally {
    soak.kill('SIGTERM');
  }
  ctx.log('PASS: a faction title on the plate, a toggle that survives a reload, and a small frame cost with a crowd');
}
