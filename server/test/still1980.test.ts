// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1980: A STOP OF SECONDS THAT NOTHING NAMED. Live, 38 of 125 stops of 1 s or more had no file, no shader and no memory beside
// them. The page's recorder (index.html HELD) on a simulated clock, and that the page feeds it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { srcMatch } from './srcassert';

const PAGE = join(import.meta.dirname, '..', '..', 'play', 'index.html');
const skip = existsSync(PAGE) ? false : 'play/ is not in this build context';
type Any = any;

function game() {
  const src = /\/\*HELD\*\/([\s\S]*?)\/\*HELDEND\*\//.exec(readFileSync(PAGE, 'utf8'));
  assert.ok(src, 'the HELD block is gone');
  let now = 1000, last = 1000;
  const g: Any = { ui: undefined, focus: true, worker: 0 };
  const H = vm.runInNewContext(`${src[1]!}\nomwHeld`)(() => now, () => g.ui, () => g.focus, () => { const w = g.worker; g.worker = 0; return w; });
  // One turn of the browser: the picture, then the engine's frame; the 100 ms timer comes round when it can.
  let beat = 1000;
  const turn = (engine = 5, idle = 11) => { H.picture(now - last); last = now; now += engine; H.engine(engine); now += idle; if (now - beat >= 100) { beat = now; H.beat(); } };
  const play = (n = 30) => { for (let i = 0; i < n; i++) turn(); };
  // The page is free and the browser draws nothing.
  const undrawn = (ms: number) => { for (let i = 0; i < ms / 100; i++) { now += 100; beat = now; H.beat(); } };
  // The tab was hidden and is seen again: the page counts from the next picture.
  const shown = () => { H.drop(); last = now; };
  H.beat(); play();
  return { g, H, turn, play, undrawn, shown, take: () => String(H.take()) };
}

test('1980: a stop inside the engine is told as the engine\'s, with the window it opened', { skip }, () => {
  const p = game();
  p.H.input('key', 'Escape');
  p.turn(4800); p.g.ui = 'Interface'; p.play();
  assert.match(p.take(), /^ still=48\d\d\/eng:4800,timer:48\d\d,ui=none>Interface,focus=1>1,in=Escape:\d+$/);
  p.play();
  assert.equal(p.take(), '', 'told once');
});

test('1980: a page held by something else is not put down to the engine, and Chromium\'s word for it is kept', { skip }, () => {
  const p = game();
  p.turn(5, 4100); p.g.focus = false; p.play();
  p.H.entry({ duration: 4100, scripts: [{ duration: 3, invokerType: 'event-listener', sourceFunctionName: 'x' },
    { duration: 4050, invokerType: 'event-listener', sourceFunctionName: 'guard', sourceURL: 'https://play.example/a?b', pauseDuration: 4000 }] });
  const s = p.take();
  assert.match(s, /still=41\d\d\/eng:5,timer:41\d\d,ui=none>none,focus=1>0,by=event-listener:guard:4050,pause:4000$/);
  assert.doesNotMatch(s, /play\.example/);
});

test('1980: a browser that draws nothing while the page is free is told apart', { skip }, () => {
  const p = game();
  p.undrawn(3000); p.play();
  assert.match(p.take(), /still=30\d\d\/eng:5,timer:1\d\d,/);
});

test('1980: a computer that slept is told apart by the file worker, whose clock stood as well', { skip }, () => {
  const p = game();
  p.turn(5, 4000); p.g.worker = 4100; p.play();
  assert.match(p.take(), /timer:40\d\d,worker:4100,ui=/);
  p.turn(5, 4000); p.g.worker = 260; p.play();
  assert.match(p.take(), /timer:40\d\d,worker:260,ui=/);
});

test('1980: short gaps say nothing, a hidden tab is no stop, and a typed letter is never told', { skip }, () => {
  const p = game();
  p.turn(700); p.play();
  assert.equal(p.take(), '');
  p.turn(9000); p.H.picture(9000); p.shown(); p.play();
  assert.equal(p.take(), '');
  p.H.input('key', 'KeyQ'); p.turn(1500); p.play();
  const s = p.take();
  assert.match(s, /in=key:\d+/); assert.doesNotMatch(s, /KeyQ/);
  p.H.entry({ duration: 2000, scripts: [{ duration: 1900, invokerType: 'user-callback', sourceFunctionName: 'spy', sourceURL: 'chrome-extension://abc/x.js' }] });
  p.turn(1200); p.play();
  assert.match(p.take(), /by=user-callback:extension:1900/);
});

test('1980: the longest honest wait for the graphics card is told from 2 s on', { skip }, () => {
  const p = game();
  p.H.gpu(1); assert.equal(p.take(), '');
  p.H.gpu(3); p.H.gpu(7); p.H.gpu(0); assert.equal(p.take(), ' gpuWait=7');
});

test('1980: the page feeds the recorder and sends it', { skip }, () => {
  const html = readFileSync(PAGE, 'utf8');
  for (const re of [/worstGap = g; held\.picture\(g\)/, /setInterval\(held\.beat, 100\)/, /\+ held\.take\(\)/, /__omwHeld\.engine\(b - a\)/,
    /__omwHeld\.gpu\(stuckFor\)/, /lastFrame = 0; held\.drop\(\)/, /observe\(\{ type: 'long-animation-frame' \}\)/]) srcMatch(html, re);
});

test('1980: the line says how much memory the browser gives the computer', { skip: !existsSync(PAGE) }, () => {
  const line = readFileSync(PAGE, 'utf8').split('\n').find((l) => l.includes("' cores=' + ((window.__omwTier")) ?? '';
  const expr = /' memGb=' \+ \(.*?\|\| '-'\)/.exec(line)?.[0] ?? '';
  const say = (tier: unknown) => new Function('window', `return ${expr || "'nothing'"};`)({ __omwTier: tier });
  assert.equal(say({ deviceMemory: 8 }), ' memGb=8');
  assert.equal(say({ deviceMemory: null }), ' memGb=-'); // Firefox and Safari do not say
  assert.equal(say(undefined), ' memGb=-');
});
