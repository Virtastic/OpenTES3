// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-518: the real-fight harness's snapBeside under the WoW model ([limits] clientAuthority).
// The server sends the owner no self samples there, so selfDivergence is never written; the snap
// must not wait on it (15-30 s a snap, s120's A spent its whole budget) and must not report an
// avatar that "did NOT follow". It waits for our own pose at the spot instead.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const LIB = join(ROOT, 'wasm-build', 'mp-scenarios', '_realfight.mjs');
const opts = existsSync(LIB) ? {} : { skip: 'wasm-build/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

/** A fake harness client: `state` is window.omw.state; snapto moves the pose when `lands`. */
function fakeClient(state: Record<string, unknown>, lands: boolean) {
  const cmds: string[] = [];
  const waits: string[] = [];
  const evalIn = (expr: string): unknown => {
    const window = { omw: { state } };
    return new Function('window', `return (${expr});`)(window);
  };
  return {
    cmds, waits,
    async cmd(c: string) {
      cmds.push(c);
      const m = /^snapto:(-?\d+),(-?\d+),(-?\d+)$/.exec(c);
      if (m && lands) state.pose = JSON.stringify({ x: Number(m[1]), y: Number(m[2]), z: Number(m[3]) });
    },
    async eval(expr: string) { return evalIn(expr.replace(/;\s*1\s*$/, '').replace(/;\s*'cleared';?\s*$/, '')); },
    async waitFor(expr: string, _ms: number, label: string) {
      waits.push(label);
      if (!evalIn(expr)) throw new Error(`timeout waiting for ${label}`);
    },
  };
}

test('snapBeside (WoW model): one snap straight in, waits for our pose, never for selfDivergence', opts, async () => {
  const { snapBeside }: Any = await import(LIB);
  const logs: string[] = [];
  const ctx = { log: (l: string) => logs.push(l) };
  // Standing 100 u from the mark: the replay model hopped 400 u out first.
  const c = fakeClient({ clientAuthority: 'true', pose: JSON.stringify({ x: 100, y: 0, z: 0 }) }, true);
  const came = await snapBeside(ctx, c, { x: 0, y: 0, z: 0 }, 0);
  assert.equal(came, true);
  assert.deepEqual(c.cmds, ['snapto:60,0,8'], 'no hop out under the WoW model');
  assert.deepEqual(c.waits, ['the snap landed']);
  assert.equal(logs.length, 0, 'no false "avatar did NOT follow"');
});

test('snapBeside (WoW model): a snap that does not land says so', opts, async () => {
  const { snapBeside }: Any = await import(LIB);
  const logs: string[] = [];
  const c = fakeClient({ clientAuthority: 'true', pose: JSON.stringify({ x: 3000, y: 0, z: 0 }) }, false);
  const came = await snapBeside({ log: (l: string) => logs.push(l) }, c, { x: 0, y: 0, z: 0 }, 0);
  assert.equal(came, false);
  assert.equal(logs.length, 1);
  srcMatch(String(logs[0]), /snap did NOT land: our pose 2940 u from the spot/);
});

test('snapBeside (replay model): still waits on selfDivergence', opts, async () => {
  const { snapBeside }: Any = await import(LIB);
  const logs: string[] = [];
  const state: Record<string, unknown> = { clientAuthority: 'false', pose: JSON.stringify({ x: 2000, y: 0, z: 0 }) };
  const c = fakeClient(state, true);
  const came = await snapBeside({ log: (l: string) => logs.push(l) }, c, { x: 0, y: 0, z: 0 }, 0);
  assert.equal(came, false, 'no self sample arrived in the fake');
  assert.deepEqual(c.waits, ['the avatar came along']);
  srcMatch(String(logs[0]), /avatar did NOT follow/);
});
