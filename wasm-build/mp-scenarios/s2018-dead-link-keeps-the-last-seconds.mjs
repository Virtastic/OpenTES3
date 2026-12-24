// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2018: WHAT YOU DO WHILE THE LINK IS DEAD IS STILL DONE AFTER IT (OT3-1063 finding 598, OT3-2170). A link that
// dies silently is noticed after 12 s and the player plays on. The reconnect of the same page put the server's older
// copy back: the weapon before the last one, a potion that stopped, a quick key and a map note gone.
//   1. A wears an iron dagger, and the server has said yes to everything.
//   2. Every frame the page sends is swallowed (as s1707). A takes the steel dagger from the pack, drinks a potion
//      of 60 s, puts the dagger on key 2 and writes a map note. Then the transport goes (netdrop) and the client redials.
//   3. For 8 s after the resume (keys and notes used to be undone three seconds after it): the steel dagger in hand,
//      the potion running, the key and the note there.
//   4. A fresh page reads the dagger, the key and the note back from the SERVER.
// s1801 is the half of findings 554 to 556 (a made item, a skill, an open window).
// NEEDS: retail data, the managed peer, TEST_HOOKS, an engine with c4072692f. First played on 65b8c54f (24 December).
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { STEP, give, relogFresh } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
export const OLD = 'iron dagger', NEW = 'steel dagger', POTION = 'p_fire_shield_e', KEY = 2, NOTE = 's2018 dead link', HOLD_MS = 8_000;

/** null when the page still has all of it, else what it lost. `s`: { worn, actives, keys, notes }; actives null = not asked. */
export function lost(s) {
  if (!s.worn.includes(NEW)) return `the ${NEW} is not in hand (worn: ${s.worn.join(', ') || 'nothing'})`;
  if (s.worn.includes(OLD)) return `the ${OLD} is back in hand`;
  if (s.actives && !s.actives.includes(POTION)) return `the potion stopped (running: ${s.actives.join(', ') || 'nothing'})`;
  const k = s.keys?.[KEY - 1];
  if (k?.type !== 0 || String(k.id).toLowerCase() !== NEW) return `key ${KEY} is ${JSON.stringify(k)}`;
  if (!(Array.isArray(s.notes) ? s.notes : []).some((n) => n.note === NOTE)) return 'the map note is gone';
  return null;
}

const list = (v) => String(v || '').toLowerCase().split(',').filter(Boolean);
async function look(c, { actives = true } = {}) {
  await c.eval("window.omw.state.quickKeys = ''; window.omw.state.mapNotes = ''; window.omw.state.actives = null; 1");
  await c.cmd('uiprobe');
  await c.cmd('actives');
  await c.waitFor(`String(window.omw.state.quickKeys||"") !== "" && String(window.omw.state.mapNotes||"") !== "" && typeof window.omw.state.actives === 'string'`, 10_000, `${c.name}: uiprobe and actives answered`);
  const s = JSON.parse(await c.eval('JSON.stringify({ worn: window.omw.state.equippedIds, act: window.omw.state.actives, keys: window.omw.state.quickKeys, notes: window.omw.state.mapNotes })'));
  return { worn: list(s.worn), actives: actives ? list(s.act) : null, keys: JSON.parse(s.keys), notes: JSON.parse(s.notes) };
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  let a = await ctx.launchClient('deadlink-a', '', BOOT);
  await a.dismissTour().catch(() => {});
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'A settled');

  // --- 1. the state the server knows.
  for (const id of [OLD, NEW, POTION]) await give(ctx, a, id);
  const wears = (id) => a.waitFor(`(window.omw.state.equippedIds||"").toLowerCase().split(",").includes(${JSON.stringify(id)})`, STEP, `A holds the ${id}`);
  await a.cmd(`use:${OLD}`);
  await wears(OLD);
  await ctx.sleep(6_000);
  await a.waitFor('window.omw.state.outboxDepth === "0"', STEP, 'the server has it all');
  const id0 = Number(await a.eval('window.omw.state.playerId'));

  // --- 2. the dead link.
  await a.eval(`(function(){var o=WebSocket.prototype.send;window.__s2018mute=true;WebSocket.prototype.send=function(d){if(window.__s2018mute)return;return o.call(this,d);};return 1;})()`);
  const drunk = Date.now();
  await a.cmd(`use:${NEW}`);
  await a.cmd(`use:${POTION}`);
  await a.cmd(`quickkey:${KEY}:item:${NEW}`);
  await a.cmd(`mapnote:${NOTE}`);
  await wears(NEW);
  await ctx.sleep(1_500);
  assert.equal(lost(await look(a)), null, 'SETUP, not a verdict: the engine did not take all four before the drop');
  await a.eval('window.__s2018mute = false; 1');
  await a.cmd('netdrop');
  await a.waitFor(`window.omw.state.state === "Joined" && Number(window.omw.state.playerId||0) > 0 && Number(window.omw.state.playerId) !== ${id0}`, 90_000, 'A is back in the world on a new session');
  assert.equal(await a.eval('window.omw.state.authPath'), 'resume', 'the same page resumed');
  await a.waitFor('window.omw.state.baselineReady === "1"', STEP, 'the restore is done');

  // --- 3. still there, and it stays. The effects are put back a tick after the restore says it is done (identity.lua pendingActives; a purge would take
  // them off again), so the potion has 4 s to be there: the first look on 65b8c54f (24 December) came in between.
  for (const until = Date.now() + 4_000; Date.now() < until && !(await look(a)).actives.includes(POTION);) await ctx.sleep(250);
  for (const until = Date.now() + HOLD_MS; Date.now() < until; await ctx.sleep(1_000)) {
    const running = Date.now() - drunk < 50_000; // the potion lasts 60 s
    const why = lost(await look(a, { actives: running }));
    assert.equal(why, null, `after the reconnect ${why} (finding 598)`);
  }
  ctx.log(`ok: gear, potion, key and note survived the reconnect, ${Math.round((Date.now() - drunk) / 1000)} s after the potion`);

  // --- 4. the server's record.
  await a.waitFor('window.omw.state.outboxDepth === "0"', STEP, 'nothing is waiting for the server');
  await ctx.sleep(6_000);
  a = await relogFresh(ctx, a, 'deadlink-a', BOOT);
  let why = 'not looked';
  for (const until = Date.now() + 45_000; Date.now() < until && why; await ctx.sleep(2_000)) why = lost(await look(a, { actives: false }));
  assert.equal(why, null, `on a fresh page ${why}: the server's record never got it`);
  assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  ctx.log('PASS: what A did while the link was dead was still done after it, and on a fresh page');
}
