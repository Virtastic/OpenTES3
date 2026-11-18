// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// WHAT AN MWSCRIPT FUNCTION ANSWERS ON ONE CLIENT'S ENGINE (OT3-356, OT3-562, OT3-339). A
// client-class script (an escort's GetCurrentAIPackage poll, a writ's "X"->GetTarget Player, the
// Thirsk pairs' "X"->GetHealth) reads the opcodes on its own engine, so the evidence is the
// opcode's answer there, not a Lua view of the actor. Library, not a scenario (leading underscore).
//
//   mwRead: the scratch global is set to a sentinel (gvar:), then ONE dialogue-result line runs on
//     the nearest content ref of `onRec` (the mwscript: hook, test builds: mp.testRunResult, s209)
//     -- `Set <scratch> to <expr>` -- and the global mirror is read back until it leaves the
//     sentinel. The line runs with `onRec` as the implicit ref, so `expr` may be a bare function
//     (GetCurrentAIPackage) or an explicit one ("x"->GetAttacked).
//   localsOf: the local script variables of the nearest content ref of `rec` on this engine
//     (lscript:, OT3-619), the nonce echoed so the answer is this call's.
//
// THE SCRATCH is Rent_Vos_Varo (Morrowind.esm, a short): with script classes on it is a STORY
// global (pub_vos_varo, the Vos inn's local script on Burcanius Varo, reads and writes it), so the
// server keeps a client's write on that character and never relays it to the sim peer. The first
// choice, FreedSlavesCounter, is not one (no script names it): its writes went to the peer and
// came back (below). Every scenario that uses this file runs with the class table on.
import { hasExpr, pick, mirror } from './_journey.mjs';

export const SCRATCH = 'Rent_Vos_Varo';
const SENTINEL = -7;

// THE PEER ECHO (sweep of 468af73c, s863), why the scratch moved: FreedSlavesCounter is not a story
// global, so a client's write is relayed to the sim peer, whose engine reports it back; for INPUT_DRIVING_MS (5 s,
// server/src/core/players.ts) the server then treats the global as the peer's and answers any
// other client write with the peer's value (quests.ts quest.global_peer_owned). Two writes
// closer than that lost the second: the line's write snapped back to the sentinel ("never
// wrote"), and the sentinel snapped back to the previous read (GetHealth "read" 1 and 0: the
// last GetTarget / GetAttacked values). So every client write here is QUIET_MS after the last
// one, and a value counts only once it has held for QUIET_MS (a refusal lands within one RTT):
// kept with the story scratch too, so a table that does not list it fails slowly, not falsely.
const QUIET_MS = 8_000; // the window plus the echo's own trip back
const valueOf = async (c) => pick(await mirror(c, 'globalVars'), SCRATCH);

/** One opcode read on `c`: `Set SCRATCH to <expr>` run on `onRec`. Returns the number, or throws
 *  naming whether the hook ran at all. */
export async function mwRead(ctx, c, onRec, expr, { timeoutMs = 60_000 } = {}) {
  await ctx.sleep(QUIET_MS); // clear of the previous read's write
  await c.cmd(`gvar:${SCRATCH}:${SENTINEL}`);
  await c.waitFor(hasExpr('globalVars', SCRATCH, SENTINEL), 30_000, `${c.name}: the scratch global ${SCRATCH} took the sentinel ${SENTINEL}`);
  await ctx.sleep(QUIET_MS); // clear of the sentinel's write, and it must still hold
  const settled = await valueOf(c);
  if (settled !== SENTINEL) throw new Error(`${c.name}: the sentinel ${SENTINEL} of ${SCRATCH} did not hold (now ${settled}): something else writes the scratch global`);
  const said = () => c.logMatches(/\[mp\] (mpTestRunScript|mpTestRunResult|nearestContentRef)/); // OT3-356: mpTestRunResult = the engine ran it, and what it wrote
  const n0 = said().length;
  const line = `Set ${SCRATCH} to ${expr}`;
  await c.cmd(`mwscript:${onRec}:${line}`);
  const until = Date.now() + timeoutMs;
  let sentAt = Date.now();
  // OT3-356: THE ENGINE'S OWN ANSWER FIRST. The test-hooks binding logs, inside the queued run,
  // "[mp] mpTestRunResult: ran; <global> = <v> in the engine after the line" (e3dbf1f4): that
  // value IS the opcode's answer on this engine. On a8e57a07 s862 and s863 every run wrote the
  // right value there (0, then 3 after the recruit) while the page's mirror stayed at the sentinel,
  // put back by an inbound update (a separate ticket). So a fresh non-sentinel engine line is the
  // read; the mirror stays the fallback (an engine without the line), and both are logged.
  const engineRe = new RegExp(`\\[mp\\] mpTestRunResult: ran; ${SCRATCH} = (-?[\\d.]+)`, 'i');
  for (;;) {
    const fromEngine = said().slice(n0).map((l) => engineRe.exec(l)?.[1]).filter((x) => x !== undefined).map(Number)
      .find((x) => Number.isFinite(x) && x !== SENTINEL);
    if (fromEngine !== undefined) {
      ctx.log(`  ${c.name}: "${line}" on ${onRec}: ${fromEngine} (engine); the page's mirror reads ${await valueOf(c)}`);
      return fromEngine;
    }
    const v = await valueOf(c);
    if (typeof v === 'number' && v !== SENTINEL) {
      await ctx.sleep(QUIET_MS);
      const held = await valueOf(c);
      if (held === v) { ctx.log(`  ${c.name}: "${line}" on ${onRec}: ${v} (mirror; no engine line)`); return v; }
      ctx.log(`  ${c.name}: "${line}" wrote ${v}, then the global went to ${held}: read again`);
      return mwRead(ctx, c, onRec, expr, { timeoutMs: Math.max(10_000, until - Date.now()) });
    }
    const fresh = said().slice(n0);
    if (fresh.some((l) => /engine built without OMW_TEST_HOOKS/.test(l))) throw new Error('the engine has no mp.testRunResult: bake it with TEST_HOOKS=1');
    if (Date.now() > until) {
      throw new Error(`${c.name}: "${line}" on ${onRec} never wrote ${SCRATCH} in ${timeoutMs / 1000} s (still ${v}); the hook said: ${fresh.join(' | ') || 'nothing'}`);
    }
    // No ref of onRec near the player yet, or nothing changed: ask again (a read is harmless to
    // repeat), never sooner than QUIET_MS after the last line.
    if (Date.now() - sentAt > 2 * QUIET_MS) {
      sentAt = Date.now();
      await c.cmd(`mwscript:${onRec}:${line}`);
    }
    await ctx.sleep(1_000);
  }
}

/** Polls mwRead until `pred(value)`; returns { ok, value, reads }. */
export async function mwReadUntil(ctx, c, onRec, expr, pred, timeoutMs = 60_000) {
  const reads = [];
  for (const until = Date.now() + timeoutMs; ;) {
    const v = await mwRead(ctx, c, onRec, expr);
    reads.push(v);
    if (pred(v)) return { ok: true, value: v, reads };
    if (Date.now() > until) return { ok: false, value: v, reads };
    await ctx.sleep(2_000);
  }
}

let nonceSeq = 0;
/** The nearest content ref of `rec`'s local script on `c`: { present, scripted, vars, ... }. */
export async function localsOf(c, rec, timeoutMs = 20_000) {
  const nonce = `n${++nonceSeq}${Date.now() % 100000}`;
  await c.cmd(`lscript:${rec}:${nonce}`);
  await c.waitFor(`(JSON.parse(window.omw.state.localScript||"{}").nonce === ${JSON.stringify(nonce)})`, timeoutMs, `${c.name}: lscript: answered for ${rec}`);
  return JSON.parse(await c.eval('window.omw.state.localScript||"{}"'));
}
