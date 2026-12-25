// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// A scenario written for a draft (docs/graphics-overhaul/DECISIONS-PENDING.md) can only fail on a build without
// it, after minutes of booting. It asks the sources the images were baked from first. Library, not a scenario.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

/** True, with a SKIP logged, when `file` (from the repo root) is here and does not hold `text`. No such file: run. */
export function draftMissing(ctx, file, text, what, root = ROOT) {
  const f = join(root, file);
  if (!existsSync(f) || readFileSync(f, 'utf8').includes(text)) return false;
  ctx.log(`SKIP: ${what} is not in this checkout (${file} has no "${text}")`);
  return true;
}
