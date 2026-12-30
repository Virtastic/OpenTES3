// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2208: THE HOSTED ARCHIVES IN PLAY ORDER, beside the originals. tools/play-order.mjs writes the same archives with the
// files inside in the order a player meets them into <data dir>/playorder; its playorder.json switches them on, for the next
// page that asks for the manifest, and taking that file away switches them off. No restart, and no original is touched:
// the sim peer, the upload check (vanilla-manifest.json) and every page opened before the swap go on with those.
//
// OLD AND NEW BYTES NEVER MIX, because the new file has a name of its own: Morrowind.<ten letters of its hash>.bsa. The
// manifest names it beside the original (`o`): a page from before this ignores that and reads the original at the original's
// address; a page that knows it asks for the new name and gets that file or, where it is gone or the server is an older
// release, 404: never the original, whose files lie elsewhere (wrong meshes and no error). What the browser stores is kept under the name too.

import { createHash } from 'node:crypto';
import { open, readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { log } from '../log';

/** `f`: the file's name, `s`: its size, `b`: the pieces of 2 MB the page fetches before the engine starts, for a new character
 *  and for one who returns. */
export interface Ordered { f: string; s: number; b: { n: number[]; r: number[] } }

export const playOrderDir = (dataDir: string): string => join(dataDir, 'playorder');

/** What is there now ('' = no list): part of the manifest cache's key. The archives too, not the list alone: one still being
 *  copied when it was first asked for, or taken away while the list stayed, would be judged by that moment for good. */
export async function playOrderStamp(dir: string): Promise<string> {
  try {
    await stat(join(dir, 'playorder.json'));
    const names = (await readdir(dir)).filter((n) => /\.(json|bsa)$/i.test(n)).sort();
    return (await Promise.all(names.map(async (n) => { const st = await stat(join(dir, n)); return `${n}.${st.mtimeMs}.${st.size}`; }))).join('|');
  } catch { return ''; }
}

/** The hash of an archive's directory (header, sizes and offsets, names, hashes): which file lies where. */
async function directoryHash(path: string): Promise<string> {
  const f = await open(path, 'r');
  try {
    const head = Buffer.alloc(12);
    await f.read(head, 0, 12, 0);
    const n = 12 + head.readUInt32LE(4) + 8 * head.readUInt32LE(8);
    if (head.readUInt32LE(0) !== 0x100 || n > (await f.stat()).size) throw new Error('not a Morrowind archive');
    const dir = Buffer.alloc(n);
    await f.read(dir, 0, n, 0);
    return createHash('sha256').update(dir).digest('hex').slice(0, 16);
  } finally { await f.close(); }
}

/** An error of the disk that may be over in a moment. Not there, or not ours to read, stays so until somebody changes it. */
const passing = (err: unknown): boolean => { const e = err as NodeJS.ErrnoException; return typeof e.errno === 'number' && !['ENOENT', 'EACCES', 'EPERM'].includes(e.code ?? ''); };

const pieces = (v: unknown): number[] => (Array.isArray(v) && v.every((i) => Number.isSafeInteger(i) && i >= 0) ? v as number[] : []);

/** The archives to hand out in play order, by name: each is there whole and was made from the original beside it (both
 *  directories are compared; tools/play-order.mjs check compares every byte). One that is not is handed out as it always was.
 *  `unsure` is called when the disk failed to answer: that says nothing about the archive, so the caller asks again. */
export async function readPlayOrder(dir: string, gameDataDir: string, unsure: () => void = () => {}): Promise<Map<string, Ordered>> {
  const out = new Map<string, Ordered>();
  let files: Record<string, { file: string; size: number; dir: string; from: { size: number; dir: string }; b?: { n?: unknown; r?: unknown } }>;
  try { files = (JSON.parse(await readFile(join(dir, 'playorder.json'), 'utf8')) as { files: typeof files }).files ?? {}; } catch (err) {
    if (passing(err)) unsure();
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('warn', 'mwdata.playorder_unreadable', { error: String(err) });
    return out;
  }
  for (const [name, e] of Object.entries(files)) {
    try {
      const at = orderedPath(dir, e.file), from = join(gameDataDir, name);
      if (!at || e.file.toLowerCase() !== `${name.slice(0, -4)}.${e.file.slice(-14, -4)}.bsa`.toLowerCase()) throw new Error('not a name this server hands out');
      if ((await stat(at)).size !== e.size || await directoryHash(at) !== e.dir) throw new Error('not the file the list names');
      if ((await stat(from)).size !== e.from.size || await directoryHash(from) !== e.from.dir) throw new Error('made from another original');
      out.set(name, { f: e.file, s: e.size, b: { n: pieces(e.b?.n), r: pieces(e.b?.r) } });
    } catch (err) { if (passing(err)) unsure(); log('warn', 'mwdata.playorder_skipped', { file: name, error: String(err) }); }
  }
  log('info', 'mwdata.playorder', { files: [...out.keys()] });
  return out;
}

/** Where the re-ordered archive `rel` lies, or undefined when that is no such name. */
export const orderedPath = (dir: string, rel: string): string | undefined => (/^[^/\\]+\.[0-9a-z]{10}\.bsa$/i.test(rel) ? join(dir, rel) : undefined);
