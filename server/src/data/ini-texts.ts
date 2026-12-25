// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2657: THE CLASS QUESTIONS AND THE LEVEL-UP MESSAGES. They stand only in the retail Morrowind.ini; openmw.cfg
// carries OpenMW's placeholders. When the operator has put their own ini in place, these two groups and nothing else
// of it go to the accounts that may load the game files (net/mwdata-routes.ts). The texts are Bethesda's: they are
// never logged, and never in this repository. play/index.html (GAMETEXTS) reads a player's own ini by the same rules;
// initexts2657.test.ts holds the two together.
import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { log } from '../log';

/** A retail ini is about 30 KB. */
export const INI_MAX_BYTES = 1024 * 1024;
const VALUE_MAX = 1000;
/** Every copy of the ini, by whatever name an operator keeps it: never listed and never served. */
export const INI_FILE = /^morrowind[^/\\]*\.ini/i;

const PARTS = ['Question', 'AnswerOne', 'AnswerTwo', 'AnswerThree'];
/** 'section\nkey' in lower case -> the name the engine reads. A closed list: nothing else can become a cfg line. */
const KEYS = new Map<string, string>([['level up\ndefault', 'Level_Up_Default']]);
for (let n = 2; n <= 20; n++) KEYS.set(`level up\nlevel${n}`, `Level_Up_Level${n}`);
for (let n = 1; n <= 10; n++) for (const p of PARTS) KEYS.set(`question ${n}\n${p.toLowerCase()}`, `Question_${n}_${p}`);

/** Windows-1252, or UTF-8 when an editor saved it so (no Windows-1252 text with an accent is valid UTF-8). */
function decode(bytes: Uint8Array): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

export function parseIniTexts(bytes: Uint8Array): Record<string, string> {
  const found = new Map<string, string>();
  let section = '';
  for (const raw of decode(bytes).split('\n')) {
    const line = raw.trim();
    if (line.startsWith(';')) continue;
    const head = /^\[([^\]]*)\]/.exec(line);
    if (head) { section = head[1]!.trim().toLowerCase(); continue; }
    const eq = line.indexOf('=');
    const key = eq < 1 ? undefined : KEYS.get(section + '\n' + line.slice(0, eq).trim().toLowerCase());
    if (key === undefined || found.has(key)) continue; // the first of two counts, as in Windows
    const value = line.slice(eq + 1).trim();
    // Left out, never cut or cleaned. An empty value would stop the engine's start; a line break would be a cfg line.
    if (value === '' || value.length > VALUE_MAX || /[\u0000-\u001f\u007f-\u009f\u2028\u2029\ufffd]/.test(value)) continue;
    found.set(key, value);
  }
  const out: Record<string, string> = {};
  for (const key of KEYS.values()) {
    const q = /^Question_\d+_/.exec(key);
    if (q && !PARTS.every((p) => found.has(q[0] + p))) continue; // a question with a placeholder for an answer is worse than none
    if (found.has(key)) out[key] = found.get(key)!;
  }
  return out;
}

export interface IniTexts { body: string; etag: string }

/** The texts of the first Morrowind.ini in `dirs` (any case), read again when the file changes. */
export function iniTextsReader(dirs: string[]): () => Promise<IniTexts | undefined> {
  let cache: { at: string; texts: IniTexts | undefined } | undefined;
  return async () => {
    for (const dir of dirs) {
      let path: string, at: string, size: number;
      try {
        const name = (await readdir(dir)).find((n) => n.toLowerCase() === 'morrowind.ini');
        if (name === undefined) continue;
        path = join(dir, name);
        const st = await stat(path);
        if (!st.isFile()) continue;
        size = st.size; at = `${path}|${st.size}|${st.mtimeMs}`;
      } catch { continue; }
      if (cache?.at !== at) {
        let texts: IniTexts | undefined, n = 0, problem = '';
        try {
          if (size > INI_MAX_BYTES) problem = 'too large';
          else {
            const t = parseIniTexts(await readFile(path));
            n = Object.keys(t).length;
            const body = JSON.stringify({ v: 1, texts: t });
            if (n > 0) texts = { body, etag: `"${createHash('sha256').update(body).digest('hex').slice(0, 16)}"` };
            else problem = 'none of the texts in it';
          }
        } catch (err) { problem = String((err as NodeJS.ErrnoException).code ?? 'unreadable'); }
        cache = { at, texts };
        log(texts ? 'info' : 'warn', 'mwdata.ini_texts', { texts: n, of: KEYS.size, ...(problem ? { problem } : {}) }); // counts only
      }
      return cache.texts;
    }
    return undefined;
  };
}
