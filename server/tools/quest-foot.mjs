// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// WHICH QUEST PLANS MAY SHARE ONE CHARACTER (the fast quest matrix, QUESTBOT.md "The fast matrix").
// The matrix gives every plan of quest-plans.mjs a new character, and a new character costs a
// browser start (16 s of the 48 s a solo plan took on f8a771dc). A plan may be played by a character
// that has already played another one only when it cannot feel it. This file judges every pair from
// the same records the plans come from:
//
//   footprints(plans, files | { db, ex, fights }) -> { <plan id>: { clash, needs, kills, last? } }
//     clash   the plans that must not come BEFORE this one on the same character
//     needs   the actors a step stands beside
//     kills   [{ npc, shared }]; shared when its Fight is 80 or more (server/src/phase/fork.ts: that
//             death is everybody's until the 2 game hours are over)
//     last    why nothing may follow this plan on its character (an escort, a moved clock)
//     sets    the quests whose journal its people and scripts may write (any other entry that moves
//             while it is played came from somewhere else)
//
//   node tools/quest-foot.mjs --plans <plans.json> --out <foot.json> (--data-dir <Data Files> | <files...>)
//
// HOW. What a plan leaves behind is a set of values per key: j:<quest> g:<global> i:<item>
// d:<actor> (GetDeadCount) l:<actor>:<local> f:<faction> (rank from 1) x:<faction> (expelled)
// o:<npc> (disposition added) t:<npc> (talked to) n:<actor> (no longer where the data puts it)
// s:<skill or attribute> level reputation crime. They come from its seams, its kills, the results
// of the lines it expects, and the scripts of the cells it visits (and the global ones) whose tests
// those values newly pass. Plan P then clashes with an earlier plan Q when, with Q's values added:
//   - a line of P's speaker that could not answer before could now, ahead of the line P expects
//     (a greeting only when it ends the talk, opens a choice or writes a journal, faction or
//     disposition: any other greeting is passed on the way to the topic), or
//   - a filter of a line P expects can now fail, or
//   - an actor P stands beside may be gone: killed, moved, disabled, or by a script that touches it, or
//   - Q left a speaker of P with a question open, which that speaker asks again before any topic (finding 436).
// A question open only between two steps of P bars every Q with that speaker from coming before P: the two are then
// never under way at once (_qmfast.mjs mayMix), and Q may still follow.
// A test the records cannot answer (a script's own local, a random number) is taken as it was.
// THE RUN IS THE JUDGE: a plan that blocks in company is played again alone (s2073), so a clash
// missed here costs a minute and is reported as "blocked in company", never as a pass or a defect.
import { ATTRIBUTES, SKILLS, choicesOffered, compare, decodeCond, declaresLocal, estimatedDisposition, loadExtras, speakerFits, statements } from './quest-plans.mjs';
export { askedKey, statements } from './quest-plans.mjs';
import { load } from './scan-quests.mjs';
import { readRecords, sub, zstr } from './esm-reader.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { takeContentArgs } from './content-args.mjs';

export const SHARED_FIGHT = 80; // server/src/phase/fork.ts: hostile by default, a shared death

/** Each actor record's AI Fight (AIDT). */
export function fightsOf(files) {
  const out = new Map();
  for (const f of files) for (const rec of readRecords(f)) {
    if (rec.type !== 'NPC_' && rec.type !== 'CREA') continue;
    const ai = sub(rec, 'AIDT');
    out.set(zstr(sub(rec, 'NAME')).toLowerCase(), ai && ai.length >= 3 ? ai.readUInt8(2) : 30);
  }
  return out;
}

const ANY = 'any'; // a value the records do not give
const num = (x) => (/^-?[\d.]+$/.test(String(x ?? '')) ? Number(x) : null);
const NOT_STORY = /^(random100|gamehour|day|month|year|dayspassed|timescale|pcrace)$/;

/** One parsed script effect as [key, value] (null: nothing a dialogue line can feel). */
export function effectKey({ op, ref, args }, { self = null, faction = null, globals = new Set() } = {}) {
  const who = ref ?? self, onPlayer = ref === 'player';
  if (op === 'journal' || op === 'setjournalindex') return args[0] ? [`j:${args[0]}`, num(args[1]) ?? ANY] : null;
  if (op === 'set') {
    const [name, v] = [args[0] ?? '', args.length === 2 ? num(args[1]) ?? ANY : ANY];
    const dot = /^"?([^".]+)"?\.(\w+)$/.exec(name);
    if (dot) return [`l:${dot[1]}:${dot[2]}`, v];
    return globals.has(name) ? [`g:${name}`, v] : self ? [`l:${self}:${name}`, v] : null;
  }
  if (op === 'additem' || op === 'removeitem') return onPlayer && args[0] && op === 'additem' ? [`i:${args[0]}`, num(args[1]) ?? ANY] : null;
  if (op === 'pcjoinfaction' || op === 'pcraiserank' || op === 'pclowerrank') { const f = args[0] ?? faction; return f ? [`f:${f}`, op === 'pcjoinfaction' ? 1 : ANY] : null; }
  if (op === 'pcexpell' || op === 'pcclearexpelled') { const f = args[0] ?? faction; return f && op === 'pcexpell' ? [`x:${f}`, 1] : null; }
  if (op === 'moddisposition' || op === 'setdisposition') return who && !onPlayer ? [`o:${who}`, op === 'moddisposition' ? num(args[0]) ?? ANY : ANY] : null;
  if (op === 'modreputation' || op === 'setreputation') return onPlayer ? ['reputation', num(args[0]) ?? ANY] : null;
  if (op === 'setpccrimelevel' || op === 'modpccrimelevel') return ['crime', num(args[0]) ?? ANY];
  if (['disable', 'enable', 'positioncell', 'position', 'setdelete', 'aifollow', 'aiescort', 'aifollowcell', 'aiescortcell', 'aitravel', 'startcombat', 'setfight', 'sethealth'].includes(op)) return who && !onPlayer ? [`n:${who}`, 1] : null;
  const st = /^(?:mod|set)([a-z]+)$/.exec(op)?.[1];
  if (onPlayer && st && (SKILLS.includes(st) || ATTRIBUTES.includes(st))) return [`s:${st}`, num(args[0]) ?? ANY];
  return null;
}

/** What a fresh character reads for a key. */
const FRESH = (key, globals) => (key === 'level' ? 1 : key === 'health' ? 40 : key.startsWith('g:') ? globals.get(key.slice(2)) ?? 0
  : key.startsWith('s:') ? (key === 's:personality' ? 30 : ATTRIBUTES.includes(key.slice(2)) ? 40 : 5) : 0);
const add = (dom, key, v) => { const s = dom.get(key) ?? dom.set(key, new Set()).get(key); const had = s.size; s.add(v); return s.size > had; };

/** Can `[key, cmp, value]` hold, and can it fail, with `doms` on top of a fresh character? */
export function canHold([key, cmp, value], doms, globals) {
  let yes = compare(FRESH(key, globals), cmp, value), no = !yes;
  for (const d of doms) for (const v of d.get(key) ?? []) {
    if (v === ANY) return { yes: true, no: true };
    if (compare(v, cmp, value)) yes = true; else no = true;
  }
  return { yes, no };
}

const FN_KEY = (fn, npc) => (fn === 6 ? 'level' : fn === 5 ? 'reputation' : fn === 10 ? 's:strength' : fn >= 11 && fn <= 37 ? `s:${SKILLS[fn - 11]}`
  : fn === 64 ? 'health' : fn >= 51 && fn <= 57 ? `s:${ATTRIBUTES[fn - 50]}` : fn === 63 ? `t:${npc.id}` : fn === 39 && npc.faction ? `x:${npc.faction}` : fn === 43 ? 'crime' : null);

/** The values by key, copied. */
const copyOf = (dom) => new Map([...dom].map(([k, vs]) => [k, new Set(vs)]));
/** See the top of the file. */
export function footprints(plans, src) {
  const { db, ex, fights } = Array.isArray(src) ? { db: load(src), ex: loadExtras(src), fights: fightsOf(src) } : src;
  const globals = new Map([...db.globals].filter(([g]) => !NOT_STORY.test(g)));
  const scriptOf = new Map();
  for (const [sid, objs] of db.attached) for (const o of objs) scriptOf.set(o, sid);
  // The engine's INFO order (quest-plans.mjs buildPlans), and each line's id.
  const infoById = new Map();
  const ordered = (d) => {
    const o = ex.order.get(d.id);
    const list = (o?.list ?? []).map((id) => d.infos.get(id)).filter(Boolean);
    const have = new Set(list);
    return [...list, ...[...d.infos.values()].filter((i) => !have.has(i))];
  };
  const linesOf = new Map();
  for (const d of db.dials.values()) { for (const i of d.infos.values()) infoById.set(i.id, i); if (d.type === 0 || d.type === 2) linesOf.set(d.id, ordered(d)); }
  const greetings = [...db.dials.values()].filter((d) => d.type === 2).sort((a, b) => (a.id < b.id ? -1 : 1)).flatMap((d) => linesOf.get(d.id));

  // Every script's effects as { key, value, asked: [[key, cmp, value]] }, by where it runs.
  const effects = new Map();
  for (const [sid, text] of db.scripts) {
    const self = (db.attached.get(sid) ?? [])[0] ?? null;
    effects.set(sid, statements(text, globals).map((e) => ({ k: effectKey(e, { self, globals }), asked: e.asked })).filter((e) => e.k));
  }
  const globalScripts = [...db.scripts.keys()].filter((s) => !db.attached.has(s));
  const scriptsIn = new Map(); // cell -> the scripts of the objects placed there
  for (const p of db.placed.values()) { const s = scriptOf.get(p.id); if (s) (scriptsIn.get(p.cell) ?? scriptsIn.set(p.cell, new Set()).get(p.cell)).add(s); }
  const touching = new Map(); // actor -> the effects of any script that move, hide, kill or command it
  for (const list of effects.values()) for (const e of list) if (e.k[0].startsWith('n:') && e.asked.length) { const a = e.k[0].slice(2); (touching.get(a) ?? touching.set(a, []).get(a)).push(e); }

  const resultKeys = (info, npc) => statements(info?.result, globals).map((e) => effectKey(e, { self: npc.id, faction: npc.faction, globals })).filter(Boolean);
  const endsTalk = (res) => choicesOffered(res).length > 0 || /^\s*goodbye\b/im.test(String(res ?? '').replace(/;.*$/gm, ''));

  /** Does this line write a stage and ask (cutmenu.lua: its menu is kept until that speaker's next line, or the next stage)? */
  const leavesOpen = (info) => choicesOffered(info?.result).length > 0 && !/^\s*goodbye\b/im.test(String(info.result).replace(/;.*$/gm, '')) && statements(info.result, globals).some((e) => e.op === 'journal');

  /** A line as { id, conds: [[key, cmp, value]], disp, heavy } for this speaker, or null when it can never be its line. */
  const lineCache = new Map();
  const lineFor = (npc, i, cell) => {
    const key = `${npc.id}|${i.id}|${i.cell ? cell : ''}`;
    if (lineCache.has(key)) return lineCache.get(key);
    let out = null;
    const e = ex.infos.get(i.id) ?? {};
    if (speakerFits(npc, i, e) && !(i.cell && !String(cell).startsWith(i.cell))) {
      const text = db.scripts.get(scriptOf.get(npc.id));
      const conds = [];
      let never = false, choice = false;
      for (const c of i.conds.map(decodeCond)) {
        if (c.kind === 'journal') conds.push([`j:${c.name}`, c.cmp, c.value]);
        else if (c.kind === 'global') { if (globals.has(c.name)) conds.push([`g:${c.name}`, c.cmp, c.value]); }
        else if (c.kind === 'item') conds.push([`i:${c.name}`, c.cmp, c.value]);
        else if (c.kind === 'dead') conds.push([`d:${c.name}`, c.cmp, c.value]);
        else if (c.kind === 'local') { if (declaresLocal(text, c.name)) conds.push([`l:${npc.id}:${c.name}`, c.cmp, c.value]); else never = true; }
        else if (c.kind === 'func') {
          if (c.fn === 50) choice = [c.cmp, c.value];
          else if (c.fn === 46 && npc.faction) conds.push([`f:${npc.faction}`, compare(1, c.cmp, c.value) ? 'ge' : 'lt', 1]);
          else { const k = FN_KEY(c.fn, npc); if (k) conds.push([k, c.cmp, c.value]); }
        }
      }
      if (i.pcFaction) conds.push([`f:${i.pcFaction}`, 'ge', Math.max(1, (e.pcRank ?? -1) + 1)]);
      else if ((e.pcRank ?? -1) >= 0) { if (npc.faction) conds.push([`f:${npc.faction}`, 'ge', e.pcRank + 1]); else never = true; }
      const wrote = resultKeys(i, npc);
      if (!never) out = { id: i.id, conds, choice, disp: e.disposition ?? 0, wrote, heavy: endsTalk(i.result) || wrote.some(([k]) => /^[jfxoin]:/.test(k)) };
    }
    lineCache.set(key, out);
    return out;
  };

  // ---- what each plan leaves behind, and what it stands on
  const rows = new Map();
  for (const plan of plans) {
    const dom = new Map(), needs = new Set(), kills = new Map(), cells = new Set(), talks = [], watch = new Set(), sets = new Set(), asks = new Set();
    let last = null, open = null; // `asks`: the speakers left with a question between two steps; `open`: at the end
    const kill = (id, n = 1) => { for (let k = 1; k <= n; k++) add(dom, `d:${id}`, k); add(dom, `n:${id}`, 1); kills.set(id, (fights.get(id) ?? 30) >= SHARED_FIGHT); needs.add(id); };
    for (const step of plan.steps ?? []) {
      open = null; // every step answers it or moves the quest on
      if (step.cell) cells.add(step.cell);
      if (step.stage !== undefined && plan.kind === 'quest') { add(dom, `j:${plan.quest ?? plan.id}`, step.stage); for (const x of step.before ?? []) add(dom, `j:${plan.quest ?? plan.id}`, x.stage); }
      if (step.follower || step.escort) last ??= `${step.follower ?? step.npc} follows the character`;
      if (step.script) watch.add(step.script);
      for (const s of step.seams ?? []) {
        if (s.k === 'journal') add(dom, `j:${s.quest}`, s.value);
        else if (s.k === 'global') add(dom, `g:${s.name}`, s.value);
        else if (s.k === 'vampire') { add(dom, 'g:pcvampire', 1); add(dom, 'g:vampclan', ['aundae', 'berne', 'quarra'].indexOf(s.clan) + 1); last ??= 'it makes the character a vampire, whom most people will not speak to'; }
        else if (s.k === 'item') add(dom, `i:${s.id}`, s.n);
        else if (s.k === 'faction') for (let r = 1; r <= s.rank; r++) add(dom, `f:${s.id}`, r);
        else if (s.k === 'expel') add(dom, `x:${s.faction}`, 1);
        else if (s.k === 'skill' || s.k === 'attribute') add(dom, `s:${s.id}`, s.value);
        else if (s.k === 'level') add(dom, 'level', s.value);
        else if (s.k === 'health') add(dom, 'health', s.value);
        else if (s.k === 'pcreputation') add(dom, 'reputation', s.value);
        else if (s.k === 'disposition') add(dom, `o:${s.npc ?? step.npc}`, s.value);
        else if (s.k === 'local') add(dom, `l:${s.npc ?? step.npc}:${s.name}`, s.value);
        else if (s.k === 'led') { add(dom, `l:${s.npc}:${s.name}`, s.value); cells.add(s.cell); }
        else if (s.k === 'put') { add(dom, `l:${s.npc}:${s.name}`, 1); cells.add(s.cell); }
        else if (s.k === 'worn') { if (s.name) add(dom, s.npc ? `l:${s.npc}:${s.name}` : `g:${s.name}`, 1); add(dom, `i:${s.id}`, 1); last ??= 'it changes what the character wears'; }
        else if (s.k === 'clothes') last ??= 'it changes what the character wears';
        else if (s.k === 'hour') last ??= 'it moves the character\'s clock';
        else if (s.k === 'dead') { if (s.counts) add(dom, s.counts.npc ? `l:${s.counts.npc}:${s.counts.name}` : `g:${s.counts.name}`, s.counts.value); kill(s.npc, Math.max(1, Number(s.n ?? 1))); for (const o of [s, ...(s.spots ?? [])]) if (o.cell) cells.add(o.cell); }
        else if (s.k === 'spell') { add(dom, `l:${s.npc}:${s.name}`, 1); last ??= `it has the spell ${s.id}`; }
        else if (s.k === 'soul') { add(dom, `l:${s.npc}:${s.name}`, s.value); add(dom, 'i:misc_soulgem_grand', s.n); }
        else if (s.k === 'talk') { // the line that brings a victim out
          const by = ex.npcs.get(s.npc);
          needs.add(s.npc);
          cells.add(s.cell);
          if (s.stands) add(dom, `j:${s.stands.quest}`, s.stands.value);
          add(dom, `t:${s.npc}`, 1);
          if (by) for (const [k, v] of resultKeys(infoById.get(s.expectInfo), by)) add(dom, k, v);
        }
      }
      if (step.beside) needs.add(step.beside);
      if (step.days) last ??= 'it moves the character\'s clock';
      for (const x of step.also ?? []) if (x.npc) add(dom, `l:${x.npc}:${x.name}`, x.value); else add(dom, `g:${x.name}`, x.value);
      if (step.act === 'kill') kill(step.npc);
      for (const v of step.falls ?? []) kill(v.npc, v.n);
      if (step.then) { add(dom, `d:${step.then}`, 1); add(dom, `n:${step.then}`, 1); needs.add(step.then); } // a copy of this character's own: nobody else waits for it
      if (step.act !== 'talk') continue;
      const npc = ex.npcs.get(step.npc);
      if (!npc) { last ??= `no NPC record ${step.npc}`; continue; }
      needs.add(npc.id);
      if (leavesOpen(infoById.get(step.choices?.at(-1)?.expectInfo ?? step.expectInfo))) { open = npc.id; asks.add(npc.id); }
      const expect = [step, ...(step.before ?? [])].flatMap((x) => [x.expectInfo, ...(x.sameInfo ?? []), ...(x.choices ?? []).map((c) => c.expectInfo)]).map((id) => infoById.get(id)).filter(Boolean);
      // What lifts the speaker's opinion before the line: not what the line itself gives (IC10's "alms for the
      // poor" at 30 gives 10, and a Redoran councillor's 24 is not enough for it).
      const lifts = [...(dom.get(`o:${npc.id}`) ?? [])], up = lifts.includes(ANY) ? 100 : lifts.reduce((a, v) => a + Math.max(0, v), 0);
      const own = copyOf(dom); // what this plan itself has done by now: a rank its LATER step gives is not here yet
      for (const i of expect) for (const [k, v] of resultKeys(i, npc)) add(dom, k, v);
      add(dom, `t:${npc.id}`, 1);
      // The lines ahead of the one the step expects: every greeting, then the topic's up to it.
      const before = [];
      const greets = greetings.map((i) => lineFor(npc, i, step.cell)).filter(Boolean);
      for (const l of [...greets, ...(linesOf.get(step.topic) ?? []).map((i) => lineFor(npc, i, step.cell)).filter(Boolean)]) for (const [k] of l.wrote) if (k.startsWith('j:')) sets.add(k.slice(2));
      const at = step.topic === null ? greets.findIndex((l) => l.id === String(step.expectInfo)) : -1;
      for (const l of at >= 0 ? greets.slice(0, at) : greets) if (!l.choice && (step.topic === null || l.heavy)) before.push(l);
      if (step.topic !== null) for (const i of linesOf.get(step.topic) ?? []) { if (i.id === String(step.expectInfo)) break; const l = lineFor(npc, i, step.cell); if (l && !l.choice) before.push(l); }
      // An answer has lines ahead of it too: Brara Morvayn's for a Redoran of rank 4 comes before the one for an
      // outsider (b5_morvaynhort 20 after b5_llethrihort).
      for (const x of [step, ...(step.before ?? [])]) for (const ch of x.choices ?? []) for (const l of x.topic === null ? greets : (linesOf.get(x.topic) ?? []).map((i) => lineFor(npc, i, step.cell)).filter(Boolean)) {
        if (l.id === String(ch.expectInfo)) break;
        if ((l.choice ? compare(ch.n, ...l.choice) : false) && !(ch.sameInfo ?? []).includes(l.id)) before.push(l);
      }
      // The greeting a global seam is there for (OT3-2186: Tienius talks because "you say you've been
      // attacked by assassins" opens, once a character): the plan stands on it and leaves what it writes.
      const opened = new Set((step.seams ?? []).filter((s) => s.k === 'global').map((s) => `g:${s.name}`));
      const opener = opened.size && step.topic !== null ? greets.find((l) => l.conds.some((c) => opened.has(c[0])) && l.conds.every((c) => canHold(c, [dom], globals).yes)) : null;
      if (opener) for (const [k, v] of opener.wrote) add(dom, k, v);
      talks.push({ npc, up, own, before: before.filter((l) => l !== opener), expect: [...expect.map((i) => lineFor(npc, i, step.cell)), opener].filter(Boolean) });
    }
    const bySteps = copyOf(dom);
    // The scripts of the cells it visits, and the global ones, whose tests its values newly pass.
    const running = new Set(globalScripts);
    for (const c of cells) for (const s of scriptsIn.get(c) ?? []) running.add(s);
    for (const s of watch) running.add(s);
    const none = [];
    for (let grew = true; grew;) {
      grew = false;
      for (const s of running) for (const e of effects.get(s) ?? []) {
        if (!e.asked.length || !e.asked.every((c) => canHold(c, [dom], globals).yes)) continue;
        if (!watch.has(s) && e.asked.every((c) => canHold(c, none, globals).yes)) continue; // a fresh character gets this too
        if (add(dom, e.k[0], e.k[1])) grew = true;
      }
    }
    for (const [k, vs] of dom) for (const v of vs) if (!bySteps.get(k)?.has(v)) for (const t of talks) add(t.own, k, v);
    for (const k of dom.keys()) if (k.startsWith('j:')) sets.add(k.slice(2));
    rows.set(plan.id, { plan, dom, needs, kills, talks, watch, last, sets, asks, open });
  }

  /** An NPC's disposition for a character holding the ranks and additions of `doms`: its lowest and highest. */
  const dispRange = (npc, doms) => {
    const ranks = new Map(), added = [0];
    let personality = 30, any = false;
    for (const d of doms) {
      for (const [k, vs] of d) if (k.startsWith('f:')) ranks.set(k.slice(2), Math.max(ranks.get(k.slice(2)) ?? 0, ...[...vs].map((v) => (v === ANY ? 1 : v))));
      for (const v of d.get(`o:${npc.id}`) ?? []) if (v === ANY) any = true; else added.push(v);
      for (const v of d.get('s:personality') ?? []) if (v !== ANY) personality = Math.max(personality, v);
    }
    const of = (r) => estimatedDisposition(npc, { female: false, race: 'dark elf', personality }, { ranks: r, expelled: new Set(), reactions: ex.reactions, gmst: ex.gmst });
    const base = [of(new Map()), of(ranks)];
    const up = added.filter((v) => v > 0).reduce((a, b) => a + b, 0), down = added.filter((v) => v < 0).reduce((a, b) => a + b, 0);
    return any ? { low: 0, high: 100, up } : { low: Math.min(...base) + down, high: Math.max(...base) + up, up };
  };
  const relevant = (q, npc) => q.dom.has(`o:${npc.id}`) || q.dom.has('s:personality') || (npc.faction && [...q.dom.keys()].some((k) => k.startsWith('f:') && (k.slice(2) === npc.faction || ex.reactions.get(npc.faction)?.get(k.slice(2)))));

  /** A filter an earlier plan's value cannot break: "at least n" of what only grows (a journal, a
   *  rank, a tally, and an item, whose seam adds what is missing on top), and a global or a local
   *  the plan's own seam sets again. */
  const heldAnyway = ([k, cmp], own) => (/^(?:g|l):/.test(k) ? own.has(k) : cmp === 'ge' || cmp === 'gt');

  /** Why plan `p` would feel that its character played `q` before it, or null. */
  const feels = (p, q) => {
    if (p.plan.kind === 'quest' && q.dom.has(`j:${p.plan.quest ?? p.plan.id}`)) return `journal ${p.plan.quest ?? p.plan.id}`;
    if (p.plan.faction && (q.dom.has(`f:${p.plan.faction}`) || q.dom.has(`x:${p.plan.faction}`))) return `faction ${p.plan.faction}`;
    for (const { npc: { id } } of p.talks) {
      if (q.open === id) return `${id} still asks the question it left open`;
      if (p.asks.has(id) && q.talks.some((t) => t.npc.id === id) && !(q.asks.has(id) && p.plan.id < q.plan.id)) return `${id} would ask this one's open question in the middle of it`;
    }
    for (const a of p.needs) {
      if (q.dom.has(`n:${a}`)) return `${a} is not where the data puts it`;
      for (const e of touching.get(a) ?? []) if (e.asked.some((c) => q.dom.has(c[0])) && e.asked.every((c) => canHold(c, [p.dom, q.dom], globals).yes) && !e.asked.every((c) => canHold(c, [p.dom], globals).yes)) return `a script moves ${a}`;
    }
    for (const s of p.watch) for (const e of effects.get(s) ?? []) if (e.asked.some((c) => q.dom.has(c[0]) && canHold(c, [q.dom], globals).yes !== canHold(c, [], globals).yes)) return `script ${s}`;
    for (const t of p.talks) {
      const disp = relevant(q, t.npc) ? { own: dispRange(t.npc, [p.dom]), both: dispRange(t.npc, [p.dom, q.dom]) } : null;
      for (const l of t.expect) {
        for (const c of l.conds) if (q.dom.has(c[0]) && !heldAnyway(c, p.dom) && [...q.dom.get(c[0])].some((v) => v === ANY || !compare(v, c[1], c[2]))) return `line ${l.id}: ${c.join(' ')}`;
        if (disp && l.disp > 0 && disp.both.low < disp.own.low && disp.both.low + t.up < l.disp) return `line ${l.id}: disposition ${l.disp}`;
      }
      for (const l of t.before) {
        const touched = l.conds.some((c) => q.dom.has(c[0])) || (disp && l.disp > disp.own.high && l.disp <= disp.both.high);
        if (!touched) continue;
        const holds = (doms, range) => l.conds.every((c) => canHold(c, doms, globals).yes) && !(range && l.disp > range.high);
        if (holds([t.own, q.dom], disp?.both) && !holds([t.own], disp?.own)) return `line ${l.id} answers first`;
      }
    }
    return null;
  };

  const out = {};
  const list = [...rows.values()];
  for (const p of list) {
    const clash = {};
    for (const q of list) if (p !== q && (p.plan.steps ?? []).length && (q.plan.steps ?? []).length) { const why = feels(p, q); if (why) clash[q.plan.id] = why; }
    out[p.plan.id] = { clash, needs: [...p.needs].sort(), kills: [...p.kills].map(([npc, shared]) => ({ npc, shared })), sets: [...p.sets].sort(), ...(p.last ? { last: p.last } : {}) };
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); if (i === -1) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
  const plansFile = opt('--plans'), out = opt('--out');
  const files = plansFile && out ? takeContentArgs(args) ?? args : [];
  if (!files.length) { console.error('usage: quest-foot.mjs --plans <plans.json> --out <foot.json> (--data-dir <Data Files> | <content files...>)'); process.exit(2); }
  const { plans } = JSON.parse(readFileSync(plansFile, 'utf8'));
  const foot = footprints(plans, files);
  writeFileSync(out, JSON.stringify(foot) + '\n');
  console.log(`${plans.length} plans: ${Object.values(foot).reduce((n, f) => n + Object.keys(f.clash).length, 0)} pairs one character may not play in that order`);
}
