// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s223: WITH SCRIPT CLASSES OFF, A KILL'S ONDEATH CONSEQUENCES ARE THE KILLER'S, NOT A
// BYSTANDER'S (OT3-292, server/src/core/killeffects.ts, [sharing] killEffectCheck = "enforce").
//
// With the class table off every client runs every MWScript, so both A's and B's engines run the
// dead creature's local script and read OnDeath = 1. The target is a hostile creature (not forked
// into a private fight: the fork rule is for peaceful content NPCs), so its death is shared and B
// sees it. THE TARGET: rat_telvanni_unique in Vivec, Telvanni Underworks; its eb_pestscript
// (scanner: onDeath=true, writes `ratskilled`) is the eb_pest kill counter.
//   1. A kills one rat (hitn: relay hook); the server logs world.kill for it (`by` is the peer,
//      the reporting holder: OT3-319 judges the killer from who fought it, not from that field).
//   2. Every kill-reached report the server judged a bystander's is B's (never A's), and under
//      enforce none was applied (mode=enforce on every quest.kill_effect_bystander line).
//   3. B's engine wrote nothing the server kept: B's client reports its `ratskilled` back at the
//      value it had before (the refusal answers with B's stored value).
//   4. OT3-319: the kill tally (GetDeadCount) is A's: A's own WorldKillCount for the rat rises, B's
//      does not (B never hit it; enforce). ActorDeath names the HOLDER (the peer), so the server
//      knows A fought it from A's relayed hits (combat.ts actorHit) / the rat's combat target.
// CONSERVATIVE: whether B's engine reports anything at all depends on the dead rat's script on
// B's puppet; a run where B reported nothing is logged as "not reproduced", not failed.
// THE RATS EXIST ONLY FROM EB_PEST 20 (sweep 2026-11-16: "A puppets the Underworks" timed out
// for 300 s). eb_pestScript Disables each rat while GetJournalIndex EB_Pest < 20, and the 10 rats
// are the cell's only actors, so a fresh character's Underworks (and its phase on the peer: the
// cell is phased on eb_pest:20) held nothing to puppet. Both characters are put on EB_Pest 20
// first, so they share one phase and B sees A's kill. ?start= lands at the exterior grate's
// destination, (2061,688,-123), UNDER the cell's water (level 0): both avatars drowned on the
// peer every ~16 s and the settlement respawn put them back in the same water. They are snapped
// onto the walkway at the south-west trapdoor's landing (1744,1168,96), beside three rats.
// RETAIL DATA + the managed sim peer required. Unrun at commit time.
// OT3-607 (sweep 4 on 34ad269c, release sweep 5 on fa334381: failed on "the server logged a rat
// kill"): with the class table off the PEER ran eb_pestScript too, read its dummy's fresh-game
// journal (EB_Pest 0) and disabled its one copy of each rat, for every character. The server
// drops that report and corrects the copy once in 30 s; the script disabled it again the next
// frame. Out of the scene, the peer streamed nothing for the rats and A struck bodies only its
// own screen showed (sweep 4: a silent kill, hp=0 dead=true on every hit; sweep 5: "dropped:
// body disabled" x21). A skip tied to the ref's phase tag (sweep 5's bake) did not hold: at
// EB_Pest 20 both characters' `disabled` facts clear and the tags go with them. The server now
// names the self-gating scripts to the peer (ScriptClasses selfGates) and the peer's engine skips
// their implicit Enable/Disable. Needs the engine bake and the peer rebuild.
// The rats now really stand on the peer and bite: both characters take two health steps first
// (while they are still on EB_Pest 0, where the rats are not in their phase).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, STEP, hitUntil, realTables, srvEvents, waitSrv } from './_phase.mjs';
import { toughen } from './_journey.mjs';

export const managedPeer = true;
export const serverRules = '\n[sharing]\nscriptClasses = false\nkillEffectCheck = "enforce"\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
const CELL = 'Vivec, Telvanni Underworks';
const RAT = 'rat_telvanni_unique';
const GLOBAL = 'ratskilled';
const QUEST = 'eb_pest', RATS_FROM = 20; // eb_pestScript: Enable from GetJournalIndex EB_Pest >= 20
const WALKWAY = '1744,1168,96'; // the Canalworks trapdoor's landing, above the water
const stageExpr = (stage) =>
  `Object.entries(JSON.parse(window.omw.state.journalEngine||"{}")).some(([k,v])=>k.toLowerCase()===${JSON.stringify(QUEST)}&&v>=${stage})`;
const kills = (ctx) => srvEvents(ctx, 'world.kill').filter((k) => String(k.refId).toLowerCase() === RAT);
// "<record>=<n>": the character's own tally for the last record it was told about (s198).
const tallyOf = async (c) => {
  const m = String(await c.eval('window.omw.state.killCountOf||""')).match(/^(.*)=(\d+)$/);
  return m && m[1].toLowerCase() === RAT ? Number(m[2]) : 0;
};
const globalOf = async (c) => Number(await c.eval(`(function(){var g=JSON.parse(window.omw.state.globalVars||"{}");for(var k in g)if(k.toLowerCase()===${JSON.stringify(GLOBAL)})return g[k];return NaN;})()`));

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const boot = { ...BOOT, startCell: CELL };
  const a = await ctx.launchClient('ob-a', '', boot);
  const b = await ctx.launchClient('ob-b', '', boot);
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', 300_000, `${c.name} synced`);
    await c.cmd(`snapto:${WALKWAY}`); // out of the water before the first breath runs out
  }
  await Promise.all([a, b].map((c) => toughen(ctx, c))); // ten live rats against a level 1 character
  for (const c of [a, b]) await c.cmd(`quest:${QUEST}:${RATS_FROM}`);
  for (const c of [a, b]) await c.waitFor(stageExpr(RATS_FROM), STEP, `${c.name} on ${QUEST} ${RATS_FROM} (the rats are enabled for it)`);
  for (const c of [a, b]) {
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 120_000, `${c.name} puppets the Underworks rats (the managed peer anchors it)`);
  }
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(RAT)}]`, 60_000, `A sees a ${RAT}`);
  await b.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(RAT)}]`, 60_000, `B sees a ${RAT}`);
  const bBefore = await globalOf(b);
  const aBefore = await globalOf(a);
  const tallyBefore = { a: await tallyOf(a), b: await tallyOf(b) }; // OT3-319
  const k0 = kills(ctx).length;

  const doneExpr = `false`; // the record has several refs: the server's world.kill is the signal
  const deadline = Date.now() + 150_000;
  while (kills(ctx).length === k0 && Date.now() < deadline) await hitUntil(ctx, a, RAT, doneExpr, { dmg: 80, budgetMs: 6_000 });
  const k = await waitSrv(ctx, 'world.kill', (ev) => ev.filter((x) => String(x.refId).toLowerCase() === RAT).length > k0 && ev.at(-1), STEP, `the server logged a ${RAT} kill`);
  ctx.log(`kill: ${JSON.stringify(k)}`);
  assert.notEqual(kills(ctx).at(-1)?.by, 'unattributed', 'the kill names no killer: the witness rule applies and nothing here is a bystander');

  await ctx.sleep(10_000); // both engines' OnDeath reports land
  // OT3-319: the tally follows who fought it.
  const tallyAfter = { a: await tallyOf(a), b: await tallyOf(b) };
  ctx.log(`rat tallies: A ${tallyBefore.a}->${tallyAfter.a}, B ${tallyBefore.b}->${tallyAfter.b}`);
  assert.ok(tallyAfter.a > tallyBefore.a, `A's own tally did not count A's kill: ${JSON.stringify(tallyAfter)}`);
  assert.equal(tallyAfter.b, tallyBefore.b, `B's tally rose for A's kill under enforce (OT3-319)`);
  const flagged = srvEvents(ctx, 'quest.kill_effect_bystander').filter((x) => x.actor === RAT);
  assert.ok(!flagged.some((x) => x.from === a.name || String(x.from).startsWith('ob-a')), `the killer was judged a bystander: ${JSON.stringify(flagged)}`);
  assert.ok(flagged.every((x) => x.mode === 'enforce'), `not enforced: ${JSON.stringify(flagged)}`);
  if (flagged.length === 0) {
    ctx.log(`not reproduced: B's engine reported nothing kill-reached for ${RAT} (B's ${GLOBAL} ${bBefore} -> ${await globalOf(b)})`);
    return;
  }
  // OT3-616 (bake 9: "B's ratskilled moved for A's kill (0 -> 4)"): every one of B's reports was
  // refused, but B's character had no stored value and the refusal answered only with a stored
  // one, so B's engine kept counting. The server now answers with the content's value
  // (global-defaults.json, written by the scanner: needs the tables this checkout builds).
  const bAfter = await globalOf(b);
  if (Number.isFinite(bBefore)) assert.equal(bAfter, bBefore, `B's ${GLOBAL} moved for A's kill (${bBefore} -> ${bAfter})`);
  // Reported, not asserted yet: the killer's own count against the rats the server saw die. Two
  // engines add to it for A (A's client and the peer's copy of the script, credited to A).
  const aAfter = await globalOf(a);
  ctx.log(`A's ${GLOBAL}: ${aBefore} -> ${aAfter} for ${kills(ctx).length - k0} rat(s) the server logged`);
  ctx.log(`PASS: ${flagged.length} bystander report(s) from B refused; A's kept`);
}
