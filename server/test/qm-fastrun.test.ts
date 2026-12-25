// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// ci/jenkins/run-quest-matrix.sh --fast (OT3-2188), with a stand-in for the harness that plays three
// plans a slice: slices go on where the last one stopped, a slice that plays nothing stops the run,
// and the estimate turns to the measured pace. No Docker, no game data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir } from './tmpdirs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SH = join(ROOT, 'ci', 'jenkins', 'run-quest-matrix.sh');
const skip = existsSync(SH) && existsSync(join(ROOT, 'wasm-build', 'mp-scenarios', '_qmfastrun.mjs')) ? false : 'no ci/ and wasm-build/ beside server/';

const HARNESS = `#!/usr/bin/env bash
[ "$SCENARIOS $HARNESS_LANES $HARNESS_RETRY $QUEST_MATRIX" = "s2073 1 0 1" ] || exit 9
node -e '
const fs = require("fs"), d = process.env.S2073_DIR + "/" + process.env.QUEST_MODE;
fs.mkdirSync(d, { recursive: true });
let n = Number(fs.readFileSync("per-slice", "utf8"));
for (const p of JSON.parse(fs.readFileSync(process.env.S2073_DIR + "/plans.json")).plans) {
  const f = d + "/" + p.id + ".json";
  if (!p.steps.length || fs.existsSync(f) || n-- <= 0) continue;
  fs.writeFileSync(f, JSON.stringify({ id: p.id, attempts: [{ names: ["a"], before: [], stepSeconds: [["A", "talk", 12]], row: { seams: [] } }] }));
}'
`;
function tree(per: number, plans = 7) {
  const src = tmpDir('qm-fastrun-'), out = join(src, 'quest-matrix', 't');
  for (const d of ['wasm-build', 'server', 'docs']) symlinkSync(join(ROOT, d), join(src, d));
  mkdirSync(join(src, 'ci', 'jenkins'), { recursive: true });
  writeFileSync(join(src, 'ci', 'jenkins', 'run-harness.sh'), HARNESS);
  chmodSync(join(src, 'ci', 'jenkins', 'run-harness.sh'), 0o755);
  writeFileSync(join(src, 'per-slice'), String(per));
  mkdirSync(out, { recursive: true });
  const step = { act: 'talk', stage: 10, npc: 'x', cell: 'hall', topic: 't', expectInfo: '1', choices: [], seams: [] };
  const list = Array.from({ length: plans }, (_, i) => ({ kind: 'quest', id: `q${i}`, exp: 'morrowind', line: 'misc', class: 'talk', steps: [step] }));
  writeFileSync(join(out, 'plans.json'), JSON.stringify({ cells: {}, plans: [...list, { kind: 'quest', id: 'none', exp: 'morrowind', line: 'misc', class: 'unplayable', steps: [] }] }));
  writeFileSync(join(out, 'foot.json'), JSON.stringify(Object.fromEntries([...list.map((p) => p.id), 'none'].map((id) => [id, { clash: {}, needs: [], kills: [], sets: [] }]))));
  const go = (...a: string[]) => spawnSync('bash', [SH, '--fast', '--out', 'quest-matrix/t', ...a], { env: { ...process.env, SRC: src, HOST_SRC: src, HARNESS_SCRIPT_CLASSES: '' }, encoding: 'utf8', timeout: 60_000 });
  return { src, out, go };
}

test('run-quest-matrix.sh --fast plays slice after slice until nothing is left, and the same command goes on', { skip }, () => {
  const { out, go } = tree(3);
  const dry = go('--dry-run', '--modes', 'solo', '--tiers', '1 2');
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /^RUN HARNESS_RENDERER=webgpu QUEST_MATRIX=1 QUEST_MODE=solo S2073_DIR=quest-matrix\/t S2073_MINUTES=110 S2073_TIERS='1 2' SCENARIOS=s2073 HARNESS_LANES=1 HARNESS_RETRY=0 /m);
  const one = go('--modes', 'solo', '--slices', '1');
  assert.equal(one.status, 0, one.stdout + one.stderr);
  assert.match(one.stdout, /solo slice 1: 7 plans left, script classes on[\s\S]*solo slice 1: exit 0 .*, 4 plans left[\s\S]*4 plans left; the same command goes on/);
  const rest = go('--modes', 'solo pair');
  assert.equal(rest.status, 0, rest.stdout + rest.stderr);
  assert.equal(readdirSync(join(out, 'solo')).length, 7);
  assert.equal(readdirSync(join(out, 'pair')).length, 7);
  assert.equal((rest.stdout.match(/slice \d+: exit 0/g) ?? []).length, 5, 'two more solo slices, three in pairs');
  assert.match(readFileSync(join(out, 'summary.txt'), 'utf8'), /^MATRIX solo fast: \{.*"original":1,.*"pass":7\}; leaks 0;/m);
  assert.match(go('--modes', 'solo').stdout, /solo: nothing left to play/);
});

test('OT3-2659: one shader gap in a row and the run ends with 1, whatever the quests say', { skip }, () => {
  const { out, go } = tree(9);
  assert.equal(go('--modes', 'solo').status, 0);
  assert.match(readFileSync(join(out, 'summary.txt'), 'utf8'), /^MATRIX solo fast: .*; leaks 0; shader gap: 0 plans;/m);
  const f = join(out, 'solo', 'q3.json'), r = JSON.parse(readFileSync(f, 'utf8'));
  r.attempts[0].row.gpu = { lines: ['[gpu] wgsl miss: compatibility/objects.frag 0123456789abcdef'], more: 0 };
  writeFileSync(f, JSON.stringify(r));
  const again = go('--modes', 'solo');
  assert.equal(again.status, 1);
  assert.match(readFileSync(join(out, 'summary.txt'), 'utf8'), /"pass":7\}; leaks 0; shader gap: 1 plans;.*\nSHADER GAP q3: \[gpu\] wgsl miss: compat/);
  assert.match(again.stderr, /shader gaps: see SHADER GAP/);
});

test('the default renderer is the one players have, a folder holds one renderer, and a wrong one stops the whole run', { skip }, () => {
  const { src, out, go } = tree(3);
  const env: NodeJS.ProcessEnv = { ...process.env, SRC: src, HOST_SRC: src };
  delete env.HARNESS_RENDERER;
  const dry = (e: NodeJS.ProcessEnv) => spawnSync('bash', [SH, '--fast', '--dry-run', '--modes', 'solo'], { env: { ...env, ...e }, encoding: 'utf8' });
  mkdirSync(join(src, 'quest-matrix', 'fast-local-webgl2'), { recursive: true });
  for (const r of ['webgpu', 'webgl2']) { const d = join(src, 'quest-matrix', `fast-local-${r}`); mkdirSync(d, { recursive: true }); for (const f of ['plans.json', 'foot.json']) writeFileSync(join(d, f), readFileSync(join(out, f))); }
  assert.match(dry({}).stdout, /^RUN HARNESS_RENDERER=webgpu .*S2073_DIR=quest-matrix\/fast-local-webgpu /m);
  assert.match(dry({ HARNESS_RENDERER: 'webgl2' }).stdout, /^RUN HARNESS_RENDERER=webgl2 .*S2073_DIR=quest-matrix\/fast-local-webgl2 /m);
  assert.equal(dry({ HARNESS_RENDERER: 'both' }).status, 2);
  // One plan is played, then the harness finds a software adapter: no second slice, no pair mode.
  writeFileSync(join(src, 'ci', 'jenkins', 'run-harness.sh'), HARNESS.replace(/^node -e/m, 'echo "a software adapter" > "$S2073_DIR/STOPPED"\nnode -e') + 'exit 1\n');
  const r = go('--modes', 'solo pair');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /the whole run stopped: a software adapter/);
  assert.equal((r.stdout.match(/slice \d+: exit/g) ?? []).length, 1);
  writeFileSync(join(src, 'ci', 'jenkins', 'run-harness.sh'), HARNESS);
  assert.equal(go('--modes', 'solo').status, 0, 'the same command goes on once it is mended');
});

test('run-quest-matrix.sh --fast stops when a slice played nothing, and refuses a folder the harness cannot see', { skip }, () => {
  const { out, go } = tree(0, 2);
  const r = go('--modes', 'solo');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /solo: the slice played nothing new, stopped/);
  writeFileSync(join(out, 'plans.json'), '{');
  const cut = go('--modes', 'solo');
  assert.equal(cut.status, 2, 'a folder that cannot be read plays nothing (it would never end)');
  assert.doesNotMatch(cut.stdout, /slice/);
  const env = { ...process.env, SRC: ROOT, HOST_SRC: ROOT };
  assert.equal(spawnSync('bash', [SH, '--fast', '--dry-run', '--out', '/tmp/elsewhere'], { env, encoding: 'utf8' }).status, 2);
  assert.equal(spawnSync('bash', [SH, '--tiers', '1', '--dry-run'], { env, encoding: 'utf8' }).status, 2, '--tiers without --fast');
});

test('the estimate says whether its pace is assumed or measured here', { skip }, () => {
  const { go } = tree(12, 24);
  assert.match(go('--estimate', '--modes', 'solo').stdout, /step times assumed, nothing measured yet[\s\S]*all still to play \| 24 \|/);
  go('--modes', 'solo', '--slices', '1');
  assert.match(go('--estimate', '--modes', 'solo').stdout, /at the pace of 12 plans played here \(2\.00 of the assumed step times\)[\s\S]*all still to play \| 12 \|/);
});

test('OT3-2809: a pair is estimated in the order it is played: one body for two first, what stopped alone last, plain talk filling the bundles', { skip }, () => {
  const { out, go } = tree(24, 24);
  const plans = JSON.parse(readFileSync(join(out, 'plans.json'), 'utf8')), foot = JSON.parse(readFileSync(join(out, 'foot.json'), 'utf8'));
  plans.plans[20].steps = [{ act: 'kill', stage: 10, npc: 'boss', cell: 'hall', seams: [] }];
  foot.q20.kills = [{ npc: 'boss', shared: true }];
  plans.plans[21].steps[0] = { ...plans.plans[21].steps[0], escort: true };
  foot.q21.last = 'an escort';
  writeFileSync(join(out, 'plans.json'), JSON.stringify(plans));
  writeFileSync(join(out, 'foot.json'), JSON.stringify(foot));
  mkdirSync(join(out, 'solo'), { recursive: true });
  writeFileSync(join(out, 'solo', 'q3.json'), JSON.stringify({ id: 'q3', attempts: [{ names: ['a'], before: [], row: { blocked: true, blockedAt: 10, why: 'goodbye', seams: [] } }] }));
  const said = go('--estimate', '--modes', 'pair').stdout;
  assert.match(said, /\| 1 one body for two[^|]*\| 10 \| 2 \|[\s\S]*\| 2 somebody comes along[^|]*\| 10 \| 2 \|[\s\S]*\| 7 talk only \| 3 \| 2 \|[\s\S]*\| 8 stopped alone[^|]*\| 1 \| 2 \|/);
});

test('OT3-2809: a folder holds one setting of the script classes, on unless said otherwise', { skip }, () => {
  const { src, out, go } = tree(3);
  assert.equal(go('--modes', 'solo', '--slices', '1').status, 0);
  assert.equal(readFileSync(join(out, 'classes'), 'utf8'), 'on\n');
  const off = spawnSync('bash', [SH, '--fast', '--out', 'quest-matrix/t', '--modes', 'solo'], { env: { ...process.env, SRC: src, HOST_SRC: src, HARNESS_SCRIPT_CLASSES: '0' }, encoding: 'utf8', timeout: 60_000 });
  assert.equal(off.status, 2);
  assert.match(off.stderr, /was played with script classes on, this run has them off/);
});

test('OT3-2188: the first ten verdicts of a slice are printed while it plays, and only those', { skip }, () => {
  const { src, go } = tree(12, 12);
  const says = Array.from({ length: 14 }, (_, i) => `echo "[s2073-quest-matrix-fast.mjs] MATRIX played q${i} [quest]"${i === 9 ? '; echo "[s2073-quest-matrix-fast.mjs] FIRST 10 PLANS: 10 played to the end, 0 stopped"' : ''}`).join('\n');
  writeFileSync(join(src, 'ci', 'jenkins', 'run-harness.sh'), HARNESS + says + '\n');
  const r = go('--modes', 'solo');
  assert.equal(r.status, 0, r.stderr);
  assert.equal((r.stdout.match(/^ {4}MATRIX played q\d+/gm) ?? []).length, 10);
  assert.match(r.stdout, /^ {4}FIRST 10 PLANS: 10 played to the end, 0 stopped$/m);
});
