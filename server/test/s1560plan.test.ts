// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1631: s1560's POWER must be a real greater power (SPEL type 5) and BOUND a castable spell
// (type 0). It used Wombburn, the Atronach's ABILITY (type 1): it cannot be selected, so the spell
// stance never came up and proof run 4af9ae17 failed both tries at 41 s. Read from Morrowind.esm;
// skipped without the retail ESM or the wasm-build tree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error -- plain .mjs tool without types
import { readRecords, sub } from '../tools/esm-reader.mjs';

const ROOT = join(process.cwd(), '..');
const FILE = join(ROOT, 'wasm-build', 'mp-scenarios', 's1560-relog-keeps-power-and-bound-swap.mjs');
const ESM = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].filter((d): d is string => !!d)
  .map((d) => join(d, 'Morrowind.esm')).find((f) => existsSync(f));
const skip = existsSync(FILE) && ESM ? false : 'needs wasm-build/ and the retail Morrowind.esm';

type Rec = { type: string; subs: [string, Buffer][] };
function spellTypes(ids: string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of readRecords(ESM!) as Iterable<Rec>) {
    if (r.type !== 'SPEL') continue;
    const name = (sub(r, 'NAME') as Buffer | undefined)?.toString('latin1').replace(/\0+$/, '').toLowerCase();
    const spdt = sub(r, 'SPDT') as Buffer | undefined;
    if (name && spdt && ids.includes(name)) out.set(name, spdt.readUInt32LE(0));
  }
  return out;
}

test('s1560: the power is a Power and the bound spell a Spell in Morrowind.esm', { skip }, () => {
  const src = readFileSync(FILE, 'utf8');
  const power = /const POWER = '([^']+)'/.exec(src)?.[1], bound = /BOUND = '([^']+)'/.exec(src)?.[1];
  assert.ok(power && bound, 'POWER and BOUND are declared');
  const types = spellTypes([power, bound]);
  assert.equal(types.get(power), 5, `${power} must be a greater power (SPEL type 5), got ${types.get(power)}`);
  assert.equal(types.get(bound), 0, `${bound} must be a spell (SPEL type 0), got ${types.get(bound)}`);
});
