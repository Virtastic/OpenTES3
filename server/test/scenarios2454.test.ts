// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2454 (finding 2740) is pinned without a browser: it imports, has one JOURNEY.md row, and on the retail master the
// step of the control, the right, the cattle and the places it relies on are what the game has.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { storySkip } from './storyreplay';
import { creditServer } from './creditserver';
import { buildEffectTables } from '../src/phase/effectcheck';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios'), FILE = 's2454-clan-quarra-whom-my-friend-killed.mjs';
const skip = existsSync(join(DIR, FILE)) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
interface Mod { default: unknown; managedPeer: boolean; LAIR: string; HEAD: string; HEAD_AT: { x: number; y: number; z: number };
  CULT: { quest: string; both: number; handedOn: number };
  RIGHT: { quest: string; may: number; lost: number }; LIST: string; CATTLE: string[] }
const load = async (): Promise<Mod> => await import(join(DIR, FILE)) as Mod;

test('s2454 imports, has a unique id and one JOURNEY.md row', { skip }, async () => {
  const m = await load();
  assert.equal(typeof m.default, 'function');
  assert.equal(m.managedPeer, true);
  assert.deepEqual(readdirSync(DIR).filter((x) => x.startsWith('s2454-')), [FILE]);
  assert.equal(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8').split('\n').filter((l) => l.startsWith(`| s2454 | ${FILE} |`)).length, 1);
});

test('s2454: the right and the cattle are the game\'s', { skip: skip || (MW ? false : 'no retail master under play/mwdata') }, async () => {
  const m = await load();
  const { readRecords, zstr, sub, decode } = await import(join(import.meta.dirname, '..', 'tools', 'esm-reader.mjs')) as {
    readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b?: Buffer) => string;
    sub: (r: unknown, k: string) => Buffer | undefined; decode: (b: Buffer) => string };
  let cattle = '', list: string[] = [];
  const at: { id: string; pos: number[] }[] = [], scriptOf = new Map<string, string>();
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) {
    const id = zstr(sub(r, 'NAME')).toLowerCase();
    if (r.type === 'NPC_') scriptOf.set(id, zstr(sub(r, 'SCRI')).toLowerCase());
    else if (r.type === 'LEVC' && id === m.LIST) list = r.subs.filter(([k]) => k === 'CNAM').map(([, v]) => zstr(v).toLowerCase());
    else if (r.type === 'SCPT' && zstr(sub(r, 'SCHD')!.subarray(0, 32)).toLowerCase() === 'cattlescript') cattle = decode(sub(r, 'SCTX')!);
    else if (r.type === 'CELL' && id === m.LAIR.toLowerCase()) {
      // Only what stands in the lair: a reference's own NAME comes before its DATA (24 bytes: place and turn).
      let ref = '';
      for (const [k, v] of r.subs.slice(1)) {
        if (k === 'NAME') ref = zstr(v).toLowerCase();
        else if (k === 'DATA' && v.length === 24 && ref) at.push({ id: ref, pos: [0, 4, 8].map((o) => v.readFloatLE(o)) });
      }
    }
  }
  assert.match(cattle, new RegExp(`GetJournalIndex "${m.RIGHT.quest}" == ${m.RIGHT.may} \\)\\s*Journal "${m.RIGHT.quest}" ${m.RIGHT.lost}\\b`, 'i'));
  assert.deepEqual([...list].sort(), [...m.CATTLE].sort());
  for (const c of m.CATTLE) assert.equal(scriptOf.get(c), 'cattlescript', c);

  const head = at.find((x) => x.id === m.HEAD);
  assert.ok(head, `${m.HEAD} stands in ${m.LAIR}`);
  const far = (p: number[]): number => Math.hypot(p[0]! - m.HEAD_AT.x, p[1]! - m.HEAD_AT.y, p[2]! - m.HEAD_AT.z);
  assert.ok(far(head.pos) < 32, 'the place both are put is beside her');
  assert.ok(at.filter((x) => x.id === m.LIST && far(x.pos) < 1000).length >= 2, 'two of the cattle are close by');
});

/* eslint-disable @typescript-eslint/no-explicit-any */
test('s2454: the control is a step the server hands on, and what one of two admits (130) is not', { skip: skip || storySkip() }, async () => {
  const { CULT } = await load();
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as any;
  const { scan } = await import('../tools/scan-quests.mjs' as string) as any;
  const got = scan(defaultContentList(MW!)), tables = buildEffectTables(got.refEffects as never, got.quests as never);
  const friend = (from: number, to: number): number | undefined => {
    const s = creditServer(['writer', 'friend'], tables);
    s.setJournal('writer', CULT.quest, from); s.setJournal('friend', CULT.quest, from);
    return s.write('writer', CULT.quest, to).friend!.stage;
  };
  assert.equal(friend(CULT.both, CULT.handedOn), CULT.handedOn);
  // 120 hangs on a death and is each one's own; credit passes over no such step (opposite-sides.md: no fault, once taken for one).
  for (const from of [70, 80, 90, 110]) assert.equal(friend(from, 130), from, `from ${from}`);
});
