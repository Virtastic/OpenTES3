// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s475: WITH SCRIPT CLASSES ON, ONKNOCKOUT REACHES THE DUELIST, NOT A WATCHER AT THE SAME STAGE
// (OT3-451).
//
// The knockout happens on the sim peer; every client's puppet goes down with it (the fatigue is
// mirrored), so before OT3-451 every client watching read OnKnockout = 1 and a bystander at the
// same duel stage advanced too. Now the peer forwards the knockout with its hitters
// (mp.takeKnockouts -> PeerKnockout) and the server grants it to the fighters only
// (quest.onknockout_grant -> ActorOnKnockout -> mp.grantOnKnockout; mwscript OpOnKnockout).
// THE TARGET: Ondres Nerano, Balmora, Nerano Manor. ondresNeranoScript (client class) at
// HR_HonorChallenge 50: `if OnKnockOut == 1 -> Journal HR_HonorChallenge 70`. Its other exits
// (OnDeath, GetHealth < 50) are not reached: the blows are hand-to-hand (fatigue only).
//   1. A and B are both set to HR_HonorChallenge 50 (quest: hook) and stand in the manor;
//   2. A punches him down (hitnfat: relay hook);
//   3. the server granted OnKnockout to A, never to B; A's journal reaches 70, or 80: the
//      OnKnockout branch ends in ForceGreeting, and Ondres's greeting INFO for HR_HonorChallenge
//      == 70 ("You fight pretty well for a Redoran...") runs `Journal HR_HonorChallenge 80` +
//      Goodbye within the same frames, so a poll rarely sees 70 itself (at 1e15ed9f A was
//      granted, took it, and sat at 80 while this waited for exactly 70). 80 is only reachable
//      from 70, so either proves the script read OnKnockout;
//   4. B's stays at 50 over the next 10 s.
// RETAIL DATA + the managed sim peer required. Unrun at commit time (needs an engine + peer bake).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, STEP, scriptClassesEnv, srvEvents, waitClasses, waitSrv } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES + '\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = scriptClassesEnv;
const CELL = 'Balmora, Nerano Manor';
const NPC = 'ondres nerano';
const QUEST = 'hr_honorchallenge';
const stageOf = async (c) => {
  for (const [k, v] of Object.entries(JSON.parse(await c.eval('window.omw.state.journalEngine||"{}"')))) if (k.toLowerCase() === QUEST) return v;
  return undefined;
};
const grantsFor = (ctx) => srvEvents(ctx, 'quest.onknockout_grant').filter((g) => String(g.recordId) === NPC);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const boot = { ...BOOT, startCell: CELL };
  const a = await ctx.launchClient('ko-a', '', boot);
  const b = await ctx.launchClient('ko-b', '', boot);
  for (const c of [a, b]) {
    ctx.log(`${c.name}: ${await waitClasses(c)}`);
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppets the manor (the managed peer anchors it)`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}]`, 60_000, `${c.name} sees ${NPC}`);
    await c.cmd(`quest:${QUEST}:50`);
    await c.waitFor(`Object.entries(JSON.parse(window.omw.state.journalEngine||"{}")).some(([k,v])=>k.toLowerCase()===${JSON.stringify(QUEST)}&&v===50)`, STEP, `${c.name} is at ${QUEST} 50`);
  }

  const g0 = grantsFor(ctx).length;
  const deadline = Date.now() + 120_000;
  let n = 0;
  while (grantsFor(ctx).length === g0 && Date.now() < deadline) {
    await a.cmd(`hitnfat:${NPC}:60`);
    n++;
    await ctx.sleep(1_500);
  }
  let grant;
  try {
    grant = await waitSrv(ctx, 'quest.onknockout_grant', (ev) => ev.filter((g) => String(g.recordId) === NPC).length > g0 && ev.at(-1), STEP,
      `the server granted OnKnockout for ${NPC} (the peer reported the knockout)`);
  } catch (e) {
    throw new Error(`${e.message}\n  after ${n} punch(es); A's console: ${a.logMatches(/\[mp\] OnKnockout.*/).join(' | ') || 'none'}`);
  }
  ctx.log(`knockout grant after ${n} punch(es): ${JSON.stringify(grant)}`);
  const to = grantsFor(ctx).flatMap((g) => g.to ?? []);
  assert.ok(to.some((x) => String(x).startsWith('ko-a')), `A (the duelist) was not granted OnKnockout: ${JSON.stringify(grantsFor(ctx))}`);
  assert.ok(!to.some((x) => String(x).startsWith('ko-b')), `B (a watcher) was granted OnKnockout: ${JSON.stringify(grantsFor(ctx))}`);

  try {
    await a.waitFor(`Object.entries(JSON.parse(window.omw.state.journalEngine||"{}")).some(([k,v])=>k.toLowerCase()===${JSON.stringify(QUEST)}&&(v===70||v===80))`, STEP,
      `A's ${QUEST} reached 70 or 80 (A's ondresNeranoScript read OnKnockout; its ForceGreeting moves 70 on to 80)`);
  } catch (e) {
    throw new Error(`${e.message}\n  A's stage: ${await stageOf(a)}\n  A's engine: ${a.logMatches(/\[mp\] OnKnockout (granted|taken|grant stored).*/).join(' | ') || 'none'}`);
  }
  ctx.log(`A's ${QUEST}: ${await stageOf(a)}`);
  await ctx.sleep(10_000);
  assert.equal(await stageOf(b), 50, `B, who only watched, left ${QUEST} 50`);
  assert.equal(b.logMatches(/\[mp\] OnKnockout taken/).length, 0, 'B\'s engine took an OnKnockout');
  ctx.log('PASS: the knockout advanced the duelist only');
}
