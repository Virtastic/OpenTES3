// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1243 sends two players by the Mages Guild guide from Balmora's hall to Caldera's, keeps
// them there through a relog and a restart and rides one home. This pins, without a browser: the
// scenario's shape (its id alone, the managed peer, the relog and the restart, a JOURNEY.md row,
// interior waits through the lower-cased cell mirror), how it reads a fare off the bot's
// destination mirror, and on the retail master (skipped without it) that both guides are Guild
// Guides placed in the halls it names, each listing the other hall as a Travel row.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MW, ROOT, SCEN_DIR, morrowind } from './esmfacts';

const FILE = join(SCEN_DIR, 's1243-mages-guild-guide-two-players.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
interface S1243 {
  HALL: string; GUIDE: string; DEST: string; DEST_GUIDE: string; MA: number; MB: number; managedPeer: boolean;
  fareOf: (rows: { name: string; price: number }[], name: string) => number;
}
const load = async () => await import(pathToFileURL(FILE).href) as S1243;

test('s1243: one scenario of that id, managed peer, relog + restart, waits by waitInCell, JOURNEY.md row', { skip }, async () => {
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => /^s1243-/.test(f)), ['s1243-mages-guild-guide-two-players.mjs']);
  const s = await load();
  assert.equal(s.managedPeer, true);
  const src = readFileSync(FILE, 'utf8');
  for (const step of [/relogFresh\(ctx, a, 'gg-a', BOOT\)/, /restartAndRejoin\(ctx, \[a, b\]\)/, /ride\(ctx, a, DEST_GUIDE, HALL/]) srcMatch(src, step);
  srcNoMatch(src, /window\.omw\.state\.cell\|\|""\) === \$\{JSON\.stringify\((HALL|DEST)\)\}/, 'an interior is waited for through inCellExpr / waitInCell (the mirror is lower-cased)');
  const bot = readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'questbot.lua'), 'utf8');
  srcMatch(bot, /'\^travel:\(\.\+\)\$'/, 'questbot.lua parses travel:<name>');
  const row = readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').split('\n').find((l) => l.startsWith('| s1243 | '));
  assert.ok(row, 'JOURNEY.md has the s1243 row');
  srcMatch(row, /^\| s1243 \| s1243-mages-guild-guide-two-players\.mjs \|.*OT3-1030/);
});

test('s1243: the fare is read off the Travel row by its cell name, case-blind; a missing row is NaN', { skip }, async () => {
  const { fareOf } = await load();
  const rows = [{ name: 'ald-ruhn, guild of mages', price: 45 }, { name: 'caldera, guild of mages', price: 30 }];
  assert.equal(fareOf(rows, 'Caldera, Guild of Mages'), 30);
  assert.ok(Number.isNaN(fareOf(rows, 'Vivec, Guild of Mages')));
  assert.ok(Number.isNaN(fareOf([], 'Caldera, Guild of Mages')));
});

test('s1243 on the retail master: both guides are Guild Guides in the halls it names, each listing the other hall', { skip: skip || (MW ? false : 'no retail Morrowind.esm') }, async () => {
  const s = await load();
  const f = await morrowind();
  for (const [guide, hall, other] of [[s.GUIDE, s.HALL, s.DEST], [s.DEST_GUIDE, s.DEST, s.HALL]] as const) {
    const npc = f.npcs.get(guide);
    assert.ok(npc, `no NPC ${guide}`);
    assert.equal(npc.cls.toLowerCase(), 'guild guide', `${guide} is a ${npc.cls}`);
    assert.deepEqual(f.refs.filter((r) => r.id === guide).map((r) => r.cell), [hall], `${guide} is not placed (only) in ${hall}`);
    assert.ok(npc.travel.some((t) => t.cell === other), `${guide}'s Travel rows ${JSON.stringify(npc.travel.map((t) => t.cell))} lack ${other}`);
  }
});
