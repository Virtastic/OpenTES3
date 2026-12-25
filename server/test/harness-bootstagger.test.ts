// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1065 (hotfix 13 boot hang): on one lane the hotfix 13 images joined in ~17 s; on two lanes
// on the Arc a client hung at boot for 9+ min at 100% CPU (GPU contention between lanes). Boots
// are serialized inside a lane (bootQueue); this pins the cross-lane stagger: run-harness.sh
// mounts one lock dir into every lane on GPU multi-lane runs, and launchClient holds it to Joined.
import test from 'node:test';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const HARNESS = join(ROOT, 'wasm-build', 'mp-harness.mjs');
const RUNNER = join(ROOT, 'ci', 'jenkins', 'run-harness.sh');
const opts = existsSync(HARNESS) && existsSync(RUNNER) ? {} : { skip: 'wasm-build/ and ci/ are not part of the server image' };

test('every client boot holds the cross-lane boot lock until it resolves', opts, () => {
  const src = readFileSync(HARNESS, 'utf8');
  srcMatch(src, /const BOOT_LOCK = process\.env\.HARNESS_BOOT_LOCK/);
  srcMatch(src, /async function withBootLock\(who, fn\)[\s\S]*?mkdirSync\(BOOT_LOCK\)[\s\S]*?finally \{ rmSync\(BOOT_LOCK/);
  srcMatch(src, /BOOT_LOCK_STALE_MS[\s\S]*?rmSync\(BOOT_LOCK/, 'a killed lane must not wedge the others');
  srcMatch(src, /bootQueue\.then\(\(\) => withBootLock\(name, \(\) =>\s*launchClient\(/);
});

test('run-harness.sh mounts one lock dir into every lane on GPU multi-lane runs', opts, () => {
  const sh = readFileSync(RUNNER, 'utf8');
  srcMatch(sh, /HARNESS_BOOT_STAGGER="\$\{HARNESS_BOOT_STAGGER:-auto\}"/);
  srcMatch(sh, /"\$HARNESS_LANES" -gt 1 \][\s\S]{0,160}-n "\$GPU_KIND"/);
  srcMatch(sh, /BOOT_LOCK_MOUNT="-v \$BOOT_LOCK_DIR:\/bootlock -e HARNESS_BOOT_LOCK=\/bootlock\/held"/);
  srcMatch(sh, /docker run --rm --init[^\n]*\$\{BOOT_LOCK_MOUNT\}/);
});

// OT3-1065 pass 292: two run-harness.sh invocations side by side (s990 webgl2 + webgpu legs).
test('run-harness.sh: per-run output dir, shared boot lock dir, one run per output dir', opts, () => {
  const sh = readFileSync(RUNNER, 'utf8');
  srcMatch(sh, /OUT="\$\{HARNESS_OUT_DIR:-wasm-build\/harness-out\}"/, 'default output dir unchanged');
  srcMatch(sh, /OUT_MOUNT="-v \$OUT_ABS:\/repo\/wasm-build\/harness-out"/, 'a run-own dir replaces harness-out inside the lanes');
  srcMatch(sh, /docker run --rm --init[^\n]*\$\{OUT_MOUNT\}/);
  srcMatch(sh, /if ! mkdir "\$OUT_CLAIM"[\s\S]{0,200}kill -0 "\$held"[\s\S]{0,120}REFUSED: another run-harness\.sh/, 'two runs on one output dir are refused');
  srcMatch(sh, /trap '[^']*rm -rf "\$OUT_CLAIM"/);
  srcMatch(sh, /if \[ -n "\$\{HARNESS_BOOT_LOCK_DIR:-\}" \][\s\S]{0,200}BOOT_LOCK_MOUNT="-v \$BOOT_LOCK_DIR:\/bootlock/, 'a shared lock dir is mounted on any lane count');
  srcMatch(sh, /RM_BOOT_LOCK_DIR=1/, 'only the per-run mktemp lock dir is removed');
});
