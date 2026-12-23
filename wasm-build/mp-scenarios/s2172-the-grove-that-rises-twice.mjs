// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2172: THE FOUR SPRIGGANS OF RAVEN ROCK'S GROVE DIE THREE TIMES EACH (OT3-1063 finding 630, CO_10; finding 184's list). Their
// scripts order Resurrect after the first and the second death, and the quest goes on only when all four are down for the third
// time. One client; the run's own switch decides what is asked (two lines of a list):
// HARNESS_SCRIPT_CLASSES=1 (ON), about 6 minutes, judged:
//   VERDICT 6301  SHE RISES TWICE: each of the four falls, stands up again twice (server log phase.risen, two for each ref), and
//                 stays down after the third death.
//   VERDICT 6302  THE QUEST GOES ON: ColonySpriggan4 writes CO_10 30.
//   VERDICT 6303  Unel Lloran, off duty until then, talks about the grove: CO_10 40.
// Without it (OFF, as live before the Christmas release), about 4 minutes: nothing is judged. Lines "REPORT OFF" say for each spriggan
//   how often she stood up again on the screen and on the server, how many orders were refused, and what CO_10 reads at the end.
//   The server refuses the Resurrect then (server/test/bloodmoon-rises.test.ts with the switch off), so 20 is expected.
// The order is the scripts' own: the second waits for the first one's death, the third and the fourth for the second's.
// SEAMS (logged): CO_10 20 (Falco's errand), ColonySide 1, toughen, health kept full, hitn: blows, snapto: to each of them, the topic
// taught, PositionCell to the bar. 6303 is judged only after 6302: without 30 Unel has nothing to say.
// ASSUMPTIONS ONLY A RUN CAN CONFIRM: ?start=-24,19 stands within the scripts' reach of all four (they lie within 4,100 units of
// each other, the processing range is 7,168); the travel hook finds a grass of the grove as its speaker.
// IMAGES: engine and peer with finding 630 (OT3-1964). RETAIL DATA with Bloodmoon + phase tables + managed peer + TEST_HOOKS.
// Pinned to the retail master by server/test/s2172plan.test.ts. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, realTables, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { STEP, toughen } from './_journey.mjs';
import { teachTopic } from './_dialogue.mjs';
import { snapTo } from './_dayone.mjs';
import { keepFull, maxHp, noDeath } from './_bm2.mjs';
import { noLuaErrors, refsOf, seamGlobal, seamStage, skipWithoutBloodmoon, tablesEnv } from './_solstheim.mjs';
import { converse, jump, stageNow, stageWithin } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const ON = /^(1|true|on|yes)$/i.test(process.env.HARNESS_SCRIPT_CLASSES ?? '');
export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;
export const GROVE = '-24,19', QUEST = 'co_10', VIA = 'flora_bm_grass_06';
export const SPRIGGANS = [
  { id: 'bm_spriggan_co1', at: { x: -192059, y: 160702, z: 1103 } }, { id: 'bm_spriggan_co2', at: { x: -196018, y: 158475, z: 683 } },
  { id: 'bm_spriggan_co3', at: { x: -195708, y: 163004, z: 1027 } }, { id: 'bm_spriggan_co4', at: { x: -195868, y: 158534, z: 701 } },
];
export const UNEL = { npc: 'unel lloran', cell: 'Raven Rock, Bar', at: { x: 20, y: 440, z: 100 }, topic: 'grove', info: '1953925123536530804' };

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: no phase tables (the scanner needs retail data)'); return; }
  if (!ctx.startSimPeer(GROVE)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, !ON ? {} : {
    6301: 'each of the four spriggans rises twice and stays down after her third death',
    6302: 'the third death of the last one writes CO_10 30',
    6303: 'Unel Lloran talks about the grove, CO_10 40',
  });
  const rises = (id) => { const [key] = refsOf(GROVE, id); return srvEvents(ctx, 'phase.risen', 1e9).filter((e) => e.refKey === key).length; };
  await v.play(async () => {
    const a = await v.need('into the grove', async () => {
      const c = await ctx.launchClient('grove', '', { ...BOOT, startCell: GROVE });
      await c.waitFor('window.omw.state.journalSynced === "true"', STEP, 'journal synced');
      if (ON) await waitClasses(c);
      maxHp[c.name] = await toughen(ctx, c, 6);
      await seamGlobal(ctx, c, 'ColonySide', 1, "Falco's side");
      return c;
    });
    const stop = keepFull(ctx, a);
    try {
      await v.need('the errand', () => seamStage(ctx, a, QUEST, 20, "Falco's errand"));
      /** Blows until she has risen twice and is down again for 6 s; each life has 40 s to begin. */
      const threeTimes = async ({ id, at }) => {
        await snapTo(ctx, a, at, { cell: GROVE, within: 900, what: id });
        await a.waitFor(standingExpr(id), 60_000, `${id} never stood there (after the one before her)`);
        let blows = 0, down = 0, last = Date.now(), seen = 0, stood = 0, met = true; // met: this life was seen standing
        const patience = ON ? 40_000 : 15_000;
        for (const until = Date.now() + 120_000; Date.now() < until; await ctx.sleep(1_000)) {
          const up = await a.eval(standingExpr(id)), n = rises(id);
          if (n > seen) { seen = n; last = Date.now(); down = 0; met = false; ctx.log(`  ${id} rose for the ${n}. time (${blows} blows so far)`); }
          if (up && down) stood++;
          if (up) { met = true; await a.cmd(`hitn:${id}:900`); blows++; down = 0; continue; }
          down ||= Date.now();
          if (n >= 2 && met && Date.now() - down > 6_000) { assert.equal(n, 2, `${id} rose ${n} times`); return; }
          if (n < 2 && Date.now() - Math.max(down, last) > patience) break;
        }
        const [key] = refsOf(GROVE, id), refused = srvEvents(ctx, 'world.script_order_forged', 1e9).filter((e) => e.kind === 'resurrect' && e.key === key).length;
        if (!ON) { ctx.log(`REPORT OFF ${id}: stood up again ${stood} times on the screen, ${rises(id)} on the server; ${blows} blows; ${refused} Resurrect orders refused`); return; }
        assert.fail(`${id} rose ${rises(id)} times, not twice (${blows} blows, ${down ? `down for ${Math.round((Date.now() - down) / 1000)} s` : 'still standing'}, ${refused} Resurrect orders refused)`);
      };
      if (!ON) {
        for (const s of SPRIGGANS) await threeTimes(s).catch((e) => ctx.log(`REPORT OFF ${s.id}: ${String(e.message).split('\n')[0].slice(0, 300)}`));
        await stageWithin(a, QUEST, 30, STEP);
        const at = Number(await stageNow(a, QUEST));
        ctx.log(`REPORT OFF: ${QUEST} reads ${at}: ${at >= 30 ? 'the quest goes on with script classes off, against the list' : 'the quest stops with script classes off, as the list says'}`);
        return;
      }
      let all = true;
      for (const s of SPRIGGANS) all = (await v.beat([6301], s.id, () => threeTimes(s))) && all;
      const thirty = await v.beat([6302], 'CO_10 30', async () => assert.ok(await stageWithin(a, QUEST, 30, STEP),
        `${QUEST} reads ${await stageNow(a, QUEST)}, not 30${all ? '' : ' (not all of them died three times)'}`));
      if (all) await v.beat([6301], 'nobody rose a third time', async () => assert.deepEqual(SPRIGGANS.map((s) => rises(s.id)), [2, 2, 2, 2]));
      noDeath(ctx, a.name, 'in the grove');
      if (!thirty) v.skip(6303, 'CO_10 never came to 30');
      else {
        await v.beat([6303], 'Unel Lloran', async () => {
          await teachTopic(a, UNEL.topic);
          await jump(ctx, a, VIA, UNEL.cell, UNEL.at, 'the way back is not played');
          await a.waitFor(standingExpr(UNEL.npc), 180_000, `${a.name} sees ${UNEL.npc}`);
          await converse(ctx, a, UNEL.npc, [{ topic: UNEL.topic, expectInfo: UNEL.info }]);
          assert.ok(await stageWithin(a, QUEST, 40, STEP), `${QUEST} reads ${await stageNow(a, QUEST)}, not 40`);
        });
      }
    } finally { await stop(); }
    noLuaErrors(a);
  });
  if (!ON) { ctx.log('PASS: played with script classes off, nothing judged: read the REPORT OFF lines'); return; }
  ctx.log('PASS: the grove fell three times over and Raven Rock can go on');
}
