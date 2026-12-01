// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-721: write the client Lua and page copies of the string tables (src/l10n/*.json).
// Usage, from server/: npx tsx tools/gen-l10n.ts   (then commit the regenerated files)
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LUA_OUT, PAGE_OUTS, luaTables, pageScript } from '../src/l10n/generate';

const root = fileURLToPath(new URL('../../', import.meta.url));
writeFileSync(root + LUA_OUT, luaTables());
for (const p of PAGE_OUTS) writeFileSync(root + p, pageScript());
console.log(`wrote ${[LUA_OUT, ...PAGE_OUTS].join(', ')}`);
