// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-943: a scripted water level is the character's (core/ownwater.ts, DECISIONS-V2 OT3-943).
// The client's own interior water (CellWater) reaches the sim peer holding the cell for that
// player's avatar alone (AvatarWater); nothing else does. And the two Tribunal water levers run
// on the puller's client (tools/script-class-overrides.json), never on the peer's shared cell.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
// @ts-expect-error plain ESM tool, no types
import { readRecords, zstr, sub, decode } from '../tools/esm-reader.mjs';
// @ts-expect-error plain ESM tool, no types
import { scriptTextHash } from '../tools/scan-quests.mjs';
import { OwnWater, MAX_LEVEL, type OwnWaterResult } from '../src/core/ownwater';
import type { Player } from '../src/core/players';
import type { LValue } from '../src/proto/lser';

const OVERRIDES = fileURLToPath(new URL('../tools/script-class-overrides.json', import.meta.url));
const TRIB = join(process.env.OMW_MWDATA ?? fileURLToPath(new URL('../../play/mwdata', import.meta.url)), 'Tribunal.esm');
const SEWER = 'old mournhold: forgotten sewer';
const TABLE: Record<string, number> = { [SEWER]: 0, 'old mournhold: temple sewers west': -1500 };

function rig(opts: { table?: boolean; holder?: 'peer' | 'client' | 'none' } = {}) {
  let now = 1_000_000;
  const sent: { to: number; name: string; body: Record<string, unknown> }[] = [];
  const counts: Partial<Record<OwnWaterResult, number>> = {};
  const players = new Map<number, Player>();
  const mk = (id: number, cellKey: string | undefined, system = false): Player => {
    const p = { id, name: `p${id}`, cellKey, system, peer: { sendEvent: (name: string, body: Record<string, unknown>) => void sent.push({ to: id, name, body }) } } as unknown as Player;
    players.set(id, p);
    return p;
  };
  const peer = mk(99, undefined, true);
  const holder = opts.holder ?? 'peer';
  const client = holder === 'client' ? mk(98, SEWER) : undefined;
  const w = new OwnWater({
    holderOf: () => (holder === 'peer' ? peer.id : holder === 'client' ? client!.id : undefined),
    byId: (id) => players.get(id),
    tableLevel: (k) => TABLE[k.toLowerCase()],
    hasTable: () => opts.table !== false,
    now: () => now,
    count: (r) => { counts[r] = (counts[r] ?? 0) + 1; },
  });
  const say = (p: Player, body: Record<string, LValue> | undefined, name = 'CellWater') =>
    w.handleEvent(p, name, body === undefined ? undefined : new Map<LValue, LValue>(Object.entries(body)));
  return { w, mk, say, sent, counts, peer, tick: (ms: number) => { now += ms; } };
}

test('a crank-lowered level reaches the peer for the puller\'s avatar alone', () => {
  const r = rig();
  const a = r.mk(1, SEWER);
  const b = r.mk(2, SEWER);
  assert.equal(r.say(a, { cellKey: 'Old Mournhold: Forgotten Sewer', level: -550 }), true);
  assert.deepEqual(r.sent, [{ to: 99, name: 'AvatarWater', body: { id: 1, cellKey: SEWER, level: -550 } }]);
  // B said the content's level: B's avatar gets B's own, never A's.
  r.say(b, { cellKey: SEWER, level: 0 });
  assert.equal(r.sent.length, 2);
  assert.deepEqual(r.sent[1], { to: 99, name: 'AvatarWater', body: { id: 2, cellKey: SEWER, level: 0 } });
  assert.deepEqual(r.w.declared.get(1), { cellKey: SEWER, level: -550 });
  assert.equal(r.counts.relayed, 2);
  // Not a world event: nobody else is told.
  assert.ok(r.sent.every((s) => s.to === 99));
});

test('only a human, in its own interior, with a finite level, a wet cell, at a hand\'s pace', () => {
  const r = rig();
  const a = r.mk(1, SEWER);
  assert.equal(r.say(a, { cellKey: SEWER, level: -550 }, 'SomethingElse'), false, 'not our event');
  r.say(r.peer, { cellKey: SEWER, level: 5 });
  r.say(a, undefined);
  r.say(a, { cellKey: SEWER });
  r.say(a, { cellKey: SEWER, level: Number.NaN });
  r.say(a, { cellKey: SEWER, level: MAX_LEVEL + 1 });
  r.say(a, { cellKey: '-2,-9', level: -100 });
  r.say(a, { cellKey: 'old mournhold: temple sewers west', level: 850 }); // not where A stands
  const c = r.mk(3, 'seyda neen, arrille\'s tradehouse');
  r.say(c, { cellKey: 'seyda neen, arrille\'s tradehouse', level: 0 }); // a dry interior
  assert.deepEqual({ ...r.counts }, { peer: 1, invalid: 4, exterior: 1, not_own_cell: 1, dry_cell: 1 });
  assert.equal(r.sent.length, 0);
  // The client says one a second; a flood is cut at the burst and recovers.
  let rated = 0;
  for (let i = 0; i < OwnWater.BURST + 4; i++) { r.say(a, { cellKey: SEWER, level: -i }); }
  rated = r.counts.rate ?? 0;
  assert.equal(rated, 4);
  r.tick(1000);
  r.say(a, { cellKey: SEWER, level: -550 });
  assert.equal(r.counts.rate, 4, 'a second later it passes again');
});

test('with no table every interior may be wet; with no peer holding the cell nothing is sent', () => {
  const r = rig({ table: false, holder: 'none' });
  const a = r.mk(1, 'some mod cave');
  r.say(a, { cellKey: 'some mod cave', level: 12 });
  assert.equal(r.counts.no_peer, 1);
  assert.equal(r.sent.length, 0);
  assert.deepEqual(r.w.declared.get(1), { cellKey: 'some mod cave', level: 12 });
  r.w.forget(a);
  assert.equal(r.w.declared.get(1), undefined);
  // A client holding the cell (no sim peer) never hears another player's water.
  const q = rig({ holder: 'client' });
  q.say(q.mk(1, SEWER), { cellKey: SEWER, level: -550 });
  assert.equal(q.sent.length, 0);
  assert.equal(q.counts.no_peer, 1);
});

test('the Tribunal water levers run on the puller\'s client, not on the peer', () => {
  const ov = JSON.parse(readFileSync(OVERRIDES, 'utf8')) as { overrides: Record<string, { run: string; textHash?: string }> };
  assert.equal(ov.overrides['changewater_-550_400']?.run, 'client');
  assert.equal(ov.overrides['torch_lever']?.run, 'client');
});

test('...and the override names the retail text it was written for', { skip: !existsSync(TRIB) && 'play/mwdata/Tribunal.esm absent' }, () => {
  const ov = JSON.parse(readFileSync(OVERRIDES, 'utf8')) as { overrides: Record<string, { textHash?: string }> };
  const seen: Record<string, string> = {};
  for (const r of readRecords(TRIB) as Iterable<{ type: string; subs: [string, Buffer][] }>) {
    if (r.type !== 'SCPT') continue;
    const id = (zstr((sub(r, 'SCHD') as Buffer).subarray(0, 32)) as string).toLowerCase();
    if (id === 'changewater_-550_400' || id === 'torch_lever') seen[id] = scriptTextHash(decode(sub(r, 'SCTX') as Buffer)) as string;
  }
  assert.equal(seen['changewater_-550_400'], ov.overrides['changewater_-550_400']?.textHash);
  assert.equal(seen['torch_lever'], ov.overrides['torch_lever']?.textHash);
});

test('wired: the connection routes CellWater to it and forgets a leaver; the server builds it on the cell-water table', () => {
  const conn = readFileSync(fileURLToPath(new URL('../src/net/connection.ts', import.meta.url)), 'utf8');
  const srv = readFileSync(fileURLToPath(new URL('../src/server.ts', import.meta.url)), 'utf8');
  assert.ok(conn.includes('if (this.ctx.ownWater?.handleEvent(this.player, name, value)) return; // OT3-943'));
  assert.ok(conn.includes('this.ctx.ownWater?.forget(player); }); // OT3-943'));
  assert.ok(srv.includes('const ownWater = new OwnWater({') && srv.includes('tableLevel: (cellKey) => contentTable.cellWater?.levelOf(cellKey),'));
  assert.ok(srv.includes('    ownWater, // OT3-943'));
});
