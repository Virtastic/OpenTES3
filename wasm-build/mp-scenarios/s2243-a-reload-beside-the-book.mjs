// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2243: HOW OFTEN DOES A RELOADED PAGE RUN ITS ROOM'S SCRIPTS BEFORE IT HAS THE ROOM'S STATE? (OT3-3341, finding 2280.) A MEASUREMENT: it
// judges nothing. After a page reload the session is resumed. The server leaves the player's own room out of what goes with the login
// (server.ts sendPhaseView) and sends the room's state right behind it, when the page still waits in the boot room and the room is not
// loaded. The state comes again once the page has said that it is home. Scripts that run before that start from nothing: the book is dead.
//   1. A opens the yearbook in Hlaalu's council manor in Balmora and leaves it lying (yellowBookScript: doOnce 1).
//   2. Up to five times: the page is reloaded beside the book, without ?start= as a player's page is, and the book is clicked.
// One line each, "MEASURED 2243 reload <n>: ...": what came first (the room's state, or the scripts let go in the loaded room), the times
// in ms on the page's clock, authPath, doOnce before the click, the hook's answer, whether the book opened. One line of totals at the end.
// PASS when at least one reload was measured, whatever the numbers; an error only when none could be.
// The times are taken where the engine writes them (a setter on window.omw.state), so two in one frame keep their order.
// THE HOOKS: jump (PositionCell), activate:, lscript: (reads the book's locals). RETAIL DATA + managed peer + TEST_HOOKS. Unrun.
import assert from 'node:assert/strict';
import { BOOT, STEP, SCRIPT_CLASSES_RULES, realTables } from './_phase.mjs';
import { closeWindows, poseOf, uiModeOf } from './_dayone.mjs';
import { activateAnswer } from './_hookanswer.mjs';
import { jump, skipped } from './_trib.mjs';
import { LOADING_CLEAR } from './_wgproof.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 240_000;
export const timeoutMs = 9 * 60_000;
export const RELOADS = 5;
const BUDGET_MS = 6 * 60_000; // no further reload is begun after this
export const BOOK = { rec: 'bk_yellowbook426', cell: 'Balmora, Hlaalu Council Manor', stand: { x: 240, y: -240, z: 527 } };
const HOME = BOOK.cell.toLowerCase();
const cellIs = `String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(HOME)}`;
const OPEN = 'window.omw.state.uiMode === "Book"';

/** In the page: notes when the engine writes one of these, in the order it does. True once it is in place on the new page. */
const WATCH = `(function(){
  if (window.__oldDoc || !window.omw || !window.omw.state) return false;
  if (window.__m2243) return true;
  var log = window.__m2243 = [], s = window.omw.state;
  ['state','authPath','restoreGate','homeWait','cell','crossState','restored'].forEach(function(k){
    var v = s[k];
    if (v !== undefined) log.push([k, String(v), -1]);
    Object.defineProperty(s, k, { configurable: true, enumerable: true, get: function(){ return v; },
      set: function(x){ if (x !== v) log.push([k, String(x), Math.round(performance.now())]); v = x; } });
  });
  return true; })()`;

/** What the notes say. Pure. The scripts of the room run from the later of the two: the gate open, the room loaded. */
export function reading(log) {
  const at = (from, test) => log.findIndex(([k, v], i) => i >= from && test(k, v));
  const home = at(0, (k, v) => k === 'cell' && v.toLowerCase() === HOME), gate = at(0, (k, v) => k === 'restoreGate' && /^open/.test(v));
  const state = home < 0 ? -1 : at(home, (k) => k === 'crossState');
  const ms = (i) => (i < 0 ? null : log[i][2]);
  const out = { home: ms(home), gate: ms(gate), state: ms(state), how: gate < 0 ? null : log[gate][1] };
  if (home < 0 || gate < 0) return { ...out, first: 'not known' };
  const free = Math.max(home, gate);
  return { ...out, late: state < 0 ? null : ms(state) - ms(free), first: state >= 0 && state < free ? 'the state' : 'the scripts' };
}

export default async function run(ctx) {
  if (!skipped(ctx)) await journey(ctx);
}

export async function journey(ctx) {
  const t0 = Date.now(), a = await ctx.launchClient('mr-a', '', { ...BOOT, startCell: BOOK.cell });
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A: journal synced');
  await a.waitFor(cellIs, 120_000, `A starts in "${BOOK.cell}"`);
  await jump(ctx, a, 'in_hlaalu_hallt_end', BOOK.cell, BOOK.stand, 'beside the book');
  await ctx.sleep(4_000);
  /** One click on the book: what the hook said, whether it opened. */
  const click = async (ms) => {
    const got = await activateAnswer(ctx, a, BOOK.rec);
    const opened = !got.missed && await a.waitFor(OPEN, ms, 'the book').then(() => true, () => false);
    if (await uiModeOf(a) !== 'none') await closeWindows(ctx, a);
    return { hook: got.missed ? 'no such thing near A' : String(got.ran).trim().slice(0, 160), opened };
  };
  const locals = async (nonce) => {
    await a.cmd(`lscript:${BOOK.rec}:${nonce}`);
    const mine = `String(window.omw.state.localScript||"").includes('"${nonce}"')`;
    return a.waitFor(mine, 8_000, 'the locals').then(async () => JSON.parse(await a.eval('window.omw.state.localScript')).vars, () => null);
  };
  const before = await click(20_000);
  assert.ok(before.opened, `the book does not open the FIRST time (${before.hook})`);
  await ctx.sleep(4_000); // the script's local is filed once a second
  ctx.log(`the book before any reload: opened; its locals ${JSON.stringify(await locals('first'))}`);

  const done = [];
  for (let n = 1; n <= RELOADS && Date.now() - t0 < BUDGET_MS; n++) {
    try {
      // The address without ?start=, the first time; __omwAllowLeave: no 'Leave site?' question (_wgproof.mjs reloadJoined).
      await a.eval(`window.__omwAllowLeave = true; window.__oldDoc = true; setTimeout(function(){ var u = new URL(location.href);
        if (u.searchParams.has('start')) { u.searchParams.delete('start'); location.href = u.href; } else location.reload(); }, 50); 1`);
      await ctx.sleep(500);
      let on = false;
      for (const until = Date.now() + 60_000; !on && Date.now() < until;) { on = await a.eval(WATCH).catch(() => false) === true; if (!on) await ctx.sleep(100); }
      assert.ok(on, 'the new page never had a state to watch');
      await a.waitFor('window.omw.state.state === "Joined"', 90_000, 'joined again');
      await a.waitFor(cellIs, 60_000, 'home again');
      await a.waitFor(LOADING_CLEAR, 60_000, 'the loading screen cleared');
      await a.waitFor('String(window.omw.state.restoreHold||"") !== "1"', 20_000, 'the hold on the spot is over');
      await ctx.sleep(2_000);
      const r = reading(JSON.parse(await a.eval('JSON.stringify(window.__m2243)')));
      const vars = await locals(`r${n}`), p = await poseOf(a), c = await click(8_000), path = await a.eval('window.omw.state.authPath||""');
      done.push({ ...r, ...c });
      ctx.log(`MEASURED 2243 reload ${n}: first ${r.first}; the room loaded at ${r.home} ms, the scripts let go at ${r.gate} (${r.how}), the room's state at ${r.state}, `
        + `${r.late ?? '?'} ms after the scripts could run; authPath ${path}; doOnce ${vars ? vars.doonce : 'not read'}; A at ${p ? [p.x, p.y, p.z].map(Math.round).join(',') : 'no pose'}; the hook: ${c.hook}; the book ${c.opened ? 'OPENED' : 'is DEAD'}`);
    } catch (e) {
      ctx.log(`MEASURED 2243 reload ${n}: nothing, ${String(e?.message ?? e).split('\n')[0]}`);
      ctx.log(`  what the page had noted: ${String(await a.eval('JSON.stringify(window.__m2243||null)').catch(() => 'no answer')).slice(0, 900)}`);
      break;
    }
  }
  const of = (f) => done.filter(f).length;
  ctx.log(`MEASURED 2243 in all: ${done.length} reloads; the scripts first ${of((d) => d.first === 'the scripts')}, the state first ${of((d) => d.first === 'the state')}; the book opened ${of((d) => d.opened)}, dead ${of((d) => !d.opened)}`);
  assert.ok(done.length > 0, 'not one reload could be measured');
}
