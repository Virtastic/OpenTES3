// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s204 (OT3-294): DOWNED, AND HELD BACK UP. [rules] downed = true.
//   (a) B's blow takes A to zero: A is downed (overlay, bleed ring), not respawned. B walks up
//       and HOLDS Activate (real Space key) on the body for the full 5 s: A stands up where they
//       lay at 25 % health, protected -- a blow inside the 3 s window does nothing.
//   (b) A goes down again; B holds for 3 s and lets go: A stays down, the bleed-out resumed from
//       where it paused (it did not run while the hold was on).
// Written without a run (no client bake in the authoring session): see the ticket's checklist.
import assert from 'node:assert/strict';
import { DOWNED_RULES, SPACE, STEP, twoPlayers, downA, bToBody, downedOf, bars, duel, reviverState } from './_downed.mjs';

export const serverRules = DOWNED_RULES;
export const managedPeer = true;
export const bootTimeoutMs = 420_000;

export default async function run(ctx) {
  const p = await twoPlayers(ctx);
  const { a, b, idA, idB } = p;
  await b.waitFor('window.omw.state.pvp === "true"', STEP, 'pvp on (the kill is a player blow)');

  // ---- (a) a full hold stands A up -----------------------------------------------------
  await downA(ctx, p);
  const posDown = JSON.parse(await a.eval('window.omw.state.pose||"null"'));
  await bToBody(ctx, p);
  const hold = b.keyHold(SPACE, 5_600); // a little past holdMs: completion is on the server clock
  await a.waitFor(`(function(){var d=JSON.parse(window.omw.state.downed||"{}");return !!(d.self&&d.self.held);})()`, 5_000, 'A sees "<B> is reviving you"')
    .catch(async (e) => { // OT3-278: say why B let go (the server log has it too: downed.revive_cancel clientCause)
      throw new Error(`${e.message}\n${await reviverState(b)}\nserver: ${(ctx.serverLogTail(1e9).match(/[^\n]*downed\.revive_[a-z]+[^\n]*/g) || []).slice(-4).join(' | ')}`);
    });
  const held = (await downedOf(a)).self;
  assert.ok(held.paused, 'the bleed ring is frozen while held');
  // OT3-294 follow-ups: the reviver is named by the server (byName) and the ring has a fixed size.
  assert.ok(held.held && held.held.by && held.held.by !== 'Someone', `A's reviver is named (${held.held && held.held.by})`);
  assert.ok(Number(held.bleedTotalMs) >= Number(held.bleedMs), `bleedTotalMs sizes the ring (${held.bleedTotalMs})`);
  await b.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return !!(d.revive&&d.revive.state==="holding");})()', 3_000, 'B\'s centre ring runs (server accepted the hold)');
  await hold;
  await a.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return d.on&&!d.self;})()', 5_000, 'A is up: no overlay');
  // Protection, FIRST (the window is 3 s): A's death ended the duel, and without a duel the pvp
  // consent gate drops the blow anyway, which would prove nothing. So a fresh duel, then a blow
  // that only the protection window can refuse -- and the server must say that is why.
  assert.equal(await a.eval('document.getElementById("omw-protect").classList.contains("on")'), true, 'the protected indicator shows');
  await duel(ctx, p);
  const dropsBefore = (ctx.serverLogTail(1e9).match(/target is downed or protected/g) || []).length;
  const hpProt = Number(await a.eval('window.omw.state.hp'));
  await b.cmd(`hitp:${idA}:5`);
  await ctx.sleep(1_000);
  assert.equal(Number(await a.eval('window.omw.state.hp')), hpProt, 'no damage inside the protection window');
  assert.ok((ctx.serverLogTail(1e9).match(/target is downed or protected/g) || []).length > dropsBefore,
    'the server dropped the blow as "target is downed or protected" (not for want of consent)');
  assert.ok(/downed\.revived/.test(ctx.serverLogTail(1e9)), 'the server logged downed.revived');
  await a.waitFor('Number(window.omw.state.hp||"0") > 0', 5_000, 'A alive');
  ctx.log(`B's revive-complete toast: ${JSON.stringify((await downedOf(b)).msg)}`); // "+20 gold" when the helper credit was granted
  const up = await bars(a) ?? { c: Number(await a.eval('window.omw.state.hp')), b: 0 };
  const hpNow = Number(await a.eval('window.omw.state.hp'));
  ctx.log(`A up at hp ${hpNow} (peer bars ${JSON.stringify(up)})`);
  if (up.b > 0) assert.ok(Math.abs(up.c - Math.round(up.b * 0.25)) <= 2, `A stands at 25 % (${up.c}/${up.b})`);
  const posUp = JSON.parse(await a.eval('window.omw.state.pose||"null"'));
  assert.ok(Math.hypot(posUp.x - posDown.x, posUp.y - posDown.y) < 100, 'stood up where they lay (no teleport)');
  await ctx.sleep(2_500); // past the protection window before the next down

  // ---- (b) let go after 3 s: still down, the bleed resumed --------------------------------
  await downA(ctx, p, { duel: false }); // the protection test's duel is still on (nobody fell)
  await bToBody(ctx, p);
  const before = (await downedOf(a)).self.bleedMs;
  await b.keyHold(SPACE, 3_000);
  await a.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return !!(d.self&&!d.self.held&&!d.self.paused);})()', 3_000, 'the hold ended and the bleed runs again');
  const after = (await downedOf(a)).self;
  ctx.log(`bleed before the hold ${before} ms, after release ${after.bleedMs} ms`);
  assert.ok(after.bleedMs > before - 2_500, `the bleed did not run during the 3 s hold (${before} -> ${after.bleedMs})`);
  assert.equal(await a.eval('document.getElementById("omw-downed").classList.contains("on")'), true, 'A stays down');
  assert.match(String(await a.eval('document.getElementById("omw-dn-why").textContent')), /let go/, 'the reason is shown in plain words');
  assert.ok(/downed\.revive_cancel/.test(ctx.serverLogTail(1e9)), 'the server logged the cancel');
  void idB;
  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
}
