// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s184 and s2156 watch Fargoth from Seyda Neen's lighthouse. The gallery is in the cell south of all he walks through, and
// actorProbe lists the actors of the player's own cell: s184 failed on 1152f3dc with "last seen (never)" whatever he did.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCEN = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'wasm-build', 'mp-scenarios');
const LIB = join(SCEN, '_lookout.mjs');
const opts = existsSync(LIB) ? {} : { skip: 'wasm-build is not here (the image build of server/ alone)' };
type At = { x: number; y: number };
type Page = { name: string; eval(e: string): Promise<unknown>; cmd(c: string): Promise<void>; waitFor(): Promise<void> };
type Lib = { LOOKOUT: At; LEGS: [string, At][]; fargothFrom(c: Page): Promise<At | null> };

test('whoever stands on the gallery is one cell from every place he walks to, and is asked by the hook that looks that far', opts, async () => {
  const l = await import(LIB) as Lib;
  const cell = (p: At) => `${Math.floor(p.x / 8192)},${Math.floor(p.y / 8192)}`;
  assert.equal(cell(l.LOOKOUT), '-2,-10');
  for (const [name, p] of l.LEGS) assert.equal(cell(p), '-2,-9', name);
  const src = (id: string) => readFileSync(join(SCEN, id), 'utf8');
  assert.ok(src('s184-fargoth-lookout.mjs').includes('const f = await fargothFrom(a), other = (await probeOf(b)).fargoth;'));
  assert.ok(src('s2156-two-strangers-watch-fargoth.mjs').includes('const f = await fargothFrom(c)'));
  assert.ok(!src('s2156-two-strangers-watch-fargoth.mjs').includes('await probeOf('));
});

test('fargothFrom reads the answer of objpose:, and nothing out of "none"', opts, async () => {
  const l = await import(LIB) as Lib;
  const page = (says: string) => { const cmds: string[] = []; return { cmds, c: { name: 'a', eval: async (e: string) => (e.includes('= null') ? '' : says), cmd: async (c: string) => { cmds.push(c); }, waitFor: async () => {} } }; };
  const seen = page('fargoth|0.0000|0.0000|1.5700|-11468.6|-71511.5|210.0');
  assert.deepEqual(await l.fargothFrom(seen.c), { x: -11468.6, y: -71511.5 });
  assert.deepEqual(seen.cmds, ['objpose:fargoth']);
  for (const s of ['none', 'error']) assert.equal(await l.fargothFrom(page(s).c), null);
});
