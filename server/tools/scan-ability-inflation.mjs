// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1414: REPORT-ONLY SCAN for characters inflated by the relog bug fixed in e5d4e5d4a
// (OT3-1382 follow-up): before release 8 every login counted a LEARNED ability's Fortify Attribute /
// Fortify Skill points again (a vampire: attributes +20 on three, skills +30 on eight, the clan's
// specials), on top of a stored base that already held them.
//
//   npx tsx server/tools/scan-ability-inflation.mjs <players.db | data dir> \
//        --data-files <dir with Morrowind.esm, Tribunal.esm, Bloodmoon.esm> | --abilities <json>
//        [--tables <dir with content-table.json>] [--phase-dir <dir with the generated tables>]
//        [--content-list <file> --data-dir <dir>] [--encoding win1252] [--attr-slack 5] [--all]
//
//   THIS TOOL NEVER WRITES. It opens players.db read-only and has no apply mode. Repairing a
//   character (lowering a stored base) is the maintainer's data decision: read the report, decide,
//   back up the data, and do it by hand. Run it against a COPY of players.db (with its -wal copied
//   beside it), never the live file.
//
// Per character with a learned (not race/birthsign) ability that fortifies a base attribute or skill:
// the learned abilities, each stat's creation value (race, class, birthsign: ContentTable
// .chargenCeiling), the stored value, the points per application, how many times the stored value
// holds them (1 = honest) and the suspected excess, marked `unambiguous` or `unclear`. The model and
// its limits are in src/core/abilityinflation.ts: level-ups (+5 per attribute per level, plus
// --attr-slack) and skill training (to 100) can hide a whole multiple, then the range is reported
// and the stat is `unclear`. Level-1 attributes and skills past 100 are exact.
//
// OUTPUT: JSON on stdout { summary, characters: [...] } (characters with no learned fortifying
// ability are left out; --all adds the `clean` ones' stats), a short summary on stderr.
// --abilities <json>: { "<spell id>": [ { "kind": "attribute"|"skill", "stat": "agility", "mag": 20 } ] }
// instead of reading the ESMs. Exit 0 = done (findings or not), 2 = usage, 1 = refused.

import { DatabaseSync } from 'node:sqlite';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readRecords, sub, zstr } from './esm-reader.mjs';
import { takeContentArgs, defaultContentList } from './content-args.mjs';
import { ContentTable } from '../src/core/content-table.ts';
import { scanCharacter, SKILL_IDS, ATTRIBUTE_IDS, EFFECT_FORTIFY_ATTRIBUTE, EFFECT_FORTIFY_SKILL, DEFAULT_ATTR_SLACK } from '../src/core/abilityinflation.ts';

/** Ability (SPDT type 1) spells that fortify a base attribute or skill, from the content files, later files winning. */
export function abilitiesFromEsms(files) {
  const spells = new Map();
  for (const f of files) {
    for (const rec of readRecords(f)) {
      if (rec.type !== 'SPEL') continue;
      const id = zstr(sub(rec, 'NAME')).toLowerCase();
      if (!id) continue;
      const spdt = sub(rec, 'SPDT');
      if (!spdt || spdt.length < 4 || spdt.readInt32LE(0) !== 1) { spells.delete(id); continue; }
      const eff = [];
      for (const [name, d] of rec.subs) {
        if (name !== 'ENAM' || d.length < 24) continue;
        const effect = d.readInt16LE(0), skill = d.readInt8(2), attr = d.readInt8(3), mag = d.readInt32LE(16);
        if (effect === EFFECT_FORTIFY_ATTRIBUTE && ATTRIBUTE_IDS[attr]) eff.push({ kind: 'attribute', stat: ATTRIBUTE_IDS[attr], mag });
        else if (effect === EFFECT_FORTIFY_SKILL && SKILL_IDS[skill]) eff.push({ kind: 'skill', stat: SKILL_IDS[skill], mag });
      }
      if (eff.length) spells.set(id, eff); else spells.delete(id);
    }
  }
  return Object.fromEntries(spells);
}

/** Every stored character of a players.db, read-only: [{ key, doc }]. */
export function readPlayers(dbPath) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const erased = new Set();
    try { for (const r of db.prepare('SELECT key FROM erased').all()) erased.add(r.key); } catch { /* older db */ }
    const out = [];
    for (const r of db.prepare('SELECT key, doc FROM players ORDER BY key').all()) {
      if (erased.has(r.key)) continue;
      try { out.push({ key: r.key, doc: JSON.parse(r.doc) }); } catch { /* unreadable row: skipped, counted by the caller via total */ }
    }
    return out;
  } finally { db.close(); }
}

export function scanPlayers(table, abilities, players, opts = {}) {
  const characters = [];
  for (const { key, doc } of players) {
    const f = scanCharacter(table, abilities, key, doc, opts);
    if (f) characters.push(f);
  }
  const by = (st, ce) => characters.filter((c) => c.status === st && (ce === undefined || c.certainty === ce)).length;
  const summary = { players: players.length, withLearnedAbility: characters.length,
    inflatedUnambiguous: by('inflated', 'unambiguous'), inflatedProvenCountUnclear: by('inflated', 'unclear'),
    suspected: by('suspected'), unclear: by('unclear'), clean: by('clean') };
  return { summary, characters };
}

function usage(msg) {
  if (msg) console.error(msg);
  console.error('usage: npx tsx server/tools/scan-ability-inflation.mjs <players.db | data dir> (--data-files <dir> | --abilities <json>)\n'
    + '         [--tables <dir>] [--phase-dir <dir>] [--attr-slack N] [--all]\n'
    + 'REPORT ONLY: never writes. Repairing is the maintainer\'s data decision. Run it on a COPY of players.db.');
  process.exit(2);
}

async function main(argv) {
  const args = argv.slice();
  const opt = (k) => { const i = args.indexOf(k); if (i === -1) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
  const flag = (k) => { const i = args.indexOf(k); if (i === -1) return false; args.splice(i, 1); return true; };
  if (flag('--help') || flag('-h')) usage();
  const all = flag('--all');
  const dataFiles = opt('--data-files'), abilitiesJson = opt('--abilities'), tables = opt('--tables'), phaseDir = opt('--phase-dir');
  const slack = opt('--attr-slack');
  const files = takeContentArgs(args);
  const target = args[0];
  if (!target || args.length !== 1) usage('give exactly one players.db or data dir');
  let dbPath = resolve(target);
  if (!existsSync(dbPath)) usage(`${dbPath} not found`);
  if (statSync(dbPath).isDirectory()) { dbPath = join(dbPath, 'players.db'); if (!existsSync(dbPath)) usage(`${dbPath} not found`); }
  if (existsSync(`${dbPath}-wal`)) console.error(`note: ${dbPath}-wal exists beside the db; it is read as part of the copy (do not point this at a running server's files)`);
  let abilities;
  if (abilitiesJson) abilities = JSON.parse(readFileSync(abilitiesJson, 'utf8'));
  else {
    const list = files ?? (dataFiles ? defaultContentList(resolve(dataFiles)) : undefined);
    if (!list?.length) usage('give --data-files <dir>, --content-list, or --abilities <json>');
    abilities = abilitiesFromEsms(list);
  }
  // The table loader logs JSON lines to stdout: keep stdout the report alone.
  const realWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk, ...rest) => process.stderr.write(chunk, ...rest);
  let table;
  try { table = await ContentTable.load(resolve(tables ?? dirOf(dbPath)), phaseDir ? resolve(phaseDir) : undefined); }
  finally { process.stdout.write = realWrite; }
  const players = readPlayers(dbPath);
  const res = scanPlayers(table, abilities, players, { attrSlack: slack === undefined ? DEFAULT_ATTR_SLACK : Number(slack) });
  const characters = all ? res.characters : res.characters.map((c) => (c.status === 'clean' ? { ...c, stats: [] } : c));
  process.stdout.write(`${JSON.stringify({ report: 'ability-inflation', writes: false, db: dbPath, summary: res.summary, characters }, null, 2)}\n`);
  const s = res.summary;
  console.error(`${s.players} characters; ${s.withLearnedAbility} hold a learned fortifying ability: ${s.inflatedUnambiguous} inflated (unambiguous), `
    + `${s.inflatedProvenCountUnclear} inflated (count unclear), ${s.suspected} suspected, ${s.unclear} unclear, ${s.clean} clean. Nothing was written.`);
}

function dirOf(p) { return resolve(p, '..'); }

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).catch((e) => { console.error(String(e?.stack ?? e)); process.exit(1); });
}
