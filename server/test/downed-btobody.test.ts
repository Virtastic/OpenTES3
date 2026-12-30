// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-604: the downed scenarios' bToBody (wasm-build/mp-scenarios/_downed.mjs) on a slow client.
// Sweep 4 (2 lanes, clients at 0.25-0.5 fps): s204 and s221 timed out on "B is prompted to revive
// A". snapto is a global event whose teleport lands a frame AFTER the command is read, and face:
// aims from self.position when it is read. With a fixed 1.5 s sleep between them, a 2.5 s frame
// read both together: the face aimed from the pre-snap spot, and a reviver that came from the far
// side of the body arrived facing away from it (downed.lua pickPrompt's facing test failed).
// This replays that with a frame-stepped fake client on a virtual clock.
// Bake-9 sweep (first run of the reworked helper): "p.x-${tx}" with Seyda Neen's negative x made
// "p.x--12211", a SyntaxError on every poll ("EVAL NEVER SUCCEEDED"); the first version of this
// test stood the body at positive coordinates and never saw it. So the body lies in Seyda Neen
// here, every page expression the helper sends is recorded and must evaluate (mirrors set and
// unset), and the page expressions written in the downed scenarios' sources are compiled too.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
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
  const exprs = new Set<string>();
  const evalErrors: string[] = [];
  const evalIn = (expr: string): unknown => { exprs.add(expr); return pageEval(expr, state); };
  return {
    name: 'downb',
    state, exprs, evalErrors,
    tour: false, // the page's first-join card
    async dismissTour() { this.tour = false; },
    async cmd(c: string) { queue.push(c); },
    async eval(expr: string) { return evalIn(expr); },
    // Like the harness's waitFor: an expression that throws reads as "not yet" until the timeout.
    async waitFor(expr: string, ms: number, label: string) {
      const end = clk.now() + ms;
      for (;;) {
        try { if (evalIn(expr)) return; } catch (e) { evalErrors.push(`${expr}: ${e}`); }
        if (clk.now() >= end) throw new Error(`timeout (${ms}ms) waiting for: ${label}`);
        clk.advance(250);
      }
    },
  };
}

/** Evaluate a page expression as the harness does (Runtime.evaluate of the string), on a fake page. */
function pageEval(expr: string, state: Record<string, unknown>): unknown {
  // A DOM element as far as the scenarios read one: s205 reads the hidden bleed timer's aria-label
  // since OT3-296 (f0729bf4) moved the visible countdown into the engine HUD.
  const el = { classList: { contains: () => false }, textContent: '', getAttribute: () => null, hidden: false };
  const document = { getElementById: () => el, querySelector: () => el };
  return new Function('window', 'document', `return (${expr});`)({ omw: { state } }, document);
}

/** Every recorded expression must evaluate without throwing, with the mirrors set and with none. */
function assertEvaluates(b: { exprs: Set<string>; evalErrors: string[]; state: Record<string, unknown> }) {
  assert.deepEqual(b.evalErrors, [], 'no page expression threw while waiting');
  assert.ok(b.exprs.size >= 3, `the helper's expressions were recorded (${b.exprs.size})`);
  for (const expr of b.exprs) {
    for (const st of [b.state, {}]) {
      assert.doesNotThrow(() => pageEval(expr, st), `evaluates (${st === b.state ? 'mirrors set' : 'no mirrors'}): ${expr}`);
    }
  }
}

function setup(frameMs: number, from: { x: number; y: number; z: number }) {
  const clk = clock();
  const body = { id: 2, ...BODY };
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

// The body where the bake-9 run had it: Seyda Neen, negative x and y.
const BODY = { x: -12281, y: -69671, z: 100 };
const WEST = { x: BODY.x - 600, y: BODY.y, z: 100 }; // s221's C: 600 u west of the body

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
  assertEvaluates(b);
  assert.ok([...b.exprs].some((e) => e.includes('-12211') && e.includes('-69671')), 'the wait names the (negative) spot beside the body');
});

test('bToBody at 0.25 fps and at full speed, from either side', opts, async () => {
  const { bToBody } = await import(pathToFileURL(LIB).href);
  for (const frameMs of [4_000, 16]) {
    for (const from of [WEST, { x: BODY.x + 600, y: BODY.y, z: 100 }, { x: BODY.x, y: BODY.y - 600, z: 100 }]) {
      const { ctx, p, b } = setup(frameMs, from);
      await bToBody(ctx, p);
      assert.equal(JSON.parse(String(b.state.downed)).prompt?.id, 2, `frame ${frameMs} ms from ${JSON.stringify(from)}`);
      assertEvaluates(b);
    }
  }
});

// OT3-858 (full sweep on 349d6da7, s221 try 1): by the time C came, A's own pose had moved
// away from where A went down (the dead body moving on A's client): the server's spot
// (-12288,-69632,87), A's pose (-12202,-69677,105). The prompt and the server's range check
// measure from the server's spot, so a snap 70 u past A's pose landed 164 u out: never prompted.
const SLID = { x: BODY.x + 86, y: BODY.y - 45, z: BODY.z + 18 };

test('the pre-OT3-858 snap: 70 u past a slid body pose is out of range of the server spot (s221, 349d6da7)', opts, () => {
  const spot = { x: SLID.x + 70, y: SLID.y, z: SLID.z + 8 };
  assert.ok(Math.hypot(spot.x - BODY.x, spot.y - BODY.y, spot.z - BODY.z) > RANGE);
});

test('bToBody stands beside the server spot (the marker), not A\'s slid pose: prompted', opts, async () => {
  const { bToBody } = await import(pathToFileURL(LIB).href);
  for (const frameMs of [2_500, 16]) {
    for (const from of [WEST, { x: BODY.x + 600, y: BODY.y, z: 100 }]) {
      const clk = clock();
      const body = { id: 2, ...BODY };
      const a = { async eval() { return JSON.stringify(SLID); } }; // A's own pose: slid away
      const b = slowClient(clk, frameMs, from, body);
      await bToBody({ sleep: async (ms: number) => clk.advance(ms) }, { a, b, idA: 2 } as Any);
      assert.equal(JSON.parse(String(b.state.downed)).prompt?.id, 2, `frame ${frameMs} ms from ${JSON.stringify(from)}`);
      const pose = JSON.parse(String(b.state.pose));
      assert.ok(Math.hypot(pose.x - BODY.x, pose.y - BODY.y, pose.z - BODY.z) <= RANGE, 'in range of the server spot');
      assertEvaluates(b);
    }
  }
});

test('bToBody with the body at positive, zero and mixed-sign coordinates: every expression evaluates', opts, async () => {
  const { bToBody } = await import(pathToFileURL(LIB).href);
  for (const at of [{ x: 1000, y: 2000, z: 100 }, { x: -70, y: 0, z: -8 }, { x: 5000, y: -3000, z: -120 }, { x: -0.4, y: 12.5, z: 0 }]) {
    const clk = clock();
    const body = { id: 2, ...at };
    const a = { async eval() { return JSON.stringify(body); } };
    const b = slowClient(clk, 16, { x: at.x - 300, y: at.y + 300, z: at.z }, body);
    await bToBody({ sleep: async (ms: number) => clk.advance(ms) }, { a, b, idA: 2 } as Any);
    assert.equal(JSON.parse(String(b.state.downed)).prompt?.id, 2, `body at ${JSON.stringify(at)}`);
    assertEvaluates(b);
  }
});

// ---- the page expressions written in the scenario sources ---------------------------------
// A scenario cannot run here, but its expression strings can be compiled: every string or
// template literal in the downed scenarios that reads the page (window.omw / document), whether
// passed straight to .waitFor( / .eval( or kept in a const first (bToBody's `there` was), with
// each ${...} replaced by a NEGATIVE number (the case that broke) -- or a string for
// ${JSON.stringify(...)} -- must parse, and must evaluate on a page with no mirrors set and
// with plain ones.

/** String and template literals that read the page, as raw source text. */
function pageLiterals(src: string): Array<{ quote: string; body: string; line: number }> {
  const out: Array<{ quote: string; body: string; line: number }> = [];
  const re = /(?:\(|=>?|,|\breturn)\s*(['"`])/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const quote = m[1]!;
    let i = re.lastIndex, depth = 0;
    for (; i < src.length; i++) {
      const ch = src[i];
      if (ch === '\\') { i++; continue; }
      if (quote === '`' && ch === '$' && src[i + 1] === '{') { depth++; i++; continue; }
      if (depth > 0) { if (ch === '{') depth++; else if (ch === '}') depth--; continue; }
      if (ch === quote) break;
    }
    const body = src.slice(re.lastIndex, i);
    // Only the literal's own text counts: a message that merely quotes an eval in a ${...} is not one.
    const own = quote === '`' ? body.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '') : body;
    if (/window\.omw\b|document\./.test(own)) { out.push({ quote, body, line: src.slice(0, m.index).split('\n').length }); re.lastIndex = i + 1; }
  }
  return out;
}

/** The literal as the page would get it, or null when a ${...} is not a plain value. */
function concretize(lit: { quote: string; body: string }): string | null {
  let body = lit.body;
  if (lit.quote === '`') {
    let skip = false;
    body = body.replace(/\$\{((?:[^{}]|\{[^{}]*\})*)\}/g, (_all, inner: string) => {
      if (/^\s*JSON\.stringify\(/.test(inner)) return '"x"';
      if (/^[\w.\s*+-]+$/.test(inner)) return '-7';
      skip = true; // another expression's text (bSees(id), a nested template): not a value
      return '0';
    });
    if (skip) return null;
  }
  // Unescape the source literal into the string the page receives.
  return new Function(`return ${lit.quote}${body.replace(/\$\{/g, '\\${')}${lit.quote};`)() as string;
}

test('the downed scenarios: every page expression in the sources parses and evaluates (negative values substituted)', opts, () => {
  const dir = join(ROOT, 'wasm-build', 'mp-scenarios');
  const files = ['_downed.mjs', 's204-downed-revive.mjs', 's205-downed-bleedout.mjs', 's221-downed-reviver-leaves.mjs',
    's312-downed-drop-resume.mjs', 's451-first-outdoor-death-friend-sees.mjs'];
  const mirrors = { pose: JSON.stringify({ x: -12211, y: -69671, z: 108, yaw: 0 }), downed: JSON.stringify({ on: true, others: [] }), puppets: '{}', hp: '10' };
  let checked = 0;
  for (const f of files) {
    const src = readFileSync(join(dir, f), 'utf8');
    for (const lit of pageLiterals(src)) {
      const expr = concretize(lit);
      if (expr === null) continue;
      const where = `${f}:${lit.line}: ${expr}`;
      assert.doesNotThrow(() => new Function('window', 'document', `return (${expr});`), `parses: ${where}`);
      for (const st of [{}, mirrors]) assert.doesNotThrow(() => pageEval(expr, st), `evaluates: ${where}`);
      checked++;
    }
  }
  assert.ok(checked >= 40, `the scan found the scenarios' expressions (${checked})`);
  assert.ok(pageLiterals(readFileSync(join(dir, '_downed.mjs'), 'utf8')).some((l) => l.body.includes('Math.hypot(p.x-')), "bToBody's own wait is among them");
});

test('the source scan catches the bake-9 fault ("p.x-${tx}" with a negative value)', opts, () => {
  const bad = 'const there = `(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-${tx},p.y-${ty})<40;})()`;\nawait b.waitFor(there, 1, "x");';
  const [lit] = pageLiterals(bad);
  const expr = concretize(lit!)!;
  assert.throws(() => new Function('window', `return (${expr});`), SyntaxError);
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

// OT3-3455 (s873 on 65b8c54f, 24 December): B stood at the body, prompted, and held Space for 15 s; no hold began. The
// first-join card was still open on B's page, its x had the focus, and the page keeps the Space that presses its button.
const PAGE = join(ROOT, 'play', 'index.html');
test('a Space held at the body reaches the game: the first-join card is closed first', existsSync(LIB) && existsSync(PAGE) ? {} : { skip: 'play/ or wasm-build/ is not part of the server image' }, async () => {
  const html = readFileSync(PAGE, 'utf8');
  const block = html.slice(html.indexOf('/*OWNBUTTON*/'), html.indexOf('/*END OWNBUTTON*/'));
  const own = new Function(`${block}; return omwOwnButton;`)() as (e: unknown) => boolean;
  const x = { id: 'omw-tour-x', closest: (s: string) => (s === 'button' ? x : s.includes('#omw-tour') ? {} : null) } as Any;
  const space = (b: { tour: boolean }) => (own({ key: ' ', target: b.tour ? x : { closest: () => null } }) ? 'the page' : 'the game');
  const { bToBody } = await import(pathToFileURL(LIB).href);
  const { ctx, p, b } = setup(16, WEST);
  b.tour = true;
  assert.equal(space(b), 'the page', 'while the card is up its button has the key');
  await bToBody(ctx, p);
  assert.equal(space(b), 'the game');
  assert.match(await (await import(pathToFileURL(LIB).href)).reviverState(b), /focus=/, 'and a hold that fails says what had the keyboard');
});
