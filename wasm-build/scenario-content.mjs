// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// WHICH GAME DOES A SCENARIO'S WORLD LOAD? (mp-harness.mjs, HARNESS_PHASE_TABLES)
//
// The run-level phase tables (OT3-535 decision 12) are the scanner's tables for the RETAIL
// ESMs in play/mwdata. A scenario that boots its clients on the `?nomw` example suite runs a
// world whose content list is openmw-template.omwgame + the example suite: handing it the
// retail tables gives that world content records for another game. The server says so
// (content_table.stamp_mismatch) and, because the harness admits players anyway
// (requireMatchingTables is off under allowHarnessAuth), judges the demo against Morrowind's
// records: race "human" is unknown, so every PlayerAppearance of a new demo character is
// refused (state.appearance_unknown_content) and no viewer ever builds its puppet. The
// 2026-11-17 full sweep failed s10, s11, s20, s153 and s159 that way; production never runs a
// table set against content it was not built for.
//
// A client boots retail only through launchClient's `retail: true` (mp-harness.mjs), written
// out literally in the scenario or in a local `_helper.mjs` it imports. So: a scenario boots
// retail when that text appears in its file or in any local module it imports (transitively).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const RETAIL = /\bretail\s*:\s*true\b/;
const LOCAL_IMPORT = /\bfrom\s+['"](\.{1,2}\/[^'"]+\.m?js)['"]|\bimport\s*\(\s*['"](\.{1,2}\/[^'"]+\.m?js)['"]\s*\)/g;

/** True when the scenario at `file` (or a local module it imports) boots a client on retail data. */
export function bootsRetail(file, seen = new Set()) {
  const path = resolve(file);
  if (seen.has(path) || !existsSync(path)) return false;
  seen.add(path);
  const text = readFileSync(path, 'utf8');
  if (RETAIL.test(text)) return true;
  for (const m of text.matchAll(LOCAL_IMPORT)) {
    if (bootsRetail(join(dirname(path), m[1] ?? m[2]), seen)) return true;
  }
  return false;
}
