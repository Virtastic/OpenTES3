// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-604: the downed scenarios' bToBody (wasm-build/mp-scenarios/_downed.mjs) on a slow client.
// Sweep 4 (2 lanes, clients at 0.25-0.5 fps): s204 and s221 timed out on "B is prompted to revive
// A". snapto is a global event whose teleport lands a frame AFTER the command is read, and face:
// aims from self.position when it is read. With a fixed 1.5 s sleep between them, a 2.5 s frame
// read both together: the face aimed from the pre-snap spot, and a reviver that came from the far
// side of the body arrived facing away from it (downed.lua pickPrompt's facing test failed).
// This replays that with a frame-stepped fake client on a virtual clock.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..', '..');
const LIB = join(ROOT, 'wasm-build', 'mp-scenarios', '_downed.mjs');
const opts = existsSync(LIB) ? {} : { skip: 'wasm-build/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

const FACING_COS = 0.77; // = downed.lua M.FACING_COS
const RANGE = 150;

/** A virtual clock shared by the fake clients and ctx.sleep. */
function clock() {
  const c = { t: 0, tickers: [] as Array<() => void> };
  return {
    now: () => c.t,
    add: (f: () => void) => c.tickers.push(f),
    advance(ms: number) {
      const end = c.t + ms;
      while (c.t < end) { c.t = Math.min(end, c.t + 50); for (const f of c.tickers) f(); }
    },
  };
}

/**
 * A client whose engine runs one frame every `frameMs`. In a frame it reads every queued command
 * in order (as player.lua's harness poll does): snapto queues a teleport that lands NEXT frame
 * (mpSelfSnap -> global teleport), face: aims from the position it has NOW. Then the downed tick
 * picks the prompt like downed.lua (range + facing on the player's yaw).
 */
function slowClient(clk: ReturnType<typeof clock>, frameMs: number, start: { x: number; y: number; z: number }, body: { id: number; x: number; y: number; z: number }) {
  const state: Record<string, unknown> = {};
  let pos = { ...start };
  let yaw = 0;
  let pendingSnap: typeof pos | null = null;
  const queue: string[] = [];
  let nextFrame = frameMs;
  const publish = () => {
    state.pose = JSON.stringify({ ...pos, yaw });
    const dx = body.x - pos.x, dy = body.y - pos.y, dz = body.z - pos.z;
    const h = Math.hypot(dx, dy);
    const facing = h < 40 || (dx * Math.sin(yaw) + dy * Math.cos(yaw)) / h >= FACING_COS;
    const prompt = Math.hypot(dx, dy, dz) <= RANGE && facing ? { id: body.id, name: 'downa' } : null;
    state.downed = JSON.stringify({ on: true, others: [{ id: body.id, x: body.x, y: body.y, z: body.z }], prompt });
  };
  publish();
  clk.add(() => {
    if (clk.now() < nextFrame) return;
    nextFrame += frameMs;
    if (pendingSnap) { pos = pendingSnap; pendingSnap = null; }
    for (const c of queue.splice(0)) {
      let m = /^snapto:(-?\d+),(-?\d+),(-?\d+)$/.exec(c);
      if (m) pendingSnap = { x: Number(m[1]), y: Number(m[2]), z: Number(m[3]) };
      m = /^face:(-?\d+),(-?\d+),(-?\d+)$/.exec(c);
      if (m) yaw = Math.atan2(Number(m[1]) - pos.x, Number(m[2]) - pos.y); // player.lua's face: (atan2(dx, dy))
    }
    publish();
  });
  const evalIn = (expr: string): unknown => new Function('window', `return (${expr});`)({ omw: { state } });
  return {
    name: 'downb',
    state,
    async cmd(c: string) { queue.push(c); },
    async eval(expr: string) { return evalIn(expr); },
    async waitFor(expr: string, ms: number, label: string) {
      const end = clk.now() + ms;
      for (;;) {
        if (evalIn(expr)) return;
        if (clk.now() >= end) throw new Error(`timeout (${ms}ms) waiting for: ${label}`);
        clk.advance(250);
      }
    },
  };
}

function setup(frameMs: number, from: { x: number; y: number; z: number }) {
  const clk = clock();
  const body = { id: 2, x: 1000, y: 2000, z: 100 };
  const a = { async eval() { return JSON.stringify(body); } }; // A's pose = where it lies
  const b = slowClient(clk, frameMs, from, body);
  const ctx = { sleep: async (ms: number) => clk.advance(ms) };
  return { ctx, p: { a, b, idA: body.id } as Any, b };
}

// The pre-OT3-604 bToBody, verbatim in behaviour: snapto, 1.5 s, face, 10 s for the prompt.
async function oldBToBody(ctx: Any, { a, b, idA }: Any) {
  const pa = JSON.parse(await a.eval('window.omw.state.pose||"null"'));
  await b.cmd(`snapto:${Math.round(pa.x + 70)},${Math.round(pa.y)},${Math.round(pa.z + 8)}`);
  await ctx.sleep(1_500);
  await b.cmd(`face:${Math.round(pa.x)},${Math.round(pa.y)},${Math.round(pa.z)}`);
  await b.waitFor(`(function(){var d=JSON.parse(window.omw.state.downed||"{}");return !!(d.prompt&&d.prompt.id===${idA});})()`, 10_000, 'B is prompted to revive A');
}

const WEST = { x: 400, y: 2000, z: 100 }; // s221's C: 600 u west of the body

test('the old bToBody: at 0.4 fps a reviver from the far side faces away and is never prompted (s221, sweep 4)', opts, async () => {
  const { ctx, p } = setup(2_500, WEST);
  await assert.rejects(oldBToBody(ctx, p), /B is prompted to revive A/);
});

test('bToBody waits for the snap, then aims: prompted at 0.4 fps from the far side', opts, async () => {
  const { bToBody } = await import(pathToFileURL(LIB).href);
  const { ctx, p, b } = setup(2_500, WEST);
  await bToBody(ctx, p);
  const d = JSON.parse(String(b.state.downed));
  assert.equal(d.prompt?.id, 2);
});

test('bToBody at 0.25 fps and at full speed, from either side', opts, async () => {
  const { bToBody } = await import(pathToFileURL(LIB).href);
  for (const frameMs of [4_000, 16]) {
    for (const from of [WEST, { x: 1600, y: 2000, z: 100 }, { x: 1000, y: 1400, z: 100 }]) {
      const { ctx, p, b } = setup(frameMs, from);
      await bToBody(ctx, p);
      assert.equal(JSON.parse(String(b.state.downed)).prompt?.id, 2, `frame ${frameMs} ms from ${JSON.stringify(from)}`);
    }
  }
});

test('serverEvents reads one event, with its ts on the clock, and skips lines that are not JSON', opts, async () => {
  const { serverEvents } = await import(pathToFileURL(LIB).href);
  const log = [
    '{"ts":"2026-11-16T08:27:19.639Z","level":"info","event":"downed.revive_start","id":2,"by":3}',
    'not json "event":"downed.revive_start"',
    '{"ts":"2026-11-16T08:27:24.641Z","level":"info","event":"downed.revived","id":2,"by":3,"method":"hold","hp":9}',
    '{"ts":"2026-11-16T08:27:25.000Z","level":"info","event":"downed.revive_start","id":4,"by":3}',
  ].join('\n');
  const ctx = { serverLogTail: () => log };
  const starts = serverEvents(ctx, 'downed.revive_start', 2);
  assert.equal(starts.length, 1);
  assert.equal(starts[0].t, Date.parse('2026-11-16T08:27:19.639Z'));
  assert.equal(serverEvents(ctx, 'downed.revive_start').length, 2);
  assert.equal(serverEvents(ctx, 'downed.revived', 2)[0].method, 'hold');
});
