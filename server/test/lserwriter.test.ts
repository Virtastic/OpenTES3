// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1024: the event encoder made a Buffer for every byte, number and string of a body and joined them at the
// end. It writes into one buffer now. The bytes must be the same: `reference` is the format written out again, slowly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clansAgainst } from '../src/core/clanout';
import { lserDecode, lserEncode, LserError, type LValue } from '../src/proto/lser';

const num = (v: number, f32 = false): number[] => { const d = new DataView(new ArrayBuffer(f32 ? 4 : 8)); if (f32) d.setFloat32(0, v, true); else d.setFloat64(0, v, true); return [...new Uint8Array(d.buffer)]; };
const u32 = (v: number): number[] => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
function reference(v: LValue): number[] {
  if (typeof v === 'number') return [0, ...num(v)];
  if (typeof v === 'boolean') return [2, v ? 1 : 0];
  if (typeof v === 'string') { const b = [...new TextEncoder().encode(v)]; return b.length < 32 ? [0x20 | b.length, ...b] : [1, ...u32(b.length), ...b]; }
  if (v instanceof Map) return [3, ...[...v].flatMap(([k, x]) => [...reference(k), ...reference(x)]), 4];
  if ('__refnum' in v) return [0xc0, 0x6f, ...u32(v.__refnum.index), ...u32(v.__refnum.contentFile)];
  if ('__color' in v) return [0x15, ...v.__color.flatMap((c) => num(c, true))];
  const [tag, xs] = '__vec2' in v ? [0x10, v.__vec2] : '__vec3' in v ? [0x11, v.__vec3] : '__vec4' in v ? [0x14, v.__vec4]
    : '__transformM' in v ? [0x12, v.__transformM] : [0x13, v.__transformQ];
  return [tag as number, ...(xs as number[]).flatMap((x) => num(x))];
}
let seed = 7;
const rnd = (n: number): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
const CHARS = ['a', 'Z', '_', '0', ' ', 'é', 'ß', '€', '漢', '😀', '\u0000', '\u007f', '\u0080', '\ud800', '\udc00'];
const text = (): string => { const n = [0, 1, 5, 30, 31, 32, 33, 200][rnd(8)]!, plain = rnd(3) > 0; let s = ''; for (let i = 0; i < n; i++) s += plain ? 'abcXYZ_0'[rnd(8)] : CHARS[rnd(CHARS.length)]; return s; };
const real = (): number => [0, -0, 1, -1, 0.1, 1e300, NaN, Infinity, -Infinity, rnd(1e6) / 7][rnd(10)]!;
function value(depth: number): LValue {
  switch (rnd(depth > 3 ? 8 : 11)) {
    case 0: case 1: return real();
    case 2: case 3: return text();
    case 4: return rnd(2) === 0;
    case 5: return { __refnum: { index: rnd(2) ? rnd(1e6) : 0xffffffff, contentFile: rnd(5) - 2 } };
    case 6: return rnd(2) ? { __vec3: [real(), real(), real()] } : { __vec2: [real(), real()] };
    case 7: return [{ __color: [0.1, 1, 0, real()] }, { __vec4: [1, 2, 3, real()] }, { __transformQ: [0, 0, 0, 1] }, { __transformM: Array.from({ length: 16 }, real) }][rnd(4)] as LValue;
    default: { const m = new Map<LValue, LValue>(); for (let i = rnd(9); i > 0; i--) m.set(rnd(2) ? rnd(100) : text(), value(depth + 1)); return m; }
  }
}

test('1024: 5000 random bodies are the same bytes as the format written out by hand', () => {
  for (let i = 0; i < 5000; i++) {
    const v = value(0), want = Buffer.from([0, ...reference(v)]), have = lserEncode(v);
    assert.ok(have.equals(want), `body ${i}: ${have.toString('hex').slice(0, 200)} is not ${want.toString('hex').slice(0, 200)}`);
  }
});

test('1024: a body larger than the buffer, and what comes after it', () => {
  const big = new Map<LValue, LValue>([['t', 'x'.repeat(3_000_000)], ['u', '€'.repeat(70_000)], ['n', 1]]);
  assert.ok(lserEncode(big).equals(Buffer.concat([
    Buffer.from([0, 3, ...reference('t'), 1, ...u32(3_000_000)]), Buffer.from('x'.repeat(3_000_000)), Buffer.from([...reference('u'), 1, ...u32(210_000)]),
    Buffer.from('€'.repeat(70_000)), Buffer.from([...reference('n'), ...reference(1), 4])])));
  assert.ok(lserEncode('small').equals(Buffer.from([0, ...reference('small')])));
});

test('1024: an answer is its own memory, and a refused body leaves nothing behind for the next', () => {
  const a = lserEncode(new Map<LValue, LValue>([['a', 1]])), copy = Buffer.from(a);
  assert.throws(() => lserEncode(new Map<LValue, LValue>([['b', 2], [NaN, 1]])), LserError);
  const b = lserEncode(new Map<LValue, LValue>([['c', 3]]));
  assert.ok(a.equals(copy), 'a later body wrote over an earlier one');
  assert.deepEqual(lserDecode(b), new Map([['c', 3]]));
});

test('1024: a body of 100 fields does not cost a buffer per field', () => {
  const m = new Map<LValue, LValue>(); for (let i = 0; i < 100; i++) m.set(`field${i}`, i);
  const from = Buffer.from, unsafe = Buffer.allocUnsafe; let made = 0;
  try {
    Buffer.from = ((...a: unknown[]) => { made++; return (from as (...x: unknown[]) => Buffer)(...a); }) as typeof Buffer.from;
    Buffer.allocUnsafe = (n: number) => { made++; return unsafe(n); };
    lserEncode(m);
  } finally { Buffer.from = from; Buffer.allocUnsafe = unsafe; }
  assert.ok(made <= 3, `${made} buffers`);
});

test('1024: the clans that cast a character out are read from the journal as it is', () => {
  const want: Record<string, [number, string]> = { va_vamphunter: [110, 'vampire_aundae'], va_vampcountess: [70, 'vampire_berne'], va_vampamulet: [50, 'vampire_quarra'] };
  for (const [q, [at, script]] of Object.entries(want)) {
    for (const name of [q, q.toUpperCase(), 'VA_' + q.slice(3)]) assert.deepEqual(clansAgainst({ ms_fargothring: at, [name]: at }), [script], name);
    for (const other of [at - 10, at + 10, 0]) assert.deepEqual(clansAgainst({ [q]: other }), [], `${q} ${other}`);
  }
  assert.deepEqual(clansAgainst(undefined), []);
  assert.deepEqual(new Set(clansAgainst({ va_vampamulet: 50, va_vamphunter: 110 })), new Set(['vampire_aundae', 'vampire_quarra']));
});
