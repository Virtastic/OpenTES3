// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// "This server hands out the files", made real.
//
// The wizard's delivery step offers two answers and only one of them was wired. Picking
// "everyone brings their own copy" works: each player uploads to their own locker. Picking
// "this server hands out the files" set a single upload-leniency flag and nothing else, so
// the operator uploaded their Data Files through the dashboard, was told everyone would
// receive them, and then every player — including the operator — was asked to upload the
// same files again into a personal locker. The answer was collected, echoed on the review
// screen, and dropped.
//
// NOTHING NEW IS INVENTED HERE. play/index.html has carried a complete server-hosted data
// path the whole time: it fetches mwdata-manifest.json, StreamFS-mounts every entry, and
// reads byte ranges on demand, so a 1.1 GB library costs no upload and nothing resident up
// front. Its own comment says "a self-host can drop a real Data Files folder there and it
// just works". What was missing was the two routes that publish the folder the dashboard
// already uploads into. This is that, and only that.
//
// GATED ON THE ANSWER, deliberately checked per request rather than captured at boot. Serving
// Morrowind to whoever asks is a decision with legal weight (see docs/LEGAL.md), so it holds
// only while the operator's stored answer still says to, and turning it off in the dashboard
// takes effect on the next request rather than at the next restart.

import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { pipeline, Readable, type Transform } from 'node:stream';
import { promisify } from 'node:util';
import { brotliCompress, constants as Z, createBrotliCompress, createGzip } from 'node:zlib';
import { basename, join, relative, resolve, sep } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readCookie, type HttpRoute } from './http';
import type { SharedLine } from './sharedline';
import { log } from '../log';
import { DATA_ORIGIN_HEADER } from './data-origin';
import { INI_FILE, iniTextsReader } from '../data/ini-texts';
import { orderedPath, playOrderStamp, readPlayOrder, type Ordered } from './play-order';
import { MODS_SUBDIR, resolveMods, type ModDoc } from '../core/mods';

/** One entry of mwdata-manifest.json: `p`ath relative to the folder, `s`ize, and `m`time
 *  (ms, integer). The browser folds `m` into its persistent chunk-cache key so a re-installed
 *  mod file of the same size does not serve the old bytes (backlog 306). */
interface Entry { p: string; s: number; m: number; o?: Ordered }

/** OT3-523: compressed on a whole-file GET: the content files the boot downloads whole (streamfs.js
 *  wholeFetch). Archives and media are already compressed or read by range, and stay raw. */
const COMPRESS = /\.(esm|esp|omwaddon)$/i;
/** At most this many on-the-fly compressions at once (each holds a brotli window); past it a whole
 *  GET is sent raw, which the client stores the same way. A .br sibling does not count. */
const MAX_COMPRESS = 8;

/** Finding 1631: a content file up to this size is compressed ONCE and kept, at most KEEP_BYTES of them
 *  together (the three retail files are 36 MB); a bigger one (a large mod) is compressed per request as before. */
const PACK_MAX_BYTES = 128 << 20, KEEP_BYTES = 96 << 20;
/** No place left to stream and the copy not ready: this long for the copy, then raw. The page gives a request up
 *  after 12 s without a byte (streamfs.js ATTEMPT_MS), and what it does then is slower than raw. */
const PACK_WAIT_MS = 5_000;
const RETAIL = /^(morrowind|tribunal|bloodmoon)\.esm$/i;
const brotli = promisify(brotliCompress);

/** Finding 1630: every file goes out through here. `pipe` alone left the file open for good when the
 *  browser went away in the middle, and a file that could not be opened ended the whole gateway (an
 *  'error' nobody listens to). A failed read cuts the connection: the client asks for that piece again. */
const send = (src: string, res: ServerResponse, range?: { start: number; end: number }, pace?: Transform): void => {
  const from = createReadStream(src, range);
  const over = (err: Error | null | undefined): void => {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code !== undefined && code !== 'ERR_STREAM_PREMATURE_CLOSE') log('warn', 'mwdata.send_failed', { file: basename(src), code });
  };
  if (pace) pipeline(from, pace, res, over); else pipeline(from, res, over);
};
/** A copy in memory, in pieces: `res.end(copy)` hands the whole of it over at once. */
function* pieces(b: Buffer): Generator<Buffer> { for (let o = 0; o < b.length; o += 65536) yield b.subarray(o, o + 65536); }

/** Skipped wholesale: not game data, and one of them is an operator secret. */
const SKIP_DIR = /^(\.|__pycache__$|node_modules$)/;

/**
 * Walk the game-data folder into the manifest the client expects.
 *
 * Forward slashes regardless of platform: these are URL path segments, and the client
 * concatenates them onto "mwdata/" to fetch. A Windows operator's backslashes would produce
 * URLs that 404 on their own machine.
 */
async function walk(root: string, dir = root, out: Entry[] = [], skip?: string): Promise<Entry[]> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return out; // an unreadable subfolder is not a reason to serve nothing
  }
  for (const name of names) {
    if (SKIP_DIR.test(name) || INI_FILE.test(name)) continue; // the ini: OT3-2657, two groups of its texts only
    const full = join(dir, name);
    if (skip !== undefined && dir === root && name === skip) continue;
    let st;
    try { st = await stat(full); } catch { continue; }
    if (st.isDirectory()) await walk(root, full, out, skip);
    else if (st.isFile()) out.push({ p: relative(root, full).split(sep).join('/'), s: st.size, m: Math.floor(st.mtimeMs) });
  }
  return out;
}

interface MwDataDeps {
  /** The folder the dashboard uploads into. */
  gameDataDir: string;
  /** OT3-2657: where else the operator's Morrowind.ini may lie (gameDataDir comes first). */
  iniDirs?: string[];
  /** OT3-2208: the same archives in play order (net/play-order.ts). Absent, or no list in it = the originals. */
  playOrderDir?: string;
  /** Installed mods, in order. Read per request so a change lands without a restart. */
  modDoc?(): ModDoc;
  /** `[content] allowStockSwap`. Read per request. Absent = off. */
  allowStockSwap?(): boolean;
  /** OT3-210 `[engine] meshCleanup`, sent to the page as `engine.meshCleanup`. Absent = not sent
   *  (the page keeps the engine default, which is the server default too). */
  meshCleanup?(): boolean;
  /** OT3-1131 `[engine] meshCollisionFixes`, sent as `engine.meshCollisionFixes` beside
   *  meshCleanup. Absent = not sent (the page keeps the engine default, off, the server default). */
  meshCollisionFixes?(): boolean;
  /** OT3-44 `[content] dataOrigin`: sent on the manifest as X-Mwdata-Origin so the page reads the
   *  bulk bytes from there. Read per request. Absent or '' = not sent (same-origin). */
  dataOrigin?(): string;
  /** May THIS request have the files (a signed-in account that proved it owns the game)?
   *  Absent = never, so the routes fail closed. */
  mayServe?(req: IncomingMessage): boolean | Promise<boolean>;
  /** Finding 1631: compress the three retail files at start (the gateway), not at the first request. */
  packAtStart?: boolean;
  /** Finding 1933: the ceiling for all downloads together. Absent, or 0 = none: a download is sent as if this were not here. */
  line?: SharedLine;
}

export function mwDataRoutes(deps: MwDataDeps): HttpRoute {
  // The manifest is a directory walk over thousands of files, and the client asks for it once
  // per boot. Cached until the folder's own mtime moves, so a dashboard upload invalidates it
  // without anything having to remember to.
  let cache: { at: string; body: string; etag: string } | undefined;
  // Finding 1638: one walk for everybody who asks while it is made. After a restart each visitor started their own over
  // all 7000 files, and none was ready for many seconds.
  let making: { at: string; made: Promise<{ at: string; body: string; etag: string }> } | undefined;
  const manifest = async (): Promise<{ at: string; body: string; etag: string }> => {
    // BOTH directories. Creating gamedata/mods bumps gamedata's mtime once, when the folder
    // first appears; every install after that bumps gamedata/mods and leaves the parent
    // untouched — so a single-stat cache serves a stale manifest from the SECOND mod onwards,
    // with a dashboard that looks right and a browser that never sees the files.
    let mtime = 0;
    try { mtime = (await stat(deps.gameDataDir)).mtimeMs; } catch { /* missing folder = empty */ }
    try { mtime += (await stat(join(deps.gameDataDir, MODS_SUBDIR))).mtimeMs; } catch { /* no mods yet */ }
    // A data origin serves the originals and looks at no version: no play order beside one.
    const poDir = (deps.dataOrigin?.() ?? '') === '' ? deps.playOrderDir : undefined;
    const at = `${mtime}|${poDir ? await playOrderStamp(poDir) : ''}`;
    if (cache?.at === at) return cache;
    if (making?.at === at) return making.made;
    const mine = { at, made: walk(deps.gameDataDir, deps.gameDataDir, [], MODS_SUBDIR).then(async (files) => {
      let sure = true;
      if (poDir) {
        const ordered = await readPlayOrder(poDir, deps.gameDataDir, () => { sure = false; });
        for (const f of files) { const o = ordered.get(f.p); if (o) f.o = o; }
      }
      const body = JSON.stringify(files);
      log('info', 'mwdata.manifest_built', { files: files.length });
      // Not sure: this answer goes out, and the next page asks the disk again.
      return { at: sure ? at : 'unsure', body, etag: `"${createHash('sha256').update(body).digest('hex').slice(0, 16)}"` };
    }) };
    making = mine;
    try { return cache = await mine.made; } finally { if (making === mine) making = undefined; }
  };
  // The mod sidecar is its own walk over every installed mod's tree. Tamriel Rebuilt is around
  // 40,000 files, and this was rebuilt from scratch on every request — the client asks once per
  // boot, but nothing stops anything else asking. Same mtime key as the manifest above.
  let modCache: { at: string; body: string } | undefined;
  let modMaking: { at: string; made: Promise<string> } | undefined; // finding 1638, as above
  let compressing = 0;
  // Finding 1631: file -> its brotli form (undefined while it is made). Made one after the other: the zlib work
  // shares four threads with every file read of this process.
  const packs = new Map<string, { version: string; body?: Buffer; made: Promise<Buffer | undefined> }>();
  let packing: Promise<unknown> = Promise.resolve();
  const packOf = (path: string, version: string): { body?: Buffer; made: Promise<Buffer | undefined> } => {
    const had = packs.get(path);
    if (had?.version === version) return had;
    const e: { version: string; body?: Buffer; made: Promise<Buffer | undefined> } = { version, made: packing.then(async () => {
      try {
        const raw = await readFile(path);
        e.body = await brotli(raw, { params: { [Z.BROTLI_PARAM_QUALITY]: 5, [Z.BROTLI_PARAM_SIZE_HINT]: raw.length } });
        let sum = 0;
        for (const x of packs.values()) sum += x.body?.length ?? 0;
        for (const [k, x] of packs) { if (sum <= KEEP_BYTES) break; if (x !== e && x.body) { sum -= x.body.length; packs.delete(k); } }
        log('info', 'mwdata.packed', { file: basename(path), raw: raw.length, bytes: e.body.length });
      } catch (err) {
        if (packs.get(path) === e) packs.delete(path); // the next request tries again
        log('warn', 'mwdata.pack_failed', { file: basename(path), error: String(err) });
      }
      return e.body;
    }) };
    packing = e.made;
    packs.delete(path); packs.set(path, e);
    return e;
  };
  const versionOf = (st: { size: number; mtimeMs: number }): string => `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
  // Ready before the first visitor is: a restart is when most of them come at once.
  if (deps.packAtStart) void (async () => {
    await manifest();
    for (const f of await readdir(deps.gameDataDir)) {
      if (!RETAIL.test(f)) continue;
      const path = resolve(deps.gameDataDir, f), st = await stat(path);
      if (st.size <= PACK_MAX_BYTES && !await stat(path + '.br').catch(() => undefined)) packOf(path, versionOf(st));
    }
  })().catch(() => { /* no game data here: nothing to prepare */ });
  const iniTexts = iniTextsReader([deps.gameDataDir, ...(deps.iniDirs ?? [])]);

  return async (req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> => {
    const isManifest = url.pathname === '/mwdata-manifest.json';
    const isMods = url.pathname === '/mwdata-mods.json';
    const isFile = url.pathname.startsWith('/mwdata/');
    if (!isManifest && !isMods && !isFile) return false;
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return true; }

    // Only to an account with verified ownership; to anyone else this path does not exist (a
    // 403 would confirm there is a library here to be had). Never cacheable by a shared cache:
    // an edge that kept one would hand it to anybody.
    if (!(deps.mayServe && await deps.mayServe(req))) {
      res.writeHead(404, { 'cache-control': 'no-store' }); res.end('not found'); return true;
    }
    const noCache = 'private, no-cache';

    // OT3-2657: the class questions and level-up messages of the operator's Morrowind.ini, if there is one.
    if (url.pathname === '/mwdata/morrowind-texts.json') {
      const t = await iniTexts();
      if (!t) { res.writeHead(404, { 'cache-control': 'no-store' }); res.end('not found'); return true; }
      const th = { 'content-type': 'application/json; charset=utf-8', 'cache-control': noCache, etag: t.etag };
      if (req.headers['if-none-match'] === t.etag) { res.writeHead(304, th); res.end(); return true; }
      res.writeHead(200, th);
      res.end(req.method === 'HEAD' ? undefined : t.body);
      return true;
    }

    if (isManifest) {
      const cache = await manifest();
      const origin = deps.dataOrigin?.() ?? '';
      // OT3-48: an unchanged library is a 304, and the client's per-file ?v= keys (index.html)
      // then hit its own cache: a returning player refetches nothing.
      const mh: Record<string, string> = { 'content-type': 'application/json', 'cache-control': noCache, etag: cache.etag };
      if (origin !== '') mh[DATA_ORIGIN_HEADER] = origin;
      if (await iniTexts()) mh['x-mwdata-texts'] = '1'; // the page asks for them only then
      if (req.headers['if-none-match'] === cache.etag) { res.writeHead(304, mh); res.end(); return true; }
      res.writeHead(200, mh);
      res.end(req.method === 'HEAD' ? undefined : cache.body);
      return true;
    }

    // THE MOD STACK, as a SEPARATE file from the flat manifest.
    //
    // mwdata-manifest.json is a JSON ARRAY, and a cached older index.html does `list.length` and
    // `list.forEach` on it. Wrapping it in an object to carry mod metadata would turn every one
    // of those clients into "No game data on this server" — a failure that reads as the server
    // breaking rather than as a version skew. So the array keeps its shape and its meaning, and
    // this sidecar carries what is new. A 404 here is an ordinary answer meaning "no mods".
    //
    // Built from the same resolveMods() the peer's cfg comes from, so the browser and the
    // headless engine cannot end up running different load orders.
    if (isMods) {
      const doc = deps.modDoc?.();
      // Backlog 128: an official master the dashboard switched OFF (Tribunal) must not be loaded
      // by the page either -- the peer's content list omits it and every client was refused
      // BAD_CONTENT. The base-game order rides here because it is the one file the page
      // already asks for; it is served even with no mods installed when something is off.
      const disabled = (doc?.entries ?? []).filter((e) => !e.enabled).map((e) => e.file);
      // OT3-210: the world's engine options ride here too, for the same reason `disabled` does.
      // A non-default value is an answer on its own, so it is served even with no mods.
      const meshCleanup = deps.meshCleanup?.();
      const meshCollisionFixes = deps.meshCollisionFixes?.();
      const engine = meshCleanup === undefined && meshCollisionFixes === undefined ? undefined
        : { ...(meshCleanup === undefined ? {} : { meshCleanup }), ...(meshCollisionFixes === undefined ? {} : { meshCollisionFixes }) };
      if ((meshCleanup === false || meshCollisionFixes === true) && (!doc || (doc.mods.length === 0 && disabled.length === 0))) {
        const body = JSON.stringify({ v: 2, mods: [], content: [], groundcover: [], archives: [], disabled, swaps: [], engine });
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': noCache });
        res.end(req.method === 'HEAD' ? undefined : body);
        return true;
      }
      if (!doc || (doc.mods.length === 0 && disabled.length === 0)) { res.writeHead(404); res.end('not found'); return true; }

      // Keyed on the mods directory's mtime AND the enabled set, because switching a mod off
      // changes the answer without moving a single file on disk.
      let modsAt = '';
      try { modsAt = String((await stat(join(deps.gameDataDir, MODS_SUBDIR))).mtimeMs); } catch { /* none */ }
      const allowSwap = deps.allowStockSwap?.() === true;
      const key = `${allowSwap ? 1 : 0}|${meshCleanup === undefined ? '-' : meshCleanup ? 1 : 0}|${meshCollisionFixes === undefined ? '-' : meshCollisionFixes ? 1 : 0}|${modsAt}|${disabled.join(',')}|${doc.mods.map((m) => (m.replaces ?? []).join('+')).join(',')}|${doc.mods.map((m) => `${m.slug}:${m.enabled ? 1 : 0}`
        + `:${m.plugins.filter((p) => p.enabled).map((p) => p.file + (p.groundcover === true ? '+g' : p.groundcover === false ? '-g' : '')).join(',')}`).join('|')}`;
      if (modCache && modCache.at === key) {
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': noCache });
        res.end(req.method === 'HEAD' ? undefined : modCache.body);
        return true;
      }

      if (modMaking?.at !== key) modMaking = { at: key, made: (async () => {
      const stack = resolveMods(doc, { allowStockSwap: allowSwap });
      // A mod refused for shadowing a stock file is not mounted at all: its folder would still
      // be a data= root, and the engine would resolve the stock name to it.
      const refused = new Set(stack.refused.map((r) => r.slug));
      const swapped = new Set(stack.swaps.map((s) => s.file.toLowerCase()));
      const enabled = doc.mods.filter((m) => m.enabled && !refused.has(m.slug));
      const mods = [];
      for (const m of enabled) {
        // Files are listed per mod so the client can mount each into its own data= root. Only
        // for ENABLED mods: a disabled 20k-file mod would be a megabyte of JSON on every boot,
        // describing files nothing will mount.
        const files = await walk(join(deps.gameDataDir, MODS_SUBDIR, m.slug));
        mods.push({
          slug: m.slug,
          name: m.name,
          plugins: m.plugins.filter((p) => p.enabled && !swapped.has(p.file.toLowerCase())).map((p) => p.file),
          // What each plugin declares it needs. The client cannot ask the files themselves —
          // they are lazily mounted, not read — and a plugin whose master is absent aborts the
          // engine, so it has to be told in order to drop one rather than emit it.
          masters: m.plugins
            .filter((p) => p.enabled && (p.masters?.length ?? 0) > 0)
            .map((p) => ({ file: p.file, needs: p.masters })),
          archives: m.archives.filter((a) => !swapped.has(a.toLowerCase())),
          files,
        });
      }
      const body = JSON.stringify({ v: 2, mods, content: stack.content, groundcover: stack.groundcover, archives: stack.archives, disabled,
        swaps: stack.swaps, ...(engine ? { engine } : {}) });
      modCache = { at: key, body };
      return body;
      })() };
      const mine = modMaking;
      let body: string;
      try { body = await mine.made; } finally { if (modMaking === mine) modMaking = undefined; }
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': noCache });
      res.end(req.method === 'HEAD' ? undefined : body);
      return true;
    }

    // TRAVERSAL. The rest of the path is attacker-controlled, and it becomes a real filesystem
    // path, so resolve it and prove the result is still inside the folder. The same check
    // FsStorage.pathFor makes, for the same reason: a prefix test on the raw string is not
    // enough once '..' segments and symlinks are in play.
    let path: string;
    try {
      const rel = decodeURIComponent(url.pathname.slice('/mwdata/'.length));
      if (rel === '' || rel.includes('\0')) throw new Error('bad path');
      // M9: the manifest never lists what SKIP_DIR skips (a dot-folder holds an operator
      // secret), so the serving path refuses the same segments rather than trusting nobody asks.
      if (rel.split(/[\\/]/).some((seg) => SKIP_DIR.test(seg))) {
        res.writeHead(404, { 'cache-control': 'no-store' }); res.end(); return true;
      }
      path = resolve(deps.gameDataDir, rel);
      if (!path.startsWith(resolve(deps.gameDataDir) + sep)) throw new Error('escape');
      if (INI_FILE.test(basename(path))) throw new Error('the ini'); // OT3-2657: never as a file
      const ordered = deps.playOrderDir ? orderedPath(deps.playOrderDir, rel) : undefined;
      if (ordered) { try { if ((await stat(ordered)).isFile()) path = ordered; } catch { /* an operator's own file of such a name, or 404 */ } }
    } catch {
      res.writeHead(404); res.end(); return true;
    }

    let size: number;
    let etag: string;
    let mtimeMs: number;
    try {
      const st = await stat(path);
      if (!st.isFile()) throw new Error('not a file');
      size = st.size;
      mtimeMs = st.mtimeMs;
      etag = versionOf(st);
    } catch {
      res.writeHead(404); res.end(); return true;
    }

    // Finding 1933: one person = one signed-in browser (what mayServe goes by); its requests share one place in the line.
    const pace = (): Transform | undefined => (deps.line?.on() ? deps.line.pace(req.headers.authorization ?? readCookie(req, 'omw_mw')) : undefined);

    // RANGES ARE THE WHOLE POINT. StreamFS mounts each file and reads slices of it for the
    // length of the session; without 206 support the engine would pull entire BSAs into
    // memory, which is exactly what this path exists to avoid.
    //
    // Retail files are immutable: they do not change under a running session, and re-fetching
    // hundreds of megabytes on every boot is the difference between usable and not. A MOD is
    // not: re-installing one keeps the slug URL and changes the bytes, and immutable served
    // the old .esm out of the browser cache until the operator cleared it by hand. So mod
    // files revalidate on every use (ETag of size+mtime; a 304 costs a round trip, not the
    // bytes) and a stale If-Range falls back to the whole file, as the spec says.
    const isModFile = path.startsWith(resolve(deps.gameDataDir, MODS_SUBDIR) + sep);
    const head: Record<string, string> = {
      'accept-ranges': 'bytes',
      'content-type': 'application/octet-stream',
      'cache-control': isModFile ? noCache : `private, max-age=31536000, immutable`,
      etag,
      // OT3-523: the same URL answers raw (a Range) or compressed (a whole GET of a content file),
      // so no cache may hand one to the other. The client also asks for the whole file under its
      // own query (z=1). The answer is private (never in a shared cache) either way.
      vary: 'accept-encoding',
    };
    // OT3-523: THE CONTENT FILES, COMPRESSED. The boot fetched Morrowind/Tribunal/Bloodmoon.esm as
    // ~94 MB of raw ranges; whole and brotli it is ~36 MB. Only a whole-file GET: a Range is always
    // raw bytes. A fresh .br sibling when there is one (the retail mount ships none today; an
    // operator can add them), else compressed on the fly as a stream -- brotli quality 5 measured
    // 31.6 MB for Morrowind.esm in 1.3 s, as small as a quality-11 sibling (31.9 MB). The stream
    // follows the client's pace (backpressure), so a slow link costs little CPU.
    // Finding 1631: AND THAT PACE HELD ONE OF THE EIGHT PLACES. A first visit asks for three files at once, so from
    // the third visitor at the same time on people got them raw, 94 MB instead of 36, and the server compressed
    // the same three files for everybody again. Now once, kept in memory, however many ask and however slowly;
    // the places are for the seconds until that copy is ready.
    let enc: 'br' | 'gzip' | undefined;
    let sibling: string | undefined;
    let pack: Buffer | undefined;
    if (req.headers.range === undefined && COMPRESS.test(path)) {
      const accept = String(req.headers['accept-encoding'] ?? '');
      if (/\bbr\b/.test(accept)) enc = 'br';
      else if (/\bgzip\b/.test(accept)) enc = 'gzip';
      if (enc === 'br') {
        try { if ((await stat(path + '.br')).mtimeMs >= mtimeMs) sibling = path + '.br'; } catch { /* none */ }
      }
      if (enc === 'br' && !sibling && size <= PACK_MAX_BYTES && req.method !== 'HEAD' && !String(req.headers['if-none-match'] ?? '').includes(etag.slice(0, -1))) {
        const e = packOf(path, etag);
        pack = e.body;
        if (!pack && compressing >= MAX_COMPRESS) {
          let t: NodeJS.Timeout | undefined;
          pack = await Promise.race([e.made, new Promise<undefined>((r) => { t = setTimeout(() => r(undefined), PACK_WAIT_MS); })]);
          clearTimeout(t);
        }
      }
      if (enc && !sibling && !pack && compressing >= MAX_COMPRESS) enc = undefined; // raw: still one request
      if (enc) { head['content-encoding'] = enc; head.etag = etag = etag.slice(0, -1) + '-' + enc + '"'; }
    }
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, head); res.end(); return true; }
    const ifRange = req.headers['if-range'];
    // A tag from a compressed whole GET names the same version of the file (size+mtime): a Range
    // is honoured against it, raw.
    const range = ifRange !== undefined && String(ifRange).replace(/-(br|gzip)"$/, '"') !== etag.replace(/-(br|gzip)"$/, '"') ? null
      : /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
    if (range && (range[1] !== '' || range[2] !== '')) {
      // A suffix range ("-500") is the last N bytes; otherwise start..end inclusive.
      const start = range[1] === '' ? Math.max(0, size - Number(range[2])) : Number(range[1]);
      const end = range[1] === '' || range[2] === '' ? size - 1 : Math.min(Number(range[2]), size - 1);
      if (!Number.isFinite(start) || start > end || start >= size) {
        res.writeHead(416, { 'content-range': `bytes */${size}` });
        res.end();
        return true;
      }
      res.writeHead(206, { ...head, 'content-range': `bytes ${start}-${end}/${size}`,
        'content-length': String(end - start + 1) });
      if (req.method === 'HEAD') { res.end(); return true; }
      send(path, res, { start, end }, pace());
      return true;
    }

    if (enc) {
      // No content-length: the compressed size is not known until it is sent.
      res.writeHead(200, head);
      if (req.method === 'HEAD') { res.end(); return true; }
      if (sibling) { send(sibling, res, undefined, pace()); return true; }
      if (pack) {
        const p = pace();
        if (p) pipeline(Readable.from(pieces(pack), { objectMode: false }), p, res, () => {}); else res.end(pack);
        return true;
      }
      const z = enc === 'br'
        ? createBrotliCompress({ params: { [Z.BROTLI_PARAM_QUALITY]: 5, [Z.BROTLI_PARAM_SIZE_HINT]: size } })
        : createGzip();
      compressing++;
      const p = pace(), done = (): void => { compressing--; };
      if (p) pipeline(createReadStream(path), z, p, res, done); else pipeline(createReadStream(path), z, res, done);
      return true;
    }
    res.writeHead(200, { ...head, 'content-length': String(size) });
    if (req.method === 'HEAD') { res.end(); return true; }
    send(path, res, undefined, pace());
    return true;
  };
}
