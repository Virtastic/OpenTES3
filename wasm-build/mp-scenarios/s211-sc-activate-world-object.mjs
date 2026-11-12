// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s211: WITH SCRIPT CLASSES ON, A WORLD-CLASS OnActivate OBJECT RUNS ITS SCRIPT ONCE, ON THE PEER,
// AND ITS DEFAULT ACTION HAPPENS ON THE CLICKING CLIENT ONLY (OT3-282, OT3-290; PROTOCOL.md
// ScriptActivate / ScriptDefaultActivate).
//
// THE SWITCH: `[sharing] scriptClasses = true` with the scanner's real tables (_phase.mjs).
// THE TARGET: chest_tomb_sandas in Sandas Ancestral Tomb (an interior: ?start= lands there, and
// the server's own peer anchors interiors, so managedPeer). Its script BILL_GTs_Cursed_Chest is
// WORLD-class and reads OnActivate (scanner: run=world, onActivate=true). It is the one target
// whose two activations say everything observable from a browser:
//   - the FIRST activation runs the script's body (corpses out, skeletons in, doOnce = 1) and
//     does NOT open the chest: no container window on either screen;
//   - the SECOND activation hits `if doOnce == 1 -> Activate`: the default action, which OT3-290
//     hands back to the activating player (ScriptDefaultActivate): the container opens on A's
//     screen and never on B's. Had the script run on A's client as well as the peer (or not run
//     on the peer at all) the first activation would already open the chest, or the second
//     would not.
// THE LOCK. The chest is locked in Morrowind.esm (level 40, key_Sandas), so the default action
// -- the same Container::activate single player runs -- opens it only for someone holding the
// key (the key unlocks it, then it opens). A is given key_Sandas first; B never has it.
// (A lever like sothalever1 or in_dwrv_crank_akula00 is world-class OnActivate too, but they
// only rotate a part, which no harness mirror reads.)
//
// THE PEER'S OWN WORD: each forwarded activation the chest's script takes through OnActivate
// logs ONE "[mp] script activate consumed: <script> ref <n> by <player>" line on the peer
// (mwmp/puppets.cpp consumeRefCause): exactly one after the first click, exactly two after the
// second, each naming A's player id -- the script ran once per click, on the peer.
//
// The activation is the activate: hook (obj:activateBy(player), the hand's own path: the engine
// notes 'scriptactivate' and the client sends ScriptActivate). RETAIL DATA + the managed peer.
import assert from 'node:assert/strict';
import { BOOT, NL, RETAIL, SCRIPT_CLASSES_RULES, STEP, probeAll, scriptClassesEnv, srvEvents, waitClasses } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
const CELL = 'Sandas Ancestral Tomb';
const CHEST = 'chest_tomb_sandas';
const KEY = 'key_sandas'; // the chest's content lock: level 40, this key (Morrowind.esm)
const NEAR_CHEST = '-1080,1500,160'; // the chest stands at -1140,1567,157 (Morrowind.esm)
const boot = { ...BOOT, startCell: CELL };
const uiOf = async (c) => String(await c.eval('window.omw.state.uiMode||""'));

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('sc2-a', '', boot);
  const b = await ctx.launchClient('sc2-b', '', boot);
  for (const c of [a, b]) {
    ctx.log(`${c.name}: ${await waitClasses(c)}`);
    await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 300_000, `${c.name}: the tomb has a holder (the managed peer anchors the interior)`);
    await c.cmd(`snapto:${NEAR_CHEST}`);
  }
  // The chest is locked (40, key_Sandas): A carries its key, as a player who opens it must.
  await a.cmd(`give:${KEY}`);
  let held = 0;
  for (const until = Date.now() + STEP; held < 1 && Date.now() < until; await ctx.sleep(1_000)) {
    await a.eval("window.omw.state.count = null; 'cleared'");
    await a.cmd(`count:${KEY}`);
    await a.waitFor("typeof window.omw.state.count === 'string'", 10_000, `count of ${KEY} answered`);
    held = Number(await a.eval('window.omw.state.count'));
  }
  assert.ok(held >= 1, `A was never given ${KEY}`);
  await ctx.sleep(3_000);
  // The peer's word since now, by the server's timestamps. NOT an index into peerLines: that is
  // a sliding tail, so an index taken now points somewhere else once the log has grown.
  const since = Date.now();
  const peerSince = () => srvEvents(ctx, 'simpeer.output').filter((e) => Date.parse(e.ts) >= since).map((e) => String(e.text ?? ''));

  // --- 1. first activation: the script's body runs on the peer; no window anywhere.
  await a.cmd(`activate:${CHEST}`);
  await ctx.sleep(6_000);
  assert.notEqual(await uiOf(a), 'Container', 'the FIRST activation opened the chest on A: the script body (doOnce = 0) did not run where it should, or ran on A too');
  assert.notEqual(await uiOf(b), 'Container', 'the chest opened on B, who activated nothing');
  const consumed = () => peerSince().filter((l) => /\[mp\] script activate consumed: bill_gts_cursed_chest ref \d+ by [1-9]\d*/i.test(l));
  let took = consumed();
  assert.equal(took.length, 1, `the peer's chest script must take the FIRST activation exactly once (OnActivate): ${took.join(' | ') || 'no "script activate consumed" line'}`);
  const skel = await probeAll(a);
  ctx.log(`after the first activation: skeletons on A: ${['skeleton champ_sandas00', 'skeleton champ_sandas10'].map((r) => `${r}=${skel[r] ? (skel[r].dead ? 'dead' : 'up') : 'absent'}`).join(' ')}`);

  // --- 2. second activation: `Activate` -> the default action is A's alone.
  await a.cmd(`activate:${CHEST}`);
  // Each hop in order, so a miss names its hop: the peer's script takes the click (consumed
  // #2, then `Activate` -> ScriptDefaultActivate), the server routes it to A, A's
  // Container::activate unlocks with the key and opens. One wait on the window alone said
  // nothing about which of them did not happen.
  for (const until = Date.now() + STEP; consumed().length < 2 && Date.now() < until;) await ctx.sleep(500);
  const why = () => {
    const routing = srvEvents(ctx, 'quest.dropped').filter((e) => /ScriptActivate|ScriptDefaultActivate/.test(String(e.name)));
    const peer = peerSince().filter((l) => /script activate|default activation|mpTestActivate/i.test(l));
    const own = a.logTail ? String(a.logTail(400)).split(NL).filter((l) => /default activation|mpTestActivate|ContainerOpen|locked|sKeyUsed/i.test(l)).slice(-8) : [];
    return `peer: ${peer.join(' | ') || 'nothing'}; dropped: ${JSON.stringify(routing)}; A: ${own.join(' | ') || 'nothing'}`;
  };
  assert.ok(consumed().length >= 2, `the peer's chest script never took the SECOND activation: ${why()}`);
  try {
    await a.waitFor('String(window.omw.state.uiMode||"") === "Container"', STEP, "the second activation opened the chest on A's screen (ScriptDefaultActivate)");
  } catch (e) {
    throw new Error(`${e.message}${NL}--- the hops ---${NL}${why()}`);
  }
  for (let i = 0; i < 5; i++) {
    assert.notEqual(await uiOf(b), 'Container', 'the default action of A\'s activation opened the chest on B');
    await ctx.sleep(1_000);
  }
  took = consumed();
  assert.equal(took.length, 2, `the peer's chest script must take each of the two activations exactly once: ${took.join(' | ')}`);
  const failed = peerSince().filter((l) => /script activate (failed|: object not here)|default activation failed/.test(l));
  assert.equal(failed.length, 0, `the peer could not run the forwarded activation: ${failed.join(' | ')}`);
  const dropped = srvEvents(ctx, 'quest.dropped').filter((e) => e.name === 'ScriptActivate' || e.name === 'ScriptDefaultActivate');
  assert.equal(dropped.length, 0, `the server dropped the routing: ${JSON.stringify(dropped)}`);
  ctx.log('PASS: a world-class OnActivate object ran once on the peer, and its default action opened on the clicking client only');
}
