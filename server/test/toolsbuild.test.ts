// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-278: the offline data tools must run in the production image, which has no tsx and no
// src/. esbuild.mjs compiles them into dist/tools/, which Dockerfile.simpeer copies into tier2;
// server/README.md documents `node dist/tools/<tool>.mjs`. Text checks, so this costs no build.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isMainModule as migrateMain } from '../tools/migrate-quest-facts';
import { isMainModule as repairMain } from '../tools/repair-fact-keys';

const root = join(import.meta.dirname, '..');
const TOOLS = ['migrate-quest-facts', 'repair-fact-keys', 'check-config', 'replay-erasures', 'stuck-journal'];

test('esbuild.mjs bundles every data tool into dist/tools/', () => {
  const src = readFileSync(join(root, 'esbuild.mjs'), 'utf8');
  for (const t of TOOLS) assert.ok(src.includes(`'${t}'`), `${t} missing from esbuild.mjs`);
  srcMatch(src, /outfile: `dist\/tools\/\$\{tool\}\.mjs`/);
  srcMatch(src, /entryPoints: \[`tools\/\$\{tool\}\.ts`\]/);
});

// The image build runs this suite on a copy of server/ without the Dockerfiles: skip there.
test('the tier2 image ships dist/ (so dist/tools/ comes with it)', { skip: !existsSync(join(root, 'Dockerfile.simpeer')) }, () => {
  const df = readFileSync(join(root, 'Dockerfile.simpeer'), 'utf8');
  srcMatch(df, /COPY --from=server-build \/app\/dist \.\/dist/);
  srcMatch(df, /COPY server\/tools \.\/tools\s*\n(?:#[^\n]*\n)*RUN npm run build/, 'the build runs after the tools are copied (comment lines may sit between)');
});

test('one bundle runs one cli: the main-module check also matches the file name', () => {
  // repair-fact-keys.mjs bundles migrate-quest-facts inside it, and both see the same URL.
  for (const [main, mine, other] of [[migrateMain, 'migrate-quest-facts', 'repair-fact-keys'],
    [repairMain, 'repair-fact-keys', 'migrate-quest-facts']] as const) {
    for (const ext of ['ts', 'mjs', 'js']) {
      const self = `/app/dist/tools/${mine}.${ext}`;
      assert.equal(main(pathToFileURL(self).href, self), true, self);
      const foreign = `/app/dist/tools/${other}.${ext}`;
      assert.equal(main(pathToFileURL(foreign).href, foreign), false, foreign);
    }
    assert.equal(main('file:///x.mjs', undefined), false);
  }
});
