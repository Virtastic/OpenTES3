// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2599: what two friends play first when the night has no room for every plan (wasm-build/mp-scenarios/_qmorder.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..'), MP = join(ROOT, 'wasm-build', 'mp-scenarios');
const skip = existsSync(join(MP, '_qmorder.mjs')) ? false : 'wasm-build/ is not in this build context';
const DATA = process.env['OMW_MWDATA'] ?? join(ROOT, 'play', 'mwdata');
const retail = skip || (existsSync(join(DATA, 'Bloodmoon.esm')) ? false : 'no retail files');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const load = async (f: string): Promise<Any> => import(pathToFileURL(join(MP, f)).href);
const plan = (id: string, line: string, step: object = {}): Any => ({ id, line, kind: 'quest', exp: 'morrowind', class: 'talk', steps: [{ act: 'talk', stage: 10, npc: `n-${id}`, cell: 'hall', ...step }] });

test('two friends play the last findings first, then the main quests, the ends of each faction, deaths, escorts, choices, and plain talk last', { skip }, async () => {
  const { orderFor } = await load('s2073-quest-matrix-fast.mjs'), { pack } = await load('_qmfast.mjs');
  const plans = [plan('talk', 'side'), plan('choice', 'side', { choices: [{ n: 1 }] }), plan('escort', 'temple', { escort: true }), plan('death', 'hlaalu', { act: 'kill' }),
    plan('mt_grandmaster', 'morag tong'), plan('bm_bearhunt1', 'side'), plan('a2_x', 'main'), plan('co_10', 'east empire company'), plan('stuck', 'main')];
  const foot = Object.fromEntries(plans.map((p) => [p.id, { clash: {}, needs: [], kills: [], ...(p.id === 'escort' ? { last: 'an escort' } : {}) }]));
  const solo = new Map([['stuck', { attempts: [{ row: { blocked: true, blockedAt: 10, why: 'he does not offer it', seams: [] } }] }]]);
  const ids = (mode: string): string[][] => { const { orderOf, fill } = orderFor(mode, foot, () => 1, solo); return pack(plans, foot, { size: 10, tierOf: orderOf, fill }).map((b: Any) => b.plans.map((p: Any) => p.id)); };
  assert.deepEqual(ids('party').map((b) => b.slice().sort()), [['co_10'], ['a2_x', 'bm_bearhunt1'], ['mt_grandmaster'], ['death'], ['escort'], ['choice'], ['talk'], ['stuck']]);
  assert.deepEqual(ids('pair').flat().slice().sort(), plans.map((p) => p.id).sort());
  assert.deepEqual([orderFor('pair', foot, () => 1, solo).fill, orderFor('solo', foot, () => 1).fill], [[6, 7], []], 'strangers and one alone keep their order');
  assert.equal(orderFor('pair', foot, () => 1, solo).orderOf(plans[6]), 7);
});

test('the real plans for two friends: every one once, no two on a character that cannot follow each other, and every name of the order is a plan', { skip: retail }, async () => {
  const { orderFor } = await load('s2073-quest-matrix-fast.mjs'), { mayFollow, pack } = await load('_qmfast.mjs'), o = await load('_qmorder.mjs');
  const dir = tmpDir('qm-order-'), node = (...a: string[]): unknown => execFileSync(process.execPath, a, { cwd: ROOT, stdio: 'pipe', maxBuffer: 1 << 26 });
  node('server/tools/quest-plans.mjs', '--out-dir', dir, '--data-dir', DATA);
  node('server/tools/quest-foot.mjs', '--plans', join(dir, 'plans.json'), '--out', join(dir, 'foot.json'), '--data-dir', DATA);
  const plans = (JSON.parse(readFileSync(join(dir, 'plans.json'), 'utf8')).plans as Any[]).filter((p) => p.steps.length), foot = JSON.parse(readFileSync(join(dir, 'foot.json'), 'utf8'));
  const known = new Set(plans.map((p) => p.id));
  assert.deepEqual([...o.FRONT, ...o.MAIN_TOO, ...Object.values(o.LADDER_ENDS).flat()].filter((id) => !known.has(id as string)), []);
  const { orderOf, fill } = orderFor('party', foot, () => 1), bundles = pack(plans, foot, { size: 10, tierOf: orderOf, fill }) as { plans: Any[] }[];
  const played = bundles.flatMap((b) => b.plans.map((p) => p.id as string));
  assert.deepEqual([played.length, new Set(played).size], [plans.length, plans.length], 'each once');
  for (const b of bundles) for (const [i, p] of b.plans.entries()) for (const q of b.plans.slice(0, i)) assert.ok(mayFollow(foot, q.id, p.id), `${p.id} after ${q.id}`);
  const groups = bundles.map((b) => o.partyGroup(b.plans[0], foot) as number);
  assert.deepEqual(groups, groups.slice().sort((a, b) => a - b), 'group after group');
  const count = [1, 2, 3, 4, 5].map((g) => plans.filter((p) => o.partyGroup(p, foot) === g).length);
  assert.ok(count[0] === 5 && count[1]! > 100 && count[2] === Object.values(o.LADDER_ENDS).flat().length && count[3]! > 300 && count[4]! > 100, count.join());
});
