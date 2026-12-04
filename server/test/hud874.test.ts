// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-296: s874 failed on 644b6c49 on three expectations of its own, not the HUD (the PNGs and the
// mirrors show each piece drew what it should):
//   healthy: A's frame drew "s874b-..." as its second line; the scenario matched /^s874b/im
//            against the mirror lines joined by ' | ' (no newline, so ^ was only the first line).
//   holding: reviveui wrapped "291 s until you bleed out (paused while you" | "are being revived)"
//            (a line wider than its 420 panel), so the one-line regex never met it.
//   giveup:  the shot's during() was an async function returning the key-hold promise, which
//            shot() awaited (the async return adopts it) -- the shot and the read came after the
//            key-up, so no bar and hud_giveup "off" (the page HAD sent on, then off).
// This runs s874's own matcher and give-up hold without a browser.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const ROOT = join(import.meta.dirname, '..', '..');
const SCEN = join(ROOT, 'wasm-build', 'mp-scenarios', 's874-hud-look-ab.mjs');
const REVIVEUI = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'reviveui.lua');
const INDEX = join(ROOT, 'play', 'index.html');
const opts = [SCEN, REVIVEUI, INDEX].every(existsSync) ? {} : { skip: 'wasm-build/, openmw/ or play/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

// The mirrors s874 read on 644b6c49 (fixes-644b6c49.out).
const HEALTHY_A = ['In your story', 's874b-mx0kvcf5', '-2,-9', 's874c-mx0kvcf5', '-2,-9'];
const HOLDING_C = ['You are down', '291 s until you bleed out (paused while you', 'are being revived)', 's874b-mx0kvcf5 is reviving you',
  'Up in 25 s', 'Press H to call for help', 'Hold G to give up'];
const FRAME_STORY_ONLY = ["In s874b-mx0kvcf5's story", 's874a-mx0kvcf5', '-2,-9'];

// drawsExpr runs in the page: evaluate it against a fake window, as the browser would.
function inPage(expr: string, state: Record<string, unknown>): boolean {
  return vm.runInNewContext(expr, { window: { omw: { state } }, JSON }) === true;
}
const src = (re: string): RegExp => vm.runInNewContext(re) as RegExp;

test('s874 finds B as a row of the healthy frame, and C\'s wrapped paused line', opts, async () => {
  const { drawnMatches, drawsExpr, HEALTHY_PARTY, HOLDING_REVIVE }: Any = await import(SCEN);
  const party = { hudPartyDrawn: JSON.stringify(HEALTHY_A) };
  const revive = { hudReviveDrawn: JSON.stringify(HOLDING_C) };
  for (const re of HEALTHY_PARTY) assert.ok(inPage(drawsExpr('party', re), party), `healthy: ${re}`);
  for (const re of HOLDING_REVIVE) assert.ok(inPage(drawsExpr('revive', re), revive), `holding: ${re}`);
  // The old matcher: one ' | ' join and the regexes the run failed on.
  const old = (lines: string[], re: string) => lines.join(' | ').search(src(re)) >= 0;
  assert.equal(old(HEALTHY_A, '/^s874b/im'), false, 'the 644b6c49 miss');
  assert.equal(old(HOLDING_C, '/paused while you are being revived/'), false, 'the 644b6c49 miss');
  // A row, not any mention: "In s874b's story" (A follows B) is not B's row.
  assert.equal(drawnMatches(FRAME_STORY_ONLY, src(HEALTHY_PARTY[0])), false);
  assert.equal(drawnMatches([], src(HEALTHY_PARTY[0])), false);
  assert.equal(drawnMatches(null, src(HEALTHY_PARTY[0])), false);
});

test('s874 expects what the HUD draws: the paused line, the frame rows', opts, () => {
  // The texts the wrapped regexes stand for are the HUD's own strings.
  const strings = readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'strings.lua'), 'utf8');
  srcMatch(strings, /\["cl\.hud\.down\.bleed_paused"\] = "[^"]*\(paused while you are being revived\)"/);
  srcMatch(strings, /\["cl\.hud\.down\.reviving_you"\] = "[^"]*is reviving you"/);
  // reviveui wraps a line wider than the panel onto more lines (so a match must allow the wrap).
  srcMatch(readFileSync(REVIVEUI, 'utf8'), /local wrap = require\('scripts\.mp\.partyui'\)\.wrap/);
  // The page still tells the engine when the give-up hold starts and stops.
  const html = readFileSync(INDEX, 'utf8');
  srcMatch(html, /function dnGiveSend\(on\)\{ if \(on !== !!dn\.giveSent\)\{ dn\.giveSent = on; cmd\('hud:giveup:' \+ \(on \? 'on' : 'off'\)\); \} \}/);
  srcMatch(html, /dnGiveSend\(!!dn\.give\.at && !dn\.give\.fired\)/);
});

test('s874 takes the give-up shot while G is still down', opts, async () => {
  const { giveUpHold }: Any = await import(SCEN);
  const HOLD = 400;
  const state: Record<string, string> = {};
  let released = false;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  // A page that says hud_giveup on 50 ms after the key goes down and off at the key-up.
  const c = {
    name: 'c',
    keyHold: async (_def: unknown, ms: number) => {
      setTimeout(() => { state.hud_giveup = 'on'; }, 50);
      await sleep(ms);
      state.hud_giveup = 'off'; released = true;
    },
    waitFor: async (expr: string, ms: number) => {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(10)) if (inPage(expr, state)) return;
      throw new Error(`timeout ${expr}`);
    },
  };
  const held = await giveUpHold({ sleep }, c, HOLD);
  assert.equal(released, false, 'giveUpHold resolved after the key-up: the shot would miss the hold');
  assert.equal(held.on, true);
  assert.equal(state.hud_giveup, 'on', 'the shot and the read land mid-hold');
  assert.ok(held.atMs >= HOLD / 2 - 5 && held.atMs < HOLD, `at ${held.atMs} ms of ${HOLD}`);
  await held.done;
  assert.equal(released, true);
  // A page that never says on: reported, still before the key-up.
  released = false; delete state.hud_giveup;
  const quiet = { ...c, keyHold: async (_d: unknown, ms: number) => { await sleep(ms); released = true; } };
  const h2 = await giveUpHold({ sleep }, quiet, HOLD);
  assert.equal(h2.on, false);
  assert.equal(released, false);
  await h2.done;
});
