// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: READ A QUEST LINE THE WAY MANY PLAYERS PLAY IT (docs/quest-audit/). The questions an audit asks of each
// plan, answered from the content files: who dies and is their body shared, where a needed item comes from, who
// follows the player, which script writes a stage and on whose machine it runs. The rules that must never break are
// pinned by test/guildhouseplans.test.ts; this prints the material a person reads.
//
//   OMW_MWDATA=<Data Files> node server/tools/quest-audit.mjs <what> [--quests <regex>] [args]
//
//   plans                 one line per plan: stage, speaker or script, what the step needs (K kill, S script, E escort)
//   kills                 each kill target: private fork, shared story kill, or a problem
//   items                 each needed item: quest item or not, and where the copies are
//   followers             whoever is sent after the player, and whether each player gets a copy (phase ref)
//   stages                stages scripts write: the script, where it runs, whether anything starts it
//   scripts <id> ...      a script's class, what it is attached to, and its text
//   infos <regex>         the dialogue lines whose conditions or result match
//
// It prints retail script and dialogue text: read it, never paste it into the repo or a ticket.
import { defaultContentList } from './content-args.mjs';
import { readRecords, sub, zstr } from './esm-reader.mjs';
import { collect, finish, newState } from './quest-items.mjs';
import { buildPlans } from './quest-plans.mjs';
import { load, scan } from './scan-quests.mjs';

const FORK_BELOW_FIGHT = 80; // phase/fork.ts
const args = process.argv.slice(2);
const qAt = args.indexOf('--quests');
const quests = new RegExp(qAt >= 0 ? args.splice(qAt, 2)[1] : '.', 'i');
const [what, ...rest] = args;
const dir = process.env.OMW_MWDATA;
if (!dir || !what) { console.error('usage: OMW_MWDATA=<Data Files> node quest-audit.mjs plans|kills|items|followers|stages|scripts|infos [--quests <regex>] [args]'); process.exit(2); }

const files = defaultContentList(dir);
const db = load(files);
const tables = scan(files);
const cls = tables.scriptClasses;
const code = (t) => String(t ?? '').replace(/;.*$/gm, '');
const infos = [...db.dials.values()].flatMap((d) => [...d.infos.values()].map((i) => ({ topic: d.id, ...i })));

const actors = new Map(), inventories = new Map(), kinds = new Map(), state = newState();
for (const f of files) for (const r of readRecords(f)) {
  collect(state, r);
  const name = sub(r, 'NAME');
  if (!name || r.type === 'CELL' || r.type === 'DIAL' || r.type === 'INFO') continue;
  const id = zstr(name).toLowerCase();
  kinds.set(id, r.type);
  if (r.type === 'NPC_' || r.type === 'CREA') actors.set(id, { fight: sub(r, 'AIDT')?.readUInt8(2) ?? 0, script: zstr(sub(r, 'SCRI') ?? Buffer.alloc(1)).toLowerCase() });
  if (['NPC_', 'CREA', 'CONT'].includes(r.type)) inventories.set(id, r.subs.filter(([k]) => k === 'NPCO').map(([, v]) => [zstr(v.subarray(4, 36)).toLowerCase(), v.readInt32LE(0)]));
}
const questItems = new Set(finish(state).questItems);
const placed = new Map();
for (const [key, p] of db.placed) (placed.get(p.id) ?? placed.set(p.id, []).get(p.id)).push({ key, cell: p.cell });
const at = (id) => placed.get(id) ?? [];
const isPhase = (p) => !!tables.refs[p.cell]?.[p.key];
const live = (id) => (cls[id]?.attachedTo?.length ?? 0) + (cls[id]?.startedBy?.length ?? 0) > 0;

const plans = () => { const p = buildPlans(files); return (Array.isArray(p) ? p : p.plans).filter((x) => quests.test(x.id)); };
const group = (rows) => { const m = new Map(); for (const [k, v] of rows) (m.get(k) ?? m.set(k, []).get(k)).push(v); return [...m].sort(([a], [b]) => (a < b ? -1 : 1)); };
const seam = (q) => ({ item: `item ${q.id}${q.n > 1 ? ` x${q.n}` : ''}`, journal: `${q.quest}=${q.value}`, dead: `dead ${q.npc}${q.n > 1 ? ` x${q.n}` : ''}`, local: `${q.npc ?? ''}.${q.name}=${q.value}` })[q.k] ?? `${q.k}${q.name ? ` ${q.name}` : ''}`;

const COMMANDS = {
  plans() {
    for (const p of plans()) console.log(`${p.id}${p.complete === false ? ' INCOMPLETE' : ''} [${(p.finished ?? []).join(',')}] ${p.steps.map((s) => `${s.stage}${{ talk: '', kill: 'K', script: 'S' }[s.act] ?? `?${s.act}`}${s.escort ? 'E' : ''}:${s.npc ?? s.script ?? ''}${s.seams?.length ? `{${s.seams.map(seam).join('; ')}}` : ''}`).join(' > ')}`);
  },
  kills() {
    const rows = plans().flatMap((p) => p.steps.flatMap((s) => [...(s.act === 'kill' ? [s.npc] : []), ...(s.seams ?? []).filter((q) => q.k === 'dead').map((q) => q.npc)].map((n) => [n, `${p.id}:${s.stage}`])));
    for (const [n, w] of group(rows)) {
      const a = actors.get(n), story = tables.storyKills[n]?.length > 0;
      const how = !a ? 'NO SUCH ACTOR' : !at(n).length ? (story ? 'spawned by a script' : 'PLACED NOWHERE') : a.fight < FORK_BELOW_FIGHT ? 'private fork' : story ? 'shared, story kill' : 'SHARED, NO STORY KILL';
      console.log(`${n} | fight ${a?.fight} | placed ${at(n).length} | ${how} | ${[...new Set(w)].join(' ')}`);
    }
  },
  items() {
    const rows = plans().flatMap((p) => p.steps.flatMap((s) => (s.seams ?? []).filter((q) => q.k === 'item').map((q) => [q.id, `${p.id}:${s.stage}x${q.n ?? 1}`])));
    for (const [i, w] of group(rows)) {
      const held = [...inventories].filter(([o, l]) => at(o).length && l.some(([x]) => x === i)).map(([o, l]) => `${o}(${kinds.get(o)} x${l.find(([x]) => x === i)[1]}, ${at(o).length} placed)`);
      console.log(`${i} | ${questItems.has(i) ? 'quest item' : 'ordinary'} | loose ${at(i).length} | held by ${held.length}: ${held.slice(0, 6).join(', ')} | ${w.join(' ')}`);
    }
  },
  followers() {
    const FOLLOW = /(?:("[^"]+"|[\w']+)\s*->\s*)?\bai(?:follow|escort)\w*\s*,?\s*"?player\b/gi, rows = [];
    for (const [id, t] of db.scripts) for (const m of code(t).matchAll(FOLLOW)) for (const n of m[1] ? [m[1].replace(/"/g, '').toLowerCase()] : [...actors].filter(([, a]) => a.script === id).map(([n]) => n)) rows.push([n, `script ${id}`]);
    for (const i of infos) for (const m of code(i.result).matchAll(FOLLOW)) { const n = m[1]?.replace(/"/g, '').toLowerCase() ?? i.actor; if (n) rows.push([n, `topic ${i.topic}`]); }
    for (const [n, w] of group(rows)) console.log(`${n} | ${at(n).map((p) => `${p.key} ${isPhase(p) ? 'a copy each' : 'ONE FOR EVERYONE'}`).join(', ') || 'placed nowhere'} | ${[...new Set(w)].join(', ')}`);
  },
  stages() {
    const rows = [...db.scripts].flatMap(([id, t]) => [...code(t).matchAll(/\bjournal\s*,?\s*"?([a-z0-9_']+)"?\s*,?\s*(\d+)/gi)].filter((m) => quests.test(m[1])).map((m) => [`${m[1].toLowerCase()}:${m[2]}`, `${id} (${cls[id]?.run}${live(id) ? '' : ', nothing runs it'})`]));
    for (const [k, w] of group(rows)) console.log(`${k} | ${[...new Set(w)].join(', ')}`);
  },
  scripts() {
    for (const id of rest.map((r) => r.toLowerCase())) console.log(`===== ${id} | ${cls[id]?.run} (${cls[id]?.why ?? ''}) | on ${(cls[id]?.attachedTo ?? []).slice(0, 5).join(', ') || 'nothing'} | started by ${(cls[id]?.startedBy ?? []).slice(0, 3).join(', ') || 'nothing'}\n${code(db.scripts.get(id) ?? 'NO SUCH SCRIPT').replace(/\r/g, '').replace(/\n\s*\n+/g, '\n')}`);
  },
  infos() {
    const re = new RegExp(rest[0] ?? '.', 'i');
    for (const i of infos) if (re.test(JSON.stringify([i.conds, i.result]))) console.log(`${i.topic} | ${i.id} | ${i.actor ?? i.faction ?? 'anyone'} | ${(i.conds ?? []).map((c) => `${c.type}${c.fn} ${c.name} ${'= != > >= < <='.split(' ')[c.cmp] ?? c.cmp} ${c.value}`).join('; ')} | ${code(i.result).replace(/\s+/g, ' ').trim()}`);
  },
};
if (!Object.hasOwn(COMMANDS, what)) { console.error(`${what}: not one of ${Object.keys(COMMANDS).join(', ')}`); process.exit(2); }
COMMANDS[what]();
