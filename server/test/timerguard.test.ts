// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 568: one throw in any timer of the server ended the world for everybody (706 guarded one of them).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { beat, guarded, guardedTimeout, guardTuning } from '../src/core/beat';
import { PlayerStore } from '../src/persist/playerstore';
import { tmpDataDir } from './helpers';

const SRC = join(import.meta.dirname, '..', 'src');
const RAW = new Set(['setInterval', 'setTimeout', 'setImmediate', 'queueMicrotask']);
const GUARDS = new Set(['guarded', 'beat', 'guardedInterval', 'guardedTimeout', 'guardedImmediate', 'guardedMicrotask']);

/** The timers of a source file that could end the process: a raw one whose callback is more than a promise's own
 *  resolve, an abort or an exit; and, under a guard, a promise nobody looks at. */
function unguarded(name: string, text: string): string[] {
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
  const out: string[] = [];
  const at = (n: ts.Node, why: string): void => { out.push(`${name}:${file.getLineAndCharacterOfPosition(n.getStart()).line + 1} ${why}`); };
  /** Is `id` a parameter of the executor of a `new Promise(...)` around `n`? */
  const settles = (id: string, n: ts.Node): boolean => {
    for (let p: ts.Node | undefined = n.parent; p; p = p.parent) {
      if ((ts.isArrowFunction(p) || ts.isFunctionExpression(p)) && ts.isNewExpression(p.parent) && p.parent.expression.getText() === 'Promise'
        && p.parameters.some((x) => x.name.getText() === id)) return true;
    }
    return false;
  };
  const harmless = (cb: ts.Expression | undefined, call: ts.Node): boolean => {
    if (!cb) return false;
    if (ts.isIdentifier(cb)) return settles(cb.text, call);
    if (!ts.isArrowFunction(cb) || !ts.isCallExpression(cb.body)) return false;
    const callee = cb.body.expression;
    if (ts.isIdentifier(callee)) return settles(callee.text, call);
    return /\.abort$|^process\.exit$/.test(callee.getText());
  };
  const walk = (n: ts.Node, inGuard: boolean): void => {
    let guard = inGuard;
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
      if (RAW.has(n.expression.text) && !harmless(n.arguments[0], n)) at(n, `${n.expression.text}: use ${n.expression.text.replace(/^set|^queue/, 'guarded')} (core/beat.ts)`);
      if (GUARDS.has(n.expression.text)) guard = true;
    }
    if (inGuard && ts.isVoidExpression(n) && !/\.catch\(|checkpointSoon|^void \d/.test(n.getText())) at(n, 'a rejection of this promise escapes the guard: return it');
    ts.forEachChild(n, (c) => walk(c, guard));
  };
  walk(file, false);
  return out;
}

test('finding 568: no timer of the server is without the guard', () => {
  const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts') && relative('core/beat.ts', f) !== '');
  assert.ok(files.length > 150, `the sources are read (${files.length})`);
  // main.ts: the last save's own deadline.
  const all = files.flatMap((f) => unguarded(f, readFileSync(join(SRC, f), 'utf8')));
  // persist/celltext.ts: one that ends a test run on purpose (OT3-3142: a kept text that is not the room's). No server runs it.
  const inTests = (l: string): boolean => l.replace(/\\/g, '/').startsWith('persist/celltext.ts:');
  const text = readFileSync(join(SRC, 'persist', 'celltext.ts'), 'utf8');
  assert.equal(all.filter(inTests).length, 1, 'one there, and no more');
  assert.match(text, /const TEST = process\.env\.NODE_TEST_CONTEXT !== undefined;/);
  assert.match(text, /textSeam = \{[^}]*check: TEST \}/);
  assert.equal(text.match(/this\.check\(/g)?.length, 1);
  assert.match(text, /if \(textSeam\.check\) this\.check\(/);
  const bad = all.filter((l) => !l.startsWith('main.ts:') && !inTests(l));
  assert.deepEqual(bad.slice(0, 10), [], `${bad.length} unguarded`);
});

test('finding 568: the reader sees the ones that matter', () => {
  const seen = (t: string): number => unguarded('x.ts', t).length;
  assert.equal(seen('setInterval(() => sweep(), 5);'), 1);
  assert.equal(seen('setTimeout(sweep, 5);'), 1);
  assert.equal(seen('setTimeout(() => { p.go(); }, 5);'), 1);
  assert.equal(seen("guardedInterval('x', () => { void flush(); }, 5);"), 1);
  assert.equal(seen("guardedInterval('x', () => flush(), 5);"), 0);
  assert.equal(seen('await new Promise((r) => setTimeout(r, 5));'), 0);
  assert.equal(seen('const t = setTimeout(() => ctl.abort(), 5);'), 0);
});

/** The clock of the guards, and what they log. */
function rig(t: test.TestContext, at = 0): { clock: { at: number }; lines: string[] } {
  const clock = { at }, lines: string[] = [];
  const now = guardTuning.now, write = process.stdout.write.bind(process.stdout);
  guardTuning.now = () => clock.at;
  process.stdout.write = ((s: string | Uint8Array, ...rest: unknown[]) => { lines.push(String(s)); return (write as (...a: unknown[]) => boolean)(s, ...rest); }) as typeof process.stdout.write;
  t.after(() => { guardTuning.now = now; process.stdout.write = write; });
  return { clock, lines };
}

test('finding 568: a throw, and a rejection, are said once a minute and end nothing', async (t) => {
  const { clock, lines } = rig(t, 1e9);
  const uncaught: unknown[] = [];
  const on = (e: unknown): void => { uncaught.push(e); };
  process.on('uncaughtException', on); process.on('unhandledRejection', on);
  t.after(() => { process.off('uncaughtException', on); process.off('unhandledRejection', on); });
  const sync = guarded('t568_sync', () => { throw new Error('a row nobody expected'); });
  const later = guarded('t568_async', async () => { throw new Error('a file nobody expected'); });
  guardedTimeout('t568_timer', () => { throw new Error('once'); }, 1);
  for (let i = 0; i < 5; i++) { sync(); later(); }
  await new Promise((r) => setTimeout(r, 50));
  const said = (step: string): number => lines.filter((l) => l.includes('server.beat_failed') && l.includes(`"step":"${step}"`)).length;
  assert.deepEqual([said('t568_sync'), said('t568_async'), said('t568_timer')], [1, 1, 1]);
  clock.at += 61_000; sync();
  assert.equal(said('t568_sync'), 2);
  assert.deepEqual(uncaught, []);
});

test('finding 568: a pass the world stands still without is let through after half a minute of failing, never in a young process', (t) => {
  const { clock } = rig(t, 1e9);
  let broken = true, others = 0;
  const run = guarded('t568_outer', beat({ t568_vital: () => { if (broken) throw new Error('stuck'); }, t568_other: () => { others++; } }, ['t568_vital']));
  run(); clock.at += 20_000; run();
  broken = false; run(); broken = true; // it recovered: the count starts again
  clock.at += 20_000; run(); clock.at += 29_000; run();
  clock.at += 2_000;
  assert.throws(run, /t568_vital: Error: stuck/);
  assert.equal(others, 6, 'the other passes run each time');
  clock.at = 100_000;
  const young = guarded('t568_young', () => { throw new Error('stuck'); }, true);
  young(); clock.at += 60_000; young();
});

test('finding 568: one character that cannot be written keeps nobody else\'s from the disk, and is tried again', async (t) => {
  const dir = tmpDataDir();
  const store = new PlayerStore(dir);
  t.after(() => store.close());
  const ids = ['c-1', 'c-2', 'c-3'];
  for (const id of ids) { await store.get(id); store.update(id, (d) => { d.bounty = 5; }, 'debounced'); }
  const bad = store.getCached('c-2') as unknown as { toxic?: unknown };
  bad.toxic = 10n; // JSON has no BigInt
  const { lines } = rig(t);
  const onDisk = (): string[] => (store.database.prepare('SELECT key FROM players ORDER BY key').all() as { key: string }[]).map((r) => r.key).filter((k) => ids.includes(k));
  await store.flushAll();
  assert.deepEqual(onDisk(), ['c-1', 'c-3']);
  await store.flushKey('c-2'); // its own save neither throws nor forgets it
  assert.equal(store.unsaved('c-2'), true);
  assert.equal(lines.filter((l) => l.includes('players.doc_unsavable')).length, 1);
  // Together means together: neither side of a trade is written, and neither is forgotten.
  store.update('c-1', (d) => { d.bounty = 6; }, 'debounced');
  assert.throws(() => store.commitKeys(['c-1', 'c-2']));
  assert.deepEqual([store.unsaved('c-1'), store.unsaved('c-2')], [true, true]);
  delete bad.toxic;
  await store.flushAll();
  assert.deepEqual(onDisk(), ids);
});
