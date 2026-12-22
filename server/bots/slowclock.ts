// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2245: a process whose clock runs `k` times slower than the wall. The bench runs the server, the
// peer and the players on it together: the same messages and the same timers per SIMULATED second, but
// the machine has k real seconds to do them. On a laptop that thirty other jobs share, 200 players in
// real time measure the other jobs (the loop is starved, frames pile up); at k = 4 the server is never
// late and its CPU time per simulated second is what it would be on a machine of its own.
// Self-contained on purpose: swarm.ts also puts this function's source in front of the bundled server.

export function slowClock(k: number): void {
  if (!(k > 1)) return;
  const g = globalThis as unknown as { Date: DateConstructor; setTimeout: unknown; setInterval: unknown; performance: { now: () => number } };
  const RealDate = g.Date, d0 = RealDate.now(), p0 = g.performance.now(), now = g.performance.now.bind(g.performance);
  const slowNow = (): number => p0 + (now() - p0) / k;
  const dateNow = (): number => Math.floor(d0 + (now() - p0) / k);
  Object.defineProperty(g.performance, 'now', { value: slowNow, configurable: true, writable: true });
  g.Date = new Proxy(RealDate, {
    construct: (t, a: unknown[]) => new (t as unknown as new (...x: unknown[]) => Date)(...(a.length ? a : [dateNow()])),
    get: (t, key) => (key === 'now' ? dateNow : Reflect.get(t, key) as unknown),
  });
  const wrap = (f: (cb: unknown, ms?: number, ...a: unknown[]) => unknown) => (cb: unknown, ms?: number, ...a: unknown[]): unknown => f(cb, (ms ?? 0) * k, ...a);
  const st = g.setTimeout as Parameters<typeof wrap>[0], si = g.setInterval as Parameters<typeof wrap>[0];
  g.setTimeout = wrap(st);
  g.setInterval = wrap(si);
}
