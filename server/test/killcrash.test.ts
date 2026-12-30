// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2245: A KILL JUST BEFORE A CRASH. The body and the credit are two records. Whenever the process dies, the disk
// must not hold the body without the credit: nobody could kill it again and the quest would wait for ever. (Neither, or
// the credit alone, only means: once more.) Looks at the files again and again after a death, as a crash would leave them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { groupWorld, contentRef, GROUP_CELL, until, type GroupWorld } from './partygroup';
import { tmpDataDir } from './helpers';

const dataDirOf = (w: GroupWorld): string => dirname(String(((w.server.playerStore as unknown as { db: DatabaseSync }).db.prepare('PRAGMA database_list').get() as { file: string }).file));
/** What the files say now: `look` asks the rows its query in `tables` finds. */
function onDisk(dir: string, look: Record<string, (rows: Record<string, unknown>[]) => boolean>, tables: Record<string, string>): Record<string, boolean> {
  const copy = tmpDataDir(), out: Record<string, boolean> = {};
  cpSync(dir, copy, { recursive: true });
  const dbs = readdirSync(copy, { recursive: true }).map(String).filter((f) => f.endsWith('.db'));
  for (const [k, test] of Object.entries(look)) {
    out[k] = false;
    for (const f of dbs) {
      const db = new DatabaseSync(join(copy, f));
      try { if (test(db.prepare(tables[k]!).all() as Record<string, unknown>[])) out[k] = true; } catch { /* another database */ } finally { db.close(); }
    }
  }
  rmSync(copy, { recursive: true, force: true });
  return out;
}

const QUESTS = { [GROUP_CELL]: { 'c:50:0': { // the scanner's number of the file, the server makes 1 of it
  id: 'townsman', stages: ['hunt:10'] } } };
for (const kind of ['a townsman everybody shares', 'a townsman of the killer\'s own fight', 'a townsman of a quest', 'a townsman the killer\'s quest has shown'] as const) {
  test(`the credit for ${kind} is on disk no later than the body`, async (t) => {
    const own = kind !== 'a townsman everybody shares'; // the body is a fact of the killer's
    const w = await groupWorld(t, {}, kind.includes('quest') ? QUESTS : undefined);
    const a = await w.join('Avis');
    if (kind.endsWith('shown')) assert.equal(w.server.phaseFacts.set(a.charId, GROUP_CELL, 'c:50:1', { t: 'enabled' }), true);
    let phase: string | undefined;
    if (kind.endsWith('fight')) {
      w.blow(a);
      await until(() => w.server.forks.all().length === 1, 'the fight');
      phase = w.server.forks.all()[0]!.phase;
    }
    await w.server.flush();
    const dir = dataDirOf(w);
    if (phase !== undefined) w.copyDies(phase, 50, a);
    else w.peer.sendEvent('ActorDeath', { cellKey: GROUP_CELL, epoch: w.epoch, ref: contentRef(50), deathNo: 1, killerPlayerId: a.id, killedRecordId: 'townsman' });
    await a.c.waitEvent('WorldKillCount', (v) => (v as { refId: string }).refId === 'townsman');
    const seen: string[] = [];
    for (let i = 0, t0 = Date.now(); i < 40 && Date.now() - t0 < 20_000; i++) {
      const d = onDisk(dir, {
        credit: (r) => r.some((x) => /"kills":\{[^}]*"townsman":1/.test(String(x['doc']))),
        body: (r) => r.some((x) => /"dead"/.test(String(x['doc']))),
      }, { credit: 'SELECT doc FROM players', body: own ? 'SELECT facts AS doc FROM player_facts' : 'SELECT doc FROM cells' });
      seen.push(`${Date.now() - t0}ms ${d['credit'] ? 'credit' : '-'} ${d['body'] ? 'body' : '-'}`);
      assert.ok(!(d['body'] && !d['credit']), `the body without the credit: ${seen.join(', ')}`);
      if (d['body'] && d['credit']) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.match(seen.at(-1)!, /credit/, `never written: ${seen.join(', ')}`);
    if (kind.includes('quest')) assert.match(seen.at(-1)!, /body/, `his death is no fact of theirs: ${seen.join(', ')}`);
  });
}
