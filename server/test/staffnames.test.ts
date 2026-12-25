// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 657: A NAME THAT READS AS STAFF. The refused words were compared one by one and
// whole, so "Game Master", "Mod-Erator", "Admins" and the handles "admin1" and "GM007" were free to take.
import test from 'node:test';
import assert from 'node:assert/strict';
import { characterNameProblemMsg, validUsername } from '../src/core/accounts';

const staff = (n: string) => characterNameProblemMsg(n)?.code === 'srv.name.staff';

test('finding 657: a character name that reads as staff is refused however it is cut up', () => {
  for (const n of ['Admin', 'The GM', 'Game Master', 'G M', 'Mod-Erator', 'Admins', 'Moderators', 'Open MW', 'Bob the Game-Master', 'Server Admin']) assert.ok(staff(n), n);
  for (const n of ['Modryn Oreyn', 'Gamesh', 'Staffan', 'Ownera', 'Moderata', 'Sergmund', 'Imogm', "M'aiq", 'Admira', 'Big Mama', 'Systemia']) assert.ok(!staff(n), n);
});

test('finding 657: a handle that is a staff word with digits behind it is refused', () => {
  for (const n of ['admin', 'Admin1', 'GM007', 'moderator22', 'mods', 'opentes3', 'OpenTES33']) assert.equal(validUsername(n), 'reserved-word', n);
  for (const n of ['gmork', 'modryn1', 'serverine', 'bob1', 'staffan9']) assert.equal(validUsername(n), 'ok', n);
});
