// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// The shared mod module (OT3-293): every rule about mods that the multiplayer server and the
// browser's single-player mod manager must agree on, with no Node dependency. The server wraps
// it with file I/O and logging (core/mods.ts, core/mod-conflicts.ts, core/esm.ts,
// core/mod-archive.ts); `npm run build` bundles it for the browser as dist/modlib.mjs.
// The public API, one line per export: README.md in this directory.
// NOTHING in this directory may import node:*, Buffer, process or the server's logger.

export * from './path';
export * from './kinds';
export * from './model';
export * from './resolve';
export * from './base';
export * from './esm';
export * from './masters';
export * from './doc';
export * from './conflicts';
export * from './roots';
export * from './fs';
