// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2158: A QUEST'S FIGHT, LEFT AND TAKEN UP AGAIN (OT3-1063 finding 1378, OT3-2588). Karrod's duel (TR_Champion 70).
// KarrodMovement orders `karrod->StartCombat Player` once and stops itself. A player who left found him calm behind barred
// doors. The server now keeps that order (server/src/core/calledout.ts) and gives it again when they are back.
// One client, about 9 minutes, script classes on. One verdict line for each way of leaving, and each way begins its own
// fight if the one before it left none, so a failure hides nothing:
//   VERDICT 13781  RECALL, cast with the use key (Mark was cast in the Reception Area).
//   VERDICT 13782  DEATH: A falls to him, stands up in the throne room itself (Mournhold has no outdoors) and walks up to him.
//   VERDICT 25440  ... and until then he leaves A alone: 15 s where A stood up, no health lost (finding 2544, OT3-3454).
//   VERDICT 13783  RELOAD (F5) in the throne room.
//      Back in the throne room: he attacks A, who has not struck him since; the server says it gave the order again
//      (quest.fight_again, forwarded); then A strikes him, and there is no bounty.
//   VERDICT 13784  WON: A strikes until he yields (KarrodBeaten), Recalls out, comes back and stands beside him for 25 s:
//      no health lost, no further order, and A's stored record keeps no fight.
// WITHOUT THE FIX 13781, 13782 and 13783 FAIL with "Karrod did not touch A"; 13784 passes with and without it (it is there
// so that the fix does not overdo it). A way that was not reached, or during which his copy never went away
// (phase.fork_end), reads NOT JUDGED, and the run fails.
// WEAK ON PURPOSE, said here: during the duel his script calms the five guards for A (finding 188), so nobody might
// report a blow at a calm Karrod either. "No bounty" is a check that must hold, not the proof; the proof is that he fights.
// SEAMS (logged): quest: TR_Bamz 100, TR_Champion 20 and 70; gvar: KarrodFightStart 2 and 3 (the day's wait and the King's
// two answers, s714 plays them); StartScript on the King; PositionCell for the door between the two rooms; sethp: (upwards), a script's loss (_orders.mjs), hitn:.
// IF THE COURT'S SIX WALKS DO NOT END in 90 s (never seen in a run: s1748), the script's own line is run as that script
// (mwscriptas:) and the log says so: finding 1378 is about what comes after the order, whoever waited for it.
// ASSUMPTIONS ONLY A RUN CAN CONFIRM: the Reception Area is a valid ?start= cell; Karrod reaches A within 45 s; a
// character with about 340 health, refilled before each press, stands long enough for a Recall. On 65b8c54f the Recall never took
// in 8 presses under his blows: A now casts it from the far end of the room, before he is there.
// ONE RULE IS NOT PRODUCTION'S: combatLogLingerSec 0 (15 there), so that a reload in the fight is a reload and not a death.
// RETAIL DATA (Morrowind + Tribunal) + real tables + managed peer + TEST_HOOKS + a peer image with OT3-2588. Unrun.
import assert from 'node:assert/strict';
import { BOOT, SCRIPT_CLASSES_RULES, hitUntil, realTables, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { LONG, STEP, barsOf, cellOf, globalOf, hasExpr, inCellExpr, poseOf, reloadPage, toughen } from './_journey.mjs';
import { goodbye } from './_dialogue.mjs';
import { snapTo } from './_dayone.mjs';
import { prepareCast } from './_spell.mjs';
import { MARK, MARKS, globalByHook, inDialogue, jump, runLine, seam, skipped, stageByHook, stored } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';
import { loseHealth } from './_orders.mjs';
import { settledAfterRespawn } from './_probe.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
/** A body whose page closes in a fight stays 15 s and can be killed (OT3-278); that would turn 13783 into 13782. */
export const serverRules = SCRIPT_CLASSES_RULES + '\n[limits]\ncombatLogLingerSec = 0\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 16 * 60_000;
export const HALL = 'Mournhold, Royal Palace: Reception Area', THRONE = 'Mournhold, Royal Palace Throne Room';
/** Where the hall's door to the throne room puts a player (Tribunal.esm), and that door's record. */
/** FAR_END: the other end of the room, by the door behind the King (its path grid, 3,-1070). */
export const THRONE_AT = { x: 1, y: 995, z: -44 }, FAR_END = { x: 3, y: -1000, z: -110 }, HALL_DOOR = 'in_mh_door_02';
const KING = 'king hlaalu helseth', KARROD = 'karrod', KARROD_AT = { x: -188, y: -49, z: -93 }, QUEST = 'tr_champion';
const FIGHTS_MS = 45_000, WALKS_MS = 90_000, CALM_MS = 25_000;

/** The peer's word, every 3 s or so. */
const ALIVE = 'Number(String(window.omw.state.selfStats||"0").split("/")[0]) > 0';
const bounty = async (c) => Number(await c.eval('Number(window.omw.state.bounty||"0")'));
const deaths = (ctx, c) => srvEvents(ctx, 'player.death').filter((e) => e.name === c.name).length;
const again = (ctx) => srvEvents(ctx, 'quest.fight_again').filter((e) => e.result === 'forwarded').length;
const forksOver = (ctx) => srvEvents(ctx, 'phase.fork_end').length;

/** One return, judged: null, or why it is no pass. */
export function judgeReturn({ hurt, orders, bounty: owed }) {
  if (!hurt) return `Karrod did not touch A for ${FIGHTS_MS / 1000} s (orders given again: ${orders})`;
  if (orders < 1) return 'A was hurt, but the server gave no order again: somebody or something else struck';
  return owed > 0 ? `a blow at Karrod was a crime (bounty ${owed})` : null;
}

/** True when `c` loses health, or falls, within `ms`. `c` does nothing meanwhile. */
async function isAttacked(ctx, c, ms) {
  const fell = deaths(ctx, c);
  let top = (await barsOf(c))?.c ?? 0;
  for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(500)) {
    if (deaths(ctx, c) > fell) { ctx.log(`  ${c.name} fell (health was ${top})`); return true; }
    const now = (await barsOf(c))?.c;
    if (now === undefined) continue;
    if (now < top - 3) { ctx.log(`  ${c.name}'s health ${top} -> ${now}`); return true; }
    top = Math.max(top, now); // a fill still coming in
  }
  return false;
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: the class table needs the real tables (play/mwdata scan)'); return; }
  const v = verdicts(ctx, {
    13781: "a quest's opponent fights on after a Recall (finding 1378)",
    13782: "a quest's opponent fights on after a death (finding 1378)",
    25440: 'whoever fell to him is left alone until they walk up to him (finding 2544)',
    13783: "a quest's opponent fights on after a page reload (finding 1378)",
    13784: 'once he is beaten he leaves the player alone (finding 1378)',
  });
  await v.play(async () => {
    const a = await ctx.launchClient('duellist', '', { ...BOOT, startCell: HALL });
    let full = 0, fallen = 0;
    const fill = async () => { await a.cmd(`sethp:${full}`); await a.waitFor(`Number(String(window.omw.state.selfStats||"").split("/")[0]) >= ${full - 15}`, 15_000, 'health filled').catch(() => {}); };
    /** Recall by the use key, from wherever A stands, to the mark in the hall. */
    const ready = async () => { await a.cmd('learnspell:recall'); await a.cmd('stance:spell'); }; // learnspell: selects it
    const recall = async () => {
      for (let i = 0; i < 8; i++) {
        if (i > 0 || (await a.eval('window.omw.state.stance')) !== 'spell') await ready();
        await a.cmd(`sethp:${full}`); // he hits for 24 to 90 (bladepiece_01, Strength 150)
        await a.cmd(`setmp:${a.mpPool}`);
        await ctx.sleep(700); // the top-up is its own claim (s452)
        // Then away from him, to the other end of the room, and at once: where A came in is where he stands already (26 December: eight presses there, a blow every two seconds, and the magicka of one paid for nothing).
        if (await a.eval(inCellExpr(THRONE))) await snapTo(ctx, a, (await poseOf(a)).y > 0 ? FAR_END : THRONE_AT, { cell: THRONE, within: 300, what: 'the far end of the room' });
        await a.cmd('press:500');
        if (await a.waitFor(inCellExpr(HALL), 4_000, 'the Recall').then(() => true, () => false)) return;
        // magicka lower than the pool: the spell was paid for, so a blow, a fizzle or a Mark that never held; still full: the press was not heard
        ctx.log(`  Recall ${i + 1}: still here, magicka ${await a.eval('window.omw.state.selfMagicka||""')}, health ${await a.eval('window.omw.state.selfStats||""')}`);
      }
      throw new Error(`A's Recall never took: still in "${await cellOf(a)}" (magicka ${await a.eval('window.omw.state.selfMagicka||""')})`);
    };
    const enter = async () => {
      await a.waitFor(ALIVE, LONG, 'A is on their feet');
      if (deaths(ctx, a) > fallen) { fallen = deaths(ctx, a); await settledAfterRespawn(ctx, a); }
      if (await a.eval(inCellExpr(THRONE))) return;
      if (!(await a.eval(inCellExpr(HALL)))) await recall();
      await fill();
      await jump(ctx, a, HALL_DOOR, THRONE, THRONE_AT, 'the door between the two rooms');
      await a.waitFor(standingExpr(KARROD), LONG, 'A sees Karrod');
    };
    const orderHim = async (why) => {
      seam(ctx, a, `karrod->StartCombat Player, run as KarrodMovement (${why})`);
      await a.cmd(`mwscriptas:karrodmovement:${KARROD}:StartCombat Player`);
      assert.ok(await isAttacked(ctx, a, FIGHTS_MS), 'Karrod never attacked A');
    };
    /** His copy goes away with A (up to 20 s after they left). */
    const copyGone = async (before) => {
      for (const until = Date.now() + 20_000; Date.now() < until; await ctx.sleep(500)) if (forksOver(ctx) > before) return;
      throw new Error("his copy never went away (no phase.fork_end): the return shows nothing");
    };
    /** One way of leaving: the fight is on, `out` takes A away from it, A comes back, he attacks first. */
    const way = async (key, what, out) => {
      let n;
      try {
        await enter();
        await fill();
        if (!(await isAttacked(ctx, a, 15_000))) await orderHim('no fight was left from before');
        await fill();
        n = again(ctx);
        const forks = forksOver(ctx);
        await out(forks);
        await enter();
      } catch (e) { v.skip(key, `${what} was not reached: ${String(e.message ?? e).split('\n')[0]}`); return; }
      await v.beat([key], what, async () => {
        const hurt = await isAttacked(ctx, a, FIGHTS_MS), orders = again(ctx) - n;
        if (hurt) { await a.cmd(`sethp:${full}`); await a.cmd(`hitn:${KARROD}:5`); await ctx.sleep(4_000); }
        const why = judgeReturn({ hurt, orders, bounty: await bounty(a) });
        assert.equal(why, null, `${why} | last order ${JSON.stringify(srvEvents(ctx, 'quest.fight_again').at(-1) ?? null)}`);
      });
    };

    // --- 0. the mark, and the duel.
    await v.need('A in the hall, marked', async () => {
      await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'journal synced');
      await a.waitFor(inCellExpr(HALL), 180_000, `A starts in "${HALL}"`);
      await waitClasses(a);
      await a.cmd(`gvar:${MARK}:${MARKS.a}`);
      await a.waitFor(hasExpr('globalVars', MARK, MARKS.a), STEP, 'marker global set');
      full = await toughen(ctx, a, 5);
      await prepareCast(a, ctx, 'mark', 'mysticism');
      const paid = `Number(String(window.omw.state.selfMagicka||"999").split("/")[0]) < ${a.mpPool - 5}`;
      let cast = false;
      for (let i = 0; i < 6 && !cast; i++) { await a.cmd('press:500'); cast = await a.waitFor(paid, 4_000, 'the Mark').then(() => true, () => false); }
      assert.ok(cast, 'the Mark was never cast');
      await ready();
    });
    await v.need('the duel begins', async () => {
      await enter();
      await stageByHook(ctx, a, 'tr_bamz', 100, 'it brings the King back');
      await a.waitFor(standingExpr(KING), LONG, 'A sees King Helseth');
      await stageByHook(ctx, a, QUEST, 20, "the King's challenge");
      await globalByHook(ctx, a, 'KarrodFightStart', 2, "the day's wait");
      seam(ctx, a, 'StartScript KarrodMovement on the King, as his line does');
      await runLine(ctx, a, KING, 'StartScript KarrodMovement');
      await ctx.sleep(4_000); // its first frames set KarrodFightStart to 2 themselves
      await globalByHook(ctx, a, 'KarrodFightStart', 3, "the King's word");
      await stageByHook(ctx, a, QUEST, 70, "the King's word");
      const t0 = Date.now();
      if (await isAttacked(ctx, a, WALKS_MS)) { ctx.log(`  the duel began by the script itself, ${Math.round((Date.now() - t0) / 1000)} s after the King's word`); return; }
      await orderHim(`the court's walks have not ended in ${WALKS_MS / 1000} s`);
    });

    // --- 1 to 3. the three ways of leaving.
    await way(13781, 'after a Recall', async (forks) => { await recall(); await copyGone(forks); });
    await way(13782, 'after a death', async (forks) => {
      const fell = deaths(ctx, a);
      if (!await loseHealth(ctx, a, KING, 15)) ctx.log(`  the simulator never said 15; it has ${(await barsOf(a))?.c}`); // A stands still
      for (const until = Date.now() + 90_000; deaths(ctx, a) === fell; await ctx.sleep(500)) assert.ok(Date.now() < until, 'A did not fall in 90 s');
      await a.waitFor(ALIVE, LONG, 'A is up again');
      ctx.log(`  A fell and came back in "${await cellOf(a)}" at ${JSON.stringify(await poseOf(a))}`);
      if (!(await a.eval(inCellExpr(THRONE)))) { v.skip(25440, 'A stood up outside the throne room'); await copyGone(forks); return; }
      await ctx.sleep(7_000); // two reports of the peer, and the 5 s in which no foe begins a fight
      const told = again(ctx);
      await v.beat([25440], 'left alone where they stand up', async () => {
        await fill();
        assert.ok(!(await isAttacked(ctx, a, 15_000)), 'he came for A, who stood where they had stood up');
        assert.equal(again(ctx) - told, 0, 'the server gave the order before A went to him');
      });
      await snapTo(ctx, a, { x: KARROD_AT.x, y: KARROD_AT.y + 350, z: KARROD_AT.z }, { cell: THRONE, within: 700, what: 'a few steps from Karrod' });
    });
    await way(13783, 'after a reload', async (forks) => {
      await reloadPage(a);
      await a.waitFor(inCellExpr(THRONE), LONG, 'A is back in the throne room');
      await copyGone(forks);
      await a.waitFor(standingExpr(KARROD), LONG, 'A sees Karrod after the reload');
    });

    // --- 4. won, left, and back once more.
    let beaten = false;
    try {
      await enter();
      await fill();
      const yielded = `(function(){var g=JSON.parse(window.omw.state.globalVars||"{}");for(var k in g)if(k.toLowerCase()==="karrodbeaten"&&Number(g[k])>=1)return true;return window.omw.state.uiMode==="Dialogue";})()`;
      let blows = -1;
      for (let i = 0; i < 40 && blows < 0; i++) { await a.cmd(`sethp:${full}`); blows = await hitUntil(ctx, a, KARROD, yielded, { dmg: 60, every: 1_000, budgetMs: 2_000 }); }
      assert.ok(blows >= 0, `he never yielded (KarrodBeaten ${await globalOf(a, 'karrodbeaten')})`);
      await a.waitFor('window.omw.state.uiMode==="Dialogue"', 20_000, 'his greeting').catch(() => ctx.log('  (his yield greeting did not open)'));
      if (await inDialogue(a)) await goodbye(a).catch(() => {});
      assert.ok(Number(await globalOf(a, 'karrodbeaten')) >= 1, `KarrodBeaten reads ${await globalOf(a, 'karrodbeaten')}`);
      const forks = forksOver(ctx);
      await recall();
      await copyGone(forks);
      beaten = true;
    } catch (e) { v.skip(13784, `he was not beaten and left: ${String(e.message ?? e).split('\n')[0]}`); }
    if (beaten) await v.beat([13784], 'beaten, and no more', async () => {
      const m = again(ctx);
      await enter();
      await snapTo(ctx, a, { x: KARROD_AT.x + 160, y: KARROD_AT.y - 120, z: KARROD_AT.z }, { cell: THRONE, within: 700, what: 'beside Karrod' });
      await fill();
      await ctx.sleep(7_000); // two reports of the peer: a late correction of the refill is not a blow
      const before = JSON.stringify(await barsOf(a));
      const struck = await isAttacked(ctx, a, CALM_MS);
      assert.ok(!struck, `A was attacked after Karrod had yielded (health ${before} -> ${JSON.stringify(await barsOf(a))})`);
      assert.equal(again(ctx) - m, 0, 'the server ordered the fight again after he had yielded');
      const kept = (await stored(ctx, MARKS.a))?.calledOut;
      assert.equal(kept, undefined, `A's record still holds a fight: ${JSON.stringify(kept)}`);
      assert.equal(await bounty(a), 0, 'A is wanted after the duel');
    });
    assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  });
  ctx.log("PASS: Karrod fought on after a Recall, a death and a reload, and left A alone once he was beaten");
}
