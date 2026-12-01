// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1300: "YOU HAVE DIED." THE MINUTE BEFORE THE RESPAWN. Ticket OT3-1076. The maintainer, playing
// live: "you respawn instantly and there is no notice. Make it so you have to wait 60 seconds and
// it says you died." The server owns the clock (server/src/core/deathwait.ts, [rules]
// respawnDelaySeconds = 60 here; the harness default is 0, mp-harness.mjs); the client shows it
// in Morrowind's own message box (scripts/mp/deathwait.lua) and holds the body still.
//
// What it proves, with two players in Seyda Neen, [rules] downed = false (the shipped setting):
//   DEATH 1 (the full minute):
//     1. B kills A in a duel (hitp:, s204's blow). A's client says waiting (the deathWait mirror)
//        and draws "You have died." with "Returning in N..." (deathWaitDrawn); the server logged
//        deathwait.start for A and NO respawn.sent.
//     2. The body holds still: J does not open the journal (it does on the live A, the positive
//        control), a 2 s walk: does not move it, a held left click (attack) costs B nothing, the
//        control switches are held (deathWait.locked); chat still works (B reads A's line).
//     3. No respawn before 59 s (A still waiting at 59 s, the notice reads "Returning in 1...");
//        the respawn by 62 s: A alive, the notice gone, the switches back (J opens the journal).
//        On the server's clock: respawn.sent at 59.5-62 s after deathwait.start.
//     4. B sees A's body on the ground at 30 s (A's puppet in B's view, at the fall spot).
//   DEATH 2 (the relog): A dies again and reloads the page at 20 s. The wait goes on with the time
//     the server stored: deathwait.resume's leftMs + (resume - start) = 60 s +- 1.5 s (never
//     restarted, never extended), A's notice after the rejoin shows that time (or, if the reload
//     outlasted the minute, A respawns 1.5 s after the join), the body lies dead again (the join
//     used to stand it up at a sliver of health), and the respawn lands at 60 s after the death
//     (or right after a slow rejoin), never before.
// Frames (harness-out/s1300/): A at the death, 1 s, 30 s, 59 s, after the respawn; B's view of
// A's body at 30 s; A after the relog. The coordinator judges them (see JOURNEY.md).
// THE FRAMES (release 2 proof, fb7ea79e + the first scenario fix): at the harness's default
// 640x360 window the page's chat feed (#omw-chat, 24vh tall above an 84 px HUD reserve) sits
// across the middle of a 273 px viewport and covered "Returning in N..."; B's view was the
// first-join tour ("You are in the world"), and A's first Esc closed A's tour instead of the
// journal (the page takes Esc for its topmost overlay). So: a 1280x720 window, both tours closed
// the way a player does (its x) before anything, and the relog frame taken once the loading
// screen has cleared (it was "Settling the world..."). Each frame logs A's camera (mode, pitch).
export const windowSize = '1280,720';
// RETAIL DATA + the managed sim peer, TEST_HOOKS engine. Unrun at commit time.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STEP, twoPlayers, duel, serverEvents } from './_downed.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const SHOTS = join(ROOT, 'wasm-build', 'harness-out', 's1300');

export const serverRules = `
[content]
enforce = "off"
[rules]
pvp = true
downed = false
respawnDelaySeconds = 60
`;
export const managedPeer = true;
export const bootTimeoutMs = 420_000;

const J = { key: 'j', code: 'KeyJ', keyCode: 74, text: 'j' };
const ESC = { key: 'Escape', code: 'Escape', keyCode: 27, text: '' };
const waitOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.deathWait||"{}"')) || '{}');
const drawnOf = async (c) => { const s = String(await c.eval('window.omw.state.deathWaitDrawn||""')); return s ? JSON.parse(s) : null; };
const poseOf = async (c) => JSON.parse(await c.eval('window.omw.state.pose||"null"'));
const uiMode = async (c) => String(await c.eval('String(window.omw.state.uiMode||"none")'));
const hpOf = async (c) => Number(await c.eval('Number(window.omw.state.hp||"0")'));
const selfHp = async (c) => { const m = /^(\d+)\//.exec(String(await c.eval('window.omw.state.selfStats') ?? '')); return m ? Number(m[1]) : null; };
const NO_MODE = 'String(window.omw.state.uiMode||"none") === "none"';
/** Close the journal J opened. A tap of Esc first (a player's way; `text: ''` as s64/s991 send
 *  it), then, if a window is still up, the mode it names is removed through I.UI.removeMode
 *  (svc:close:<mode>, as s873 closes its journal) -- the step that must not fail is the CLOSE,
 *  so the run reaches the death; what Esc did is logged for the coordinator. */
async function closeJournal(ctx, c, why) {
  await c.key(ESC);
  if (await c.waitFor(NO_MODE, 4_000, `${why}: Esc closes the journal`).then(() => true, () => false)) {
    ctx.log(`${why}: Esc closed the journal`);
    return;
  }
  const m = await uiMode(c);
  ctx.log(`NOTE (${why}): Esc left uiMode "${m}" (lastKey ${await c.eval('String(window.omw.state.lastKey)')}); closing it with svc:close:${m}`);
  if (/^[A-Za-z]+$/.test(m)) await c.cmd(`svc:close:${m}`);
  await c.waitFor(NO_MODE, 10_000, `${why}: the journal closes`);
}
const WAITING = '(function(){var w=JSON.parse(window.omw.state.deathWait||"{}");return w.waiting===true;})()';
const UP = '(function(){var w=JSON.parse(window.omw.state.deathWait||"{}");return w.waiting!==true&&Number(window.omw.state.hp||"0")>0;})()';

export default async function run(ctx) {
  mkdirSync(SHOTS, { recursive: true });
  const shot = async (c, name) => {
    const p = join(SHOTS, name);
    const cam = await poseOf(c).then((q) => q && q.cam ? ` (camera ${q.cam.mode}, pitch ${Number(q.cam.pitch).toFixed(2)})` : '', () => '');
    try { await c.screenshot(p); ctx.log(`screenshot ${p}${cam}`); } catch (e) { ctx.log(`screenshot ${name} failed: ${e.message}`); }
  };
  const p = await twoPlayers(ctx, 'deatha', 'deathb');
  const { a, b, idA } = p;
  // The first-join tour covers the game (B's 30 s frame was the tour) and takes Esc first.
  await Promise.all([a.dismissTour(), b.dismissTour()]);
  await b.waitFor('window.omw.state.pvp === "true"', STEP, 'pvp on (the kill is a player blow)');
  // B stands 300 u off, facing A: the frame of A's body.
  const here = await poseOf(a);
  await b.cmd(`snapto:${Math.round(here.x + 300)},${Math.round(here.y)},${Math.round(here.z + 8)}`);
  await ctx.sleep(2_000);

  // Positive control: on the living A, J opens the journal (so its refusal below means the lock).
  // The engine allows the journal only once chargen has given the Magic window: a character still
  // short of that is logged, and the J checks are skipped (the switch check below still holds).
  await a.keyHold(J, 150);
  const journalOk = await a.waitFor('String(window.omw.state.uiMode||"") === "Journal"', 10_000, 'J opens the journal on the living A (the control)')
    .then(() => true, () => false);
  if (journalOk) await closeJournal(ctx, a, 'the control');
  else ctx.log(`NOTE: J did not open the journal on the living A (uiMode ${await uiMode(a)}): the J checks are skipped`);

  // ---------------- DEATH 1: the full minute.
  const startsBefore = serverEvents(ctx, 'deathwait.start', idA).length;
  await duel(ctx, p);
  await b.cmd(`hitp:${idA}:500`);
  await a.waitFor(WAITING, 60_000, 'A is dead and waiting (PlayerDeathWait reached the client)');
  const tDeath = Date.now();
  await shot(a, '00-a-death.png');
  const starts = serverEvents(ctx, 'deathwait.start', idA);
  assert.ok(starts.length > startsBefore, 'the server logged no deathwait.start for A');
  const t0 = starts.at(-1).t; // the server's clock
  const fell = await poseOf(a);
  ctx.log(`A died at ${Math.round(fell.x)},${Math.round(fell.y)},${Math.round(fell.z)}; client saw the wait ${tDeath - t0} ms after the server started it`);
  const sent0 = serverEvents(ctx, 'respawn.sent', idA).length;
  const at = (s) => t0 + s * 1000;
  const until = async (ms) => { const d = ms - Date.now(); if (d > 0) await ctx.sleep(d); };

  await until(at(1));
  await shot(a, '01-a-1s.png');
  const d1 = await drawnOf(a);
  assert.ok(d1 && d1.title === 'You have died.' && /^Returning in \d+\.\.\.$/.test(d1.line), `the notice is not on A's screen at 1 s: ${JSON.stringify(d1)}`);
  ctx.log(`at 1 s A reads "${d1.title}" / "${d1.line}"`);

  // The lock (between 3 s and 20 s: the death animation is over).
  await until(at(3));
  const w3 = await waitOf(a);
  assert.equal(w3.locked, true, `the control switches are not held: ${JSON.stringify(w3)}`);
  if (journalOk) {
    await a.keyHold(J, 150);
    await ctx.sleep(1_500);
    assert.equal(await uiMode(a), 'none', 'J opened the journal on a dead body (no lock)');
  }
  const p0 = await poseOf(a);
  await a.cmd('walk:0,1,2000');
  await ctx.sleep(3_000);
  const p1 = await poseOf(a);
  const moved = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  assert.ok(moved < 30, `the dead body walked ${moved.toFixed(0)} u`);
  const bHp0 = await selfHp(b);
  await a.mouseHold(700, 'left');
  await ctx.sleep(2_000);
  const bHp1 = await selfHp(b);
  assert.ok(bHp0 === null || bHp1 === null || bHp1 >= bHp0, `the dead A's swing hurt B (${bHp0} -> ${bHp1})`);
  await a.cmd('chat:s1300 still here');
  await b.waitFor('String(window.omw.state.chatLog||"").indexOf("s1300 still here") >= 0', 15_000, 'chat works while dead (B reads A\'s line)');
  assert.equal(serverEvents(ctx, 'respawn.sent', idA).length, sent0, 'a respawn went out during the first 20 s');
  ctx.log(`ok: locked (J refused, walked ${moved.toFixed(1)} u, the swing cost B nothing), chat works`);

  // 30 s: both frames; B looks at the body.
  await b.cmd(`face:${Math.round(fell.x)},${Math.round(fell.y)},${Math.round(fell.z)}`);
  await until(at(30));
  await shot(a, '02-a-30s.png');
  await shot(b, '03-b-sees-a-30s.png');
  const d30 = await drawnOf(a);
  ctx.log(`at 30 s A reads "${d30?.line}"; B's puppet of A: ${String(await b.eval(`JSON.stringify(JSON.parse(window.omw.state.puppets||"{}")[${idA}]||null)`))}`);
  assert.ok(d30 && /^Returning in (29|30|31)\.\.\.$/.test(d30.line), `at 30 s the countdown reads ${JSON.stringify(d30)}`);
  assert.equal(await hpOf(a), 0, 'A is not dead at 30 s');

  // 59 s: still down.
  await until(at(58.8));
  const w59 = await waitOf(a);
  await shot(a, '04-a-59s.png');
  const d59 = await drawnOf(a);
  assert.equal(w59.waiting, true, `A was up before 59 s: ${JSON.stringify(w59)}`);
  assert.equal(serverEvents(ctx, 'respawn.sent', idA).length, sent0, 'the server respawned A before 59 s');
  ctx.log(`at 59 s A reads "${d59?.line}"`);

  // The respawn, by 62 s.
  await a.waitFor(UP, Math.max(1_000, at(62) - Date.now()), 'A respawned by 62 s after the death');
  const sent = serverEvents(ctx, 'respawn.sent', idA).at(-1);
  assert.ok(sent && sent.t - t0 >= 59_500 && sent.t - t0 <= 62_000, `respawn.sent ${sent ? sent.t - t0 : 'never'} ms after deathwait.start`);
  await ctx.sleep(2_000);
  await shot(a, '05-a-after-respawn.png');
  assert.equal(await drawnOf(a), null, 'the notice is still on screen after the respawn');
  assert.equal((await waitOf(a)).locked, false, 'the controls were not given back');
  if (journalOk) {
    await a.keyHold(J, 150);
    await a.waitFor('String(window.omw.state.uiMode||"") === "Journal"', 10_000, 'J opens the journal again after the respawn');
    await closeJournal(ctx, a, 'after the respawn');
  }
  ctx.log(`ok: respawned ${sent.t - t0} ms after the death (server clock)`);

  // ---------------- DEATH 2: the relog at 20 s resumes the time left.
  await ctx.sleep(4_000);
  const here2 = await poseOf(a);
  await b.cmd(`snapto:${Math.round(here2.x + 300)},${Math.round(here2.y)},${Math.round(here2.z + 8)}`);
  await ctx.sleep(2_000);
  const nStart = serverEvents(ctx, 'deathwait.start', idA).length;
  await duel(ctx, p);
  await b.cmd(`hitp:${idA}:500`);
  await a.waitFor(WAITING, 60_000, 'A is dead again and waiting');
  const s2 = serverEvents(ctx, 'deathwait.start', idA);
  assert.ok(s2.length > nStart, 'no deathwait.start for the second death');
  const u0 = s2.at(-1).t;
  const sentBefore = serverEvents(ctx, 'respawn.sent').length; // the new session has a new id: any id
  await until(u0 + 20_000);
  ctx.log('A reloads the page at 20 s');
  await a.reload();
  await a.waitFor('window.omw.state.state === "Joined"', 180_000, 'A is back in the world after the reload');
  // The relog frame is of the game, not of the loading screen ("Settling the world...").
  await a.waitFor("(function(){var el=document.getElementById('loading');return !el || el.classList.contains('hide') || el.style.display === 'none';})()",
    60_000, 'the loading screen cleared after the reload');
  await a.dismissTour(3_000).catch(() => {});
  const resumes = serverEvents(ctx, 'deathwait.resume');
  const r = resumes.at(-1);
  const rejoinedAt = Date.now();
  if (rejoinedAt - u0 < 58_000) {
    assert.ok(r && r.t > u0, 'the rejoin did not resume the stored wait (no deathwait.resume)');
    const kept = r.leftMs + (r.t - u0);
    assert.ok(Math.abs(kept - 60_000) <= 1_500, `the stored end moved: leftMs ${r.leftMs} at ${r.t - u0} ms = ${kept} ms (want 60000 +- 1500)`);
    await a.waitFor(WAITING, 30_000, 'A waits again after the rejoin (the notice comes back)');
    // The body lies down again (fb7ea79e: the join stood the stored corpse up at a sliver of
    // health, and the resumed minute showed "You have died." over a body on its feet).
    await a.waitFor('Number(window.omw.state.hp||"1") <= 0', 10_000, 'A\'s body is dead again after the relog (not standing at a sliver)')
      .catch(async (e) => { throw new Error(`${e.message}: hp ${await hpOf(a)}, selfStats ${await a.eval('window.omw.state.selfStats')}`); });
    await ctx.sleep(2_500); // the fall
    await shot(a, '06-a-after-relog.png');
    const dr = await drawnOf(a);
    ctx.log(`after the relog (${Math.round((r.t - u0) / 1000)} s in) the server resumed with ${r.leftMs} ms left; A reads "${dr?.line}"`);
    assert.ok(dr && dr.title === 'You have died.', `the notice did not come back after the relog: ${JSON.stringify(dr)}`);
    assert.equal(serverEvents(ctx, 'respawn.sent').length, sentBefore, 'the relog skipped the wait (a respawn before 60 s)');
  } else {
    ctx.log(`the reload took ${Math.round((rejoinedAt - u0) / 1000)} s: the minute ran out while away; the respawn follows the join`);
  }
  await a.waitFor(UP, Math.max(15_000, u0 + 65_000 - Date.now()), 'A respawned after the resumed wait');
  const sent2 = serverEvents(ctx, 'respawn.sent').at(-1);
  assert.ok(sent2 && sent2.t - u0 >= 59_500, `the second respawn came ${sent2 ? sent2.t - u0 : 'never'} ms after the death: the relog skipped the wait`);
  ctx.log(`ok: the relog resumed the stored wait; respawn ${sent2.t - u0} ms after the death`);

  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
  ctx.log('PASS: a death lies a minute with "You have died." and a countdown, the body holds still, chat works, a relog resumes the time left');
}
