// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1240 trains two players with one trainer through the real Training window. This pins,
// without a browser: the scenario's shape (its id alone, the managed peer, a frozen clock so a jump
// on B is A's session, a relog and a restart, a JOURNEY.md row), the skill-name mapping the bot
// needs (the window lists names, bot:train: and skillof: take ids), every hook it sends being one
// player.lua or questbot.lua parses, the server log event it reads being one the server writes, and
// on the retail master (skipped without it) that Elone trains, stands in Arrille's Tradehouse and
// offers the three skills the comment names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MW, ROOT, SCEN_DIR, SERVICE, morrowind, topSkills } from './esmfacts';

const FILE = join(SCEN_DIR, 's1240-training-two-players.mjs');
const LIB = join(SCEN_DIR, '_systems.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
interface S1240 { SHOP: string; TRAINER: string; PURSE: string; PILES: number; MA: number; MB: number; managedPeer: boolean; serverRules: string }
interface Lib { skillIdOf: (n: string) => string; NOISE: RegExp; MARK: string }

test('s1240: one scenario of that id, managed peer, frozen clock, relog + restart, JOURNEY.md row', { skip }, async () => {
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => /^s1240-/.test(f)), ['s1240-training-two-players.mjs']);
  const s = await import(pathToFileURL(FILE).href) as S1240;
  assert.equal(s.managedPeer, true);
  assert.match(s.serverRules, /\[time\]\s*scale = 0/, 'the shared sky is frozen, so a jump on B can only be A\'s session');
  assert.notEqual(s.MA, s.MB, 'the two characters carry different marker values');
  assert.ok(s.PILES * 100 >= 1500, 'enough gold for three sessions');
  const src = readFileSync(FILE, 'utf8');
  for (const step of [/relogFresh\(ctx, a, 'tr-a'/, /restartAndRejoin\(ctx, \[a, b\]\)/, /Promise\.all\(\[trainOnce\(ctx, a,[^\]]*trainOnce\(ctx, b,/]) assert.match(src, step);
  assert.match(src, /'time\.personal'/);
  // The row alone (a failed match on the whole file would print all of it).
  const row = readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').split('\n').find((l) => l.startsWith('| s1240 | '));
  assert.ok(row, 'JOURNEY.md has the s1240 row naming OT3-1030');
  assert.match(row, /^\| s1240 \| s1240-training-two-players\.mjs \|.*OT3-1030/);
});

test('s1240: the Training window\'s skill names map onto the engine\'s skill ids', { skip }, async () => {
  const { skillIdOf } = await import(pathToFileURL(LIB).href) as Lib;
  const want: Record<string, string> = { 'long blade': 'longblade', 'medium armor': 'mediumarmor', athletics: 'athletics',
    'hand-to-hand': 'handtohand', 'Blunt Weapon': 'bluntweapon', 'short blade': 'shortblade', 'light armor': 'lightarmor' };
  for (const [name, id] of Object.entries(want)) assert.equal(skillIdOf(name), id, name);
});

test('s1240: every hook it sends is parsed, and the server writes the event it reads', { skip }, () => {
  const lua = (f: string) => readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', f), 'utf8');
  const player = lua('player.lua'), bot = lua('questbot.lua');
  for (const h of ['skillof', 'give', 'gvar', 'bot']) assert.ok(player.includes(`'^${h}`), `player.lua parses no ${h}:`);
  for (const h of ['train', 'service', 'talk', 'disp']) assert.ok(bot.includes(`'^${h}:`), `questbot.lua parses no ${h}:`);
  const m7 = readFileSync(join(ROOT, 'server', 'src', 'core', 'm7.ts'), 'utf8');
  assert.match(m7, /log\('info', 'time\.personal', \{ from: player\.name, hours/, 'the personal rest is logged with from and hours');
});

test('s1240 on the retail master: Elone trains in Arrille\'s Tradehouse, best at Long Blade, Medium Armor, Athletics', { skip: skip || (MW ? false : 'no retail Morrowind.esm') }, async () => {
  const s = await import(pathToFileURL(FILE).href) as S1240;
  const f = await morrowind();
  const npc = f.npcs.get(s.TRAINER);
  assert.ok(npc, `no NPC ${s.TRAINER}`);
  assert.ok(npc.services & SERVICE.Training, `${s.TRAINER} offers no Training`);
  assert.deepEqual(topSkills(npc).map(([n]) => n).sort(), ['Athletics', 'Long Blade', 'Medium Armor']);
  const placed = f.refs.filter((r) => r.id === s.TRAINER).map((r) => r.cell);
  assert.deepEqual(placed, [s.SHOP], `${s.TRAINER} is placed in ${JSON.stringify(placed)}`);
});
