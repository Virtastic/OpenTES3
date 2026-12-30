// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-302: the production image check (deploy/lib/verify-images.sh verify_peer_image) must
// require every table tools/build-tables.sh builds. A table added to the build but not to the
// check ships missing without anyone noticing (door-links.json and cell-water.json did, until
// this test): doorLinkCheck then judges nothing and every interior is taken as dry.
// deploy/ is outside server/, so this skips in the peer image build.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const repo = join(import.meta.dirname, '..', '..');
const verify = join(repo, 'deploy', 'lib', 'verify-images.sh');
const build = join(import.meta.dirname, '..', 'tools', 'build-tables.sh');

test('verify-images.sh checks every table build-tables.sh builds, and the stamp', { skip: !existsSync(verify) && 'deploy/ absent' }, () => {
  const checked = /OMW_PHASE_TABLE_FILES="([^"]+)"/.exec(readFileSync(verify, 'utf8'))?.[1]?.split(/\s+/) ?? [];
  const built = /for f in ([^;]+); do\s*\n\s*\[ -s "\$OUT\/\$f" \]/.exec(readFileSync(build, 'utf8'))?.[1]?.trim().split(/\s+/) ?? [];
  assert.ok(built.length >= 10, `parsed the build-tables.sh list (${built.length})`);
  for (const f of [...built, 'tables-stamp.json']) assert.ok(checked.includes(f), `verify-images.sh does not check ${f}`);
  for (const f of ['door-links.json', 'cell-water.json', 'weather-regions.json', 'actor-homes.json', 'organic-loot.json', 'dear-refs.json' /* finding 2511 */, 'story-talk.json', 'story-parts.json' /* finding 2552 */, 'story-mouths.json' /* finding 2743 */]) assert.ok(built.includes(f), `build-tables.sh builds ${f}`); // actor-homes: OT3-1063 finding 048
});

// 2026-12-01: an apostrophe in a comment ("an enchanted item's capacity") inside the single-quoted
// `node -e '...'` block ended the shell string, so every production deploy failed with
// "sh: Syntax error" and "has no usable phase tables". The node block must hold no single quote.
test('verify-images.sh: the single-quoted node -e block holds no single quote', { skip: !existsSync(verify) && 'deploy/ absent' }, () => {
  const src = readFileSync(verify, 'utf8');
  const m = /node -e '\n([\s\S]*?)\n\s*'\n/.exec(src);
  assert.ok(m, 'found the node -e block');
  assert.ok(!m![1]!.includes("'"), 'a single quote inside the node -e block ends the shell string');
});

test('verify-images.sh requires door-links.json and cell-water.json to hold entries', { skip: !existsSync(verify) && 'deploy/ absent' }, () => {
  const s = readFileSync(verify, 'utf8');
  srcMatch(s, /door-links\.json has no links/);
  srcMatch(s, /cell-water\.json has no water levels/);
  srcMatch(s, /weather-regions\.json has no regions or cells/); // OT3-582
  srcMatch(s, /content-table\.json has no magic\.enchantCaps/); // OT3-1063 (release 7, s1335)
});
