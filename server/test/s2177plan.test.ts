// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2177 judges findings 1482, 1483 and 1468 from what the screens showed: a good run passes, each fault fails by name; the places, the
// answer and the ring are the retail ones; the lines it reads are the ones the page and the server write.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, SCEN_DIR, morrowind } from './esmfacts';

const NAME = 's2177-your-quest-kill-stays-down.mjs', FILE = join(SCEN_DIR, NAME);
const opts = { skip: !existsSync(FILE) };
type At = { x: number; y: number; z: number };
interface Plan { staysDown: (k: object) => void; staysThere: (k: object) => void; UP_AGAIN: RegExp; WATCH_MS: number; timeoutMs: number;
  ENO: string; ORAN: string; JOIN: string; JOINED: string; HALL: string; CLUB: string; VIA: string; RING: string; AT_ENO: At; AT_ORAN: At;
  COW: string; BULL: string; COW_REF: string; COW_QUEST: string; BORDER_Y: number; COW_HOME: string; COW_FELL: string; AT_OVER: At; AT_COW: At;
  deadAtHomeToo: (k: { fell: string[]; b: (object | null)[]; a: (object | null)[] }) => { skip?: string }; BULL_REF: string;
  drawnOffHome: (k: { left: number; sent: boolean; ys: number[]; walked?: boolean }) => { skip?: string } }
const plan = async () => await import(FILE) as Plan;

test('s2177: passes on a good run, fails on each fault', opts, async () => {
  const p = await plan(), good = { seen: [{ s: 'dead', ms: 0 }], until: 13_000, applied: 0 };
  p.staysDown(good); p.staysThere(good);
  const rose = { ...good, seen: [{ s: 'dead', ms: 0 }, { s: 'up', ms: 300 }, { s: 'gone', ms: 8100 }], applied: 1 };
  assert.throws(() => p.staysDown(rose), /got up again on A's screen, or never fell there, 300 ms/, 'finding 1482');
  assert.throws(() => p.staysDown({ ...good, applied: 1 }), /told to stand him up/, 'finding 1482, too short to be seen');
  assert.throws(() => p.staysDown({ ...good, seen: [{ s: 'up', ms: 0 }], applied: 1 }), /never fell there, 0 ms/, 'finding 1482, up before the page read him dead');
  const hid = { ...good, seen: [{ s: 'dead', ms: 0 }, { s: 'gone', ms: 8000 }] };
  p.staysDown(hid);
  assert.throws(() => p.staysThere(hid), /gone from A's screen 8000 ms/, 'finding 1483');
  p.staysThere({ ...good, seen: [{ s: 'dead', ms: 0 }, { s: 'gone', ms: 4000 }, { s: 'dead', ms: 4400 }] });
  assert.throws(() => p.staysThere({ ...good, seen: [{ s: 'dead', ms: 0 }, { s: 'up', ms: 300 }] }), /is "up"/);
  assert.ok(p.WATCH_MS > 12_000 && p.timeoutMs <= 24 * 60_000);
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => f.startsWith('s2177-')), [NAME]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2177 | ${NAME} |`), 'a row in JOURNEY.md');
});

test('s2177, finding 1468: judged only when she died over the border and stands at home for the other', opts, async () => {
  const p = await plan(), up = { dead: false, y: 32568, hp: 45 }, body = { dead: true, y: 33100, hp: 0 }, fell = [p.COW_HOME, p.COW_FELL];
  assert.deepEqual(p.deadAtHomeToo({ fell, b: [null, up], a: [null, null] }), {});
  assert.deepEqual(p.deadAtHomeToo({ fell, b: [up], a: [body] }), {}, 'her body over the border may be on the screen');
  assert.throws(() => p.deadAtHomeToo({ fell, b: [up], a: [null, up, null] }), /stands at home for A/, 'the fault');
  assert.match(p.deadAtHomeToo({ fell: [p.COW_HOME], b: [up], a: [null] }).skip!, /did not die over the border/);
  assert.match(p.deadAtHomeToo({ fell: [], b: [up], a: [up] }).skip!, /no cell/);
  assert.match(p.deadAtHomeToo({ fell, b: [null, body, { ...up, y: 33000 }], a: [null] }).skip!, /never stood at home/);
});

test('s2177, finding 1472: judged only when he crossed and the server sent him home', opts, async () => {
  const p = await plan();
  assert.deepEqual(p.drawnOffHome({ left: 32400, sent: true, ys: [33536, 33400] }), {});
  assert.deepEqual(p.drawnOffHome({ left: 32400, sent: true, ys: [32400, 33536] }), {}, 'one old row first');
  assert.throws(() => p.drawnOffHome({ left: 32400, sent: false, ys: [32410, 32300] }), /stands where A left him, y 32410/, 'the fault');
  assert.throws(() => p.drawnOffHome({ left: 32400, sent: true, ys: [] }), /nobody is there/);
  assert.match(p.drawnOffHome({ left: 32400, sent: false, ys: [33500] }).skip!, /did not put him there/);
  for (const left of [33000, NaN]) assert.match(p.drawnOffHome({ left, sent: false, ys: [] }).skip!, /never ran after A/);
  assert.match(p.drawnOffHome({ left: 32400, sent: false, ys: [32757], walked: true }).skip!, /walked home by himself/);
});

const LUA = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'actors.lua');
test('s2177 reads the lines the page and the server write', { skip: opts.skip || !existsSync(LUA) }, async () => {
  const p = await plan(), lua = readFileSync(LUA, 'utf8'), server = readFileSync(join(ROOT, 'server', 'src', 'core', 'worldstate.ts'), 'utf8');
  for (const said of ['[mp] revive applied: ', '[mp] revive applied (queued): ']) {
    assert.ok(lua.includes(`print('${said}'`), said);
    assert.match(`${said}${p.ORAN}`, p.UP_AGAIN);
  }
  assert.ok(server.includes("'phase.phase_copy_death', { cellKey, refKey: ref.key, recordId:") && server.includes("'world.revive_done', { cellKey, refKey: ref.key,")
    && server.includes("'world.drawn_off_home', { refKey, home,"));
});

test('s2177 on the retail master', { skip: opts.skip || !MW }, async () => {
  const p = await plan(), f = await morrowind();
  const at = (id: string, cell: string, spot?: At) => {
    const all = f.refs.filter((r) => r.id === id);
    assert.deepEqual(all.map((r) => r.cell), [cell], id);
    if (spot) { const d = Math.hypot(all[0]!.pos[0]! - spot.x, all[0]!.pos[1]! - spot.y); assert.ok(d > 100 && d < 200 && Math.abs(all[0]!.pos[2]! - spot.z) < 30, `${id}: ${Math.round(d)}`); }
  };
  at(p.ORAN, p.CLUB, p.AT_ORAN); at(p.ENO, p.HALL, p.AT_ENO); at(p.VIA, p.CLUB);
  // Finding 1468: she stands within a few steps of the border, A waits beyond it, and both come back to her place.
  at(p.COW, p.COW_HOME, undefined); at(p.BULL, p.COW_FELL);
  const cow = f.refs.find((r) => r.id === p.COW)!, cellAt = (q: At) => `${Math.floor(q.x / 8192)},${Math.floor(q.y / 8192)}`;
  assert.ok(f.refs.find((r) => r.id === p.BULL)!.pos[1]! > p.BORDER_Y + 500, 'the bull lives past the border');
  assert.ok(p.BORDER_Y - cow.pos[1]! > 0 && p.BORDER_Y - cow.pos[1]! < 300);
  assert.deepEqual([cellAt(p.AT_OVER), cellAt(p.AT_COW)], [p.COW_FELL, p.COW_HOME]);
  assert.ok(p.AT_OVER.y - p.BORDER_Y >= 450, 'far enough in that she crosses with her whole body (s1320)');
  assert.ok(f.infos.some((i) => new RegExp(`Journal "?${p.COW_QUEST}"? 10\\b`, 'i').test(i.result)), 'the order');
  const yes = f.infos.find((i) => i.id === p.JOINED);
  assert.deepEqual([yes?.topic, yes?.actor], [p.JOIN, p.ENO]);
  assert.match(yes!.result, /Journal MT_WritOran 10[\s\S]*"Feruren Oran"->Enable/i, 'the answer brings him in');
  const { readRecords, sub, zstr } = await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs'));
  const him = [...readRecords(join(MW!, 'Morrowind.esm'))].find((r: { type: string }) => r.type === 'NPC_' && zstr(sub(r, 'NAME')).toLowerCase() === p.ORAN);
  const carries = him.subs.filter(([k]: [string]) => k === 'NPCO').map(([, v]: [string, Buffer]) => zstr(v.subarray(4)).toLowerCase());
  assert.equal(carries.filter((x: string) => x === p.RING).length, 1, 'the ring is on him');
  assert.equal(sub(him, 'NPDT').readUInt16LE(38), 90, 'one blow is enough');
});
