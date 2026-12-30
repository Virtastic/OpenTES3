// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2441: A POISON KILLS A QUEST TARGET BEHIND AN OPEN PACK, AND THE PAGE IS RELOADED BEFORE THE PACK IS CLOSED (OT3-1063 finding 2663,
// OT3-3633). 61 retail scripts do nothing while a menu is open. The server keeps a quest death on the character until its script has had
// it on the screen, but counted eight seconds as enough, menu or not: after a reload nobody had the death any more, and the quest stood
// still for good. One client, about 7 minutes, a writ of the Morag Tong:
//   VERDICT 26631  THE STAGE COMES: Toris Saren dies of poison while A's pack is open. 15 s later the page is reloaded with the pack
//                  still open, the journal reading 10 all that time. Back in the room he dies once more, and MT_WritSaren reads 80 or 90.
//   VERDICT 26632  ONCE: a second reload shows no death and leaves the stage as it is.
// RED WITHOUT THE MEND: 26631 stays at 10. NOT JUDGED (the run fails): he fell before the pack was open, the poison did not kill him, the
// pack was closed, or the script read the death before the reload.
// SEAMS (logged): MT_WritSaren 10 by quest: (Eno's lines, s485 plays them), PositionCell for the trip, two blows by hitn:, the poison by
// castspellat: (star-curse: 3 points a second for 30 s), the pack by the ui: hook. The poison's death itself is the game's.
// NOT PLAYED: a line that goes silent instead of a reload (finding 2595), and a pack that is closed again after more than a minute with
// the page still there (finding 2599, s2437: that one needs an engine with OT3-3632).
// SCRIPT CLASSES must be on, as on the live server.
// IMAGES: a peer image with OT3-3633. Any TEST_HOOKS engine that has castspellat:, so also the engine that is live since Christmas.
// RETAIL DATA + phase tables + managed peer + TEST_HOOKS. Pinned to the retail master by server/test/s2441plan.test.ts. Played green on 26 December 2026 (tree d89ed4280, WebGPU).
import assert from 'node:assert/strict';
import { BOOT, realTables, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { LONG, STEP, reloadPage, toughen } from './_journey.mjs';
import { jump, seam, skipped, stageByHook, stageNow } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 14 * 60_000;
export const HOME = { cell: 'Vivec, Arena Hidden Area', via: 'eno hlaalu' };
export const WRIT = { quest: 'mt_writsaren', npc: 'toris saren', cell: 'Vivec, Saren Manor', at: { x: 1474, y: 261, z: -174 } };
export const ORDERED = 10, DONE = [80, 90], LEFT_OPEN_MS = 15_000;
export const POISON = { id: 'star-curse', perSecond: 3, seconds: 30 }, FIRST_BLOW = 30;
const READ_MS = 90_000;

export default async function run(ctx) {
  if (skipped(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: the death scripts come from the real tables (play/mwdata scan)'); return; }
  const v = verdicts(ctx, {
    26631: 'a death by poison behind an open pack still writes its stage after the page was reloaded (finding 2663)',
    26632: 'a second reload plays no death and keeps the stage (finding 2663)',
  });
  const here = (e) => String(e.cellKey).toLowerCase() === WRIT.cell.toLowerCase();
  const grants = () => srvEvents(ctx, 'quest.ondeath_grant').filter(here).length;
  const played = () => srvEvents(ctx, 'quest.death_scene_played').filter(here).length;
  await v.play(async () => {
    const a = await ctx.launchClient('packgone', '', { ...BOOT, startCell: HOME.cell });
    const menu = async () => String(await a.eval('window.omw.state.uiMode||"none"'));
    await v.need('A in the fight with him, with the order', async () => {
      await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'journal synced');
      await waitClasses(a);
      await a.waitFor(standingExpr(HOME.via), 180_000, `A sees ${HOME.via}`);
      await toughen(ctx, a, 6); // he strikes all the while the pack is open: with two steps A died before he did (28 December)
      await stageByHook(ctx, a, WRIT.quest, ORDERED, "Eno Hlaalu's order");
      await jump(ctx, a, HOME.via, WRIT.cell, WRIT.at, 'the way there is not played');
      await a.waitFor(standingExpr(WRIT.npc), LONG, `A sees ${WRIT.npc}`);
      await ctx.sleep(4_000); // the script has noted the crime level (CellChanged)
      await a.cmd(`hitn:${WRIT.npc}:1`);
      await ctx.sleep(3_000); // the fight has its own copy now, and what follows falls on that
      await a.cmd(`hitn:${WRIT.npc}:${FIRST_BLOW}`);
      await ctx.sleep(1_000);
    });
    await v.need('he dies of poison behind the open pack, and nothing reads it', async () => {
      const before = grants();
      seam(ctx, a, `${POISON.id} on him by castspellat:, and the pack by ui:Interface`);
      await a.cmd(`castspellat:${POISON.id}:${WRIT.npc}`);
      await a.waitFor(`window.omw.state.castAt === ${JSON.stringify(`cast:${POISON.id}`)}`, STEP, 'the poison is on him');
      await a.cmd('ui:Interface');
      await a.waitFor('window.omw.state.uiMode === "Interface"', STEP, 'the pack is open');
      assert.equal(grants(), before, `NOT JUDGED: ${WRIT.npc} fell before the pack was open`);
      const opened = Date.now();
      for (const until = opened + (POISON.seconds + 15) * 1000; grants() === before; await ctx.sleep(100)) assert.ok(Date.now() < until, `NOT JUDGED: the poison did not kill ${WRIT.npc}`);
      const fell = Date.now();
      ctx.log(`  ${WRIT.npc} fell ${((fell - opened) / 1000).toFixed(1)} s after the pack was opened`);
      while (Date.now() - fell < LEFT_OPEN_MS) {
        await ctx.sleep(1_000);
        assert.equal(await menu(), 'Interface', `NOT JUDGED: the pack was closed after ${Math.round((Date.now() - fell) / 1000)} s`);
        assert.equal(await stageNow(a, WRIT.quest), ORDERED, 'NOT JUDGED: the script read the death behind the open pack');
      }
    });
    let stage = null;
    const read = await v.beat([26631], 'reloaded behind the pack', async () => {
      const shown = played();
      await reloadPage(a);
      for (const until = Date.now() + READ_MS; Date.now() < until && !DONE.includes(stage = await stageNow(a, WRIT.quest));) await ctx.sleep(500);
      assert.ok(DONE.includes(stage), `${WRIT.npc} died behind an open pack, the page was reloaded, and ${WRIT.quest} still reads ${stage} (deaths played again: ${played() - shown})`);
      assert.equal(played() - shown, 1, 'he died once more, once');
    });
    if (!read) { v.skip(26632, 'there is no stage to keep'); return; }
    await v.beat([26632], 'reloaded once more', async () => {
      const shown = played();
      await reloadPage(a);
      await ctx.sleep(20_000);
      assert.equal(await stageNow(a, WRIT.quest), stage);
      assert.equal(played(), shown, 'the server played the death again');
    });
  });
  ctx.log('PASS: a death behind an open pack outlives a reload');
}
