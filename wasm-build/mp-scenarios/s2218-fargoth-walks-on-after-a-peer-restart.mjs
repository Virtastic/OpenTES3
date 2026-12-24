// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2218: THE SIMULATOR DIES WHILE FARGOTH IS ON HIS WAY (finding 2001, OT3-3083). One player on Seyda Neen's lighthouse.
// lookoutScript, on the player's page, sends him over seven legs and waits after each for his arrival. The order lived in the
// simulator alone: a new one stood him up where he was, nobody told him to walk on, and the script waited for good.
//   1. He has been at the tree and is on his way to the wall.
//   2. The peer is killed like a crash and comes back.
//   3. The server gives the order once more, and only once ("world.script_order_again").
//   4. He goes on from where he was, not from home, and does the other six legs in order.
// The real question is 3 and 4 on a real engine: the new peer may still be loading Seyda Neen when the order comes, and keeps it.
// NOT JUDGED when he was not on the screen, or at the wall already, as the peer was killed.
// Not here: a restart of the SERVER (finding 1476).
// SEAMS (logged): those of s184 (the errand by the quest: hook, the way up by snapto, the night by rest:), the kill.
// RETAIL DATA + managed peer + TEST_HOOKS. Script classes ON or OFF. Needs the peer image (server and peer Lua) with
// "CL (OT3-3083)"; no engine bake of its own. About 8 minutes. Unrun at commit.
import { ARRIVED, LEGS, cameFromHome, climb, d2, fargothFrom, keepWatching, passed } from './_lookout.mjs';
import { restartPeer } from './_peerdown.mjs';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, scriptClassesEnv, srvEvents, waitClasses } from './_phase.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 16 * 60_000;
export const serverRules = `restSky = "personal"${SCRIPT_CLASSES_RULES}`;
export const serverEnv = scriptClassesEnv;

/** After the tree he stands for 3 s and then sets out for the wall, some 550 units away: that long after the tree he is on his way. */
export const ON_HIS_WAY_MS = 5_000;
/** So long after the order his places are looked at: from HOME he would be past the ring by then. */
export const LOOK_MS = 12_000;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, { 2001: 'a restart of the simulator in the middle of his walk: he is sent on once and does the rest of the way' });
  await v.play(async () => {
    const a = await ctx.launchClient('watch-a', '', BOOT);
    let been = 0;
    const said = () => srvEvents(ctx, 'world.script_order_again').filter((e) => e.kind === 'ai' && e.result === 'forwarded');
    const walk = async (upTo, ms) => {
      const end = Date.now() + ms;
      let f = null;
      while (been < upTo) {
        if (Date.now() > end) throw new Error(`he was at ${been} of ${LEGS.length} places, next is the ${LEGS[been][0]}; last seen at ${JSON.stringify(f)}`);
        f = await fargothFrom(a);
        if (f && d2(f, LEGS[been][1]) < ARRIVED) { ctx.log(`at the ${LEGS[been][0]}`); been++; }
        await ctx.sleep(700);
      }
    };
    await v.need('on the lighthouse at night', async () => {
      await waitClasses(a);
      await a.waitFor('!!JSON.parse(window.omw.state.actorProbe||"{}").fargoth', 300_000, 'A sees Fargoth');
      await climb(ctx, a);
    });
    await v.need('he goes to the tree', () => walk(1, 180_000));
    await ctx.sleep(ON_HIS_WAY_MS);
    const before = await fargothFrom(a);
    // Without a place on the way to compare with, nothing after this could count.
    if (!before) { v.skip(2001, 'he was not on the screen before the peer was killed'); return; }
    if (d2(before, LEGS[1][1]) < ARRIVED) { v.skip(2001, 'he was at the wall before the peer was killed'); return; }
    const eye = keepWatching(ctx, a);
    let again = Infinity; // the readings before this one are from the time without orders
    const { stillMs } = await restartPeer(ctx, a, { settleMs: 1_000 });
    ctx.log(`he was at ${JSON.stringify(before)}; ${Math.round(stillMs / 1000)} s without a simulator`);
    await v.beat([2001], 'he is sent on', async () => {
      for (const end = Date.now() + 60_000; said().length === 0;) {
        if (Date.now() > end) throw new Error('no order was given again');
        await ctx.sleep(1_000);
      }
      ctx.log(`given again: ${JSON.stringify(said()[0])}`);
      again = eye.seen.length;
    });
    await v.beat([2001], 'from where he was, not from home', async () => {
      await ctx.sleep(LOOK_MS);
      const seen = await eye.stop(), bad = cameFromHome(seen);
      ctx.log(`${seen.length} readings since: ${seen.map((f) => `${Math.round(f.x)},${Math.round(f.y)}`).filter((x, i, l) => x !== l[i - 1]).join(' ')}`);
      been = passed(seen.slice(again), been);
      ctx.log(`he has been at ${been} of ${LEGS.length} places by now`);
      if (bad) throw new Error(`he came from home: seen at ${JSON.stringify(bad)}`);
      if (seen.length < 10) throw new Error(`he was on the screen in ${seen.length} readings only`);
    });
    await v.beat([2001], 'and does the rest of his way', () => walk(LEGS.length, 300_000));
    await v.beat([2001], 'one order for one restart', async () => {
      const n = said().length;
      if (n !== 1) throw new Error(`given again ${n} times`);
    });
  });
}
