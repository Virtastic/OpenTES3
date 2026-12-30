// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2371 (findings 2270, 684, 2332) without a browser: the switches as config.ts writes them, and who stands where. Her line is s2362plan.test.ts's, Lette's s2366plan.test.ts's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { DIR, MW, dist, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { loadConfig } from '../src/config';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

type Switch = [section: string, key: string, off: string, on: string];
const file = scenarioFile('s2371'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');

test('s2371: which parts are played, and each begins with the switches off', { skip: gone }, async () => {
  const m = await checkParts('s2371') as unknown as { SWITCHES: Switch[]; serverRules: string; NEEDS: Record<string, unknown> };
  const { known } = await scenarioExports(join(DIR, '_switch.mjs')) as unknown as { known(s: Switch): boolean };
  for (const s of m.SWITCHES) if (known(s)) srcMatch(m.serverRules, new RegExp(`${s[1]} = ${s[2]}`), `${s[1]} is off at the start`);
});

test('a switch is turned in config.toml, there and back, and the server reads it', { skip: gone }, async (t) => {
  const { SWITCHES } = await scenarioExports(file!) as unknown as { SWITCHES: Switch[] };
  const { known, rulesOff, turned } = await scenarioExports(join(DIR, '_switch.mjs')) as unknown as { known(s: Switch): boolean; rulesOff(s: Switch[]): string; turned(text: string, s: Switch[], on: boolean): string };
  const mine = SWITCHES.filter(known), off = `[server]\nport = 1\n[rules]\n${rulesOff(SWITCHES).replace(/\[rules\]\n/g, '')}pvp = true\n`, on = turned(off, mine, true);
  assert.ok(mine.length > 0);
  for (const [, key, , yes] of mine) assert.ok(on.includes(`\n${key} = ${yes}\n`), key);
  assert.equal(turned(on, mine, false), off);
  assert.throws(() => turned('[rules]\n', mine, true), /has no/);
  const dir = mkdtempSync(join(tmpdir(), 's2371-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'config.toml'), on);
  const rules = loadConfig(dir).rules as unknown as Record<string, unknown>;
  for (const [, key, , yes] of mine) assert.equal(JSON.stringify(rules[key]), yes);
});

test('nobody is "gone" from a page that shows nobody (_phase.mjs goneExpr)', { skip: gone }, async () => {
  const { goneExpr, deadOrGoneExpr } = await scenarioExports(join(DIR, '_phase.mjs')) as unknown as Record<string, (rec: string) => string>;
  const says = (expr: string, probe: object, off: object = {}): unknown => runInNewContext(expr, { window: { omw: { state: { actorProbe: JSON.stringify(probe), actorProbeOff: JSON.stringify(off) } } } });
  const row = { x: 0, y: 0, z: 0 };
  for (const e of [goneExpr!('lette'), deadOrGoneExpr!('lette')]) {
    assert.equal(says(e, {}), false, 'an empty list');
    assert.equal(says(e, { fargoth: row }), true, 'others are there');
    assert.equal(says(e, {}, { lette: { enabled: false } }), true, 'she lived there alone and is hidden');
    assert.equal(says(e, { lette: row, fargoth: row }), false, 'she stands there');
  }
  assert.equal(says(deadOrGoneExpr!('lette'), { lette: { ...row, dead: true } }), true, 'her body, and nobody else');
});

test('s2371: Ranis Athrys stands in the guild, alone of her name', { skip }, async () => {
  const { RANIS } = await scenarioExports(file!) as unknown as { RANIS: { who: string; at: { x: number; y: number; z: number } } };
  const { db } = await retail(), [home, more] = placesOf(db, RANIS.who);
  assert.ok(home && !more && home.cell === 'balmora, guild of mages' && dist(home.pos!, RANIS.at) < 10, `${home?.cell} ${home?.pos}`);
});
