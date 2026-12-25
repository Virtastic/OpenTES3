// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1702: FINDINGS 394/395 (OT3-1063, OT3-1781, OT3-1782): A PARTIED FRIEND SEES ALMALEXIA APPEAR
// WHEN A FINDS SOTHA SIL'S BODY, AND THE FIGHT STARTS FOR THEM TOO.
// Sotha_SothaSil (in_sotha_sil00) writes Journal TR_SothaSil 50 and its own `set state to 1` on
// activation; Sotha_Alma keeps almalexia_warrior disabled while "in_sotha_sil00".state is 0. Locals
// are per character (OT3-113): B, party-credited 50, kept state 0 and never saw her (394). The
// scanner's creditLocals now names `state@<the body's refKey>` and party credit mirrors A's write of
// THAT ref's state onto B (395: never another object's same-named local).
//   1. A and B in the dome, partied, both at TR_SothaSil 20.
//   2. A activates the body (Ok on its box): A reads 50; B is credited 50 (adjacent).
//   3. the server mirrors the body's state onto B (quest.party_credit_local name state, the body's ref).
//   4. B walks to Almalexia's spot: she stands for B, and B's journal reaches 70 (her speech).
// SEAMS (logged): journal: hook for 20, activate:, msgbox bot, snapTo.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the body's MemberVarUpdate reaches the server within 5 s
// of its JournalEntry (either order); B's engine applies the mirrored state while in the dome.
// SERVER CONFIG: real phase tables (built by this head's scanner: creditLocals state@ref), managed
// sim peer. RETAIL (Tribunal). Needs a peer (tier2) rebuild; no engine rebake. Unrun.
import { partyUp, realTables, srvEvents, standingExpr, disabledExpr } from './_phase.mjs';
import { LONG, STEP } from './_journey.mjs';
import { bot } from './_dialogue.mjs';
import { snapTo } from './_dayone.mjs';
import { findings, pair, skipped, stageByHook, stageNow, stageWithin } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\npartyCredit = "adjacent"\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
const DOME = 'Sotha Sil, Dome of Sotha Sil';
const BODY = { rec: 'in_sotha_sil00', at: { x: 4032, y: 4096, z: 12288 } };
const ALMA = { rec: 'almalexia_warrior', at: { x: 4048, y: 3358, z: 12287 } };
const QUEST = 'tr_sothasil';

export default async function run(ctx) {
  if (skipped(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: no phase tables (creditLocals come from the scanner)'); return; }
  const f = findings(ctx);
  const { a, b } = await pair(ctx, 'ss2', DOME);
  await partyUp(ctx, a, [[b, 'ss2-b']]);
  for (const c of [a, b]) await stageByHook(ctx, c, QUEST, 20, 'both at the Clockwork City stage');
  for (const c of [a, b]) await c.waitFor(disabledExpr(ALMA.rec), LONG, `${c.name}: Almalexia is not disabled before the body is found`);

  // --- 2. A finds the body; B beside A.
  await snapTo(ctx, b, { x: BODY.at.x + 250, y: BODY.at.y - 250, z: BODY.at.z }, { cell: DOME, within: 400, what: 'B beside the body' });
  await snapTo(ctx, a, { x: BODY.at.x + 150, y: BODY.at.y + 100, z: BODY.at.z }, { cell: DOME, within: 400, what: "A at Sotha Sil's body" });
  const l0 = srvEvents(ctx, 'quest.party_credit_local').length;
  await a.cmd(`activate:${BODY.rec}`);
  for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(1_000)) {
    const r = await bot(a, 'msgbox', { allowFail: true });
    if (r.msgbox) { await bot(a, 'msgbox:0', { what: "Ok on the body's box" }); break; }
  }
  if (!(await stageWithin(a, QUEST, 50, STEP))) throw new Error(`A: activating the body did not write 50 (reads ${await stageNow(a, QUEST)})`);
  if (!(await stageWithin(b, QUEST, 50, STEP))) throw new Error(`B was not party-credited 50 (reads ${await stageNow(b, QUEST)}): the scene is not finding 394's`);

  // --- 3. the body's state, and only it, goes onto B.
  let mirrored = [];
  for (const until = Date.now() + 15_000; Date.now() < until && mirrored.length === 0; await ctx.sleep(1_000)) {
    mirrored = srvEvents(ctx, 'quest.party_credit_local').slice(l0).filter((e) => e.to === b.name && String(e.name).toLowerCase() === 'state');
  }
  if (mirrored.length === 0) f.add(`no quest.party_credit_local state to ${b.name}: the body's state never reached B (finding 394)`);
  if (new Set(mirrored.map((e) => e.ref)).size > 1) f.add(`more than one ref's state mirrored to B: ${JSON.stringify(mirrored)} (finding 395)`);

  // --- 4. B sees Almalexia and her scene.
  await snapTo(ctx, b, { x: ALMA.at.x + 120, y: ALMA.at.y - 100, z: ALMA.at.z }, { cell: DOME, within: 300, what: 'B where Almalexia appears' });
  if (!(await b.waitFor(standingExpr(ALMA.rec), LONG, 'x').then(() => true, () => false))) f.add(`Almalexia never appeared for ${b.name} after A found the body (finding 394)`);
  else if (!(await stageWithin(b, QUEST, 70, 240_000)) /* five voiced lines (s718) */) f.add(`${b.name} saw Almalexia but her speech never moved B to 70 (reads ${await stageNow(b, QUEST)})`);
  for (const [c, w] of [[a, 'A'], [b, 'B']]) if (c.luaErrors().length) f.add(`${w} Lua errors:\n${c.luaErrors().join('\n')}`);
  f.check('s1702');
  ctx.log('PASS: B, credited the body\'s stage, saw Almalexia appear and her scene start');
}
