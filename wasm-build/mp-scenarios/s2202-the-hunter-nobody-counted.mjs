// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2202: THE HUNTER NOBODY COUNTED (finding 1555, OT3-2853). BM_Ceremony2 in the Tombs of Skaalara, one client. hunterScript places a
// skaal_hunter every 18 s and adds one to `huntercount`; the hunter's own script takes it off and adds one to `huntersdead`, 2 to 4 s after the
// blow, when the fall has ended. The stage 50 comes at 12 dead and a count of EXACTLY zero. s2032 has the hunt with two friends.
//   1. The five first hunters die. huntersdead is set to 10 (a SEAM: two more are needed, not seven).
//   2. The first hunter the script places is killed, and the page is reloaded before the count has moved.
//   3. Back in the tomb the player kills whoever stands there.
//   VERDICT 1555  the hunt ends: BM_Ceremony2 50, and huntercount is 0 on the page and in the record.
// Before the fix nobody took that one off: huntercount stays 1 with nobody left to kill, and the main quest stands still. Judged by what the
// player has; whether the hunter stood again or a late report counted it is logged from the server's lines (world.counted_spawn_owed, _again).
// NOT JUDGED (red): the count had moved before the page was gone, or the hunt ended and the server never owed the hunter: a late report counted it.
// SEAMS (logged): stage 10, huntersdead 10, the trip (PositionCell), toughen, health kept up; hitn: / hitnet: blows of 900.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a hunter dies of one blow; beside the chest they fight the player, and none gets out with the totem
// (105) while the page is away. About 8 minutes, estimated. RETAIL DATA (with Bloodmoon) + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { keepFull, maxHp, stage0 } from './_bm2.mjs';
import { go } from './_daedric.mjs';
import { reloadPage, toughen } from './_journey.mjs';
import { BOOT, SCRIPT_CLASSES_RULES, STEP, scriptClassesEnv, srvEvents } from './_phase.mjs';
import { solSkip } from './_solsplay.mjs';
import { gOf, seam, seamStage } from './_solstheim.mjs';
import { MARKS, stored, storedGlobal } from './_trib.mjs';
import { MARK } from './_contract.mjs';
import { verdicts } from './_verdicts.mjs';
import { ANCHORS, AT, FIRST, FIVE, HUNTER, HUT, NEEDED, QUEST, TOMB, huntersIn } from './s2032-one-hunt-with-a-drop-a-crash-and-a-relog.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 16 * 60_000;
export const NEAR_THE_END = NEEDED - 2;
const OWED = ['world.counted_spawn_owed', 'world.counted_spawn_again'];
const HUNT_MS = 240_000; // what is owed stands 20 s after the return at the earliest, a new hunter comes every 18 s

/** How the hunt stands: '' when it has ended well, else what the player is left with. */
export function huntLeft({ stage, count, dead, living }) {
  if (stage >= 100) return `a hunter got out with the totem (${QUEST} ${stage})`;
  if (stage === 50 && count === 0) return '';
  return `${QUEST} ${stage}, huntersdead ${dead}, huntercount ${count}, ${living} hunter(s) in sight`;
}

export default async function run(ctx) {
  if (solSkip('-20,25')(ctx)) return;
  const v = verdicts(ctx, { 1555: 'a hunter killed as the page closed does not keep the hunt from ending' });
  await v.play(async () => {
    const a = await ctx.launchClient('hunter', '', { ...BOOT, startCell: HUT });
    const gone = new Set();
    const deaths = (rec) => srvEvents(ctx, 'world.kill').filter((e) => String(e.refId).toLowerCase() === rec).length;
    const see = async () => huntersIn(JSON.parse(await a.eval('window.omw.state.netObjects||"{}"')), gone);
    const now = async () => ({ stage: await stage0(a, QUEST), count: await gOf(a, 'huntercount'), dead: await gOf(a, 'huntersdead'), living: (await see()).length });
    const said = () => OWED.map((e) => `${e} ${srvEvents(ctx, e).length}`).join(', ');
    /** One blow at a time until the server has the death; the moment it had it. */
    const kill = async (net, ms = 30_000) => {
      const n0 = deaths(HUNTER);
      for (const until = Date.now() + ms; Date.now() < until;) {
        await a.cmd(`hitnet:${net}:900`);
        for (const next = Date.now() + 3_000; Date.now() < next; await ctx.sleep(150)) if (deaths(HUNTER) > n0) { gone.add(net); return true; }
      }
      return false;
    };
    await v.need('the start', async () => {
      await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'journal synced');
      await a.cmd(`gvar:${MARK}:${MARKS.a}`);
      maxHp[a.name] = await toughen(ctx, a, 7);
    });
    let stop = keepFull(ctx, a);
    try {
      await v.need('the five first hunters', async () => {
        await seamStage(ctx, a, QUEST, 10, 'the first dream (s724, s1464)');
        await go(ctx, a, ANCHORS, TOMB, AT.chestA, 'to the totem');
        await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(FIRST)}]`, 60_000, 'A sees the first hunters');
        for (const until = Date.now() + 90_000; Date.now() < until && deaths(FIRST) < FIVE; await ctx.sleep(1_200)) await a.cmd(`hitn:${FIRST}:900`);
        assert.equal(deaths(FIRST), FIVE, `only ${deaths(FIRST)} of the ${FIVE} first hunters died`);
        await ctx.sleep(5_000);
        seam(ctx, a, `huntersdead = ${NEAR_THE_END} by gvar: (it read ${await gOf(a, 'huntersdead')})`);
        await a.cmd(`gvar:huntersdead:${NEAR_THE_END}`);
      });
      const first = await v.need('the first hunter the script places', async () => {
        await a.waitFor(`Object.values(JSON.parse(window.omw.state.netObjects||"{}")).some((r) => String(r).toLowerCase() === ${JSON.stringify(HUNTER)})`, 60_000, 'a hunter comes');
        return (await see())[0];
      });
      const before = await now();
      assert.ok(await kill(first), `the blows on hunter ${first} never killed it`);
      const at = await now();
      ctx.log(`hunter ${first} is dead; before the blow ${JSON.stringify(before)}, as the page closes ${JSON.stringify(at)}`);
      if (at.dead !== before.dead) { v.skip(1555, 'the count had moved before the page was gone'); return; }
      await stop();
      await reloadPage(a);
      stop = keepFull(ctx, a);
      ctx.log(`back in the tomb: ${JSON.stringify(await now())}; the server: ${said()}`);

      const restOfTheHunt = async () => {
        let s = await now();
        for (const until = Date.now() + HUNT_MS; Date.now() < until && huntLeft(s) && s.stage < 100; s = await now()) {
          const [net] = await see();
          if (net) ctx.log(`  hunter ${net}: ${await kill(net) ? 'killed' : 'did not die'}; ${JSON.stringify(await now())}`);
          await ctx.sleep(1_000);
        }
        ctx.log(`the end: ${JSON.stringify(s)}; the server: ${said()}`);
        assert.equal(huntLeft(s), '', `after ${HUNT_MS / 1000} s: ${huntLeft(s)}`);
        await ctx.sleep(6_000);
        const kept = Number(storedGlobal(await stored(ctx, MARKS.a), 'huntercount') ?? 0);
        assert.equal(kept, 0, `the record's huntercount is ${kept}`);
      };
      const why = await restOfTheHunt().then(() => '', (e) => String(e.message).split('\n')[0]);
      if (why) v.fail(1555, why);
      else if (!OWED.some((e) => srvEvents(ctx, e).length)) v.skip(1555, 'the hunt ended, but the hunter was never owed: a late report had counted it');
      else v.ok(1555, 'the hunter was owed, and the hunt ended');
    } finally { await stop(); }
    assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  });
  ctx.log('PASS: the hunt ends, although one hunter died as the page closed');
}
