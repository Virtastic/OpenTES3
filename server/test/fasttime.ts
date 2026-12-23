// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// A clock that runs FAST times as fast, for tests that wait for the server's sweeps and grace windows. Import it FIRST: clock and
// timers go together, so a two-second pass comes every 2/FAST seconds and every window measured with Date.now() is as many passes long.
export const FAST = Number(process.env.OMW_FAST ?? 3);
const now = Date.now.bind(Date), t0 = now();
Date.now = () => Math.floor(t0 + (now() - t0) * FAST);
const { setTimeout: later, setInterval: every } = globalThis;
globalThis.setTimeout = ((fn: () => void, ms = 0, ...a: []) => later(fn, ms / FAST, ...a)) as typeof setTimeout;
globalThis.setInterval = ((fn: () => void, ms = 0, ...a: []) => every(fn, ms / FAST, ...a)) as typeof setInterval;
