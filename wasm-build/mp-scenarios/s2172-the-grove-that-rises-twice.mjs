// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2172: THE FOUR SPRIGGANS OF RAVEN ROCK'S GROVE DIE THREE TIMES EACH (OT3-1063 finding 630, CO_10; finding 184's list). Their
// scripts order Resurrect after the first and the second death, and the quest goes on only when all four are down for the third
// time. One client; the run's own switch decides what is asked (two lines of a list):
// HARNESS_SCRIPT_CLASSES=1 (ON), about 8 minutes, judged:
//   VERDICT 6301  SHE RISES TWICE BY HER OWN SCRIPT: each of the four falls and is seen standing again twice, each time after a
//                 Resurrect order of her own script (world.script_effect; phase.risen is not written while another fight goes on). A
//                 rise by the server's rescue 15 s after a death (quest.risen_late, finding 1464) does not count. She stays down after
//                 the third death.
//   VERDICT 6302  THE QUEST GOES ON: ColonySpriggan4 writes CO_10 30, if need be after a SECOND ROUND: whoever stands up later (the
//                 rescue) is struck as well, for at most 150 s. So a 6301 FAIL with a 6302 PASS is a delay, and both FAIL is a stop.
//                 (65b8c54f, 2026-12-23: co2 and co3 rose after the scenario had given them up, and 6302 failed without having asked.)
//   VERDICT 6303  Unel Lloran, off duty until then, talks about the grove: CO_10 40.
//   VERDICT 2521  (OT3-3440, _waitingorders.mjs) NO ORDER WAS LOST BECAUSE THE COPY IT WAITED FOR GOT ANOTHER NAME: a count in the server's log. FAIL: bm_spriggan_co3 was not told to fight, as in three
//                 runs of the Christmas build on 23 and 24 December: those logs are the control. NOT JUDGED does not end the run red: no copy was renamed in that moment, or the mend is not in
//                 this tree.
// Without it (OFF, as live before the Christmas release), about 7 minutes: nothing is judged. Lines "REPORT OFF" say for each spriggan
//   how often she stood up again on the screen and on the server, how many orders were refused, and what CO_10 reads after the same
//   second round.
//   The server refuses the Resurrect then (server/test/bloodmoon-rises.test.ts with the switch off), so 20 is expected.
// PACE: a blow falls only when she has stood on the screen for 5 s, as with a player; one second after the rise is no normal game. The
//   first one stands 12 s: the page dropped an order equal to one it had sent less than 10 s before (finding 2424, OT3-3429), so without
//   that mend the second Resurrect of the other three is lost and hers is not. The lines "GAP" say the time between her two orders.
// Lines "TIME" at the end: every rise (and who ordered it), death, Resurrect order and blow of the four, by the clock. The page's own
//   log goes to harness-out/s2172/page.log (without its [gpu] lines), the server's beside it: two runs one after the other keep both.
// The order is the scripts' own: the second waits for the first one's death, the third and the fourth for the second's.
// SEAMS (logged): CO_10 20 (Falco's errand), ColonySide 1, toughen, health kept full, hitn: blows, snapto: to each of them, the topic
// taught, PositionCell to the bar. 6303 is judged only after 6302: without 30 Unel has nothing to say.
// ASSUMPTIONS ONLY A RUN CAN CONFIRM: ?start=-24,19 stands within the scripts' reach of all four (they lie within 4,100 units of
// each other, the processing range is 7,168); the travel hook finds a grass of the grove as its speaker.
// IMAGES: engine and peer with finding 630 (OT3-1964). RETAIL DATA with Bloodmoon + phase tables + managed peer + TEST_HOOKS.
// Pinned to the retail master by server/test/s2172plan.test.ts. Unrun at commit time.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOOT, realTables, rowOf, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { STEP, toughen } from './_journey.mjs';
import { teachTopic } from './_dialogue.mjs';
import { snapTo } from './_dayone.mjs';
import { keepFull, maxHp, noDeath } from './_bm2.mjs';
import { noLuaErrors, refsOf, seamGlobal, seamStage, skipWithoutBloodmoon, tablesEnv } from './_solstheim.mjs';
import { converse, jump, stageNow, stageWithin } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';
import { ordersKept } from './_waitingorders.mjs';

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
/** She is struck when she has stood so long; the first round waits so long for a rise; the second round lasts so long at most. */
export const PACE = 5_000, FIRST_PACE = 12_000, PATIENCE = 25_000, ROUND2 = 150_000;
const OUT = join(dirname(dirname(fileURLToPath(import.meta.url))), 'harness-out', 's2172');
/** Who raised her: `lives` [{ up, down }] as the page showed them, `orders` her world.script_effect resurrects. The server's rescue writes
 *  the script's name in lower case, her own script as the game files do. An order counts for the life it stands before. */
export function whoRaised(lives, orders) {
  const n = { own: 0, rescued: 0, unasked: 0 };
  for (let i = 1; i < lives.length; i++) {
    const o = orders.filter((e) => Date.parse(e.ts) > lives[i - 1].down - 1_500 && Date.parse(e.ts) < lives[i].up + 500).at(-1);
    n[!o ? 'unasked' : isRescue(o) ? 'rescued' : 'own']++;
  }
  return n;
}
export const isRescue = (e) => e.script === String(e.script).toLowerCase();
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
  const all = (event) => srvEvents(ctx, event, 1e9), keyOf = (id) => refsOf(GROVE, id)[0];
  const orders = (id) => all('world.script_effect').filter((e) => e.kind === 'resurrect' && e.key === keyOf(id));
  const pace = (id) => (id === SPRIGGANS[0].id ? FIRST_PACE : PACE);
  let lost = null;
  const times = [], note = (id, what) => times.push({ t: Date.now(), id, what });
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
    const last = new Map(); // id -> { up, since, blow }: what the page shows of her, since when, and when she was last struck
    /** Reads her on the page, notes a change, and strikes her when she has stood for PACE. Returns her state. */
    const watch = async (id) => {
      const row = await rowOf(a, id), up = await a.eval(standingExpr(id)), now = Date.now();
      let x = last.get(id);
      if (!x || x.up !== up) {
        x = { up, since: now, blow: 0, lives: x?.lives ?? [], stood: (x?.stood ?? 0) + (up ? 1 : 0), blows: x?.blows ?? 0 };
        if (up) x.lives.push({ up: now, down: Infinity }); else if (x.lives.length) x.lives.at(-1).down = now;
        last.set(id, x);
        note(id, `page: ${up ? `stands, health ${Math.round(row?.hp ?? NaN)}` : row ? 'dead' : 'not there'}`);
      }
      if (up && now - x.since >= pace(id) && now - x.blow >= PACE) { await a.cmd(`hitn:${id}:900`); x.blow = now; x.blows++; note(id, 'a blow of 900'); }
      return x;
    };
    try {
      await v.need('the errand', () => seamStage(ctx, a, QUEST, 20, "Falco's errand"));
      /** One after the other: struck whenever she has stood long enough, until her third life is over, or no rise came in time. */
      const threeTimes = async ({ id, at }) => {
        await snapTo(ctx, a, at, { cell: GROVE, within: 900, what: id });
        await a.waitFor(standingExpr(id), 60_000, `${id} never stood there (after the one before her)`);
        let x = await watch(id);
        for (const until = Date.now() + 120_000; Date.now() < until; await ctx.sleep(500)) {
          x = await watch(id);
          if (!x.up && Date.now() - x.since > (x.stood >= 3 ? 6_000 : PATIENCE)) break;
        }
        const r = whoRaised(x.lives, orders(id)), own = orders(id).filter((e) => !isRescue(e)).map((e) => Date.parse(e.ts));
        const refused = all('world.script_order_forged').filter((e) => e.kind === 'resurrect' && e.key === keyOf(id)).length;
        const said = `stood up again ${x.stood - 1} times: ${r.own} by her own script, ${r.rescued} by the server's rescue, ${r.unasked} without an order; ${x.blows} blows; ${refused} Resurrect orders refused; ${x.up ? 'still standing' : `down for ${Math.round((Date.now() - x.since) / 1000)} s`}`;
        const sec = (ms) => `${(ms / 1000).toFixed(1)} s`;
        ctx.log(`GAP ${id}: ${own.length > 1 ? `her second order came ${sec(own[1] - own[0])} after the first` : own.length ? `no second order; her second death was seen ${x.lives[1] && x.lives[1].down < Infinity ? `${sec(x.lives[1].down - own[0])} after the first order` : 'never'}` : 'no order of her own script'}`);
        ctx.log(`${ON ? '' : 'REPORT OFF '}${id}: ${said}`);
        if (ON) assert.ok(r.own === 2 && x.stood === 3 && !x.up, `${id} did not rise twice by her own script: ${said}`);
      };
      let good = true;
      for (const s of SPRIGGANS) {
        if (ON) good = (await v.beat([6301], s.id, () => threeTimes(s))) && good;
        else await threeTimes(s).catch((e) => ctx.log(`REPORT OFF ${s.id}: ${String(e.message).split('\n')[0].slice(0, 300)}`));
      }
      // The second round: whoever stands up later is struck too.
      const reads = async () => Number(await stageNow(a, QUEST)), t2 = Date.now();
      let again = 0;
      for (; Date.now() - t2 < ROUND2 && await reads() < 30; await ctx.sleep(500)) {
        for (const s of SPRIGGANS) {
          const before = last.get(s.id)?.blows ?? 0;
          if (await a.eval(standingExpr(s.id)) && last.get(s.id)?.up !== true) await snapTo(ctx, a, s.at, { cell: GROVE, within: 900, what: s.id }).catch(() => {});
          again += (await watch(s.id)).blows - before;
        }
      }
      ctx.log(`the second round: ${again} blows in ${Math.round((Date.now() - t2) / 1000)} s, ${QUEST} reads ${await reads()}`);
      if (!ON) {
        const at = await reads();
        ctx.log(`REPORT OFF: ${QUEST} reads ${at}: ${at >= 30 ? 'the quest goes on with script classes off, against the list' : 'the quest stops with script classes off, as the list says'}`);
        return;
      }
      const thirty = await v.beat([6302], 'CO_10 30', async () => assert.ok(await stageWithin(a, QUEST, 30, STEP),
        `${QUEST} reads ${await stageNow(a, QUEST)}, not 30, also after the second round`));
      if (good) await v.beat([6301], 'nobody rose a third time', async () => assert.deepEqual(SPRIGGANS.map((s) => last.get(s.id)?.stood), [3, 3, 3, 3]));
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
    } finally {
      await stop();
      if (ON) lost = ordersKept(ctx);
      const say = { 'phase.risen': (e) => `server: rises (${isRescue(e) ? 'the rescue' : 'her script'})`,
        'phase.variant_death': () => 'server: dies (own copy)', 'phase.phase_copy_death': () => 'server: dies', 'phase.fork_killed': (e) => `server: her death is ${e.held ? 'held until the fight is over' : 'written'}`,
        'world.script_effect': (e) => (e.kind === 'resurrect' ? `server: a Resurrect order (${isRescue(e) ? 'the rescue' : 'her script'})` : null) };
      for (const { id } of SPRIGGANS) {
        for (const [event, words] of Object.entries(say)) for (const e of all(event)) {
          const what = (e.refKey ?? e.key) === keyOf(id) ? words(e) : null;
          if (what) times.push({ t: Date.parse(e.ts), id, what });
        }
      }
      for (const x of times.sort((p, q) => p.t - q.t)) ctx.log(`TIME ${new Date(x.t).toISOString().slice(11, 23)} ${x.id.slice(-3)} ${x.what}`);
      try { mkdirSync(OUT, { recursive: true }); writeFileSync(join(OUT, 'page.log'), a.logMatches(/^(?!\[log\] \[gpu\])/).join('\n')); writeFileSync(join(OUT, 'server.log'), String(ctx.serverLogTail(1e9))); } catch (e) { ctx.log(`the logs were not kept: ${e.message}`); }
    }
    noLuaErrors(a);
  });
  if (!ON) { ctx.log('PASS: played with script classes off, nothing judged: read the REPORT OFF lines'); return; }
  assert.equal(lost, null, `finding 2521: ${lost}`);
  ctx.log('PASS: the grove fell three times over and Raven Rock can go on');
}
