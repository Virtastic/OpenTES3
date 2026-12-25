// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1571: a thing (an activator, a light) that a script on the player's page lays down exists on that page only (it is
// never reported, finding 120), so its own script has to run there: the smoke of Hircine's hunt never went away with script classes on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error plain ESM tool, no types
import { load, scan, scriptTextHash } from '../tools/scan-quests.mjs';

const MW = process.env.OMW_MWDATA ?? new URL('../../play/mwdata', import.meta.url).pathname;
const FILES = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MW, f));
const SMOKE = ['sprigganeffect', 'wereeffectscript'];
const overrides = JSON.parse(readFileSync(new URL('../tools/script-class-overrides.json', import.meta.url), 'utf8')).overrides as Record<string, { run: string; textHash?: string }>;

test('1571: the smoke runs on every engine', () => {
  for (const id of SMOKE) assert.equal(overrides[id]?.run, 'both', id);
});

test('1571 on retail: nothing a page lays down waits for a script that runs on the simulator only', { skip: !FILES.every(existsSync) && 'retail ESMs absent' }, () => {
  type Db = { scripts: Map<string, string>; kinds: Map<string, string>; dials: Map<string, { infos: Map<string, { result?: string }> }> };
  const db = load(FILES) as Db;
  const classes = (scan(FILES) as { scriptClasses: Record<string, { run: string; attachedTo?: string[] }> }).scriptClasses;
  const scriptOf = new Map(Object.entries(classes).flatMap(([id, c]) => (c.attachedTo ?? []).map((o) => [o, id] as const)));
  const onPage: [string, string][] = [...db.scripts].filter(([id]) => classes[id]?.run !== 'world').map(([id, text]) => [id, text]);
  for (const [dial, d] of db.dials) for (const i of d.infos.values()) if (i.result) onPage.push([`info:${dial}`, i.result]);
  const laid = new Map<string, string>();
  for (const [from, text] of onPage) {
    for (const m of text.replace(/;.*/g, '').matchAll(/\b(?:placeitemcell|placeitem|placeatpc|placeatme)[\s,]+(?:"([^"]+)"|([^\s,]+))/gi)) laid.set((m[1] ?? m[2])!.toLowerCase(), from);
  }
  const things = [...laid].filter(([o]) => ['ACTI', 'LIGH', 'STAT', 'DOOR', 'CONT'].includes(db.kinds.get(o) ?? ''));
  assert.ok(things.some(([o]) => scriptOf.get(o) === 'wereeffectscript') && things.some(([o]) => scriptOf.get(o) === 'sprigganeffect'), 'the scan sees them laid');
  const lost = things.filter(([o]) => scriptOf.has(o) && classes[scriptOf.get(o)!]!.run === 'world').map(([o, from]) => `${o} (${scriptOf.get(o)}) laid by ${from}`);
  assert.deepEqual(lost, []);
  for (const id of SMOKE) assert.equal(scriptTextHash(db.scripts.get(id)), overrides[id]!.textHash, id);
});
