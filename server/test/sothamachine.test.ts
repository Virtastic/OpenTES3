// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 119: the Dome of Serlyn fabricant machine is one interlock over two lever
// scripts. sotha_machine1 (client class: GetStandingPC) reads "act_sotha_mach_door2".state, which
// only sotha_machine2 writes; with sotha_machine2 on the sim peer no client ever saw door 2 open.
// Both now run on the character's client (tools/script-class-overrides.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
// @ts-expect-error plain ESM tool, no types
import { readRecords, zstr, sub, decode } from '../tools/esm-reader.mjs';
// @ts-expect-error plain ESM tool, no types
import { scriptTextHash, memberReadsOf } from '../tools/scan-quests.mjs';

const OVERRIDES = fileURLToPath(new URL('../tools/script-class-overrides.json', import.meta.url));
const TRIB = join(process.env.OMW_MWDATA ?? fileURLToPath(new URL('../../play/mwdata', import.meta.url)), 'Tribunal.esm');
type Ov = { overrides: Record<string, { run: string; textHash?: string }> };

test('finding 119: sotha_machine2 runs on the client, with sotha_machine1', () => {
  const ov = JSON.parse(readFileSync(OVERRIDES, 'utf8')) as Ov;
  assert.equal(ov.overrides['sotha_machine2']?.run, 'client');
});

test('finding 119 on retail: the override names the text, and the two levers read each other\'s door', { skip: !existsSync(TRIB) && 'play/mwdata/Tribunal.esm absent' }, () => {
  const ov = JSON.parse(readFileSync(OVERRIDES, 'utf8')) as Ov;
  const text: Record<string, string> = {};
  for (const r of readRecords(TRIB) as Iterable<{ type: string; subs: [string, Buffer][] }>) {
    if (r.type !== 'SCPT') continue;
    const id = (zstr((sub(r, 'SCHD') as Buffer).subarray(0, 32)) as string).toLowerCase();
    if (id === 'sotha_machine1' || id === 'sotha_machine2') text[id] = decode(sub(r, 'SCTX') as Buffer) as string;
  }
  assert.equal(scriptTextHash(text['sotha_machine2']), ov.overrides['sotha_machine2']?.textHash);
  const reads = (id: string) => (memberReadsOf(text[id]) as string[][]).map((p) => p.join('.'));
  assert.ok(reads('sotha_machine1').includes('act_sotha_mach_door2.state'));
  assert.ok(reads('sotha_machine2').includes('act_sotha_mach_door1.state'));
  srcMatch(text['sotha_machine2']!, /set\s+"act_sotha_mach_door2"\.state to 1/i);
});
