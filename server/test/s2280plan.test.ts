// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2280 (OT3-3341, finding 2280) without a browser: the door and the book it clicks are where the retail masters put them, lead where it
// says, and carry the scripts the finding is about.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { journeyRow, journeyText, retail, retailSkip, scenarioFile } from './sideplan';

const file = scenarioFile('s2280');
interface Thing { rec: string; script: string; cell: string; at: { x: number; y: number; z: number }; to?: string }

test('s2280: the chapel\'s door and the yearbook, as the masters place them', { skip: retailSkip(file) }, async () => {
  const { DOOR, BOOK } = await import(file!) as { DOOR: Thing; BOOK: Thing }, { db, doors } = await retail();
  srcMatch(journeyText(), journeyRow('s2280'), 'JOURNEY.md has the s2280 row');
  const door = doors.find((d) => d.id === DOOR.rec && d.cell === DOOR.cell.toLowerCase());
  assert.deepEqual([door?.pos, door?.dest.toLowerCase()], [[DOOR.at.x, DOOR.at.y, DOOR.at.z], DOOR.to!.toLowerCase()]);
  assert.ok([...db.placed.values()].some((p) => p.id.toLowerCase() === BOOK.rec && p.cell.toLowerCase() === BOOK.cell.toLowerCase()), 'the book lies in the manor');
  for (const o of [DOOR, BOOK]) {
    srcMatch(db.scripts.get(o.script) ?? '', /set\s+do\w+\s+to\s+1[\s\S]*activate/i, `${o.script} remembers its click`);
    assert.ok((db.attached.get(o.script) ?? []).some((id) => id.toLowerCase() === o.rec), `${o.rec} carries ${o.script}`);
  }
});
