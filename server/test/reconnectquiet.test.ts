// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1034 (maintainer, 2026-12-01): "chat is getting spammed with reconnects or it says it each
// time, don't do that, remove that". A drop used to be announced at once by a chat line, the
// engine HUD's centred notice and the page's loading screen, and its rejoin by "Reconnected." in
// chat and in the social panel's status line. Now the page alone says anything, with ONE screen,
// and only once the redial has taken longer than NET_QUIET_MS (5 s). The client Lua side (no chat
// line from net.lua / global.lua) is pinned by wasm-build/lua-tests/run.lua.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const PAGE = join(import.meta.dirname, '..', '..', 'play', 'index.html');
const skip = !existsSync(PAGE) && 'play/ is absent';

type Shown = { label: string; detail: string };
// The page's own netLostWatch (and its NET_QUIET_MS), run against a clock and a loading screen.
function harness(src: string) {
  const m = src.match(/  var NET_QUIET_MS = [\s\S]*?\n  function netLostWatch\(ns\)\{[\s\S]*?\n  \}\n/);
  assert.ok(m, 'index.html declares NET_QUIET_MS and netLostWatch');
  const shown: Shown[] = [];
  const clock = { now: 0 };
  const window = {
    omw: { state: {} as Record<string, string> },
    __omwLoading: { show: (label: string, detail: string) => { shown.push({ label, detail }); } },
  };
  const Date = { now: () => clock.now };
  const make = new Function('window', 'Date', `var everJoinedOnce = true;\n${m[0]}\n` +
    'return { watch: netLostWatch, quiet: NET_QUIET_MS, setJoinedOnce: function(v){ everJoinedOnce = v; } };');
  const api = make(window, Date) as { watch(ns: string): void; quiet: number; setJoinedOnce(v: boolean): void };
  return { ...api, shown, clock, state: window.omw.state };
}

test('OT3-1034: a drop shows nothing for 5 s, then one screen, and a quick rejoin shows nothing at all', { skip }, () => {
  const h = harness(readFileSync(PAGE, 'utf8'));
  assert.equal(h.quiet, 5000, 'the quiet period is 5 s');
  // A quick drop: Reconnecting -> Connecting -> Authing -> Joined inside 2 s.
  for (const [t, ns] of [[0, 'Joined'], [100, 'Reconnecting'], [900, 'Connecting'], [1500, 'Authing'], [2000, 'Joined']] as const) {
    h.clock.now = t; h.watch(ns);
  }
  assert.equal(h.shown.length, 0, 'a drop that rejoins inside 5 s says nothing');
  // A long one: polled every 150 ms for 12 s.
  for (let t = 10_000; t <= 22_000; t += 150) { h.clock.now = t; h.watch(t < 13_000 ? 'Reconnecting' : 'Connecting'); }
  assert.equal(h.shown.length, 1, 'one screen for one long drop, however long it lasts');
  assert.equal(h.shown[0]!.label, 'Reconnecting');
  h.clock.now = 22_500; h.watch('Joined');
  // The next drop starts its own quiet period.
  h.clock.now = 30_000; h.watch('Reconnecting');
  h.clock.now = 34_000; h.watch('Reconnecting');
  assert.equal(h.shown.length, 1, 'the next drop is quiet again for its first 5 s');
  h.clock.now = 35_000; h.watch('Reconnecting');
  assert.equal(h.shown.length, 2);
});

test('OT3-1034: nothing before the first join, and an announced restart keeps its own screen', { skip }, () => {
  const h = harness(readFileSync(PAGE, 'utf8'));
  h.setJoinedOnce(false);
  for (let t = 0; t <= 20_000; t += 150) { h.clock.now = t; h.watch('Connecting'); }
  assert.equal(h.shown.length, 0, 'the first boot has its own loading screen');
  h.setJoinedOnce(true);
  h.state.serverRestarting = '1';
  for (let t = 30_000; t <= 50_000; t += 150) { h.clock.now = t; h.watch('Reconnecting'); }
  assert.equal(h.shown.length, 0, 'a restart the server announced is not relabelled');
  h.clock.now = 51_000; h.watch('Failed');
  assert.equal(h.shown.length, 0, 'Failed belongs to the error modal');
});

test('OT3-1034: the page says nothing else about a drop or a rejoin', { skip }, () => {
  const src = readFileSync(PAGE, 'utf8');
  srcNoMatch(src, /setStatus\(\s*'Reconnected\.?'\s*\)/, 'no "Reconnected." status line');
  srcNoMatch(src, /__omwLoading\.show\(\s*'Connection lost'/, 'no immediate "Connection lost" screen');
  const shows = [...src.matchAll(/__omwLoading\.show\(\s*'Reconnecting'/g)];
  assert.equal(shows.length, 1, 'the Reconnecting screen has one owner (netLostWatch)');
  const owner = src.slice(src.indexOf('function netLostWatch(ns){'));
  assert.ok(owner.indexOf("__omwLoading.show('Reconnecting'") < owner.indexOf('\n  }\n'), 'and it is inside netLostWatch');
  srcMatch(src, /function noticeWatch\(m\)\{\n    var ns = [^\n]+\n    netLostWatch\(ns\);/, 'the mirror poll drives it');
});
