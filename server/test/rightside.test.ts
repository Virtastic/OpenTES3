// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3764: A SCENARIO SETS A THING WHERE IT COUNTS. The simulator has the people, the creatures and every player's health.
// A line of MWScript run by the mwscript: hook is a line of a conversation, and no order (mwmp/puppets.cpp ordersPuppet): it
// changes health, skills, spells or the Fight of a person on that page alone, and the page then reads its own number back.
// `sethp:5` takes nothing from a player either: the server takes no loss from a page. The right way, with the check that it
// arrived, is wasm-build/mp-scenarios/_orders.mjs. KNOWN is what was there before; it may only get shorter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const DIR = join(fileURLToPath(new URL('.', import.meta.url)), '../../wasm-build/mp-scenarios');
const skip = existsSync(DIR) ? false : 'no scenarios here';

const STAT = 'Strength|Intelligence|Willpower|Agility|Speed|Endurance|Personality|Luck|Block|Armorer|MediumArmor|HeavyArmor|BluntWeapon|LongBlade|Axe|Spear|Athletics|Enchant|Destruction|Alteration|Illusion|Conjuration|Mysticism|Restoration|Alchemy|Unarmored|Security|Sneak|Acrobatics|LightArmor|ShortBlade|Marksman|Mercantile|Speechcraft|HandToHand|Resist\\w+';
const VERB = `(?:Set|Mod|ModCurrent)(?:Health|Magicka|Fatigue)|(?:Set|Mod)(?:Fight|Flee|Alarm|Hello|${STAT})|AddSpell|RemoveSpell|AiWander|ExplodeSpell`;
/** These take nothing after them and are common words besides: only where a line is run. */
const BARE = 'StopCombat|Resurrect|BecomeWerewolf|UndoWerewolf';
/** The verb as the first word of a line of script: after a quote, a colon, an arrow. What stands before the arrow is its target. */
const LINE = new RegExp(`(?:([\\w"'}\\]]+) ?-> ?|["'\`:] ?)(?:(${VERB}) +(?=[-"'$\\w])|(${BARE})(?=["'\`]))`, 'gi');
const PLAYER = /^["']*player["']*$/i;

/** What this source sets on its own page only: "<what>" for each. */
function pageOnly(source: string): string[] {
  const out: string[] = [];
  for (const raw of source.split('\n')) {
    if (/^\s*(\/\/|\*|\/\*)/.test(raw)) continue;
    const line = raw.replace(/\s\/\/ .*$/, '');
    if (/ctx\.log\(|\bseam\(|assert\b|throw |f\.add\(|fault\(/.test(line) && !/runLine\(|\.cmd\(/.test(line)) continue; // words, not a line of script
    const runs = /runLine\(|mwscript:/.test(line);
    if (!/mwscriptas:|\border(As)?\(|Player->\$\{/.test(line)) for (const m of line.matchAll(LINE)) if (!PLAYER.test(m[1] ?? '') && (m[2] || runs)) out.push((m[2] ?? m[3])!);
    for (const m of line.matchAll(/\bsethp:(\d+)(?!\d|\.)/g)) if (Number(m[1]) < 25) out.push(`sethp:${m[1]}`);
    for (const m of line.matchAll(/["'`](killnpc|selfcast):/g)) out.push(m[1]!);
  }
  return out;
}

/** What was there on 25 December 2026, and why it may stay. */
const KNOWN: Record<string, string[]> = {
  s178: ['sethp:21'], // no simulator: the page's health counts
  s20: ['sethp:0'], // the same
  s21: ['sethp:21'], // the same
  s40: ['killnpc'], // the same
  s1701: ['SetFight'], // skipped unless OMW_TRY_UNREACHABLE=1; that Fight never reaches the simulator
  s1921: ['selfcast'], // a light on the page, and the page's memory is what is measured
  s1934: ['sethp:1'], // to list: C falls no sooner for it
  s2020: ['selfcast'], // her speed is the page's own
  s2035: ['AiWander'], // a follower told to stay: companion.lua tells the server
  s2041: ['killnpc'], // tidying up between two assassins of different names
  s2228: ['*'], // tables of lines, sent by mwscriptas:
  s2491: ['*'], // the same
  s2374: ['sethp:5'], // to list: her kill comes no sooner for it
  s2381: ['sethp:5'], // on purpose the page's alone: with health really at 5 the stairs would open the way again after the reload
  s728: ['ModFight', 'StopCombat'], // its check "Fight is back at 30" cannot fail: the page reads its own number. No verdict rests on it; to mend after 1 January
  s963: ['setfight'], // the line of the game's own choice, run as the game runs it
};

test('the old way is seen, and the right one is let through', () => {
  const old = ["await runLine(ctx, a, WHO, 'SetHealth 600');", 'await a.cmd(`mwscript:${THUG}:SetFight 100`);', 'await runLine(ctx, a, via, `"${WHO}"->ModCurrentHealth -5`);', "await a.cmd('sethp:5');", 'const LINES = ["SetSneak 100"];',
    'await a.cmd(`killnpc:${REC}`);', "seam(ctx, a, 'x'); await runLine(ctx, a, WHO, 'StopCombat');"];
  for (const l of old) assert.equal(pageOnly(l).length, 1, l);
  const right = ["await orderAs(ctx, a, ORDER_SCRIPT, WHO, 'SetHealth 600', 'stat');", 'await a.cmd(`mwscriptas:${S}:${WHO}:SetHealth 600`);', "await runLine(ctx, a, via, 'Player->ModCurrentHealth -1000');", 'await a.cmd(`sethp:${full}`);', "await a.cmd('sethp:300');",
    "// runLine(ctx, a, WHO, 'SetHealth 600')", "seam(ctx, a, 'SetHealth 3000 on her');", "await runLine(ctx, a, WHO, 'ModDisposition 50');", "await runLine(ctx, a, via, '\"player\"->AddSpell \"x\"');"];
  for (const l of right) assert.deepEqual(pageOnly(l), [], l);
});

test('no new scenario sets on its page only what the simulator has', { skip }, () => {
  const wrong: string[] = [], gone: string[] = [], off: string[] = [];
  for (const f of readdirSync(DIR).filter((n) => /^(s\d+-|_).*\.mjs$/.test(n))) {
    const source = readFileSync(join(DIR, f), 'utf8'), id = /^s\d+/.exec(f)?.[0] ?? f, found = pageOnly(source), known = [...KNOWN[id] ?? []];
    if (id !== f && /\b(orderAs|weaken|strengthen)\(ctx/.test(source) && !/SCRIPT_CLASSES_RULES|scriptClasses = true/.test(source)) off.push(id);
    if (known[0] === '*') continue;
    for (const w of found) { const i = known.findIndex((k) => k.toLowerCase() === w.toLowerCase()); if (i < 0) wrong.push(`${f}: ${w}`); else known.splice(i, 1); }
    if (known.length) gone.push(`${id}: ${known.join(', ')}`);
  }
  assert.equal(wrong.length, 0, `set on the page only (the simulator never hears of it): ${wrong.slice(0, 10).join('; ')}. Use _orders.mjs: orderAs, weaken, strengthen, loseHealth`);
  assert.deepEqual(off, [], 'orders are only made with [sharing] scriptClasses on');
  assert.equal(gone.length, 0, `no longer there, take it out of KNOWN: ${gone.slice(0, 10).join('; ')}`);
});
