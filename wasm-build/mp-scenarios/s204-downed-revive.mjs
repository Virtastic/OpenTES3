// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s204 (OT3-294): DOWNED, AND HELD BACK UP. [rules] downed = true.
//   (a) B's blow takes A to zero: A is downed (overlay, bleed ring), not respawned. B walks up
//       and HOLDS Activate (real Space key) on the body for the full hold: A stands up where they
//       lay at 25 % health, protected -- a blow inside the protection window does nothing.
//   (b) A goes down again; B holds for a few seconds and lets go: A stays down, the bleed-out
//       resumed from where it paused (it did not run while the hold was on).
// Written without a run (no client bake in the authoring session): see the ticket's checklist.
// OT3-604 (sweep 4, 34ad269c, 2 lanes, clients at 0.25-0.5 fps): the timings were one frame wide.
//   The 3 s protection window ran out before A's page drew the indicator, let alone before a
//   duel and a blow; a 5 s hold had to be SEEN on A inside 5 s; the 3 s let-go hold could start
//   and end in one of B's frames; and the bleed check read A's last-published bleed (often the
//   value at the down), so the seconds bToBody took counted as "bled during the hold". Now: a
//   12 s hold, a 20 s protection window, a 90 s bleed-out, the let-go hold timed off the server
//   (revive_start, then release), and the pause measured on the server's clock.
import assert from 'node:assert/strict';
import { DOWNED_RULES, SPACE, STEP, twoPlayers, downA, bToBody, downedOf, bars, duel, reviverState, serverEvents } from './_downed.mjs';

const HOLD_SEC = 12;
const PROTECT_SEC = 20;
export const serverRules = DOWNED_RULES
  .replace('reviveHoldSec = 5', `reviveHoldSec = ${HOLD_SEC}`)
  .replace('reviveProtectSec = 3', `reviveProtectSec = ${PROTECT_SEC}`)
  .replace('bleedOutSec = [30, 30, 30, 30]', 'bleedOutSec = [90, 90, 90, 90]');
if (!serverRules.includes(`reviveHoldSec = ${HOLD_SEC}`) || !serverRules.includes(`reviveProtectSec = ${PROTECT_SEC}`) || !serverRules.includes('bleedOutSec = [90')) {
  throw new Error('s204: DOWNED_RULES changed shape');
}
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
  // Held until the SERVER completes it (its clock decides); the key press and release each wait
  // for one of B's frames, so a fixed hold just past holdMs could end short on the server.
  const revived0 = serverEvents(ctx, 'downed.revived', idA).length;
  const hold = b.keyHold(SPACE, HOLD_SEC * 1000 + 15_000, { until: () => serverEvents(ctx, 'downed.revived', idA).length > revived0 });
  await a.waitFor(`(function(){var d=JSON.parse(window.omw.state.downed||"{}");return !!(d.self&&d.self.held);})()`, HOLD_SEC * 1000 - 2_000, 'A sees "<B> is reviving you"')
    .catch(async (e) => { // OT3-278: say why B let go (the server log has it too: downed.revive_cancel clientCause)
      throw new Error(`${e.message}\n${await reviverState(b)}\nserver: ${(ctx.serverLogTail(1e9).match(/[^\n]*downed\.revive_[a-z]+[^\n]*/g) || []).slice(-4).join(' | ')}`);
    });
  const held = (await downedOf(a)).self;
  assert.ok(held.paused, 'the bleed ring is frozen while held');
  // OT3-294 follow-ups: the reviver is named by the server (byName) and the ring has a fixed size.
  assert.ok(held.held && held.held.by && held.held.by !== 'Someone', `A's reviver is named (${held.held && held.held.by})`);
  assert.ok(Number(held.bleedTotalMs) >= Number(held.bleedMs), `bleedTotalMs sizes the ring (${held.bleedTotalMs})`);
  await b.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return !!(d.revive&&d.revive.state==="holding");})()', 8_000, 'B\'s centre ring runs (server accepted the hold)');
  await hold;
  await a.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return d.on&&!d.self;})()', 10_000, 'A is up: no overlay');
  // Protection, FIRST (the window is PROTECT_SEC): A's death ended the duel, and without a duel the pvp
  // consent gate drops the blow anyway, which would prove nothing. So a fresh duel, then a blow
  // that only the protection window can refuse -- and the server must say that is why.
  // OT3-296: the engine's revive HUD draws the protection (reviveui.lua, mirrored as hudReviveDrawn).
  await a.waitFor(`JSON.parse(window.omw.state.hudReviveDrawn||'[]').some(function(t){ return /^Protected \\d+ s$/.test(t); })`, 5_000, 'the protected indicator shows');
  await duel(ctx, p);
  const dropsBefore = (ctx.serverLogTail(1e9).match(/target is downed or protected/g) || []).length;
  const hpProt = Number(await a.eval('window.omw.state.hp'));
  await b.cmd(`hitp:${idA}:5`);
  // The drop is the server's word, and B's command may wait a frame or two to be read.
  const dropUntil = Date.now() + 10_000;
  while ((ctx.serverLogTail(1e9).match(/target is downed or protected/g) || []).length <= dropsBefore) {
    if (Date.now() > dropUntil) {
      assert.fail('the server dropped the blow as "target is downed or protected" (not for want of consent)');
    }
    await ctx.sleep(250);
  }
  const revivedAt = serverEvents(ctx, 'downed.revived', idA).at(-1);
  assert.ok(revivedAt, 'the server logged downed.revived');
  const dropAt = serverEvents(ctx, 'combat.dropped').filter((e) => e.why === 'target is downed or protected').at(-1)?.t;
  assert.ok(!(dropAt - revivedAt.t > PROTECT_SEC * 1000), `the blow landed inside the protection window (${dropAt - revivedAt.t} ms after the revive)`);
  await ctx.sleep(1_000);
  assert.equal(Number(await a.eval('window.omw.state.hp')), hpProt, 'no damage inside the protection window');
  await a.waitFor('Number(window.omw.state.hp||"0") > 0', 10_000, 'A alive');
  ctx.log(`B's revive-complete toast: ${JSON.stringify((await downedOf(b)).msg)}`); // "+20 gold" when the helper credit was granted
  const up = await bars(a) ?? { c: Number(await a.eval('window.omw.state.hp')), b: 0 };
  const hpNow = Number(await a.eval('window.omw.state.hp'));
  ctx.log(`A up at hp ${hpNow} (peer bars ${JSON.stringify(up)})`);
  if (up.b > 0) assert.ok(Math.abs(up.c - Math.round(up.b * 0.25)) <= 2, `A stands at 25 % (${up.c}/${up.b})`);
  const posUp = JSON.parse(await a.eval('window.omw.state.pose||"null"'));
  assert.ok(Math.hypot(posUp.x - posDown.x, posUp.y - posDown.y) < 100, 'stood up where they lay (no teleport)');
  // Past the protection window (on the server's clock) before the next down.
  const protectLeft = revivedAt.t + PROTECT_SEC * 1000 + 1_000 - Date.now();
  if (protectLeft > 0) await ctx.sleep(protectLeft);

  // ---- (b) let go mid-hold: still down, the bleed resumed ---------------------------------
  await downA(ctx, p, { duel: false }); // the protection test's duel is still on (nobody fell)
  const down2 = serverEvents(ctx, 'downed.down', idA).at(-1);
  assert.ok(down2, 'the server logged the second downed.down');
  await bToBody(ctx, p);
  // Timed off the server: B lets go only once the server has started the hold (a short key hold
  // can begin and end inside one of B's frames, and then nothing was ever held).
  const starts0 = serverEvents(ctx, 'downed.revive_start', idA).length;
  const cancels0 = serverEvents(ctx, 'downed.revive_cancel', idA).length;
  // B lets go 4 s after the server started the hold (cap: 2 s short of completing it).
  let startedAt = 0;
  await b.keyHold(SPACE, HOLD_SEC * 1000 - 2_000, { until: () => {
    if (!startedAt && serverEvents(ctx, 'downed.revive_start', idA).length > starts0) startedAt = Date.now();
    return startedAt > 0 && Date.now() - startedAt >= 4_000;
  } });
  if (!startedAt) throw new Error(`timeout waiting for: the server starts B's second hold (downed.revive_start)\n${await reviverState(b)}`);
  const cancelUntil = Date.now() + 15_000;
  while (serverEvents(ctx, 'downed.revive_cancel', idA).length <= cancels0) {
    if (Date.now() > cancelUntil) throw new Error('timeout waiting for: the server cancels the hold B let go (downed.revive_cancel)');
    await ctx.sleep(250);
  }
  assert.ok(serverEvents(ctx, 'downed.revived', idA).length === 1, 'the let-go hold did not complete');
  const start2 = serverEvents(ctx, 'downed.revive_start', idA).at(-1);
  const cancel2 = serverEvents(ctx, 'downed.revive_cancel', idA).at(-1);
  await a.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return !!(d.self&&!d.self.held&&!d.self.paused);})()', 15_000, 'the hold ended and the bleed runs again');
  // Read at once: the reason line is a 4 s message, and A's snapshot only ages from here.
  const after = (await downedOf(a)).self;
  const readAt = Date.now();
  // The reason line is the engine panel's (OT3-296); the page's live region says the same.
  const whyDrawn = await a.waitFor(`JSON.parse(window.omw.state.hudReviveDrawn||'[]').some(function(t){ return /let go/.test(t); })`, 3_000, 'the engine draws the reason')
    .then(() => true, () => false);
  const why = whyDrawn ? 'let go' : String(await a.eval("window.omw.state.hudReviveDrawn||'[]'"));
  ctx.log(`A's live region: ${await a.eval('document.getElementById("omw-dn-live").textContent')}`);
  // A's bleed as the cancel left it = the down's bleed minus the time NOT held (server clock),
  // less whatever ran between the cancel and this read (a later re-publish ages it).
  const pausedMs = cancel2.t - start2.t;
  const runMs = (cancel2.t - down2.t) - pausedMs;
  const sinceMs = Math.max(0, readAt - cancel2.t);
  const bled = Number(down2.bleedMs) - Number(after.bleedMs);
  ctx.log(`down ${down2.bleedMs} ms; held ${pausedMs} ms; ran ${runMs} ms (+${sinceMs} ms to the read); A's bleed after the release ${after.bleedMs} ms (bled ${bled})`);
  assert.ok(pausedMs >= 2_500, `the server held the hold for a while (${pausedMs} ms)`);
  assert.ok(bled <= runMs + sinceMs + 1_500, `the bleed did not run during the ${pausedMs} ms hold (bled ${bled} ms; ${runMs} ms unheld before the cancel, ${sinceMs} ms since)`);
  assert.equal(await a.eval('document.getElementById("omw-downed").classList.contains("on")'), true, 'A stays down');
  assert.match(why, /let go/, 'the reason is shown in plain words');
  assert.ok(/downed\.revive_cancel/.test(ctx.serverLogTail(1e9)), 'the server logged the cancel');
  void idB;
  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
}
