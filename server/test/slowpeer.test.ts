// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-301: the opt-in restart of a peer that is alive but far too slow, on an injected clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SlowPeerPolicy, SLOW_RECENT_MS, type SlowPeerSettings } from '../src/core/slowpeer';
import { PeerLoad } from '../src/peers/peerload';

function policy(over: Partial<SlowPeerSettings> = {}) {
  let t = 1_000_000;
  const p = new SlowPeerPolicy({ enabled: true, simRealBelow: 0.1, frameP99AboveMs: 2000, forMs: 180_000,
    startGraceMs: 300_000, minGapMs: 1_800_000, now: () => t, ...over });
  return { p, advance: (ms: number) => { t += ms; } };
}
const SLOW = { frames: 20, simReal: 0.02, p99Ms: 4000, lastBatchAgeMs: 500 };
const OK = { frames: 300, simReal: 0.5, p99Ms: 120, lastBatchAgeMs: 50 };
/** Check every 2 s for `ms`, returning the verdicts that were not 'none'. */
function run(p: SlowPeerPolicy, advance: (ms: number) => void, ms: number, load = SLOW, peerId = 7) {
  const out: string[] = [];
  for (let e = 0; e < ms; e += 2_000) { const v = p.observe('west', peerId, load); if (v.act !== 'none') out.push(v.act); advance(2_000); }
  return out;
}

test('slow peer: off by default config means never; on, never inside the start grace', () => {
  const off = policy({ enabled: false });
  assert.deepEqual(run(off.p, off.advance, 3_600_000), [], 'disabled: never');
  const { p, advance } = policy();
  assert.deepEqual(run(p, advance, 300_000 - 2_000), [], 'a cold start and its first loads are slow by nature');
});

test('slow peer: restarts once after a CONTINUOUS slow window; a spike or a cell load does not', () => {
  const { p, advance } = policy();
  run(p, advance, 300_000, OK); // past the start grace, healthy
  // A cell load: 60 s collapsed, then fine again. Repeated, with healthy checks between.
  for (let i = 0; i < 5; i++) {
    assert.deepEqual(run(p, advance, 170_000), [], 'under the window');
    run(p, advance, 2_000, OK);
  }
  assert.deepEqual(run(p, advance, 180_000 + 2_000), ['restart'], 'collapsed for the whole window: one restart');
});

test('slow peer: capped to one restart per minGap per region, said once; a new peer starts its grace again', () => {
  const { p, advance } = policy({ startGraceMs: 0, minGapMs: 1_800_000 });
  assert.deepEqual(run(p, advance, 184_000), ['restart'], 'first sight + the window');
  // The same peer (stop still in progress) and then a replacement that is just as slow.
  assert.deepEqual(run(p, advance, 400_000, SLOW, 8), ['capped'], 'inside minGap: no restart, one line');
  advance(1_800_000);
  assert.deepEqual(run(p, advance, 2_000, SLOW, 8), ['restart'], 'still slow throughout: it acts as soon as the gap is over');
});

test('slow peer: too few frames, or a peer that went quiet, is not judged (that is the silent-peer path)', () => {
  const { p, advance } = policy({ startGraceMs: 0 });
  assert.deepEqual(run(p, advance, 600_000, { ...SLOW, frames: 3 }), []);
  assert.deepEqual(run(p, advance, 600_000, { ...SLOW, lastBatchAgeMs: 30_000 }), []);
  assert.deepEqual(run(p, advance, 600_000, { ...SLOW, p99Ms: 900 }), [], 'both signals are required');
  for (let e = 0; e < 600_000; e += 2_000) { assert.equal(p.observe('west', 7, undefined).act, 'none'); advance(2_000); }
});

test('PeerLoad.recent: only the frames of the window, and quiet is not folded in', () => {
  const l = new PeerLoad();
  let t = 0;
  for (let i = 0; i < 100; i++) { l.noteBatch('r', t, 5); t += 1_000; } // 1 s frames
  for (let i = 0; i < 400; i++) { l.noteBatch('r', t, 5); t += 50; } // then back to real time
  const r = l.recent('r', t, SLOW_RECENT_MS)!;
  assert.ok(r.simReal > 0.9, 'the old slow frames are outside the window: ' + JSON.stringify(r));
  assert.ok(r.p99Ms <= 50);
  const later = l.recent('r', t + 20_000, SLOW_RECENT_MS)!;
  assert.equal(later.lastBatchAgeMs, 20_050);
  assert.ok(later.simReal > 0.9, 'silence is reported as age, not as slowness');
});
