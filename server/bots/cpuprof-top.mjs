// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2245: what a .cpuprofile says, as text: self and inclusive CPU time per function, and with
// --under <function> where the time below it goes. The idle time is left out of the shares.
//   node bots/cpuprof-top.mjs <file.cpuprofile> [--top 40] [--under handleActorMoveBatch] [--calls-of <function>]
import { readFileSync } from 'node:fs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : d; };
const p = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const top = Number(arg('top', 40)), under = arg('under'), callersOf = arg('calls-of');
const byId = new Map(p.nodes.map((n) => [n.id, n]));
for (const n of p.nodes) for (const c of n.children ?? []) byId.get(c).parent = n;
for (const n of p.nodes) n.self = 0;
p.samples.forEach((id, i) => { byId.get(id).self += p.timeDeltas[i] ?? 0; });
const label = (n) => `${n.callFrame.functionName || '(anonymous)'}:${n.callFrame.lineNumber + 1}`;
const name = (n) => n.callFrame.functionName;
const idle = (n) => name(n) === '(idle)';
const wall = p.timeDeltas.reduce((a, b) => a + b, 0) / 1000;
const inUnder = (n) => { for (let q = n; q; q = q.parent) if (name(q) === under) return true; return false; };
const nodes = p.nodes.filter((n) => !idle(n) && (!under || inUnder(n)));
const busy = nodes.reduce((a, n) => a + n.self, 0) / 1000;
const self = new Map(), incl = new Map();
for (const n of nodes) {
  self.set(label(n), (self.get(label(n)) ?? 0) + n.self / 1000);
  const seen = new Set();
  for (let q = n; q; q = q.parent) { if (under && !inUnder(q)) break; if (!seen.has(label(q))) { seen.add(label(q)); incl.set(label(q), (incl.get(label(q)) ?? 0) + n.self / 1000); } }
}
if (callersOf) {
  const by = new Map();
  for (const n of p.nodes) if (name(n) === callersOf) {
    let t = 0; const add = (q) => { t += q.self; for (const c of q.children ?? []) add(byId.get(c)); }; add(n);
    const k = n.parent ? label(n.parent) : '-'; by.set(k, (by.get(k) ?? 0) + t / 1000);
  }
  console.log(`callers of ${callersOf} (inclusive ms):`);
  for (const [k, v] of [...by].sort((a, b) => b[1] - a[1]).slice(0, top)) console.log(`  ${v.toFixed(1).padStart(9)}  ${k}`);
  process.exit(0);
}
console.log(`window ${wall.toFixed(0)} ms, ${under ? `under ${under}` : 'busy'} ${busy.toFixed(0)} ms = ${((busy / wall) * 100).toFixed(1)} % of a core`);
const row = (m) => [...m].sort((a, b) => b[1] - a[1]).slice(0, top).map(([k, v]) => `${v.toFixed(0).padStart(7)} ${((v / busy) * 100).toFixed(1).padStart(5)}%  ${k}`);
const a = row(self), b = row(incl);
console.log(`${'self ms   share  function'.padEnd(62)}inclusive ms`);
for (let i = 0; i < Math.max(a.length, b.length); i++) console.log((a[i] ?? '').slice(0, 60).padEnd(62) + (b[i] ?? '').slice(0, 70));
