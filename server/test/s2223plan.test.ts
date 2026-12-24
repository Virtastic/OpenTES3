// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2223 (finding 2074): its judgement on made-up passes, its doors are where the retail master has them, and what it reads exists.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR } from './esmfacts';

const NAME = 's2223-doors-and-towns-on-a-slow-line.mjs', FILE = join(SCEN_DIR, NAME), skip = !existsSync(FILE);
interface P { x: number; y: number; z: number }
interface Wait { s: number; n: number; most: number }
interface Got { steps: Record<string, Wait>; exact: number; readErrors: number; lost: string[] }
interface Scen { judge(a: Got, b: Got): { skip?: string; bad?: string[]; slower?: string[] }; AT: { balmora: P; gindrala: P }; CLAGIUS: string; GINDRALA: string }
const w = (s: number): Wait => ({ s, n: Math.ceil(s), most: s / 2 });
const steps = (a: number, b: number, c: number, d: number) => ({ balmora: w(a), clagius: w(b), gindrala: w(c), aldruhn: w(d) });
const whole: Got = { steps: steps(20, 6, 12, 15), exact: 0, readErrors: 0, lost: ["Failed to load 'meshes/always.nif'"] };
const ours: Got = { ...whole, steps: steps(6, 0.3, 1.3, 5), exact: 120 };

test('s2223 passes the figures of the finding and names each thing that is wrong', { skip }, async () => {
  const s = await import(FILE) as Scen, bad = (o: Partial<Got>) => s.judge({ ...ours, ...o }, whole).bad ?? [];
  assert.deepEqual(bad({}), []);
  assert.match(bad({ exact: 0 })[0]!, /no exact bytes/);
  assert.match(bad({ readErrors: 2 })[0]!, /2 reads were given up/);
  assert.match(bad({ lost: [...whole.lost, "Failed to load 'meshes/b.nif'"] })[0]!, /^1 files missing: .*b\.nif/);
  assert.match(bad({ steps: steps(6, 8, 1, 2) })[0]!, /^clagius: 8 s/);
  const bit = s.judge({ ...ours, steps: steps(6, 7.2, 1, 2) }, whole);
  assert.deepEqual(bit.bad, [], 'a file that came one step later');
  assert.match(bit.slower![0]!, /^clagius: 7\.2 s/);
  assert.match(bad({ steps: steps(18, 5, 10, 12) })[0]!, /^45 s of waiting in all/);
  assert.match(s.judge(ours, { ...whole, exact: 4 }).skip!, /all the same/);
  const idle = { ...whole, steps: steps(1, 0, 1, 1) };
  assert.match(s.judge(ours, idle).skip!, /only 3 s/);
  // The first run, 24 December, at 25 Mbit/s: too little to judge. The line was made slower for it, not the limit lower.
  assert.match(s.judge({ ...ours, steps: steps(0.5, 0, 0.1, 0.1) }, { ...whole, steps: steps(4.9, 0, 0.3, 0.1) }).skip!, /only 5\.3 s/);
  assert.match(s.judge({ ...ours, exact: 0 }, idle).bad![0]!, /no exact bytes/, 'that is a failure however fast the line was');
});

test('s2223: what it reads is there, and its row in the journey', { skip: skip || !existsSync(join(SCEN_DIR, '..', '..', 'play', 'streamfs.js')) }, () => {
  const sfs = readFileSync(join(SCEN_DIR, '..', '..', 'play', 'streamfs.js'), 'utf8');
  for (const n of ['ST.exact', 'ST.readErrors', 'missLog(since)', '[?&]exact=0']) assert.ok(sfs.includes(n), `streamfs.js has ${n}`);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2223 | ${NAME} |`));
});

/** Every door with a way through: the cell it stands in (a name, or "x,y"), the one it leads to, where it is and where it lets out. */
function doors(file: string) {
  const b = readFileSync(file), out: { from: string; to: string; at: P; lands: P }[] = [], z = (o: number, n: number) => b.toString('latin1', o, o + n).split('\0')[0]!;
  const p = (o: number): P => ({ x: b.readFloatLE(o), y: b.readFloatLE(o + 4), z: b.readFloatLE(o + 8) }), grid = (q: P) => `${Math.floor(q.x / 8192)},${Math.floor(q.y / 8192)}`;
  for (let o = 0; o < b.length;) {
    const end = o + 16 + b.readUInt32LE(o + 4);
    if (b.toString('latin1', o, o + 4) === 'CELL') {
      let from = '', head = true, r: { to?: string; at?: P; lands?: P } = {};
      const put = () => { if (r.lands && r.at) out.push({ from, to: r.to ?? grid(r.lands), at: r.at, lands: r.lands }); r = {}; };
      for (let s = o + 16; s < end;) {
        const t = b.toString('latin1', s, s + 4), n = b.readUInt32LE(s + 4), d = s + 8;
        if (t === 'FRMR') { put(); head = false; }
        else if (head && t === 'NAME') from = z(d, n);
        else if (head && t === 'DATA' && !(b.readUInt32LE(d) & 1)) from = `${b.readInt32LE(d + 4)},${b.readInt32LE(d + 8)}`;
        else if (!head && t === 'DODT') r.lands = p(d);
        else if (!head && t === 'DNAM') r.to = z(d, n);
        else if (!head && t === 'DATA') r.at = p(d);
        s = d + n;
      }
      put();
    }
    o = end;
  }
  return out;
}

test('s2223: the nearest door to each spot is the one it goes through', { skip: skip || !MW }, async () => {
  const s = await import(FILE) as Scen, all = doors(join(MW!, 'Morrowind.esm')), far = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const near = (cell: RegExp, at: P) => all.filter((d) => cell.test(d.from)).sort((a, b) => far(a.at, at) - far(b.at, at));
  const [shop, next] = near(/^-?\d+,-?\d+$/, s.AT.balmora);
  assert.equal(shop!.to, s.CLAGIUS);
  assert.ok(far(shop!.at, s.AT.balmora) < 250 && far(next!.at, s.AT.balmora) > 400, `${far(shop!.at, s.AT.balmora)} and ${far(next!.at, s.AT.balmora)} u`);
  const out = near(new RegExp(`^${s.GINDRALA}$`), s.AT.gindrala);
  assert.deepEqual(out.map((d) => d.to), ['-2,6'], 'one door, into the town');
  assert.ok(far(out[0]!.at, s.AT.gindrala) < 250);
  const way = all.find((d) => d.to === s.GINDRALA)!;
  assert.ok(far(way.lands, s.AT.gindrala) < 5, 'set down where the door from the street lets one in');
});
