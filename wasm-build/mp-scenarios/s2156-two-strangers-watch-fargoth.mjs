// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2156: TWO STRANGERS WATCH FARGOTH (findings 1360 and 1361, OT3-2499 and OT3-2504). Two players, no party.
// MS_Lookout: from Seyda Neen's lighthouse, at night, lookoutScript leads Fargoth over seven AiTravel legs to the stump
// with his money and home again. It runs on each watcher's page; there was one Fargoth for all of them.
//   1. A and B climb the lighthouse. A has the errand (MS_Lookout 20): A's Fargoth sets out.
//   2. When A's stands at the wall, B takes the errand: B's must begin at the beginning, at the tree, while A's goes on
//      to the shore. Before the fix B's order took the one Fargoth back to the tree, and each arrival was told to both.
//   3. 1360: each of them sees their own do the whole way in order, and fargothwalk is 2 (the stump is filled) for both.
//   4. 1361: no leg is missing (the seventh order in a minute was dropped, and he stood still for good).
// SEAMS (logged): the errand by the quest: hook, the way up by snapto (s184), the night by rest:.
// RETAIL DATA + managed peer + TEST_HOOKS. Needs a server with 1360 and 1361; no engine bake of its own. Unrun at commit.
import assert from 'node:assert/strict';
import { hasExpr } from './_journey.mjs';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, scriptClassesEnv, waitClasses } from './_phase.mjs';
import { ARRIVED, LEGS, climb, d2, probeOf } from './_lookout.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000; // counted from the start: two boots and the climbs too
export const serverRules = `restSky = "personal"${SCRIPT_CLASSES_RULES}`; // the night is each watcher's own (s184)
export const serverEnv = scriptClassesEnv;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, { 1360: 'two strangers at different legs each saw their own Fargoth go the whole way',
    1361: 'he was sent on every one of his seven legs' });
  await v.play(async () => {
    const [a, b] = await Promise.all(['watch-a', 'watch-b'].map((n) => ctx.launchClient(n, '', BOOT)));
    /** Where each one's Fargoth has been, in order: indices of LEGS. */
    const been = new Map([[a, []], [b, []]]);
    const look = async (c) => {
      const f = (await probeOf(c)).fargoth, was = been.get(c);
      if (!f) return;
      const at = LEGS.findIndex(([, p], i) => i === was.length && d2(f, p) < ARRIVED);
      if (at >= 0) { was.push(at); ctx.log(`${c.name}: at the ${LEGS[at][0]}`); }
    };
    const watch = async (until, ms, what) => {
      const end = Date.now() + ms;
      while (!until()) {
        if (Date.now() > end) throw new Error(`${what}: A's was at ${been.get(a).length} of 7 places, B's at ${been.get(b).length}`);
        await look(a); await look(b);
        await ctx.sleep(700);
      }
    };
    await v.need('both on the lighthouse at night', async () => {
      for (const c of [a, b]) {
        await waitClasses(c);
        await c.waitFor('!!JSON.parse(window.omw.state.actorProbe||"{}").fargoth', 300_000, `${c.name} sees Fargoth`);
      }
      await climb(ctx, a, { errand: false }); // one after the other: both are set down on the same spot
      await climb(ctx, b, { errand: false });
    });
    await v.need('A\'s Fargoth sets out', async () => {
      await a.cmd('quest:ms_lookout:20');
      await watch(() => been.get(a).length >= 2, 180_000, 'A\'s at the wall');
    });
    assert.equal(been.get(b).length, 0);
    await b.cmd('quest:ms_lookout:20');
    await v.beat([1360], 'B\'s begins at the tree while A\'s goes on', () => watch(() => been.get(b).length >= 1 && been.get(a).length >= 3, 120_000, 'the tree for B, the shore for A'));
    await v.beat([1360, 1361], 'both go the whole way, home again', () => watch(() => been.get(a).length === LEGS.length && been.get(b).length === LEGS.length, 240_000, 'home'));
    for (const c of [a, b]) await v.beat([1360], `${c.name}: the stump is filled for them (fargothwalk)`, () => c.waitFor(`${hasExpr('globalVars', 'fargothwalk', 2)} || ${hasExpr('globalVars', 'fargothwalk', 3)}`, 30_000, `${c.name}: fargothwalk 2`));
    assert.deepEqual([...a.luaErrors(), ...b.luaErrors()], [], 'no Lua error');
  });
}
