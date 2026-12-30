// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2804, OT3-3457: the browser gets its own copy of the engine's data files (fsroot/resources), kept by hand, while
// the simulator and a native build read openmw/files. A change made in one of the two alone never reached the browser:
// the Options went on calling Sneak a key on Ctrl, and a follow that ends in a room was started without the room.
// Every file that is in both must say the same, but for the two lines that name the project.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const PAIRS = [['data', 'vfs'], ['data-mw', 'vfs-mw'], ['shaders', 'shaders']].map(([a, b]) => [join(ROOT, 'openmw', 'files', a!), join(ROOT, 'fsroot', 'resources', b!)] as const);
const skip = PAIRS.every(([a, b]) => existsSync(a) && existsSync(b)) ? {} : { skip: 'openmw/ and fsroot/ are not part of the server image' };
// link-openmw.sh writes these anew for every engine: what lies in fsroot before that is never packed.
const WRITTEN = /^(scripts\/mp|mygui|meshfixes|materials)\/|^(mp|builtin)\.omwscripts$/;

const files = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(dir.length + 1).replaceAll('\\', '/'));
const own = (path: string) => readFileSync(path, 'latin1').split('\n')
  .filter((l) => !/Modified by Virtastic|See WASM_ADAPTATIONS\.md/.test(l)).join('\n');

test('a data file that the browser has a copy of is the same in both places', skip, () => {
  const other: string[] = [];
  let both = 0;
  for (const [ours, browser] of PAIRS)
    for (const f of files(ours)) {
      if (WRITTEN.test(f) || !existsSync(join(browser, f))) continue;
      ++both;
      if (own(join(ours, f)) !== own(join(browser, f))) other.push(`${browser.slice(ROOT.length + 1)}/${f}`);
    }
  assert.ok(both > 200, `only ${both} files are in both`);
  assert.deepEqual(other.slice(0, 20), [], 'copy the change from openmw/files');
});
