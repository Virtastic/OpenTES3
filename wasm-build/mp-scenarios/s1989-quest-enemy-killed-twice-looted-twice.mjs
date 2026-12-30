// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1989: AN ENEMY A QUEST BRINGS IN, KILLED BY ONE CHARACTER AND THEN BY ANOTHER, AND BOTH LOOT THE BODY (OT3-1063 finding
// 780, OT3-2085). The blade in the Bloodskal Barrow writes BM_Bloodskal01 10 for whoever picks it up, and that wakes five
// undead there, for that character only. The sim peer has one object for each of them: it dies for A, stands up
// again and dies for B. The body used to be bare for both: every take was refused (absent_in_phase).
//   1. A and B, strangers to each other, stand by the blade; the barrow is empty for both.
//   2. A takes the blade: the skeleton champion stands for A and not for B.
//   3. A kills it and takes the iron shield it carries.
//   4. B takes their own copy of the blade: the champion stands for B, who kills it and takes their own shield.
//   5. A opens the body once more: no second shield. No open or take was refused, and each death was its own killer's alone.
//   6. VERDICT 1844, of its own: A reloads the page. The body lies there for A as they left it, and opened again it gives no second shield (findings
//      1842 and 1844: without A's own record of it, it is full again). That the record outlives two weeks is proven by dungeontwice1844.test.ts only.
// SEAMS: PositionCell into the barrow, the activate: hook on the blade, hitn: blows, the loot: hook on the body, toughen.
// NEEDS: retail data with Bloodmoon, the phase tables, the managed peer, TEST_HOOKS, a server and a peer with finding 780.
// Unrun at commit time.
import assert from 'node:assert/strict';
import { deadExpr, goneExpr, killUntil, privateKillProof, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, STEP, countOf, countUntil, reloadPage, toughen } from './_journey.mjs';
import { goInto, noLuaErrors, pairIn, stageIs, tablesEnv } from './_solstheim.mjs';
import { solSkip } from './_solsplay.mjs';
import { activateAnswer } from './_hookanswer.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

export const HUT = "Skaal Village, Shaman's Hut", VIA = 'korst wind-eye';
export const BARROW = 'Solstheim, Bloodskal Barrow', BESIDE = { x: 0, y: -2960, z: -60 }; // 180 u from the blade
export const BLADE = 'bm_nordic_silver_lgswd_bloodska', QUEST = 'bm_bloodskal01', STAGE = 10;
export const FOE = 'bm_sk_champ_bloodskal01', LOOT = 'iron_shield';

/** The loot: hook on the champion's body; how many shields the pack holds afterwards. */
async function lootBody(ctx, c, want) {
  await c.eval('window.omw.state.lootTest = ""; 1');
  await c.cmd(`loot:${FOE}:${LOOT}`);
  await c.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, `${c.name}: the loot: hook never answered for ${FOE}`);
  const said = String(await c.eval('window.omw.state.lootTest'));
  if (want > 0) await countUntil(ctx, c, LOOT, (n) => n >= want, 10_000).catch(() => {});
  await ctx.sleep(4_000); // a take the server refuses is put back
  return { said, n: await countOf(c, LOOT) };
}

/** `c` takes the blade, meets the champion, kills it and loots the body. */
async function wakeKillLoot(ctx, c, who) {
  const got = await activateAnswer(ctx, c, BLADE);
  assert.ok(!got.missed, `${who} finds no ${BLADE} in the barrow`);
  await stageIs(c, QUEST, STAGE, `${who} picked up the blade`);
  assert.equal(await countOf(c, BLADE), 1, `${who} has the blade once`);
  await c.waitFor(standingExpr(FOE), LONG, `${who} does not see ${FOE} stand up`);
  assert.equal(await countOf(c, LOOT), 0, `${who} has a shield before the fight`);
  const k = await killUntil(ctx, c, FOE, { dmg: 400, every: 1_500, budgetMs: 180_000 });
  assert.ok(k.n >= 0, `${who} never killed ${FOE} (${k.how}${k.why ? `: ${k.why}` : ''})`);
  await privateKillProof(ctx, c, FOE, k.marks);
  const r = await lootBody(ctx, c, 1);
  assert.equal(r.n, 1, `${who}: the shield on ${FOE}'s body is not in the pack once (${r.said})`);
  ctx.log(`ok: ${who} took the blade, killed ${FOE} (${k.n} blows, ${k.how}) and took the shield from the body`);
}

export default async function run(ctx) {
  if (solSkip('-22,16')(ctx)) return;
  const [a, b] = await pairIn(ctx, HUT, 'n89', [1989, 1990]);
  await Promise.all([toughen(ctx, a, 8), toughen(ctx, b, 8)]);
  // Whose death each was. (Not world.kill: that is the tally of the world's own scripts, and it counts every kill.)
  const deaths = () => srvEvents(ctx, 'phase.phase_copy_death').filter((e) => String(e.recordId).toLowerCase() === FOE);
  const deaths0 = deaths().length;
  const refused0 = srvEvents(ctx, 'phase.refused').length;

  // --- 1. both by the blade.
  for (const c of [a, b]) await goInto(ctx, c, VIA, BARROW, BESIDE);
  await ctx.sleep(5_000);
  for (const c of [a, b]) assert.ok(await c.eval(goneExpr(FOE)), `${c.name} sees ${FOE} before anybody touched the blade`);

  // --- 2, 3. A's turn; B sees nothing of it.
  await wakeKillLoot(ctx, a, 'A');
  assert.ok(await b.eval(goneExpr(FOE)), `B sees ${FOE}, which only A's quest brought in`);
  assert.equal(await countOf(b, LOOT), 0, 'B holds a shield nobody gave them');

  // --- 4. B's turn.
  await ctx.sleep(5_000); // the peer stands its one object up again
  await wakeKillLoot(ctx, b, 'B');

  // --- 5. once each.
  assert.equal((await lootBody(ctx, a, 0)).n, 1, 'A took a second shield from the same body');
  assert.equal(await countOf(a, BLADE), 1, 'A holds the blade once');
  const refused = srvEvents(ctx, 'phase.refused').slice(refused0).filter((e) => /^Container/.test(String(e.name)));
  assert.equal(refused.length, 0, `opens or takes were refused: ${JSON.stringify(refused.slice(0, 5))}`);
  const own = deaths().slice(deaths0);
  assert.ok(own.length === 2 && own.every((e) => e.chars === 1), `each death of ${FOE} is its own killer's alone: ${JSON.stringify(own)}`);
  noLuaErrors(a, b);

  // --- 6. A comes back to a body that is searched. Its own verdict: the steps before are judged already.
  const v = verdicts(ctx, { 1844: 'a searched body lies there searched when its killer comes back' });
  await v.beat([1844], 'A comes back to the body', async () => {
    await reloadPage(a);
    await a.waitFor(deadExpr(FOE), 90_000, `A sees ${FOE} lying there`);
    await toughen(ctx, a, 8);
    const again = await lootBody(ctx, a, 0);
    ctx.log(`6: A at the body: ${again.said}, ${again.n} ${LOOT}`);
    assert.equal(again.n, 1, `A came back and has ${again.n} ${LOOT}, not the one from before (loot: ${again.said})`);
  }, { ms: 6 * 60_000 });
  for (const l of v.lines()) ctx.log(l);
  noLuaErrors(a);
  const bad = v.lines().filter((l) => /^VERDICT \d+ FAIL/.test(l));
  assert.equal(bad.length, 0, `steps 1 to 5 passed; ${bad.join(' | ')}`);
  ctx.log(`PASS: two characters one after the other woke ${FOE}, killed it and each took its shield`);
}
