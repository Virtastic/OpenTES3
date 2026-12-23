// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2077: two readings of Date.now() are not always in order: a time service sets the server's clock back.

/** Milliseconds from `at` to `now`; a clock set back in between is no time passed, never a debt. */
export const msSince = (at: number, now: number): number => Math.max(0, now - at);

/** Finding 2078: does `at` lie in the last `ms` before `now`? Not one that is still to come: the clock was set back. */
export const inLast = (at: number, now: number, ms: number): boolean => at <= now && now - at < ms;

/** Finding 2117: the time for waits that live and end in this process: as Date.now() was at its start, and nothing sets it.
 *  Not for a time that is stored or said to a page. */
export const steadyNow = (): number => performance.timeOrigin + performance.now();
