// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2824: a Russian, Polish or Czech Morrowind from one's own Data Files was read with the Western alphabet.
// EVERY TEXT IN THIS FILE IS MADE UP.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

const file = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(file) ? {} : { skip: 'play/ is not part of the server image' };
type Page = {
  omwIniTexts(b: Uint8Array): Record<string, string>;
  omwOwnAlphabet(esm: Blob, rooms: () => Promise<string[]>): Promise<string>;
};
function page(): Page & { said: string[] } {
  const said: string[] = [], src = /\/\*GAMETEXTS\*\/([\s\S]*?)\/\*END GAMETEXTS\*\//.exec(readFileSync(file, 'utf8'))![1];
  return { ...new Function('window', 'FS', 'append', `${src}\nreturn { omwIniTexts, omwOwnAlphabet };`)({}, {}, (t: string) => said.push(t)) as Page, said };
}
/** One byte a letter, as the old Windows alphabets have it. */
function bytes(s: string, enc: string): Uint8Array<ArrayBuffer> {
  const of = new Map(Array.from({ length: 256 }, (_, i) => [new TextDecoder(enc).decode(new Uint8Array([i])), i]));
  return new Uint8Array(Array.from(s, (c) => { const b = of.get(c); assert.ok(b !== undefined, `${c} is not in ${enc}`); return b; }));
}
const cat = (...p: Uint8Array[]) => new Uint8Array(Buffer.concat(p));
const chunk = (tag: string, head: number, b: Uint8Array) => { const h = Buffer.alloc(head); h.write(tag); h.writeUInt32LE(b.length, 4); return cat(h, b); };
/** A Morrowind.esm of game settings: numbers and texts, then a record of bytes that are no text at all. */
const esm = (words: Uint8Array) => new Blob([cat(chunk('TES3', 16, new Uint8Array(300)),
  ...Array.from({ length: 40 }, (_, i) => cat(
    chunk('GMST', 16, cat(chunk('NAME', 8, bytes(`sWord${i}`, 'windows-1252')), chunk('STRV', 8, words))),
    chunk('GMST', 16, cat(chunk('NAME', 8, bytes(`iNumber${i}`, 'windows-1252')), chunk('INTV', 8, new Uint8Array([0xc1, 0xc2, 0xc3, 0xb9])))))),
  chunk('SCPT', 16, new Uint8Array(9000).fill(0xe0)))]);

const LANGUAGES: [string, string, string, string][] = [
  ['Russian', 'windows-1251', 'win1251', 'Вы не можете отдыхать здесь: враги рядом. Меч %s сломан'],
  ['Polish', 'windows-1250', 'win1250', 'Nie możesz tu odpocząć, bo wrogowie są blisko. Miecz %s złamał się'],
  ['Czech', 'windows-1250', 'win1250', 'Nemůžeš tu odpočívat, protože nepřátelé jsou blízko. Meč %s je příliš těžký'],
  ['English', 'windows-1252', '', 'You cannot rest here, enemies are nearby. The sword %s is broken'],
  ['French', 'windows-1252', '', 'Vous ne pouvez pas vous reposer là où des ennemis sont près d’ici, cœur brisé, déjà'],
  ['German', 'windows-1252', '', 'Ihr könnt hier nicht rasten, Gegner sind in der Nähe. Das Schwert %s ist beschädigt, außer Gefahr'],
  ['Spanish', 'windows-1252', '', '¿Quién está ahí? ¡No puedes descansar aquí, señor! El corazón también'],
  ['Italian', 'windows-1252', '', 'Non puoi riposare qui, così è più sicuro. La città è già lì, perché no'],
  ['Danish', 'windows-1252', '', 'Du kan ikke hvile her, fjender er i nærheden. Sværdet %s er ødelagt, prøv en større dør'],
];
for (const [name, enc, want, words] of LANGUAGES) {
  test(`2824: ${name}`, opts, async () => {
    const p = page();
    assert.equal(await p.omwOwnAlphabet(esm(bytes(words, enc)), async () => []), want);
    const answer = `[General]\r\nSounds=on\r\n${';an English line that nobody counts\r\n'.repeat(200)}`
      + Array.from({ length: 10 }, (_, i) => `[Question ${i + 1}]\r\nQuestion=${words}\r\nAnswerOne=${words}\r\nAnswerTwo=${words}\r\nAnswerThree=${words}\r\n`).join('');
    const t = p.omwIniTexts(bytes(answer, enc));
    assert.equal(Object.keys(t).length, 40);
    assert.ok(Object.values(t).every((v) => v === words), t.Question_1_Question);
  });
}

test('2824: with saves from a game that was read with the wrong letters it stays that way; saves in the right ones, or none, do not matter', opts, async () => {
  for (const [name, enc, want, words] of LANGUAGES.slice(0, 3)) {
    const room = words.slice(0, 40), wrong = new TextDecoder('windows-1252').decode(bytes(room, enc)), p = page();
    const ask = (...cells: string[]) => p.omwOwnAlphabet(esm(bytes(words, enc)), async () => cells);
    assert.equal(await ask('', 'Balmora', room), want, name);
    assert.equal(p.said.length, 0);
    assert.equal(await ask('Balmora', wrong), '', name);
    assert.equal(p.said.length, 1);
  }
});

test('2824: each Polish and Czech letter that the Western alphabet has otherwise is told by itself', opts, async () => {
  const [, enc, want, words] = LANGUAGES[2]!, as = (s: string) => new TextDecoder('windows-1252').decode(bytes(s, enc));
  const ask = (room: string) => page().omwOwnAlphabet(esm(bytes(words, enc)), async () => [room]);
  for (const c of 'ąłżęćńśźĄŁŻĘĆŃŚěčřůňďĚČŘŮŇĎ') assert.equal(await ask(`Dom ${as(c)}`), '', `${c} read as ${as(c)}`);
  for (const c of 'ąłżęćńśźĄŁŻĘĆŃŚŹěčřůňďťšžýáíéúóĚČŘŮŇĎŤŠŽÝÁÍÉÚÓ') assert.equal(await ask(`Dom ${c}`), want, c);
});

test('2824: a save tells every room it has kept, not only the one the hero stands in', opts, async () => {
  const text = new TextEncoder(), sub = (tag: string, b: Uint8Array) => chunk(tag, 8, b), rec = (tag: string, ...p: Uint8Array[]) => chunk(tag, 16, cat(...p));
  const room = (name: string) => rec('CSTA', sub('NAME', cat(new Uint8Array([2]), text.encode(name))), sub('HFOW', new Uint8Array([1])), sub('FTEX', new Uint8Array(300).fill(0xc3)));
  const save = (at: string, ...rooms: Uint8Array[]) => cat(rec('TES3', sub('FORM', new Uint8Array([38, 0, 0, 0])), sub('MAST', text.encode('Morrowind.esm\0'))),
    rec('SAVE', sub('PLNA', text.encode('Zack')), sub('PLCE', text.encode(at))), ...rooms, rec('GLOB', sub('NAME', text.encode('x'))));
  const files = new Map<string, unknown>([
    ['/omwsp/mw/saves/Zack/1.omwsave', { timestamp: new Date(1), contents: save('Balmora', rec('CSTA', sub('NAME', new Uint8Array([6, 0xc3, 0xb9, 0, 0, 1, 0, 0, 0]))), room('D\u00f9m'), room('Balmora, sk\u0142ad')) }],
    ['/omwsp/mw/saves/Zack/old.omwsave', { timestamp: new Date(1), contents: save('Vivec', rec('CSTA', sub('SPAC', text.encode('Vivec, Arena')))) }],
    ['/omwsp/mw/saves/Zack/cut.omwsave', { timestamp: new Date(1), contents: save('Suran', room('Suran, cut')).slice(0, -80) }],
    ['/omwsp/mw/config/settings.cfg', { timestamp: new Date(1), contents: text.encode('CSTA') }]]);
  const req = (result: unknown) => { const r: { result: unknown; onsuccess?: () => void } = { result }; setTimeout(() => r.onsuccess?.(), 1); return r; };
  const st = { getAllKeys: () => req([...files.keys()]), get: (k: string) => req(files.get(k)), indexNames: { contains: () => true } };
  const g: Record<string, unknown> = { Promise, Map, Set, Date, Array, Uint8Array, TextDecoder, TextEncoder, setTimeout, clearTimeout,
    indexedDB: { databases: async () => [{ name: '/omwsp/mw' }], open: () => req({ close() {}, objectStoreNames: { contains: () => true }, transaction: () => ({ objectStore: () => st }) }) } };
  g.globalThis = g;
  vm.runInNewContext(readFileSync(new URL('../../play/spsaves.js', import.meta.url), 'utf8'), g);
  const rooms = [...await (g.OmwSpSaves as { savedRooms(s: string): Promise<string[]> }).savedRooms('mw')].sort();
  assert.deepEqual(rooms.filter((r) => r !== 'Suran, cut'), ['Balmora', 'Balmora, sk\u0142ad', 'D\u00f9m', 'Suran', 'Vivec', 'Vivec, Arena']);
});

test('2824: too little text, or a file cut short, changes nothing', opts, async () => {
  assert.equal(await page().omwOwnAlphabet(new Blob([new Uint8Array(0)]), async () => []), '');
  assert.equal(await page().omwOwnAlphabet(new Blob([chunk('TES3', 16, new Uint8Array(20)), new Uint8Array(7)]), async () => []), '');
  const whole = new Uint8Array(await esm(bytes(LANGUAGES[0]![3], 'windows-1251')).arrayBuffer());
  assert.equal(await page().omwOwnAlphabet(new Blob([whole.slice(0, 5000)]), async () => []), 'win1251', 'cut in the middle of a record');
});

test('2824: the line goes into the game\'s own list of settings, in single player only', opts, () => {
  const html = readFileSync(file, 'utf8');
  assert.ok(html.includes("if (window.__omwSpSource) alphabet = await omwOwnAlphabet("));
  assert.ok(html.indexOf("cfg.push('encoding=' + alphabet)") > html.indexOf('omwOwnAlphabet(await esm.blob()'));
});
