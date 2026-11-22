// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-885: WAIT FOR THE activate: HOOK'S OWN ANSWER, never a fixed sleep. Since OT3-878 (890f9c00)
// the hook looks for its ref again each frame for 3 s (retry.again in global.lua, stamped on the
// first tick after the command) and only then says "mpTestActivate: no ref of <rec>". s722 slept
// exactly 3 s after activate: and then looked for that line, so on fb598a53 it read B's console
// a fraction of a second before the miss was said (B's "no ref of bk_bmtrial_unique ... saw
// [... enabled=false]" at 19:03:16.390, the assertion just before it, console empty) and blamed
// rignoteScript's per-character hide, which had held. No imports: the server suite loads it.

/** Longest wait for the hook's answer: its 3 s retry window plus slow frames on a loaded box. */
export const HOOK_ANSWER_MS = 15_000;

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The hook's answer among `lines` for `rec`: { ran } (the line naming the activated ref),
 *  { missed: true } (no enabled ref of `rec` near the player), or null (not answered yet). */
export function activateAnswerIn(lines, rec) {
  const miss = new RegExp(`mpTestActivate: no ref of ${esc(rec)}\\s*$`, 'i');
  const hit = new RegExp(`mpTestActivate: ${esc(rec)} id=`, 'i');
  for (const l of lines) {
    if (miss.test(l)) return { ran: null, missed: true };
    if (hit.test(l)) return { ran: l, missed: false };
  }
  return null;
}

/** Sends activate:<rec> to `c` and waits for that command's answer (only lines said after it
 *  count). Throws when the hook never answers within `ms`. */
export async function activateAnswer(ctx, c, rec, ms = HOOK_ANSWER_MS) {
  const said = () => c.logMatches(/mpTestActivate/);
  const n0 = said().length;
  await c.cmd(`activate:${rec}`);
  for (const until = Date.now() + ms; ;) {
    const got = activateAnswerIn(said().slice(n0), rec);
    if (got) return got;
    if (Date.now() >= until) {
      throw new Error(`${c.name}: activate:${rec} drew no answer from the hook in ${ms} ms (console: ${said().slice(-2).join(' | ')})`);
    }
    await ctx.sleep(250);
  }
}
