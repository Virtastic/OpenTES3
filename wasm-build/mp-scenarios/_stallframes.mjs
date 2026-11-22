// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// WHICH SCREENCAST FRAMES s866 COMPARES (OT3-841). Pure, no harness: server/test/stallframes.test.ts
// pins it.
//
// The blind notice (play/waitoverlay.js #omw-stall) is an opacity animation, delay STALL_MS, 250 ms
// fade, that every frame the page draws starts over. So from the page's last drawn frame (tr) the
// screen is frozen: the canvas is not redrawn and the notice stays at opacity 0 until tr + STALL_MS,
// fades in over 250 ms, and then nothing changes again. The compositor sends a screencast frame
// only when the screen changes, so a stall gives a few frames just after tr (the last drawn frame
// being presented), then NONE until the fade, a burst of ~16 ms frames through the fade, then none.
//
// The early (reference) frame is therefore the LATEST frame after tr + settleMs and before
// tr + STALL_MS - marginMs. Not a frame from a fixed window in the middle of the stall: the
// a7c4a005 re-check had frames at tr+17..183 and then nothing until tr+2983, so the old
// 200..2700 window was empty although the frames at 17..183 are exactly the stall's screen without
// the notice (nothing is drawn after tr). The LATEST one keeps the check honest: a notice that
// faded in early (at x < STALL_MS - marginMs) sends its fade frames at x..x+250, and the latest
// frame before the cutoff then shows it, so the early/late difference collapses and s866 fails.
// settleMs skips a frame still presenting what the page drew before tr (the canvas moving), which
// would make any pixel difference pass.
//
// The late frame is the last one after tr + STALL_MS + lateAfterMs and before the stall's end
// (tEnd - endMarginMs): the notice fully in.
//
// OT3-887 (full sweep on fb598a53, try 1): the compositor sent ONE frame after tr, at +17, then
// nothing until the fade at +2900..3167, so no frame was past settleMs and s866 had no reference
// although the notice came on time. When no frame is past settleMs, the reference falls back to the
// latest frame after tr and before the cutoff (`settled: false`), and `fadeFirst` is the first frame
// after the cutoff: the start of the fade, the frozen screen with the notice barely in. s866 then
// proves the fallback is the stall's screen and not the canvas still moving: it must match fadeFirst
// (a small top-centre difference) before it is compared with the late frame. A notice that fades in
// early still sends its frames before the cutoff, so this fallback never hides it.

/** { early, late, settled, fadeFirst } (shots or undefined) from shots [{ t }] (ms, same clock as tr/tEnd). */
export function pickStallFrames(shots, { tr, tEnd, stallMs, settleMs = 50, marginMs = 300, lateAfterMs = 100, endMarginMs = 100 }) {
  const sorted = [...(shots || [])].sort((x, y) => x.t - y.t);
  const cutoff = Math.min(tr + stallMs - marginMs, tEnd);
  const late = sorted.filter((s) => s.t > tr + stallMs + lateAfterMs && s.t < tEnd - endMarginMs).at(-1);
  const settledEarly = sorted.filter((s) => s.t > tr + settleMs && s.t < cutoff).at(-1);
  if (settledEarly) return { early: settledEarly, late, settled: true, fadeFirst: undefined };
  const early = sorted.filter((s) => s.t > tr && s.t < cutoff).at(-1);
  const fadeFirst = early && late ? sorted.find((s) => s.t >= cutoff && s.t < late.t) : undefined;
  return { early: early && fadeFirst ? early : undefined, late, settled: false, fadeFirst };
}
