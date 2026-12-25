// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1410 on 2e333f58 (2026-12-22): "did not hand over 500 gold_001 (1 -> 500)". The gold was right. Two counts were
// asked of one client at once, both answers go into the one state.count, and the scrap metal's 1 was read as the gold.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'wasm-build', 'mp-scenarios', '_journey.mjs');
const skip = existsSync(FILE) ? {} : { skip: 'wasm-build/ is not here' };
type Page = { name: string; eval(js: string): Promise<unknown>; cmd(s: string): Promise<void>; waitFor(js: string): Promise<void> };
const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** A page as the harness sees it: a command is answered a few frames later, in the one count mirror. */
function page(pack: Record<string, number>, fail = ''): Page {
  let count: string | null = null;
  return {
    name: 'p',
    async eval(js) { await nap(1); if (js.includes('count = null')) { count = null; return 'cleared'; } return count; },
    async cmd(s) { const id = s.slice('count:'.length); if (id !== fail) setTimeout(() => { count = String(pack[id] ?? 0); }, 5); },
    async waitFor() { for (let i = 0; i < 40; i++) { if (typeof count === 'string') return; await nap(1); } throw new Error('no answer'); },
  };
}

test('several counts asked of one client at once each get their own answer', skip, async () => {
  const { countOf } = await import(FILE) as { countOf: (c: Page, id: string) => Promise<number> };
  const c = page({ gold_001: 0, ingred_scrap_metal_01: 1, gold_dae: 7 });
  assert.deepEqual(await Promise.all(['gold_001', 'ingred_scrap_metal_01', 'gold_dae'].map((id) => countOf(c, id))), [0, 1, 7]);
});

test('a count that is never answered fails alone, and the next one still works', skip, async () => {
  const { countOf } = await import(FILE) as { countOf: (c: Page, id: string) => Promise<number> };
  const c = page({ b: 2 }, 'a');
  const [a, b] = await Promise.allSettled([countOf(c, 'a'), countOf(c, 'b')]);
  assert.equal(a.status, 'rejected');
  assert.deepEqual(b, { status: 'fulfilled', value: 2 });
});
