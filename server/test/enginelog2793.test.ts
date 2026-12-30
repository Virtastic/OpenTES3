// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2793: in the browser the engine's openmw.log is a file in the tab's memory, in the folder that is stored on the
// device. It grew for as long as the tab was open, and every 15 s the whole of it was written to the browser's store again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { srcMatch, srcNoMatch } from './srcassert';

const engine = new URL('../../openmw/components/debug/debugging.cpp', import.meta.url);
const index = new URL('../../play/index.html', import.meta.url);

/** The source as one compiler reads it: only #if lines that name __EMSCRIPTEN__ are answered. */
function asFor(src: string, web: boolean): string {
  const out: string[] = [], on: (boolean | null)[] = []; // null: a question of something else, both sides are kept
  for (const line of src.split('\n')) {
    const m = /^\s*#\s*(ifdef|ifndef|if|else|elif|endif)\b\s*(\w*)/.exec(line);
    if (!m) { if (on.every((v) => v !== false)) out.push(line); continue; }
    if (m[1] === 'endif') on.pop();
    else if (m[1] === 'else') { const v = on.pop() ?? null; on.push(v === null ? null : !v); }
    else if (m[1] !== 'elif') on.push(m[2] === '__EMSCRIPTEN__' ? (m[1] === 'ifdef') === web : null);
  }
  return out.join('\n');
}

test('2793: the engine opens its log file, except in the browser', existsSync(engine) ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const src = readFileSync(engine, 'utf8');
  srcMatch(asFor(src, false), /logfile\.open\(/);
  srcNoMatch(asFor(src, true), /logfile\.open\(/);
  srcMatch(asFor(src, true), /standardOut\.open\(/); // the console keeps every line
});

test('2793: the log an older version left in the store goes at the next start, and nothing else', existsSync(index) ? {} : { skip: 'play/ is not part of the server image' }, () => {
  const html = readFileSync(index, 'utf8'), at = html.indexOf('/*OLDLOG*/'), end = html.indexOf('/*END OLDLOG*/');
  assert.ok(at > 0 && end > at, 'index.html has the block');
  const dir = '/omwsp/mw/config/openmw/', files = new Set([dir + 'openmw.log', dir + 'settings.cfg', '/omwsp/mw/saves/hero/Quicksave.omwsave']);
  const run = (): string[] => {
    const said: string[] = [];
    vm.runInNewContext(html.slice(at, end), {
      __userRoot: '/omwsp/mw', append: (t: string) => said.push(t),
      FS: { analyzePath: (p: string) => ({ exists: files.has(p) }), unlink: (p: string) => { if (!files.delete(p)) throw new Error('ENOENT'); } },
    });
    return said;
  };
  assert.deepEqual(run(), []);
  assert.deepEqual([...files], [dir + 'settings.cfg', '/omwsp/mw/saves/hero/Quicksave.omwsave']);
  assert.deepEqual(run(), [], 'without a log it says nothing');
  assert.ok(html.indexOf('/*OLDLOG*/') > html.indexOf('__loadUserStore(__userRoot'), 'after the store has been read');
});
