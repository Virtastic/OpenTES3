// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2440: A SPRIGGAN DIES AND RISES WHILE A FRIEND HAS THE PACK OPEN (OT3-3612, page 2599). Raven Rock's spriggans raise themselves
// twice and count their deaths, on every player's page. The script does nothing while a menu is open; when the friend closed the pack
// she stood again, her death was over, and the friend's count was one short: she rose a third time, and had to be felled once more.
// Two friends in a party, CO_10 20 for both, bm_spriggan_co1. B's pack is open from before the first blow until she stands again.
//   VERDICT 36121  B'S PAGE READS THE DEATH WHEN THE PACK IS CLOSED: not before, and within 5 s of it ("[mp] OnDeath taken" in B's log).
//   VERDICT 36122  THREE DEATHS ARE ENOUGH: felled twice more by A with every menu closed, she stays down for 25 s on both pages, and
//                  each page has read three deaths.
// RED WITHOUT THE MEND: 36121 (nothing is read), and 36122: B's script orders a third rise.
// NOT JUDGED (the run fails): at her first death B's pack was closed too early, she did not rise, or the server raised her (quest.risen_late,
// after 15 s). If the server raises her later on, 36122 says FAIL with that reason: look at the log before blaming the mend.
// SEAMS (logged): CO_10 20 and ColonySide 1 for both, toughen, health kept full, hitn: blows, snapto: beside her, the pack by the ui: hook.
// SCRIPT CLASSES must be on, as on the live server. Two clients, about 8 minutes.
// IMAGES: an engine with OT3-3612 (mp.resurrect's { script = true }) and OT3-3632; the peer needs nothing new.
// RETAIL DATA with Bloodmoon + phase tables + managed peer + TEST_HOOKS. Pinned to the retail master by server/test/s2440plan.test.ts. Unrun at commit time.
import assert from 'node:assert/strict';
import { partyUp, realTables, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { STEP, toughen } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { keepFull, maxHp, noDeath } from './_bm2.mjs';
import { noLuaErrors, pairIn, refsOf, seam, seamGlobal, seamStage, skipWithoutBloodmoon, tablesEnv } from './_solstheim.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 12 * 60_000;
export const GROVE = '-24,19', QUEST = 'co_10';
export const HER = { id: 'bm_spriggan_co1', at: { x: -192059, y: 160702, z: 1103 } };
export const PACE = 12_000, DOWN_MS = 25_000; // s2172: a blow falls only when she has stood for so long
const RISE_MS = 30_000;

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: no phase tables (the scanner needs retail data)'); return; }
  if (!ctx.startSimPeer(GROVE)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, {
    36121: 'a death behind an open pack is read when the pack is closed, though she has risen since (OT3-3612)',
    36122: 'three deaths are enough for a friend whose pack was open at the first (OT3-3612)',
  });
  const read = (c) => c.logMatches(/\[mp\] OnDeath taken: .*bm_spriggan_co1/i).length;
  await v.play(async () => {
    const [a, b] = await v.need('two friends in the grove', async () => {
      const both = await pairIn(ctx, GROVE, 'sprig', [41, 42]);
      for (const c of both) { await waitClasses(c); maxHp[c.name] = await toughen(ctx, c, 6); }
      await partyUp(ctx, both[0], [[both[1], 'sprig-b']]);
      for (const c of both) await seamGlobal(ctx, c, 'ColonySide', 1, "Falco's side");
      for (const c of both) await seamStage(ctx, c, QUEST, 20, "Falco's errand");
      return both;
    });
    const stops = [a, b].map((c) => keepFull(ctx, c));
    const late = () => srvEvents(ctx, 'quest.risen_late').filter((e) => e.rec === HER.id);
    const menu = () => b.eval('window.omw.state.uiMode||"none"').then(String);
    const stands = (c) => c.eval(standingExpr(HER.id));
    const fell = async () => {
      await ctx.sleep(PACE);
      await a.cmd(`hitn:${HER.id}:900`);
      for (const c of [a, b]) await c.waitFor(`!(${standingExpr(HER.id)})`, STEP, `${c.name} sees her fall`);
    };
    const rises = async () => { for (const c of [a, b]) await c.waitFor(standingExpr(HER.id), RISE_MS, `${c.name} sees her rise`); };
    try {
      await v.need('beside her', async () => {
        for (const c of [a, b]) {
          await snapTo(ctx, c, HER.at, { cell: GROVE, within: 900, what: HER.id });
          await c.waitFor(standingExpr(HER.id), 60_000, `${c.name} sees her`);
        }
      });
      // The set-up: whatever fails here ends the journey, and both lines say NOT JUDGED.
      await v.need("she dies and rises by her own script behind B's open pack", async () => {
        seam(ctx, b, 'the pack by ui:Interface');
        await b.cmd('ui:Interface');
        await b.waitFor('window.omw.state.uiMode === "Interface"', STEP, "B's pack is open");
        await fell();
        await rises();
        await ctx.sleep(2_000);
        assert.equal(await menu(), 'Interface', "B's pack was closed before she stood again");
        assert.deepEqual(late(), [], 'the server raised her (quest.risen_late), not her own script');
        assert.equal(read(a), 1, "A's page has not read her first death");
        assert.equal(read(b), 0, "B's page read the death behind the open pack");
      });
      await v.beat([36121], "B's pack was open", async () => {
        await b.cmd('uimode:off');
        await b.waitFor('(window.omw.state.uiMode||"none") !== "Interface"', STEP, "B's pack is closed");
        for (const until = Date.now() + 5_000; read(b) === 0; await ctx.sleep(250)) assert.ok(Date.now() < until, "B's pack is closed, and B's page never read her first death");
      });
      await b.cmd('uimode:off');
      await v.beat([36122], 'felled twice more', async () => {
        await fell(); await rises(); await fell();
        const since = Date.now();
        while (Date.now() - since < DOWN_MS) {
          for (const c of [a, b]) assert.ok(!(await stands(c)), `she stood up a third time, ${Math.round((Date.now() - since) / 1000)} s after her third death, on ${c.name}'s page; read: A ${read(a)}, B ${read(b)}`);
          await ctx.sleep(1_000);
        }
        assert.deepEqual([read(a), read(b)], [3, 3], 'deaths read on both pages');
        assert.deepEqual(late(), [], 'the server raised her (quest.risen_late)');
      });
      for (const c of [a, b]) noDeath(ctx, c.name, 'in the grove');
    } finally {
      for (const stop of stops) await stop();
      // What each page did with her deaths and rises: the harness keeps the end of a page's log only.
      for (const c of [a, b]) for (const l of c.logMatches(/OnDeath (grant|taken|trace|state)|revive|stood up|death.*bm_spriggan_co1/i).slice(0, 60)) ctx.log(`PAGE ${c === a ? 'A' : 'B'} ${String(l).slice(0, 330)}`);
      const key = refsOf(GROVE, HER.id)[0];
      for (const e of srvEvents(ctx, 'world.script_effect').filter((x) => x.kind === 'resurrect' && x.key === key)) ctx.log(`TIME ${String(e.ts).slice(11, 23)} a Resurrect order by ${e.from ?? e.by ?? e.name ?? '?'} (${e.script})`);
    }
    noLuaErrors(a, b);
  });
  ctx.log('PASS: three deaths are enough for both');
}
