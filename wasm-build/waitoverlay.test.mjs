// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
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
assert.ok(src.includes('ctrlBuf = new SharedArrayBuffer(64)'), 'room for the counters (ctrl[0..6]: OT3-683 added the ack and the given-up generation)');
assert.ok(/waiting\(\) \{/.test(src), 'StreamFS.waiting() is the page-facing read');
const html = readFileSync(new URL('../play/index.html', import.meta.url), 'utf8');
assert.ok(html.includes('<script src="waitoverlay.js"></script>'), 'the page loads the overlay');
console.log('waitoverlay: ok');

// THE BLIND NOTICE (the main thread is blocked on a read, so no timer runs): a compositor
// animation that fades in after STALL_MS unless a drawn frame starts it over first.
{
  const frames = [];
  const loading = { classList: { contains: (c) => c === 'hide' && loading.hidden }, style: {}, hidden: false };
  const made = [];
  const doc = {
    visibilityState: 'visible',
    body: { appendChild: (e) => made.push(e) },
    getElementById: (id) => (id === 'loading' ? loading : null),
    createElement: () => {
      const e = { style: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
      e.animate = (keys, opts) => {
        e.anim = { keys, opts, currentTime: 999, playState: 'running', plays: 0,
          play() { this.playState = 'running'; this.plays++; }, pause() { this.playState = 'paused'; } };
        return e.anim;
      };
      return e;
    },
  };
  const st = W.installStall(doc, (f) => frames.push(f));
  assert.ok(st && made[0] === st.el && st.el.id === 'omw-stall', 'the notice is in the page from the start');
  assert.equal(st.el.textContent, W.STALL_TEXT);
  assert.match(st.el.style.cssText, /opacity:0/, 'invisible until the animation says otherwise');
  assert.deepEqual(st.anim.keys, [{ opacity: 0 }, { opacity: 1 }], 'an opacity animation: the compositor runs it without the main thread');
  // Finding 1329: started over every STALL_RESET_MS at most, so the delay is longer by as much: never before STALL_MS.
  assert.equal(st.anim.opts.delay, W.STALL_MS + W.STALL_RESET_MS);
  assert.ok(W.STALL_RESET_MS >= 100 && W.STALL_RESET_MS <= 250, 'often enough to come at its time');
  let t = 0, starts = 0;
  const drawn = (ms) => { t += ms; frames.shift()(t); };
  assert.equal(st.anim.opts.fill, 'both', 'held at 0 through the delay, at 1 after it');
  // Under the boot's own loading screen: paused at 0, every frame.
  drawn(1000);
  assert.deepEqual([st.anim.playState, st.anim.currentTime], ['paused', 0]);
  // In the game: each drawn frame starts it over (currentTime 0, running) -- only a frame that
  // never comes lets it reach the delay.
  loading.hidden = true;
  drawn(16); // armed by the first frame after the loading screen, not up to 200 ms later
  assert.deepEqual([st.anim.playState, st.anim.currentTime], ['running', 0]);
  st.anim.currentTime = 1700; // the compositor's clock moved on during one long frame
  drawn(1700);
  assert.equal(st.anim.currentTime, 0, 'the next frame resets it');
  let clock = 0;
  Object.defineProperty(st.anim, 'currentTime', { get: () => clock, set: (v) => { clock = v; starts++; } });
  for (let i = 0; i < 60; i++) drawn(1000 / 60);
  assert.ok(starts >= 4 && starts <= 6, `a second of drawn frames starts it over about five times, not sixty (${starts})`);
  assert.equal(frames.length, 1, 'and asks for the next frame');
  // A hidden tab draws nothing: paused, so it is not shown on return before the first frame.
  doc.visibilityState = 'hidden';
  drawn(1000);
  assert.deepEqual([st.anim.playState, st.anim.currentTime], ['paused', 0]);
  assert.equal(W.stallArmed({ visibilityState: 'visible', getElementById: () => null }), true, 'no #loading at all: armed');
  // Wired: install() builds it once (the page's own script, not a test seam).
  const src = readFileSync(new URL('../play/waitoverlay.js', import.meta.url), 'utf8');
  assert.ok(/installStall\(document, g\.requestAnimationFrame/.test(src), 'install() starts the blind notice on the page');
}
console.log('waitoverlay: blind notice ok');
