// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1090: a single-player game went on in a tab nobody looked at: enemies fought a player who was reading
// something in another tab, hunger of the clock and all, and the music played on. The desktop game stands still
// while its window is minimised. Online the world is shared and goes on. Lifts the frame pump out of the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const PAGE = join(process.cwd(), '..', 'play', 'index.html');
const html = existsSync(PAGE) ? readFileSync(PAGE, 'utf8') : '';
const skip = html ? false : 'play/ is not in this build context';

/* eslint-disable @typescript-eslint/no-explicit-any */
function game(mp: boolean, running: number | undefined) {
  const start = html.indexOf('       var scheduled = false');
  const src = html.slice(start, html.indexOf("append('[pump] frame pump started", start));
  let raf: Array<() => void> = [], timers: Array<() => void> = [], pumps = 0, now = 0;
  const msgs: unknown[] = [], vis: Array<() => void> = [];
  const document = { hidden: false, addEventListener: (_t: string, f: () => void) => vis.push(f) };
  const mc = { port1: {} as any, port2: { postMessage: (d: unknown) => msgs.push(d) } };
  const ctx = { state: 'running', suspend() { this.state = 'suspended'; return Promise.resolve(); }, resume() { this.state = 'running'; return Promise.resolve(); } };
  const audio = html.slice(html.indexOf('   function resumeAll(){'), html.indexOf("   ['pointerdown','keydown','touchstart','click','pointerup','keyup']"));
  const window: any = { __omwMPEnabled: mp, __omwAudioCtxs: [ctx] };
  new Function('window', 'audioCtxs', audio)(window, [ctx]);
  const Module: any = { _omw_pump_frame: () => pumps++, __omwRunning: running };
  new Function('document', 'mc', 'Module', 'window', 'requestAnimationFrame', 'setTimeout', 'performance', 'append',
    `var __frames = 0, __accum = 0, __t0 = 0;\n${src}`)(document, mc, Module, window,
    (f: () => void) => raf.push(f), (f: () => void) => timers.push(f), { now: () => now }, () => {});
  const drain = () => { for (let i = 0; msgs.length && i < 100; i++) mc.port1.onmessage({ data: msgs.shift() }); };
  drain();
  return {
    window, ctx, Module,
    /** Frames in `n` refreshes (shown) and `n` timer rounds. */
    frames(n: number) { const was = pumps; for (let i = 0; i < n; i++) { now += 33; const t = timers; timers = []; t.forEach((f) => f()); if (!document.hidden) { const q = raf; raf = []; q.forEach((f) => f()); } drain(); } return pumps - was; },
    hide(on: boolean) { document.hidden = on; vis.forEach((f) => f()); drain(); },
  };
}

test('1090: a single-player game stands still and is silent while its tab is hidden, and goes on after it', { skip }, () => {
  const g = game(false, 1);
  assert.equal(g.frames(10), 10);
  g.hide(true); // one last frame: the engine hears that the window lost the keyboard
  assert.equal(g.frames(200), 0, 'the world went on without the player');
  assert.equal(g.ctx.state, 'suspended', 'the sound went on');
  g.window.__omwResumeAudio(); // the page's own poll in the first minutes
  assert.equal(g.ctx.state, 'suspended', 'the sound came back into the hidden tab');
  g.hide(false);
  assert.equal(g.ctx.state, 'running');
  assert.equal(g.frames(10), 10, 'one frame a refresh after the return');
  for (let i = 0; i < 4; i++) { g.hide(true); g.hide(false); }
  assert.equal(g.frames(10), 10, 'and still one after many');
});

test('1090: online the world goes on, and so does a start in the background', { skip }, () => {
  const mp = game(true, 1);
  mp.hide(true);
  assert.ok(mp.frames(20) >= 20, 'online a hidden tab keeps running');
  assert.equal(mp.ctx.state, 'running');
  for (const r of [undefined, 0]) {
    const g = game(false, r);
    g.hide(true);
    assert.ok(g.frames(20) >= 20, 'the loading of a game does not wait for the player');
    g.Module.__omwRunning = 1;
    g.frames(2);
    assert.equal(g.frames(20), 0, 'the game itself does');
  }
});
