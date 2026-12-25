// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-278: the page's telemetry line carries the client's puppet drift (drift.lua); the
// /clientlog route files it into bucketed histograms on /metrics.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { observePuppetDrift } from '../src/net/http';
import { metrics, renderMetrics } from '../src/metrics';

test('a telemetry line with puppetDrift is filed into the histograms', () => {
  metrics.puppetDrift.reset();
  const line = '[telemetry] fps=60.0 puppeted=3 puppetDrift p50=12 p95=80 max=300 n=50 delayMs=110 late=4 resets=1 puppets=2 back=1:12:9:0 npcBack=3:35:13:1 lag=1 npcGap p50=1';
  assert.equal(observePuppetDrift(line), true);
  const out = renderMetrics();
  srcMatch(out, /omwmp_client_puppet_drift_units_bucket\{q="p95",le="128"\} 1/);
  srcMatch(out, /omwmp_client_puppet_drift_units_bucket\{q="p95",le="64"\} 0/);
  srcMatch(out, /omwmp_client_puppet_drift_units_count\{q="max"\} 1/);
  srcMatch(out, /omwmp_client_puppet_interp_delay_seconds_sum 0\.11/);
});

test('other lines, empty windows and non-telemetry text are ignored', () => {
  assert.equal(observePuppetDrift('[telemetry] fps=60.0 puppeted=0'), false);
  assert.equal(observePuppetDrift('[telemetry] puppetDrift p50=0 p95=0 max=0 n=0 delayMs=0 late=0 resets=0 puppets=0'), false);
  assert.equal(observePuppetDrift('error puppetDrift p50=1 p95=1 max=1 n=1 delayMs=1 late=0 resets=0'), false);
});
