// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2220: THE SERVER RESTARTS WHILE FARGOTH IS ON HIS WAY, AS ON A RELEASE NIGHT (finding 1476, OT3-3077). One player on Seyda
// Neen's lighthouse; s2218 is the same with the simulator alone.
// lookoutScript, on the player's page, sends him over seven legs and waits after each for his arrival. With the server the order,
// his copy, its place and who waits were gone: he stood at home and the script waited for good.
//   1. He has been at the tree and is on his way to the wall.
//   2. The server is stopped as for a deploy (SIGTERM), its simulator with it, and comes back; the page stays open and joins again.
//   3. The server finds the walk in the player's record ("quest.walk_again") and the new simulator is told it, once.
//   4. He goes on from where he was, not from home, and does the other six legs in order.
// NOT JUDGED when he was not on the screen, or at the wall already, as the server went down.
// SEAMS (logged): those of s184 (the errand by the quest: hook, the way up by snapto, the night by rest:).
// RETAIL DATA + managed peer + TEST_HOOKS. Script classes ON or OFF. Needs the peer image (server and peer Lua) with
// "CL (OT3-3077)"; no engine bake of its own. About 9 minutes. Unrun at commit.
import { ARRIVED, LEGS, cameFromHome, climb, d2, fargothFrom, keepWatching, passed } from './_lookout.mjs';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, scriptClassesEnv, srvEvents, waitClasses } from './_phase.mjs';
import { restartAndRejoin } from './_systems.mjs';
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
  const v = verdicts(ctx, { 1476: 'a restart of the server in the middle of his walk: he is sent on once and does the rest of the way' });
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
    if (!before) { v.skip(1476, 'he was not on the screen before the server went down'); return; }
    if (d2(before, LEGS[1][1]) < ARRIVED) { v.skip(1476, 'he was at the wall before the server went down'); return; }
    ctx.log(`he is at ${JSON.stringify(before)}: the server goes down`);
    const eye = keepWatching(ctx, a);
    let again = Infinity; // the readings before this one are from the time without orders
    await restartAndRejoin(ctx, [a]);
    await v.beat([1476], 'the server knows of his walk', async () => {
      for (const end = Date.now() + 60_000; srvEvents(ctx, 'quest.walk_again').length === 0;) {
        if (Date.now() > end) throw new Error('it is not in the record, or nobody looked');
        await ctx.sleep(1_000);
      }
    });
    await v.beat([1476], 'he is sent on', async () => {
      for (const end = Date.now() + 60_000; said().length === 0;) {
        if (Date.now() > end) throw new Error('no order was given again');
        await ctx.sleep(1_000);
      }
      ctx.log(`given again: ${JSON.stringify(said()[0])}`);
      again = eye.seen.length;
    });
    await v.beat([1476], 'from where he was, not from home', async () => {
      await ctx.sleep(LOOK_MS);
      const seen = await eye.stop(), bad = cameFromHome(seen);
      ctx.log(`${seen.length} readings since: ${seen.map((f) => `${Math.round(f.x)},${Math.round(f.y)}`).filter((x, i, l) => x !== l[i - 1]).join(' ')}`);
      been = passed(seen.slice(again), been);
      ctx.log(`he has been at ${been} of ${LEGS.length} places by now`);
      if (bad) throw new Error(`he came from home: seen at ${JSON.stringify(bad)}`);
      if (seen.length < 10) throw new Error(`he was on the screen in ${seen.length} readings only`);
    });
    await v.beat([1476], 'and does the rest of his way', () => walk(LEGS.length, 300_000));
    await v.beat([1476], 'one order for one restart', async () => {
      const n = said().length;
      if (n !== 1) throw new Error(`given again ${n} times`);
    });
  });
}
