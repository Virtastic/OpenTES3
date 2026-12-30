// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2036: AN EVENING ON THE ROAD, WITH A LOST LINK, A DEATH AND A COMPANION (OT3-2375). Two players who are strangers to
// each other, one verdict line for each finding (_verdicts.mjs). About 10 minutes, both boots included.
//
//   Seyda Neen, together.
//     767  Fargoth walks with A. A's connection drops for a second while B's quest shows and hides Vodunius in the same
//          street. A is back and walks twice up and down the street: Fargoth comes along, as he did before the drop.
//          Old build: the simulator has A in everybody's world and Fargoth stands where he was.
//   Then each goes their own way, at the same time.
//   A (a teleporter):
//     808  Mark in Balmora's Guild of Mages, then into the entry of Hircine's maze: Recall is cast there (the magicka is
//          spent) and A is still in the maze. In the wilds the same Recall brings A to the mark.
//          Old build: TribunalMain has teleporting on, the first Recall takes A out of the hunt.
//     801  That Recall went from the wilds into a town building. A dies in it and stands up in Balmora.
//          Old build: the wilds were saved as "Balmora", and A stands up beside Addamasartus.
//     695  A script held A's controls at the death (DisablePlayerControls, as Hircine's ring does while it fades).
//          Standing up again A walks with the real keys. Old build: "off" is put back and no key moves A.
//   B (a quester):
//     1159 Bivale Teneran takes Rasha's five shirts and pays the Belt of Iron Will over a dead link; B reloads the page.
//          Stage 100, the belt there, the shirts gone, on the page and in the server's record.
//          Old build: stage 100, no belt, five shirts, and nobody pays twice.
//          RED on the Christmas build (OT3-2292, the engine's Lua): the page is right and does not tell its pack, so the record keeps five shirts and has no belt.
//          Seen twice on 65b8c54f, 24 December. A page that is wrong itself is another fault: it was right there.
//     11592 The other half of OT3-2292, no new page: B drinks two of three potions over a dead link, and the same page comes back. The record says one within 40 s,
//          while B touches nothing. RED on the Christmas build: the record stays at three, and the two drunk ones are back at the next login. Found by reading, never seen.
//          NOT JUDGED when the server had heard of the potions before the link was back.
//          The mend of both (40f8b255f, the engine's Lua) is in the join, not on ot3-january: a build of this branch alone is red here like the Christmas one.
//     986  B, a werewolf, has Hircine's first quest dream (BM_Ceremony2 10) while the link is dead, and is back on the same
//          page. After the ritual (stage 50) the next night brings the dream's end, stage 100.
//          Old build: the server's dreamcount 0 is written over the script's 1 and no later night brings it.
//
// SEAMS (logged): the recruit by follow: in a real conversation (s1337), B's quest by setenabled: (s206), the way between
// the places by PositionCell/Position, the death by a script's ModCurrentHealth (OT3-622), Rasha's half of the errand (stage 30, the shirts), the
// disease (PCWerewolf 1, StartScript WereChangeScript, firstdream 1), the siege (BM_SkaalAttack 30) and the ritual (50).
// NOT PROVEN HERE: 767 needs B's quest to fall between A's leaving and coming back with no 2 s look of the server in
// between; the scenario drops the link until the server's log says so (six tries), else the finding is NOT JUDGED.
// NEEDS: retail data with Tribunal and Bloodmoon, the managed peer, TEST_HOOKS, engine and server with OT3-2030, 2072, 2173,
// 2265, 2292 and 2328. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, FARGOTH, SCRIPT_CLASSES_RULES, SEYDA, VODUNIUS, rowOf, scriptClassesEnv, seydaPair, srvEvents, standingExpr, waitSrv } from './_phase.mjs';
import { LONG, STEP, cellOf, dist, give, poseOf, reloadPage, toughen } from './_journey.mjs';
import { countOf, pickTopic, stageExpr, teachTopic } from './_dialogue.mjs';
import { converse } from './_contract.mjs';
import { goToCompanion } from './_companion.mjs';
import { prepareCast } from './_spell.mjs';
import { closeWindows, heldByPeer, snapTo } from './_dayone.mjs';
import { globalByHook, jump, runLine, seam, stageByHook } from './_trib.mjs';
import { hourOf, isNight, restTo, stage0, wereChange, wereSettled } from './_bm2.mjs';
import { invCount, markAs, recordUntil } from './_systems.mjs';
import { noLuaErrors, skipWithoutBloodmoon, storedStage } from './_solstheim.mjs';
import { S, W } from './_realfight.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
export const serverEnv = scriptClassesEnv;
// A death lies 8 s: only a death wait takes the controls (695). A rest moves the sleeper's own night only (986).
export const serverRules = SCRIPT_CLASSES_RULES + '\n[rules]\ndowned = false\nrespawnDelaySeconds = 8\nrestSky = "personal"\n';

/** Two path grid points of Seyda Neen's street with a straight edge between them (Morrowind.esm PGRD). */
export const STREET = [{ x: -10545, y: -71065, z: 203 }, { x: -11126, y: -71041, z: 208 }];
export const HALL = { cell: 'Balmora, Guild of Mages', at: { x: -254, y: 8, z: 40 }, via: 'in_hlaalu_loaddoor_01' }; // s1338's landing
export const MAZE = { cell: 'Solstheim, Mortrag Glacier: Entry', at: { x: -11, y: -135, z: -107 }, via: 'ex_dae_door_load_oval' }; // where Hircine puts the hunted
export const WILD = { cell: '-1,-9', at: { x: -6735, y: -67063, z: 377 }, via: 'ex_cave_door_01' }; // outside Addamasartus
export const SHOP = { cell: 'Ald-ruhn, Bivale Teneran: Clothier', at: { x: -12, y: -104, z: -40 }, who: 'bivale teneran' };
export const ERRAND = { quest: 'mv_traderlate', open: 30, done: 100, topic: "rasha's shirts", info: '4398001642310675', shirt: 'exquisite_shirt_01_rasha', n: 5, belt: 'belt of iron will' }; // s1990's
export const SIP = { id: 'p_restore_fatigue_b', had: 3, left: 1 };
export const HOUSE = { cell: "Skaal Village, The Blodskaal's House", at: { x: 0, y: 200, z: 40 }, via: 'furn_com_cauldron_02' }; // s724's, nobody lives there
export const DREAM = { script: 'WereChangeScript', quest: 'bm_ceremony2', dreamt: 10, ritual: 50, end: 100, siege: ['bm_skaalattack', 30] };
const MARK_B = 2036, DROPS = 6;
const KEYS = [W, S, { key: 'a', code: 'KeyA', keyCode: 65 }, { key: 'd', code: 'KeyD', keyCode: 68 }];

export const CLAIMS = {
  767: 'a connection that dropped for a moment leaves the companion with its player',
  808: "a Recall inside Hircine's maze does not take the hunted out",
  801: 'who dies after a Recall into a town building stands up in that town',
  695: 'who dies while a script holds the controls can walk after standing up',
  1159: "a page reloaded on a dead link keeps the reward of the line just heard",
  11592: 'what was used up over a dead link is gone from the record as well, and does not come back',
  986: "a link lost on the night of a dream does not end Bloodmoon's werewolf quests",
};

/** One finding: what cannot be set up is NOT JUDGED, what the check then finds is its verdict. */
async function judge(v, n, what, setup, check) {
  let got;
  try { got = await setup(); } catch (e) { v.skip(n, `${what}: could not be set up: ${String(e?.message ?? e).split('\n')[0].slice(0, 300)}`); return false; }
  return v.beat([n], what, () => check(got));
}

// ---------------------------------------------------------------- the link
const playerId = async (c) => Number(await c.eval('window.omw.state.playerId||0'));
/** Nothing the page sends arrives any more, as on a link that died without a word (s1707, s2018). A reload ends it. */
const mute = (c) => c.eval(`(function(){if(!window.__s2036){window.__s2036=true;var o=WebSocket.prototype.send;WebSocket.prototype.send=function(d){if(window.__s2036mute)return;return o.call(this,d);};}window.__s2036mute=true;return 1;})()`);
const unmute = (c) => c.eval('window.__s2036mute = false; 1');
/** The transport goes and the page's own redial brings the player back (s391, s1801). */
async function dropAndResume(c, id0 = null) {
  const old = id0 ?? await playerId(c);
  await c.cmd('netdrop');
  await c.waitFor(`window.omw.state.state === "Joined" && Number(window.omw.state.playerId||0) > 0 && Number(window.omw.state.playerId) !== ${old}`, 90_000, `${c.name} is back in the world on a new session`);
  await c.waitFor('window.omw.state.baselineReady === "1" && window.omw.state.journalSynced === "true"', LONG, `${c.name} has everything back`);
  return { old, now: await playerId(c), road: String(await c.eval('window.omw.state.authPath')) };
}
/** The client holds a returned player on the logged-out spot for a few seconds: a move inside that is undone (scriptMove). */
const mayMove = (ctx, c) => c.waitFor('String(window.omw.state.restoreHold||"") !== "1"', 20_000, 'the hold is over').catch(() => ctx.log(`  (${c.name}: the hold still reads on after 20 s)`));
const confirmed = (c, what) => c.waitFor('window.omw.state.outboxDepth === "0"', LONG, `${c.name}: the server has ${what}`);

// ---------------------------------------------------------------- 767
/** How far Fargoth must have come on a walk that takes A `far` units away from him: he stops about 250 u behind (24 December: 248), so
 *  a short walk moves him little. Who stands still moves nothing. */
export const mustCome = (far) => Math.max(60, Math.min(250, far - 280));
/** The end of the street that is farther from `p`: only a walk away from him shows that he follows. */
export const farEnd = (p) => STREET.reduce((x, y) => (dist(y, p) > dist(x, p) ? y : x));
/** `a` walks to `to`; true once Fargoth has come mustCome() and stands within 320 u of `a`. */
async function comesAlong(ctx, a, to, ms = 40_000) {
  const from = await rowOf(a, FARGOTH.id);
  assert.ok(from, 'Fargoth is not on A\'s screen');
  const need = mustCome(dist(from, to));
  await snapTo(ctx, a, to, { cell: SEYDA, within: 200, what: 'the next corner of the street' });
  let q = from, me = to;
  for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(1_000)) {
    q = (await rowOf(a, FARGOTH.id)) ?? q;
    me = (await poseOf(a)) ?? me;
    if (dist(q, me) < 320 && dist(q, from) >= need) { ctx.log(`Fargoth came ${Math.round(dist(q, from))} u (${Math.round(need)} asked) and stands ${Math.round(dist(q, me))} u from A`); return true; }
  }
  ctx.log(`Fargoth moved ${Math.round(dist(q, from))} u of ${Math.round(need)} asked and stands ${Math.round(dist(q, me))} u from A after ${ms / 1000} s`);
  return false;
}
async function recruit(ctx, a) {
  const start = await rowOf(a, FARGOTH.id);
  assert.ok(start && !start.dead, 'Fargoth stands in Seyda Neen on A\'s screen');
  await a.cmd(`snapto:${Math.round(start.x + 80)},${Math.round(start.y)},${Math.round(start.z + 8)}`);
  await ctx.sleep(4_000);
  for (let n = 1; ; n++) {
    await a.cmd(`dlg:${FARGOTH.id}`);
    if (await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, 'A talks to Fargoth').then(() => true, () => false)) break;
    assert.ok(n < 3, `A never got a word with Fargoth (${await a.eval('window.omw.state.dialogueLock||""')})`);
    await ctx.sleep(3_000);
  }
  await ctx.sleep(500);
  const id = await playerId(a);
  await a.cmd(`follow:${FARGOTH.id}`);
  await a.cmd('dlg:release');
  await waitSrv(ctx, 'phase.escort', (ev) => ev.find((e) => e.refKey === FARGOTH.key && Number(e.player) === id), STEP, 'Fargoth walks with A, in A\'s own world');
  await goToCompanion(ctx, a, FARGOTH.id, start);
}
const at = (e) => Date.parse(e.ts);
/** Drops A's link while B's quest hides and shows Vodunius; what the server's log says of the gap. */
async function dropBesideAStranger(ctx, a, b) {
  let on = true, n = 0;
  const quest = (async () => { for (; on || n % 2; n++) { await b.cmd(`setenabled:${VODUNIUS.id}:${n % 2}`); await ctx.sleep(120); } })();
  let r;
  try { await ctx.sleep(400); r = await dropAndResume(a); } finally { on = false; await quest.catch((e) => ctx.log(`  (B's quest: ${e.message})`)); }
  const left = srvEvents(ctx, 'player.leave_world').find((e) => e.id === r.old), back = srvEvents(ctx, 'player.join_world').find((e) => e.id === r.now);
  assert.ok(left && back, `the server did not log A leaving (${r.old}) and coming back (${r.now})`);
  const between = (e) => at(e) > at(left) && at(e) < at(back);
  const steps = srvEvents(ctx, 'phase.capture').filter((e) => e.refKey === VODUNIUS.key && between(e)).length;
  const looked = srvEvents(ctx, 'phase.escort_end').filter((e) => e.refKey === FARGOTH.key && between(e)).length;
  ctx.log(`A was away ${at(back) - at(left)} ms (${r.road}); B's quest did ${steps} thing(s) meanwhile, the server's look ended the walk ${looked}x`);
  return steps > 0 && looked === 0;
}

// ---------------------------------------------------------------- A
const inCell = (c, cell) => c.eval(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(cell.toLowerCase())}`);
const magicka = async (c) => Number(String(await c.eval('window.omw.state.selfMagicka||""')).split('/')[0]);
/** One cast with the use key, the pool filled first (s452); true when the magicka was spent or `ok` holds. */
async function cast(ctx, c, ok = async () => false, tries = 6) {
  const pool = c.mpPool || 100;
  for (let i = 0; i < tries; i++) {
    await c.cmd(`setmp:${pool}`);
    await c.waitFor(`Number(String(window.omw.state.selfMagicka||"").split("/")[0]) >= ${pool - 1}`, STEP, 'the magicka is full').catch(() => ctx.log(`  (${c.name}: the pool is not full; casting anyway)`));
    await c.cmd('press:500');
    await ctx.sleep(2_500);
    if (await ok() || await magicka(c) < pool - 5) return true;
  }
  return false;
}
/** How far the real walking keys take `c`: the longest of four strides, ending at the first real one. */
async function stride(ctx, c) {
  await closeWindows(ctx, c);
  await c.eval(`document.getElementById('canvas').focus()`);
  let best = 0;
  for (const key of KEYS) {
    const p = await poseOf(c);
    await c.keyHold(key, 900);
    await ctx.sleep(600);
    best = Math.max(best, dist(await poseOf(c), p));
    if (best > 40) break;
  }
  return Math.round(best);
}

async function teleporter(ctx, v, a) {
  // --- the mark, and the maze.
  await v.need('A into the Guild of Mages', async () => {
    await jump(ctx, a, VODUNIUS.id, HALL.cell, HALL.at, 'the strider to Balmora is not played');
    await heldByPeer(a, HALL.cell);
  });
  await v.need("A's Mark", async () => {
    await prepareCast(a, ctx, 'mark', 'mysticism');
    assert.ok(await cast(ctx, a), 'the Mark was never cast (no magicka spent)');
    await a.cmd('learnspell:recall');
  });
  let held = null; // did the maze keep A? null = the spell was never cast there
  await v.need('A into the maze and out again', async () => {
    await jump(ctx, a, HALL.via, MAZE.cell, MAZE.at, "Hircine's hunt is s725's");
    await ctx.sleep(3_000); // the scripts of this place have had their frames
    await a.cmd('stance:spell');
    if (await cast(ctx, a, async () => !(await inCell(a, MAZE.cell)))) {
      await ctx.sleep(6_000);
      held = await inCell(a, MAZE.cell);
      ctx.log(`the Recall in the maze: A is in "${await cellOf(a)}"`);
    }
    // --- the wilds.
    const via = held === false ? HALL.via : MAZE.via;
    seam(ctx, a, 'outside Addamasartus by Position (no door leads out of the maze)');
    await runLine(ctx, a, via, `Player->Position ${WILD.at.x} ${WILD.at.y} ${WILD.at.z} 0`);
    await a.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(WILD.cell)}`, LONG, 'A stands in the wilds');
    await ctx.sleep(4_000);
  });
  await a.cmd('stance:spell');
  const home = await cast(ctx, a, () => inCell(a, HALL.cell)) && await a.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(HALL.cell.toLowerCase())}`, STEP, 'A is back at the mark').then(() => true, () => false);
  if (held === null) v.skip(808, 'the Recall was never cast in the maze');
  else if (!home) v.skip(808, 'the same Recall did not work in the wilds either');
  else await v.beat([808], 'Recall in the maze, then in the wilds', () => assert.ok(held, 'the Recall took A out of the maze: the hunt is open and no door leads back'));
  if (!home) await v.need('A to Balmora without the spell', () => jump(ctx, a, WILD.via, HALL.cell, HALL.at, 'the Recall failed; the way is as sudden for the server'));
  await ctx.sleep(3_000);

  // --- the death.
  await a.cmd('stance:none');
  const free = await stride(ctx, a);
  seam(ctx, a, 'DisablePlayerControls (Hircine\'s ring while the screen fades)');
  await runLine(ctx, a, HALL.via, 'DisablePlayerControls');
  await ctx.sleep(1_000);
  const bound = await stride(ctx, a);
  ctx.log(`the keys took A ${free} u before the script and ${bound} u under it`);
  const n = srvEvents(ctx, 'respawn.sent').length, id = await playerId(a);
  seam(ctx, a, 'the killing blow by Player->ModCurrentHealth -1000');
  await v.need('A dies and stands up', async () => {
    await runLine(ctx, a, HALL.via, 'Player->ModCurrentHealth -1000'); // not sethp:0: the simulator rules the bars (s2187 on 60271e3a)
    await a.waitFor('JSON.parse(window.omw.state.deathWait||"{}").waiting === true', STEP, 'A is dead and waits');
    await waitSrv(ctx, 'respawn.sent', (ev) => ev.slice(n).find((e) => Number(e.id) === id), LONG, 'the server stood A up');
    await a.waitFor('JSON.parse(window.omw.state.deathWait||"{}").waiting !== true && Number(window.omw.state.hp||"0") > 0', STEP, 'A stands again');
    await ctx.sleep(4_000);
  });
  await v.beat([801], 'the death after the Recall', async () => {
    const e = srvEvents(ctx, 'respawn.sent').slice(n).find((x) => Number(x.id) === id);
    ctx.log(`A stands up in "${await cellOf(a)}" (${e.via}, ${e.cellKey})`);
    assert.match(await cellOf(a), /^balmora, /i, `A died in Balmora and stands in "${await cellOf(a)}" (the place A recalled from is ${WILD.cell})`);
  });
  if (free <= 40 || bound > 15) v.skip(695, `the keys took A ${free} u free and ${bound} u under the script: the check says nothing here`);
  else await v.beat([695], 'walking after the death', async () => {
    let far = 0;
    for (let i = 0; i < 3 && far <= 40; i++) far = await stride(ctx, a);
    ctx.log(`after standing up the keys took A ${far} u`);
    assert.ok(far > 40, `no key moves A after standing up (${far} u)`);
  });
}

// ---------------------------------------------------------------- B
const errand = async (c) => ({ stage: await stage0(c, ERRAND.quest), shirts: await countOf(c, ERRAND.shirt), belts: await countOf(c, ERRAND.belt) });
const PAID = { stage: ERRAND.done, shirts: 0, belts: 1 };
const isPaid = (s) => Object.entries(PAID).every(([k, n]) => s[k] === n);

async function quester(ctx, v, b) {
  // --- the last line before the page is closed.
  await judge(v, 1159, 'the hand-in on a dead link and the reload', async () => {
    await stageByHook(ctx, b, ERRAND.quest, ERRAND.open, "Rasha's half of the errand is not played");
    await jump(ctx, b, VODUNIUS.id, SHOP.cell, SHOP.at, 'the way to Ald-ruhn is not played');
    seam(ctx, b, `${ERRAND.n} ${ERRAND.shirt} by give: (Rasha's)`);
    await give(ctx, b, ERRAND.shirt, ERRAND.n);
    await b.waitFor(standingExpr(SHOP.who), 180_000, `B sees ${SHOP.who}`);
    await confirmed(b, 'the errand');
    const had = await recordUntil(ctx, MARK_B, (d) => invCount(d, ERRAND.shirt) === ERRAND.n);
    assert.equal(invCount(had, ERRAND.shirt), ERRAND.n, 'the server never had the five shirts: nothing to lose');
    await teachTopic(b, ERRAND.topic);
    const talk = await converse(ctx, b, SHOP.who, [], { keepOpen: true });
    assert.ok((talk.topics ?? []).includes(ERRAND.topic), `${SHOP.who} does not offer "${ERRAND.topic}" (${JSON.stringify(talk.topics)})`);
    await mute(b);
    ctx.log("B's link is dead from here on");
    await pickTopic(b, ERRAND.topic, { expectInfo: ERRAND.info });
    await b.waitFor(stageExpr(ERRAND.quest, ERRAND.done), STEP, `${SHOP.who} wrote ${ERRAND.quest} ${ERRAND.done}`);
    await ctx.sleep(1_500); // the pack is looked at a quarter of a second later (the document's "Left")
    const before = await errand(b);
    assert.ok(isPaid(before), `the hand-in itself went wrong: ${JSON.stringify(before)}`);
    assert.ok(Number(await b.eval('window.omw.state.outboxDepth||0')) > 0, 'the link was not dead: the server confirmed the line');
    return before;
  }, async (before) => {
    await reloadPage(b);
    let s;
    for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(1_000)) if (isPaid(s = await errand(b))) break;
    assert.ok(isPaid(s), `after the reload B has ${JSON.stringify(s)}, was ${JSON.stringify(before)}`);
    await ctx.sleep(6_000);
    assert.ok(isPaid(s = await errand(b)), `six seconds later B has ${JSON.stringify(s)}`);
    const kept = (d) => storedStage(d, ERRAND.quest) === ERRAND.done && invCount(d, ERRAND.belt) === 1 && invCount(d, ERRAND.shirt) === 0;
    const d = await recordUntil(ctx, MARK_B, kept);
    assert.ok(kept(d), `the server's record: stage ${storedStage(d, ERRAND.quest)}, ${invCount(d, ERRAND.belt)} belt(s), ${invCount(d, ERRAND.shirt)} shirt(s)`);
  });
  const linkBack = async () => { // a setup that stopped with the link still dead
    if (!await b.eval('window.__s2036mute === true')) return;
    await unmute(b);
    await v.need("B's link is back", () => dropAndResume(b));
  };
  await linkBack();

  // --- used up over a dead link, and the same page comes back.
  const inRecord = async (want, ms) => invCount(await recordUntil(ctx, MARK_B, (d) => invCount(d, SIP.id) === want, ms), SIP.id);
  await judge(v, 11592, 'two potions on a dead link', async () => {
    await closeWindows(ctx, b);
    await mayMove(ctx, b);
    assert.equal(await countOf(b, SIP.id), 0, `B has ${SIP.id} already`);
    seam(ctx, b, `${SIP.had} ${SIP.id} by give:`);
    await give(ctx, b, SIP.id, SIP.had);
    assert.equal(await inRecord(SIP.had, 40_000), SIP.had, 'the server never had the potions');
    const id0 = await playerId(b);
    await mute(b);
    for (let i = SIP.left; i < SIP.had; i++) { await b.cmd(`use:${SIP.id}`); await ctx.sleep(1_500); }
    assert.equal(await countOf(b, SIP.id), SIP.left, 'B did not drink them');
    await ctx.sleep(4_000); // a use is told at once, into the dead link; one that got through is in the record 1.5 s later
    assert.equal(await inRecord(SIP.had, 0), SIP.had, 'the server heard of it: the link was not dead');
    return id0;
  }, async (id0) => {
    await unmute(b);
    const r = await dropAndResume(b, id0);
    const [page, record] = [await countOf(b, SIP.id), await inRecord(SIP.left, 40_000)];
    ctx.log(`B is back (${r.road}); ${SIP.id}: ${page} in the pack, ${record} in the record`);
    assert.equal(page, SIP.left, `the page got back what B drank: ${page} in the pack`);
    assert.equal(record, SIP.left, `the record still has ${record}: what B drank is back at the next login`);
  });
  await linkBack();

  // --- the wolf's night.
  await v.need("B into the Blodskaal's House", async () => {
    await closeWindows(ctx, b);
    await mayMove(ctx, b);
    const via = await inCell(b, SHOP.cell) ? SHOP.who : VODUNIUS.id; // still in Seyda Neen when the errand never began
    await jump(ctx, b, via, HOUSE.cell, HOUSE.at, 'the sea to Solstheim is not played; nobody lives here to see the change');
  });
  await judge(v, 986, 'the dream on a dead link', async () => {
    if (isNight(await hourOf(b))) await restTo(ctx, b, 9);
    await stageByHook(ctx, b, ...DREAM.siege, "the siege of the village is s723's");
    await globalByHook(ctx, b, 'PCWerewolf', 1, "the three days of the disease are s724's");
    seam(ctx, b, `StartScript ${DREAM.script}, and its first change is behind B (firstdream 1)`);
    await runLine(ctx, b, HOUSE.via, `StartScript ${DREAM.script}`);
    await runLine(ctx, b, HOUSE.via, `set ${DREAM.script}.firstdream to 1`);
    const locals = (d) => d?.scriptVars?.[DREAM.script.toLowerCase()];
    const d = await recordUntil(ctx, MARK_B, (x) => locals(x)?.firstdream === 1);
    assert.equal(locals(d)?.firstdream, 1, `the server does not hold the script's numbers: ${JSON.stringify(locals(d))}`);
    assert.equal(await stage0(b, DREAM.quest), 0, 'B has dreamt already');

    const hour = await hourOf(b);
    await b.cmd(`rest:${Math.max(1, Math.round((22 - hour + 24) % 24))}`);
    for (const until = Date.now() + 15_000; Date.now() < until && !isNight(await hourOf(b));) await ctx.sleep(150);
    assert.ok(isNight(await hourOf(b)), `no night came (hour ${await hourOf(b)})`);
    await ctx.sleep(700); // the rest itself is out
    const id0 = await playerId(b);
    await mute(b);
    assert.equal(await stage0(b, DREAM.quest), 0, 'the dream came before the link was dead: nothing was tested');
    ctx.log(`night (${(await hourOf(b)).toFixed(1)}), B's link is dead`);
    await b.waitFor(stageExpr(DREAM.quest, DREAM.dreamt), LONG, `the dream (${DREAM.quest} ${DREAM.dreamt})`);
    assert.equal((await wereChange(ctx, b))?.vars?.dreamcount, 1, 'the dream set dreamcount 1');
    return id0;
  }, async (id0) => {
    await unmute(b);
    const r = await dropAndResume(b, id0);
    await ctx.sleep(5_000); // what the server has of the script has been laid over it by now, if at all
    ctx.log(`B is back (${r.road}); dreamcount ${(await wereChange(ctx, b))?.vars?.dreamcount}`);
    assert.equal(await stage0(b, DREAM.quest), DREAM.dreamt, 'the dream\'s own stage was lost with the link');

    await stageByHook(ctx, b, DREAM.quest, DREAM.ritual, "the ritual at the stones is s1464's");
    await restTo(ctx, b, 8);
    await wereSettled(ctx, b, 'the morning after');
    await restTo(ctx, b, 22);
    await b.waitFor(stageExpr(DREAM.quest, DREAM.end), 90_000, `the next night's dream (${DREAM.quest} ${DREAM.end})`).catch(async () => {
      const w = await wereChange(ctx, b);
      throw new Error(`the next night brought no end of the dream: ${DREAM.quest} is ${await stage0(b, DREAM.quest)}, dreamcount ${w?.vars?.dreamcount}, B's quests as a werewolf are over (${JSON.stringify(w?.vars)})`);
    });
  });
}

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS), t0 = Date.now(), clock = (what) => ctx.log(`${what} (${Math.round((Date.now() - t0) / 1000)} s)`);
  await v.play(async () => {
    const [a, b] = await v.need('both in Seyda Neen', () => seydaPair(ctx, ['road-a', 'road-b']));
    await v.need('both settled', async () => {
      for (const c of [a, b]) {
        await c.waitFor('window.omw.state.baselineReady === "1" && window.omw.state.journalSynced === "true"', 120_000, `${c.name} is settled`);
        await c.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 120_000, `${c.name}: the peer reports the bars`);
        await c.waitFor(standingExpr(VODUNIUS.id), LONG, `${c.name} sees ${VODUNIUS.id}`);
        await c.dismissTour().catch(() => {});
      }
      await markAs(b, MARK_B);
    });
    clock('both are in Seyda Neen');

    // --- 767. B gets the wolf's health (986) while A finds a companion.
    const tough = toughen(ctx, b, 2).catch((e) => ctx.log(`  (B stays as weak as B is: ${e.message})`));
    await judge(v, 767, 'a dropped link and a companion', async () => {
      try {
        await recruit(ctx, a);
        await snapTo(ctx, a, STREET[1], { cell: SEYDA, within: 200, what: 'the street' });
        await ctx.sleep(4_000);
        assert.ok(await comesAlong(ctx, a, STREET[0]), 'Fargoth does not follow A even before the drop');
      } finally { await tough; }
      for (let n = 1; !await dropBesideAStranger(ctx, a, b); n++) {
        assert.ok(n < DROPS, `in ${DROPS} drops B's quest never fell into A's absence alone`);
        await ctx.sleep(6_000); // the server starts the walk again
      }
    }, async () => {
      await ctx.sleep(6_000); // the copy goes over to the new session within a look or two
      await mayMove(ctx, a);
      const q = await rowOf(a, FARGOTH.id);
      assert.ok(q, 'Fargoth is gone from A\'s screen after the drop');
      await a.cmd(`snapto:${Math.round(q.x + 60)},${Math.round(q.y + 60)},${Math.round(q.z + 8)}`); // beside him, as goToCompanion
      await ctx.sleep(4_000);
      // Two walks, each to the end farther from him: one alone can be as short as 90 u for him.
      for (const n of [1, 2]) assert.ok(await comesAlong(ctx, a, farEnd((await rowOf(a, FARGOTH.id)) ?? q)), `the link dropped for a moment and Fargoth no longer follows A (walk ${n} after it)`);
    });
    await b.cmd(`setenabled:${VODUNIUS.id}:1`);
    clock('the two part');

    // --- each their own way. (Fargoth goes along to Balmora; the maze leaves companions outside, finding 814.)
    const ways = await Promise.allSettled([teleporter(ctx, v, a).then(() => clock("A's road is done")), quester(ctx, v, b).then(() => clock("B's road is done"))]);
    for (const w of ways) if (w.status === 'rejected') throw w.reason;
    noLuaErrors(a, b);
  });
  ctx.log('PASS: the evening on the road: the link, the maze, the death, the hand-in and the dream');
}
