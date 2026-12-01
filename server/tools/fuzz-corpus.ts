// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-745: write the seed corpus of the engine's inbound-decode fuzzer (openmw/apps/mwmp_fuzz).
// Usage, from server/:
//   npx tsx tools/fuzz-corpus.ts <out dir> [--capture <dir>]... [--mutations N] [--seed N]
// The seeds come from src/proto/fuzzcorpus.ts (the peerfuzz corpus as event frames, its
// mutations, every binary type, session JSON, envelope edge cases). --capture copies in the
// frames a harness run captured (OMW_PEER_FRAME_CAPTURE, src/net/framecapture.ts); they are
// already in the input format. Files are named by sha1, so re-running only adds new ones.
import { copyFileSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { corpusName, seedFrames, type FuzzSeed } from '../src/proto/fuzzcorpus';

const args = process.argv.slice(2);
const out = args[0];
if (!out || out.startsWith('--')) {
  console.error('usage: npx tsx tools/fuzz-corpus.ts <out dir> [--capture <dir>]... [--mutations N] [--seed N]');
  process.exit(2);
}
const captures: string[] = [];
let mutations: number | undefined;
let seed: number | undefined;
for (let i = 1; i < args.length; i++) {
  const a = args[i];
  if (a === '--capture') captures.push(args[++i]!);
  else if (a === '--mutations') mutations = Number(args[++i]);
  else if (a === '--seed') seed = Number(args[++i]);
  else { console.error(`unknown argument ${a}`); process.exit(2); }
}

const fixture = fileURLToPath(new URL('../test/fixtures/peerfuzz-corpus.json', import.meta.url));
const corpus = (JSON.parse(readFileSync(fixture, 'utf8')) as { seeds: FuzzSeed[] }).seeds;
mkdirSync(out, { recursive: true });
let seeds = 0;
for (const { input } of seedFrames(corpus, { mutationsPerSeed: mutations, seed })) {
  writeFileSync(join(out, corpusName(input)), input);
  seeds++;
}
let captured = 0;
for (const dir of captures) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (!statSync(p).isFile()) continue;
    copyFileSync(p, join(out, f));
    captured++;
  }
}
console.log(`wrote ${seeds} seed input(s)${captures.length ? ` and copied ${captured} captured frame(s)` : ''} to ${out}`);
