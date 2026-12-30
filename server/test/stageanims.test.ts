// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 186: a quest stage's one-shot animation (EndGame's Death1 on Akulakhan and the
// Heart chamber's bridge) is lost at relog, because the browser never loads a save. The scanner lists
// every terminal group a script plays under a journal stage (terminalStageAnims), and the client's
// table (scripts/mp/stageanims.lua) must be exactly that list over the retail scripts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const LUA = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'stageanims.lua');
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')]
  .find((d): d is string => !!d && ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].every((f) => existsSync(join(d, f))));

// A copy of server/ alone (the peer image, the pinned full suite) has no client Lua, though the retail files may be there.
const SKIP = !existsSync(LUA) ? 'openmw/ is not part of the server image' : MW ? false : 'no retail ESMs';

type Row = { script: string; target: string | null; group: string; quest: string; index: number };
type Scan = {
  terminalStageAnims: (id: string, text: string) => Row[];
  load: (files: string[]) => { scripts: Map<string, string> };
  loadOrderFrom: (dir: string) => string[];
};
const scan = async () => await import('../tools/scan-quests.mjs' as string) as Scan;

test('finding 186 scan: a terminal group under the stage the script writes, or under a journal gate', async () => {
  const { terminalStageAnims } = await scan();
  const endGame = 'begin EndGame\r\njournal C3_DestroyDagoth 20 \t;several things\r\n;\t"heart_Akulakhan"->PlayGroup, Death1\r\n'
    + '"in_akulakhan00"->PlayGroup, Death1\r\n"in_dagoth_bridge00"->PlayGroup, Death1\r\nStopScript EndGame\r\nend';
  assert.deepEqual(terminalStageAnims('EndGame', endGame), [
    { script: 'endgame', target: 'in_akulakhan00', group: 'death1', quest: 'c3_destroydagoth', index: 20 },
    { script: 'endgame', target: 'in_dagoth_bridge00', group: 'death1', quest: 'c3_destroydagoth', index: 20 },
  ]);
  const gated = 'if ( GetJournalIndex X_Q > 9 )\n if ( done == 0 )\n  PlayGroup "Death2"\n  set done to 1\n endif\nendif\nPlayGroup Death1';
  assert.deepEqual(terminalStageAnims('s', gated), [{ script: 's', target: null, group: 'death2', quest: 'x_q', index: 10 }],
    'the gated one at the gate, self; the ungated one (no stage written) is not a stage effect');
  assert.deepEqual(terminalStageAnims('s', 'Journal A 10\nJournal B 20\n"x"->PlayGroup Death1'), [], 'two stages written: which one is unknown');
  assert.deepEqual(terminalStageAnims('s', 'Journal A 10\n"x"->PlayGroup Idle2\n"x"->LoopGroup Idle3 5'), [], 'not a terminal group');
  assert.deepEqual(terminalStageAnims('s', 'if ( GetPCCell "c" == 1 )\n PlayGroup "death1"\nendif'), [], 'a cell gate is no stage');
});

test('finding 186: scripts/mp/stageanims.lua lists exactly the scanner\'s retail rows', { skip: SKIP }, async () => {
  const { terminalStageAnims, load, loadOrderFrom } = await scan();
  const db = load(loadOrderFrom(MW!));
  const want: Row[] = [];
  for (const [id, text] of db.scripts) want.push(...terminalStageAnims(id, text));
  const key = (r: Row) => `${r.script}|${r.target ?? ''}|${r.group}|${r.quest}|${r.index}`;
  const lua = readFileSync(LUA, 'utf8');
  const have: string[] = [];
  const re = /\{\s*script = '([^']+)', target = (?:'([^']+)'|nil), group = '([^']+)', quest = '([^']+)', index = (\d+) \}/g;
  for (let m; (m = re.exec(lua));) have.push(`${m[1]}|${m[2] ?? ''}|${m[3]}|${m[4]}|${m[5]}`);
  assert.deepEqual(have.sort(), want.map(key).sort());
  assert.ok(want.some((r) => r.target === 'in_akulakhan00' && r.quest === 'c3_destroydagoth' && r.index === 20), 'EndGame\'s Akulakhan is listed');
});

// Finding 1450: where no stage says it, the script's own local does (M.KEPT). Every retail script that plays a
// terminal group is named here, so another one cannot come in unseen.
test('finding 1450: every retail script with a terminal group is judged, and M.KEPT is what the scripts say', { skip: SKIP }, async () => {
  const { load, loadOrderFrom } = await scan();
  const db = load(loadOrderFrom(MW!));
  const text = (id: string) => [...db.scripts].find(([k]) => k.toLowerCase() === id)![1].replace(/;[^\r\n]*/g, '').toLowerCase();
  const judged: Record<string, string> = {
    endgame: 'by stage (finding 186)', sothaoillever: 'kept', cavein_script: 'kept',
    lorkhanheart: 'hides itself (finding 887)', dagothurcreature1: 'sparkles of the moment', drowned: 'corpses',
    rockslide: 'falls behind the player: without it a way more is open, none less',
  };
  const plays = [...db.scripts].filter(([, t]) => /(play|loop)group[\s,"]+death/i.test(t.replace(/;[^\r\n]*/g, ''))).map(([k]) => k.toLowerCase());
  assert.deepEqual(plays.sort(), Object.keys(judged).sort());
  const lua = readFileSync(LUA, 'utf8');
  const rows = [...lua.matchAll(/\{\s*script = '([^']+)', var = '([^']+)', value = (\d+), target = (?:'([^']+)'|nil), group = '([^']+)' \}/g)];
  assert.deepEqual(rows.map((r) => r[1]).sort(), Object.keys(judged).filter((k) => judged[k] === 'kept').sort());
  for (const [, script, v, value, target, group] of rows) {
    const t = text(script!);
    const play = t.search(new RegExp(`${target ? `"${target}"->` : '(?<!->)'}playgroup[\\s,]+"?${group}`));
    assert.ok(play > 0, `${script} plays ${group}`);
    const writes = [...t.matchAll(new RegExp(`(?<!["\\w.])set ${v} to (\\d+)`, 'g'))].map((m) => Number(m[1]));
    assert.equal(Math.max(...writes), Number(value), `${script}.${v}: ${value} is the last value`);
  }
});

// Finding 1377: whom a line of dialogue frees of a spell that shows (M.FREED), and the stages that stand for it.
test('finding 1377: M.FREED is every spell a line takes off somebody else by name, with the stages behind it', { skip: SKIP }, async () => {
  const { readRecords, sub, zstr } = await import('../tools/esm-reader.mjs' as string) as { readRecords(f: string): Iterable<{ type: string; subs: [string, Buffer][] }>; sub(r: unknown, n: string): Buffer | undefined; zstr(b?: Buffer): string };
  type Line = { text: string; asks: string[] };
  const lines: Line[] = [];
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(join(MW!, f))) {
    if (r.type !== 'INFO') continue;
    const asks: string[] = [];
    r.subs.forEach(([n, b], i) => { const v = r.subs[i + 1]; if (n === 'SCVR' && v?.[0] === 'INTV') asks.push(`${zstr(b).slice(2)}${v[1].readInt32LE(0)}`.toLowerCase()); });
    lines.push({ text: zstr(sub(r, 'BNAM')).toLowerCase().replace(/;.*$/gm, ''), asks });
  }
  const freed = new Map<string, Set<number>>();
  for (const { text } of lines) for (const m of text.matchAll(/^\s*"?([^"\r\n>]+?)"?\s*->\s*removespell[\s,]+"?([^"\r\n]+?)"?\s*$/gm)) {
    if (m[1] === 'player') continue;
    const said = /^\s*journal[\s,]+"?([^"\r\n]+?)"?[\s,]+(\d+)/m.exec(text), key = `${m[1]}|${m[2]}|${said?.[1]}`;
    freed.set(key, (freed.get(key) ?? new Set()).add(Number(said?.[2])));
  }
  const rows = [...readFileSync(LUA, 'utf8').matchAll(/\['([^']+)'\] = \{ quest = '([^']+)', at = \{([^}]*)\}, spell = '([^']+)' \}/g)];
  assert.deepEqual(rows.map((r) => `${r[1]}|${r[4]}|${r[2]}`), [...freed.keys()]);
  for (const [, who, quest, at, spell] of rows) {
    const own = freed.get(`${who}|${spell}|${quest}`)!, all = [...at!.matchAll(/\[(\d+)\] = true/g)].map((m) => Number(m[1]));
    assert.deepEqual([...own].filter((i) => !all.includes(i)), [], 'each stage of such a line');
    const writes = (i: number) => lines.filter((l) => new RegExp(`^\\s*journal[\\s,]+"?${quest}"?[\\s,]+${i}\\s*$`, 'm').test(l.text));
    for (const i of all.filter((x) => !own.has(x))) {
      const by = writes(i);
      assert.ok(by.length > 0 && by.every((l) => l.asks.some((a) => [...own].some((o) => a === `jx0${quest}${o}`))), `${quest} ${i} comes from one of those alone`);
    }
  }
});
