// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2167: A QUEST TARGET KILLED, AND THE KILLER GONE BEFORE THE BODY LIES STILL (OT3-1063 finding 1430, OT3-2647).
// A script reads OnDeath only when the death ANIMATION has ended, 2 to 4 s after the kill. Whoever had left by then never got
// the stage, and the target was dead for them for good. The server now plays the death to them when they are back
// (server/src/core/deathscene.ts); the script itself writes the stage. Two writs of the Morag Tong, one client, about 6 minutes.
//   VERDICT 14301  THE DOOR: Odaishah Yasalmibaal falls in the yurt, A is moved out at once, comes back 15 s later: 80 or 90.
//   VERDICT 14302  THE RELOAD: Toris Saren falls in Saren Manor, A's page is reloaded at once: 80 or 90 when A is back in.
//   VERDICT 14303  ONCE: A leaves the manor and comes back; the server plays that death no second time and the stage stays.
// Seen (80) or unseen (90) is the script's to say, both count for the guild (s1704 is about which).
// WITHOUT THE FIX 14301 and 14302 FAIL: the journal stays at 10. A stage that is there BEFORE A has left proves nothing: that
// beat reads NOT JUDGED (the server says who left in time: quest.death_scene_left), and the run fails.
// SEAMS (logged): MT_WritYasalmibaal 10 and MT_WritSaren 10 by quest: (Eno's lines, s485 and s1162 play them), PositionCell for
// every trip and for the door out, hitn: blows.
// SCRIPT CLASSES: as the server has them by default; nothing here depends on them.
// ASSUMPTION ONLY A RUN CAN CONFIRM: the page shows the kill, and A is out, before the animation ends (blows of 900; the page is
// asked every 100 ms).
// IMAGES: a peer image (server) with the commit "OT3-2647: finding 1430"; the engine needs nothing new.
// RETAIL DATA + phase tables + managed peer + TEST_HOOKS. Pinned to the retail master by server/test/s2167plan.test.ts. Unrun.
import assert from 'node:assert/strict';
import { BOOT, deadOrGoneExpr, realTables, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, STEP, inCellExpr, reloadPage, toughen } from './_journey.mjs';
import { jump, skipped, stageByHook, stageNow } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;
/** `via`: a record that stands in the cell, for the PositionCell line. */
export const HOME = { cell: 'Vivec, Arena Hidden Area', via: 'eno hlaalu', at: { x: 540, y: 298, z: 25 } };
export const WRITS = {
  yurt: { quest: 'mt_writyasalmibaal', npc: 'odaishah yasalmibaal', cell: "Bensiberib Camp, Odaishah's Yurt", via: 'in_ashl_door_02', at: { x: 2, y: -79, z: -18 } },
  manor: { quest: 'mt_writsaren', npc: 'toris saren', cell: 'Vivec, Saren Manor', via: 'in_velothismall_ndoor_01', at: { x: 1474, y: 261, z: -174 } },
};
export const ORDERED = 10, DONE = [80, 90];
const AWAY_MS = 15_000, BACK_MS = 60_000;

const of = (ctx, event, w) => srvEvents(ctx, event).filter((e) => String(e.cellKey).toLowerCase() === w.cell.toLowerCase()).length;

export default async function run(ctx) {
  if (skipped(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: the death scripts come from the real tables (play/mwdata scan)'); return; }
  const v = verdicts(ctx, {
    14301: 'a writ carried out counts for a killer who was out of the door at once (finding 1430)',
    14302: 'a writ carried out counts for a killer whose page was reloaded at once (finding 1430)',
    14303: 'the death is played once, and the stage stays (finding 1430)',
  });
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
    /** Killed, and `out` at once. False (and the beat not judged) when the script had read the death before A was gone. */
    const killAndGo = async (key, w, out) => {
      try {
        await stageByHook(ctx, a, w.quest, ORDERED, "Eno Hlaalu's order");
        await enter(w);
        await a.waitFor(standingExpr(w.npc), LONG, `A sees ${w.npc}`);
        await ctx.sleep(4_000); // the script has noted the crime level (CellChanged)
        const left = of(ctx, 'quest.death_scene_left', w);
        let fell = 0;
        for (const until = Date.now() + 60_000; !fell && Date.now() < until;) {
          await a.cmd(`hitn:${w.npc}:900`);
          for (const next = Date.now() + 1_500; !fell && Date.now() < next; await ctx.sleep(100)) if (await a.eval(deadOrGoneExpr(w.npc))) fell = Date.now();
        }
        assert.ok(fell, `${w.npc} did not fall in 60 s`);
        await out();
        for (const until = Date.now() + 20_000; of(ctx, 'quest.death_scene_left', w) === left; await ctx.sleep(500)) {
          assert.ok(Date.now() < until, `the server did not see A leave before the death had been shown (${w.quest} ${await stageNow(a, w.quest)})`);
        }
        ctx.log(`  A was away ${Math.round((Date.now() - fell) / 100) / 10} s after the kill at the latest`);
        return true;
      } catch (e) { v.skip(key, `not left in time: ${String(e.message ?? e).split('\n')[0]}`); return false; }
    };
    const counted = async (w) => {
      const played = `the server played the death ${of(ctx, 'quest.death_scene_played', w)} time(s)`;
      let st = null;
      for (const until = Date.now() + BACK_MS; Date.now() < until && !DONE.includes(st = await stageNow(a, w.quest));) await ctx.sleep(1_000);
      assert.ok(DONE.includes(st), `${w.npc} is dead and ${w.quest} still reads ${st} after ${BACK_MS / 1000} s in "${w.cell}"; ${played}`);
      ctx.log(`  ${w.quest} ${st}; ${played}`);
    };

    // --- 1. out of the door.
    const { yurt, manor } = WRITS;
    if (await killAndGo(14301, yurt, () => jump(ctx, a, yurt.via, HOME.cell, HOME.at, 'the door, within a second of the kill'))) {
      await v.beat([14301], 'back in the yurt', async () => {
        await ctx.sleep(AWAY_MS);
        const early = await stageNow(a, yurt.quest);
        if (DONE.includes(early)) ctx.log(`  (${yurt.quest} ${early} came while A was away)`);
        await enter(yurt);
        await counted(yurt);
        assert.ok(of(ctx, 'quest.death_scene_played', yurt) === 1, `the stage is there, but the server played the death ${of(ctx, 'quest.death_scene_played', yurt)} time(s)`);
      });
    }
    await v.need('A back in the hall', async () => {
      if (!(await a.eval(inCellExpr(HOME.cell)))) await jump(ctx, a, yurt.via, HOME.cell, HOME.at, 'the way back is not played');
      await a.waitFor(standingExpr(HOME.via), LONG, `A sees ${HOME.via}`);
    });

    // --- 2. a reload. 3. and never again.
    if (!(await killAndGo(14302, manor, () => reloadPage(a)))) return;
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
    assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  });
  ctx.log('PASS: both writs count although the killer was gone at once, and neither death was played twice');
}
