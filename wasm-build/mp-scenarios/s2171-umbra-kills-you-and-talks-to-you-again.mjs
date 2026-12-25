// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2171: UMBRA KILLS YOU, YOU COME BACK, AND HE TALKS TO YOU (finding 1433). One player and Umbra (MS_Umbra), the quest that
// stopped at 50 in the solo run of fa9f1157.
//   1. A asks Umbra for his name and gives him the death he wants: the line itself starts the fight. A, a new character, falls.
//   2. A gets up, goes back to him and talks to him: he must answer.
// Before the fix the line had put the fight on the page's copy of him, he won before the simulator had said it (it looks once a
// second), and nobody ever ended it: he stood there calm, and A's own engine said "in combat" to every try to talk.
// A fight that lasts longer IS said, and its end too, if late: the old code passes then. So the page's line at the respawn decides
// whether a round proves anything: it names Umbra and says "never said". A dies up to ROUNDS times until one does. None: NOT JUDGED.
// If he really fights A again (his line also does SetFight 100), a refused talk is not 1433 either: NOT JUDGED, with the reason.
// SEAMS (logged): the way to the hill with Position. The talk, the topics, the answer, the death and the respawn are played.
// RETAIL DATA + managed peer + TEST_HOOKS + phase tables. Script classes OFF or ON: the fight is a line's.
// Images: engine (page Lua and C++) AND peer image must contain the commit "CL (OT3-2676)". About 8 minutes. Unrun at commit.
import assert from 'node:assert/strict';
import { converse, scriptMove } from './_contract.mjs';
import { heldByPeer } from './_dayone.mjs';
import { poseOf } from './_journey.mjs';
import { BOOT, RETAIL, realTables, srvEvents, standingExpr } from './_phase.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;

export const WHO = 'umbra', TOWN = '-2,-9', HILL = '7,-7', VIA = 'vodunius nuccius', VIA_HILL = 'terrain_rock_ma_59';
export const NAME = '202192173398937963', WARRIOR = '1069934151909518569', FIGHT = '92389111277639271', SPARE = '6380274872805310243';
export const AT_HILL = { x: 61200, y: -52100, z: 2800 };
export const ROUNDS = 3, NEAR = 600;
export const CLAIMS = { 1433: 'who killed you in a fight you had asked for talks to you when you come back' };
export const ENDED = /\[mp\] up again after our death: umbra still fought us on this page, ended \(never said\)/;

/** One round. 'proved': the fix let A talk; 'nothing': the old code would have passed too; or why it is no word on 1433.
 *  Throws on the lock-out. `lock`: the page's dialogueLock after a failed talk; `again`: A's deaths since the respawn. */
export function judge({ talked, why, ended, lock, again }) {
  if (talked) return ended ? 'proved' : 'nothing';
  if (again > 0) return `Umbra's hill killed A again (${again}) before the talk`;
  // The server grants, no window opens, and the client gives the grant back as "noopen".
  if (lock?.granted === true || lock?.why === 'noopen') throw new Error(`Umbra was granted and does not talk to A: ${why}`);
  return `the talk was refused, ${JSON.stringify(lock ?? null)}: ${why}`;
}

const position = (p) => `Player->Position ${p.x} ${p.y} ${p.z} 0`;
const ALIVE = 'Number(String(window.omw.state.selfStats||"0").split("/")[0]) > 0';

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!realTables()) { ctx.log('SKIP: no phase tables'); return; }
  if (!ctx.startSimPeer(TOWN)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS); // the harness lets A up again at once, in TOWN
  await v.play(async () => {
    const a = await ctx.launchClient('duel-a', '', BOOT);
    const deaths = () => srvEvents(ctx, 'player.death', 1e9).filter((e) => e.name === a.name).length;
    const respawns = () => srvEvents(ctx, 'respawn.sent', 1e9).length; // it names no player: A is the only one
    const endings = () => a.logMatches(ENDED).length;
    const toHill = async (via) => {
      ctx.log('SEAM: to Umbra by Position');
      await scriptMove(ctx, a, via, position(AT_HILL), /^7,-7$/, 'beside Umbra');
      await a.waitFor(standingExpr(WHO), 120_000, 'A sees Umbra');
    };

    await v.need('A goes to Umbra', async () => {
      await a.waitFor('window.omw.state.journalSynced === "true"', 60_000, 'the journal is there');
      await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'A is settled');
      await heldByPeer(a, TOWN);
      await toHill(VIA);
      await heldByPeer(a, HILL);
    });
    let last = 'nothing';
    for (let round = 1; round <= ROUNDS && last === 'nothing'; round++) {
      const seen = { talked: false, why: '', ended: false, lock: null, again: 0 };
      const fell = deaths(), up = respawns(), before = endings();
      let since = 0;
      await v.need(`round ${round}: A gives him the death he asks for`, async () => {
        await converse(ctx, a, WHO, [...(round === 1 ? [{ topic: 'name is unimportant', expectInfo: NAME }] : []),
          { topic: 'die like a warrior', expectInfo: WARRIOR }, { choice: 1, expectInfo: FIGHT }]);
        const t0 = Date.now(); // A stands still
        while (respawns() === up) {
          assert.ok(Date.now() - t0 < 90_000, deaths() > fell ? 'A fell and was never let up' : 'A never fell: nothing is proved');
          await ctx.sleep(250);
        }
        ctx.log(`  round ${round}: A fell and was let up within ${Date.now() - t0} ms of the talk`);
        await a.waitFor(ALIVE, 60_000, 'A is up again');
        await ctx.sleep(4_000); // the simulator's repeat of a fight that goes on (1.5 s) is in
        seen.ended = endings() > before;
        since = deaths();
        const me = await poseOf(a), here = String(await a.eval('window.omw.state.cell||""'));
        ctx.log(`  round ${round}: up in "${here}" at ${JSON.stringify(me)}; ${a.logMatches(/up again after our death/).slice(-2).join(' | ') || 'no fight was left on the page'}`);
        if (here !== HILL || !me || Math.hypot(me.x - AT_HILL.x, me.y - AT_HILL.y) > NEAR) await toHill(here === HILL ? VIA_HILL : VIA);
      });
      try {
        await converse(ctx, a, WHO, [{ topic: 'die like a warrior', expectInfo: WARRIOR }]);
        seen.talked = true;
      } catch (e) {
        seen.why = String(e?.message ?? e).split('\n')[0];
        seen.lock = JSON.parse(String(await a.eval('window.omw.state.dialogueLock||"null"')) || 'null');
      }
      seen.again = deaths() - since;
      ctx.log(`  round ${round}: ${JSON.stringify(seen)}`);
      try { last = judge(seen); } catch (e) { v.fail(1433, e.message); return; }
      if (last === 'proved') v.ok(1433, `round ${round}: only the page had the fight, and he talks`);
      else if (last !== 'nothing') { v.skip(1433, last); return; }
    }
    if (last === 'nothing') v.skip(1433, `in ${ROUNDS} rounds the simulator had said the fight, or it was over on the page: the old code would pass too`);
    await v.need('A lets him be', () => converse(ctx, a, WHO, [{ topic: 'die like a warrior', expectInfo: WARRIOR }, { choice: 2, expectInfo: SPARE }]));
    const errs = a.luaErrors();
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.slice(0, 5).join('\n'));
  });
}
