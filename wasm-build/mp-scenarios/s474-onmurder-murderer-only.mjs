// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s474: WITH SCRIPT CLASSES ON, ONMURDER REACHES THE MURDERER'S CLIENT, AND ONLY IT (OT3-451).
//
// The murder is committed on the sim peer (reportCrime OT_Murder sets the victim's murdered flag
// on the peer's copy only). The peer drains it (mp.takeMurders, PeerMurder ahead of the death's
// ActorDeath) and the server grants it to the murderer (ActorOnMurder -> mp.grantOnMurder), whose
// engine lets OnMurder read 1 once (mwscript OpOnMurder).
// THE TARGET: Athyn Sarethi, Ald-ruhn, Sarethi Manor. athynSarethiScript (client class) reads
// `if OnDeath == 1 / if OnMurder == 1 -> Set RedoranMurdered to 2 / else 1`: before OT3-451 a
// client never saw OnMurder, so his murder always counted as a plain death (1).
//   1. A murders him (hitn: relay hook; the first blow is an assault, the kill a murder);
//   2. the server granted OnMurder to A only (quest.onmurder_grant to=A, never B);
//   3. A's engine took it ("[mp] OnMurder taken") and A's RedoranMurdered is 2;
//   4. B, who stood in the room, has no grant and no RedoranMurdered 2.
// RETAIL DATA + the managed sim peer required. Unrun at commit time (needs an engine + peer bake).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, STEP, deadOrGoneExpr, hitUntil, scriptClassesEnv, srvEvents, waitClasses, waitSrv } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES + '\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = scriptClassesEnv;
const CELL = 'Ald-ruhn, Sarethi Manor';
const NPC = 'athyn sarethi';
const GLOBAL = 'redoranmurdered';
const globalOf = async (c) => Number(await c.eval(`(function(){var g=JSON.parse(window.omw.state.globalVars||"{}");for(var k in g)if(k.toLowerCase()===${JSON.stringify(GLOBAL)})return g[k];return NaN;})()`));

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const boot = { ...BOOT, startCell: CELL };
  const a = await ctx.launchClient('om-a', '', boot);
  const b = await ctx.launchClient('om-b', '', boot);
  for (const c of [a, b]) {
    ctx.log(`${c.name}: ${await waitClasses(c)}`);
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppets the manor (the managed peer anchors it)`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}]`, 60_000, `${c.name} sees ${NPC}`);
  }
  const before = { a: await globalOf(a), b: await globalOf(b) };
  assert.ok(!(before.a === 2), `A already has ${GLOBAL} 2`);

  const n = await hitUntil(ctx, a, NPC, deadOrGoneExpr(NPC), { dmg: 80, budgetMs: 150_000 });
  assert.ok(n >= 0, `${NPC} never died on A's screen`);
  ctx.log(`A killed ${NPC} in ${n} blow(s)`);

  let grant;
  try {
    grant = await waitSrv(ctx, 'quest.onmurder_grant', (ev) => ev.at(-1), STEP, 'the server granted OnMurder (the peer reported the murder)');
  } catch (e) {
    const unattributed = srvEvents(ctx, 'quest.onmurder_unattributed').map((g) => JSON.stringify(g)).join(' | ') || 'none';
    const deaths = srvEvents(ctx, 'quest.ondeath_grant').map((g) => JSON.stringify(g)).join(' | ') || 'none';
    throw new Error(`${e.message}\n  unattributed murders: ${unattributed}\n  OnDeath grants: ${deaths}\n  (no PeerMurder at all: the peer did not count the kill as a murder -- was the first blow an assault?)`);
  }
  ctx.log(`grant: ${JSON.stringify(grant)}`);
  const grants = srvEvents(ctx, 'quest.onmurder_grant');
  assert.ok(grants.every((g) => String(g.to).startsWith('om-a') || g.to === a.name), `OnMurder was granted to someone other than A: ${JSON.stringify(grants)}`);

  try {
    await a.waitFor(`(function(){var g=JSON.parse(window.omw.state.globalVars||"{}");for(var k in g)if(k.toLowerCase()===${JSON.stringify(GLOBAL)})return g[k]===2;return false;})()`, STEP,
      `A's ${GLOBAL} is 2 (A's athynSarethiScript read OnDeath and OnMurder)`);
  } catch (e) {
    const got = a.logMatches(/\[mp\] (OnMurder|OnDeath) (granted|taken|grant stored).*/).join('\n    ') || 'none';
    throw new Error(`${e.message}\n  A's ${GLOBAL}: ${await globalOf(a)}\n  A's engine:\n    ${got}`);
  }
  assert.ok(a.logMatches(/\[mp\] OnMurder taken/).length >= 1, 'A reached 2 without the engine logging "[mp] OnMurder taken"');
  await ctx.sleep(5_000);
  assert.equal(b.logMatches(/\[mp\] OnMurder granted/).length, 0, 'B (a bystander) was granted OnMurder');
  assert.notEqual(await globalOf(b), 2, `B's ${GLOBAL} became 2 for A's murder`);
  ctx.log(`PASS: OnMurder reached A only (${GLOBAL} A ${before.a} -> 2, B ${before.b} -> ${await globalOf(b)})`);
}
