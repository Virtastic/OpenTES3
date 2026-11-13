// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-482: the waiting overlay's state machine (play/waitoverlay.js decide) and the streaming worker's
// shared counters it reads (play/streamfs.js).   node wasm-build/waitoverlay.test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const W = require('../play/waitoverlay.js');
const { decide } = W;
const ok = { online: true, n: 0, sinceMs: 0, retries: 0, readErrors: 0 };

let s = decide(undefined, ok, 0);
assert.equal(s.kind, 'ok');
// A short read is nothing.
s = decide(s, { ...ok, n: 1, sinceMs: 1500 }, 500);
assert.equal(s.kind, 'ok', 'under 3 s: no overlay');
// In flight 3 s: waiting; the retry count is relative to where the wait began.
s = decide(s, { ...ok, n: 1, sinceMs: 3200, retries: 5 }, 1000);
assert.equal(s.kind, 'waiting');
assert.equal(s.retries, 0, 'retries are counted from the start of this wait');
s = decide(s, { ...ok, n: 1, sinceMs: 9000, retries: 7 }, 2000);
assert.deepEqual([s.kind, s.retries, !!s.reload], ['waiting', 2, false]);
// The read finishes: the overlay lingers a second, then goes.
s = decide(s, ok, 2500);
assert.equal(s.kind, 'waiting', 'no flicker');
s = decide(s, ok, 3200);
assert.equal(s.kind, 'ok');
// Offline: said so at once, the reload offered only after a long spell, and it clears on return.
s = decide(s, { ...ok, online: false }, 10000);
assert.deepEqual([s.kind, !!s.reload], ['offline', false]);
s = decide(s, { ...ok, online: false }, 10000 + W.OFFLINE_RELOAD_MS);
assert.deepEqual([s.kind, !!s.reload], ['offline', true]);
s = decide(s, ok, 10000 + W.OFFLINE_RELOAD_MS + 1);
s = decide(s, ok, 10000 + W.OFFLINE_RELOAD_MS + 2000);
assert.equal(s.kind, 'ok');
// A read given up on: failing, with the reload, for a while even after the counter stops moving.
let t = 200000;
s = decide(s, { ...ok, readErrors: 1 }, t);
assert.deepEqual([s.kind, !!s.reload], ['failing', true]);
s = decide(s, { ...ok, readErrors: 1 }, t + 10000);
assert.equal(s.kind, 'failing', 'still shown');
s = decide(s, { ...ok, readErrors: 1 }, t + W.FAIL_SHOW_MS + 1);
s = decide(s, { ...ok, readErrors: 1 }, t + W.FAIL_SHOW_MS + 2500);
assert.equal(s.kind, 'ok', 'and gone after its time');

// The worker side: the counters the page reads exist and are kept.
const src = readFileSync(new URL('../play/streamfs.js', import.meta.url), 'utf8');
assert.ok(src.includes('Atomics.store(ctrl, 2, fg)') && src.includes('Atomics.store(ctrl, 3,'), 'in-flight count and start are published');
assert.ok(src.includes('Atomics.add(ctrl, 4, 1)'), 'failed attempts are counted');
assert.ok(src.includes('new SharedArrayBuffer(24)'), 'room for the counters');
assert.ok(/waiting\(\) \{/.test(src), 'StreamFS.waiting() is the page-facing read');
const html = readFileSync(new URL('../play/index.html', import.meta.url), 'utf8');
assert.ok(html.includes('<script src="waitoverlay.js"></script>'), 'the page loads the overlay');
console.log('waitoverlay: ok');
