// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1185 joins A to Redoran and B to Telvanni by real dialogue and has each refused by the
// other Houses for its OWN House, then stands both in Indarys Manor, whose lord is there only for a
// non-Redoran. Its verdicts are twelve INFO ids (which House each refusal names, and the joins'
// menus) and bandenIndarysScript. This pins, without a browser, the scenario's shape and, on the
// retail masters (skipped without them), each INFO's speaker (or the speaker filter), PC faction,
// choice and result, the order (each refusal answers before the join menu), the script, and the
// halls' doors and placements.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1185-one-great-house-each.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const src = () => readFileSync(FILE, 'utf8');

test('s1185: one scenario of that id, one Great House each, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1185-/.test(f)), ['s1185-one-great-house-each.mjs']);
  const s = src();
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /join\(ctx, a, HALL\.redoran, 'redoran'[\s\S]*join\(ctx, b, HALL\.telvanni, 'telvanni'/, 'A joins Redoran, then B Telvanni');
  srcMatch(s, /WARN: \$\{c\.name\}: the real join did not make/, 'a refused real join falls back to the hook, logged');
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  srcMatch(journey, /^\| s1185 \| s1185-one-great-house-each\.mjs \|/m, 'JOURNEY.md has the s1185 row');
});

type Cond = { type: string; fn: string; cmp: string; name: string; value: number | null };
type Info = { id: string; actor?: string; faction?: string; cell?: string; result: string; pcFaction?: string; conds: Cond[] };

// key -> [topic, speaker (npc id, or 'telvanni' for Raven's faction-and-cell lines), PC faction, Choice, result]
const LINES: Record<string, [string, string, string | undefined, number | null, RegExp | null]> = {
  redoranMenu: ['join house redoran', 'neminda', undefined, null, /Choice/i],
  redoranJoin: ['join house redoran', 'neminda', undefined, 2, /PCJoinFaction "?Redoran"?/i],
  redoranHasTelvanni: ['join house redoran', 'neminda', 'telvanni', null, null],
  redoranHasHlaalu: ['join house redoran', 'neminda', 'hlaalu', null, null],
  redoranAlready: ['join house redoran', 'neminda', undefined, null, null],
  telvanniMenu: ['join house telvanni', 'telvanni', undefined, null, /Choice/i],
  telvanniSure: ['join house telvanni', 'telvanni', undefined, 2, /Choice/i],
  telvanniJoin: ['join house telvanni', 'telvanni', undefined, 1, /PCJoinFaction "?Telvanni"?/i],
  telvanniHasRedoran: ['join house telvanni', 'telvanni', 'redoran', null, null],
  telvanniHasHlaalu: ['join house telvanni', 'telvanni', 'hlaalu', null, null],
  hlaaluHasTelvanni: ['join house hlaalu', 'nileno dorvayn', 'telvanni', null, null],
  hlaaluHasRedoran: ['join house hlaalu', 'nileno dorvayn', 'redoran', null, null],
};

test('s1185 on the retail masters: the join and refusal lines, their order, Banden\'s script and the halls agree with the scenario', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => {
    dials: Map<string, { infos: Map<string, Info> }>; scripts: Map<string, string>; attached: Map<string, string[]>;
    refsById: Map<string, { refKey: string; cell: string }[]> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const { loadExtras } = await import('../tools/quest-plans.mjs' as string) as { loadExtras: (f: string[]) => { order: Map<string, { list: string[] }> } };
  const files = defaultContentList(MW!);
  const db = load(files);
  const ex = loadExtras(files);
  const s = src();
  const id = (k: string) => new RegExp(`\\b${k}: '(\\d+)'`).exec(s)![1]!;
  for (const [k, [topic, speaker, pcf, choice, result]] of Object.entries(LINES)) {
    const info = db.dials.get(topic)?.infos.get(id(k));
    assert.ok(info, `INFO ${k} (${id(k)}) is not in "${topic}"`);
    if (speaker === 'telvanni') {
      assert.equal(info.faction, 'telvanni', `INFO ${k} is a Telvanni Mouth's`);
      assert.equal(info.cell, 'sadrith mora, telvanni council house', `INFO ${k} is said in the council house`);
    } else assert.equal(info.actor, speaker, `INFO ${k} is said by ${info.actor}`);
    assert.equal(info.pcFaction, pcf, `INFO ${k}'s PC faction`);
    const ch = info.conds.find((c) => c.fn === '50');
    assert.equal(ch ? ch.value : null, choice, `INFO ${k}'s Choice filter`);
    if (result) srcMatch(info.result, result, `INFO ${k}: result ${JSON.stringify(info.result)}`);
    else if (pcf) assert.ok(!/PCJoinFaction/i.test(info.result), `INFO ${k} (a refusal) joins nobody`);
  }
  // Each "already in another House" refusal answers before the join menu.
  for (const [topic, refusals, menu] of [
    ['join house redoran', ['redoranHasTelvanni', 'redoranHasHlaalu', 'redoranAlready'], 'redoranMenu'],
    ['join house telvanni', ['telvanniHasRedoran', 'telvanniHasHlaalu'], 'telvanniMenu'],
    ['join house hlaalu', ['hlaaluHasTelvanni', 'hlaaluHasRedoran'], null],
  ] as const) {
    const order = ex.order.get(topic)!.list;
    if (menu) for (const r of refusals) assert.ok(order.indexOf(id(r)) < order.indexOf(id(menu)), `${r} answers before ${menu} in "${topic}"`);
    if (!menu) assert.ok(refusals.every((r) => order.indexOf(id(r)) < order.indexOf('1585629843039518751')), 'Nileno\'s refusals answer before his join menu');
  }
  // Banden Indarys: there for a non-Redoran only; placed once, in Indarys Manor.
  assert.deepEqual(db.attached.get('bandenindarysscript'), ['banden indarys']);
  srcMatch(String(db.scripts.get('bandenindarysscript')), /if \( CellChanged == 0 \)\s+Return[\s\S]*if \( GetPCRank "Redoran" == -1 \)\s+Enable\s+else\s+Disable/i);
  assert.deepEqual((db.refsById.get('banden indarys') ?? []).map((r) => r.cell), ['indarys manor']);
  // Halls: the doors the script lines run on, the joiners where the scenario looks for them.
  const halls = [...s.matchAll(/name: '([^']+)', at: \[[^\]]+\], via: '([^']+)'(?:, npc: '([^']+)')?/g)];
  assert.equal(halls.length, 4, 'four halls are read');
  for (const m of halls) {
    assert.ok((db.refsById.get(m[2]!) ?? []).some((r) => r.cell === m[1]!.toLowerCase()), `${m[2]} has a ref in "${m[1]}"`);
    if (m[3]) assert.deepEqual((db.refsById.get(m[3]) ?? []).map((r) => r.cell), [m[1]!.toLowerCase()], `${m[3]} is placed once, in "${m[1]}"`);
  }
});
