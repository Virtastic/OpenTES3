// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1596: A KARROD DUEL CALMS THE KING'S GUARDS FOR THE DUELLIST ONLY (OT3-1063 finding 188).
// With [sharing] scriptClasses = true, Tribunal's karrodfightstopScript (on the five royal guards)
// and helsethScript (on the King) run on each character's own client. At TR_Champion 70 with
// karrodFightStart 3 (the duel is on) they run SetAlarm 0 / SetFight 0 once. Before the fix that
// order reached the SHARED guards on the sim peer: a friend in the throne room stole unreported,
// Helseth stayed at Alarm 0 for the world, and a duel never finished left the guards calm until the
// peer restarted. Now the server keeps a calming from a story script as the reporter's own view
// (worldstate.ts privateAiOrder, scriptorders 'private') and rewrites the holder's Fight/Alarm beats
// for that one player.
// What it proves, A and B in the throne room:
//   1. A's duel starts (TR_Champion 70, karrodFightStart 3 by the quest:/gvar: seams): the server
//      logs A's calming orders as private (world.script_order with `private`), a Fight and an Alarm
//      for each of the five guards, and the peer gets no aisetting order on a guard by A's id
//      (`[mp] script order aisetting on <guard> by player <A>`): the shared guards keep Alarm 90-100
//      and report a friend's crime. (The King's own SetAlarm 0 is forwarded: his record's Alarm is 0.)
//   2. On A's screen every royal guard's Fight (probe `fight`, modified) is 0; on B's it is still the
//      record's (30).
//   3. A's duel ends (KarrodBeaten 1): the script's own restore (SetFight 40) reaches A's screen. It is
//      above the record's 30, so it goes to the shared guards as an ordinary order, as in vanilla.
//   4. No Lua error on either client.
// The throne room holds no item anyone could steal, so the theft itself is not played.
// THE HOOKS: quest:, gvar:, the actor probe. RETAIL DATA (Morrowind + Tribunal) + real tables +
// managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, peerLines, realTables, srvEvents, waitClasses, probeAll } from './_phase.mjs';
import { globalByHook, pair, skipped, stageByHook } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

const THRONE = 'Mournhold, Royal Palace Throne Room';
/** The five guards karrodfightstopScript is on (Tribunal.esm). */
const GUARDS = ['tienius delitian', 'drusus gratus', 'diradeni farano', 'evo othreloth', 'ivulen irano'];

const guardRows = async (c) => Object.entries(await probeAll(c)).filter(([rec]) => GUARDS.includes(rec.toLowerCase()));
/** Expression: all five guards are on this screen and `cond` (on the row `r`) holds for each. */
const allGuards = (cond) => `(()=>{const p=JSON.parse(window.omw.state.actorProbe||"{}");return ${JSON.stringify(GUARDS)}.every((g)=>{const r=p[g];return !!r&&(${cond});});})()`;
const aiOrdersBy = (ctx, id) => peerLines(ctx).filter((l) => new RegExp(`\\[mp\\] script order aisetting on (${GUARDS.join('|')}) by player ${id} \\(`, 'i').test(l));
const privateOrders = (ctx) => srvEvents(ctx, 'world.script_order').filter((e) => e.private !== undefined && /^karrodfightstopscript$/i.test(String(e.script)));

export default async function run(ctx) {
  if (skipped(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: the class table needs the real tables (play/mwdata scan)'); return; }
  const { a, b } = await pair(ctx, 's1596', THRONE);
  for (const c of [a, b]) await waitClasses(c);
  const idA = Number(await a.eval('window.omw.state.playerId'));
  for (const c of [a, b]) await stageByHook(ctx, c, 'tr_bamz', 100, 'the King back in his throne room (helsethScript)');
  for (const c of [a, b]) await c.waitFor(allGuards('r.puppet===true&&r.fight>0'), 90_000, `${c.name}: the five royal guards stand, driven by the peer, Fight > 0`);
  await ctx.sleep(5_000); // the peer's own Fight / Alarm beat for each guard is with the server

  // 1. A's duel starts.
  await stageByHook(ctx, a, 'tr_champion', 70, "the champion's duel offered");
  await globalByHook(ctx, a, 'karrodFightStart', 3, 'the duel on (karrodfightstopScript / helsethScript calm the room)');
  const until = Date.now() + 60_000;
  while (Date.now() < until && privateOrders(ctx).length < 2 * GUARDS.length) await ctx.sleep(1_000);
  assert.ok(privateOrders(ctx).length >= 2 * GUARDS.length, 'no Fight and Alarm order for each guard was kept as the duellist\'s view (world.script_order private)');
  assert.deepEqual(aiOrdersBy(ctx, idA), [], 'A\'s calming reached the shared guards on the peer');
  ctx.log(`ok: ${privateOrders(ctx).length} private calming orders by A`);

  // 2. Calm for A, not for B.
  await a.waitFor(allGuards('r.fight===0'), 20_000, `the five guards at Fight 0 on A's screen: ${JSON.stringify(await guardRows(a))}`);
  await ctx.sleep(5_000); // several beats of the peer
  assert.ok(await a.eval(allGuards('r.fight===0')), `a guard is no longer calm on A's screen: ${JSON.stringify(await guardRows(a))}`);
  assert.ok(await b.eval(allGuards('r.fight>0')), `a guard is calm (or missing) on B's screen: ${JSON.stringify(await guardRows(b))}`);

  // 3. The duel ends: the script's restore reaches A, and B's guards never went calm.
  await globalByHook(ctx, a, 'KarrodBeaten', 1, 'the duel over (s714 plays it)');
  await a.waitFor(allGuards('r.fight>0'), 60_000, 'A\'s guards stayed calm after the duel');
  await ctx.sleep(3_000);
  assert.ok(await b.eval(allGuards('r.fight>0')), `a guard is calm (or missing) on B's screen after the duel: ${JSON.stringify(await guardRows(b))}`);

  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, `${c.name} Lua errors:\n` + c.luaErrors().join('\n'));
  ctx.log('PASS: the duel calms the King\'s guards for the duellist only');
}
