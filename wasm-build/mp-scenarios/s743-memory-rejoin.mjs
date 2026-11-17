// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s743 (OT3-642): A TAB THAT CANNOT GROW ITS MEMORY SAYS SO AND REJOINS, INSTEAD OF DYING. The
// client boots with ?memcap (play/index.html omwMemory, a test hook): WebAssembly.Memory.grow
// past that many MB fails on the page's thread exactly as on a machine with no memory left.
//   1. joined, the page measures the heap: window.__omwMem.heapMb > 0, level ok, no growth failed;
//   2. a growth past the cap (asked of the engine's own memory object, the call emscripten makes
//      when the heap must grow) fails with RangeError, is counted (growFailed 1, a "[mem] oom"
//      line), and the next sample puts the page at level critical with the note on screen,
//      carrying a "Rejoin now" button;
//   3. the button rejoins: the page reloads, the client is Joined again as the same character and
//      the new page's heap starts fresh (no failed growth, level ok).
// The engine-abort path ("The game ran out of memory" with a Rejoin button) is executed by
// server/test/clientmemory.test.ts against the page's onAbort; a real engine OOM is left to the
// coordinator's s742 runs on a small budget. No retail data, no peer.
import assert from 'node:assert/strict';

const CAP_MB = 3072; // above anything the demo boot grows to, so only the test's own growth hits it

export default async function run(ctx) {
  const a = await ctx.launchClient('memcap', `&memcap=${CAP_MB}`);
  await a.waitFor('!!(window.__omwMem && window.__omwMem.heapMb > 0)', 30_000, 'the page measures the heap (window.__omwMem)');
  const before = JSON.parse(await a.eval('JSON.stringify(window.__omwMem.report())'));
  const charBefore = await a.eval('String(window.omw.state.characterId||window.omw.state.playerName||"")');
  ctx.log(`1. heap ${before.heapMb} MB, level ${before.level}, cap ${CAP_MB} MB, character ${charBefore}`);
  assert.equal(before.growFailed, 0, 'a growth failed before the test asked for one');
  assert.ok(before.heapMb < CAP_MB, `the heap (${before.heapMb} MB) is already past the cap: raise CAP_MB`);

  // 2. One growth well past the cap, the way emscripten's growMemory asks (pages of 64 KiB; a
  // memory64 heap takes a BigInt).
  const pages = Math.ceil(((CAP_MB - before.heapMb) + 256) * 16);
  const threw = await a.eval(`(function(){ var m = window.Module.wasmMemory;
    try { try { m.grow(${pages}); } catch (e1) { if (e1 instanceof TypeError) m.grow(BigInt(${pages})); else throw e1; } return 'grew'; }
    catch (e) { return String(e && e.name) + ': ' + String(e && e.message); } })()`);
  ctx.log(`2. growth by ${pages} pages: ${threw}`);
  assert.match(String(threw), /^RangeError: .*memcap/, `the growth past the cap did not fail as a full machine's does: ${threw}`);
  await a.eval('window.__omwMem.sample(), 1');
  const after = JSON.parse(await a.eval('JSON.stringify(window.__omwMem.report())'));
  assert.equal(after.growFailed, 1, 'the failed growth was not counted');
  assert.equal(after.level, 'critical', `a failed growth left the page at level ${after.level}`);
  await a.waitFor(`(function(){ var n = document.getElementById('omw-mem-note'); return !!n && n.style.display !== 'none' && /running out of memory/.test(n.textContent); })()`,
    5_000, 'the note says the game is close to running out of memory');
  assert.ok(a.logMatches(/\[mem\] oom /).length > 0 || /\[mem\] oom /.test(await a.eval(`(document.getElementById('log')||{}).textContent||''`)),
    'no "[mem] oom" line (the server would never count it)');

  // 3. The button rejoins.
  await a.eval('window.__omwMemMarker = 1, 1');
  await a.click('[data-t="mem-rejoin"]');
  await a.waitFor('window.__omwMemMarker === undefined && String(window.omw && window.omw.state && window.omw.state.state || "") === "Joined"',
    180_000, 'the Rejoin button brought the client back into the world');
  const fresh = JSON.parse(await a.eval('JSON.stringify(window.__omwMem ? window.__omwMem.report() : null)'));
  const charAfter = await a.eval('String(window.omw.state.characterId||window.omw.state.playerName||"")');
  ctx.log(`3. rejoined as ${charAfter}: heap ${fresh && fresh.heapMb} MB, level ${fresh && fresh.level}`);
  assert.equal(charAfter, charBefore, 'the rejoin came back as another character');
  assert.ok(fresh && fresh.growFailed === 0 && fresh.level === 'ok', `the rejoined page did not start fresh: ${JSON.stringify(fresh)}`);
  ctx.log('PASS: a failed growth was said, counted and offered a rejoin, and the rejoin worked');
}
