#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-293: the shared mod module (src/modlib/) as ONE browser ES module, for the single-player
// mod manager to import next to play/ (`import('./modlib.mjs')`). platform 'browser' and no
// banner: it must not touch a Node built-in, and test/modlib-bundle.test.ts fails the suite if
// it ever does. The ONE definition of how it is built: esbuild.mjs imports these options for
// dist/modlib.mjs, and the engine image's modlib stage (Dockerfile) runs this file directly,
// needing nothing but esbuild and src/modlib/:  node modlib-build.mjs [outfile]
import { fileURLToPath } from 'node:url';

export const modlibOptions = {
  entryPoints: ['src/modlib/index.ts'],
  outfile: 'dist/modlib.mjs',
  bundle: true,
  platform: 'browser',
  target: 'es2022',
  format: 'esm',
  logLevel: 'info',
};

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { build } = await import('esbuild');
  await build({ ...modlibOptions, outfile: process.argv[2] || modlibOptions.outfile });
}
