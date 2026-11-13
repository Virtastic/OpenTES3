// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Shared helpers of the measurement scenarios s470 (client frame rate, OT3-442) and s471
// (puppet error, OT3-499). docs/MEASUREMENTS.md lists the commands. These scenarios SKIP unless
// MEASURE_ON=1, so the full sweep does not pay for them.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
export const measuring = () => process.env.MEASURE_ON === '1';
export const num = (name, dflt) => { const v = Number(process.env[name]); return Number.isFinite(v) && process.env[name] !== '' && process.env[name] !== undefined ? v : dflt; };

/** q-quantile (nearest rank) of a list; NaN when empty. */
export function quantile(xs, q) {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))];
}

/** Server env of a link shape: RTT in ms and a TCP-loss percentage. net/netdelay.ts models loss on
 *  TCP as a stall (a retransmit freezes the link for about one RTO, 200 ms): with the 15 Hz pose
 *  stream, p % loss is one lost segment every 1/(15 p) s. */
export function linkEnv(rttMs, lossPct) {
  const env = {};
  if (rttMs > 0) env.OMWMP_NET_DELAY_MS = String(rttMs);
  if (lossPct > 0) env.OMWMP_NET_STALL = `200/${(1 / (15 * (lossPct / 100))).toFixed(2)}`;
  return env;
}

/** Writes wasm-build/harness-out/<name>.json (the file run-harness.sh leaves in the repo). */
export function writeResult(name, result) {
  const dir = process.env.MEASURE_OUT ?? join(ROOT, 'wasm-build', 'harness-out');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${name}.json`);
  writeFileSync(file, JSON.stringify(result, null, 2) + '\n');
  return file;
}
