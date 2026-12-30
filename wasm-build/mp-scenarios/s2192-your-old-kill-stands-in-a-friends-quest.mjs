// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2192: WHOM YOU KILLED LONG AGO STANDS UP ALIVE WHEN A FRIEND'S QUEST BRINGS THEM IN (finding 1485). Two friends, one writ.
// Feruren Oran, the first writ of the Morag Tong. In retail he stands in his cornerclub for everybody from the start (no line
// hides him, r-s2192b on 28 December 2026), so A's game hides him first: he is the stand-in for a boss whom a quest brings in.
//   1. B joins at Eno Hlaalu (the answer itself switches Oran on), goes to him, kills him and stays beside the body.
//   2. A comes to the cornerclub, A's game switches Oran off, and A invites B. B now sees A's world, where nobody has asked for Oran yet: his body goes from B's screen.
//   3. A gets the writ and A's game switches Oran on. B must see him STANDING AND ALIVE (14851).
//   4. B strikes him once: his health falls on both screens (14852).
//   5. B kills him: the death is A's, whose writ it is: A's own MT_WritOran goes on to 80 or 90 (14853).
// Before the fix B was told "shown", which raises nobody: a corpse on B's screen, while A saw him alive.
// CONTROLS, else NOT JUDGED (the old code could pass too): the server booked B's own kill as B's (phase.phase_copy_death, or phase.fork_killed), B follows
// A's world (phase.party_shift), Oran was on neither screen just before A's game
// switched him on, and then stood there for A.
// ONLY LOGGED: B's own MT_WritOran before and after.
// SEAMS (logged): the ways by PositionCell, the blows by hitn:, more health, the invitation by social:, and A'S WRIT: a friend sees the
// leader's world only in the leader's room (partyphase.ts), so A cannot stand before Eno, in another cell. The stage by quest: and the line
// of Eno's answer, "Feruren Oran"->Enable, run in the cornerclub as an answer's result (mwscript:). B's join is played.
// RETAIL DATA + managed peer + TEST_HOOKS + phase tables; script classes ON. Image: server with "CL (OT3-2738)".
// About 7 minutes. Unrun at commit.
import assert from 'node:assert/strict';
import { converse, scriptMove } from './_contract.mjs';
import { stageOf } from './_dialogue.mjs';
import { toughen } from './_journey.mjs';
import { keepFull, maxHp, noDeath } from './_bm2.mjs';
import { until } from './_peerdown.mjs';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, SEYDA, deadExpr, goneExpr, partyUp, realTables, scriptClassesEnv, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { stageByHook, stageWithin } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 14 * 60_000;

export const ENO = 'eno hlaalu', ORAN = 'feruren oran', QUEST = 'mt_writoran', JOIN = 'join the morag tong', JOINED = '205646955323927419';
export const HALL = 'Vivec, Arena Hidden Area', CLUB = 'Vivec, Elven Nations Cornerclub', VIA = 'brethas deras', ENABLE = '"Feruren Oran"->Enable', DISABLE = '"Feruren Oran"->Disable';
/** Beside Oran: B, and A on the other side of B. */
export const AT_B = { x: -374, y: -160, z: -506 }, AT_A = { x: -330, y: -170, z: -506 };
export const BLOW = 30, HOLD_MS = 5_000;
export const CLAIMS = {
  14851: "whom you killed long ago stands alive when a friend's quest brings them in",
  14852: 'your blow lowers his health on both screens',
  14853: "his death counts for the friend whose quest it is",
};

/** `rows`: Oran's rows on B's page since A's game switched him on, in order (null: not there). The last of them must be a living man. */
export function standsAlive(rows) {
  const shown = rows.filter(Boolean), last = rows.at(-1);
  assert.ok(shown.length, "he never came to B's screen");
  assert.ok(last, "he went from B's screen again");
  assert.ok(last.dead !== true && Number(last.hp) > 0, `a corpse on B's screen (dead ${last.dead}, health ${last.hp})`);
}
/** Health on each page before and after one blow of BLOW. Half of it is enough: armour takes some. */
export function bothHurt(before, after) {
  for (const who of ['a', 'b']) {
    assert.ok(before[who] - after[who] >= BLOW / 2, `on ${who.toUpperCase()}'s screen his health went from ${before[who]} to ${after[who]}`);
  }
}
/** A's own stage: 10 before the kill, 80 (seen) or 90 (unseen) after it. */
export function countsForA({ before, after }) {
  assert.equal(before, 10, `A's ${QUEST} was ${before} before the kill`);
  assert.ok(after === 80 || after === 90, `A's ${QUEST} is ${after} after the kill, not 80 or 90`);
}

const isCell = (cell) => new RegExp(`^${cell}$`, 'i');
const lineTo = (p, cell) => `Player->PositionCell ${p.x} ${p.y} ${p.z} 0 "${cell}"`;
const rowOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'))[ORAN] ?? null;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!realTables()) { ctx.log('SKIP: no phase tables (Oran would be the shared NPC)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS), stops = [];
  const none = (why) => { for (const n of Object.keys(CLAIMS)) v.skip(n, why); };
  // His death is booked at once, or as the end of a private fight (phase.fork_killed): only one player fights him at a time here.
  const booked = (name, at) => srvEvents(ctx, 'phase.phase_copy_death', 1e9).find((e) => Date.parse(e.ts) >= at
    && String(e.recordId).toLowerCase() === ORAN && (e.names ?? []).includes(name))
    ?? srvEvents(ctx, 'phase.fork_killed', 1e9).find((e) => Date.parse(e.ts) >= at && e.refId === ORAN && !e.held);
  const enter = async (label) => {
    const c = await ctx.launchClient(label, '', { ...BOOT, startCell: HALL });
    await c.waitFor('window.omw.state.journalSynced === "true"', 60_000, `${label}: the journal is there`);
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, `${label} is settled`);
    await waitClasses(c);
    await c.waitFor(standingExpr(ENO), 120_000, `${label} sees ${ENO}`);
    ctx.log(`SEAM (${c.name}): more health`);
    maxHp[c.name] = await toughen(ctx, c, 2);
    stops.push(keepFull(ctx, c));
    return c;
  };
  const takeWrit = async (c) => {
    await converse(ctx, c, ENO, [{ topic: JOIN }, { choice: 1, expectInfo: JOINED }]);
    assert.ok(await stageWithin(c, QUEST, 10, 30_000), `${c.name}'s ${QUEST} is not 10`);
  };
  const kill = async (c, done) => {
    for (let blow = 1; blow <= 4 && !await done(); blow++) {
      await c.cmd(`hitn:${ORAN}:400`);
      for (const end = Date.now() + 6_000; Date.now() < end && !await done();) await ctx.sleep(200);
    }
    assert.ok(await done(), `${ORAN} did not die of four blows`);
  };
  await v.play(async () => {
    try {
      const b = await v.need('B takes the writ and kills him', async () => {
        const c = await enter('old-b');
        await takeWrit(c);
        ctx.log(`SEAM (${c.name}): to ${ORAN} by PositionCell`);
        await scriptMove(ctx, c, ENO, lineTo(AT_B, CLUB), isCell(CLUB), 'beside Oran');
        await c.waitFor(standingExpr(ORAN), 120_000, `${ORAN} stands there for B`);
        const at = Date.now();
        await kill(c, async () => !!booked(c.name, at) || await c.eval(deadExpr(ORAN)));
        await ctx.sleep(4_000);
        c.oldKill = booked(c.name, at);
        return c;
      });
      const a = await v.need('A comes to the cornerclub', async () => {
        const c = await enter('old-a');
        ctx.log(`SEAM (${c.name}): to the cornerclub by PositionCell`);
        await scriptMove(ctx, c, ENO, lineTo(AT_A, CLUB), isCell(CLUB), 'beside B');
        await c.waitFor(standingExpr(VIA), 120_000, `A sees ${VIA}`);
        return c;
      });
      await v.need("Oran is not in A's world yet", async () => {
        await a.waitFor(standingExpr(ORAN), 60_000, `${ORAN} stands there for A, as for everybody`);
        ctx.log(`SEAM (${a.name}): ${DISABLE}`);
        await a.cmd(`mwscript:${VIA}:${DISABLE}`);
        await a.waitFor(goneExpr(ORAN), 30_000, `${ORAN} is gone for A`);
        await ctx.sleep(2_000);
      });
      const mine = await stageOf(b, QUEST);
      ctx.log(`  B's own kill: ${JSON.stringify(b.oldKill ?? null)}; B's ${QUEST} reads ${mine}`);
      if (!b.oldKill) { none("the server did not book the first kill as B's own"); return; }
      const shifted = await v.need("B follows A's world", async () => {
        const at = Date.now();
        await partyUp(ctx, a, [[b, 'old-b']]);
        const shift = await until(ctx, 30_000, "no phase.party_shift for B", async () => srvEvents(ctx, 'phase.party_shift', 1e9)
          .find((e) => Date.parse(e.ts) >= at && e.name === b.name && e.viewing === 'party'));
        await b.waitFor(goneExpr(ORAN), 20_000, "his body goes from B's screen").catch(() => {});
        await ctx.sleep(2_000);
        return shift;
      });
      const [onA, onB] = [await rowOf(a), await rowOf(b)];
      ctx.log(`  the shift: ${JSON.stringify(shifted)}; Oran before A's writ: A ${JSON.stringify(onA)}, B ${JSON.stringify(onB)}`);
      if (onA || onB) { none(`Oran was on ${onB ? "B's" : "A's"} screen before A's quest brought him in`); return; }
      await v.need('A has the writ', async () => {
        await stageByHook(ctx, a, QUEST, 10, "Eno Hlaalu's answer, given in another cell");
        ctx.log(`SEAM (${a.name}): the answer's own line, ${ENABLE}`);
        await a.cmd(`mwscript:${VIA}:${ENABLE}`);
        await a.waitFor(standingExpr(ORAN), 30_000, `${ORAN} stands there for A`);
      });
      const alive = await v.beat([14851], "A's quest brings him in", async () => {
        const rows = [await rowOf(b)];
        for (const end = Date.now() + 25_000; Date.now() < end && !(rows.at(-1) && rows.at(-1).dead !== true);) { await ctx.sleep(500); rows.push(await rowOf(b)); }
        await ctx.sleep(HOLD_MS);
        rows.push(await rowOf(b));
        ctx.log(`  on B's screen: ${JSON.stringify(rows.at(-1))}; raised in B's console: ${b.logMatches(/actor .* REVIVED|revive applied/).length}`);
        standsAlive(rows);
      });
      if (!alive) { for (const n of [14852, 14853]) v.skip(n, 'he does not stand there for B'); return; }
      const health = async () => ({ a: Number((await rowOf(a))?.hp ?? NaN), b: Number((await rowOf(b))?.hp ?? NaN) });
      const before = await health();
      if (!(before.a >= BLOW && before.b >= BLOW)) v.skip(14852, `his health before the blow was ${before.a} for A and ${before.b} for B`);
      else await v.beat([14852], 'B strikes him once', async () => {
        let after = before;
        await b.cmd(`hitn:${ORAN}:${BLOW}`);
        for (const end = Date.now() + 12_000; Date.now() < end;) {
          await ctx.sleep(500);
          after = await health();
          try { bothHurt(before, after); break; } catch { /* not yet on both */ }
        }
        ctx.log(`  his health: before ${JSON.stringify(before)}, after ${JSON.stringify(after)}`);
        bothHurt(before, after);
      });
      await v.beat([14853], 'B kills him', async () => {
        const at = Date.now(), before = await stageOf(a, QUEST);
        await kill(b, async () => !!booked(a.name, at) || await a.eval(deadExpr(ORAN)));
        for (const end = Date.now() + 30_000; Date.now() < end && await stageOf(a, QUEST) === before;) await ctx.sleep(500);
        const after = await stageOf(a, QUEST);
        ctx.log(`  the server: ${JSON.stringify(booked(a.name, at) ?? null)}; ${QUEST}: A ${before} -> ${after}, B ${mine} -> ${await stageOf(b, QUEST)}`);
        countsForA({ before, after });
      });
      for (const c of [a, b]) {
        noDeath(ctx, c.name, 'in the cornerclub');
        const errs = c.luaErrors();
        assert.equal(errs.length, 0, `${c.name}: Lua errors:\n` + errs.slice(0, 5).join('\n'));
      }
    } finally { for (const stop of stops) await stop(); }
  });
}
