// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// WHAT THE JOURNAL DOES NOT COUNT (OT3-1063). The plans follow the journal; many lines of the three games pay, take, remember or show something
// and write no stage: the museum of Mournhold, the smiths, gifts, slaves, promotions, bets, the stock of Raven Rock. Each of them is said here on the
// real server, with its real checks, by model pages that run the line's own result: by A with a friend in their party and a stranger beside them,
// then by that stranger, then A comes back on a new page.
//   What must hold: whoever said the line has on the server what their own game has; nobody else has anything of it; the second one gets the same
//   as the first; a new login brings it all back.
//   The suite plays every tenth line; NOJOURNAL=<regex on "speaker|topic"> those (. = all, about six minutes).  NOJOURNAL_LOG=<file>  OMW_TEST_TABLES=<build-tables.sh output>
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { onLog } from '../src/log';
import { tmpDataDir } from './helpers';
import { CONTENT, MW, skip } from './partydrops';
import { loadLibs, ModelClient, openWorld, type World } from '../bots/questmodel';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const PICK = process.env.NOJOURNAL ? new RegExp(process.env.NOJOURNAL, 'i') : undefined;
const lc = (s: unknown): string => String(s ?? '').toLowerCase();
const nap = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
interface Line { dial: string; info: Any; npc: string; cell: string }
/** The result without its comments. */
const bare = (r: unknown): string => String(r ?? '').split(/\r?\n/).map((l) => l.replace(/;.*$/, '').trim()).filter(Boolean).join('\n');
const MATTERS = /\b(additem|removeitem|addspell|removespell|pcraiserank|pcjoinfaction|pclowerrank|pcexpell|pcclearexpelled|modpcfacrep|enable|disable|setpccrimelevel|modpccrimelevel)\b|^set\s/im;
/** Said by nobody in play (the voyage to Seyda Neen), or known by their own findings: a bed is one room for a night (815, 1567). */
const NOT = /^(chargen|player)/;

/** Hidden from a new character until a quest brings them out: nobody to talk to here. */
const AWAY = new Set(['aldam berendus', 'alfbrand', 'audmund', 'bryngrim', 'constans atrius', 'king hlaalu helseth', 'ormvard', 'uryn maren', 'valgeir']);

/** What a page's character has: pack, globals, locals, ranks, and what is hidden from it round about. */
type State = Record<string, number | string>;
const HOURS = new Set(['gamehour', 'day', 'month', 'year', 'dayspassed', 'timescale', 'random100']);
const ofPage = (c: ModelClient): State => {
  const me = c.me, out: State = {};
  for (const [id, n] of Object.entries(me.items)) if (n > 0) out[`item ${id}`] = n;
  for (const [k, v] of Object.entries(me.globals)) if (!HOURS.has(k) && v !== 0) out[`global ${k}`] = v;
  for (const [npc, vars] of me.locals) for (const [k, v] of Object.entries(vars)) if (v !== 0) out[`local ${npc}.${k}`] = v;
  for (const [f, v] of me.factions) if (v.rank > 0 || v.expelled) out[`faction ${f}`] = `${v.rank}|${v.reputation}|${v.expelled}`;
  for (const s of extraOf(c).spells) out[`spell ${s}`] = 1;
  if (extraOf(c).bounty) out['bounty'] = extraOf(c).bounty;
  return out;
};
const ofServer = (w: World, c: ModelClient): State => {
  const doc = (w.server.playerStore.getCached(c.charId) ?? {}) as Any, out: State = {};
  for (const i of doc.inventory ?? []) out[`item ${lc(i.id)}`] = Number(out[`item ${lc(i.id)}`] ?? 0) + i.n;
  for (const [k, v] of Object.entries((doc.globals ?? doc.globalVars ?? {}) as Record<string, Any>)) { const n = Number(v?.value ?? v); if (!HOURS.has(lc(k)) && n !== 0) out[`global ${lc(k)}`] = n; }
  for (const refs of Object.values((doc.memberVars ?? {}) as Record<string, Record<string, Record<string, number>>>)) for (const [key, vars] of Object.entries(refs)) for (const [k, v] of Object.entries(vars)) if (v !== 0) out[`local ${w.data.recOf(key)}.${lc(k)}`] = v;
  for (const [f, v] of Object.entries((doc.factions ?? {}) as Record<string, Any>)) if (v.rank > 0 || v.expelled) out[`faction ${lc(f)}`] = `${v.rank}|${v.reputation ?? 0}|${v.expelled === true}`;
  for (const s of doc.spells ?? []) out[`spell ${lc(s)}`] = 1;
  if (doc.bounty) out['bounty'] = doc.bounty;
  return out;
};
/** What the model page does not keep itself: the spells a line teaches or cures, and the price on the head. */
const extra = new WeakMap<ModelClient, { spells: Set<string>; bounty: number }>();
const extraOf = (c: ModelClient) => extra.get(c) ?? extra.set(c, { spells: new Set(), bounty: 0 }).get(c)!;
const teach = (c: ModelClient, res: string): void => {
  const x = extraOf(c), spell = (what: string) => [...res.matchAll(new RegExp(`player"?\\s*->\\s*${what}[\\s,]+(?:"([^"]+)"|([^\\s,]+))`, 'gi'))].map((m) => lc(m[1] ?? m[2]));
  const add = spell('addspell'), remove = spell('removespell');
  for (const s of add) x.spells.add(s); for (const s of remove) x.spells.delete(s);
  if (add.length + remove.length) c.tc.sendEvent('PlayerSpellbook', { add, remove });
  for (const m of res.matchAll(/(set|mod)pccrimelevel[\s,]+(-?\d+)/gi)) {
    const base = x.bounty; x.bounty = Math.max(0, /set/i.test(m[1]!) ? Number(m[2]) : base + Number(m[2]));
    c.tc.sendEvent('CrimeUpdate', { bounty: x.bounty, base });
  }
};
const differs = (a: State, b: State, skipped = /^$/): string[] => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !skipped.test(k) && String(a[k] ?? 0) !== String(b[k] ?? 0)).map((k) => `${k}: ${a[k] ?? 0} / ${b[k] ?? 0}`);

test('what the journal does not count: each its own, the same for the second, and still there after a new login', { skip, timeout: 3_600_000 }, async (t) => {
  let tables = process.env.OMW_TEST_TABLES;
  if (!tables) {
    tables = tmpDataDir();
    execFileSync('sh', [fileURLToPath(new URL('../tools/build-tables.sh', import.meta.url)), MW!, tables], { stdio: 'ignore' });
  }
  const libs = await loadLibs();
  const w: World & { close(): Promise<void> } = await openWorld([], MW!, tables, { libs, realChecks: true, scriptClasses: true });
  const noted = new Map<string, Set<string>>();
  t.after(onLog((e) => { // what the server holds against an honest player
    if (e['level'] === 'debug' || (e['level'] === 'info' && !/anomaly|refus|drop/.test(String(e['event'])))) return;
    for (const k of ['name', 'player', 'from', 'by', 'account']) { const n = e[k]; if (typeof n === 'string' && /^nj\d/.test(n)) (noted.get(n) ?? noted.set(n, new Set()).get(n)!).add(`${e['event']}${e['kind'] ? ` ${e['kind']}` : ''}${e['reason'] ? ` (${e['reason']})` : ''}`); }
  }));
  const { data } = w, db = data.db as Any, lines: Line[] = [], nobody: string[] = [];
  for (const d of db.dials.values()) if (d.type !== 4) for (const info of d.infos.values()) {
    const r = bare(info.result);
    if (!MATTERS.test(r) || /^(player\s*->\s*)?journal\b/im.test(r)) continue;
    // Who says it, and where they stand.
    const ids: string[] = d.id === 'price on your head' ? ['phane rielle'] : info.actor ? [lc(info.actor)] : [...data.at.keys()].filter((id) => { const n = data.speaker(id); return n && !n.creature && libs.plans.speakerFits(n, info, db.extra.get(info.id) ?? {}); });
    const npc = ids.find((id) => !data.corpse(id) && !data.hidden.has(id) && (data.at.get(id) ?? []).some((p) => lc(p.cell).startsWith(lc(info.cell))));
    if (!npc || NOT.test(npc)) { nobody.push(`${info.actor ?? info.faction ?? info.class ?? '?'}|${d.id}`); continue; }
    if (!PICK || PICK.test(`${npc}|${d.id}`)) lines.push({ dial: d.id, info, npc, cell: data.at.get(npc)!.find((p) => lc(p.cell).startsWith(lc(info.cell)))!.cell });
  }
  const placesOf = (rec: string): { refKey: string; cell: string }[] => [...(db.placed as Map<string, { id: string; cell: string }>)].filter(([k, x]) => lc(x.id) === rec && x.cell && /^c:\d+:\d+$/.test(k))
    .map(([k, x]) => ({ refKey: k.replace(/\d+$/, (n) => String(Number(n) + 1)), cell: x.cell }));
  const bad: string[] = [], said: string[] = [];
  let n = 0;
  const play = async (l: Line): Promise<void> => {
    const id = ++n, tag = `${l.npc}|${l.dial}|${l.info.id} {${bare(l.info.result).replace(/\n/g, ' ; ').slice(0, 140)}}`, fault = (s: string): void => { bad.push(`${tag}: ${s}`); };
    const a = await ModelClient.join(w, `nj${id}a`), f = await ModelClient.join(w, `nj${id}f`), s = await ModelClient.join(w, `nj${id}s`);
    a.farLocals = s.farLocals = true;
    let again: ModelClient | undefined;
    try {
      const who = (c: ModelClient) => w.server.roster.get(c.playerId)!;
      w.server.social.partyInvite(who(a), who(f).accountKey);
      w.server.social.partyAccept(who(f), who(a).accountKey);
      const pos = (w.data.inCell.get(l.cell)?.find((b) => b.rec === l.npc)?.pos ?? (/^-?\d+,-?\d+$/.test(l.cell) ? l.cell.split(',').map((x) => (Number(x) + 0.5) * 8192).concat(100) : [0, 0, 0])) as [number, number, number];
      for (const c of [a, f, s]) await c.go(l.cell, pos);
      // What the line takes, and a rank to raise or be put out of.
      const res = bare(l.info.result);
      const shown = [...res.matchAll(/(?:^|\n)\s*(?:"([^"]+)"|([^\s">]+))\s*->\s*(enable|disable)\b/gi)].map((m) => ({ rec: lc(m[1] ?? m[2]), off: /disable/i.test(m[3]!) }));
      const ready = async (c: ModelClient): Promise<void> => {
        for (const m of res.matchAll(/player"?\s*->\s*removeitem[\s,]+(?:"([^"]+)"|([^\s,]+))[\s,]*(\d+)?/gi)) for (let k = 0; k < 1; k++) (c as Any).addItem(lc(m[1] ?? m[2]), Number(m[3] ?? 1000));
        const x = extraOf(c), ill = [...res.matchAll(/player"?\s*->\s*removespell[\s,]+(?:"([^"]+)"|([^\s,]+))/gi)].map((m) => lc(m[1] ?? m[2]));
        if (ill.length) { for (const s of ill) x.spells.add(s); c.tc.sendEvent('PlayerSpellbook', { add: ill, remove: [] }); }
        if (/(setpccrimelevel[\s,]+0|modpccrimelevel[\s,]+-)/i.test(res)) { c.tc.sendEvent('CrimeUpdate', { bounty: 900, base: x.bounty, kind: 'theft' }); x.bounty = 900; }
        if (/pcraiserank|pclowerrank|pcexpell|pcclearexp|modpcfacrep/i.test(res)) {
          const fac = lc(/(?:pcraiserank|pclowerrank|pcexpell|pcclearexpelled|modpcfacrep)[\s,]*(?:-?\d+)?[\s,]*(?:"([^"]+)")?/i.exec(res)?.[1] ?? w.data.speaker(l.npc)?.faction);
          if (fac) { (c as Any).setFaction(fac, { rank: 2 }); if (/pcclearexp/i.test(res)) (c as Any).setFaction(fac, { expelled: true }); }
        }
      };
      const settle = async (c: ModelClient): Promise<string[]> => { let d: string[] = []; for (const end = Date.now() + 4_000; Date.now() < end; await nap(20)) { d = differs(ofPage(c), ofServer(w, c)); if (d.length === 0) break; } return d; };
      const say = async (c: ModelClient): Promise<string | undefined> => {
        await ready(c);
        const d0 = await settle(c);
        if (d0.length) return `before the line, page / server: ${d0.join(', ')}`;
        noted.delete(c.name); // what was handed over above, before the talk, is the test's own
        who(c).lastInputAt = who(c).lastActivityAt = Date.now();
        await c.cmd(`bot:talk:${l.npc}`);
        const x = c as Any;
        if (!x.talk) return `no talk: ${JSON.parse(x.state.bot).result}`;
        await x.say('topic', { info: l.info.id, result: l.info.result, text: '', dial: l.dial, unsure: [] }, l.dial);
        teach(c, res);
        for (const y of shown) if (!(data.at.get(y.rec) ?? []).some((p) => (c as Any).around().includes(p.cell))) { // a thing, or somebody out of sight: the game tells it all the same (mp.takeScriptNotes)
          const p = placesOf(y.rec)[0]; if (p) c.tc.sendEvent('ObjectEnabled', { ref: { __refnum: { index: Number(p.refKey.split(':')[1]), contentFile: Number(p.refKey.split(':')[2]) } }, cellKey: p.cell, enabled: !y.off, script: `@dialogue:${l.npc}` });
        }
        await c.cmd('bot:bye');
        const d = await settle(c);
        return d.length ? `page / server: ${d.join(', ')}` : undefined;
      };
      // The stranger's own view of whom the line shows or hides (a friend in the party looks at the leader's world).
      const spotOf = (cell: string, rec: string): [number, number, number] => (w.data.inCell.get(cell)?.find((b) => b.rec === rec)?.pos ?? (/^-?\d+,-?\d+$/.test(cell) ? cell.split(',').map((x) => (Number(x) + 0.5) * 8192).concat(100) : [0, 0, 0])) as [number, number, number];
      const seenBy = async (c: ModelClient): Promise<string> => {
        const out: string[] = [];
        for (const x of shown) for (const p of placesOf(x.rec).slice(0, 1)) { await c.go(p.cell, spotOf(p.cell, x.rec)); await nap(300); out.push(`${x.rec} ${(c as Any).offRefs.get(p.cell)?.has(p.refKey) ? 'off' : 'on'}`); }
        if (shown.length) await c.go(l.cell, pos);
        return out.join(', ');
      };
      const view = await seenBy(s);
      const before = [ofPage(f), ofPage(s)], none = ofPage(a);
      const why = await say(a);
      if (why && AWAY.has(l.npc) && /no talk: no-npc/.test(why)) { nobody.push(`${l.npc}|${l.dial} (hidden until a quest)`); return; }
      if (why) { fault(`A: ${why}`); if (/no talk/.test(why)) return; }
      const got = differs(none, ofPage(a));
      await nap(150);
      // Rank and pack of the others are as they were.
      const leakF = differs(before[0]!, ofPage(f)).concat(differs(before[0]!, ofServer(w, f))), leakS = differs(before[1]!, ofPage(s)).concat(differs(before[1]!, ofServer(w, s)));
      if (leakF.length) fault(`the friend beside them, before / after: ${leakF.join(', ')}`);
      if (leakS.length) fault(`the stranger beside them, before / after: ${leakS.join(', ')}`);
      const view2 = await seenBy(s);
      if (view2 !== view) fault(`the stranger sees ${view2}, before the line ${view}`);
      const aHas = ofPage(a);
      const why2 = await say(s);
      if (why2) fault(`the second one: ${why2}`);
      const got2 = differs(before[1]!, ofPage(s));
      const unlike = got.filter((x) => !got2.includes(x)).concat(got2.filter((x) => !got.includes(x)));
      if (unlike.length) fault(`the second one got something else: ${unlike.join(', ')}`);
      const aThen = differs(aHas, ofPage(a)).concat(differs(aHas, ofServer(w, a)));
      if (aThen.length) fault(`the first one, after the second: ${aThen.join(', ')}`);
      a.close(); await a.tc.closed;
      again = await ModelClient.join(w, a.name, true);
      await again.cameBack(a);
      const back0 = (w.server.playerStore.getCached(again.charId) ?? {}) as Any;
      extra.set(again, { spells: new Set((back0.spells ?? []).map(lc)), bounty: back0.bounty ?? 0 });
      await again.go(l.cell, pos);
      for (const end = Date.now() + 2_000; differs(aHas, ofPage(again)).length && Date.now() < end;) await nap(20);
      const back = differs(aHas, ofPage(again));
      if (back.length) fault(`after a new login, had / has: ${back.join(', ')}`);
      // What the line shows or hides: so for whoever said it after a new login.
      for (const x of shown) for (const p of placesOf(x.rec).slice(0, 1)) {
        await again.go(p.cell, spotOf(p.cell, x.rec)); await nap(300);
        said.push(`  ${x.rec} ${x.off ? 'hidden' : 'shown'} in ${p.cell}`);
        const off = (c: ModelClient): boolean => (c as Any).offRefs.get(p.cell)?.has(p.refKey) === true;
        if (off(again) !== x.off) fault(`after a new login ${x.rec} is ${x.off ? 'there' : 'not there'}`);
      }
      for (const c of [a, s]) { const x = [...(noted.get(c.name) ?? [])]; if (x.length) fault(`held against ${c === a ? 'A' : 'the second one'}: ${x.join(', ')}`); }
      said.push(`${tag}: ${got.join(', ') || 'nothing the model keeps'}`);
    } catch (e) { fault(`threw ${String((e as Error).message).slice(0, 200)}`); } finally { for (const c of [a, f, s, again]) if (c && !c.closed) c.close(); }
  };
  if (!PICK) lines.splice(0, lines.length, ...lines.filter((_, i) => i % 10 === 0));
  assert.ok(lines.length > 0, 'no line to say');
  try {
    const todo = [...lines];
    await Promise.all(Array.from({ length: 8 }, async () => { for (let l = todo.shift(); l; l = todo.shift()) await play(l); }));
  } finally {
    if (process.env.NOJOURNAL_LOG) writeFileSync(process.env.NOJOURNAL_LOG, [`${lines.length} lines, ${said.filter((x) => !x.startsWith('  ')).length} said by both and logged in again, ${nobody.length} with nobody to say them`, '-- FAULTS', ...bad.sort(), '-- SAID', ...said.sort(), '-- NOBODY', ...nobody.sort()].join('\n'));
    await w.close();
  }
  t.diagnostic(`${lines.length} lines, ${said.filter((x) => !x.startsWith('  ')).length} said by two and logged in again, ${nobody.length} with nobody to say them`);
  assert.equal(bad.length, 0, `${bad.length}:\n${bad.slice(0, 25).join('\n')}`);
});
