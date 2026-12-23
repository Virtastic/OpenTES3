// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// A scenario runs in a container that sees only the variables run-harness.sh passes on. s2009 was asked for three
// looks (OUTDOOR_LOOKS=...) and would have shot all of them: the name was on no list. Nine families had that.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const RUN = join(ROOT, 'ci', 'jenkins', 'run-harness.sh');
const SCEN = join(ROOT, 'wasm-build', 'mp-scenarios');
/** Set inside the container, by mp-harness.mjs or run-fresh-install.sh: not the caller's. */
const INSIDE = new Set(['HARNESS_ATTEMPT', 'OPENMW_MP_UPSTREAM']);
/** Read by a test on the host only: the retail files lie at play/mwdata in the container, and a host path is not mounted there. */
const HOST_ONLY = new Set(['OMW_MWDATA (_bootset.mjs)']);

test('every setting a scenario reads reaches the container it runs in', { skip: existsSync(RUN) && existsSync(SCEN) ? false : 'the harness is not here' }, () => {
  const sh = readFileSync(RUN, 'utf8');
  const families = /compgen -e \| grep -E '(\^\([^']+\)\$)'/.exec(sh)?.[1];
  assert.ok(families, 'the list of families in run-harness.sh was not found');
  const passed = new RegExp(families);
  const lost: string[] = [];
  for (const f of readdirSync(SCEN).filter((n) => n.endsWith('.mjs'))) {
    const src = readFileSync(join(SCEN, f), 'utf8');
    for (const m of src.matchAll(/process\.env(?:\.|\[['"])([A-Z][A-Z0-9_]+)|\b(?:list|num)\('([A-Z][A-Z0-9]*_[A-Z0-9_]+)'/g)) {
      const name = (m[1] ?? m[2])!;
      if (!passed.test(name) && !INSIDE.has(name) && !HOST_ONLY.has(`${name} (${f})`) && !new RegExp(`\\b${name}\\b`).test(sh)) lost.push(`${name} (${f})`);
    }
  }
  assert.deepEqual([...new Set(lost)].slice(0, 12), [], 'add the family to the list in run-harness.sh');
});
