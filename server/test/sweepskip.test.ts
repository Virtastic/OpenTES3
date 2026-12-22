// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1024: the movement tick read every view of every player to find who had gone, also when nobody had. It
// skips that when the count says so. Two worlds with the same players and steps: one skips, the other always looks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoveBroadcaster, interestFromLimits } from '../src/core/movement';
import { Roster, type Peer, type Player } from '../src/core/players';
import { loadConfig } from '../src/config';
import { tmpDataDir } from './helpers';

const LIMITS = loadConfig(tmpDataDir()).limits;
type Views = Map<number, { seenTick: number; sent: boolean }>;
/** The sweep as it was. */
function always(this: { unwatch(s: number, r: number): void }, recipient: Player, views: Views, tickNo: number): void {
  for (const [id, view] of views) {
    if (view.seenTick === tickNo) continue;
    views.delete(id); this.unwatch(id, recipient.id);
    if (view.sent) recipient.peer.sendEvent('PlayerLeaveView', { id });
  }
}
let seed = 0;
const rnd = (): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) / 0x1000000; };

function run(old: boolean, maxVisible: number): { lines: string[]; leaves: number; skipped: number } {
  seed = 11;
  const lines: string[] = []; let leaves = 0;
  const roster = new Roster(), bc = new MoveBroadcaster(roster, undefined, { ...interestFromLimits(LIMITS), maxVisible });
  bc.stop();
  const b = bc as unknown as { sweep: typeof always; tick(): void; perRecipient: Map<number, Views>; inSet: Player[] };
  let skipped = 0;
  const sweep = old ? always : b.sweep;
  b.sweep = function (r, v, t) { if (v.size === b.inSet.length) skipped++; sweep.call(this, r, v, t); };
  const all: Player[] = [];
  const join = (i: number): void => {
    const peer: Peer = { sendEvent: (n: string, body: unknown) => { if (n === 'PlayerLeaveView') leaves++; lines.push(`${i} ${n} ${JSON.stringify(body)}`); }, sendBinary: () => true,
      sendBinaryFrame: (_t: number, f: Buffer) => { const shed = rnd() < 0.05; lines.push(`${i} ${shed ? 'shed' : f.subarray(6).toString('hex')}`); return !shed; }, disconnect: () => undefined };
    const p = roster.addAuthed(`P${i}`, `p${i}`, 0, peer);
    roster.joinWorld(p); all.push(p);
    p.cellKey = rnd() < 0.1 ? 'Balmora, Temple' : '0,0';
    p.pose = { x: rnd() * 30000 - 12000, y: rnd() * 8000, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 }; p.poseVersion = 1;
  };
  for (let i = 0; i < 40; i++) join(i);
  for (let t = 0; t < 400; t++) {
    for (const p of all) {
      if (rnd() < 0.5) continue;
      p.pose = { ...p.pose!, x: p.pose!.x + (rnd() - 0.5) * 3000 }; p.poseVersion++;
      if (rnd() < 0.01) p.cellKey = p.cellKey === '0,0' ? 'Balmora, Temple' : '0,0';
    }
    if (rnd() < 0.03) { const p = all.splice(Math.floor(rnd() * all.length), 1)[0]!; roster.remove(p); }
    if (rnd() < 0.03) join(1000 + t);
    b.tick();
  }
  return { lines, leaves, skipped };
}

for (const cap of [0, 12]) test(`1024: with the sweep left out where nobody has gone, everybody gets the same (at most ${cap || 'any number of'} others)`, () => {
  const now = run(false, cap), before = run(true, cap);
  assert.ok(now.leaves > 100 && now.skipped > 1000, `${now.leaves} leaves and ${now.skipped} skips: the run must have both`);
  assert.equal(now.lines.length, before.lines.length);
  // the frames carry a sequence number of the process, cut off above
  for (let i = 0; i < now.lines.length; i++) if (now.lines[i] !== before.lines[i]) assert.fail(`line ${i}: ${now.lines[i]!.slice(0, 150)} was ${before.lines[i]!.slice(0, 150)}`);
});
