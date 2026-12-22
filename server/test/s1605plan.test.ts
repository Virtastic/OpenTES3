// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1691 (finding 197): s1605's shape, and its writ read from Morrowind.esm: Galasa Uvayn carries
// BILL_MT_WritGalasa, whose OnDeath writes MT_WritGalasa 80/90 when the player holds the writ; she is
// placed in the Hlaalu Treasury, is Fight <= 40 (a player's blow forks the fight), and the writ's 10
// and 80 entries exist.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1605-midfight-joiner-writ-ondeath.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MWDATA = process.env.OMW_MWDATA ?? join(ROOT, 'play', 'mwdata');
const ESM = join(MWDATA, 'Morrowind.esm');
type Mod = { CELL: string; GALASA: string; WRIT: string; KILL_STAGES: number[]; refusedFor: (l: object[], n: string, r: string, from?: number) => object[] };

test('s1605: one scenario of that id; writ, fork, party, kill, then B\'s stage, split, relog', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1605-/.test(f)), ['s1605-midfight-joiner-writ-ondeath.mjs']);
  const s = readFileSync(FILE, 'utf8');
  srcMatch(s, /export const managedPeer = true/);
  const run = s.slice(s.indexOf('export default async function run'));
  const at = (x: string) => run.indexOf(x);
  const order = [at('stageByHook(ctx, b, WRIT, 10'), at('hitUntil(ctx, a'), at('partyUp('), at('killUntil(ctx, a'), at('stageNow(b, WRIT)'), at("social:PartyLeave:"), at('relogBoth(')];
  assert.ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1]!)), `out of order: ${order}`);
  srcMatch(run, /quest\.ondeath_not_own_world/);
});

test('s1605: refusedFor reads server.ts\'s { recordId, members } after the mark', { skip }, async () => {
  const m = await import(pathToFileURL(FILE).href) as Mod;
  const lines = [{ recordId: 'galasa uvayn', members: ['b'] }, { recordId: 'Galasa Uvayn', members: ['b'] }, { recordId: 'galasa uvayn', members: ['a'] }, { recordId: 'fargoth', members: ['b'] }];
  assert.equal(m.refusedFor(lines, 'b', 'galasa uvayn', 1).length, 1);
  srcMatch(readFileSync(join(ROOT, 'server', 'src', 'server.ts'), 'utf8'), /'quest\.ondeath_not_own_world', \{ cellKey: ck, refKey: kill\.refKey, recordId: kill\.recordId, members:/);
});

test('s1605: Galasa Uvayn, BILL_MT_WritGalasa and MT_WritGalasa as Morrowind.esm holds them', { skip: existsSync(ESM) && !skip ? false : 'no retail Morrowind.esm' }, async () => {
  const { readRecords, sub, zstr } = await import(pathToFileURL(join(ROOT, 'server', 'tools', 'esm-reader.mjs')).href) as {
    readRecords: (p: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; sub: (r: object, n: string) => Buffer | undefined; zstr: (b?: Buffer) => string };
  const m = await import(pathToFileURL(FILE).href) as Mod;
  let npc: { fight: number; script: string } | undefined, text = '', cell = '', dial = '';
  const stages = new Set<number>();
  for (const r of readRecords(ESM)) {
    if (r.type === 'NPC_' && zstr(sub(r, 'NAME')).toLowerCase() === m.GALASA) npc = { fight: sub(r, 'AIDT')![2]!, script: zstr(sub(r, 'SCRI')) };
    else if (r.type === 'SCPT' && zstr(sub(r, 'SCHD')?.subarray(0, 32)).toLowerCase() === 'bill_mt_writgalasa') text = sub(r, 'SCTX')?.toString('latin1') ?? '';
    else if (r.type === 'CELL' && r.subs.some(([k, v]) => k === 'NAME' && zstr(v).toLowerCase() === m.GALASA)) cell = zstr(sub(r, 'NAME'));
    else if (r.type === 'DIAL') dial = zstr(sub(r, 'NAME')).toLowerCase();
    else if (r.type === 'INFO' && dial === m.WRIT) stages.add(sub(r, 'DATA')!.readInt32LE(4));
  }
  assert.ok(npc, 'Galasa Uvayn is an NPC_');
  assert.ok(npc.fight <= 40, `Fight ${npc.fight}: a player's blow must fork, not meet a hostile`);
  assert.equal(npc.script.toLowerCase(), 'bill_mt_writgalasa');
  assert.equal(cell, m.CELL);
  srcMatch(text, /if \( OnDeath == 1 \)[\s\S]*GetJournalIndex MT_WritGalasa > 0[\s\S]*Player->Journal MT_WritGalasa 80[\s\S]*Player->Journal MT_WritGalasa 90/);
  assert.deepEqual(m.KILL_STAGES, [80, 90]);
  assert.ok(stages.has(10) && stages.has(80), `MT_WritGalasa entries: ${[...stages]}`);
});
