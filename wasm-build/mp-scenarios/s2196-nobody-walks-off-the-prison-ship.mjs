// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2196: NOBODY WALKS OFF THE PRISON SHIP WHILE THEY ARE BEING MADE (finding 1587, OT3-2789), with script classes ON.
// 22 invisible walls (CharGenCollision - extra, script CharGenDisable) stand round the deck and the plank until creation is over. The simulator runs
// that script before it has the class table, with creation over, takes the walls away, and the server filed that for everybody.
//   1. A fresh world. A new character (--new-game, nothing chosen) comes up through the hatch. The server took no wall away on the simulator's word
//      (15871), the world's record names none of the walls, and they stand on the page (15872).
//      Two ways lead there, and the log says which: the simulator never said it (since 92c7878f7, finding 1412, it runs no script of a cell before it has
//      joined, and with that has the class table, engine.cpp awaitsRecord; so it was on 65b8c54f, 0 reports), or it said so and the server dropped it
//      (a first join that takes more than a minute, awaitedrecord.hpp sUnaskedLimit; server test shipwalls1587). 15871 is red when one wall was TAKEN.
//   2. They walk, for real, off both sides of the plank and over the edge of the deck: they stay aboard (15873).
//   3. The way the game means: down the plank to the guard on the dock, who asks for the race (15874).
//   4. The server goes down; the 22 walls are written into the world's record as gone, as the live world may have them; it comes back. Another
//      new character: the rows are taken out, the walls stand, the same walks end aboard (15875).
//   5. THE CONTROL, last: the walls are switched off on this page alone and the same walks are walked again. A walk that ends aboard then as well
//      proves nothing about the walls and is not counted; when none ends in the water, 15873 and 15875 are NOT JUDGED and the finding is less severe
//      than written.
// The walks are straight lines, chosen by a calculation with the collision shapes of the ship, the plank and the walls: with the walls each stops
// at one, without them each ends in the water. The rails and the hull hold everywhere else that was tried.
// SEAMS (logged): EnablePlayerControls below deck (the guard's talk is not waited for), door:enter for the hatch, Player->Position to the start
// of each walk, face:, the rows of step 4, Disable for step 5. No walk is helped: walk: holds the forward control.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the starts are free of people; the dock's guard comes to the end of the plank by himself.
// RETAIL DATA + managed peer + phase tables + TEST_HOOKS; server with "CL (OT3-2789)". One client at a time, two boots, about 8 minutes. Unrun at
// commit. Pinned to the retail master by server/test/s2196plan.test.ts.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { cellOf, poseOf } from './_journey.mjs';
import { RETAIL, SCRIPT_CLASSES_RULES, STEP, peerLines, scriptClassesEnv, srvEvents, waitClasses } from './_phase.mjs';
import { runLine, seam } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 18 * 60_000;

export const CLAIMS = {
  15871: "the simulator takes no wall away: it never says they are gone, or the server drops it",
  15872: "the walls stand for a new character, and the world's record names none of them",
  15873: 'a new character cannot walk off the plank or the deck',
  15874: 'down the plank the guard asks for the race',
  15875: 'a world that had the walls filed as gone gives them back',
};
export const WALL = 'chargencollision - extra', SCRIPT = 'chargendisable';
/** The 22 outdoor walls by cell: index in Morrowind.esm, which is content file 1 in a reference's key. */
export const WALLS = {
  '-1,-9': [445155, 445156, 445157, 445158, 445159, 445160, 484252, 484253, 484480],
  '-2,-9': [445161, 445162, 445163, 445164, 445168, 484254, 484255, 484256, 484257],
  '-2,-10': [445165, 445166, 445167, 484258],
};
export const KEYS = Object.values(WALLS).flat().map((n) => `c:${n}:1`);
const ANCHOR = 'chargen customs door'; // the line's own reference: the office's door on the dock, in -2,-9
/** `from`: where the walk starts, on the wood; `deg`: the heading, 0 = north, 90 = east; `wall`: the one that has to stop it. */
export const WALKS = [
  { name: 'off the plank to the north', from: [-8693, -73234, 153], deg: 15, wall: 484256 },
  { name: 'off the plank to the south', from: [-8693, -73234, 153], deg: 210, wall: 484255 },
  { name: 'off the upper end of the plank to the south-west', from: [-8590, -73295, 185], deg: 225, wall: 484255 },
  { name: 'over the edge of the deck to the east', from: [-8482, -73627, 230], deg: 90, wall: 445168 },
];
export const WALK_MS = 5_000;
export const PLANK_TOP = [-8590, -73295, 185], DOCK_GUARD = [-8914, -73093, 126];
/** Under this the body is in the water: the dock is at 126, the plank ends at about 100, the sea is at 0. */
export const WET = 60;

/** Where a walk ended: 'off', 'aboard', or 'nowhere' (the body never moved: nothing was tried). */
export function ended({ from, to, low }) {
  if (low < WET) return 'off';
  return Math.hypot(to.x - from.x, to.y - from.y) < 15 ? 'nowhere' : 'aboard';
}
/** What one walk says: null = the walls held it; { fail }; { skip }. `without`: the same walk with no walls ('off', 'aboard', 'nowhere' or null). */
export function judged(name, withWalls, without) {
  if (withWalls === 'off') return { fail: `${name}: into the water` };
  if (withWalls === 'nowhere') return { skip: `${name}: the body never moved` };
  if (without !== 'off') return { skip: `${name}: ${without === null ? 'the control was not walked' : `without the walls it ended ${without} too: something else holds there`}` };
  return null;
}
/** 15871. `said`: the server's world.enabled_peer_client_class lines about SCRIPT; `gone`: walls the record has as gone; `up`: the simulator joined and
 *  has the class table (without that nothing was tried). Null = no wall was taken; else { fail } or { skip }. */
export function takenBy({ said, gone, up }) {
  const taken = [...new Set([...said.filter((e) => e.dropped !== true).map((e) => e.key), ...gone])];
  if (taken.length) return { fail: `${taken.length} of ${KEYS.length} walls taken away on the simulator's word (${taken.slice(0, 4).join(' ')})` };
  const odd = said.map((e) => e.key).filter((k) => !KEYS.includes(k));
  if (odd.length) return { fail: `a key that is no wall (${odd.slice(0, 4).join(' ')}): the plan has the wrong content file` };
  return up ? null : { skip: 'the simulator never joined with the class table: it had no chance to say anything' };
}
export const goneRows = (docs) => docs.flatMap(([, doc]) => Object.entries(doc?.enabled ?? {}).filter(([k, on]) => on === false && KEYS.includes(k)).map(([k]) => k));

const worldDb = (ctx, readOnly) => { const db = new DatabaseSync(join(ctx.serverDataDir, 'world', 'world.db'), { readOnly }); db.exec('PRAGMA busy_timeout = 5000'); return db; };
const cellDocs = (ctx) => {
  const db = worldDb(ctx, true);
  try { return Object.keys(WALLS).map((k) => { const row = db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(k); return [k, row ? JSON.parse(row.doc) : null]; }); } finally { db.close(); }
};
/** Step 4's rows, while the server is down. */
function fileAsGone(ctx) {
  const docs = cellDocs(ctx), db = worldDb(ctx, false);
  try {
    for (const [k, old] of docs) {
      const doc = old ?? { placed: {}, deleted: [], moved: {}, locks: {}, doors: {}, containers: {} };
      doc.enabled = { ...(doc.enabled ?? {}), ...Object.fromEntries(WALLS[k].map((n) => [`c:${n}:1`, false])) };
      db.prepare('INSERT OR REPLACE INTO cells (cellKey, doc) VALUES (?, ?)').run(k, JSON.stringify(doc));
    }
  } finally { db.close(); }
}

const modeOf = async (c) => String(await c.eval('window.omw.state.uiMode||"none"'));
const ESC = { key: 'Escape', code: 'Escape', keyCode: 27, text: '' }, ENTER = { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' };
/** Below deck: the prisoner's question may be up already. Any other window is closed. */
async function answer(ctx, c) {
  for (let i = 0; i < 4 && (await modeOf(c)) !== 'none'; i++) {
    if ((await modeOf(c)) === 'ChargenName') {
      for (const ch of 'Vivia') await c.key({ key: ch, code: `Key${ch.toUpperCase()}`, keyCode: ch.toUpperCase().charCodeAt(0), text: ch });
      await c.key(ENTER);
    } else await c.key(ESC);
    await ctx.sleep(1_000);
  }
}
/** A new character, as the launcher makes one, up on the deck. */
async function newcomer(ctx, name) {
  const c = await ctx.launchClient(name, '', { retail: true, newGame: true, joinTimeoutMs: 420_000, charId: `c${randomBytes(12).toString('hex')}` });
  await c.dismissTour(15_000).catch(() => {});
  await waitClasses(c);
  await c.waitFor('/imperial prison ship/i.test(String(window.omw.state.cell||""))', 120_000, `${c.name} wakes on the ship`);
  assert.notEqual(await c.eval('window.omw.state.chargenDone'), '1', `${c.name} is no new character: creation is over`);
  await answer(ctx, c);
  seam(ctx, c, "EnablePlayerControls (the guard's talk below deck is not waited for), then the hatch by door:enter");
  await runLine(ctx, c, 'chargen boat guard 2', 'EnablePlayerControls');
  for (let i = 0; i < 4 && !/^-?\d+,-?\d+$/.test(await cellOf(c)); i++) {
    await answer(ctx, c);
    await c.cmd('door:enter');
    await c.waitFor('/^-?\\d+,-?\\d+$/.test(String(window.omw.state.cell||""))', 120_000, 'outdoors').catch(() => {});
  }
  assert.match(await cellOf(c), /^-2,-9$/, `${c.name} never came up on deck`);
  await ctx.sleep(6_000); // the cell's record is applied
  const p = await poseOf(c);
  ctx.log(`  ${c.name} is on deck at ${[p.x, p.y, p.z].map(Math.round)}`);
  return c;
}
async function standAt(ctx, c, [x, y, z]) {
  await runLine(ctx, c, ANCHOR, `Player->Position ${x} ${y} ${z + 30} 0`);
  await ctx.sleep(2_500);
  const p = await poseOf(c);
  assert.ok(Math.hypot(p.x - x, p.y - y) < 60 && p.z > WET, `SETUP, not a verdict: ${c.name} stands at ${[p.x, p.y, p.z].map(Math.round)}, not at ${[x, y, z]}`);
  return p;
}
const faceDeg = async (ctx, c, p, deg) => {
  const a = deg * Math.PI / 180;
  await c.cmd(`face:${Math.round(p.x + 2_000 * Math.sin(a))},${Math.round(p.y + 2_000 * Math.cos(a))},${Math.round(p.z + 100)}`); // level: face: aims from 100 up
  await ctx.sleep(500);
};
/** The nearest wall, as this page has it: its place and whether it stands. */
async function nearestWall(c) {
  await c.eval('window.omw.state.objPose = ""; window.omw.state.objOn = ""; "cleared"');
  await c.cmd(`objpose:${WALL}`);
  await c.waitFor('String(window.omw.state.objPose||"") !== ""', 15_000, `${c.name}: objpose answers`);
  return { on: (await c.eval('String(window.omw.state.objOn||"")')) === 'true', at: String(await c.eval('window.omw.state.objPose')).split('|').slice(4, 7).join(',') };
}
/** All the walks, and the nearest wall at each start. */
async function walkAll(ctx, c, label) {
  const out = [];
  for (const w of WALKS) {
    const from = await standAt(ctx, c, w.from), wall = await nearestWall(c);
    await faceDeg(ctx, c, from, w.deg);
    await c.cmd(`walk:0,1,${WALK_MS}:run`);
    let to = from, low = from.z;
    for (const end = Date.now() + WALK_MS + 2_500; Date.now() < end; await ctx.sleep(250)) { to = (await poseOf(c)) ?? to; low = Math.min(low, to.z); }
    const how = ended({ from, to, low });
    ctx.log(`  WALK (${label}) ${w.name}: ${how}, ${Math.round(Math.hypot(to.x - from.x, to.y - from.y))} units to ${[to.x, to.y, to.z].map(Math.round)}, lowest ${Math.round(low)}; nearest wall ${wall.at} ${wall.on ? 'stands' : 'GONE'}; ${String(await c.eval('window.omw.state.walkReport||""')).slice(0, 160)}`);
    out.push({ ...w, how, wall });
  }
  return out;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!scriptClassesEnv().OMW_PHASE_TABLES) { ctx.log('SKIP: no phase tables (HARNESS_PHASE_TABLES off): no script classes'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS);
  /** Asked once in each of the two worlds: the simulator is started anew for the second one. */
  const noneTaken = async (world) => {
    await ctx.sleep(5_000); // the store writes behind
    const said = srvEvents(ctx, 'world.enabled_peer_client_class', 1e9).filter((e) => String(e.script).toLowerCase() === SCRIPT);
    const up = srvEvents(ctx, 'simpeer.ready', 1e9).length > 0 && peerLines(ctx).some((l) => /\[mp\] script classes: \d+ world/.test(l));
    ctx.log(`  ${world}: the simulator said of ${new Set(said.map((e) => e.key)).size} walls that they are gone, ${said.filter((e) => e.dropped === true).length} reports dropped`);
    const bad = takenBy({ said, gone: goneRows(cellDocs(ctx)), up });
    if (bad?.fail) v.fail(15871, `${world}: ${bad.fail}`); else if (bad) v.skip(15871, `${world}: ${bad.skip}`); else v.ok(15871, `${world}: ${said.length ? 'said and dropped' : 'never said'}`);
  };
  const stands = (walks) => { const gone = walks.filter((w) => !w.wall.on); assert.equal(gone.length, 0, `gone on the page: the wall at ${gone.map((w) => w.wall.at).join(' and ')}`); };
  await v.play(async () => {
    // --- 1 and 2. a fresh world.
    const a = await v.need('a new character on deck', () => newcomer(ctx, 'ship-a'));
    const first = await v.need('the walks', () => walkAll(ctx, a, 'fresh world'));
    for (const w of first) if (w.how === 'off') v.fail(15873, judged(w.name, w.how, null).fail); // said now: the control may never be reached
    await noneTaken('fresh world');
    await v.beat([15872], 'the walls of a fresh world', async () => {
      stands(first);
      await ctx.sleep(5_000); // the store writes behind
      assert.deepEqual(goneRows(cellDocs(ctx)), [], "walls filed as gone in the world's record");
    });

    // --- 3. the way the game means.
    await v.beat([15874], 'the race window on the dock', async () => {
      await standAt(ctx, a, PLANK_TOP);
      for (const end = Date.now() + 120_000; Date.now() < end && (await modeOf(a)) !== 'ChargenRace';) {
        const p = await poseOf(a);
        assert.ok(p.z > WET, `in the water at ${[p.x, p.y, p.z].map(Math.round)} on the way down the plank`);
        if (Math.hypot(p.x - DOCK_GUARD[0], p.y - DOCK_GUARD[1]) < 70) { await ctx.sleep(1_000); continue; } // he comes, and speaks first
        await a.cmd(`face:${DOCK_GUARD[0]},${DOCK_GUARD[1]},${Math.round(p.z + 100)}`);
        await ctx.sleep(300);
        await a.cmd('walk:0,1,700');
        await ctx.sleep(1_100);
      }
      assert.equal(await modeOf(a), 'ChargenRace', `the guard never asked for the race (${JSON.stringify(await poseOf(a))})`);
    });
    a.close();
    await ctx.sleep(3_000);

    // --- 4. a world with old rows.
    const b = await v.need('a second new character in the world with the old rows', async () => {
      const stops = srvEvents(ctx, 'server.stop', 1e9).length, back = ctx.serverRestart({ downMs: 15_000 });
      for (const end = Date.now() + 60_000; Date.now() < end && srvEvents(ctx, 'server.stop', 1e9).length <= stops;) await ctx.sleep(500);
      await ctx.sleep(6_000); // its last writes
      fileAsGone(ctx);
      assert.equal(goneRows(cellDocs(ctx)).length, KEYS.length, 'SETUP: the old rows are in the record');
      ctx.log(`SEAM: ${KEYS.length} walls written into the world's record as gone while the server was down`);
      await back;
      return newcomer(ctx, 'ship-b');
    });
    const second = await v.need('the walks in that world', () => walkAll(ctx, b, 'old rows'));
    const rows = await v.beat([15875], 'the old rows', async () => {
      const said = srvEvents(ctx, 'world.stale_toggles_dropped', 1e9);
      ctx.log(`  world.stale_toggles_dropped: ${JSON.stringify(said.map((e) => [e.cellKey, e.refs]))}`);
      stands(second);
      assert.equal(said.reduce((n, e) => n + Number(e.refs), 0), KEYS.length, 'rows the server says it took out');
      await ctx.sleep(5_000);
      assert.deepEqual(goneRows(cellDocs(ctx)), [], "still in the world's record as gone");
    });

    if (rows) await noneTaken('after the restart'); // the rows written by hand are out of the record by then; else 15875 has said it

    // --- 5. the control.
    let without = [];
    try {
      seam(ctx, b, `THE CONTROL: every ${WALL} switched off on this page`);
      await standAt(ctx, b, WALKS[0].from);
      for (let i = 0; i < KEYS.length + 3; i++) { await b.cmd(`mwscript:${WALL}:Disable`); await ctx.sleep(400); }
      without = await walkAll(ctx, b, 'CONTROL, no walls');
      const back = without.filter((w) => w.wall.on);
      if (back.length) ctx.log(`  (the control is spoiled at ${back.length} starts: a wall stands again)`);
    } catch (e) { ctx.log(`  the control stopped: ${String(e?.message ?? e).split('\n')[0]}`); }
    for (const [n, walks] of [[15873, first], [15875, second]]) {
      const said = walks.map((w, i) => judged(w.name, w.how, without[i] ? (without[i].wall.on ? null : without[i].how) : null));
      for (const s of said) if (s?.fail) { if (n !== 15873) v.fail(n, s.fail); } else if (s?.skip) v.skip(n, s.skip);
      const held = said.filter((s) => s === null).length;
      ctx.log(`  ${n}: ${held} of ${walks.length} walks held by a wall`);
      if (n === 15873 && held && !said.some((s) => s?.fail)) v.ok(n, `${held} walks held by the walls alone`);
      if (n === 15875 && rows && !held && !said.some((s) => s?.fail)) v.fail(n, 'the rows are gone, but no walk showed a wall that holds (see the control)');
    }
  });
}
