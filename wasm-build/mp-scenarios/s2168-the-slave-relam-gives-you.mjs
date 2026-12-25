// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2168: THE SLAVE RELAM ARINITH GIVES YOU COMES ALONG (OT3-1063 finding 1431, OT3-2648; MV_SlaveMule).
// "Rabinna"->AiFollowCell Player stands in Relam's answer, and the server took "she follows me" only from whoever talked to
// HER: she stayed where she stood. Two strangers in Fatleg's Drop Off, about 8 minutes:
//   VERDICT 14311  SHE COMES: A says yes to Relam (30); the server has Rabinna follow A, and A's page counts it (her script's
//                  hasfollowed, GetCurrentAiPackage 3).
//   VERDICT 14312  THE MISSION: A goes to the Argonian Mission in Ebonheart, she crosses with A, and her script writes 114.
//   VERDICT 14313  HER DEATH: B, a stranger, asks Relam after A has left and is given a Rabinna too; B kills her on the spot
//                  and has 101, which her script writes only for somebody she has followed. A's journal is untouched by that.
// WITHOUT THE FIX 14311 and 14313 FAIL (no phase.escort; 101 never comes: tonight's matrix row mv_slavemule), 14312 is not reached.
// SEAMS (logged): the two topics are taught before the talk (Relam's own lines name them; asked in the open window the runner
// would have to close and reopen it); PositionCell for the two trips; toughen; hitn: blows.
// SCRIPT CLASSES: as the server has them by default (her script is local, it runs on the page either way).
// ASSUMPTIONS ONLY A RUN CAN CONFIRM: she crosses with a player moved by PositionCell (s2169's Botrir does by Position), and stands
// within 256 of A in the mission (her script's own rule); nobody in the Drop Off joins in when B strikes her.
// IMAGES: a peer image (server) with 8059c1251 (merged as d1ac7c11c) and phase tables built after it (follow-gifts.json); the
// engine needs nothing new.
// RETAIL DATA + phase tables + managed peer + TEST_HOOKS. Pinned to the retail master by server/test/s2168plan.test.ts. Unrun.
import assert from 'node:assert/strict';
import { killUntil, realTables, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, STEP, inCellExpr, toughen } from './_journey.mjs';
import { goodbye, teachTopic } from './_dialogue.mjs';
import { localsOf } from './_mwread.mjs';
import { converse, inDialogue, jump, pair, reaches, seam, skipped, stageNow, stageWithin } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;
export const QUEST = 'mv_slavemule', RELAM = 'relam arinith', RABINNA = 'rabinna';
export const HOME = { cell: 'Vivec, Arena Hidden Area', via: 'eno hlaalu' };
export const DEN = { cell: "Hla Oad, Fatleg's Drop Off", at: { x: 10618, y: 4160, z: 13946 } };
/** Where the street door puts a player. */
export const MISSION = { cell: 'Ebonheart, Argonian Mission', at: { x: -268, y: -488, z: 341 } };
/** 10, 20 (the choice), 30 with the order. */
export const SAYS = [
  { topic: 'doing some business', expectInfo: '32475177602518519027' },
  { topic: 'deliver this slave', expectInfo: '208023411785713753' },
  { choice: 1, expectInfo: '398516357382115214' },
];
export const GIVEN = 30, KILLED = 101, ARRIVED = 114;

const hers = (ctx, event, since) => srvEvents(ctx, event).filter((e) => Date.parse(e.ts) >= since && /^c:261841:/.test(String(e.refKey)));
async function wait(ctx, ms, pred) {
  for (const until = Date.now() + ms; ; await ctx.sleep(500)) { const r = await pred(); if (r) return r; if (Date.now() > until) return null; }
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: who gives whom comes from the real tables (play/mwdata scan)'); return; }
  const v = verdicts(ctx, {
    14311: "Rabinna follows whoever takes her off Relam Arinith's hands (finding 1431)",
    14312: 'she comes along to the Argonian Mission, and the quest says so (finding 1431)',
    14313: 'a stranger is given her too, and her death on the way counts (finding 1431)',
  });
  await v.play(async () => {
    const { a, b } = await v.need('two strangers in Vivec', async () => {
      const p = await pair(ctx, 'rab', HOME.cell);
      for (const c of [p.a, p.b]) {
        await c.waitFor(standingExpr(HOME.via), 180_000, `${c.name} sees ${HOME.via}`);
        await toughen(ctx, c, 2);
        seam(ctx, c, 'Relam\'s two topics taught before the talk');
        for (const s of SAYS) if (s.topic) await teachTopic(c, s.topic);
      }
      return p;
    });
    /** The talk with Relam, played; then she must follow `c`: what the server and `c`'s page say. */
    const takeHer = async (c) => {
      await jump(ctx, c, HOME.via, DEN.cell, DEN.at, 'the way to Hla Oad is not played');
      for (const n of [RELAM, RABINNA]) await c.waitFor(standingExpr(n), LONG, `${c.name} sees ${n}`);
      const since = Date.now();
      await converse(ctx, c, RELAM, SAYS);
      await reaches(c, QUEST, GIVEN, "Relam's answer");
      return since;
    };
    const follows = async (c, since) => {
      const e = await wait(ctx, STEP, () => hers(ctx, 'phase.escort', since)[0]);
      assert.ok(e, `${c.name} said yes and Rabinna does not follow (no phase.escort); refused: ${JSON.stringify(srvEvents(ctx, 'actor.dropped').filter((x) => x.follow !== undefined).at(-1) ?? null)}`);
      const n = await wait(ctx, STEP, async () => {
        const l = await localsOf(c, RABINNA).catch(() => null);
        return Number(Object.entries(l?.vars ?? {}).find(([k]) => k.toLowerCase() === 'hasfollowed')?.[1] ?? 0) === 1;
      });
      assert.ok(n, `the server has her follow ${c.name}, but her script on ${c.name}'s page has not counted it (hasfollowed)`);
    };

    // --- 1. A takes her along.
    const since = await v.need('A says yes to Relam', () => takeHer(a));
    const comes = await v.beat([14311], 'she follows A', () => follows(a, since));

    // --- 2. to the mission.
    if (!comes) v.skip(14312, 'she never followed A');
    else {
      await v.beat([14312], 'to the Argonian Mission', async () => {
        const left = Date.now();
        await jump(ctx, a, RELAM, MISSION.cell, MISSION.at, 'the way to Ebonheart is not played');
        const e = await wait(ctx, LONG, () => hers(ctx, 'phase.escort_crossed', left)[0]);
        assert.ok(e, 'she did not cross with A (no phase.escort_crossed)');
        await a.waitFor(standingExpr(RABINNA), LONG, 'A sees Rabinna in the mission');
        assert.ok(await stageWithin(a, QUEST, ARRIVED, STEP), `she stands in the mission and ${QUEST} reads ${await stageNow(a, QUEST)}, not ${ARRIVED}`);
      });
      if (await inDialogue(a)) await goodbye(a).catch(() => {}); // her ForceGreeting
    }

    // --- 3. B, a stranger, and her death.
    const mine = await stageNow(a, QUEST);
    if (!(await a.eval(inCellExpr(MISSION.cell)))) ctx.log(`  (A is still in "${DEN.cell}")`);
    await v.beat([14313], 'B is given her too, and she dies', async () => {
      const at = await takeHer(b);
      await follows(b, at);
      const k = await killUntil(ctx, b, RABINNA, { dmg: 900, every: 1_500, budgetMs: LONG });
      assert.ok(k.n >= 0, `B never killed her (${k.how}${k.why ? `: ${k.why}` : ''})`);
      assert.ok(await stageWithin(b, QUEST, KILLED, STEP), `she followed B and died, and ${QUEST} reads ${await stageNow(b, QUEST)}, not ${KILLED}`);
      assert.equal(await stageNow(a, QUEST), mine, "B's Rabinna died and A's journal changed");
    });
    for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, `Lua errors (${c.name}):\n` + c.luaErrors().join('\n'));
  });
  ctx.log('PASS: Rabinna followed each of two strangers, reached the mission with one, and her death counted for the other');
}
