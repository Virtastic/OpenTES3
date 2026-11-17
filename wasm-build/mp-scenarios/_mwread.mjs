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
// The scratch is FreedSlavesCounter (Morrowind.esm, a short), the global the journey scenarios
// already use as a marker (s446); nothing in the cells these scenarios use reads it. A scenario
// that also needs a marker uses another global for it.
import { hasExpr, pick, mirror } from './_journey.mjs';

export const SCRATCH = 'FreedSlavesCounter';
const SENTINEL = -7;

/** One opcode read on `c`: `Set SCRATCH to <expr>` run on `onRec`. Returns the number, or throws
 *  naming whether the hook ran at all. */
export async function mwRead(ctx, c, onRec, expr, { timeoutMs = 45_000 } = {}) {
  await c.cmd(`gvar:${SCRATCH}:${SENTINEL}`);
  await c.waitFor(hasExpr('globalVars', SCRATCH, SENTINEL), 30_000, `${c.name}: the scratch global ${SCRATCH} took the sentinel ${SENTINEL}`);
  const said = () => c.logMatches(/\[mp\] (mpTestRunScript|nearestContentRef)/);
  const n0 = said().length;
  const line = `Set ${SCRATCH} to ${expr}`;
  await c.cmd(`mwscript:${onRec}:${line}`);
  const until = Date.now() + timeoutMs;
  let resent = false;
  for (;;) {
    const v = pick(await mirror(c, 'globalVars'), SCRATCH);
    if (typeof v === 'number' && v !== SENTINEL) return v;
    const fresh = said().slice(n0);
    if (fresh.some((l) => /engine built without OMW_TEST_HOOKS/.test(l))) throw new Error('the engine has no mp.testRunResult: bake it with TEST_HOOKS=1');
    // No ref of onRec near the player yet: ask once more (a read is harmless to repeat).
    if (!resent && fresh.some((l) => /mpTestRunScript: no ref of/.test(l))) {
      resent = true;
      await ctx.sleep(3_000);
      await c.cmd(`mwscript:${onRec}:${line}`);
    }
    if (Date.now() > until) {
      throw new Error(`${c.name}: "${line}" on ${onRec} never wrote ${SCRATCH} in ${timeoutMs / 1000} s (still ${v}); the hook said: ${fresh.join(' | ') || 'nothing'}`);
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
