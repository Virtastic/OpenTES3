// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// ONE LINE A MINUTE ABOUT THE WORLD (finding 1817). How fast the world runs stood on the dashboard and in /metrics, behind
// a sign-in and a token, and nowhere in the log: nobody could watch it from a shell, or look the evening up afterwards.
// Numbers only. deploy/ops/night-watch.sh reads it.
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { log } from '../log';
import { guardedInterval } from './beat';

export interface MinuteFacts { players: number; waiting: number; simReal: number[]; /** Finding 2152: how long each has waited at the valve (s), the longest first. */ valve?: number[] }

/** `simReal`: the slowest simulator's speed (1 = real time); absent when none had anything to simulate. */
export function minuteLine(f: MinuteFacts, loopP99Ms: number): Record<string, number> {
  return { players: f.players, waiting: f.waiting, ...(f.valve?.length ? { atValve: f.valve.length, valveMin: Math.floor(f.valve[0]! / 60) } : {}), ...(f.simReal.length ? { simReal: Math.round(Math.min(...f.simReal) * 100) / 100 } : {}), loopP99Ms: Math.round(loopP99Ms) };
}

export function startMinuteLine(facts: () => MinuteFacts, everyMs = 60_000): () => void {
  const delay = monitorEventLoopDelay({ resolution: 20 });
  delay.enable();
  const tick = guardedInterval('minute_line', () => {
    log('info', 'world.minute', minuteLine(facts(), delay.count > 0 ? delay.percentile(99) / 1e6 : 0));
    delay.reset();
  }, everyMs);
  tick.unref();
  return () => { clearInterval(tick); delay.disable(); };
}
