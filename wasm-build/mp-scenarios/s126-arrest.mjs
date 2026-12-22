// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s126: THE GUARD CATCHES YOU. s78 proves a guard the peer simulates pursues a wanted avatar.
// This is what happens when it gets there: on the peer a guard reaching an avatar cannot open
// a dialogue nobody is there to see, so the engine records the reach (mwmp/puppets.hpp
// recordArrest), the peer hands it to the server (PlayerArrest), and the owner's client opens
// the dialogue with ITS copy of that guard -- vanilla's own greeting does the rest (pay the
// fine, go to jail, resist). The wanted player stands still so the guard can reach them.
//
// OT3-1063 (finding 015): AND ONLY THE WANTED PLAYER. Vanilla's Alarmed (the one filter every
// guard arrest greeting tests: Greeting 0, class Guard, "You violated the law, %PCName...") is
// about the one player whose crime set it. Since OT3-505 the holder's single flag reached every
// client's copy of the guard, so a friend wanted for nothing who talked to the guard chasing A
// got "You violated the law" and the jail-or-resist choice. Fixed by d8385e390: the holder's
// combat memory names the players it is alarmed about (cm.alp) and a client sets Alarmed on its
// copy only when it is one of them. Here a second, innocent client stands beside the same guard:
//   * A (wanted) is greeted with the arrest: the choice menu offers "Go to Jail." (2) and
//     "Resist Arrest." (3), as every retail arrest greeting does;
//   * B (no bounty), talking to that same guard while it is alarmed about A, gets an ordinary
//     greeting: none of the retail greetings filtered on Alarmed, and no jail-or-resist choice.
// B talks while A's arrest window is still open, so the guard is alarmed about A at that moment
// (the old code fails here: B's greeting is one of ALARMED_GREETINGS).
//
// THE BOUNTY IS AN ARREST'S, NOT A DEATH WARRANT'S. At iCrimeThreshold x iCrimeThresholdMultiplier
// (5000) and over, retail's first Greeting 0 Guard line is INFO 58028831233554797, "You've earned a
// death warrant for your crimes, outlaw" (PCCrimeLevel >= 5000, StartCombat, no Alarmed filter), so a
// 6000 bounty is never offered jail or resist, in single player either; the guard also attacks on
// sight instead of pursuing. 2000 is over iCrimeThreshold (1000): the guard pursues to arrest.
// And A's line must be an Alarmed greeting: an UNalarmed copy also offers jail or resist ("Since
// you turned yourself in voluntarily...", 3832139402051823602), so jail-or-resist alone does not
// prove the guard is alarmed about A on A's client. A carries the fine (PCHasCrimeGold = 1), so the
// Alarmed line is "Pay the court %PCCrimeLevel gold..." (196804487824232374), the only one that
// adds "Pay Gold." (1); the unalarmed one never offers it. (The bot's report of a window opened
// without a bot click carries no INFO id, so the choice is what tells them apart.)
import assert from 'node:assert/strict';
import { bot } from './_dialogue.mjs';
import { snapBeside } from './_realfight.mjs';

export const serverRules = `
[content]
enforce = "off"
`;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const STEP = 30_000;
const BOUNTY = 2_000; // >= iCrimeThreshold (pursuit), < 5000 (the death warrant)
// Every retail Greeting 0 INFO of class Guard filtered on Alarmed = 1 (SCVR function 49), read
// from Morrowind.esm, Tribunal.esm and Bloodmoon.esm: the arrests ("You violated the law"), the
// prison's "You can't be in here", the chargen theft line, and the vampire and werewolf arrests.
// None of them may greet a player who is wanted for nothing.
const ALARMED_GREETINGS = new Set([
  '5532282632337618941', '1224319899288117550', // You can't be in here (Morrowind, Tribunal)
  '227322281661726892', // What are you doing! (a theft during chargen)
  '1556426861203214287', '196804487824232374', '10464318192407517480', // You violated the law. Pay the court...
  '5642177972930817100', '196287825728868', '19191290671947220251', // ... Since you don't have the gold
  '12105171323147159', // You've committed a crime, vampire
  '7685828493065609', '4268234201271522767', '21776189282283124423', // the werewolf arrests (Bloodmoon)
]);
const PAY = 1; // "Pay Gold.": only the Alarmed arrest line, when A carries the fine
const JAIL = 2; // "Go to Jail." in every retail arrest greeting's Choice
const RESIST = 3; // "Resist Arrest."
const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const poseOf = async (c) => JSON.parse(await c.eval('window.omw.state.pose||"null"'));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const isArrest = (r) => Array.isArray(r.choices) && r.choices.includes(JAIL) && r.choices.includes(RESIST);

export default async function run(ctx) {
  const peer = ctx.startSimPeer('-2,-9');
  if (!peer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset)'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('crook', '', BOOT), ctx.launchClient('bystander', '', BOOT)]);
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: the peer holds the cell`);
  const me = await poseOf(a);
  const probe = await probeOf(a);
  const guards = Object.keys(probe).filter((r) => probe[r].guard && !probe[r].dead)
    .sort((x, y) => dist(me, probe[x]) - dist(me, probe[y]));
  assert.ok(guards.length, 'no living guard in this cell');
  const rid = guards[0];
  const g = probe[rid];
  // Stand in the guard's face: the arrest needs the guard to REACH us, and pathing across the
  // village is s78's business, not this scenario's. B stands a little apart, out of A's way.
  await a.cmd(`snapto:${Math.round(g.x + 120)},${Math.round(g.y)},${Math.round(g.z + 8)}`);
  await b.cmd(`snapto:${Math.round(g.x + 120)},${Math.round(g.y + 180)},${Math.round(g.z + 8)}`);
  await ctx.sleep(4_000);
  ctx.log(`standing beside ${rid}; uiMode=${await a.eval('window.omw.state.uiMode')}`);
  assert.equal(String(await b.eval('window.omw.state.bounty||"0"')), '0', 'B starts wanted for nothing');
  await a.cmd(`mwscript:${rid}:Player->AddItem gold_001 ${BOUNTY + 500}`); // the fine in A's purse
  await a.cmd(`bounty:${BOUNTY}`);

  await a.waitFor('String(window.omw.state.uiMode||"") === "Dialogue"', 180_000,
    'the arrest dialogue opened on the wanted player\'s client (PlayerArrest -> MP_OpenDialogue)');
  ctx.log(`ok: ${rid} caught the player and the arrest dialogue opened (bounty ${await a.eval('window.omw.state.bounty')})`);

  // A: the greeting is the arrest (the jail-or-resist choice). A's window stays open below, so
  // the guard is still alarmed about A while B talks to it.
  const ra = await bot(a, 'topics', { what: 'the arrest window' });
  ctx.log(`A's window: inChoice=${ra.inChoice} choices=${JSON.stringify(ra.choices)}`);
  assert.ok(isArrest(ra), `A, wanted for ${BOUNTY}, was not offered the arrest (choices ${JSON.stringify(ra.choices)})`);
  assert.ok(ra.choices.includes(PAY),
    `A, carrying the fine, was not offered "Pay Gold." (choices ${JSON.stringify(ra.choices)}): the greeting is the unalarmed "turned yourself in" line, so the guard's copy on A's client is not Alarmed about A`);

  // B: beside the guard that caught A (A's nearest row of the record: it stands at A), on the
  // far side from A, then the hand's Activate. B's own nearest row must be the same body.
  const ga = (await probeOf(a))[rid];
  const pa = await poseOf(a);
  await snapBeside(ctx, b, ga, Math.atan2(ga.y - pa.y, ga.x - pa.x));
  await ctx.sleep(2_000);
  const gb = (await probeOf(b))[rid];
  assert.ok(gb && ga.id && gb.id === ga.id,
    `B's nearest ${rid} is not the guard that caught A (A's ${ga.id} at ${Math.round(ga.x)},${Math.round(ga.y)}; B's ${gb && gb.id} at ${gb && Math.round(gb.x)},${gb && Math.round(gb.y)})`);
  const rb = await bot(b, `talk:${rid}`, { timeoutMs: 45_000, what: `B greets ${rid}, the guard chasing A` });
  ctx.log(`B's greeting: info=${rb.info} inChoice=${rb.inChoice} choices=${JSON.stringify(rb.choices)} topics=${rb.topics.length}`);
  assert.ok(!ALARMED_GREETINGS.has(String(rb.info)),
    `B, wanted for nothing, was greeted as a criminal (INFO ${rb.info}): the guard's alarm about A reached B's copy (finding 015)`);
  assert.ok(!isArrest(rb), `B was offered jail or resist (choices ${JSON.stringify(rb.choices)})`);
  assert.equal(String(await b.eval('window.omw.state.bounty||"0"')), '0', 'B became wanted by talking to the guard');
  await bot(b, 'bye', { allowFail: true });
  assert.equal(String(await a.eval('window.omw.state.uiMode||""')), 'Dialogue', 'A\'s arrest window closed while B talked to the guard');
  assert.deepEqual(b.luaErrors(), [], 'no Lua error on B');
  ctx.log(`ok: the wanted player was arrested and the bystander beside the same guard got an ordinary greeting (${rb.info})`);
}
