// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1556: THE DOME OF SERLYN FABRICANT MACHINE MAKES ONE FABRICANT PER CYCLE PER WORLD, AND A
// FRIEND'S FABRICANT NEVER HITS YOU (OT3-1063 findings 119 OT3-1583, 120 OT3-1584, 121).
// Read from Tribunal.esm (pinned by server/test/s1556plan.test.ts):
//   sotha_machine1 (on act_sotha_monster1, client class: GetStandingPC) makes a fabricant while
//   act_sotha_mach_door1.state and act_sotha_mach_door2.state are both 0: every ~15 s it plays
//   the tubes, 3 s later `PlaceItemCell "fabricant_machine_1" "Sotha Sil, Dome of Serlyn" 4364
//   5091 12541` and opens door 1, 7 + 5 s later shuts it (make back to 0). Activating lever 1
//   while make == 0 and door 2 is shut toggles door 1: open, the machine stops making.
//   Each friend's engine runs it, so each world gets its own fabricant (the private QuestSpawn,
//   OT3-278). Before 120 the peer tagged it with the owner's phase key, none in this unphased cell,
//   so a friend's avatar was fought by fabricants their client never drew.
// Asserted (A and B side by side at the dome's entry, no party, both toughened):
//   1. B stops B's machine (lever 1 right after a cycle ends, door 1 open) and kills B's last
//      fabricant; B is healed.
//   2. For 60 s A's machine keeps making (A's asks grow), B asks none; B's probe never shows a
//      fabricant beyond its own corpse(s) and B's health (engine and peer bars) never drops:
//      A's fabricants neither show to B nor hit B (finding 120).
//   3. B pulls lever 1 again (door 1 shut): both machines run for 75 s. At every sample each
//      client draws no more fabricants than its OWN world asked for (never the friend's too), each
//      world's asks are at least 20 s apart (one per cycle, never one per friend), and both grow.
//   4. No Lua error on either client.
// THE SEAMS (logged): the walk into the dome is a PositionCell line (mwscript: hook) on the dome's
// load door; the lever is the hand's activate: hook; the kill is hitn:.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Sotha Sil, Dome of Serlyn" is a valid ?start= cell;
// the load door's destination (4352 4408 12560) stands on the floor; activate: reaches
// act_sotha_monster1 from there; toughen keeps A up for the run.
// RETAIL DATA (Tribunal) + managed peer + the scanner's tables with [sharing] scriptClasses +
// TEST_HOOKS (mwscript:, activate:, hitn:, sethp:). Needs the engine rebake (peer Lua) and peer
// rebuild with findings 119-121. Unrun at commit time (node --check and s1556plan.test.ts only).
import { toughen, barsOf } from './_journey.mjs';
import { SCRIPT_CLASSES_RULES, killUntil, probeAll, scriptClassesEnv, srvEvents, waitClasses } from './_phase.mjs';
import { findings, jump, pair, skipped } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = scriptClassesEnv;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 14 * 60_000;

export const DOME = 'Sotha Sil, Dome of Serlyn';
export const ENTRY = { via: 'door_sotha_load', a: { x: 4352, y: 4408, z: 12560 }, b: { x: 4452, y: 4408, z: 12560 } };
export const LEVER = 'act_sotha_monster1';
export const FAB = 'fabricant_machine_1';
const CYCLE_MIN_MS = 20_000; // 15 s timer + 3 s door: one world's two fabricants are never closer

/** The private asks the server forwarded for `c`'s fabricants, oldest first (times in ms). */
const asksOf = (ctx, c) => srvEvents(ctx, 'world.actor_spawn_private_forwarded')
  .filter((e) => e.recordId === FAB && e.by === c.name).map((e) => Date.parse(e.ts));
/** How many fabricant_machine_1 bodies `c` draws (alive or corpse). */
const drawn = async (c) => ((await probeAll(c))[FAB]?.n) ?? 0;
const hpOf = async (c) => Number(await c.eval('Number(window.omw.state.hp||NaN)'));

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  const { a, b } = await pair(ctx, 'ds', DOME);
  for (const c of [a, b]) await waitClasses(c);
  await jump(ctx, a, ENTRY.via, DOME, ENTRY.a, 'the walk from the Dome of Kasia is not played');
  await jump(ctx, b, ENTRY.via, DOME, ENTRY.b, 'the walk from the Dome of Kasia is not played');
  for (const c of [a, b]) await toughen(ctx, c, 3);

  // --- 1. B stops B's machine: lever 1 just after a cycle ends (make 0, door 1 shut).
  const bAsk0 = asksOf(ctx, b).length;
  for (const until = Date.now() + 120_000; asksOf(ctx, b).length === bAsk0;) {
    if (Date.now() > until) throw new Error("B's machine made no fabricant in 120 s (sotha_machine1 not running on B's engine)");
    await ctx.sleep(1_000);
  }
  await ctx.sleep(14_000); // door 1 open 7 s + 5 s: make back to 0, then the 15 s timer starts
  ctx.log(`SEAM (${b.name}): lever 1 by the activate: hook`);
  await b.cmd(`activate:${LEVER}`);
  await ctx.sleep(20_000); // past one whole timer: a running machine would have asked again
  const bStopped = asksOf(ctx, b).length;
  await ctx.sleep(10_000);
  if (asksOf(ctx, b).length !== bStopped) throw new Error("B's lever 1 did not stop B's machine (B still asks for fabricants)");
  const left = (await probeAll(b))[FAB];
  if (left && left.dead !== true) {
    const k = await killUntil(ctx, b, FAB);
    if (k.n < 0) throw new Error(`B could not put down B's own fabricant (${k.why ?? k.how})`);
  }
  const bars0 = await barsOf(b);
  if (bars0) await b.cmd(`sethp:${bars0.b}`);
  await ctx.sleep(3_000);
  ctx.log("ok: B's machine is stopped, B's own fabricant is down");

  // --- 2. 60 s of A's machine alone: nothing of A's reaches B (finding 120).
  const bDrawn0 = await drawn(b), bHp0 = await hpOf(b), bBar0 = (await barsOf(b))?.c ?? NaN;
  const aAsk1 = asksOf(ctx, a).length, aDrawn1 = await drawn(a);
  for (const until = Date.now() + 60_000; Date.now() < until; await ctx.sleep(1_000)) {
    const [bd, hp, bar] = [await drawn(b), await hpOf(b), (await barsOf(b))?.c ?? NaN];
    if (bd > bDrawn0) { f.add(`B draws ${bd} fabricants, more than B's own ${bDrawn0}: A's private fabricant shown to B`); break; }
    if (hp < bHp0 - 0.5) { f.add(`B's health fell ${bHp0} -> ${hp} with B's machine stopped: A's fabricant hit B (finding 120)`); break; }
    if (bar < bBar0 - 0.5) { f.add(`B's peer bar fell ${bBar0} -> ${bar}: A's fabricant hit B's avatar on the peer (finding 120)`); break; }
  }
  const aMade = asksOf(ctx, a).length - aAsk1;
  if (aMade < 1) f.add("A's machine made nothing in 60 s: the window proves nothing");
  if (asksOf(ctx, b).length !== bStopped) f.add("B's machine asked again while door 1 stood open");
  const aDrawn2 = await drawn(a);
  if (aDrawn2 - aDrawn1 > aMade) f.add(`A draws ${aDrawn2 - aDrawn1} new fabricants for ${aMade} of A's own asks`);
  ctx.log(`checked: 60 s of A's machine alone (A made ${aMade}; B untouched)`);

  // --- 3. both machines: each world one per cycle, its own only.
  ctx.log(`SEAM (${b.name}): lever 1 again by the activate: hook (door 1 shut)`);
  await b.cmd(`activate:${LEVER}`);
  const base = { a: { asks: asksOf(ctx, a).length, drawn: await drawn(a) }, b: { asks: asksOf(ctx, b).length, drawn: await drawn(b) } };
  for (const until = Date.now() + 75_000; Date.now() < until; await ctx.sleep(1_000)) {
    for (const [k, c] of [['a', a], ['b', b]]) {
      const own = asksOf(ctx, c).length - base[k].asks;
      const d = (await drawn(c)) - base[k].drawn;
      if (d > own) { f.add(`${c.name} draws ${d} new fabricants for ${own} of its own world's asks: a friend's shown too`); return finish(); }
    }
  }
  for (const [k, c] of [['a', a], ['b', b]]) {
    const t = asksOf(ctx, c).slice(base[k].asks);
    if (t.length < 1) f.add(`${c.name}'s machine made nothing in 75 s with door 1 shut`);
    for (let i = 1; i < t.length; i++) {
      if (t[i] - t[i - 1] < CYCLE_MIN_MS) f.add(`${c.name}'s world asked twice within ${t[i] - t[i - 1]} ms: more than one fabricant per cycle`);
    }
  }
  ctx.log('checked: both machines, one fabricant per cycle per world');
  return finish();

  function finish() {
    for (const c of [a, b]) {
      const errs = c.luaErrors();
      if (errs.length) f.add(`${c.name}: Lua errors:\n${errs.join('\n')}`);
    }
    f.check('s1556 Dome of Serlyn fabricants per world');
    ctx.log("PASS: one fabricant per cycle in each world, and A's never reached B");
  }
}
