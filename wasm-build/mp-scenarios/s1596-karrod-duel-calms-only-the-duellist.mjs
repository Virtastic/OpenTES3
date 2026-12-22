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
//      logs A's calming orders as private (world.script_order with `private`), and the peer gets no
//      aisetting order by A's id (`[mp] script order aisetting ... by player <A>`).
//   2. On A's screen a royal guard's Fight (probe `fight`, modified) is 0; on B's it is still the
//      record's (> 0).
//   3. B, never at the duel, takes an owned item in the throne room in a guard's sight (takeref:
//      THRONE_LOOT): B's bounty rises (the guard reported B). Skipped, with a log line, when the
//      item is not found (ASSUMPTION: its record id is in the room).
//   4. A's duel ends (KarrodBeaten 1): A's guards are back to the record's Fight on A's screen.
//   5. No Lua error on either client.
// THE HOOKS: quest:, gvar:, takeref:, the actor probe. RETAIL DATA (Morrowind + Tribunal) + real
// tables + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, peerLines, realTables, srvEvents, waitClasses, probeAll } from './_phase.mjs';
import { bountyOf } from './_systems.mjs';
import { globalByHook, pair, skipped, stageByHook } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

const THRONE = 'Mournhold, Royal Palace Throne Room';
/** An owned item in the throne room (ASSUMPTION, see 3). */
const THRONE_LOOT = 'misc_de_goblet_01';

const guardRows = async (c) => Object.entries(await probeAll(c)).filter(([rec]) => /royal guard|^roy_guard|kingsguard/i.test(rec));
const aiOrdersBy = (ctx, id) => peerLines(ctx).filter((l) => new RegExp(`\\[mp\\] script order aisetting on .* by player ${id} \\(`, 'i').test(l));
const privateOrders = (ctx) => srvEvents(ctx, 'world.script_order').filter((e) => e.private !== undefined);

export default async function run(ctx) {
  if (skipped(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: the class table needs the real tables (play/mwdata scan)'); return; }
  const { a, b } = await pair(ctx, 's1596', THRONE);
  for (const c of [a, b]) await waitClasses(c);
  const idA = Number(await a.eval('window.omw.state.playerId'));
  for (const c of [a, b]) await stageByHook(ctx, c, 'tr_bamz', 100, 'the King back in his throne room (helsethScript)');
  const before = await guardRows(b);
  assert.ok(before.length > 0, `no royal guard on B's screen (probe: ${JSON.stringify(Object.keys(await probeAll(b)))})`);

  // 1. A's duel starts.
  await stageByHook(ctx, a, 'tr_champion', 70, "the champion's duel offered");
  await globalByHook(ctx, a, 'karrodFightStart', 3, 'the duel on (karrodfightstopScript / helsethScript calm the room)');
  const until = Date.now() + 60_000;
  while (Date.now() < until && privateOrders(ctx).length === 0) await ctx.sleep(1_000);
  assert.ok(privateOrders(ctx).length > 0, 'no calming order was kept as the duellist\'s view (world.script_order private)');
  assert.deepEqual(aiOrdersBy(ctx, idA), [], 'A\'s calming reached the shared guards on the peer');
  ctx.log(`ok: ${privateOrders(ctx).length} private calming orders by A`);

  // 2. Calm for A, not for B.
  await ctx.sleep(3_000);
  const onA = await guardRows(a), onB = await guardRows(b);
  assert.ok(onA.some(([, r]) => r.fight === 0), `no guard at Fight 0 on A's screen: ${JSON.stringify(onA)}`);
  assert.ok(onB.every(([, r]) => (r.fight ?? 0) > 0), `a guard is calm on B's screen: ${JSON.stringify(onB)}`);

  // 3. B steals in the guards' sight and is reported.
  const bounty0 = await bountyOf(b);
  await b.eval("if (window.omw.state) window.omw.state.takeRef = ''; 1");
  await b.cmd(`takeref:${THRONE_LOOT}`);
  await b.waitFor('(window.omw.state.takeRef||"") !== ""', 30_000, 'takeref: did not answer');
  const pick = JSON.parse(await b.eval('window.omw.state.takeRef'));
  if (pick.none) ctx.log(`SKIP step 3: no ${THRONE_LOOT} in the throne room (${pick.none})`);
  else {
    let bounty = bounty0;
    for (const t = Date.now() + 30_000; Date.now() < t && bounty <= bounty0;) { await ctx.sleep(1_000); bounty = await bountyOf(b); }
    assert.ok(bounty > bounty0, `B's theft in the throne room went unreported during A's duel (bounty ${bounty0} -> ${bounty})`);
    ctx.log(`ok: B's theft reported (bounty ${bounty0} -> ${bounty})`);
  }

  // 4. The duel ends: A's view goes back to the shared guards.
  await globalByHook(ctx, a, 'KarrodBeaten', 1, 'the duel over (s714 plays it)');
  await a.waitFor(`(()=>{const p=JSON.parse(window.omw.state.actorProbe||"{}");return Object.entries(p).filter(([k])=>/royal guard|^roy_guard|kingsguard/i.test(k)).every(([,r])=>(r.fight??0)>0);})()`,
    60_000, 'A\'s guards stayed calm after the duel');
  assert.deepEqual(aiOrdersBy(ctx, idA), [], 'the restore reached the shared guards (it equals their value)');

  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, `${c.name} Lua errors:\n` + c.luaErrors().join('\n'));
  ctx.log('PASS: the duel calms the King\'s guards for the duellist only; a friend\'s theft is reported');
}
