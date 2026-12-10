// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1750: TWO FRIENDS AT DIFFERENT STAGES OF ONE QUEST IN ONE CELL; ONE ADVANCES MID-VISIT.
// Ticket OT3-1063 (phases part 2). The quest is Addhiranirr's (A1_6_AddhiranirrInformant): the
// Census and Excise agent Duvianus Platorius (c:294922:0, "vivec, st. olms waistworks", placed at
// 550 248 -87) stands in the Waistworks until A1_6 30, whose line (Addhiranirr's greeting
// 231077081982824335, filter A1_6 >= 15, result `Journal A1_6 30`, `"Duvianus Platorius"->disable`)
// takes him away. The phase tables list him with stage a1_6_addhiranirrinformant:30
// (phase-refs.json), so the Disable is a per-character fact of whoever ran the line.
// The ids, read from Morrowind.esm (pinned by server/test/s1750plan.test.ts):
//   0. A boots in the Underworks at A1_6 12, B at A1_6 15 (SEAM: quest:; s1101 plays 10-15). Both
//      are placed in the Waistworks beside Duvianus (SEAM: PositionCell, s1101's goTo), one cell
//      for both: they walk in together.
//   1. EACH SEES THEIR OWN STATE, AND THE OTHER WHERE THEY STAND. Both see Duvianus standing (his
//      state is the same at 12 and 15; their journals differ). A's puppet on B's screen is within
//      150 units of A's own pose, and B's on A's screen of B's.
//   2. A ADVANCES MID-VISIT, IN THE CELL. A asks Duvianus "addhiranirr" (18068278061564118475,
//      A1_6 >= 12) and lies, choice 1 (92883195733039123: A1_6 15). Then the A1_6 30 line runs for
//      A here (SEAM: its speaker, Addhiranirr, is in the Underworks; its result is run on A's
//      engine as `quest:` 30 + `mwscript:duvianus platorius:Disable`, the same Disable the line
//      does). A's Duvianus is gone; B's stands. B is SAMPLED every second for 20 s from before
//      A's Disable: Duvianus never leaves B's screen and A's puppet never does either (no pop).
//      B's A1_6 is still 15.
//   3. WALK OUT AND BACK IN. Both are placed in the Underworks, then back in the Waistworks: A does
//      not see Duvianus (A's fact), B does; the avatars again stand where their owners are.
//   4. FRESH LOGINS: A, placed back in the Waistworks, still does not see him; B still does.
// A product answer that is wrong but lets the rest of the run say something is collected as a
// FINDING and the run fails at the end with all of them (s1102's pattern).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a Disable run by the mwscript: hook on a phase ref is
// captured as A's fact (as a dialogue result's is); the probe lists a ref disabled for this
// character as disabled or absent; `puppets` carries each remote player's x/y.
// RETAIL DATA + managed peer + TEST_HOOKS (quest:, mwscript:). Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { STEP, relogFresh } from './_journey.mjs';
import { stageExpr, stageOf } from './_dialogue.mjs';
import { converse } from './_contract.mjs';
import { goTo, besideNpc, sees, seam, stageByHook } from './_mq.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

const QUEST = 'a1_6_addhiranirrinformant';
const DUVIANUS = 'duvianus platorius', ADDHI = 'addhiranirr';
export const DUVIANUS_REF = { ref: 'c:294922:0', cell: 'vivec, st. olms waistworks', pos: [550, 248, -87] };
const WAIST = besideNpc('Vivec, St. Olms Waistworks', DUVIANUS_REF.pos);
const UNDER = besideNpc('Vivec, St. Olms Underworks', [5907, 474, 162]); // Addhiranirr's placed spot

/** Every INFO the run clicks or names (server/test/s1750plan.test.ts checks each on the masters). */
export const INFO = {
  duvianus: '18068278061564118475',
  lie: '92883195733039123',
  agentGone: '231077081982824335',
};

const viewOf = async (c, rec) => {
  const probe = JSON.parse(String(await c.eval('window.omw.state.actorProbe||"{}"')) || '{}');
  const off = JSON.parse(String(await c.eval('window.omw.state.actorProbeOff||"{}"')) || '{}');
  return probe[rec] ? (probe[rec].dead ? 'dead' : 'standing') : (off[rec] ? 'disabled' : 'absent');
};
async function notStanding(ctx, c, rec, ms = 15_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await viewOf(c, rec) === 'standing') return 'standing';
    await ctx.sleep(1_000);
  }
  return await viewOf(c, rec);
}
const idOf = async (c) => Number(await c.eval('window.omw.state.playerId||0'));
const poseOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.pose||"null"')) || 'null');
const puppetOf = async (c, id) => JSON.parse(String(await c.eval('window.omw.state.puppets||"{}"')) || '{}')[String(id)] ?? null;

/** `viewer` shows `other`'s avatar within `near` units of where `other` stands. */
async function seesAt(ctx, viewer, other, finding, what, near = 150) {
  const id = await idOf(other);
  const until = Date.now() + 30_000;
  let last = null;
  while (Date.now() < until) {
    const p = await puppetOf(viewer, id), me = await poseOf(other);
    if (p && me) {
      last = Math.hypot(p.x - me.x, p.y - me.y);
      if (last < near) return;
    }
    await ctx.sleep(1_000);
  }
  finding(`${what}: ${viewer.name} shows ${other.name}'s avatar ${last === null ? 'nowhere' : `${Math.round(last)} units`} from where ${other.name} stands`);
}

async function both(ctx, a, b, place, why) {
  await goTo(ctx, a, place, why, { i: 0 });
  await goTo(ctx, b, place, why, { i: 1 });
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-12')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const found = new Set();
  const finding = (what) => { found.add(what); ctx.log(`FINDING: ${what}`); };
  const boot = { ...BOOT, startCell: UNDER.cell };
  let a = await ctx.launchClient('fs-a', '', boot);
  let b = await ctx.launchClient('fs-b', '', boot);

  // --- 0. different stages, then into one cell together.
  for (const c of [a, b]) await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
  await stageByHook(ctx, a, QUEST, 12, "Addhiranirr's errand: s1101 plays 10-12");
  await stageByHook(ctx, b, QUEST, 15, 'the lie to Duvianus: s1101 plays it');
  await both(ctx, a, b, WAIST, 'the friends walk into the Waistworks together');

  // --- 1. own state, each other where they stand.
  await sees(a, DUVIANUS, "A at A1_6 12: Duvianus stands");
  await sees(b, DUVIANUS, "B at A1_6 15: Duvianus stands");
  await seesAt(ctx, b, a, finding, 'walk-in');
  await seesAt(ctx, a, b, finding, 'walk-in');

  // --- 2. A advances mid-visit.
  await converse(ctx, a, DUVIANUS, [{ topic: 'addhiranirr', expectInfo: INFO.duvianus }, { choice: 1, expectInfo: INFO.lie }], { side: 0 });
  await a.waitFor(stageExpr(QUEST, 15), STEP, `A: the lie did not write ${QUEST} 15 (engine journal ${JSON.stringify(await stageOf(a, QUEST))})`);
  const aId = await idOf(a);
  const samples = [];
  const sampling = (async () => {
    for (let i = 0; i < 20; i++) {
      samples.push({ duv: await viewOf(b, DUVIANUS), a: (await puppetOf(b, aId)) !== null });
      await ctx.sleep(1_000);
    }
  })();
  await ctx.sleep(3_000);
  seam(ctx, a, `A1_6 30 by Addhiranirr's greeting ${INFO.agentGone} runs in the Underworks; its result is run here on A's engine (quest: 30, mwscript: Disable)`);
  await a.cmd(`quest:${QUEST}:30`);
  await a.waitFor(stageExpr(QUEST, 30), STEP, `A: ${QUEST} 30 (quest: hook)`);
  await a.cmd(`mwscript:${DUVIANUS}:Disable`);
  const aView = await notStanding(ctx, a, DUVIANUS, 10_000);
  if (aView === 'standing') finding("Duvianus still stands for A after A's Disable");
  await sampling;
  const popped = samples.filter((s) => s.duv !== 'standing' || !s.a);
  if (popped.length) finding(`B's screen popped while A advanced: ${JSON.stringify(popped)}`);
  const bStage = await stageOf(b, QUEST);
  if (Number(bStage?.stage ?? bStage) !== 15) finding(`B's ${QUEST} moved with A's: ${JSON.stringify(bStage)}`);

  // --- 3. out and back in.
  await both(ctx, a, b, UNDER, 'both down to the Underworks');
  await sees(a, ADDHI, 'A in the Underworks');
  await both(ctx, a, b, WAIST, 'both back up to the Waistworks');
  if (await notStanding(ctx, a, DUVIANUS) === 'standing') finding('Duvianus stands again for A after walking back in');
  await sees(b, DUVIANUS, 'B back in the Waistworks', 60_000).catch((e) => finding(`B does not see Duvianus after walking back in: ${e.message.split('\n')[0]}`));
  await seesAt(ctx, b, a, finding, 'walk-back-in');
  await seesAt(ctx, a, b, finding, 'walk-back-in');

  // --- 4. fresh logins.
  a = await relogFresh(ctx, a, 'fs-a', { ...BOOT, startCell: WAIST.cell });
  b = await relogFresh(ctx, b, 'fs-b', { ...BOOT, startCell: WAIST.cell });
  await a.waitFor(stageExpr(QUEST, 30), STEP, `A after the relog: ${QUEST} 30`);
  await goTo(ctx, a, WAIST, 'A back beside Duvianus\'s spot', { i: 0 });
  await goTo(ctx, b, WAIST, 'B back beside Duvianus', { i: 1 });
  if (await notStanding(ctx, a, DUVIANUS) === 'standing') finding('Duvianus stands for A after the relog');
  await sees(b, DUVIANUS, 'B after the relog', 90_000).catch((e) => finding(`B does not see Duvianus after the relog: ${e.message.split('\n')[0]}`));

  assert.equal(found.size, 0, `FINDINGS (${found.size}):\n - ${[...found].join('\n - ')}`);
}
