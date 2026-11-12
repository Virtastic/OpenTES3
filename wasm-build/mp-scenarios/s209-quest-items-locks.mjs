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
// from play/mwdata): Fargoth (c:128964:0, ms_fargothring) is phase-relevant there, and the lock
// target is the first Seyda Neen ref they list with a lock/unlock op whose record reads as a
// container or door (picked at run time; the lock half is skipped, and says so, if none).
//
//   1. GIFT. A runs `AddItem "<item>" 1` on Fargoth: the server logs phase.capture additem for A
//      with script @dialogue:fargoth, and A's facts hold an invDelta on Fargoth naming the item;
//      B's facts hold nothing on him (B's engine never ran it, and the shared row never carries a
//      delta, so B's pickpocket copy cannot have it).
//   2. RECOVERY. A's quest takes it back (`RemoveItem "<item>" 1`): the delta is consumed and A's
//      fact on Fargoth is gone (one gift, recovered once).
//   3. LOCK. A runs `Lock 50` on the target: A holds lock{50}, B nothing. A's activation does not
//      open it (A's engine locked it); B's opens it (uiMode Container). A runs `Unlock`: A's fact
//      becomes lock{0} and A's activation opens it.
// NOT COVERED: a living NPC's pickpocket copy is local to each engine (no server read of it), so
// "B pickpockets and never finds it" is asserted on the server's facts, not on B's window.
// RETAIL DATA + a simulating sim peer + an engine baked with TEST_HOOKS=1.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RETAIL, SEYDA, STEP, FARGOTH, factsOf, hasFact, ownerToken, realTables, seydaPair, srvEvents, waitSrv } from './_phase.mjs';

export const serverRules = '\n[sharing]\nquestEffectCheck = "observe"\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
const ITEM = 'ingred_moon_sugar_01';
const LOCKABLE = /^(chest|com_chest|de_r_chest|de_p_chest|barrel|crate|com_crate|com_sack|urn|ex_.*door|in_.*door|door)/i;

/** The (refKey, record) of the first Seyda Neen ref the tables list with a lock op, or null. */
function lockTarget() {
  const d = realTables();
  if (!d) return null;
  let refs;
  try { refs = JSON.parse(readFileSync(join(d, 'phase-refs.json'), 'utf8')); } catch { return null; }
  for (const [ref, e] of Object.entries(refs[SEYDA] ?? {})) {
    const ops = (e.ops ?? []).map((o) => String(o).toLowerCase());
    if ((ops.includes('lock') || ops.includes('unlock')) && LOCKABLE.test(String(e.id))) return { ref, id: String(e.id).toLowerCase() };
  }
  return null;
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
  const cap = await waitSrv(ctx, 'phase.capture', (es) => es.find((e) => e.kind === 'additem' && e.refKey === FARGOTH.ref), STEP,
    "A's AddItem on Fargoth was captured as a fact");
  ctx.log(`captured: ${JSON.stringify(cap)}`);
  assert.equal(String(cap.script ?? '').toLowerCase(), `@dialogue:${FARGOTH.id}`, `the effect did not come from the dialogue-result path: ${JSON.stringify(cap)}`);
  assert.equal(cap.from, 'human', `the gift was reported by the peer, not A's engine: ${JSON.stringify(cap)}`);
  const fa = await waitFact(ctx, token, nameA, FARGOTH.ref, (f) => f?.t === 'invDelta' && (f.items?.[ITEM] ?? 0) === 1, `A holds no invDelta {${ITEM}: 1} on Fargoth`);
  assert.ok(hasFact(fa, SEYDA, FARGOTH.ref, 'invDelta'));
  await ctx.sleep(3_000);
  assert.equal(factOf(await factsOf(ctx, token, nameB), FARGOTH.ref), undefined, "B holds a fact on Fargoth that only A's quest caused");
  assert.equal(srvEvents(ctx, 'phase.capture').filter((e) => e.refKey === FARGOTH.ref && e.charId !== cap.charId).length, 0,
    'a second character was credited with the gift');
  ctx.log('ok: the gift is A\'s fact alone');

  // --- 2. A's quest takes it back: recovered once, the fact is gone.
  await a.cmd(`mwscript:${FARGOTH.id}:RemoveItem "${ITEM}" 1`);
  await waitFact(ctx, token, nameA, FARGOTH.ref, (f) => f === undefined, 'A\'s fact on Fargoth survived the recovery');
  assert.equal(factOf(await factsOf(ctx, token, nameB), FARGOTH.ref), undefined, 'the recovery wrote a fact for B');
  ctx.log('ok: the gift was recovered once and A\'s fact cleared');

  // --- 3. A's quest locks a chest / door.
  const T = lockTarget();
  if (!T) { ctx.log('PASS (gift half only): the tables list no Seyda Neen container/door with a lock op; the lock half was skipped'); return; }
  ctx.log(`lock target: ${T.id} (${T.ref})`);
  const ui = async (c) => String(await c.eval('window.omw.state.uiMode||""'));
  // The hooks find the nearest ref of the record in the 3x3 around the player: no walk needed.
  await a.cmd(`mwscript:${T.id}:Lock 50`);
  await waitFact(ctx, token, nameA, T.ref, (f) => f?.t === 'lock' && f.level === 50, `A holds no lock{50} on ${T.ref}`);
  assert.equal(factOf(await factsOf(ctx, token, nameB), T.ref), undefined, "B holds a lock fact that only A's quest caused");
  await a.cmd(`activate:${T.id}`);
  await ctx.sleep(4_000);
  assert.notEqual(await ui(a), 'Container', `${T.id} opened for A although A's quest locked it`);
  if (/door/i.test(T.id)) { ctx.log('PASS: gift and lock are the causer\'s (door target: no container window to read for B)'); return; }
  await b.cmd(`activate:${T.id}`);
  await b.waitFor('String(window.omw.state.uiMode||"") === "Container"', STEP, `${T.id} opens for B (A's lock is A's alone)`);
  await a.cmd(`mwscript:${T.id}:Unlock`);
  await waitFact(ctx, token, nameA, T.ref, (f) => f?.t === 'lock' && f.level === 0, `A's fact on ${T.ref} did not become lock{0}`);
  await a.cmd(`activate:${T.id}`);
  await a.waitFor('String(window.omw.state.uiMode||"") === "Container"', STEP, `${T.id} opens for A after A's quest unlocked it`);
  ctx.log('PASS: a quest gift and a quest lock are the questing player\'s: facts for A only, recovered once, locked for A and open for B');
}
