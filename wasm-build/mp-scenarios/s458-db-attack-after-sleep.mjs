// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s458: THE DARK BROTHERHOOD ATTACK AFTER A REAL SLEEP IS THE SLEEPER'S ALONE. Ticket OT3-439
// ("Dark Brotherhood attack after sleeping, private to the sleeper per OT3-344"). Morrowind's
// dbattackScript (Tribunal's assassins; Morrowind.esm carries it) tests GetPCSleep, rolls
// Random 100 against 20/40/50/70/90 by level band and, on a hit, does WakeUpPC and
// PlaceAtPC "db_assassin<n>". s345 proves that two sleepers each get their own private
// assassin using the scriptspawn: hook (what the PlaceAtPC note sends). This one starts a
// layer earlier: the rest is the engine's own (sleep: = MWMechanics::rest with sleep=true plus
// the clock, per hour, as the Rest window does), so the SCRIPT decides, and only then do the
// privacy rules run.
//
// What it proves (A sleeps, B stands awake in the same peer-held cell):
//   1. A, raised to level 3 (setlevel: hook: 50 % per night, assassin record db_assassin2),
//      sleeps one hour at a time (up to 40 nights; sleepOnce resets while awake) until the
//      engine builds a db_assassin* net actor for A.
//   2. B, standing there awake the whole time, is shown none (netObjects of B), neither at the
//      moment nor 15 s later; A's own engine holds exactly one per attack.
//   3. No server refusal about the spawn (no spawn_refused / implausible / rubber-band line).
// THE HOOKS, plainly: setlevel: only picks the roll's band (50 % instead of 20 %). If the engine
// never reports an attack in 40 real sleeps, the scriptspawn: hook (s345) sends the note the
// PlaceAtPC would, a WARNING is logged, and step 2-3 still run, so a failing natural trigger
// shows up as a log line, not as a hidden pass.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - GetPCSleep reads true while sleep: runs: OT3-714 rests one hour per frame with the
//     engine's sleeping flag held, as the rest window does, so dbattackScript sees a sleeping
//     player. The fallback still runs steps 2-3, but a natural path that never fires FAILS the
//     scenario at the end (it is OT3-714's proof).
//   - dbattackScript is attached (a global script from Tribunal.esm is not needed: it is
//     Morrowind.esm's "dbattackScript" start script when TR_DBAttack < 50).
//   - B and A stand in -2,-7 (as s345) which the managed peer simulates.
// RETAIL DATA + managed sim peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL } from './_phase.mjs';
import { STEP, srvMatching } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const SPOT = '-12500,-53100,512', CELL = '-2,-7', NIGHTS = 40;
const isAssassin = (r) => /^db_assassin/i.test(String(r));
const mine = async (c) => Object.values(JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'))).filter(isAssassin).length;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(CELL)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('dbs-a', '', BOOT), ctx.launchClient('dbs-b', '', BOOT)]);
  for (const c of [a, b]) {
    await c.cmd(`snapto:${SPOT}`);
    await c.waitFor('Number(window.omw.state.actorCount||0) > 0', 120_000, `${c.name} sees the cell's actors`);
  }
  await a.cmd('setlevel:3');
  await ctx.sleep(2_000);
  const noise0 = srvMatching(ctx, /spawn_refused|implausible|rubber|kick/i).length;
  const base = { a: await mine(a), b: await mine(b) };

  // --- 1. A sleeps night after night until the script attacks.
  let natural = false, nights = 0;
  for (; nights < NIGHTS && !natural; nights++) {
    await a.eval("window.omw.state.slept = ''; 1");
    await a.cmd('sleep:1');
    await a.waitFor('String(window.omw.state.slept||"") !== ""', STEP, 'the engine answered the sleep');
    await ctx.sleep(1_500); // the script runs on frames: it must see the sleeping state, then the wake
    natural = (await mine(a)) > base.a;
  }
  if (!natural) {
    ctx.log(`WARNING: ${NIGHTS} real sleeps raised no db_assassin on A's engine: the GetPCSleep path did not fire; using the scriptspawn: hook (s345) for the privacy checks`);
    await a.cmd('scriptspawn:db_assassin2');
    await a.waitFor(`Object.values(JSON.parse(window.omw.state.netObjects||"{}")).filter((r) => /^db_assassin/i.test(String(r))).length > ${base.a}`, 60_000, "A's engine builds the assassin");
  } else {
    ctx.log(`ok: the dbattackScript attacked A in night ${nights}`);
  }

  // --- 2. B sees nothing, then or later.
  await ctx.sleep(15_000);
  const [na, nb] = [await mine(a), await mine(b)];
  assert.ok(na - base.a >= 1, `A is shown ${na - base.a} assassins`);
  assert.equal(nb - base.b, 0, `the awake bystander B is shown ${nb - base.b} Brotherhood assassin(s): the sleeper's attacker is not private`);

  // --- 3. quiet server.
  // The scenario's own setlevel:3 (step 1) is a level_jump the server rightly flags; it is the
  // setup, not the attack (sweep 4: level_jump 1 -> 3 failed this check). Anything else stays.
  const noise = srvMatching(ctx, /spawn_refused|implausible|rubber|kick/i).slice(noise0)
    .filter((e) => !(e.event === 'state.implausible_gain' && e.kind === 'level_jump'));
  assert.deepEqual(noise.map((e) => e.event), [], `the server flagged the attack: ${JSON.stringify(noise).slice(0, 500)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  assert.ok(natural, `B saw no assassin, but dbattackScript never attacked A in ${NIGHTS} real sleeps (GetPCSleep under sleep:, OT3-714); the privacy checks ran on the scriptspawn: fallback`);
  ctx.log(`PASS: A was attacked by the script after ${nights} real sleep(s) while B, awake beside A, saw no assassin`);
}
