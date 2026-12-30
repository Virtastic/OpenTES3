#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Bundles the server into a single dist/server.mjs. Only @node-rs/argon2 stays external
// (native .node addon); ws's optional native accelerators are externalized so its
// try/catch require of them survives bundling.

import { build } from 'esbuild';
import { modlibOptions } from './modlib-build.mjs';

// Two bundles: the world server (what a self-hoster and every test runs) and the F3
// gateway (an ADDITION for operators running many worlds). Shared options so they can never
// drift on target/format/externals.
const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: 'inline',
  external: ['@node-rs/argon2', 'bufferutil', 'utf-8-validate'],
  // ws is CJS and require()s node builtins; an ESM bundle needs a real require.
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
  logLevel: 'info',
};

await build({ ...common, entryPoints: ['src/main.ts'], outfile: 'dist/server.mjs' });
await build({ ...common, entryPoints: ['src/gateway/main.ts'], outfile: 'dist/gateway.mjs' });
// The harnesses' server (src/testhost.ts): main.ts refuses to boot without game data and a
// peer, which is right for a deployment and fatal for a test that has neither. Built here so
// `npm run build` keeps it in step with the source the tests are checking; deliberately not
// referenced by any Dockerfile.
await build({ ...common, entryPoints: ['src/testhost.ts'], outfile: 'dist/testhost.mjs' });
// A sim peer the BROWSER harness can import (src/testpeer.ts). Only a system peer may hold cell
// authority, and the scenarios that need a holder are .mjs run by node, so they cannot reach the
// TypeScript TestClient the server suite uses. Harness-only, like testhost: no Dockerfile builds
// against it and main.ts never imports it.
await build({ ...common, entryPoints: ['src/testpeer.ts'], outfile: 'dist/testpeer.mjs' });
// The peer self-test: can a sim peer start on THIS box? Built like the other standalone
// entry points so a deploy can run it out of the shipped image with no world and no player.
await build({ ...common, entryPoints: ['src/peercheck.ts'], outfile: 'dist/peercheck.mjs' });
// OT3-278: the offline data tools, runnable in the production image (which has no tsx and no
// src/): `node dist/tools/migrate-quest-facts.mjs ...` against a COPY of the data (and OT3-304's
// check-config, which reads a config.toml). See
// server/README.md (runbook). test/toolsbuild.test.ts keeps this list in step.
for (const tool of ['migrate-quest-facts', 'repair-fact-keys', 'check-config', 'replay-erasures', 'stuck-journal']) {
  await build({ ...common, entryPoints: [`tools/${tool}.ts`], outfile: `dist/tools/${tool}.mjs` });
}
// OT3-293: the shared mod module (src/modlib/) as ONE browser ES module, for the single-player
// mod manager next to play/. Options live in modlib-build.mjs, which the engine image runs too.
await build(modlibOptions);
