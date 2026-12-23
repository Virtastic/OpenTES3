// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1414: the REPORT-ONLY scan for characters inflated by the relog bug (e5d4e5d4a): a learned
// ability (a vampire's) counted again on every login. Synthetic players.db: an inflated vampire, a
// clean one, a birth-sign-only character; the tool never writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = dirname(fileURLToPath(import.meta.url));
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { ContentTable } from '../src/core/content-table';
import { scanCharacter, type AbilityMap } from '../src/core/abilityinflation';
import type { PlayerDoc } from '../src/persist/playerstore';

const TABLE = {
  races: { 'dark elf': {
    male: { strength: 40, intelligence: 40, willpower: 30, agility: 40, speed: 50, endurance: 40, personality: 30, luck: 40 },
    female: { strength: 40, intelligence: 40, willpower: 30, agility: 40, speed: 50, endurance: 30, personality: 40, luck: 40 },
    skills: { destruction: 10, shortblade: 10, longblade: 5 } } },
  classes: { acrobat: { attributes: ['agility', 'endurance'], specialization: 2,
    major: ['acrobatics', 'athletics', 'marksman', 'sneak', 'unarmored'],
    minor: ['speechcraft', 'alteration', 'spear', 'handtohand', 'lightarmor'] } },
  birthsigns: { mooncalf: ['mooncalf ability', "lover's kiss"] },
  spells: { 'mooncalf ability': { mag: 25, dur: 0, t: 1 }, 'vampire attributes': { mag: 20, dur: 0, t: 1 }, 'vampire skills': { mag: 30, dur: 0, t: 1 } },
  effects: { 'mooncalf ability': [[79, 3]], 'vampire attributes': [[79, 0], [79, 2], [79, 4]] },
};
const ABILITIES: AbilityMap = {
  'mooncalf ability': [{ kind: 'attribute', stat: 'agility', mag: 25 }],
  'vampire attributes': [{ kind: 'attribute', stat: 'strength', mag: 20 }, { kind: 'attribute', stat: 'willpower', mag: 20 }, { kind: 'attribute', stat: 'speed', mag: 20 }],
  'vampire skills': [{ kind: 'skill', stat: 'athletics', mag: 30 }, { kind: 'skill', stat: 'sneak', mag: 30 }],
};
// Dark Elf male Acrobat creation: str 40 int 40 will 30 agi 50 speed 50 end 50 pers 30 luck 40; athletics 30, sneak 35.
const BASE = { strength: 40, intelligence: 40, willpower: 30, agility: 50, speed: 50, endurance: 50, personality: 30, luck: 40 };
const app = (name: string, birthsign?: string) => ({ race: 'dark elf', head: 'h', hair: 'h', isMale: true, name, class: 'acrobat', ...(birthsign ? { birthsign } : {}) });
const doc = (name: string, level: number, attributes: Record<string, number>, skills: Record<string, number>, spells: string[], birthsign?: string): PlayerDoc =>
  ({ appearance: app(name, birthsign), stats: { level, attributes, skills }, spells } as PlayerDoc);

const FIXTURE: Record<string, PlayerDoc> = {
  // three relogs: the +20 and the +30 are held four times
  inflated: doc('Inflated', 1, { ...BASE, strength: 40 + 80, willpower: 30 + 80, speed: 50 + 80 }, { athletics: 30 + 120, sneak: 35 + 120 }, ['vampire attributes', 'vampire skills']),
  clean: doc('Clean', 1, { ...BASE, strength: 60, willpower: 50, speed: 70 }, { athletics: 60, sneak: 65 }, ['vampire attributes', 'vampire skills']),
  lover: doc('Lover', 1, { ...BASE, agility: 75 }, { athletics: 30 }, ['mooncalf ability', "lover's kiss"], 'Mooncalf'),
  attrsonly: doc('AttrsOnly', 1, { ...BASE, strength: 40 + 80, willpower: 30 + 80, speed: 50 + 80 }, { athletics: 30 }, ['vampire attributes']),
  // level 10: +40 on each attribute from honest level-ups could hide two whole 20s
  leveled: doc('Leveled', 10, { ...BASE, strength: 40 + 20 + 40, willpower: 30 + 20 + 40, speed: 50 + 20 + 40 }, { athletics: 60, sneak: 65 }, ['vampire attributes', 'vampire skills']),
  // level 10, one attribute pins the count: Willpower at creation + 20 says the ability is held once
  pinned: doc('Pinned', 10, { ...BASE, strength: 40 + 20 + 40, willpower: 30 + 20, speed: 50 + 20 }, { athletics: 60, sneak: 65 }, ['vampire attributes', 'vampire skills']),
  plain: doc('Plain', 3, BASE, { athletics: 30 }, ['fireball']),
};

async function table(): Promise<ContentTable> {
  const dir = mkdtempSync(join(tmpdir(), 'inflscan-'));
  writeFileSync(join(dir, 'content-table.json'), JSON.stringify(TABLE));
  return ContentTable.load(dir);
}

test('OT3-1414: an inflated vampire: attributes unambiguous, the skills a range', async () => {
  const t = await table();
  const f = scanCharacter(t, ABILITIES, 'inflated', FIXTURE.inflated!)!;
  assert.equal(f.status, 'inflated');
  assert.deepEqual(f.learned, ['vampire attributes', 'vampire skills']);
  const str = f.stats.find((s) => s.stat === 'strength')!;
  assert.deepEqual([str.creation, str.stored, str.perApplication, str.appliedMin, str.appliedMax, str.excessMin, str.excessMax, str.certainty], [40, 120, 20, 4, 4, 60, 60, 'unambiguous']);
  // a skill's honest rise (to 100) hides up to two applications of 30: 150 = 30 + 30 x 4, but 2..4 fit
  const ath = f.stats.find((s) => s.stat === 'athletics')!;
  assert.deepEqual([ath.stored, ath.appliedMin, ath.appliedMax, ath.excessMin, ath.excessMax, ath.certainty], [150, 2, 4, 30, 90, 'unclear']);
  assert.equal(f.certainty, 'unclear');
  assert.deepEqual(f.suspectedExcess.filter((e) => e.kind === 'attribute').map((e) => [e.stat, e.excessMin, e.excessMax]).sort(), [['speed', 60, 60], ['strength', 60, 60], ['willpower', 60, 60]]);
  const a = scanCharacter(t, ABILITIES, 'attrsonly', FIXTURE.attrsonly!)!;
  assert.deepEqual([a.status, a.certainty], ['inflated', 'unambiguous'], 'attributes alone at level 1 are exact');
});

test('OT3-1414: a clean vampire and a birth-sign-only character are not inflated', async () => {
  const t = await table();
  const c = scanCharacter(t, ABILITIES, 'clean', FIXTURE.clean!)!;
  assert.deepEqual([c.status, c.certainty, c.suspectedExcess.length], ['clean', 'unambiguous', 0]);
  assert.equal(scanCharacter(t, ABILITIES, 'lover', FIXTURE.lover!), undefined, 'creation\'s own ability is not learned');
  assert.equal(scanCharacter(t, ABILITIES, 'plain', FIXTURE.plain!), undefined);
});

test('OT3-1414: level-ups that could hide a whole application leave it unclear, with a range; one pinning stat settles it', async () => {
  const t = await table();
  const f = scanCharacter(t, ABILITIES, 'leveled', FIXTURE.leveled!)!;
  assert.deepEqual([f.certainty, f.status], ['unclear', 'suspected']);
  const str = f.stats.find((s) => s.stat === 'strength')!;
  assert.deepEqual([str.certainty, str.appliedMin, str.appliedMax, str.excessMin, str.excessMax], ['unclear', 1, 3, 0, 40]);
  const p = scanCharacter(t, ABILITIES, 'pinned', FIXTURE.pinned!)!;
  assert.deepEqual([p.status, p.certainty], ['clean', 'unambiguous'], 'Willpower and Speed hold it once, so Strength rose by level-ups');
});

test('OT3-1414: the CLI reports a players.db copy and never writes it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'inflscan-cli-'));
  writeFileSync(join(dir, 'content-table.json'), JSON.stringify(TABLE));
  writeFileSync(join(dir, 'abilities.json'), JSON.stringify(ABILITIES));
  const dbPath = join(dir, 'players.db');
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE players (key TEXT PRIMARY KEY, doc TEXT NOT NULL)');
  const ins = db.prepare('INSERT INTO players (key, doc) VALUES (?, ?)');
  for (const [k, d] of Object.entries(FIXTURE)) ins.run(k, JSON.stringify(d));
  db.close();
  const sha = () => createHash('sha256').update(readFileSync(dbPath)).digest('hex');
  const before = sha(), mtime = statSync(dbPath).mtimeMs;
  const r = spawnSync(process.execPath, ['--import', 'tsx', join(HERE, '..', 'tools', 'scan-ability-inflation.mjs'), dbPath, '--abilities', join(dir, 'abilities.json')],
    { encoding: 'utf8', cwd: join(HERE, '..') });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout) as { writes: boolean; summary: Record<string, number>; characters: { charId: string; status: string; certainty: string }[] };
  assert.equal(out.writes, false);
  assert.deepEqual(out.characters.map((c) => [c.charId, c.status, c.certainty]), [['attrsonly', 'inflated', 'unambiguous'], ['clean', 'clean', 'unambiguous'], ['inflated', 'inflated', 'unclear'], ['leveled', 'suspected', 'unclear'], ['pinned', 'clean', 'unambiguous']]);
  assert.equal(out.summary.players, 7);
  assert.equal(sha(), before, 'players.db is byte-identical');
  assert.equal(statSync(dbPath).mtimeMs, mtime);
  assert.equal(existsSync(`${dbPath}-wal`), false);
  const bad = spawnSync(process.execPath, ['--import', 'tsx', join(HERE, '..', 'tools', 'scan-ability-inflation.mjs'), '--help'], { encoding: 'utf8', cwd: join(HERE, '..') });
  srcMatch(bad.stderr, /never writes/);
});

test('OT3-1414: the retail masters give the vampire abilities (skipped without play/mwdata)', async (t) => {
  const dir = process.env.OMW_MWDATA ?? join(HERE, '..', '..', 'play', 'mwdata');
  if (!existsSync(join(dir, 'Morrowind.esm'))) return t.skip('no retail data');
  // @ts-ignore -- a plain .mjs tool, no declaration file
  const { abilitiesFromEsms } = await import('../tools/scan-ability-inflation.mjs') as { abilitiesFromEsms: (f: string[]) => AbilityMap };
  const a = abilitiesFromEsms([join(dir, 'Morrowind.esm')]);
  assert.deepEqual(a['vampire attributes']!.map((e) => `${e.stat}+${e.mag}`), ['strength+20', 'willpower+20', 'speed+20']);
  assert.equal(a['vampire skills']!.length, 8);
  assert.ok(a['vampire skills']!.every((e) => e.kind === 'skill' && e.mag === 30));
  assert.deepEqual(a['mooncalf ability'], [{ kind: 'attribute', stat: 'agility', mag: 25 }]);
});
