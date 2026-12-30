// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3653 (finding 2559): BEFORE AN IMAGE ROLLBACK FROM JANUARY TO THE CHRISTMAS RELEASE, PUT AWAY WHAT THAT BUILD WOULD THROW AWAY.
//
// A friend stands by when somebody else's companion falls, and has had the same one themselves. January lays the body into their record
// (PlayerDoc.followerPacks) and keeps their own pack for him behind it, in `was`, until they leave the body and he lives for them again.
// 40fbfa0f6 knows no `was`: it deletes the row as they leave (phase/followerpack.ts leave), or as soon as any companion's pack of that
// character is written (seed). What they had given him is gone for good then, and January cannot give it back either.
//
// Run ONCE, by January's own image, the server STOPPED, before the old images start:
//   node tools/before-rollback.mjs --data <data dir>                                  report: counts, nothing written
//   node tools/before-rollback.mjs --data <data dir> --apply --backup-dir <dir>       (the report may be run while the server runs)
//
// WHAT IT DOES, and nothing else: such a row becomes the pack kept behind it, as January does it when the friend leaves the body. That is
// the row the old build has for a companion who waits: he carries it when he follows them again. Into it goes, if he still lies dead for them:
//   - what they had put on the body themselves;
//   - what they had laid into the friend's companion (finding 2558), if it lies on nobody else's body any more. Else it stays there, once.
// What else is on the body (the dead one's own gear, which they had not taken) they no longer find there: counted as `leftBehind`. Every other
// body stays as it is.
//
// --apply takes the database for itself (refused while a server has it open), writes <backup-dir>/players.db.before-rollback-<time>, and only
// then changes the characters, in one transaction. A second run finds nothing to do. Undo: server stopped, put that file back.
// JSON on stdout, a line on stderr; counts only, nobody is named. Exit 0 = done, 1 = refused, 2 = usage.
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Refused, copyTo, refuse, takeAlone } from './after-rollback.mjs';

const lc = (id) => String(id).toLowerCase();
const held = (items, id) => items.reduce((n, i) => n + (lc(i.id) === id ? i.n : 0), 0);
const total = (items) => items.reduce((n, i) => n + i.n, 0);
/** `n` of the entry `i`, with the states (wear, charge, soul) of the last ones, as the servers take them. */
function part(i, n) {
  const out = { ...i, n };
  if (!i.st) return out;
  let room = n;
  const st = [];
  for (const s of [...i.st].reverse()) {
    if (room <= 0) break;
    const k = Math.min(room, s.n ?? 1);
    st.unshift({ ...s, n: k });
    room -= k;
  }
  if (st.length > 0) out.st = st; else delete out.st;
  return out;
}
/** What lies in `items` over what `own` accounts for (phase/followerpack.ts beyond). */
function beyond(items, own) {
  const less = new Map();
  for (const i of own) less.set(lc(i.id), (less.get(lc(i.id)) ?? 0) + i.n);
  return items.flatMap((i) => {
    const k = Math.min(i.n, less.get(lc(i.id)) ?? 0);
    less.set(lc(i.id), (less.get(lc(i.id)) ?? 0) - k);
    return i.n > k ? [part(i, i.n - k)] : [];
  });
}
function lay(items, more) {
  for (const m of more) {
    const to = items.find((i) => lc(i.id) === lc(m.id));
    if (!to) { items.push(structuredClone(m)); continue; }
    to.n += m.n;
    if (m.st) to.st = [...(to.st ?? []), ...structuredClone(m.st)];
  }
}
/** January's own rule (phase/followerpack.ts isDead): does he lie dead for this character? */
const lies = (who, refKey, row) => { const f = who.facts?.[row.home]?.[refKey]; return f?.t === 'dead' || (f?.t === 'forked' && f.fell === true); };

/** Changes `who.doc`. `who` and what `other(charId)` gives: { doc, facts }. -> what was done, or undefined: this character has no such row. */
export function unpack(charId, who, other) {
  const done = { packs: 0, things: 0, fromBody: 0, leftBehind: 0, odd: 0 };
  for (const [refKey, row] of Object.entries(who.doc.followerPacks ?? {})) {
    if (row?.was === undefined) continue;
    if (row.dead === undefined || !Array.isArray(row.was?.items) || row.was.dead !== undefined || row.was.was !== undefined) { done.odd++; continue; } // January writes none like it
    const back = structuredClone(row.was);
    done.packs++;
    done.things += total(back.items);
    if (lies(who, refKey, row)) {
      const mine = beyond(row.items, row.origin ?? []);
      for (const [id, want] of Object.entries(row.laid?.[charId] ?? {})) {
        const o = row.laidWith === undefined ? undefined : other(row.laidWith), theirs = o?.doc.followerPacks?.[refKey];
        const there = theirs && theirs.id === row.id && (theirs.dead === undefined || lies(o, refKey, theirs)) ? Math.min(want, theirs.laid?.[charId]?.[id] ?? 0, held(theirs.items, id)) : 0;
        let n = Math.min(want, held(row.items, id) - held(mine, id)) - there;
        for (const i of row.items) if (n > 0 && lc(i.id) === id) { const k = Math.min(n, i.n); mine.push(part(i, k)); n -= k; }
        // He had stood up for them before: that body has no `origin` (bury), so the thing is in `mine` already, and lies there still.
        for (let k = mine.length - 1; k >= 0 && n < 0; k--) if (lc(mine[k].id) === id) {
          const off = Math.min(mine[k].n, -n);
          if (off === mine[k].n) mine.splice(k, 1); else mine[k] = part(mine[k], mine[k].n - off);
          n += off;
        }
      }
      lay(back.items, mine);
      const moved = new Set(mine.map((i) => lc(i.id)));
      const stolen = (row.stolen ?? []).map((l) => ({ ...l, marks: l.marks.filter((m) => moved.has(lc(m.item))) })).filter((l) => l.marks.length > 0);
      if (stolen.length > 0) back.stolen = [...(back.stolen ?? []), ...stolen];
      done.fromBody += total(mine);
      done.leftBehind += total(row.items) - total(mine);
    }
    back.stateSeq = Math.max(back.stateSeq ?? 0, row.stateSeq ?? 0) + 1; // a page that has seen the body takes this one for newer
    who.doc.followerPacks[refKey] = back;
  }
  return done.packs + done.odd > 0 ? done : undefined;
}

export function main(argv) {
  const opt = (k) => { const i = argv.indexOf(k); return i === -1 || argv[i + 1]?.startsWith('--') ? undefined : argv[i + 1]; };
  const data = opt('--data'), backups = opt('--backup-dir'), apply = argv.includes('--apply');
  if (!data || (apply && !backups)) {
    console.error('usage: before-rollback.mjs --data <dir> [--apply --backup-dir <dir>]');
    return 2;
  }
  process.umask(0o077);
  const live = join(resolve(data), 'players.db');
  if (!existsSync(live)) refuse(`no players.db in ${data}`);
  const db = apply ? takeAlone(live) : new DatabaseSync(live, { readOnly: true });
  try {
    const row = db.prepare('SELECT doc FROM players WHERE key = ?'), rows = db.prepare('SELECT cell, facts FROM player_facts WHERE key = ?');
    const read = (charId, text = row.get(charId)?.doc) => {
      if (text === undefined) return undefined;
      const doc = JSON.parse(text);
      return { doc, facts: doc.facts ?? Object.fromEntries(rows.all(charId).map((r) => [r.cell, JSON.parse(r.facts)])) };
    };
    const sum = { apply, characters: 0, packs: 0, things: 0, fromBody: 0, leftBehind: 0, odd: 0 }, writes = [];
    // The others are read as they are in the file, so the order of the characters makes no difference.
    for (const { key, doc } of db.prepare(`SELECT key, doc FROM players WHERE instr(doc, '"was"') > 0 ORDER BY key`).iterate()) {
      const who = read(key, doc), done = unpack(key, who, (c) => read(c));
      if (!done) continue;
      for (const k of Object.keys(done)) sum[k] += done[k];
      if (done.packs > 0) { sum.characters++; writes.push([key, JSON.stringify(who.doc)]); }
    }
    const open = db.prepare('SELECT COUNT(*) AS n FROM cell_redo').get().n;
    let saved;
    if (apply && writes.length > 0) {
      saved = join(resolve(backups), `players.db.before-rollback-${new Date().toISOString().replace(/[:.]/g, '-')}`);
      copyTo(db, live, saved);
      const put = db.prepare('UPDATE players SET doc = ? WHERE key = ?');
      db.exec('BEGIN IMMEDIATE');
      try { for (const [key, doc] of writes) put.run(doc, key); db.exec('COMMIT'); } catch (err) { db.exec('ROLLBACK'); throw err; }
    }
    console.log(JSON.stringify({ ...sum, ...(saved ? { saved } : {}) }, null, 1));
    if (apply && open > 0) console.error('before-rollback: WARN the server was not stopped cleanly (an item move is still open): the next start may write a character as they were before. '
      + 'If January still starts: start it, stop it cleanly, and run this again');
    if (sum.odd > 0) console.error(`before-rollback: WARN ${sum.odd} row(s) of a form January does not write: left alone`);
    console.error(`before-rollback: ${sum.packs} pack(s) of ${sum.characters} character(s), ${sum.things} thing(s)${sum.packs === 0 ? ': nothing to do' : apply ? ' put where the older build keeps them' : ' to put away; nothing written'}`);
    return 0;
  } finally { db.close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (err) {
    console.error(`before-rollback: ${err instanceof Refused ? 'REFUSED' : 'failed'}: ${err.message}`);
    process.exitCode = 1;
  }
}
