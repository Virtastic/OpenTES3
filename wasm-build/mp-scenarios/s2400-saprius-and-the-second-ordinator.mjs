// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2400: DO BOTH ORDINATORS GO FOR SAPRIUS ENTIUS FOR THE SECOND PLAYER TOO? (OT3-2697, OT3-1063 finding 1449, the half that is open.)
// sapriusAttack hides the two Ordinators, waits until his greeting shows them, and sets each on him once. With script classes on it runs on
// the simulator, on the two bodies everybody shares, so by reading it sets them on him for the first player only. Both attack on sight
// (Fight 100): left without that order the second probably goes for the player instead. NOTHING IS MENDED BEFORE THIS HAS RUN.
//   1. A and B, no party, stand in "Vivec, Arena Storage" with IL_ProtectEntius 10. Neither sees an Ordinator.
//   2. A greets Saprius (stage 40) and is put at the room's far door at once, so it shows whom each one runs to. B still sees neither. A strikes
//      both down.
//   3. B greets him: do both go for him again?
// VERDICT 1449: for B as for A. On today's build FAIL is the fault proven (_2 goes for B, or stands). A is the control: without both for A, NOT JUDGED.
// VERDICT 144901: who has not spoken to him sees no Ordinator (what the class alone would break, page 1449).
// VERDICT 144902: each page gave its own two orders (sapriusattack). NOT JUDGED on a build where the simulator runs the script: no pass there.
// Over the last 10 s an Ordinator "goes for Saprius" (walked 100 units or more, within 250 of him half of the time, the player 600 or more from
// him), "goes for the player" (within 250 of the player half of the time), or "stands". Else "unclear", and no verdict; the numbers are in the line.
// BY NAME ONLY (standalone: a sweep leaves it out, for it is red until the mend): HARNESS_STANDALONE=1 SCENARIOS=s2400 ... run-harness.sh.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the quest: hook's stage 10 shows Saprius (Frald's line does in the game); Saprius outlives A's fight;
// the two do not stand beside him from the start; they see the player at the door. RETAIL DATA + managed peer + TEST_HOOKS (quest:, bot:, snapto:, hitn:). Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, STEP, killUntil, peerLines, realTables, rowOf, scriptClassesEnv, standingExpr, waitClasses } from './_phase.mjs';
import { srvMatching } from './_journey.mjs';
import { stageExpr } from './_dialogue.mjs';
import { converse } from './_contract.mjs';
import { heldByPeer, raisePool, snapTo } from './_dayone.mjs';
import { stageByHook } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const standalone = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
export const CELL = 'Vivec, Arena Storage', QUEST = 'il_protectentius', SAPRIUS = 'saprius entius', SCRIPT = 'sapriusattack';
export const TWO = ['ordinator wander_ilpe_1', 'ordinator wander_ilpe_2'];
export const GREETING = '10909327311897330757'; // Journal 40, both ->Enable, StartCombat "ordinator wander_ilpe_1"
export const FAR = { x: 26, y: -3, z: -40 }; // where a load door lets one in, about 1,000 units from Saprius
const EVERY = 250, WATCH = 25_000;

/** What one Ordinator did. `rows`: [his [x, y], Saprius's, the player's] while both were seen alive, oldest first, EVERY ms apart. */
export function didHe(rows) {
  if (rows.length < 40) return { did: 'unclear', why: `seen beside Saprius in ${rows.length} looks only` };
  const far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]), last = rows.slice(-40);
  const share = (f) => last.filter(f).length / last.length, pc = (x) => `${Math.round(x * 100)} %`;
  const walked = Math.round(Math.max(...rows.map(([o]) => far(o, rows[0][0]))));
  const him = share(([o, s, p]) => far(o, s) <= 250 && far(o, p) > 250), me = share(([o, , p]) => far(o, p) <= 250), apart = share(([, s, p]) => far(s, p) >= 600);
  const why = `walked ${walked}; in the last 10 s near Saprius ${pc(him)}, near the player ${pc(me)}, these two apart ${pc(apart)}; ${Math.round(far(rows[0][0], rows[0][1]))} from Saprius at first`;
  if (apart < 0.9) return { did: 'unclear', why };
  return { did: me >= 0.5 ? 'goes for the player' : walked >= 100 && him >= 0.5 ? 'goes for Saprius' : walked < 100 && him < 0.5 ? 'stands' : 'unclear', why };
}

/** The page keeps the places of the three and of the player from now on, so the first look is before anybody has moved. */
const startLooking = (c) => c.eval(`(function(){clearInterval(window.__s2400t);window.__s2400=[];window.__s2400t=setInterval(function(){
  var p=JSON.parse(window.omw.state.actorProbe||"{}");window.__s2400.push(${JSON.stringify([SAPRIUS, ...TWO])}.map(function(k){var v=p[k];return v&&v.dead!==true?[Math.round(v.x),Math.round(v.y)]:null;}).concat([(function(q){return q?[Math.round(q.x),Math.round(q.y)]:null;})(JSON.parse(window.omw.state.pose||"null"))]));},${EVERY});return 1;})()`);
const looked = async (c) => JSON.parse(await c.eval('JSON.stringify(window.__s2400||[])'));

export default async function run(ctx) {
  if (!RETAIL || !realTables()) { ctx.log('SKIP: retail data and the phase tables are required'); return; }
  if (!ctx.startSimPeer('3,-12')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, { 1449: 'both Ordinators go for Saprius for the second player as for the first', 144901: 'nobody sees an Ordinator before they have spoken to Saprius',
    144902: 'each page orders its own two Ordinators on him' });
  const did = {}, ids = {};
  const seesNone = async (c, when) => {
    for (const o of TWO) assert.ok(!await c.eval(standingExpr(o)), `${c.name} sees ${o} ${when}`);
  };
  const greet = async (c, who) => {
    await startLooking(c);
    await converse(ctx, c, SAPRIUS, [{ greets: GREETING }]);
    await snapTo(ctx, c, FAR, { cell: CELL, within: 200, what: "the room's far door" });
    await c.waitFor(stageExpr(QUEST, 40), STEP, `${who}: the greeting wrote ${QUEST} 40`);
    await ctx.sleep(WATCH);
    const all = await looked(c);
    did[who] = TWO.map((_, i) => didHe(all.filter((r) => r[0] && r[i + 1] && r[3]).map((r) => [r[i + 1], r[0], r[3]])));
    ctx.log(`${who}: ${TWO.map((o, i) => `${o} ${did[who][i].did} (${did[who][i].why})`).join('; ')}`);
  };
  await v.play(async () => {
    const [a, b] = await v.need('both in the storage room at 10', async () => {
      const pair = [];
      for (const label of ['se-a', 'se-b']) {
        const c = await ctx.launchClient(label, '', { ...BOOT, startCell: CELL });
        pair.push(c);
        await waitClasses(c);
        await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
        await stageByHook(ctx, c, QUEST, 10, "Frald's order is s1412's");
        await c.waitFor(standingExpr(SAPRIUS), 180_000, `${c.name}: stage 10 shows ${SAPRIUS}`);
        await heldByPeer(c, CELL);
        ids[c === pair[0] ? 'A' : 'B'] = String(await c.eval('String(window.omw.state.playerId||"")'));
      }
      await raisePool(pair[0], 180);
      await raisePool(pair[1], 120);
      return pair;
    });
    await v.beat([144901], 'before anybody speaks', async () => { await seesNone(a, 'before anybody has spoken'); await seesNone(b, 'before anybody has spoken'); });
    await v.need("A's greeting", () => greet(a, 'A'));
    await v.beat([144901], "during A's fight", () => seesNone(b, 'though only A has spoken'));
    await v.need("A's two Ordinators struck down", async () => {
      for (const o of TWO) {
        const at = await rowOf(a, o);
        assert.ok(at, `${o} is not on A's screen any more`);
        await snapTo(ctx, a, { x: at.x + 80, y: at.y, z: at.z }, { cell: CELL, within: 300, what: `beside ${o}` });
        const k = await killUntil(ctx, a, o, { dmg: 90, budgetMs: 120_000 }); assert.ok(k.n >= 0, `${o} still stands for A (${k.how})`);
      }
    });
    await ctx.sleep(5_000);
    await v.need("B's greeting", () => greet(b, 'B'));

    const says = (w) => `${w}: ${did[w].map((d, i) => `_${i + 1} ${d.did}, ${d.why}`).join('; ')}`;
    if (did.A.some((d) => d.did !== 'goes for Saprius')) v.skip(1449, `not both for the first player either, so B proves nothing. ${says('A')} | ${says('B')}`);
    else if (did.B.every((d) => d.did === 'goes for Saprius')) v.ok(1449, says('B'));
    else if (did.B.some((d) => d.did === 'stands' || d.did === 'goes for the player')) v.fail(1449, says('B'));
    else v.skip(1449, says('B'));

    const line = /\[mp\] script order combat on (ordinator wander_ilpe_[12]) by player (\S+) \(sapriusattack\)/i;
    const orders = [...new Set(peerLines(ctx).map((l) => line.exec(l)).filter(Boolean).map((m) => `${m[2]} ${m[1].toLowerCase()}`))].sort();
    ctx.log(`orders of ${SCRIPT} on the simulator: ${JSON.stringify(orders)} (players ${JSON.stringify(ids)})`);
    if (orders.length === 0) v.skip(144902, `no order of ${SCRIPT}: the simulator runs the script itself on this build`);
    else await v.beat([144902], 'two orders from each of the two', async () => {
      assert.equal(orders.length, 4, `orders: ${JSON.stringify(orders)}`);
      const forged = srvMatching(ctx, /world\.script_order_forged/).filter((e) => String(e.script).toLowerCase() === SCRIPT);
      assert.equal(forged.length, 0, `the server called one forged: ${JSON.stringify(forged[0])}`);
    });
  });
}
