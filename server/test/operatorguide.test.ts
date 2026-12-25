// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// docs/OPERATOR-GUIDE.md is for somebody who does not read code: what it prints in bold is what the dashboard says, letter for letter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
const GUIDE = at('../../docs/OPERATOR-GUIDE.md');
/** Bold for the eye, not a label. */
const WORDS = new Set(['Bold', 'Normal:', 'Invite', 'until you lift it', 'Slow for one person', 'Slow for everybody', 'Full', '"The world is recovering"',
  'Somebody is stuck', 'The site is down', 'The helper asks for a restart', 'A quest thing is gone after somebody tried to put it down.']);

test('operator guide: every bold label is on the dashboard, every typed command exists', { skip: !existsSync(GUIDE) ? 'docs/ is not part of the server image' : false }, () => {
  const guide = readFileSync(GUIDE, 'utf8'), app = readFileSync(at('../web/app.js'), 'utf8'), admin = readFileSync(at('../src/core/admin.ts'), 'utf8');
  const labels = [...guide.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]!.replace(/\s+/g, ' ')).filter((l) => !WORDS.has(l));
  assert.ok(labels.length > 40, `${labels.length} labels`);
  const isOnScreen = (l: string) => [`>${l}<`, `'${l}'`, `>${l}:`, `> ${l}<`, `${l}</`].some((x) => app.includes(x));
  assert.deepEqual([...new Set(labels)].filter((l) => !isOnScreen(l)), []);
  for (const cmd of ['live', 'unstick', 'restart', 'inventory', 'restoreitem']) assert.ok(new RegExp(`^  ${cmd}: \\{`, 'm').test(admin) && guide.includes(`\`${cmd} `), cmd);
  assert.ok(readFileSync(at('../src/metrics.ts'), 'utf8').includes('opentes3_simpeer_crashed_total'));
  assert.ok(readFileSync(at('../src/core/worldstate.ts'), 'utf8').includes("'world.bound_drop_refused', { player: player.name, recordId }"));
  assert.ok(readFileSync(at('../src/persist/playerstore.ts'), 'utf8').includes('players.flush_failed'));
});
