// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3703, finding 2752: EVERY LINE OF A TALK ASKED THE SPEAKER ABOUT EVERY TOPIC OF THE GAME TWICE, an answered question three times. Now
// the last answer is handed on to the list beside it. The list must be the same to the letter: the engine's own functions, cut
// out of dialoguemanagerimp.cpp, hold the same talks as those of before (wasm-build/topicsonce-hosttest), with many speakers in many
// states of the journal, in an invented game and, where the files are, with the words, conditions and scripts of Morrowind.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const IMP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwdialogue', 'dialoguemanagerimp.cpp');
const HOST = join(ROOT, 'wasm-build', 'topicsonce-hosttest');
const ESM = join(process.env.OMW_MWDATA || join(ROOT, 'play', 'mwdata'), 'Morrowind.esm');
const CXX = process.env.CXX || 'c++';
const present = existsSync(IMP) && existsSync(join(HOST, 'test.cpp'));
const opts = present && spawnSync(CXX, ['--version'], { stdio: 'ignore' }).status === 0 ? {} : { skip: present ? 'no host c++' : 'openmw/ is not part of the server image' };

/** The function whose first line holds `head`, from the engine's own source. */
function cut(src: string, head: string): string {
  const at = src.indexOf(head);
  assert.ok(at >= 0 && src.indexOf(head, at + 1) < 0, `one "${head.trim()}" in dialoguemanagerimp.cpp`);
  return src.slice(src.lastIndexOf('\n', at) + 1, src.indexOf('\n    }\n', at) + 7);
}
const NOW = ['static bool topicsOnce()', ...['addTopicsFromText(', 'startDialogue(', 'executeScript(', 'executeTopic(', 'updateActorKnownTopics()\n    {', 'askActor()', 'markExhausted()\n    {',
  'getAvailableTopics()', 'keywordSelected(', 'questionAnswered(', 'persuade(', 'checkServiceRefused('].map((h) => 'DialogueManager::' + h)];
const SAME = ['getKeywordSearch() const', 'parseTopicIdsFromText(', 'updateOriginalDisposition()\n    {', 'inJournal(', 'searchDialogue(const', 'updateGlobals()\n    {', 'getTopicFlag('].map((h) => 'DialogueManager::' + h);

type Select = { type: string; fn?: string; compare: string; name: string; value: number };
type Info = { id: string; actor?: string; race?: string; cls?: string; faction?: string; gender?: number; disposition?: number; response: string; script?: string; selects?: Select[] };
const flat = (s: string, line = ' ') => s.replace(/\r?\n/g, line).replace(/[\t\x02]/g, ' ');
const dialogue = (type: number, id: string) => `D\t${type}\t${flat(id)}`;
const info = (i: Info) => ['I', i.id, i.actor ?? '', i.race ?? '', i.cls ?? '', i.faction ?? '', i.gender ?? -1, i.disposition ?? 0, flat(i.response), flat(i.script ?? '', '\x01'),
  ...(i.selects ?? []).map((s) => [s.type, s.fn ?? '', s.compare, flat(s.name), s.value].join('\x02'))].join('\t');
const PERSUASION = ['Admire', 'Intimidate', 'Taunt', 'Bribe'].flatMap((p) => [`${p} Success`, `${p} Fail`]);

/** An invented game: 60 topics whose answers name each other, with conditions on everything a script can change, and scripts that change it. */
function invented(): string {
  let seed = 3703;
  const draw = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 12) % n; };
  const topics = Array.from({ length: 60 }, (_, i) => (i % 7 ? `Topic ${i}x` : `little secret ${i}x`));
  const words = () => Array.from({ length: 1 + draw(4) }, () => `about ${topics[draw(60)]!.toLowerCase()} now`).join(' ');
  const selects = (choice?: number): Select[] => [
    ...(choice === undefined ? [] : [{ type: '1', fn: '50', compare: '0', name: '', value: choice }]),
    ...Array.from({ length: draw(3) }, () => ([
      { type: '4', compare: String(draw(6)), name: `quest${draw(8)}`, value: draw(4) * 10 }, { type: '5', compare: String(draw(6)), name: `thing${draw(5)}`, value: draw(3) },
      { type: 'T', compare: '0', name: '', value: draw(2) }, { type: '2', compare: '3', name: `global${draw(5)}`, value: draw(2) }] as Select[])[draw(4)]!)];
  const script = () => Array.from({ length: draw(3) }, () => [`Journal quest${draw(8)} ${draw(5) * 10}`, `AddTopic "${topics[draw(60)]}"`, `ModDisposition ${draw(40) - 20}`,
    `Player->AddItem thing${draw(5)} 1`, `Choice "yes" 1 "no" 2`, `Player->RemoveItem thing${draw(5)} 1`, 'Goodbye'][draw(7)]).join('\n');
  let n = 0;
  const some = (count: number, choices: boolean): string[] => Array.from({ length: count }, (_, i) => info({
    id: `i${++n}`, ...(draw(3) ? {} : { actor: `man${draw(12)}` }), ...(draw(4) ? {} : { race: `race${draw(3)}` }), ...(draw(4) ? {} : { faction: `guild${draw(3)}` }),
    disposition: draw(3) ? 0 : draw(90), response: words(), script: script(), selects: selects(choices && i % 3 === 0 ? 1 + draw(2) : undefined),
  }));
  const out: string[] = [];
  for (let g = 0; g < 10; g++) out.push(dialogue(2, `Greeting ${g}`), ...some(g === 9 ? 6 : 3, true));
  out.push(info({ id: 'hello', response: words() }));
  for (const t of topics) out.push(dialogue(0, t), ...some(1 + draw(6), true));
  for (const p of PERSUASION) out.push(dialogue(3, p), ...some(3, false));
  out.push(dialogue(3, 'Info Refusal'), info({ id: 'refused', response: 'not to you, topic 1x' }), dialogue(3, 'Service Refusal'), ...some(5, false));
  for (let i = 0; i < 12; i++) out.push(`N\tman${i}\t${i === 11 ? '' : `race${i % 3}`}\tsmith\tguild${i % 4}\t${i % 2}\t50`); // the last: a creature that speaks
  return out.join('\n') + '\n';
}

/** Morrowind's own dialogue, and everybody who can be spoken to. */
async function retail(): Promise<string> {
  const file = join(ROOT, 'server', 'tools', 'esm-reader.mjs');
  const { readRecords, sub, zstr } = await import(file) as { readRecords: (p: string) => Iterable<any>; sub: (r: any, n: string) => Buffer | undefined; zstr: (b?: Buffer) => string };
  const out: string[] = [], people: string[] = [];
  for (const rec of readRecords(ESM)) {
    if (rec.type === 'DIAL') out.push(dialogue(sub(rec, 'DATA')![0]!, zstr(sub(rec, 'NAME'))));
    else if (rec.type === 'NPC_') {
      const d = sub(rec, 'NPDT')!, flags = sub(rec, 'FLAG');
      const disposition = d.length === 12 ? d[2]! : d[44]!; // 12 bytes: worked out by the game; 52: all of it written down
      people.push(['N', zstr(sub(rec, 'NAME')), zstr(sub(rec, 'RNAM')), zstr(sub(rec, 'CNAM')), zstr(sub(rec, 'ANAM')), flags ? flags[0]! & 1 : 0, disposition].join('\t'));
    } else if (rec.type === 'INFO') {
      const d = sub(rec, 'DATA')!, selects: Select[] = [];
      for (const [k, v] of rec.subs as [string, Buffer][]) {
        if (k === 'SCVR') { const s = zstr(v); selects.push({ type: s[1]!, fn: s.slice(2, 4), compare: s[4]!, name: s.slice(5), value: 0 }); }
        else if (k === 'INTV' && selects.length) selects.at(-1)!.value = v.readInt32LE(0);
        else if (k === 'FLTV' && selects.length) selects.at(-1)!.value = v.readFloatLE(0);
      }
      out.push(info({ id: zstr(sub(rec, 'INAM')), actor: zstr(sub(rec, 'ONAM')), race: zstr(sub(rec, 'RNAM')), cls: zstr(sub(rec, 'CNAM')), faction: zstr(sub(rec, 'FNAM')),
        gender: d.readInt8(9), disposition: d.readInt32LE(4), response: zstr(sub(rec, 'NAME')), script: zstr(sub(rec, 'BNAM')), selects }));
    }
  }
  return out.concat(people).join('\n') + '\n';
}

function run(imp: string, game: string, size: [number, number, number]): string {
  const dir = tmpDir('topicsonce-');
  try {
    writeFileSync(join(dir, 'now.inc'), NOW.map((h) => cut(imp, h)).join('\n'));
    writeFileSync(join(dir, 'same.inc'), SAME.map((h) => cut(imp, h)).join('\n'));
    writeFileSync(join(dir, 'game.txt'), game);
    const exe = join(dir, 'talk');
    const cc = spawnSync(CXX, ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', '-I', dir, '-I', HOST, join(HOST, 'test.cpp'), '-o', exe], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 3000));
    const r = spawnSync(exe, [join(dir, 'game.txt'), ...size.map(String)], { encoding: 'utf8', timeout: 240_000 });
    return (r.stdout + r.stderr + (r.status === 0 ? '' : `exit ${r.status ?? r.signal}`)).slice(0, 2000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const times = (out: string, what: string) => Number(new RegExp(`^${what}: (\\d+) times`, 'm').exec(out)?.[1] ?? 0);

test('finding 2752: the list, the looks and all that is said are the same as before, with one asking less a line', opts, () => {
  const out = run(readFileSync(IMP, 'utf8'), invented(), [12, 40, 30]);
  assert.match(out, /^480 talks the same$/m, out);
  for (const what of ['greeting', 'topic', 'answer', 'persuasion', 'service', 'one service', 'elsewhere, and the list again']) assert.ok(times(out, what) >= 40, `${what} was hardly played:\n${out}`);
});

test('finding 2752: the same with the topics, conditions and scripts of Morrowind', { ...opts, ...(opts.skip || existsSync(ESM) ? {} : { skip: 'no Morrowind.esm' }) }, async (t) => {
  const out = run(readFileSync(IMP, 'utf8'), await retail(), [60, 4, 12]);
  t.diagnostic(out);
  assert.match(out, /^240 talks the same$/m, out);
  for (const what of ['greeting', 'topic', 'persuasion']) assert.ok(times(out, what) >= 40, `${what} was hardly played:\n${out}`);
});

test('the comparison sees a list handed on too long, and a look worked out too early', opts, () => {
  const imp = readFileSync(IMP, 'utf8'), game = invented();
  const without = (was: string, is: string) => { assert.equal(imp.split(was).length, 2, `one "${was.trim()}"`); return run(imp.replace(was, is), game, [12, 40, 30]); };
  assert.match(without('        mAsked = false; // asked for again later, by whom ever: anew\n', ''), /differs|askings/, 'an old answer is given out again');
  assert.match(without('        if (mAsked)\n            markExhausted();\n', '        if (mAsked)\n            (void)0;\n'), /differs/, 'the looks');
});

test('an asking is handed on only where the list follows at once', opts, () => {
  const imp = readFileSync(IMP, 'utf8'), gui = readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwgui', 'dialogue.cpp'), 'utf8');
  // In the manager: nothing comes after it but the end of the function (the answer to a question asks anew at its end).
  for (const f of ['startDialogue(', 'reopenMenu(ResponseCallback* callback)\n', 'executeTopic(']) assert.match(cut(imp, 'DialogueManager::' + f), /addTopicsFromText\(info->mResponse\);\s*(return true;\s*)?\}/, f);
  assert.match(cut(imp, 'DialogueManager::questionAnswered('), /executeScript\(info->mResultScript, mActor\);[\s\S]*mAsked = topicsOnce\(\);[\s\S]*askActor\(\);/);
  assert.match(cut(imp, 'DialogueManager::checkServiceRefused('), /addTopicsFromText\(info->mResponse, false\);/, 'one service refused brings no list');
  // What the comparison cannot see: reopenMenu is a stand-in there (its text is checked above), and so are the conditions. The engine's
  // Detected rolls a die at every asking; retail has it in greetings only, never for a topic.
  // In the window: one place asks for the list, updateTopics. A new one would have to say which line its list belongs to.
  assert.equal(gui.split('getAvailableTopics()').length, 2, 'the list is asked for in one place');
  // The list is the next thing it asks for.
  for (const call of ['->keywordSelected(topicId, mCallback.get());', '->questionAnswered(id, mCallback.get());', '->persuade(type, mCallback.get());'])
    assert.match(gui.slice(gui.indexOf(call) + call.length).slice(0, 60), /^\s*(mCallback->)?updateTopics\(\);/, call);
  assert.match(cut(gui, 'DialogueWindow::setPtr('), /startDialogue\(actor[\s\S]*setTitle\([^\n]*\n\s*updateTopics\(\);/);
});
