// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2085 (Berserk and Adrenaline Rush side by side) without a browser: it imports, its powers and items are what the
// retail masters say, and its judgements tell the numbers of findings 1121 to 1129 before the fixes from those after.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios'), FILE = 's2085-berserk-and-adrenaline-side-by-side.mjs';
const skip = existsSync(join(DIR, FILE)) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Tribunal.esm')));
type Bar = { c: number; b: number };
type Now = { page: Record<'hp' | 'mp' | 'ft', Bar>; peer: Record<'hp' | 'mp' | 'ft', Bar | null> };
type Mod = { default: unknown; managedPeer: boolean; ORC: { power: string; health: number; fatigue: number }; REDGUARD: { power: string; health: number };
  BLESSING: { id: string; health: number }; RING: { id: string; intelligence: number }; CUIRASS: { id: string; health: number };
  health(n: Now, w: number): string | null; overFatigue(n: Now, p: number): string | null; rested(n: Now): string | null;
  magickaShare(n: Now, s: number): string | null; refilled(n: Now, s: number): string | null; blessings(a: number, b: number): string | null; tenths(a: number, b: number): string | null; paidTwice(lost: number, gained: number): string | null };
const load = async (): Promise<Mod> => await import(join(DIR, FILE)) as Mod;
const now = (hp: Bar, mp: Bar, ft: Bar, peer: Partial<Now['peer']> = {}): Now => ({ page: { hp, mp, ft }, peer: { hp, mp, ft, ...peer } });
const B = (c: number, b: number): Bar => ({ c, b });

test('s2085 has its JOURNEY.md row and asks for the managed peer', { skip }, async () => {
  const m = await load();
  assert.equal(typeof m.default, 'function');
  assert.equal(m.managedPeer, true);
  assert.ok(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2085 | ${FILE} |`));
});

test('the judgements pass the right numbers and name the old defects', { skip }, async () => {
  const m = await load();
  const fine = now(B(80, 60), B(24, 40), B(330, 145));
  assert.equal(m.health(fine, 80), null);
  assert.equal(m.overFatigue(fine, 200), null);
  // 1125: the pick-up cut the peer's bars to the maximum, and the end left the Orc at -40.
  const cut = now(B(80, 60), B(24, 40), B(330, 145), { hp: B(60, 60), ft: B(145, 145) });
  assert.match(String(m.health(cut, 80)), /health on the peer is 60/);
  assert.match(String(m.overFatigue(cut, 200)), /on the peer is 145 of 145/);
  assert.match(String(m.rested(now(B(40, 60), B(24, 40), B(-40, 160)))), /-40 of 160/);
  assert.equal(m.rested(now(B(60, 60), B(24, 40), B(120, 160))), null);
  // 1122: the peer's bar was full. 1129: the change was taken twice. 1121: 30 of 50 came back as 37 of 50.
  assert.equal(m.refilled(now(B(1, 1), B(30, 50), B(1, 1)), 0.6), null);
  assert.match(String(m.refilled(now(B(1, 1), B(50, 50), B(1, 1)), 0.6)), /refilled/);
  assert.equal(m.magickaShare(now(B(1, 1), B(30, 50), B(1, 1)), 0.6), null);
  assert.ok(m.magickaShare(now(B(1, 1), B(36, 50), B(1, 1)), 0.6));
  assert.ok(m.magickaShare(now(B(1, 1), B(37.5, 50), B(1, 1)), 0.6));
  // 1127 and 1123 do not cover for each other.
  assert.equal(m.blessings(70.3, 70.3), null);
  assert.ok(m.blessings(70.3, 80.3));
  assert.equal(m.tenths(70.3, 80.3), null);
  assert.equal(m.blessings(70.3, 70), null);
  assert.ok(m.tenths(70.3, 70));
  // 1786: 5 to 20 a second for up to 8 s, read a report apart; paid twice it is double.
  for (const r of [5, 12, 20]) for (const s of [3, 5, 8]) if (r * s >= 15) {
    assert.equal(m.paidTwice(r * s + 5, r * s), null);
    if (r * s >= 30) assert.ok(m.paidTwice(2 * r * s - 5, r * s), `${r} a second for ${s} s`);
  }
  // A peer that has not spoken is a fault, never a pass.
  assert.ok(m.health(now(B(80, 60), B(24, 40), B(330, 145), { hp: null }), 80));
});

test('the powers, the blessing, the ring and the cuirass are the retail ones', { skip: skip || (MW ? false : 'no retail masters') }, async () => {
  const m = await load();
  const { readRecords, zstr, sub } = await import(join(import.meta.dirname, '..', 'tools', 'esm-reader.mjs')) as unknown as {
    readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b?: Buffer) => string; sub: (r: unknown, k: string) => Buffer | undefined };
  const fx = (r: { subs: [string, Buffer][] }) => r.subs.filter(([k]) => k === 'ENAM').map(([, b]) => ({ id: b.readInt16LE(0), attr: b.readInt8(3), secs: b.readInt32LE(12), min: b.readInt32LE(16), max: b.readInt32LE(20) }));
  const spells = new Map<string, { type: number; fx: ReturnType<typeof fx> }>(), enchants = new Map<string, { type: number; fx: ReturnType<typeof fx> }>(), items = new Map<string, string>();
  for (const f of ['Morrowind.esm', 'Tribunal.esm']) for (const r of readRecords(join(MW!, f))) {
    const id = zstr(sub(r, 'NAME')).toLowerCase();
    if (r.type === 'SPEL') spells.set(id, { type: sub(r, 'SPDT')!.readInt32LE(0), fx: fx(r) });
    else if (r.type === 'ENCH') enchants.set(id, { type: sub(r, 'ENDT')!.readInt32LE(0), fx: fx(r) });
    else if (r.type === 'CLOT' || r.type === 'ARMO') items.set(id, zstr(sub(r, 'ENAM')).toLowerCase());
  }
  const HEALTH = 80, FATIGUE = 82, ATTRIBUTE = 79, POWER = 5, ABILITY = 1, CONSTANT = 3;
  const of = (s: { fx: ReturnType<typeof fx> } | undefined, id: number, attr = -1) => s?.fx.find((e) => e.id === id && (attr < 0 || e.attr === attr));
  const orc = spells.get(m.ORC.power), red = spells.get(m.REDGUARD.power), bless = spells.get(m.BLESSING.id);
  assert.equal(orc?.type, POWER); assert.equal(red?.type, POWER); assert.equal(bless?.type, ABILITY);
  assert.equal(of(orc, HEALTH)?.min, m.ORC.health); assert.equal(of(orc, FATIGUE)?.min, m.ORC.fatigue);
  assert.equal(of(red, HEALTH)?.min, m.REDGUARD.health); assert.equal(of(bless, HEALTH)?.min, m.BLESSING.health);
  assert.ok([...orc!.fx, ...red!.fx].every((e) => e.secs === 60 && e.min === e.max));
  const ring = enchants.get(items.get(m.RING.id) ?? ''), cuirass = enchants.get(items.get(m.CUIRASS.id) ?? '');
  assert.equal(ring?.type, CONSTANT); assert.equal(cuirass?.type, CONSTANT);
  assert.equal(of(ring, ATTRIBUTE, 1)?.min, m.RING.intelligence);
  assert.equal(of(cuirass, HEALTH)?.min, m.CUIRASS.health);
});
