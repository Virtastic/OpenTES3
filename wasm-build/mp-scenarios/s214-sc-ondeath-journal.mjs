// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s214: WITH SCRIPT CLASSES ON, A KILL-GATED JOURNAL STAGE ADVANCES EXACTLY ONCE, FOR THE KILLER
// (OT3-292 ActorOnDeath: the server grants a CLIENT-class script one OnDeath read per credited
// death; without the grant a client never sees OnDeath for it).
//
// THE SWITCH: `[sharing] scriptClasses = true` with the scanner's real tables (_phase.mjs).
// THE TARGET: Assaba-Bentus, Erabenimsun Camp (exterior 13,-1). assabaScript (scanner: run=client,
// onDeath=true) opens with `if OnDeath == 1 -> Journal B4_ErabenimsunKill 1`, unconditionally.
// He is a peaceful unique content NPC (Fight 30, not Respawn-flagged), so A's first blow forks
// the fight (OT3-270): the death happens in A's phase, the credit and the OnDeath grant go to
// that phase only. B stands beside A the whole time and is not credited.
//   1. A kills him (hitn: relay hook); 2. A's journal B4_ErabenimsunKill = 1, once (it never
//   re-fires over the next 10 s, and the journal stays at 1); 3. B's journal has no such quest.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, STEP, deadOrGoneExpr, hitUntil, scriptClassesEnv, srvEvents, waitClasses } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES + '\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = scriptClassesEnv;
const CELL = 'Erabenimsun Camp';
const NPC = 'assaba-bentus';
const QUEST = 'b4_erabenimsunkill';
const stageOf = async (c) => {
  for (const [k, v] of Object.entries(JSON.parse(await c.eval('window.omw.state.journalEngine||"{}"')))) if (k.toLowerCase() === QUEST) return v;
  return undefined;
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: CELL };
  const a = await ctx.launchClient('sc5-a', '', boot);
  const b = await ctx.launchClient('sc5-b', '', boot);
  for (const c of [a, b]) {
    ctx.log(`${c.name}: ${await waitClasses(c)}`);
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppets the camp (the managed peer anchors 13,-1)`);
  }
  // He may stand a cell over from where ?start= drops us: walk the probe until he is in it.
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}]`, 60_000, `A sees ${NPC}`);
  assert.equal(await stageOf(a), undefined, `A already has ${QUEST}`);
  assert.equal(await stageOf(b), undefined, `B already has ${QUEST}`);

  const n = await hitUntil(ctx, a, NPC, deadOrGoneExpr(NPC), { dmg: 80, budgetMs: 150_000 });
  assert.ok(n >= 0, `${NPC} never died on A's screen`);
  ctx.log(`A killed ${NPC} in ${n} blow(s)`);
  try {
    await a.waitFor(`Object.entries(JSON.parse(window.omw.state.journalEngine||"{}")).some(([k,v])=>k.toLowerCase()===${JSON.stringify(QUEST)}&&v===1)`, STEP,
      `A's journal reached ${QUEST} 1 (the OnDeath grant let A's client-class script see the death)`);
  } catch (e) {
    // Which half failed: the server's grant (quest.ondeath_grant) or A's engine taking it.
    const grants = srvEvents(ctx, 'quest.ondeath_grant').map((g) => JSON.stringify(g)).join(' | ') || 'none logged';
    const got = a.logMatches(/\[mp\] OnDeath granted: .*/).join(' | ') || 'none';
    const deaths = srvEvents(ctx, 'phase.variant_death').map((g) => JSON.stringify(g)).join(' | ') || 'none logged';
    // After the grant: did the body stay enabled and dead long enough for its script to take it?
    const watch = a.logMatches(/\[mp\] OnDeath (watch|taken|trace|state|grant stored).*/).join('\n    ') || 'none';
    throw new Error(`${e.message}\n  server grants: ${grants}\n  A's engine: ${got}\n  variant deaths: ${deaths}\n  A's body after the grant:\n    ${watch}`);
  }
  // Exactly once: the journal entry count for the quest does not grow, the index stays 1.
  const entries0 = String(await a.eval('window.omw.state.journal||""')).toLowerCase().split(QUEST).length;
  await ctx.sleep(10_000);
  const entries1 = String(await a.eval('window.omw.state.journal||""')).toLowerCase().split(QUEST).length;
  assert.equal(await stageOf(a), 1, `A's ${QUEST} moved past 1`);
  assert.equal(entries1, entries0, `${QUEST} was written again after the first grant (journal mentions ${entries0 - 1} -> ${entries1 - 1})`);
  assert.equal(await stageOf(b), undefined, `B, who did not kill him (a private fight), got ${QUEST}`);
  ctx.log('PASS: a kill-gated stage advanced once, for the killer only');
}
