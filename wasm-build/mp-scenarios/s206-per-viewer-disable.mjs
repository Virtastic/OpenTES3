// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s206: A QUEST THAT REMOVES AN NPC REMOVES HIM FOR THAT PLAYER ONLY (OT3-265 capture, OT3-266
// per-viewer cell state). Vodunius Nuccius stands in Seyda Neen; his local script (voduniusscript,
// client-class) disables him once the player's journal reaches ms_nuccius 100 -- the ref is
// "phase-relevant" (phase-refs.json lists c:128962:0 with op disable at ms_nuccius:100).
// THE SCRIPT ONLY LOOKS ON A CELL CHANGE: it returns at once unless MWScript CellChanged reads 1,
// which is true for the one frame after the player's cell changes (scene.cpp mCellChanged). In
// the game he is gone the next time the player comes back to town, not while they watch. So A
// steps into the next cell north and back (each crossing is a CellChanged frame; Seyda Neen stays
// in A's active grid throughout) before the scenario waits for the script.
//
//   1. A and B both see him.
//   2. A's journal reaches ms_nuccius 100; A's own engine disables him (the script, or, if the
//      script does not fire in time, the setenabled: hook, which makes exactly the ObjectEnabled
//      a dialogue result's Disable makes). The server captures it as A's `disabled` FACT
//      (phase/capture.ts) instead of a world change: A no longer sees him...
//   3. ...B still does, for 15 s, and B can open a conversation with him;
//   4. the server holds the fact on A's character (admin API GET /admin/api/facts) and none on B's;
//   5. A relogs: still gone (the cell state is built per viewer, facts.ts applyViewerFacts);
//   6. B's journal never moved.
//
// THE TABLE. The harness has no phase tables by default (the image build writes them from game
// data; a laptop sweep has none), so this scenario hands its server a one-ref phase-refs.json
// (OMW_PHASE_TABLES). RETAIL DATA + a simulating sim peer required.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SEYDA, STEP, VODUNIUS, disabledExpr, factsOf, goneExpr, hasFact, ownerToken, relog, seydaPair, standingExpr, tablesNote, tinyTables } from './_phase.mjs';

export const serverEnv = () => ({ OMW_PHASE_TABLES: tinyTables({
  // The scanner's file names behind the c:<n>:<i> index, as a real scan writes them (OT3-278),
  // so the re-key is by name and not the i-th-plugin fallback.
  'phase-load-order.json': ['Morrowind.esm'],
  'phase-refs.json': { [SEYDA]: { [VODUNIUS.ref]: { id: VODUNIUS.id, ops: ['disable', 'removeitem'], stages: [`${VODUNIUS.quest}:${VODUNIUS.stage}`] } } },
}) });

const stageOf = async (c, q) => {
  const j = JSON.parse(await c.eval('window.omw.state.journalEngine||"{}"'));
  for (const [k, v] of Object.entries(j)) if (k.toLowerCase() === q) return v;
  return undefined;
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const peer = ctx.startSimPeer(SEYDA);
  if (!peer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await seydaPair(ctx, ['pv-a', 'pv-b']);
  const V = VODUNIUS.id;
  for (const c of [a, b]) await c.waitFor(standingExpr(V), 60_000, `${c.name} sees ${V}`);
  const token = await ownerToken(ctx);

  // --- 2. A's quest removes him.
  await a.cmd(`quest:${VODUNIUS.quest}:${VODUNIUS.stage}`);
  await a.waitFor(`Object.entries(JSON.parse(window.omw.state.journalEngine||"{}")).some(([k,v])=>k.toLowerCase()===${JSON.stringify(VODUNIUS.quest)}&&v===${VODUNIUS.stage})`, STEP, 'A at ms_nuccius 100');
  // The faithful trigger (header): a cell change after the stage. North of town is land.
  const pa = JSON.parse(await a.eval('window.omw.state.pose||"null"'));
  if (pa) {
    await a.cmd(`snapto:${Math.round(pa.x)},${-65536 + 2048},${Math.round(pa.z + 8)}`);
    try { await a.waitFor('String(window.omw.state.cell||"") === "-2,-8"', 30_000, 'A stepped into -2,-8'); } catch (e) { ctx.log(`cell-change trigger: ${e.message}`); }
    await ctx.sleep(2_000);
    await a.cmd(`snapto:${Math.round(pa.x)},${Math.round(pa.y)},${Math.round(pa.z + 8)}`);
    try { await a.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(SEYDA)}`, 30_000, 'A is back in Seyda Neen'); } catch (e) { ctx.log(`cell-change trigger: ${e.message}`); }
  } else ctx.log('cell-change trigger skipped: no pose for A');
  let byScript = true;
  try { await a.waitFor(goneExpr(V), 15_000, 'voduniusscript disabled him on A'); }
  catch {
    byScript = false;
    ctx.log('voduniusscript did not disable him within 15 s; using the setenabled: hook (the same ObjectEnabled a dialogue Disable sends)');
    await a.cmd(`setenabled:${V}:0`);
    try { await a.waitFor(goneExpr(V), STEP, `${V} is gone from A's screen`); }
    catch (e) {
      // Which body A's probe shows (id / puppet / net) and whether a disabled copy exists: run #3
      // had the hook find no enabled content ref while the probe still listed him standing.
      const row = await a.eval(`JSON.stringify([JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(V)}]||null, JSON.parse(window.omw.state.actorProbeOff||"{}")[${JSON.stringify(V)}]||null])`);
      throw new Error(`${e.message} [A probe, probeOff: ${row}]`);
    }
  }
  // Stricter than "absent": A's copy is DISABLED (actorProbeOff), not out of range or unloaded.
  await a.waitFor(disabledExpr(V), STEP, `${V} is disabled (not just absent) on A's screen`);
  ctx.log(`A no longer sees ${V} (${byScript ? 'his own script' : 'the hook'})`);
  // Soft evidence (never pass/fail): which path made him disappear.
  ctx.log(`DISABLE PATH: ${byScript ? 'real script' : 'hook'} (s206 disablePath real=${byScript ? 1 : 0} hook=${byScript ? 0 : 1})`);

  // --- 4. it is A's fact, not the world's.
  let fa = null;
  for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(1_000)) {
    fa = await factsOf(ctx, token, `pv-a-${ctx.runId}`);
    if (hasFact(fa, SEYDA, VODUNIUS.key, 'disabled')) break;
  }
  assert.ok(hasFact(fa, SEYDA, VODUNIUS.key, 'disabled'), `the server holds no 'disabled' fact for A on ${VODUNIUS.key}: ${JSON.stringify(fa).slice(0, 600)}${tablesNote(ctx)}`);
  const fb = await factsOf(ctx, token, `pv-b-${ctx.runId}`);
  assert.ok(!hasFact(fb, SEYDA, VODUNIUS.key), `B holds a fact on ${VODUNIUS.key} that only A's quest caused: ${JSON.stringify(fb).slice(0, 600)}`);

  // --- 3. B still sees him and can talk to him.
  for (let i = 0; i < 15; i++) {
    assert.equal(await b.eval(standingExpr(V)), true, `${V} vanished from B's screen ${i} s after A's quest removed him: the disable went to the world`);
    await ctx.sleep(1_000);
  }
  await b.cmd(`dlg:${V}`);
  await b.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, `B is talking to ${V}`);
  await b.cmd('dlg:release');
  ctx.log(`ok: B still sees and talks to ${V}`);

  // --- 6. B's journal untouched.
  assert.equal(await stageOf(b, VODUNIUS.quest), undefined, "A's quest stage reached B's journal");

  // --- 5. A relogs: the cell state is built for A, without him.
  a = await relog(ctx, a, 'pv-a', BOOT);
  await ctx.sleep(5_000);
  assert.equal(await a.eval(disabledExpr(V)), true, `${V} is not disabled on A's screen after a relog: A's fact was not applied to A's cell state`);
  assert.equal(await b.eval(standingExpr(V)), true, `${V} is gone on B's screen after A's relog`);
  ctx.log(`summary: disablePath=${byScript ? 'real-script' : 'hook'} realScriptCount=${byScript ? 1 : 0}`);
  ctx.log('PASS: a quest disable is the causer\'s fact: gone for A (across a relog), standing and talking for B');
}
