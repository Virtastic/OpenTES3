// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1557: A CLAN VAMPIRE'S ONE-SHOT ModRestoration 75 REACHES THE SHARED ACTOR ONCE, HOWEVER MANY
// FRIENDS ARRIVE (OT3-1063 finding 124 OT3-1588, widened by finding 125 OT3-1589).
// Read from Morrowind.esm (pinned by server/test/s1557plan.test.ts): the ten Aundae vampires of
// Ashmelech carry Vampire_Aundae, whose `if ( done == 0 )` block adds the vampire spells and runs
// `ModRestoration 75`, then sets its local `done` to 1. The script is client class (it reads the
// player's spells and the journal), so each client runs its own copy with its own `done`: before
// 124 every friend's arrival (and every relog) sent the shared vampire +75 again.
// Finding 147 (OT3-1063): booted INTO the lair (?start=Ashmelech), the cell's scripts ran before the
// join (no class table yet: everything runs, nothing is ordered) and before the peer held the
// cell, so 0 of 10 vampires were ordered on f694ab05 and the run proved nothing. Each friend now
// boots outside, in Ashmelech's exterior 2,19, and walks through its door after the join, as a
// player arrives; the engine keeps an order made before the holder's mark for the mark.
// Asserted (no party; A walks into Ashmelech, B walks in 45 s later, both toughened):
//   1. A's arrival forwards one Restoration order for at least half the vampires
//      (world.script_order kind stat, script vampire_aundae, by key).
//   2. After B's arrival and 45 s more, no vampire has more than one forwarded Restoration order,
//      and the server dropped at least one of B's as mod_applied.
//   3. No Lua error on either client.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "2,19" boots outside the door (door:enter finds it
// from DOOR, ex_velothi_loaddoor_01, read from Morrowind.esm); the peer holds the
// cell while A is in it (orders go to a holder, never to the reporter); toughen keeps both up.
// RETAIL DATA + managed peer + the scanner's tables with [sharing] scriptClasses. Needs a peer
// rebuild with findings 124 and 125. Unrun at commit time (node --check and s1557plan.test.ts only).
import { toughen } from './_journey.mjs';
import { BOOT, SCRIPT_CLASSES_RULES, scriptClassesEnv, srvEvents, waitClasses } from './_phase.mjs';
import { findings, skipped } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = scriptClassesEnv;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;

export const LAIR = 'Ashmelech';
export const OUTSIDE = '2,19';
/** Ashmelech's load door in 2,19 (Morrowind.esm, s1557plan.test.ts pins it). */
export const DOOR = { x: 18415, y: 158065, z: 988 };
export const VAMPIRES = 10;
const SCRIPT = 'vampire_aundae';

const isRes = (e) => e.kind === 'stat' && String(e.script ?? '').toLowerCase() === SCRIPT;
/** Forwarded Restoration orders per vampire key. */
const forwarded = (ctx) => {
  const by = new Map();
  for (const e of srvEvents(ctx, 'world.script_order').filter(isRes)) by.set(e.key, (by.get(e.key) ?? 0) + 1);
  return by;
};
const dropped = (ctx, c) => srvEvents(ctx, 'world.script_order_dropped')
  .filter((e) => isRes(e) && e.why === 'mod_applied' && e.from === c.name).length;

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  const boot = { ...BOOT, startCell: OUTSIDE };
  const inLair = (c) => c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(LAIR.toLowerCase())}`, 60_000, `${c.name} walks into ${LAIR}`);
  // Joined with the class table first, then through the door: the lair's scripts first run now.
  const arrive = async (c) => {
    await waitClasses(c);
    await toughen(ctx, c, 3);
    await c.cmd(`snapto:${DOOR.x + 120},${DOOR.y},${DOOR.z + 60}`);
    await ctx.sleep(2_000);
    await c.cmd('door:enter');
    await inLair(c);
  };

  const a = await ctx.launchClient('va-a', '', boot);
  await arrive(a);
  await ctx.sleep(45_000);
  const afterA = forwarded(ctx);
  if (afterA.size < VAMPIRES / 2) f.add(`A's arrival forwarded Restoration orders for ${afterA.size} of ${VAMPIRES} vampires: the run proves nothing`);
  ctx.log(`A in ${LAIR}: ${afterA.size} vampires restored`);

  const b = await ctx.launchClient('va-b', '', boot);
  await arrive(b);
  await ctx.sleep(45_000);
  for (const [key, n] of forwarded(ctx)) {
    if (n > 1) f.add(`vampire ${key}: ${n} Restoration orders forwarded (finding 124: +75 per friend)`);
  }
  if (dropped(ctx, b) < 1) f.add("none of B's Restoration orders was dropped as mod_applied (B's copy never ran, or it went through)");

  for (const c of [a, b]) {
    const errs = c.luaErrors();
    if (errs.length) f.add(`${c.name}: Lua errors:\n${errs.join('\n')}`);
  }
  f.check('s1557 clan vampires restored once');
  ctx.log('PASS: each Ashmelech vampire took ModRestoration 75 once for two friends');
}
