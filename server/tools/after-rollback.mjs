// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 1921): AFTER AN IMAGE ROLLBACK OF THE 2026-12-25 RELEASE, GIVE BACK WHAT THE OLD BUILD'S LIMITS TOOK.
//
// The build of 16 November (8093645c) refuses what the release lets a player have past its own bounds. Whoever signs in on it
// loses, for good: made potions stronger than 100 or longer than 1440 s, base attributes and skills above 110, the end of a map
// note past 256 bytes, what a cured Corprus had left them. This tool compares players.db as the release left it with
// players.db as it is now. Both steps need the server STOPPED; the second is run when the release is back.
//
//   1. at the rollback, after the clean stop, before the old images start:
//      node tools/after-rollback.mjs --copy --data <data dir> --out <file outside the data dir>
//   2. with the release's images back, the server stopped:
//      node tools/after-rollback.mjs --before <that file> --data <data dir>                              (dry run, writes nothing)
//      node tools/after-rollback.mjs --before <that file> --data <data dir> --apply --backup-dir <dir>
//
// WHAT IS GIVEN BACK, and nothing else:
//   potion  the stack was in the pack in the copy and is not there at all now. The old server hands such a potion to nobody, so it
//           cannot have been drunk, sold or dropped meanwhile. If some are there now, somebody made or was given them: left out.
//   stat    above 110 in the copy and exactly 110 now. Never lowered.
//   note    the same place, over 256 bytes in the copy, and now exactly what the old page's cut leaves of it.
//   corprus the count of worsenings whose Strength and Endurance stay after the cure (finding 1782), if none is there now. The old
//           build does not know it and drops it at the login.
// AND SET RIGHT (finding 2127):
//   hunt    the old build takes the hunters away that a werewolf's hunt had placed and counted (BM_Ceremony2, BM_BearHunt2, BM_BearHunt1), and keeps
//           the count. Whoever is in such a hunt is counted anew at their next login (core/stuckrepair.ts): who still stands of theirs, and who the place has of its own.
// Left out, with a line that says why: a character or a potion's record that is gone, and what looks touched since.
//
// ONCE: the copy is marked when it has been applied, and a marked copy is refused: the potions may have been drunk since.
// --apply takes the database for itself (refused while any server has it open, however quiet), then writes
// <backup-dir>/players.db.before-give-back-<time>, then changes the characters in one transaction. Undo: stop the server, put that file back.
// JSON on stdout, a summary on stderr; characters by their id only. Exit 0 = done, 1 = refused, 2 = usage.
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, statSync, statfsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/** The bounds of 8093645c (core/recordschema.ts, core/playerstate.ts, identity.lua). */
export const OLD = { magnitude: 100, duration: 1440, stat: 110, noteBytes: 256 };
const MARK = 'after_rollback';

/** Would the old build refuse this potion's record? */
export function pastOldBounds(data) {
  const all = Array.isArray(data?.effects) ? data.effects : Object.values(data?.effects ?? {});
  return all.some((e) => Math.max(Number(e?.magnitudeMin) || 0, Number(e?.magnitudeMax) || 0) > OLD.magnitude || (Number(e?.duration) || 0) > OLD.duration);
}
/** What string.sub(note, 1, 256) of the old page left, as its server stored it. */
export const oldCut = (note) => Buffer.from(note, 'utf8').subarray(0, OLD.noteBytes).toString('utf8');

/** What `now` gets back of `before`; `now` is changed. `potions`: id (lower case) -> record data, or undefined = no such record. */
export function giveBack(before, now, potions) {
  const given = [], left = [];
  const count = (doc, id) => (doc.inventory ?? []).reduce((n, i) => n + (String(i.id).toLowerCase() === id ? i.n : 0), 0);
  for (const id of new Set((before.inventory ?? []).map((i) => String(i.id).toLowerCase()).filter((i) => /^mp_potion_\d+$/.test(i)))) {
    const had = count(before, id), has = count(now, id);
    if (has === had) continue;
    const data = potions(id);
    if (data === undefined) { left.push({ potion: id, n: had, why: 'its record is gone' }); continue; }
    if (!pastOldBounds(data)) continue; // the old build knows it: drunk, sold, given away
    if (has > 0) { left.push({ potion: id, n: had, now: has, why: 'some are there now' }); continue; }
    (now.inventory ??= []).push(structuredClone(before.inventory.find((i) => String(i.id).toLowerCase() === id)));
    now.inventory.at(-1).n = had;
    given.push({ potion: id, n: had });
  }
  for (const kind of ['attributes', 'skills']) for (const [name, was] of Object.entries(before.stats?.[kind] ?? {})) {
    if (!(typeof was === 'number' && was > OLD.stat)) continue;
    const is = now.stats?.[kind]?.[name];
    if (is === was) continue;
    if (is !== OLD.stat) { left.push({ stat: name, was, now: is ?? null, why: 'changed since' }); continue; }
    now.stats[kind][name] = was;
    given.push({ stat: name, from: is, to: was });
  }
  for (const old of before.mapNotes ?? []) {
    if (Buffer.byteLength(old.note ?? '', 'utf8') <= OLD.noteBytes) continue;
    const at = (now.mapNotes ?? []).find((m) => m.cell === old.cell && m.x === old.x && m.y === old.y);
    if (at?.note === old.note) continue;
    if (at?.note !== oldCut(old.note)) { left.push({ note: old.cell, why: at ? 'written anew since' : 'taken off the map since' }); continue; }
    at.note = old.note;
    given.push({ note: old.cell, bytes: Buffer.byteLength(old.note, 'utf8') });
  }
  const kept = before.corprus?.k;
  if (typeof kept === 'number' && kept > 0 && now.corprus?.k !== kept) {
    if (now.corprus?.k !== undefined) left.push({ corprus: kept, now: now.corprus.k, why: 'counted anew since' });
    else { now.corprus = { ...now.corprus, k: kept }; given.push({ corprus: kept }); }
  }
  return { given, left };
}

const val = (o, k) => Object.entries(o ?? {}).find(([n]) => n.toLowerCase() === k)?.[1];
/** The hunts of `now` that the first login has to look at again; `now` is changed so that it does. */
export function huntsAgain(now) {
  const at = (q) => val(now.journal, q) ?? 0, hunts = [];
  if (now.huntsSeen === undefined) return hunts;
  for (const [quest, end] of [['bm_ceremony2', 50], ['bm_bearhunt2', 30]]) if (at(quest) >= 10 && at(quest) < end) hunts.push(quest);
  if (hunts.length > 0) delete now.huntsSeen;
  // The Ristaag at 60 with its three werewolves placed (`state` 70 or 80): from the walk before them again, as rule 2126 begins it with an empty memory.
  if (at('bm_bearhunt1') === 60) for (const refs of Object.values(now.memberVars ?? {})) for (const vars of Object.values(refs)) {
    const state = Object.keys(vars).find((k) => k.toLowerCase() === 'state');
    if (state === undefined || val(vars, 'sattirdone') === undefined || !(vars[state] >= 70)) continue;
    vars[state] = 0;
    hunts.push('bm_bearhunt1');
  }
  return hunts;
}

export class Refused extends Error {}
export const refuse = (why) => { throw new Refused(why); };

/** players.db with nobody else in it: a server that has it open, busy or not, holds a lock this cannot get past. */
export function takeAlone(path) {
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA busy_timeout = 0');
    db.exec('PRAGMA locking_mode = EXCLUSIVE');
    db.exec('BEGIN EXCLUSIVE');
    db.exec('COMMIT');
  } catch (err) {
    db.close();
    refuse(`${path} is in use: stop the server first (${err.message})`);
  }
  return db;
}
function room(dir, from) {
  const need = 2 * statSync(from).size + 256 * 1024 * 1024, fs = statfsSync(dir), free = Number(fs.bavail) * Number(fs.bsize);
  if (free < need) refuse(`${(free / 1048576).toFixed(0)} MB free on ${dir}, ${(need / 1048576).toFixed(0)} MB wanted (twice the database and 256 MB)`);
}
export function copyTo(db, from, to) {
  if (existsSync(to)) refuse(`${to} is there already`);
  mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
  room(dirname(to), from);
  db.prepare('VACUUM INTO ?').run(to);
  const c = new DatabaseSync(to, { readOnly: true });
  try { if (c.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') refuse(`${to} does not pass its integrity check`); } finally { c.close(); }
}
const hasTable = (db, name) => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined;

export function main(argv) {
  const opt = (k) => { const i = argv.indexOf(k); return i === -1 || argv[i + 1]?.startsWith('--') ? undefined : argv[i + 1]; };
  const data = opt('--data'), out = opt('--out'), before = opt('--before'), apply = argv.includes('--apply'), backups = opt('--backup-dir');
  if (!data || (argv.includes('--copy') ? !out || before || apply : !before || (apply && !backups))) {
    console.error('usage: after-rollback.mjs --copy --data <dir> --out <file> | --before <file> --data <dir> [--apply --backup-dir <dir>]');
    return 2;
  }
  process.umask(0o077);
  const live = join(resolve(data), 'players.db'), records = join(resolve(data), 'world', 'records.db');
  if (!existsSync(live)) refuse(`no players.db in ${data}`);
  if (argv.includes('--copy')) {
    const db = takeAlone(live);
    try { copyTo(db, live, resolve(out)); } finally { db.close(); }
    console.error(`after-rollback: ${live} copied to ${out} (${(statSync(out).size / 1048576).toFixed(1)} MB)`);
    return 0;
  }
  if (!existsSync(before)) refuse(`no such file: ${before}`);
  if (!existsSync(records)) refuse(`no ${records}: without it nobody can say which potions the old build refused`);
  const was = new DatabaseSync(before, { readOnly: true }), recs = new DatabaseSync(records, { readOnly: true });
  let db;
  try {
    const mark = hasTable(was, MARK) ? was.prepare(`SELECT at FROM ${MARK}`).get() : undefined;
    if (mark) refuse(`${before} was given back already (${mark.at}); what is missing now was used since`);
    db = apply ? takeAlone(live) : new DatabaseSync(live, { readOnly: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-'), saved = apply ? join(resolve(backups), `players.db.before-give-back-${stamp}`) : undefined;
    const rec = recs.prepare("SELECT data FROM records WHERE lower(recordNetId) = ? AND kind = 'potion'");
    const potions = (id) => { const r = rec.get(id); return r === undefined ? undefined : JSON.parse(r.data); };
    const get = db.prepare('SELECT doc FROM players WHERE key = ?');
    const characters = [], writes = [];
    for (const { key, doc } of was.prepare('SELECT key, doc FROM players ORDER BY key').iterate()) {
      const old = JSON.parse(doc), row = get.get(key);
      const now = row === undefined ? {} : JSON.parse(row.doc);
      const { given, left } = giveBack(old, now, potions);
      if (row !== undefined) for (const hunt of huntsAgain(now)) given.push({ hunt });
      if (row === undefined) { // deleted since: say so only where there was something to give
        if (given.length + left.length > 0) characters.push({ charId: key, given: [], left: [{ why: 'the character is gone' }] });
        continue;
      }
      if (given.length + left.length > 0) characters.push({ charId: key, given, left });
      if (given.length > 0) writes.push([key, JSON.stringify(now)]);
    }
    if (apply && writes.length > 0) {
      copyTo(db, live, saved);
      const put = db.prepare('UPDATE players SET doc = ? WHERE key = ?');
      db.exec('BEGIN IMMEDIATE');
      try { for (const [key, doc] of writes) put.run(doc, key); db.exec('COMMIT'); } catch (err) { db.exec('ROLLBACK'); throw err; }
    }
    if (apply) {
      const m = new DatabaseSync(before);
      try { m.exec(`CREATE TABLE IF NOT EXISTS ${MARK} (at TEXT NOT NULL)`); m.prepare(`INSERT INTO ${MARK} (at) VALUES (?)`).run(new Date().toISOString()); } finally { m.close(); }
    }
    console.log(JSON.stringify({ apply, ...(apply && writes.length > 0 ? { saved } : {}), characters }, null, 1));
    for (const c of characters) for (const l of c.left) console.error(`after-rollback: left out: ${c.charId}: ${JSON.stringify(l)}`);
    console.error(`after-rollback: ${writes.length} character(s), ${characters.reduce((n, c) => n + c.given.length, 0)} thing(s) ${apply ? 'given back' : 'to give back; dry run, nothing written'}`);
    return 0;
  } finally { was.close(); recs.close(); db?.close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (err) {
    console.error(`after-rollback: ${err instanceof Refused ? 'REFUSED' : 'failed'}: ${err.message}`);
    process.exitCode = 1;
  }
}
