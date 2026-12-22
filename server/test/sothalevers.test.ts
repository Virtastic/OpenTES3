// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 178: the Sotha Sil lever-doors (SothaLever1-11) open with PlayGroup and a door
// .state local. As world class they ran on the sim peer, whose PlayGroup and member writes never reach
// a client: every lever-door stayed shut on every screen. The Dome of Serlyn light and steam scripts
// read the machine doors that only the client-class sotha_machine1/2 open (finding 119). All of them run
// on the character's client now (tools/script-class-overrides.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
// @ts-expect-error plain ESM tool, no types
import { readRecords, zstr, sub, decode } from '../tools/esm-reader.mjs';
// @ts-expect-error plain ESM tool, no types
import { scriptTextHash } from '../tools/scan-quests.mjs';

const OVERRIDES = fileURLToPath(new URL('../tools/script-class-overrides.json', import.meta.url));
const MW = process.env.OMW_MWDATA ?? fileURLToPath(new URL('../../play/mwdata', import.meta.url));
const TRIB = `${MW}/Tribunal.esm`;
type Ov = { overrides: Record<string, { run: string; textHash?: string }> };
const LEVERS = [1, 2, 3, 4, 5, 6, 8, 9, 10, 11].map((n) => `sothalever${n}`);
const READERS = ['sothalightscript', 'sothasteam1script', 'sothasteam2script'];

test('finding 178: every Sotha Sil lever and the Dome lights/steam run on the client', () => {
  const ov = JSON.parse(readFileSync(OVERRIDES, 'utf8')) as Ov;
  for (const id of [...LEVERS, ...READERS]) assert.equal(ov.overrides[id]?.run, 'client', id);
});

test('finding 178 on retail: the texts match the overrides; the levers play their doors\' animations; the readers read the machine doors', { skip: !existsSync(TRIB) && 'Tribunal.esm absent' }, () => {
  const ov = JSON.parse(readFileSync(OVERRIDES, 'utf8')) as Ov;
  const text: Record<string, string> = {};
  for (const r of readRecords(TRIB) as Iterable<{ type: string; subs: [string, Buffer][] }>) {
    if (r.type !== 'SCPT') continue;
    const id = (zstr((sub(r, 'SCHD') as Buffer).subarray(0, 32)) as string).toLowerCase();
    if (/^sotha/.test(id)) text[id] = decode(sub(r, 'SCTX') as Buffer) as string;
  }
  // No lever is left out (sothalever7 does not exist in retail).
  assert.deepEqual(Object.keys(text).filter((k) => /^sothalever\d+$/.test(k)).sort(), [...LEVERS].sort());
  for (const id of [...LEVERS, ...READERS]) assert.equal(scriptTextHash(text[id]), ov.overrides[id]?.textHash, `${id} text hash`);
  for (const id of LEVERS) {
    srcMatch(text[id]!, /onactivate/i, id);
    srcMatch(text[id]!, /"act_sotha_[a-z0-9_]+"->playgroup/i, `${id} animates its door`);
    srcMatch(text[id]!, /set\s+"act_sotha_[a-z0-9_]+"\.state/i, `${id} writes its door state`);
  }
  for (const id of READERS) srcMatch(text[id]!, /act_sotha_mach_door[12]\.state/i, id);
});
