// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2167: A QUEST TARGET KILLED, AND THE KILLER GONE BEFORE THE BODY LIES STILL (OT3-1063 finding 1430, OT3-2647).
// A script reads OnDeath only when the death ANIMATION has ended, 2 to 4 s after the kill. Whoever had left by then never got
// the stage, and the target was dead for them for good. The server now plays the death to them when they are back
// (server/src/core/deathscene.ts); the script itself writes the stage. Three writs of the Morag Tong, one client, about 10 minutes.
//   VERDICT 14301  THE DOOR: Odaishah Yasalmibaal falls in the yurt, A is moved out at once, comes back 15 s later: 80 or 90.
//   VERDICT 14302  THE RELOAD: Toris Saren falls in Saren Manor, A's page is reloaded at once: 80 or 90 when A is back in.
//   VERDICT 14303  ONCE: A leaves the manor and comes back; the server plays that death no second time and the stage stays.
//   VERDICT 14304  FROM FAR OFF (OT3-3443): Brilnosu Llarys stands on the roof of Hlormaren (-6,-1) and falls while A stands in the next cell, more than 7168 away: nothing falls on a page that
//                  far off. A's engine stands still for 15 s, A still in the world, then the page is reloaded and A goes to her: 80 or 90, played there once; away and back once more: not again.
//                  RED: "is dead and mt_writbrilnosu still reads 10": struck off as seen after 8 s though nobody saw it, or played only near the spot where the KILLER stood. MUST BE RED ON THE CHRISTMAS
//                  SERVER. Needs the server with OT3-3443 AND tables made by its scan (actor-homes.json with places); on a tree without it the beat is left out (SKIP) unless it is named: S2167_ONLY=14304. The blow from so far is the
//                  hook's; in play it is a friend's kill that counts for the party, or a killer who is off by a spell. "Nobody paid twice" is judged as: played once, and the stage stays.
// Seen (80) or unseen (90) is the script's to say, both count for the guild (s1704 is about which).
// The same page may have kept the body and write the stage by itself on the return (14301 says so, and passes).
// WITHOUT THE FIX 14302 FAILS: the journal stays at 10 (14301 too, unless the page kept the body). A stage that is there BEFORE A has left proves nothing: that
// beat reads NOT JUDGED (the server says who left in time: quest.death_scene_left), and the run fails.
// SEAMS (logged): MT_WritYasalmibaal, MT_WritSaren and MT_WritBrilnosu 10 by quest: (Eno's lines, s485 and s1162 play them), PositionCell for
// every trip and for the door out, hitn: blows.
// SCRIPT CLASSES: as the server has them by default; nothing here depends on them.
// HOW A GETS OUT IN TIME. First run (65b8c54f, 23 December, classes on): NOT JUDGED, A left 1.1 s and 0.9 s after the kill and the
// stage was there both times. With script classes on the script reads the death as soon as the server's grant is on the page, not
// at the end of the animation (s2172's page log: 22 to 39 ms). So A must be on the way out when the grant comes: a light blow first
// (the fight gets its own copy), then the killing blow, and LEAVE_FRAMES frames later, when it is on the line, the door (the page
// loads the next room and hears nothing meanwhile) or the end of the engine's frames (__omwHungUp, the page's own switch) with the
// reload after it. Whether the kill was still A's is the server's to say (quest.ondeath_grant); if not, NOT JUDGED. Unrun so.
// IMAGES: a peer image (server) with the commit "OT3-2647: finding 1430"; the engine needs nothing new.
// RETAIL DATA + phase tables + managed peer + TEST_HOOKS. Pinned to the retail master by server/test/s2167plan.test.ts.
import assert from 'node:assert/strict';
import { BOOT, deadOrGoneExpr, realTables, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, STEP, inCellExpr, reloadPage, toughen } from './_journey.mjs';
import { jump, seam, skipped, stageByHook, stageNow } from './_trib.mjs';
import { inTree, leftOut, wantedOf } from './_parts.mjs';
import { goOut } from './_solstheim.mjs';
import { mwReadUntil } from './_mwread.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 16 * 60_000;
/** `via`: a record that stands in the cell, for the PositionCell line. */
export const HOME = { cell: 'Vivec, Arena Hidden Area', via: 'eno hlaalu', at: { x: 540, y: 298, z: 25 } };
export const WRITS = {
  yurt: { quest: 'mt_writyasalmibaal', npc: 'odaishah yasalmibaal', cell: "Bensiberib Camp, Odaishah's Yurt", via: 'in_ashl_door_02', at: { x: 2, y: -79, z: -18 } },
  manor: { quest: 'mt_writsaren', npc: 'toris saren', cell: 'Vivec, Saren Manor', via: 'in_velothismall_ndoor_01', at: { x: 1474, y: 261, z: -174 } },
};
/** 14304: her cell, a door in it that the lines run on (seen from both spots), beside her, and the far spot in the next cell. */
export const ROOF = { quest: 'mt_writbrilnosu', npc: 'brilnosu llarys', cell: '-6,-1', via: 'in_strong_vaultdoor00', at: { x: -42610, y: -4526, z: 3030 }, far: { cell: '-7,-1', x: -49988, y: -6560, z: 1190 } };
/** The engine moves nobody farther off than this. */
export const ACTS_WITHIN = 7168;
export const NEEDS = { 14304: ['server/src/core/deathscene.ts', 'static OWN_READ_MS'] };
export const { ORDER, EXTRA } = inTree([14301, 14302, 14303, 14304], NEEDS);
export const ORDERED = 10, DONE = [80, 90];
const AWAY_MS = 15_000, BACK_MS = 60_000, LEAVE_FRAMES = 3;

/** In the page: the killing blow, and `then` that many frames after the engine has taken it. Nothing here waits for an answer. */
export const blowAndLeave = (npc, then, frames = LEAVE_FRAMES) => `(function(){var n=0;function f(){if(++n<${frames})return requestAnimationFrame(f);${then}}`
  + `window.omw.send(${JSON.stringify(`hitn:${npc}:900`)}).then(function(){requestAnimationFrame(f);});return 1;})()`;
/** Out by the door: the same line jump() runs. */
export const doorOut = (w) => `window.omw.send(${JSON.stringify(`mwscript:${w.via}:Player->PositionCell ${HOME.at.x} ${HOME.at.y} ${HOME.at.z} 0 ${JSON.stringify(HOME.cell)}`)});`;
/** The engine gets no frame any more, so nothing that arrives is read; the socket stays open until the reload. */
export const STAND_STILL = 'window.__omwHungUp=true;';

const of = (ctx, event, w) => srvEvents(ctx, event).filter((e) => String(e.cellKey).toLowerCase() === w.cell.toLowerCase()).length;

export default async function run(ctx) {
  if (skipped(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: the death scripts come from the real tables (play/mwdata scan)'); return; }
  const only = process.env.S2167_ONLY, wanted = new Set(wantedOf(only, ORDER, EXTRA));
  if (wanted.has(14302) || wanted.has(14303)) wanted.add(14302).add(14303); // the second stands on the first
  if (!only) leftOut(ctx, EXTRA, NEEDS);
  const v = verdicts(ctx, Object.fromEntries(Object.entries({
    14301: 'a writ carried out counts for a killer who was out of the door at once (finding 1430)',
    14302: 'a writ carried out counts for a killer whose page was reloaded at once (finding 1430)',
    14303: 'the death is played once, and the stage stays (finding 1430)',
    14304: 'a writ carried out from far off counts once A has been there, and once (OT3-3443)',
  }).filter(([n]) => wanted.has(Number(n)))));
  await v.play(async () => {
    const a = await ctx.launchClient('writ', '', { ...BOOT, startCell: HOME.cell });
    await v.need('A in the hall', async () => {
      await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'journal synced');
      await a.waitFor(standingExpr(HOME.via), 180_000, `A sees ${HOME.via}`);
      await toughen(ctx, a, 2);
    });
    const enter = async (w) => {
      await jump(ctx, a, HOME.via, w.cell, w.at, 'the way there is not played');
    };
    /** Killed, and on the way out before the page hears of it. False (and the beat not judged) when the kill was not A's or the script had read it. */
    const killAndGo = async (key, w, why, then, after) => {
      try {
        await stageByHook(ctx, a, w.quest, ORDERED, "Eno Hlaalu's order");
        await enter(w);
        await a.waitFor(standingExpr(w.npc), LONG, `A sees ${w.npc}`);
        await ctx.sleep(4_000); // the script has noted the crime level (CellChanged)
        await a.cmd(`hitn:${w.npc}:1`);
        await ctx.sleep(3_000); // the fight has its own copy now, and the next blow falls on that
        const left = of(ctx, 'quest.death_scene_left', w), mine = of(ctx, 'quest.ondeath_grant', w);
        seam(ctx, a, `the killing blow, and ${LEAVE_FRAMES} frames later ${why}`);
        await a.eval(blowAndLeave(w.npc, then));
        const hit = Date.now();
        for (; of(ctx, 'quest.ondeath_grant', w) === mine; await ctx.sleep(50)) assert.ok(Date.now() < hit + 15_000, `the server gave A no kill of ${w.npc}: gone too early, or the blow did not land`);
        const fell = Date.now();
        await after();
        for (const until = Date.now() + 20_000; of(ctx, 'quest.death_scene_left', w) === left; await ctx.sleep(500)) {
          assert.ok(Date.now() < until, `the script had read the death before the server saw A leave (${w.quest} ${await stageNow(a, w.quest)})`);
        }
        ctx.log(`  A was away ${Math.round((Date.now() - fell) / 100) / 10} s after the kill at the latest`);
        return true;
      } catch (e) { v.skip(key, `not left in time: ${String(e.message ?? e).split('\n')[0]}`); return false; }
    };
    const counted = async (w) => {
      const played = () => `the server played the death ${of(ctx, 'quest.death_scene_played', w)} time(s)`;
      let st = null;
      for (const until = Date.now() + BACK_MS; Date.now() < until && !DONE.includes(st = await stageNow(a, w.quest));) await ctx.sleep(1_000);
      assert.ok(DONE.includes(st), `${w.npc} is dead and ${w.quest} still reads ${st} after ${BACK_MS / 1000} s in "${w.cell}"; ${played()}`);
      ctx.log(`  ${w.quest} ${st}; ${played()}`);
    };

    // --- 1. out of the door.
    const { yurt, manor } = WRITS;
    if (wanted.has(14301) && await killAndGo(14301, yurt, 'the door', doorOut(yurt), () => a.waitFor(inCellExpr(HOME.cell), LONG, 'A is out of the yurt'))) {
      await v.beat([14301], 'back in the yurt', async () => {
        await ctx.sleep(AWAY_MS);
        const early = await stageNow(a, yurt.quest);
        if (DONE.includes(early)) ctx.log(`  (${yurt.quest} ${early} came while A was away)`);
        await enter(yurt);
        await counted(yurt);
        const n = of(ctx, 'quest.death_scene_played', yurt);
        assert.ok(n <= 1, `the stage is there, but the server played the death ${n} time(s)`);
        // 24 December, on 65b8c54f: the stage 90 was there within 4 s of the return, before the
        // server's turn (ARRIVE_MS): read from the log, the page must have kept the death and its script read it. Right for the
        // player, and no word about the server's part: 14302 is about that.
        if (!n) ctx.log("  the stage came before the server's turn (the page's own script): the server had nothing to play");
      });
    }
    await v.need('A back in the hall', async () => {
      if (!(await a.eval(inCellExpr(HOME.cell)))) await jump(ctx, a, yurt.via, HOME.cell, HOME.at, 'the way back is not played');
      await a.waitFor(standingExpr(HOME.via), LONG, `A sees ${HOME.via}`);
    });

    // --- 2. a reload. 3. and never again.
    const inTheManor = async () => {
      if (!(await killAndGo(14302, manor, "the page's engine stands still, then the reload", STAND_STILL, () => reloadPage(a)))) return;
      const back = await v.beat([14302], 'after the reload', async () => {
        await a.waitFor(inCellExpr(manor.cell), LONG, 'A is back in the manor');
        await counted(manor);
        assert.equal(of(ctx, 'quest.death_scene_played', manor), 1, 'the server played the death so many times');
      });
      if (!back) { v.skip(14303, 'the stage never came, so nothing can come twice'); return; }
      await v.beat([14303], 'in and out once more', async () => {
        const st = await stageNow(a, manor.quest);
        await ctx.sleep(10_000); // shown to its end
        await jump(ctx, a, manor.via, HOME.cell, HOME.at, 'the way back is not played');
        await a.waitFor(standingExpr(HOME.via), LONG, `A sees ${HOME.via}`);
        await enter(manor);
        await ctx.sleep(AWAY_MS);
        assert.equal(of(ctx, 'quest.death_scene_played', manor), 1, 'the server played the death again');
        assert.equal(await stageNow(a, manor.quest), st, `${manor.quest} changed`);
        assert.ok(await a.eval(deadOrGoneExpr(manor.npc)), `${manor.npc} stands again`);
      });
    };
    if (wanted.has(14302)) await inTheManor();

    // --- 4. from far off, out of doors.
    if (wanted.has(14304)) {
      let ready = false;
      try {
        const here = await a.eval(inCellExpr(HOME.cell)) ? HOME.via : manor.via;
        await stageByHook(ctx, a, ROOF.quest, ORDERED, "Eno Hlaalu's order");
        seam(ctx, a, `out to ${ROOF.far.cell} by Player->Position, ${ROOF.npc} is in ${ROOF.cell}`);
        await goOut(ctx, a, here, ROOF.far, ROOF.far.cell);
        // the probe lists A's own cell only, and she is in the next one on purpose: the engine is asked (26 December: "never on A's page")
        assert.ok((await mwReadUntil(ctx, a, ROOF.via, `"${ROOF.npc}"->GetHealth`, (n) => n > 0)).ok, `A's page has no living ${ROOF.npc}`);
        await ctx.sleep(4_000);
        await a.cmd(`hitn:${ROOF.npc}:1`);
        await ctx.sleep(3_000);
        const mine = of(ctx, 'quest.ondeath_grant', ROOF);
        seam(ctx, a, `the killing blow from the next cell, and ${LEAVE_FRAMES} frames later the page's engine stands still`);
        await a.eval(blowAndLeave(ROOF.npc, STAND_STILL));
        for (const until = Date.now() + 15_000; of(ctx, 'quest.ondeath_grant', ROOF) === mine; await ctx.sleep(50)) assert.ok(Date.now() < until, `the server gave A no kill of ${ROOF.npc} from so far off`);
        await ctx.sleep(AWAY_MS); // longer than a death is shown (WorldState.DEATH_SHOW_MS, 8 s)
        await reloadPage(a);
        const st = await stageNow(a, ROOF.quest);
        assert.equal(st, ORDERED, `the page had read the death before it stood still (${ROOF.quest} ${st})`);
        ready = true;
      } catch (e) { v.skip(14304, `not killed from far off: ${String(e.message ?? e).split('\n')[0]}`); }
      if (ready) await v.beat([14304], 'on the roof of Hlormaren', async () => {
        await goOut(ctx, a, ROOF.via, ROOF.at, ROOF.cell);
        await counted(ROOF);
        assert.equal(of(ctx, 'quest.death_scene_played', ROOF), 1, 'the server played the death so many times');
        const st = await stageNow(a, ROOF.quest);
        await ctx.sleep(10_000); // shown to its end
        await goOut(ctx, a, ROOF.via, ROOF.far, ROOF.far.cell);
        await ctx.sleep(3_000);
        await goOut(ctx, a, ROOF.via, ROOF.at, ROOF.cell);
        await ctx.sleep(AWAY_MS);
        assert.equal(of(ctx, 'quest.death_scene_played', ROOF), 1, 'the server played the death again');
        assert.equal(await stageNow(a, ROOF.quest), st, `${ROOF.quest} changed`);
        assert.ok(await a.eval(deadOrGoneExpr(ROOF.npc)), `${ROOF.npc} stands again`);
      });
    }
    assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  });
  ctx.log('PASS: every writ counts although the killer was gone at once or stood far off, and no death was played twice');
}
