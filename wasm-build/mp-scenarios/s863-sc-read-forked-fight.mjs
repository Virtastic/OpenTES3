// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s863: A SCRIPT THAT READS ANOTHER ACTOR BY ID SEES THE FORKED FIGHT WITH IT, ON THE FIGHTER'S
// ENGINE ONLY (OT3-562). A fight with a peaceful townsperson X is forked into the attacker's
// phase (OT3-270, s207): the peer fights a private copy and the shared original is never touched.
// The vanilla watchers of another actor are client-class: the Thirsk pairs ("X"->GetHealth), the
// writs ("X"->GetTarget Player), mirisateleport, uupse_bagrum ("X"->GetAttacked). On the fighter's
// client X is the original's object puppeting the copy; it got the copy's bars, but not its
// combat memory or AI target until 539f6868 (variants.lua sends the copy's cm/ap under the
// original + vphase; the server relays them to that phase only). The reads here are the opcodes
// themselves, run with an explicit "X"-> reference from Fargoth (the mwscript: hook,
// `Set Rent_Vos_Varo to "X"->...`, _mwread.mjs), on each player's own engine:
//   1. before: "X"->GetAttacked is 0 on A and on B;
//   2. A strikes X (hitn:, 10 points; then 1 point every 8 s while A reads): the server forks the
//      fight (phase.fork, attacker A);
//   3. on A: "X"->GetAttacked 1, "X"->GetTarget Player 1 (X's copy fights A), "X"->GetHealth
//      below what B reads;
//   4. on B, the bystander: "X"->GetAttacked 0 and "X"->GetTarget Player 0 (not a stranger's fight).
// The peer half (world and both-class scripts reading "X"-> through phaseView, 3c49d277) has no
// test hook: none of the listed watchers is world-class, so it is not what a player meets.
// SERVER CONFIG: [sharing] scriptClasses = true with the scanner's real tables (the watchers'
// production setting), [rules] respawnCellKey = "". RETAIL DATA + a simulating sim peer + an
// engine baked with TEST_HOOKS=1 (mwscript:, gvar:, hitn:). FIRST RUN (sweep of 468af73c): the
// opcodes answered on A (GetAttacked 1, GetTarget 1) but the scratch global lost writes to the
// peer echo, and the fork ended before the reads were done; both fixed here, see step 3.
import assert from 'node:assert/strict';
import { FARGOTH, PEACEFUL, RETAIL, SCRIPT_CLASSES_RULES, SEYDA, pickShared, scriptClassesEnv, seydaPair, srvEvents, waitClasses } from './_phase.mjs';
import { mwRead, mwReadUntil } from './_mwread.mjs';

export const serverRules = SCRIPT_CLASSES_RULES + '\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = scriptClassesEnv;
const RUNNER = FARGOTH.id;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await seydaPair(ctx, ['rf-a', 'rf-b']);
  for (const c of [a, b]) ctx.log(`${c.name}: ${await waitClasses(c)}`);
  const X = await pickShared(ctx, [a, b], PEACEFUL.filter((r) => r !== RUNNER));
  const ref = `"${X}"`;
  ctx.log(`the mark: "${X}"; the reads run from ${RUNNER}`);

  // --- 1. nobody has fought X.
  for (const c of [a, b]) assert.equal(await mwRead(ctx, c, RUNNER, `${ref}->GetAttacked`), 0, `${c.name}: "${X}"->GetAttacked is already 1 before any blow`);

  // --- 2. A's blow forks the fight.
  let fork = [];
  for (const until = Date.now() + 60_000; Date.now() < until && !fork.length;) {
    await a.cmd(`hitn:${X}:10`);
    await ctx.sleep(2_000);
    fork = srvEvents(ctx, 'phase.fork').filter((e) => e.refId === X);
  }
  assert.ok(fork.length > 0, `A's blows on "${X}" never forked the fight (no phase.fork): this run says nothing about reading a forked fight`);
  ctx.log(`fork: ${JSON.stringify(fork[0])}`);

  // --- 3. the fighter's engine sees the fight.
  // KEEP THE FIGHT GOING while A reads (sweep of 468af73c: one blow, and the copy went back to
  // the world 10 s later, phase.fork_disengaged, before the reads were done). A 1-point blow every
  // 8 s keeps A's copy fighting without killing it in the minutes the reads take (each read waits
  // QUIET_MS twice, _mwread.mjs). The wound is read first.
  let fighting = true;
  const keepAlive = (async () => { while (fighting) { await a.cmd(`hitn:${X}:1`).catch(() => {}); await ctx.sleep(8_000); } })();
  let hpA, att, tgt;
  try {
    hpA = await mwRead(ctx, a, RUNNER, `${ref}->GetHealth`);
    att = await mwReadUntil(ctx, a, RUNNER, `${ref}->GetAttacked`, (v) => v === 1, 120_000);
    tgt = await mwReadUntil(ctx, a, RUNNER, `${ref}->GetTarget player`, (v) => v === 1, 120_000);
  } finally {
    fighting = false;
    await keepAlive;
  }
  const ended = srvEvents(ctx, 'phase.fork_end').filter((e) => e.id === fork[0].id);
  ctx.log(`A: "${X}"->GetHealth ${hpA}; GetAttacked ${att.reads.join(' ')}; GetTarget player ${tgt.reads.join(' ')}; fork end during the reads: ${JSON.stringify(ended)}`);
  assert.ok(att.ok, `A fights "${X}" but A's engine reads "${X}"->GetAttacked ${att.value}: the copy's combat memory never reached A's object (OT3-562)`);
  assert.ok(tgt.ok, `"${X}"'s copy fights A, yet A's engine reads "${X}"->GetTarget player ${tgt.value}: the copy's AI target never reached A's object (OT3-562 / OT3-356)`);
  const hpB = await mwRead(ctx, b, RUNNER, `${ref}->GetHealth`);
  ctx.log(`"${X}"->GetHealth: A ${hpA} (during the fight), B ${hpB}`);
  assert.ok(hpA < hpB, `A's engine read "${X}"->GetHealth ${hpA} during the fight, not below the bystander's ${hpB}: A's object does not carry the copy's wounds`);

  // --- 4. the bystander's engine does not.
  assert.equal(await mwRead(ctx, b, RUNNER, `${ref}->GetAttacked`), 0, `B's engine reads "${X}"->GetAttacked 1: A's private fight leaked into B's world`);
  assert.equal(await mwRead(ctx, b, RUNNER, `${ref}->GetTarget player`), 0, `B's engine reads "${X}"->GetTarget player 1: A's fight is reported as B's`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: "X"->GetAttacked / GetTarget / GetHealth read A's forked fight on A's engine and nothing on B's`);
}
