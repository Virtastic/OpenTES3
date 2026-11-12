// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s209: A QUEST'S GIFT AND A QUEST'S LOCK ARE THE QUESTING PLAYER'S (OT3-272, phase/inventory.ts).
//
// THE QUEST OPS are the test-build hook `mwscript:<record>:<line>` (player.lua -> global.lua
// mpTestRunScript -> mp.testRunResult, compiled only under OMW_TEST_HOOKS): ONE MWScript line run
// with the nearest content ref of <record> as its implicit ref, exactly as a dialogue result runs
// with its speaker (DialogueManager::executeScript, script scope "@dialogue:<record>"). So
// AddItem / RemoveItem / Lock / Unlock go through the engine's own opcodes and record their real
// ScriptEffect, which the server captures as THIS player's fact (capture.ts; a human's report is
// attributed to its sender whatever the script id). [sharing] questEffectCheck = "observe": an
// effect the stage tables do not place is counted, never refused.
//
// THE TABLES are the scanner's real ones (_phase.mjs realTables: HARNESS_PHASE_TABLES, or built
// from play/mwdata): Fargoth (c:128964:0, ms_fargothring) is phase-relevant there. The LOCK TARGET
// is the back door of Arrille's Tradehouse, ex_nord_door_01-back (c:113836:0 in -2,-9): a load
// door locked at 70 in Morrowind.esm with no key, and the only ref of its record in Seyda Neen's
// 3x3, so the hooks below find it without a walk. Retail has no quest that UNLOCKS a ref that is
// locked in the content files near Seyda Neen (phase-locks.json lists 7 locked phase refs, none
// within reach, and only one Unlock statement in all), so the scenario adds this door to a copy of
// the tables (lockTables: phase-refs.json gains it with op unlock, phase-locks.json its content
// lock), which is exactly what the scanner writes for a door some quest unlocks.
//
//   1. GIFT. A runs `AddItem "<item>" 1` on Fargoth: the server logs phase.capture additem for A
//      with script @dialogue:fargoth, and A's facts hold an invDelta on Fargoth naming the item;
//      B's facts hold nothing on him (B's engine never ran it, and the shared row never carries a
//      delta, so B's pickpocket copy cannot have it).
//   2. RECOVERY. A's quest takes it back (`RemoveItem "<item>" 1`): the delta is consumed and A's
//      fact on Fargoth is gone (one gift, recovered once).
//   3. UNLOCK (the ticket's line: "a door a quest unlocks is unlocked for that character only").
//      A runs `Unlock` on the door: A holds lock{0}, B nothing, and the capture came from A. B's
//      activation does not take B through (B's engine keeps the content lock: A's unlock was never
//      stored in the shared doc or relayed); A's activation takes A into the Tradehouse. The
//      server-side refusal of a modified B (ContainerOpen / take / DoorState) is covered by
//      server/test/questinventory.test.ts; a teleport door's use is never seen by the server.
// NOT COVERED: a living NPC's pickpocket copy is local to each engine (no server read of it), so
// "B pickpockets and never finds it" is asserted on the server's facts, not on B's window.
// RETAIL DATA + a simulating sim peer + an engine baked with TEST_HOOKS=1.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, copyFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RETAIL, SEYDA, STEP, FARGOTH, factsOf, hasFact, ownerToken, realTables, seydaPair, srvEvents, tablesNote, waitSrv } from './_phase.mjs';

export const serverRules = '\n[sharing]\nquestEffectCheck = "observe"\n';
export const serverEnv = () => { const d = lockTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
const ITEM = 'ingred_moon_sugar_01';
// Arrille's Tradehouse back door (see the header): content lock 70, no key, a load door.
const DOOR = { id: 'ex_nord_door_01-back', ref: 'c:113836:0', key: 'c:113836:1', level: 70, into: "Seyda Neen, Arrille's Tradehouse" };

/** realTables() plus DOOR as a quest-unlocked, content-locked ref; null without tables. */
let lockDir;
function lockTables() {
  if (lockDir !== undefined) return lockDir;
  const d = realTables();
  if (!d) return (lockDir = null);
  const out = mkdtempSync(join(tmpdir(), 's209-tables-'));
  for (const f of readdirSync(d)) copyFileSync(join(d, f), join(out, f));
  const read = (f) => { try { return JSON.parse(readFileSync(join(out, f), 'utf8')); } catch { return {}; } };
  const refs = read('phase-refs.json');
  (refs[SEYDA] ??= {})[DOOR.ref] = { id: DOOR.id, ops: ['unlock'], stages: [] };
  writeFileSync(join(out, 'phase-refs.json'), JSON.stringify(refs));
  const locks = read('phase-locks.json');
  (locks[SEYDA] ??= {})[DOOR.ref] = { level: DOOR.level };
  writeFileSync(join(out, 'phase-locks.json'), JSON.stringify(locks));
  return (lockDir = out);
}
const factOf = (facts, ref) => {
  for (const c of (facts?.cells ?? [])) if (c.cellKey === SEYDA) for (const f of (c.facts ?? [])) if (f.refKey === ref) return f.fact;
  return undefined;
};
async function waitFact(ctx, token, who, ref, pred, what) {
  let f;
  for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(1_000)) {
    f = await factsOf(ctx, token, who);
    if (pred(factOf(f, ref))) return f;
  }
  throw new Error(`${what}: ${JSON.stringify(f).slice(0, 600)}`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await seydaPair(ctx, ['qi-a', 'qi-b']);
  const nameA = `qi-a-${ctx.runId}`, nameB = `qi-b-${ctx.runId}`;
  const token = await ownerToken(ctx);

  // --- 1. A's quest gives Fargoth an item.
  await a.cmd(`mwscript:${FARGOTH.id}:AddItem "${ITEM}" 1`);
  assert.ok(!a.logMatches(/mpTestRunScript: engine built without OMW_TEST_HOOKS/).length, 'the engine has no mp.testRunResult: bake it with TEST_HOOKS=1');
  const cap = await waitSrv(ctx, 'phase.capture', (es) => es.find((e) => e.kind === 'additem' && e.refKey === FARGOTH.key), STEP,
    `A's AddItem on Fargoth was captured as a fact${tablesNote(ctx)}`);
  ctx.log(`captured: ${JSON.stringify(cap)}`);
  assert.equal(String(cap.script ?? '').toLowerCase(), `@dialogue:${FARGOTH.id}`, `the effect did not come from the dialogue-result path: ${JSON.stringify(cap)}`);
  assert.equal(cap.from, 'human', `the gift was reported by the peer, not A's engine: ${JSON.stringify(cap)}`);
  const fa = await waitFact(ctx, token, nameA, FARGOTH.key, (f) => f?.t === 'invDelta' && (f.items?.[ITEM] ?? 0) === 1, `A holds no invDelta {${ITEM}: 1} on Fargoth`);
  assert.ok(hasFact(fa, SEYDA, FARGOTH.key, 'invDelta'));
  await ctx.sleep(3_000);
  assert.equal(factOf(await factsOf(ctx, token, nameB), FARGOTH.key), undefined, "B holds a fact on Fargoth that only A's quest caused");
  assert.equal(srvEvents(ctx, 'phase.capture').filter((e) => e.refKey === FARGOTH.key && e.charId !== cap.charId).length, 0,
    'a second character was credited with the gift');
  ctx.log('ok: the gift is A\'s fact alone');

  // --- 2. A's quest takes it back: recovered once, the fact is gone.
  await a.cmd(`mwscript:${FARGOTH.id}:RemoveItem "${ITEM}" 1`);
  await waitFact(ctx, token, nameA, FARGOTH.key, (f) => f === undefined, 'A\'s fact on Fargoth survived the recovery');
  assert.equal(factOf(await factsOf(ctx, token, nameB), FARGOTH.key), undefined, 'the recovery wrote a fact for B');
  ctx.log('ok: the gift was recovered once and A\'s fact cleared');

  // --- 3. A's quest unlocks a door that is locked in the content files.
  const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));
  const outside = await cellOf(b);
  // The hooks find the nearest ref of the record in the 3x3 around the player: no walk needed.
  await a.cmd(`mwscript:${DOOR.id}:Unlock`);
  await waitFact(ctx, token, nameA, DOOR.key, (f) => f?.t === 'lock' && f.level === 0, `A holds no lock{0} on ${DOOR.key}`);
  const unl = srvEvents(ctx, 'phase.capture').find((e) => e.kind === 'unlock' && e.refKey === DOOR.key);
  assert.ok(unl && unl.from === 'human' && unl.charId === cap.charId, `the unlock was not captured as A's: ${JSON.stringify(unl)}`);
  await ctx.sleep(3_000); // past the window A's own poll report of the unlock is deduplicated in
  assert.equal(factOf(await factsOf(ctx, token, nameB), DOOR.key), undefined, "B holds a lock fact that only A's quest caused");
  await b.cmd(`activate:${DOOR.id}`);
  await ctx.sleep(4_000);
  assert.equal(await cellOf(b), outside, `B went through ${DOOR.id}: A's quest unlock reached B's world`);
  await a.cmd(`activate:${DOOR.id}`);
  await a.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(DOOR.into.toLowerCase())}`, STEP, `A did not go through ${DOOR.id} after A's quest unlocked it`);
  assert.equal(await cellOf(b), outside, 'B followed A through');
  ctx.log('PASS: a quest gift and a quest unlock are the questing player\'s: facts for A only, recovered once; the door opens for A and stays locked for B');
}
