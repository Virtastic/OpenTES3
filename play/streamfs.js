// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// SPDX-License-Identifier: GPL-3.0-or-later
// Part of OpenTES3.
//
// streamfs.js — synchronous-read streaming files for the OpenTES3 build.
//
// Mounts a byte source as a read-only file in the emscripten FS whose bytes are fetched ON
// DEMAND in chunks by a helper Web Worker. The engine's synchronous main-thread read()
// spin-waits on a SharedArrayBuffer flag while the worker does the async read — the standard
// emscripten sync-over-async pattern (requires crossOriginIsolated, which server.py's
// COOP/COEP headers provide). Fetched chunks are LRU-cached in JS memory.
//
// Two byte sources are supported by the same machinery:
//   - a URL, read via HTTP Range requests (server-hosted mwdata) — StreamFS.mount()
//   - a local FileSystemFileHandle, read via getFile().slice() (user-picked Data Files) —
//     StreamFS.mountLocal()
//
// Why: modern Chrome forbids synchronous binary XHR on the main thread (so
// FS.createLazyFile aborts), and OpenMW reads BSAs synchronously on the main thread.
//
// Usage (from index.html preRun, after FS exists):
//   StreamFS.init();                                       // once
//   StreamFS.mount('/mwdata/Morrowind.bsa', 'mwdata/Morrowind.bsa', sizeBytes);
//   StreamFS.mountLocal('/mwdata/Morrowind.bsa', fileHandle, sizeBytes);
(function () {
  'use strict';
  // Chunk size and cache depth. MEASURED on a Balmora boot with retail data (see
  // window.__streamfsStats): at 4MB x 32 slots the cache THRASHED -- 27 evictions against 32 slots,
  // 59 misses, 1269ms of main-thread stall, for 229MB read. A BSA read is a mesh or a texture:
  // small, and scattered all over the archive. Pulling 4MB to serve a 20KB texture meant a handful
  // of live regions could not stay resident at once.
  //
  // Same ~128MB budget, four times as many distinct regions. Smaller chunks also make each miss
  // cheaper, and a miss BLOCKS the main thread (fetchChunkSync spins -- Atomics.wait is banned on
  // the main thread), so miss cost is frame time, not just bandwidth.
  //
  // Tunable at runtime for A/B without a rebuild: ?chunk=<KB>&lru=<slots>.
  const _q = (typeof location !== 'undefined' && location.search) || '';
  const _n = (re, dflt) => { const m = re.exec(_q); return m ? (parseInt(m[1], 10) || dflt) : dflt; };
  // CHUNK AND LRU MUST BE TUNED TOGETHER -- measured 2026-08-28, Balmora boot, at a constant
  // ~384MB cache budget so the comparison is memory-neutral:
  //
  //     1MB x 384 slots : 259 cold misses, 2253ms stall, 270MB fetched, NIF load 2457ms
  //     2MB x 192 slots : 150 cold misses, 1380ms stall, 307MB fetched, NIF load 1568ms  <-- best
  //     4MB x  96 slots :  89 cold misses, 1346ms stall, 337MB fetched, NIF load 1613ms
  //
  // With the LRU large enough that evictions are 0, every remaining miss is a COLD miss, and the
  // only way to cut those is to cover more bytes per fetch. 2MB folds neighbouring cold misses
  // into one round trip (-42% misses, -39% stall) and takes 36% off total mesh load time, since
  // ~59% of that is I/O (see components/resource/nifstats.hpp). 4MB keeps cutting misses but each
  // fetch costs more and pulls more unused bytes, so stall stops improving and boot gets worse.
  //
  // This supersedes the original F4 note below, which found 1MB beat 4MB -- that was measured at a
  // 32-to-128 slot LRU, where 4MB chunks thrashed. The chunk size was never the whole story.
  const CHUNK = _n(/[?&]chunk=(\d+)/, 2048) * 1024;   // 2MB default
  // Slot count is TIER-DEPENDENT and resolved lazily in init(), not here: index.html picks the
  // tier from navigator.deviceMemory and publishes window.__omwLruDefault, and this file is parsed
  // before that runs. 0 means "not decided yet"; an explicit ?lru= always wins.
  //
  // MEASURED 2026-08-28 (Balmora, matched workload -- hits within 0.1%): 128 slots was thrashing.
  //     lru=128 -> 215 evictions, 343 misses, 2684ms main-thread stall, 356MB fetched
  //     lru=384 ->   0 evictions, 259 misses, 1923ms main-thread stall, 268MB fetched
  // -28% stall and -25% bytes. The working set settles at 259 chunks, so 384 is headroom rather
  // than a guess. A miss BLOCKS the main thread (fetchChunkSync spins), so this is frame time.
  let LRU_MAX = _n(/[?&]lru=(\d+)/, 0);
  // Finding 925: WHILE THE GAME STARTS THE CONTENT FILES FIT. The engine goes over them twice (the load, then a
  // count of every cell's references), and a cache smaller than they are has thrown each piece out by its second
  // turn: on a low-memory device (48 pieces, the three retail files are 50) Morrowind.esm was read back from the
  // store piece by piece, 35 s with the page frozen. preload() sets this, started() ends it when the
  // loading screen goes. START_SPARE: the first of what else the start reads. Files past START_LIMIT are not worth it: half of them
  // kept would help neither pass, and the memory is not there.
  const START_SPARE = 24, START_LIMIT = 96;
  let startMax = 0;
  // The worker of the middle and the high tier may hold more exact bytes (nearCap): they count in these pieces, so the page takes no more memory for them.
  // So do the start's own bytes that are still kept once the game runs (bitsStored).
  const lruMax = () => Math.max(LRU_MAX - (LRU_MAX >= 96 && S.ctrl ? Math.ceil(S.ctrl[16] / CHUNK) : 0) - (startOver ? Math.ceil(startBytes / CHUNK) : 0), startMax);
  // Finding 1663: ON A LOW-MEMORY DEVICE A PIECE THAT IS IN THE DEVICE'S STORE IS READ BY THE PART. The 48 pieces do not
  // hold what one place reads: a cell border read up to 28 of them back from the disk, 2 MB each, with the game stopped,
  // for files of 20 KB. A part is 512 KB: a quarter of the wait, and four times as many places in the same memory.
  // Only once the game runs (started()): the start reads whole files. Not in the store: the whole piece, as ever.
  // ?part=0 = off, ?part=128|256|1024 (KB) for one boot, on any tier. Parts lie in S.cache under their piece's key + '/n'.
  const PART_SET = /[?&]part=(\d+)/.exec(_q), PART_KB = PART_SET ? +PART_SET[1] : 512;
  const PART = [128, 256, 512, 1024].includes(PART_KB) && PART_KB * 1024 < CHUNK && CHUNK % (PART_KB * 1024) === 0 ? PART_KB * 1024 : 0;
  // Finding 1668: by their bytes. A voice of 17 KB counted as a whole piece, so with 48 of them every new voice, step or
  // blow threw 2 MB of the world out, and the game stood still to read them back.
  const heldPieces = () => S.held / CHUNK; // in pieces of CHUNK
  const hold = (k, buf) => { const was = S.cache.get(k); S.held += buf.byteLength - (was ? was.byteLength : 0); S.cache.set(k, buf); };
  const evict = () => { // the oldest
    while (heldPieces() > lruMax()) {
      const k = S.cache.keys().next().value;
      S.held -= S.cache.get(k).byteLength; S.cache.delete(k);
      ST.evictions++;
    }
  };

  // cache is a Map used as an LRU: insertion order IS the recency order (delete+set moves to end),
  // so eviction pops the first (oldest) key. No separate order array → O(1) hit path, no linear scan.
  const S = { held: 0, areaOut: new Set(), menus: null, menusOut: false, menusAt: 0, partsOn: false, worker: null, told: null, noWorker: false, stoppedAt: null, gaveUp: false, bootWaits: new Set(), ctrl: null, data: null, cache: new Map(), nextId: 1, urlSrcs: new Map(), all: new Map(), paths: new Map(), waited: {}, stop: null, netAsked: 0, stops: { n: 0, ms: 0, top: [] }, each: null, sums: {}, preloads: new Map(), rec: new Set(), recDone: null, recAt: /[?&]startrec=1\b/.test(_q) ? new Set() : null, pfQueue: [], pfBusy: false, ahead: new Set(), urgentOut: 0, later: [], idle: [], idleEnd: [], idleNamed: new Map(), pfSeen: new Set(), soon: new Map(), waits: new Map(), slots: [], biteBad: 0, biteOff: 0 };
  const SOON_AGAIN_MS = 5000, LEAVE_MS = 400;

  // Streaming cost counters, exposed as window.__streamfsStats. Chunk misses block the main thread
  // (see fetchChunkSync), so this is the only place the stall is observable. Two adds per read —
  // cheap enough to leave always-on, unlike the flag-gated ?glcount/?perfstats probes.
  const ST = { hits: 0, misses: 0, stallMs: 0, evictions: 0, bytes: 0 };
  // OT3-648: EACH MISS, WHEN AND HOW LONG, so a measured hitch can name the read it waited on (s850):
  // [start (performance.now()), ms waited, source URL or local id, offset, bytes, prefetch had named it].
  // The last MISS_LOG only: a few hundred bytes a miss, read with StreamFS.missLog(since).
  const MISS_LOG = 4000;
  const missLog = [];

  function workerSource() {
    return `
      let ctrl, data, pageT0 = 0;
      const handles = new Map();   // id -> FileSystemFileHandle
      const files = new Map();     // id -> File (cached getFile() result)
      let ahead = false;           // the one outstanding sequential read-ahead (backlog 389)
      // Finding 1340: NOTHING THE PAGE WAITS FOR MAY NEED THE PAGE. While the game reads a file the page's main
      // thread stands still (fetchChunkSync), and Firefox answers some calls of a worker through that very thread:
      // the whole-body reads of a Response or a Blob never end until it is free, and the question how much storage
      // is left stops this whole worker (measured in Firefox 162, page held for 3 s: no timer, no message). A
      // stream's reader needs nobody. So bytes are read with bytesOf, and the page asks the storage (askRoom).
      async function bytesOf(stream) {
        const rd = stream.getReader(), got = [];
        let n = 0;
        for (;;) {
          const { done, value } = await rd.read();
          if (done) break;
          got.push(value); n += value.length;
        }
        if (got.length === 1) return got[0];
        const out = new Uint8Array(n);
        n = 0;
        for (const p of got) { out.set(p, n); n += p.length; }
        return out;
      }
      // ONE DROPPED REQUEST WAS FATAL. A range read that failed threw straight into the engine
      // ("read failed"), and one that hung became "read timeout" after 30 s: prod 2026-10-15, a
      // player on a slow link stuck on the loading screen for five minutes, another's game dead
      // mid-session. Each attempt gets its own deadline; network errors, 408/429 and 5xx are
      // retried with a short backoff. A 4xx is an answer, not a blip, and is not retried.
      //
      // THE DEADLINE IS FOR SILENCE, NOT FOR THE WHOLE READ. Prod 2026-10-17/18: the first read
      // of Morrowind.bsa at boot (offset 0, 2 MB) failed in ~54 s -- exactly four 12 s attempts
      // plus backoff -- for ~15 of 24 never-joined worlds, while the same CDN answers that range
      // in 0.2-0.6 s cold or warm. A body still arriving slowly (a boot link busy with the engine's
      // own downloads) was cut at 12 s and started over from byte 0 every time. The clock now
      // restarts on every piece received; only 12 s of nothing aborts.
      // A 200 is the WHOLE FILE (the Range was ignored): it used to be returned whole, so a read at
      // any offset but 0 got the file's first bytes, and the main thread was told the chunk was
      // hundreds of MB. Read only up to end, cancel the rest, and slice.
      // ponytail: a 200 at a deep offset still downloads everything before it; ranges are honoured today.
      // Each attempt's outcome rides the error (status, ranges, bytes, ms): the page ships it.
      // AND THE WHOLE READ HAS A BUDGET under the main thread's 60 s ceiling (fetchChunkSync).
      // With the silence clock restarting on every piece, one trickling attempt could outlast
      // that ceiling: the page threw "read timeout" with a retry still to come, and the worker
      // went on writing into the shared buffer after the page had given up on it.
      const ATTEMPTS = 4, ATTEMPT_MS = 12000, BUDGET_MS = 48000;
      // A BACKGROUND fetch (bg: warm-up, cell prefetch) YIELDS to a read the game is waiting on: past
      // 1.5 s in flight with the game waiting, it aborts and throws err.yielded for the caller to
      // requeue. On a slow link a 2 MB background chunk shared the pipe with the game's read for
      // tens of seconds (prod 2026-10-24: two players at ~100 KB/s, game reads of 10-48 s, three
      // boots let in on the settle cap). A fast link finishes a chunk in ~0.2 s and never yields.
      // OT3-648: bg may be an object; once its .wanted is set (the game is waiting on exactly this
      // chunk, see pfFlight) it no longer yields: the game's read is this fetch.
      //
      // Finding 668: WHAT ARRIVED BEFORE A REQUEST WAS CUT OFF IS KEPT (its budget ran out, 12 s of silence, a
      // drop, or it gave way to the game), and the next request for that chunk asks for the rest only. It
      // started over from the chunk's first byte: on a line of 1 Mbit/s, where 2 MB takes 17 s, no more than
      // one chunk at a time ever completed. At most PARTS of them, the newest; a request takes its part out
      // of the map while it runs.
      const parts = new Map(), PARTS = 8; // address without its query | range -> {buf, got, tag}
      // WHICH VERSION OF THE FILE an answer is from (its ETag without the marks a proxy adds, else its date): what
      // is put together from two answers must be from one.
      const tagOf = (r) => { const e = r.headers.get('etag'); return e ? e.replace(/^W[/]/, '').replace(/-(br|gzip|zstd)"$/, '"') : r.headers.get('last-modified'); };
      const final = (why) => { const e = new Error(why); e.final = true; return e; }; // asking again does not help
      // THE LINE'S SPEED, over all requests together: slowness = ms a byte, 0 until known. Halfway to each
      // new second's, so one slow second counts at once and a fast one has to last.
      let slowness = 0, flying = 0, winAt = 0, winGot = 0;
      let samples = 0, latest = 0; // how often it was measured; the last second alone (finding 2165)
      const sample = () => {
        const t = Date.now() - winAt;
        if (t > 0 && winGot > 0) { samples++; latest = t / winGot; }
        if (t > 0 && winGot > 0) slowness = slowness ? (slowness + t / winGot) / 2 : t / winGot;
        winAt = Date.now(); winGot = 0;
      };
      // How many chunks may be fetched beside a read the game waits on: as many as the line carries in 6 s,
      // four at most; on less than about 3 Mbit/s none (the read has the line to itself).
      const LANES = 4;
      const room = (chunk) => (slowness ? Math.min(LANES, Math.floor(6000 / (slowness * chunk))) : LANES);
      async function rangeFetch(url, start, end, tries = ATTEMPTS, budget = BUDGET_MS, bg = false) {
        let last;
        const seen = [];
        const fail = (err) => new Error(String(err && err.message || err) + ' [' + seen.join('; ') + ']');
        const begun = Date.now();
        const pkey = url.split('?')[0] + '|' + start + '-' + end;
        const part = (bg && bg.part) || parts.get(pkey) || { buf: null, got: 0 };
        parts.delete(pkey);
        // OT3-2209: a bite (bg.strict, see needFirst): nothing is used whose version is not known to be the bite's.
        const bite = !!(bg && bg.strict);
        if (bite && part.got && (!part.tag || (bg.tag && part.tag !== bg.tag))) part.got = 0;
        if (bite && part.got) bg.tag = part.tag;
        if (bg && bg !== true) bg.cur = { at: start, part };
        const tell = () => { if (bg && bg.on && part.got) { bg.told = true; bg.on(start, part.buf, part.got, part.tag); } };
        tell();
        const keep = () => {
          if (bg && bg.near) { bg.part = part; return; } // finding 2166: with its run, whose room is counted (nearHeld); the places are for the pieces
          if (!part.got) return;
          parts.set(pkey, part);
          if (parts.size > PARTS) parts.delete(parts.keys().next().value);
        };
        const clock = () => Math.max(0, Math.min(ATTEMPT_MS, budget - (Date.now() - begun)));
        for (let i = 0; i < tries; i++) {
          if (i) await new Promise((r) => setTimeout(r, 400 * i * i));
          if (Date.now() - begun >= budget) break;
          if (bg && bg.dead) throw final('dropped');
          const ac = new AbortController();
          if (bg && bg !== true) bg.ac = ac;
          let t = setTimeout(() => ac.abort(), clock());
          const t0 = Date.now();
          let what = '', got = 0, yielded = false;
          if (!flying++) { winAt = t0; winGot = 0; }
          // The rest of a bite gives way at once, unless it is as good as here (50 ms): two of them beside a read made
          // that one take three times as long.
          // Finding 2074: and so does everything fetched ahead, once a place's exact bytes are used; those give way to the place being entered.
          const soon = () => slowness * (end - start - part.got) < 50;
          const gives = () => bg.cut || !bg.wanted && !(slowness && soon())
            && (bg.near ? fg > 0 || nearUrgent > 0 : fg > 0 ? bite || nearOn || Date.now() - t0 > 1500 : nearOut > 0);
          const yi = bg && setInterval(() => { if (gives()) { yielded = true; ac.abort(); } }, bite || nearOn ? 20 : 100);
          try {
            const r = await fetch(url, { headers: { Range: 'bytes=' + (start + part.got) + '-' + (end - 1) }, signal: ac.signal });
            what = r.status + ' cl=' + r.headers.get('content-length') + ' cr=' + r.headers.get('content-range');
            if (r.ok || r.status === 206) {
              const whole = r.status !== 206, want = whole ? end : end - start;
              const into = whole ? { buf: new Uint8Array(want), got: 0 } : part;
              if (!into.buf) into.buf = new Uint8Array(want);
              const cr = r.headers.get('content-range'), tag = tagOf(r), told = !!(bg && bg.told);
              // Finding 2088: nor the whole file for the few bytes of a near run: up to sixteen of them at once, each kept from the file's first byte on.
              if ((bite && (whole || !cr || !tag)) || (whole && bg && bg.near)) { ac.abort(); throw final('no ranges, or no version'); }
              // An answer that says it starts elsewhere is not used, for the rest (it was spliced on) or from the start.
              if (!whole && cr && !cr.startsWith('bytes ' + (start + into.got) + '-')) { into.got = 0; ac.abort(); throw new Error('wrong range'); }
              // Another version of the file than what is here already: never put together. Told to the game: given up.
              const had = (bite && bg.tag) || ((part.got || told) && part.tag);
              if (had && tag !== had && (bite || told || !whole)) { part.got = 0; ac.abort(); throw bite || told ? final('another version') : new Error('another version'); }
              if (!whole) part.tag = tag;
              if (bite) bg.tag = tag;
              const rd = r.body.getReader();
              while (into.got < want) {
                const { done, value } = await rd.read();
                if (done) break;
                clearTimeout(t); t = setTimeout(() => ac.abort(), clock());
                const n = Math.min(value.length, want - into.got);
                into.buf.set(value.subarray(0, n), into.got); into.got += n; got += n;
                winGot += n;
                if (!whole) tell();
                if (Date.now() - winAt >= 1000) sample();
              }
              if (into.got < want) throw new Error('short body ' + into.got + '/' + want);
              if (whole) rd.cancel().catch(() => {});
              return whole ? into.buf.subarray(start, end) : into.buf;
            }
            last = new Error('HTTP ' + r.status);
            last.http = r.status;
          } catch (err) { last = err; }
          finally {
            clearTimeout(t); if (yi) clearInterval(yi);
            if (!--flying && winGot > 262144) sample(); // a last short window; a small file says nothing
          }
          if (yielded) { keep(); const y = new Error('yielded to a game read'); y.yielded = true; throw y; }
          seen.push((what || 'no response') + ' ' + (last && (last.name + ': ' + last.message) || '').slice(0, 60) + ' got=' + got + ' ' + (Date.now() - t0) + 'ms');
          if (last && last.final) throw fail(last);
          // OT3-482: the page's waiting overlay counts failed attempts (ctrl[4]).
          if (typeof ctrl !== 'undefined' && ctrl) Atomics.add(ctrl, 4, 1);
          // A 4xx is an answer, not a blip: no retry (408/429 are blips).
          if (last.http >= 400 && last.http < 500 && last.http !== 408 && last.http !== 429) throw fail(last);
        }
        keep();
        throw fail(last);
      }
      // OT3-648: THE CELL PREFETCH'S CHUNKS IN FLIGHT, ckey -> {wanted, done}. Crossing into a cell
      // whose files the prefetch was still pulling, the game read the same chunk again from byte
      // 0 beside it, and 1.5 s later the prefetch gave its half-downloaded copy up (yielded): on a
      // slow link that was the chunk's whole time twice over, with the main thread blocked. The
      // game's read now joins the fetch already under way (done) and marks it wanted, so it is
      // not given up.
      const pfFlight = new Map();
      // Finding 667: EVERY FETCH OF A STORED CHUNK GOES THROUGH HERE, so no chunk is downloaded twice at
      // once: whoever comes second takes the first one's bytes (joined; the first one stores them), and
      // fetches itself only if that failed.
      // OT3-2209: THE BYTES THE GAME STANDS STILL FOR COME FIRST (fl.need, a file offset): from there to the
      // chunk's end, then the start. The game reads 11 KB of a chunk (half of all files; 95% under 60 KB) and
      // waited for all 2 MB of it. Once it has them (fl.wanted off) the rest gives way like any background fetch,
      // and goes on when the game waits for nothing.
      async function needFirst(url, start, end, tries, budget, fl) {
        const get = async (s, e) => {
          for (;;) {
            try { return await rangeFetch(url, s, e, tries, budget, fl); }
            catch (err) { if (!err || !err.yielded) throw err; while (!fl.wanted && !fl.dead && (fg > 0 || nearOut)) await nap(25); }
          }
        };
        // Nearer to the chunk's start than FIRST_MIN: in one piece, one round trip.
        if (fl.need - start < FIRST_MIN) return get(start, end);
        const tail = await get(fl.need, end), head = await get(start, fl.need), buf = new Uint8Array(end - start);
        buf.set(head); buf.set(tail, fl.need - start);
        return buf;
      }
      const FIRST_MIN = 131072;
      async function chunkFetch(ckey, url, start, end, tries, budget, fl) {
        if (!ckey) return { buf: await rangeFetch(url, start, end, tries, budget) };
        const t0 = Date.now();
        for (let f; (f = pfFlight.get(ckey));) {
          if (fl.wanted) f.wanted = true;
          const buf = await f.done;
          if (buf) return { buf, joined: true };
        }
        // The wait counts, but one attempt is always left (the page waits 70 s in all).
        const p = (fl.strict ? needFirst : rangeFetch)(url, start, end, tries, Math.max(ATTEMPT_MS, budget - (Date.now() - t0)), fl);
        fl.done = p.then((b) => b, () => undefined);
        pfFlight.set(ckey, fl);
        try { return { buf: await p }; } finally { pfFlight.delete(ckey); }
      }
      // BACKGROUND WARM-UP. A first read of any chunk is a network round trip with the game's
      // main thread blocked on it (fetchChunkSync), which is the mid-play hitch players see when
      // something new comes into view (prod 2026-10-15: 270 windows of 0.5-1 s stalls, most with
      // no area change). Once in the world, fill the persistent chunk cache from the archives in
      // the background so those reads are local. One chunk at a time, and only while the game
      // has not asked for anything for 1.5 s: it never competes with a read the game is waiting on.
      let fg = 0, lastFg = 0, warming = false;
      // Finding 1539: urgent lists under way (prefetchFiles). A place or a body can be waited for while the game goes on
      // drawing (fg is 0): the background starts nothing then either; it took half of a slow line.
      let hurry = 0;
      // Finding 2074: lists of exact bytes under way (nearFiles), and whether this page uses them at all.
      let nearOut = 0, nearUrgent = 0, nearOn = false;
      const nap = (ms) => new Promise((r) => setTimeout(r, ms));
      // EVERY CACHE STEP HAS A DEADLINE. Every read awaits the chunk store before the network, and
      // a Cache API that stalls never answers: the read waited the main thread's full timeout and
      // the game died on "read timeout" with the network never asked (prod 2026-10-19). The
      // lookup alone was not enough: after the first deadline shipped, boots in the same browsers
      // still died, every one on the FIRST chunk (Morrowind.bsa@0) with no read failure at all --
      // an entry whose lookup answers but whose BODY never arrives (a put cut off when the page
      // died). So the body read has the deadline too, and such an entry is deleted.
      // ...AND ONE SLOW ANSWER IS NOT A DEAD STORE. A single late lookup used to switch the store
      // off for the page: a busy cache (the boot's own unawaited writes queue ahead of it) lost
      // every warmed chunk and stopped the warm-up (prod: 3 of 3 sessions, one with 428 MB warmed).
      // Three in a row now; any answer in time resets the count.
      let cacheDead = false, cacheStrikes = 0;
      const CACHE_MS = 3000;
      const cacheLate = () => { if (++cacheStrikes >= 3 && !cacheDead) { cacheDead = true; postMessage({ cacheSlow: 1 }); } };
      const cacheOk = (v) => { cacheStrikes = 0; return v; };
      const store = () => caches.open('mwdata-chunks-v1');
      // LATE MEANS STILL UNANSWERED AT THE DEADLINE. race() does not cancel the losing timer, so
      // late() used to run 3 s after EVERY cache step, answered or not: a healthy store was
      // declared dead within seconds of boot and every chunk read back from it was deleted
      // (prod 2026-10-20: sfsCacheSlow=1 and sfsWarm=0 in every session since the hotfix, up to a
      // 29 s freeze stepping off the boat into Seyda Neen, every reload downloading again).
      const inTime = (p, late) => {
        let settled = false;
        const q = p.then((v) => { settled = true; return v; }, (e) => { settled = true; throw e; });
        return Promise.race([q, nap(CACHE_MS).then(() => { if (!settled) late(); return undefined; })]);
      };
      // Is the chunk stored? (no body needed). Only the warm-up's lateness strikes: it is the one
      // caller that would otherwise download everything into a store that keeps nothing. The
      // read-ahead's late answer is a miss it simply fetches (see cacheRead).
      const cacheMatch = (key, strike = true) => cacheDead ? Promise.resolve(undefined)
        : inTime(store().then((c) => c.match(key)).then(cacheOk), strike ? cacheLate : () => {});
      // The chunk's bytes, or undefined: lookup AND body inside one deadline.
      // A LATE READ IS NOT A STRIKE, AND NOTHING IS DELETED. Reads are hedged (readChunk): past
      // HEDGE_MS the network serves the game, so a slow store costs the player nothing -- but it
      // still struck out and deleted the chunk, and a store merely busy with the boot's own writes
      // was switched off for the session: nothing saved, no warm-up, the next visit downloading
      // everything again (prod 2026-10-20 after the hedge shipped: cacheSlow in 5 of 13 sessions,
      // 4 of them with nothing warmed, up to 13 s stepping onto the Seyda Neen dock). A poisoned
      // entry -- a body that never arrives -- is overwritten by the network copy's put instead.
      const cacheRead = (key) => cacheDead ? Promise.resolve(undefined)
        : inTime(store().then((c) => c.match(key)).then((r) => r ? bytesOf(r.body).then(cacheOk) : cacheOk(undefined)),
          () => {});
      // Finding 1088: THE PLAYER'S SAVES LIVE IN THE SAME STORAGE. The browser gives a site one amount of it, and
      // this store took all of it: no save and no setting could be stored any more. It leaves KEEP_FREE now (a
      // tenth of a small amount), and gives back what a save needs (giveRoom). spare: the bytes it may still add,
      // asked again when they are used up; null = not known yet. New Chromes answer "10 GB more than you use"
      // whatever the disk holds: there only a save that did not fit tells, and then the page stores no more.
      const KEEP_FREE = 128 * 1048576;
      let spare = null, sparing = false, gaveRoom = false;
      // The page asks the browser and answers { room: { quota, usage } } when it is free to; until then what was known
      // stands (nothing known: pieces are stored), and nobody waits here (finding 1340).
      const usages = [], USAGE_MS = 2000; // giveRoom's questions, and how long it waits for an answer (the page gives it 10 s in all)
      function askSpare() {
        if (sparing) return;
        sparing = true;
        postMessage({ askRoom: 1 });
      }
      function roomIs(e) {
        sparing = false;
        spare = e.quota ? e.quota - (e.usage || 0) - Math.min(KEEP_FREE, e.quota / 10) : Infinity;
        for (const f of usages.splice(0)) f(e.usage || 0);
      }
      const usage = () => Promise.race([new Promise((r) => { usages.push(r); sparing = false; askSpare(); }), nap(USAGE_MS)]);
      let saidFull = false;
      const noRoom = () => { if (!saidFull) { saidFull = true; postMessage({ full: 1 }); } return false; }; // the page: arrived()
      const mayStore = (n) => {
        if (gaveRoom) return noRoom();
        if (spare === null) { askSpare(); return true; }
        if (spare < n) { askSpare(); return noRoom(); }
        spare -= n;
        return true;
      };
      const cachePut = (key, buf) => cacheDead || !mayStore(buf.length) ? Promise.resolve()
        : Promise.race([store().then((c) => c.put(key, new Response(buf))), nap(CACHE_MS)]);
      // THE CHUNK STORE IS A FILE, NOT A CACHE. The Cache API keeps every chunk as its own HTTP
      // response, and on mid-tier machines reading one back cost about what the network did:
      // 224 ms a miss with the area warmed (prod 2026-10-19..21, lru=96 devices; 13 ms on high-tier
      // ones), so cell loads stalled even for players who had it all. The origin-private file
      // system with a synchronous handle in this worker reads a chunk in a few ms: one sparse file
      // per source file (chunk at its own offset) plus a flag byte per chunk, the flag written only
      // after the data is flushed (settleFile), so a write cut short reads as absent, never as wrong bytes.
      // Where it is not available (another tab holds the handles, an old browser) every call
      // answers "no" and the Cache API path below runs exactly as before. A chunk found there is
      // moved across as it is read (opfsAdopt).
      let opfsRoot = null, opfsOff = false, opfsSaid = false;
      const opfsFiles = new Map(); // pkey -> Promise<{h, m, flags}|null>
      const opfsName = (pkey) => {
        let h = 2166136261;
        for (let i = 0; i < pkey.length; i++) { h ^= pkey.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
        return pkey.replace(/[^A-Za-z0-9_.-]+/g, '_').slice(-80) + '.' + h.toString(16); // no backslash: this is a template literal
      };
      // A BOUNDED SET OF OPEN FILES (prod 1.7.3, Chrome on Linux: a new character's whole window
      // went grey ~400 warmed chunks after the release). Every file touched kept two sync handles
      // -- two file descriptors -- for the life of the page, and the warm-up, the preload and the
      // cell prefetch touch thousands of one-chunk loose sounds. On Linux that ran the process
      // into its descriptor limit (1024 by default) and Chrome lost the GPU channel with it;
      // Windows has no such limit. The least recently used file is closed past OPFS_OPEN and
      // opened again when it is next read. Its close is queued behind the open, and every user
      // of a handle reads or writes synchronously right after its await, so a caller already
      // holding it finishes before the close runs.
      // Finding 1342, ?storewait=1 (calm): closing one is no quicker than a flush (up to 5.6 s in Firefox) and came with every
      // file opened past 64, so while the game reads. It waits for a moment without a read; OPFS_MOST is the end of that.
      const OPFS_OPEN = 64, OPFS_MOST = 128;
      function opfsEvict() {
        const [oldKey, old] = opfsFiles.entries().next().value;
        opfsFiles.delete(oldKey);
        old.then(opfsClose);
      }
      // Finding 883: THE BROWSER MAY NEVER ANSWER AN OPEN. Chrome left one file of the boot's 110 unanswered in
      // 4 of 12 boots (2026-12-22): the boot's download waited for it to its cap of three minutes, with every
      // byte there. The game's own reads had a deadline (OT3-683), the boot, the cell prefetch and the warm-up had
      // none. Every caller goes on without the store for that file after OPFS_OPEN_MS, and at once from then on; an
      // answer that comes later is used. Longer than OPFS_MS, whose late answers count towards switching it off.
      const OPFS_OPEN_MS = 3000;
      // Finding 1345: THE PAGE IS LEFT (release()). The browser may keep it in memory with every file it has open, and
      // those are locked for the player's next start. They are closed now, and none is opened until it is brought back.
      let opfsLeft = false;
      function opfsLeave(left) {
        opfsLeft = left;
        if (!left) return;
        while (nearOld.length) nearDrop(nearOld.pop());
        for (const f of opfsFiles.values()) f.then(opfsClose);
        opfsFiles.clear();
      }
      function opfsFile(pkey) {
        if (opfsOff || opfsLeft || !pkey) return Promise.resolve(null);
        const f = opfsOpen(pkey);
        if (f.answered) return f;
        if (f.late) return Promise.resolve(null);
        return Promise.race([f, nap(OPFS_OPEN_MS).then(() => { f.late = true; return null; })]);
      }
      function opfsOpen(pkey) {
        let f = opfsFiles.get(pkey);
        if (f) { opfsFiles.delete(pkey); opfsFiles.set(pkey, f); return f; }
        if (opfsFiles.size >= OPFS_OPEN && (!calm || opfsFiles.size >= OPFS_MOST || !(givesNow() || gameReadsNow()))) opfsEvict();
        f = (async () => {
          if (!opfsRoot) opfsRoot = await (await navigator.storage.getDirectory()).getDirectoryHandle('sfs-chunks-v1', { create: true });
          const name = opfsName(pkey);
          const h = await (await opfsRoot.getFileHandle(name + '.dat', { create: true })).createSyncAccessHandle();
          let m;
          try { m = await (await opfsRoot.getFileHandle(name + '.map', { create: true })).createSyncAccessHandle(); }
          catch (err) { h.close(); throw err; }
          const flags = new Uint8Array(Math.max(64, m.getSize()));
          m.read(flags.subarray(0, m.getSize()), { at: 0 });
          if (!opfsSaid) { opfsSaid = true; postMessage({ store: 'file' }); }
          return { h, m, flags, due: new Set() };
        })().catch((err) => {
          // No OPFS at all (no API, or blocked): off for the page. One file held by another tab:
          // only that file falls back.
          if (!(err && err.name === 'NoModificationAllowedError')) { if (!opfsOff) postMessage({ store: 'cache' }); opfsOff = true; }
          return null;
        });
        f.then(() => { f.answered = true; });
        opfsFiles.set(pkey, f);
        if (opfsFiles.size > OPFS_OPEN && !settling) settle();
        return f;
      }
      async function opfsGet(pkey, start, end, chunk) {
        const f = await opfsFile(pkey);
        const i = Math.floor(start / chunk); // a part of it too (finding 1663)
        if (!f || i >= f.flags.length || !f.flags[i]) return undefined;
        const b = new Uint8Array(end - start);
        try { if (f.h.read(b, { at: start }) === b.length) return b; } catch (err) { /* a miss */ }
        return undefined;
      }
      // OT3-683: THE GAME'S READ WAITS ON THE FILE STORE FOR AT MOST OPFS_MS. Opening a file in
      // the store (getDirectory, getFileHandle, createSyncAccessHandle) had no deadline, unlike
      // every Cache API step: a read of a file never opened before stalled the main thread for
      // the page's full 70 s twice in one boot (s590, sweep 6: two loose sounds, each a new file).
      // Late = a miss for this read (the network serves it; the open goes on in the background),
      // and three late answers in a row switch the store off for the page, as for the Cache API.
      const OPFS_MS = 2000;
      let opfsStrikes = 0;
      const opfsGetInTime = (pkey, start, end, chunk) => {
        let settled = false;
        const q = opfsGet(pkey, start, end, chunk).then((v) => { settled = true; opfsStrikes = 0; return v; },
          () => { settled = true; return undefined; });
        return Promise.race([q, nap(OPFS_MS).then(() => {
          if (!settled && ++opfsStrikes >= 3 && !opfsOff) { opfsOff = true; postMessage({ store: 'cache', opfsSlow: 1 }); }
          return undefined;
        })]);
      };
      async function opfsHas(pkey, start, chunk) {
        const f = await opfsFile(pkey);
        const i = start / chunk;
        return !!(f && i < f.flags.length && f.flags[i]);
      }
      // True when stored here (the caller then skips the Cache API put).
      async function opfsPut(pkey, start, buf, chunk) {
        if (!mayStore(buf.length)) return false;
        const f = await opfsFile(pkey);
        if (!f) return false;
        try {
          const i = start / chunk;
          if (i >= f.flags.length) { const g = new Uint8Array(Math.max(i + 1, f.flags.length * 2)); g.set(f.flags); f.flags = g; }
          if (f.h.write(buf, { at: start }) !== buf.length) return false;
          f.flags[i] = 1; // there to be read from now on
          nearStored(pkey, start, start + buf.length);
          lastPut = Date.now();
          if (!dueCount) dueSince = lastPut;
          if (!f.due.has(i)) dueCount++; // two may store the same piece (finding 1543)
          f.due.add(i); unsettled.add(f);
          sayDue();
          if (flushEach && !(calm && gameReadsNow())) settleFile(f);
          else if (!settling) settle();
          return true;
        } catch (err) { return false; } // full, or the handle went away: the Cache API takes it
      }
      // Finding 1664: THE GAME'S READS WAITED FOR THE DISK TO CONFIRM EVERY PIECE THAT WAS BEING STORED. A flush holds
      // this worker (20 to 35 ms on an NVMe disk in use, up to 0.8 s), and it came after each piece fetched ahead: just
      // when a border is near. A piece can be read as soon as it is written; its flag, which the next start goes by, is
      // written once the data is flushed. In play that waits until nothing was read for 2 s and nothing stored for 10: by
      // then the system has written most of it by itself (20 pieces: 0.4 s at once, mostly under 40 ms after 10 s). Without
      // such a pause for 2 minutes: at the next 2 s without a read. A browser killed before that downloads those again.
      // The flags need no flush of their own: one that is lost reads "absent". Behind the loading screen, and with
      // ?storeflush=1, after each piece, as before: a download cut short is kept.
      // Finding 1543: a game that is never without a read for 2 s: after 5 minutes at any moment without one. And ctrl[13] is how
      // many pieces are due: a page that goes away waits for them (release()), for this worker ends with it.
      const SETTLE_READ = 2000, SETTLE_PUT = 10000, SETTLE_MS = 120000, SETTLE_LAST = 300000;
      // Finding 1342, ?storewait=1 (calm): BEHIND THE LOADING SCREEN TOO NO READ WAITS FOR THE DISK. The game reads one file after
      // the other there, and each piece that came for it was flushed before the next read was heard. While it reads, the
      // flush waits for CALM_READ without a read, CALM_MS at most; a download nobody waits for is kept piece by piece, as before.
      // A save that needs room comes before both: nothing is flushed or closed while giveRoom is at work.
      const CALM_READ = 250, CALM_MS = 15000;
      // For 10 s at most (the page has given up by then): the browser may never answer giveRoom about a file or the older store.
      const GIVE_MS = 10000;
      let calm = false, giving = 0, gaveAt = 0;
      const givesNow = () => giving > 0 && Date.now() - gaveAt < GIVE_MS;
      const gameReadsNow = () => fg > 0 || Date.now() - lastFg < CALM_READ;
      const unsettled = new Set(); // open files with pieces due
      let dueCount = 0, dueSince = 0, lastPut = 0, settling = false, flushEach = true;
      const sayDue = () => { if (ctrl && ctrl.length > 13) Atomics.store(ctrl, 13, dueCount); };
      function settleFile(o) {
        if (!o.due.size) return;
        const due = [...o.due];
        o.due.clear(); unsettled.delete(o); dueCount -= due.length;
        try {
          o.h.flush();
          for (const i of due) o.m.write(o.flags.subarray(i, i + 1), { at: i });
        } finally { sayDue(); }
      }
      async function settle() {
        settling = true;
        while (unsettled.size || opfsFiles.size > OPFS_OPEN) {
          await nap(250);
          const t = Date.now(), quiet = !fg && !givesNow() && t - lastFg >= (flushEach ? CALM_READ : SETTLE_READ);
          if (!unsettled.size) { if (quiet && opfsFiles.size > OPFS_OPEN) opfsEvict(); continue; }
          if (calm && givesNow()) continue;
          if (flushEach) { if (!quiet && t - dueSince < CALM_MS) continue; } // only with calm
          else if (fg || (t - lastFg < SETTLE_READ && t - dueSince < SETTLE_LAST) || (t - lastPut < SETTLE_PUT && t - dueSince < SETTLE_MS)) continue;
          try { settleFile(unsettled.values().next().value); } catch (err) { /* not flagged: the next start downloads it */ }
        }
        settling = false;
      }
      const opfsClose = (o) => {
        if (!o) return;
        try { settleFile(o); } catch (err) { /* not flagged */ }
        try { o.h.close(); o.m.close(); } catch (err) { /* already gone */ }
      };
      // A chunk read from the Cache API moves to the file store and out of the cache.
      const opfsAdopt = (pkey, ckey, start, buf, chunk) => opfsPut(pkey, start, buf, chunk)
        .then((ok) => { if (ok && !cacheDead) store().then((c) => c.delete(ckey)).catch(() => {}); return ok; });
      // The biggest files give the end of what they hold (the pieces are downloaded again when they are next
      // read), then the whole of the Cache API store. A file another tab holds is passed over.
      async function giveRoom(bytes, chunk) {
        let got = 0;
        gaveRoom = true; giving++; gaveAt = Date.now();
        try {
          const dir = opfsRoot || await (await navigator.storage.getDirectory()).getDirectoryHandle('sfs-chunks-v1');
          const open = new Map(), list = [];
          for (const [pkey, f] of opfsFiles) if (f.answered) open.set(opfsName(pkey) + '.dat', f);
          for await (const [name, fh] of dir.entries()) {
            if (!name.endsWith('.dat')) continue;
            try { const o = await open.get(name); list.push({ name, size: o ? o.h.getSize() : (await fh.getFile()).size }); } catch (err) { /* gone, or held */ }
          }
          list.sort((a, b) => b.size - a.size);
          for (const { name, size } of list) {
            if (got >= bytes || !size) break;
            let o = await open.get(name), mine = null;
            try {
              if (!o) {
                const map = name.slice(0, -4) + '.map';
                mine = { h: await (await dir.getFileHandle(name)).createSyncAccessHandle() };
                mine.m = await (await dir.getFileHandle(map, { create: true })).createSyncAccessHandle();
                o = mine;
              }
              const keep = Math.max(0, Math.floor((size - (bytes - got)) / chunk) * chunk), from = keep / chunk;
              // The flags first: a page that dies in between reads "absent", never wrong bytes.
              o.m.write(new Uint8Array(Math.max(0, o.m.getSize() - from)), { at: from });
              o.m.flush();
              if (o.flags) o.flags.fill(0, from);
              o.h.truncate(keep);
              o.h.flush();
              got += size - keep;
            } catch (err) { /* held by another tab: the next one */ }
            if (mine) { mine.h.close(); if (mine.m) mine.m.close(); }
          }
        } catch (err) { /* no file store */ }
        try {
          if (got < bytes) {
            const was = await usage(); // undefined: no answer
            if (await caches.delete('mwdata-chunks-v1')) {
              const is = was === undefined ? was : await usage();
              got += is === undefined ? 1 : Math.max(1, was - is); // there was one: the save is tried again, also when its size is not known (no answer, or an old one)
            }
          }
        } catch (err) { /* no Cache API */ }
        giving--;
        return got;
      }
      // OT3-2208: what is stored of the same archives under another version. An archive's address is
      // <stem>.bsa, with ?v=<version> or not, or <stem>.<ten letters>.bsa (in play order); what follows is its size and the size of a piece. A file another tab
      // holds stays until the next start.
      async function dropOld(keys) {
        const now = new Set(keys), names = new Set(keys.map(opfsName)), esc = (t) => t.replace(/[^A-Za-z0-9_/%-]/g, (c) => '[' + c + ']');
        const stems = keys.map((k) => k.replace(/([.][0-9a-z]{10})?[.]bsa[?@].*$/i, ''));
        const like = (t, end) => new RegExp('^(' + t.map(esc).join('|') + ')([.][0-9a-z]{10})?[.]bsa' + end, 'i');
        let gone = 0;
        try {
          const dir = opfsRoot || await (await navigator.storage.getDirectory()).getDirectoryHandle('sfs-chunks-v1');
          const old = like(stems.map((t) => t.replace(/[^A-Za-z0-9_.-]+/g, '_')), '_'), list = [];
          for await (const [name] of dir.entries()) if (old.test(name) && !names.has(name.slice(0, -4)) && !list.includes(name.slice(0, -4))) list.push(name.slice(0, -4));
          for (const name of list) {
            // The flags first: without them the rest reads as absent. They may be gone already: a page that died in between.
            try { await dir.removeEntry(name + '.map'); } catch (err) { if (err.name !== 'NotFoundError') continue; /* another tab holds it */ }
            try { await dir.removeEntry(name + '.dat'); gone++; } catch (err) { /* held, or not there */ }
          }
        } catch (err) { /* no file store */ }
        try {
          if (await caches.has('mwdata-chunks-v1')) {
            const c = await store(), old = like(stems, '[?@]');
            for (const r of await c.keys()) {
              const k = decodeURIComponent(r.url.slice('https://sfs.chunk/'.length).replace(/[/][0-9]+$/, ''));
              if (old.test(k) && !now.has(k) && await c.delete(r)) gone++;
            }
          }
        } catch (err) { /* no Cache API */ }
        if (gone) spare = null; // there is more room than was asked about
        return gone;
      }
      // share: the most of the link the warm-up may hold, 0..1. After each chunk it rests for the
      // fetch time scaled to fit, so a link that slows down (an operator's upload carrying every
      // player's warm-up and the game reads) is backed off in proportion. Undefined = full speed.
      async function warm(files, chunk, budget, share) {
        if (warming) return;
        const rest = (ms) => nap(share > 0 && share < 1 ? Math.max(30, ms * (1 / share - 1)) : 30);
        warming = true;
        let fetched = 0, fetchFails = 0, stop = null;
        // BYTES WE MAY STILL ADD, not bytes the files weigh: a chunk already in the store costs
        // nothing (see warm() on the main thread).
        let left = typeof budget === 'number' ? budget : Infinity;
        try {
          const c = await caches.open('mwdata-chunks-v1');
          outer: for (const f of files) {
            for (let s = 0; s < f.size; s += chunk) {
              while (fg > 0 || hurry || nearOut || Date.now() - lastFg < 1500) await nap(250);
              const ckey = 'https://sfs.chunk/' + encodeURIComponent(f.pkey) + '/' + s;
              if (await opfsHas(f.pkey, s, chunk)) continue;
              if (await opfsFile(f.pkey)) {
                // The file store is up: an old Cache API copy moves across, else the network.
                const old = cacheDead ? undefined : await cacheRead(ckey);
                if (old) { await opfsAdopt(f.pkey, ckey, s, old, chunk); continue; }
                let nb; const t0 = Date.now();
                try { nb = await rangeFetch(f.url, s, Math.min(s + chunk, f.size), ATTEMPTS, BUDGET_MS, true); }
                catch (err) {
                  if (err && err.yielded) { s -= chunk; continue; } // this chunk again, after the game's read
                  if (++fetchFails >= 5) { stop = 'fetch: ' + String(err && err.message || err).slice(0, 60); break outer; }
                  await nap(5000); continue;
                }
                fetchFails = 0;
                if (nb.length > left) { stop = 'budget'; break outer; }
                if (!(await opfsPut(f.pkey, s, nb, chunk))) { stop = 'store: file store full'; break outer; }
                left -= nb.length;
                fetched++; postMessage({ warmed: 1 });
                await rest(Date.now() - t0);
                continue;
              }
              if (cacheDead) { stop = 'cache slow'; break outer; } // nothing would be stored
              if (await cacheMatch(ckey)) continue;
              // STOP ON A FULL STORE. A put that fails is almost always the origin's quota: every
              // later chunk would be downloaded and thrown away (prod 2026-10-15: warm-up stuck at
              // 38 chunks for two hours, every retry a 2 MB download for nothing).
              let buf; const t0 = Date.now();
              try { buf = await rangeFetch(f.url, s, Math.min(s + chunk, f.size), ATTEMPTS, BUDGET_MS, true); }
              catch (err) {
                if (err && err.yielded) { s -= chunk; continue; }
                if (++fetchFails >= 5) { stop = 'fetch: ' + String(err && err.message || err).slice(0, 60); break outer; }
                await nap(5000); continue;
              }
              fetchFails = 0;
              if (buf.length > left) { stop = 'budget'; break outer; }
              if (!mayStore(buf.length)) { stop = 'store: room kept for saves'; break outer; }
              try { await c.put(ckey, new Response(buf)); }
              catch (err) { stop = 'store: ' + String(err && err.name || err).slice(0, 60); break outer; }
              left -= buf.length;
              fetched++; postMessage({ warmed: 1 });
              await rest(Date.now() - t0);
            }
          }
        } catch (err) { stop = 'cache api: ' + String(err && err.name || err).slice(0, 60); }
        warming = false;
        postMessage({ warmed: 0, done: true, err: stop });
      }
      // HEDGED READ. The store answers in milliseconds when it is idle, but under load -- the
      // warm-up writing, the boot's own puts -- a read took 0.3 to 3 s, slower than the network,
      // which serves a 2 MB chunk in about 0.1 s (prod 2026-10-20: 594 chunks warmed on the ship,
      // then 91 reads and a 28 s freeze stepping onto the Seyda Neen dock; a 1.6.1 player with no
      // store at all fetched the same burst at 0.09 s a chunk). Past HEDGE_MS without an answer,
      // ask the network too and take whichever arrives first. A network failure still waits for
      // the store. Returns { buf, net } -- net: the bytes came from the network (worth storing).
      const HEDGE_MS = 150;
      // Finding 1769: ctrl[12] counts the reads the game stands still for that had to ask the network; the others were on the device.
      const onLine = (wanted) => { if (wanted && ctrl && ctrl.length > 12) Atomics.add(ctrl, 12, 1); };
      async function readChunk(url, start, end, ckey, budget = BUDGET_MS, wanted = true, bite = null) {
        const net = () => (onLine(wanted), chunkFetch(ckey, url, start, end, ATTEMPTS, budget, bite ? bite.fetch() : { wanted }));
        if (ckey) {
          let settled = false;
          const fromStore = Promise.resolve().then(() => cacheRead(ckey))
            .then((b) => { settled = true; return b; }, () => { settled = true; return undefined; });
          const early = await Promise.race([fromStore, nap(HEDGE_MS).then(() => undefined)]);
          if (early) return { buf: early, net: false };
          if (settled) {
            const v = await fromStore; // answered just as the hedge timer fired
            if (v) return { buf: v, net: false };
          } else {
            const fromNet = net().then((r) => ({ b: r.buf, joined: r.joined }), (err) => ({ err }));
            const first = await Promise.race([fromStore.then((b) => (b ? { b, store: true } : fromNet)), fromNet]);
            if (first.b) return { buf: first.b, net: !first.store, file: first.joined };
            const late = await fromStore; // the network failed: the store is the last chance
            if (late) return { buf: late, net: false };
            throw first.err;
          }
        }
        const r = await net();
        return { buf: r.buf, net: true, file: r.joined };
      }
      // BEFORE THE ENGINE STARTS (index.html, boot): fill the store with what the engine is about to
      // read in one blocking call, while the page can still show it. Four lanes in parallel, every
      // chunk already stored skipped, one progress message per chunk. Best effort throughout: a
      // chunk that fails here is read by the engine itself, as before.
      // EVERY CHUNK ALSO GOES TO THE PAGE, for its in-memory LRU. Stored was not enough: right after
      // 241 MB of writes the store answered slower than the hedge, so the engine fetched the whole
      // of Morrowind.esm again, a chunk at a time (prod 2026-10-21: 126/126 preloaded, then 21 slow
      // reads of 0.4-5.6 s and a 117 s engine start). A memory hit has no store and no worker in it.
      // OT3-523: THE CONTENT FILES IN ONE COMPRESSED REQUEST. Range chunks are raw bytes: ~94 MB of
      // ESMs on every first boot, where the whole file as brotli is ~36 MB (Morrowind.esm 79.8 MB ->
      // 31.9). A plain GET lets the browser take Content-Encoding br/gzip and hand back the decoded
      // bytes; they are cut into the same chunks at the same keys the range path stores, so every
      // later read, the warm-up and the eviction see no difference. Its own query (z=1) keeps the
      // compressed answer apart from the raw ranges in any cache. Throws on any failure: what arrived
      // whole is stored, the rest goes by range (preload). A raw 200 (no encoding) works the same.
      async function wholeFetch(f, chunk, onChunk) {
        const ac = new AbortController();
        let t = setTimeout(() => ac.abort(), ATTEMPT_MS);
        let got = 0, fill = 0, part = new Uint8Array(Math.min(chunk, f.size));
        try {
          const r = await fetch(f.url + (f.url.indexOf('?') < 0 ? '?' : '&') + 'z=1', { signal: ac.signal });
          if (r.status !== 200) throw new Error('HTTP ' + r.status);
          const rd = r.body.getReader();
          for (;;) {
            const { done, value } = await rd.read();
            if (done) break;
            clearTimeout(t); t = setTimeout(() => ac.abort(), ATTEMPT_MS); // silence, not the whole read
            for (let o = 0; o < value.length;) {
              if (got >= f.size) { rd.cancel().catch(() => {}); throw new Error('longer than ' + f.size); }
              const n = Math.min(value.length - o, part.length - fill);
              part.set(value.subarray(o, o + n), fill); fill += n; o += n; got += n;
              if (fill === part.length) { await onChunk(got - fill, part); part = new Uint8Array(Math.min(chunk, f.size - got)); fill = 0; }
            }
          }
          if (got !== f.size) throw new Error('short body ' + got + '/' + f.size);
        } finally { clearTimeout(t); }
      }
      async function preload(files, chunk, id) {
        const jobs = [], wholes = [];
        files.forEach((f, fi) => {
          if (f.whole && !f.offs) { wholes.push({ f, fi }); return; }
          for (const [a, b] of f.spans || []) if (b <= f.size) jobs.push({ f, s: a, e: b, fi }); // finding 1930
          const offs = f.offs || [];
          if (!f.offs && !f.spans) for (let s = 0; s < f.size; s += chunk) offs.push(s);
          for (const s of offs) if (s < f.size) jobs.push({ f, s, fi });
        });
        // bytes: fetched over the network; have: every chunk ready, from this device's store too.
        let done = 0, bytes = 0, have = 0, next = 0;
        const total = jobs.length + wholes.reduce((n, w) => n + Math.ceil(w.f.size / chunk), 0);
        // Finding 1930: how far, in bytes of the line (part, 0 to 1). A sound of 20 KB counted like a piece of 2 MB. A content file
        // comes compressed, about 0.38 of its size.
        const sizeOf = (j) => (j.e || Math.min(j.s + chunk, j.f.size)) - j.s;
        let line = 0;
        const lineAll = jobs.reduce((n, j) => n + sizeOf(j), 0) + wholes.reduce((n, w) => n + w.f.size * 0.38, 0);
        const far = () => (lineAll > 0 ? Math.min(1, line / lineAll) : 1);
        const give = (fi, s, buf) => {
          const copy = buf.slice(); // its own buffer, transferred; the store keeps the original
          postMessage({ preload: id, done, total, bytes, have, part: far(), fi, s, buf: copy }, [copy.buffer]);
        };
        // Whole only when most of the file is missing: a returning player's stored chunks are not
        // downloaded again. Whatever is left afterwards is a range job like any other.
        const whole = async ({ f, fi }) => {
          const left = new Set();
          let missing = 0;
          for (let s = 0; s < f.size; s += chunk) {
            left.add(s);
            let stored = false;
            try { stored = (await opfsHas(f.pkey, s, chunk)) || !!(await cacheMatch('https://sfs.chunk/' + encodeURIComponent(f.pkey) + '/' + s, false)); } catch (err) { /* a miss */ }
            if (!stored) missing++;
          }
          if (missing * 2 > left.size) {
            try {
              await wholeFetch(f, chunk, async (s, buf) => {
                bytes += buf.length; have += buf.length;
                if (!(await opfsPut(f.pkey, s, buf, chunk))) await cachePut('https://sfs.chunk/' + encodeURIComponent(f.pkey) + '/' + s, buf);
                left.delete(s); done++; line += buf.length * 0.38; give(fi, s, buf);
              });
            } catch (err) { /* the rest by range */ }
          }
          for (const s of left) jobs.push({ f, s, fi, first: true });
        };
        const stored = async (pkey, from, end) => {
          const out = new Uint8Array(end - from);
          for (let s = Math.floor(from / chunk) * chunk; s < end; s += chunk) {
            const a = Math.max(from, s), b = Math.min(end, s + chunk);
            let p = (await opfsHas(pkey, s, chunk)) ? await opfsGet(pkey, a, b, chunk) : undefined;
            if (!p) { p = await cacheRead('https://sfs.chunk/' + encodeURIComponent(pkey) + '/' + s); if (p) p = p.subarray(a - s, b - s); }
            if (!p || p.length !== b - a) return undefined;
            out.set(p, a - from);
          }
          return out;
        };
        const one = async (j) => {
          const ckey = 'https://sfs.chunk/' + encodeURIComponent(j.f.pkey) + '/' + j.s;
          let buf;
          try {
            const end = j.s + sizeOf(j);
            if (j.e) { // a span: from the store when every piece it touches is there, else from the line, and not kept
              buf = await stored(j.f.pkey, j.s, end);
              if (!buf) { buf = await rangeFetch(j.f.url, j.s, end); bytes += buf.length; }
            } else buf = await opfsGet(j.f.pkey, j.s, end, chunk);
            if (!buf) {
              buf = await cacheRead(ckey);
              if (buf) await opfsAdopt(j.f.pkey, ckey, j.s, buf, chunk);
            }
            if (!buf) {
              buf = await rangeFetch(j.f.url, j.s, end);
              bytes += buf.length;
              if (!(await opfsPut(j.f.pkey, j.s, buf, chunk))) await cachePut(ckey, buf);
            }
          } catch (err) { buf = undefined; /* the engine's own read fetches it */ }
          done++; line += j.first ? sizeOf(j) * 0.38 : sizeOf(j);
          if (buf) have += buf.length;
          if (!buf) { postMessage({ preload: id, done, total, bytes, have, part: far() }); return; }
          give(j.fi, j.s, buf);
        };
        // Finding 668: as many at once as the line completes in their time, one at least. The first goes
        // alone until its speed is known (one chunk, or a second of it): four at once on 1 Mbit/s all
        // ran out of time, and so did the next four, to the end of the list.
        let since = 0;
        // Finding 1930: most spans are of 4 to 200 KB, and four at a time spent the time waiting for answers: eight, as long as what is
        // under way with them is half a megabyte, or what the line carries in 6 s.
        let air = 0;
        const light = (j) => !!j.e && (air + sizeOf(j) < 524288 || (slowness > 0 && (air + sizeOf(j)) * slowness < 6000));
        const may = (k) => !k || light(jobs[next]) || (k < LANES && (slowness ? k < room(chunk) : Date.now() - since > 1200));
        const lane = async (k) => {
          for (;;) {
            while (next < jobs.length && !may(k)) await nap(25);
            if (next >= jobs.length) return;
            const j = jobs[next++];
            air += sizeOf(j);
            await one(j);
            air -= sizeOf(j);
          }
        };
        // The content files FIRST, as when they led the job list: their chunks take the page's LRU
        // before the sounds and movies do, and what did not come whole goes ahead of the rest.
        if (wholes.length) {
          await Promise.all(wholes.map(whole));
          jobs.sort((a, b) => (b.first ? 1 : 0) - (a.first ? 1 : 0)); // stable: order kept within each
        }
        since = Date.now();
        await Promise.all(Array.from({ length: jobs.some((j) => j.e) ? 2 * LANES : LANES }, (_, k) => lane(k)));
        postMessage({ preload: id, end: true, done, total, bytes, have, part: 1, line: Math.round(line) });
      }
      // THE NEXT CELL'S FILES, BEFORE IT IS ENTERED (Scene::prefetchNearbyFiles via the page).
      // Two lanes, standing aside while the game waits on a read of its own. Every chunk lands in
      // the store (file, else Cache API); none is handed to the page's memory. The models' own
      // bytes are then scanned for the texture names they carry (NIF strings are length-prefixed
      // runs of printable bytes): the page resolves and fetches those next.
      // No regex and no backslash here: this is a template literal.
      const TEX_ENDS = ['.dds', '.tga', '.bmp'];
      const texScanned = new Map(); // pkey|offset of a model -> the texture names it carries
      // Looks for the extensions, then back to the name's start: 5 ms a MB of models, where building every
      // printable run took 21, and the game's own reads wait while this thread is in here.
      function textureNames(bytes) {
        const out = new Set(), printable = (c) => c >= 32 && c < 127;
        for (let i = 4; i < bytes.length; i++) {
          if (bytes[i - 3] !== 46 || printable(bytes[i + 1])) continue;
          if (!TEX_ENDS.includes(String.fromCharCode(46, bytes[i - 2], bytes[i - 1], bytes[i]).toLowerCase())) continue;
          let from = i, name = '';
          while (from > 0 && i - from < 199 && printable(bytes[from - 1])) from--;
          for (let p = from; p <= i; p++) name += String.fromCharCode(bytes[p]);
          if (name.length > 4) out.add(name.toLowerCase());
        }
        return [...out];
      }
      // OT3-482: URGENT = the cell the game is loading NOW, named as its loading screen starts
      // (Scene::changeCellGrid / changeToInteriorCell). The engine then reads those files one at a
      // time with the game blocked, each miss a full round trip; this pulls the same chunks four
      // at a time beside it, so most of its reads find the chunk stored or already in flight (and
      // join it, pfFlight). It does not stand aside for the game's read (that read is this load)
      // and never yields; a chunk a background prefetch is already fetching is joined, not refetched.
      // Finding 666: THE TEXTURES OF AN URGENT REQUEST ARE FETCHED BY THE SAME PASS. The page used to be
      // told their names and to answer with a second request, but it is blocked in that very load and
      // hears nothing until it is over: every texture of a journey or a crossing was read one at a time.
      // The page sends where each texture is (texDir) before its first urgent request.
      let texDir = null; // { srcs: [{url, pkey, key, size}], at: Map(path -> [src, offset, size]) }
      function textureAt(name) {
        let t = name.split(String.fromCharCode(92)).join('/'); // no backslash in this template
        if (t.startsWith('data files/')) t = t.slice(11);
        if (!t.startsWith('textures/')) t = 'textures/' + t;
        return texDir.at.get(t.slice(0, t.lastIndexOf('.')) + '.dds') || texDir.at.get(t);
      }
      async function prefetchFiles(m) {
        const urgent = !!m.urgent;
        const chunk = m.chunk, jobs = [], keep = new Map(), had = new Set(), named = [], lost = [];
        m.files.forEach((f, fi) => { for (const s of f.offs) { jobs.push({ f, k: fi + ':' + s, s }); had.add(f.pkey + ':' + s); } });
        // The models to scan for texture names, each as soon as the last of its chunks is in (left counts
        // them down); a chunk is let go once no model waits for it.
        const mine = new Set(jobs.map((j) => j.k)), waits = new Map(), uses = new Map(), here = [];
        for (const [fi, off, size] of m.meshes || []) {
          const x = { fi, off, size, ks: [], left: 0 };
          for (let s = Math.floor(off / chunk) * chunk; s < off + size; s += chunk) {
            const k = fi + ':' + s;
            x.ks.push(k);
            uses.set(k, (uses.get(k) || 0) + 1);
            if (mine.has(k)) { x.left++; if (waits.has(k)) waits.get(k).push(x); else waits.set(k, [x]); }
          }
          if (!x.left) here.push(x);
        }
        here.sort((a, b) => a.fi - b.fi || a.off - b.off); // neighbours share a chunk
        let next = 0, fetched = 0;
        // One more may be fetched: in the background never beside a read the game waits on; urgent, beside it, as
        // far as the line has room for both (finding 668).
        // Finding 1932: HOW MANY ARE UNDER WAY COUNTS, NOT WHICH LANE ASKS. On a slow line only lane 0 was allowed; when it had
        // run out of work and a model of another lane then named textures, nobody was, for good: this request never ended, and
        // everything in the background waits for it (hurry).
        let busy = 0;
        const may = () => busy < (room(chunk) || 1) && (urgent ? fg === 0 && !nearOut || !m.exact && room(chunk) > 0 : fg === 0 && !hurry && !nearOut);
        const one = async (j) => {
          while (!may()) await nap(25);
          busy++;
          try { await get(j); } catch (err) { if (!err || !err.yielded) throw err; j.again = true; } finally { busy--; }
          if (j.again) { j.again = false; return one(j); } // waits out the game's read, then this chunk again
          for (const x of waits.get(j.k) || []) if (!--x.left) await scan(x);
        };
        const get = async (j) => {
          const end = Math.min(j.s + chunk, j.f.size);
          const ckey = 'https://sfs.chunk/' + encodeURIComponent(j.f.pkey) + '/' + j.s;
          let buf;
          try {
            if (!uses.has(j.k) && await opfsHas(j.f.pkey, j.s, chunk)) return; // no model in it: only to be stored
            buf = await opfsGet(j.f.pkey, j.s, end, chunk);
            if (!buf) {
              buf = cacheDead ? undefined : await cacheRead(ckey);
              if (buf) await opfsAdopt(j.f.pkey, ckey, j.s, buf, chunk);
            }
            if (!buf) {
              const r = await chunkFetch(ckey, j.f.url, j.s, end, 2, 20000, { wanted: urgent && !m.exact && room(chunk) > 0 });
              buf = r.buf;
              if (!r.joined) {
                fetched++;
                if (!(await opfsPut(j.f.pkey, j.s, buf, chunk))) await cachePut(ckey, buf);
              }
            }
          } catch (err) {
            if (err && err.yielded) throw err;
            buf = undefined; /* the engine reads it itself on entry */
            lost.push(j.f.key + ':' + j.s); // the page may name it again
          }
          if (buf && uses.has(j.k)) keep.set(j.k, buf);
        };
        // Finding 660: A MODEL WHOSE CHUNK THIS REQUEST DID NOT FETCH IS SCANNED TOO. The page leaves out
        // a chunk it holds in memory (most of the boot's) or named before, and only the chunks fetched
        // here were in keep: every model in the others was skipped, its textures never named, and each
        // was a blocking read as it came into view (prod 2026-12: 10 new characters stepping off the
        // prison ship, tx_vine_01.dds). Those chunks are read back from this device's store, never
        // downloaded for this; one or two are held at a time, and each model is scanned once a page.
        const near = new Map();
        const held = async (fi, s) => {
          const k = fi + ':' + s;
          let b = keep.get(k) || near.get(k);
          if (b) return b;
          if (!urgent) while (fg > 0) await nap(25);
          const f = m.files[fi], ckey = 'https://sfs.chunk/' + encodeURIComponent(f.pkey) + '/' + s;
          const flying = pfFlight.get(ckey);
          if (flying) b = await flying.done;
          if (!b) b = await opfsGet(f.pkey, s, Math.min(s + chunk, f.size), chunk);
          if (!b && !cacheDead) b = await cacheRead(ckey);
          if (b) { near.set(k, b); if (near.size > 2) near.delete(near.keys().next().value); }
          return b;
        };
        const tex = new Set();
        const scan = async (x) => {
          const { fi, off, size } = x, sk = m.files[fi].pkey + '|' + off;
          let names = texScanned.get(sk);
          if (!names) {
            const bytes = new Uint8Array(size);
            try {
              for (const k of x.ks) {
                const s = +k.slice(k.indexOf(':') + 1), b = await held(fi, s);
                if (!b) {
                  names = [];
                  if (m.ahead) lost.push(m.files[fi].key + ':' + s); // OT3-1679: in the page's memory alone; its textures are not known
                  break;
                }
                const from = Math.max(off, s), to = Math.min(off + size, s + b.length);
                bytes.set(b.subarray(from - s, to - s), from - off);
              }
              if (!names) texScanned.set(sk, names = textureNames(bytes));
            } catch (err) { names = []; }
          }
          for (const k of x.ks) { const n = uses.get(k) - 1; uses.set(k, n); if (!n) keep.delete(k); }
          for (const t of names) {
            if (!urgent || !texDir) { tex.add(t); continue; }
            const hit = textureAt(t);
            if (!hit) continue;
            const f = texDir.srcs[hit[0]];
            for (let s = Math.floor(hit[1] / chunk) * chunk; s < hit[1] + hit[2]; s += chunk) {
              if (had.has(f.pkey + ':' + s)) continue;
              had.add(f.pkey + ':' + s);
              named.push(f.key + ':' + s);
              jobs.splice(next, 0, { f, s }); // next: the engine reads a model's textures with the model
            }
          }
        };
        const lane = async () => {
          for (;;) {
            while (next < jobs.length && !may()) await nap(25);
            if (next >= jobs.length) return;
            await one(jobs[next++]);
          }
        };
        const lanes = () => Promise.all(Array.from({ length: urgent ? LANES : 2 }, lane));
        if (urgent) hurry++;
        try {
          await Promise.all([lanes(), (async () => { for (const x of here) await scan(x); })()]);
          while (next < jobs.length) await lanes(); // textures found after a lane had run out of work
        } finally { if (urgent) hurry--; }
        postMessage({ prefetched: m.id, fetched, chunks: jobs.length, tex: [...tex], named, lost });
      }
      // Finding 2074: THE EXACT BYTES OF A PLACE FIRST, THE PIECES AROUND THEM AFTERWARDS. The middle one of the retail interiors needs 3 MB
      // in 90 places of the archives; its 50 pieces are 100 MB, half a minute at 25 Mbit/s with the picture standing still. The page
      // sends where the models of the place are (m.meshes: [file, offset, size]); their textures are found here, as they
      // arrive (textureAt). The bytes lie in this worker's memory (at most m.cap; the oldest go first), not in the store: that takes whole
      // pieces, which follow. THE RULE: a read the game waits for never stands behind what is only fetched ahead. While it waits, or
      // while exact bytes are under way, no other fetch begins, and those under way stop and go on later (parts).
      const RUN = 262144, GAP = 32768, NEAR_LANES = 16;
      const nearAt = new Map();  // pkey -> its runs by place: { f, at, end, buf, done, fl, begun, dead }
      const nearOld = [], nearLists = new Set();
      let nearHeld = 0, nearAir = 0, nearGoing = 0, nearParked = 0, nearBad = 0;
      // Finding 2165, ?nearcut=1: SIXTEEN BEGUN BEFORE THE LINE'S SPEED WAS KNOWN, AND IT IS A SLOW ONE. They share the line, so the
      // first came with the last, and past 20 s none came. Once the speed was measured twice (the first second of a line far
      // away says little) and what is under way needs CUT_MS and more at the speed of the last second, only the oldest half
      // a megabyte goes on; the others keep what they have and follow. On a line that is quicker nothing happens at all.
      const CUT_MS = 6000, NEAR_AIR = 524288, nearLive = new Set();
      let nearCuts = false, nearBlind = false, nearWait = 0;
      const nearFits = () => nearAir < NEAR_AIR || nearAir * slowness < 250;
      function nearCut() {
        nearBlind = false;
        let left = 0, kept = 0;
        for (const r of nearLive) left += r.end - r.at - (r.fl.cur ? r.fl.cur.part.got : 0);
        if (left * latest < CUT_MS) return;
        for (const r of nearLive) if (r.fl.asked || kept < NEAR_AIR) kept += r.end - r.at; else r.fl.cut = true;
      }
      // The last run that begins at or before pos.
      const nearIndex = (l, pos) => { let lo = 0, hi = l.length; while (lo < hi) { const c = (lo + hi) >> 1; if (l[c].at <= pos) lo = c + 1; else hi = c; } return lo - 1; };
      function nearFind(pkey, pos) { const l = nearAt.get(pkey), i = l ? nearIndex(l, pos) : -1; return i >= 0 && pos < l[i].end ? l[i] : undefined; }
      function nearDrop(r) {
        const l = nearAt.get(r.f.pkey), i = l ? l.indexOf(r) : -1;
        if (i >= 0) { l.splice(i, 1); nearHeld -= r.end - r.at; ctrl[16] = nearHeld; }
      }
      // A piece is on the device: what the game has entered a place with is let go (it has read it); what lies behind a door stays.
      function nearStored(pkey, start, end) {
        for (let i = nearOld.length - 1; i >= 0; i--) { const r = nearOld[i]; if (r.list.urgent && r.list.over && r.f.pkey === pkey && r.at >= start && r.end <= end) { nearOld.splice(i, 1); nearDrop(r); } }
      }
      // Is there room for n more bytes? The oldest that arrived make it, never those of a list under way.
      // Finding 2133: a place that is ENTERED takes the room of those that are only near. The towns of a strider's list held all of it with
      // runs that had not begun, and the one that was chosen came in pieces after all. First what has not begun, then what is here.
      function nearRoom(n, cap, soft, urgent) {
        const full = () => nearHeld + n > cap;
        if (urgent && full()) for (const o of [...nearLists].reverse()) if (!o.urgent) for (let i = o.q.length - 1; full() && i >= 0; i--) {
          const x = o.q[i];
          if (!x.begun && !x.list.urgent) { x.begun = true; nearDrop(x); x.ok(); }
        }
        for (let i = 0; !soft && nearHeld + n > cap && i < nearOld.length;) { if (nearOld[i].list.over || (urgent && !nearOld[i].list.urgent)) nearDrop(nearOld.splice(i, 1)[0]); else i++; }
        return !full();
      }
      // On this device, in the file store or, where there is none, in the Cache API.
      const isStored = async (f, s, chunk) => await opfsHas(f.pkey, s, chunk)
        || !(await opfsFile(f.pkey)) && !cacheDead && !!(await cacheMatch('https://sfs.chunk/' + encodeURIComponent(f.pkey) + '/' + s, false));
      async function nearFiles(m) {
        const urgent = !!m.urgent, chunk = m.chunk, q = [], stored = new Map(), scanned = new Set();
        const list = { urgent, over: false, flush: null, all: !m.loose, q };
        let open = 0, found = [], putting = Promise.resolve();
        nearOn = true; nearOut++; nearLists.add(list);
        if (urgent) nearUrgent++;
        const take = (r) => { open++; r.done.then(() => { open--; if (!r.buf) list.all = false; }); if (!r.begun) q.push(r); };
        // The runs of [file, offset, size] that are neither here nor on the device; neighbours are fetched together.
        const put = async (want) => {
          const key = (f, at) => f.pkey + ':' + Math.floor(at / chunk) * chunk;
          await Promise.all(want.flatMap(([f, off, size]) => {
            const all = [];
            for (let s = Math.floor(off / chunk) * chunk; s < off + size; s += chunk) {
              const k = key(f, s);
              if (stored.has(k)) continue;
              stored.set(k, false);
              all.push(Promise.race([isStored(f, s, chunk), nap(OPFS_MS)]).then((is) => { stored.set(k, !!is); }));
            }
            return all;
          }));
          // From here to the end in one go: another list may be doing the same.
          want.sort((a, b) => (a[0].pkey < b[0].pkey ? -1 : a[0].pkey > b[0].pkey ? 1 : a[1] - b[1]));
          const runs = [], mine = new Set();
          for (const [f, off, size] of want) {
            for (let a = off; a < off + size;) {
              const l = nearAt.get(f.pkey) || [], i = nearIndex(l, a), here = i >= 0 && a < l[i].end ? l[i] : null;
              let end = Math.min(off + size, (Math.floor(a / chunk) + 1) * chunk);
              if (stored.get(key(f, a))) { a = end; continue; }
              if (here) { if (!here.buf && !mine.has(here)) { mine.add(here); if (urgent) here.fl.wanted = true; take(here); } if (urgent) here.list = list; a = here.end; continue; }
              end = Math.min(end, a + RUN, l[i + 1] ? l[i + 1].at : end);
              const was = runs[runs.length - 1], same = was && was.f.pkey === f.pkey;
              if (same && a < was.end) { a = was.end; continue; }
              if (same && a <= was.end + GAP && end - was.at <= RUN && key(f, a) === key(f, was.at) && !(i >= 0 && l[i].at >= was.end)) was.end = end;
              else runs.push({ f, at: a, end });
              a = end;
            }
          }
          for (const r of runs) {
            const n = r.end - r.at;
            if (!nearRoom(n, m.cap, m.soft, urgent)) { list.all = false; continue; }
            let l = nearAt.get(r.f.pkey);
            if (!l) nearAt.set(r.f.pkey, l = []);
            r.list = list; r.fl = { near: 1, wanted: urgent }; r.done = new Promise((ok) => { r.ok = ok; });
            r.go = () => { if (!r.begun) { r.begun = true; fetchRun(r); } };
            l.splice(nearIndex(l, r.at) + 1, 0, r);
            nearHeld += n; ctrl[16] = nearHeld;
            take(r);
          }
        };
        const fetchRun = async (r) => {
          const n = r.end - r.at;
          nearAir += n; nearGoing++; nearLive.add(r);
          if (nearCuts && !slowness) nearBlind = true;
          for (let off = false; !off;) {
            try { r.buf = await rangeFetch(r.f.url, r.at, r.end, 2, 20000, r.fl); break; }
            catch (err) {
              if (!err || !err.yielded) break;
              nearAir -= n; nearGoing--; nearParked++; // it is not on the line while it waits: what is entered needs the room there too
              if (r.fl.cut) {
                nearLive.delete(r); nearWait++;
                while (nearBad < 3 && !r.fl.asked && !nearFits()) await nap(10);
                r.fl.cut = false; nearWait--; nearLive.add(r);
                off = nearBad >= 3; // the line died: the rule below is for the ones that wait here too
              }
              while (!off && !r.fl.wanted && (fg > 0 || nearUrgent)) await nap(10);
              nearAir += n; nearGoing++; nearParked--;
            }
          }
          nearAir -= n; nearGoing--; r.fl.part = null; nearLive.delete(r);
          if (r.buf) { nearBad = 0; nearOld.push(r); } else { nearBad++; nearDrop(r); } // without: the game reads it the old way
          r.ok();
          // Refused or cut off three times in a row: the rest of the place comes in pieces, as it always did.
          if (nearBad >= 3) for (const x of q.splice(0)) if (!x.begun) { x.begun = true; nearDrop(x); x.ok(); }
        };
        const cached = async (f, s, at, to) => {
          const b = cacheDead ? undefined : await cacheRead('https://sfs.chunk/' + encodeURIComponent(f.pkey) + '/' + s);
          return b && b.subarray(at - s, to - s);
        };
        // What the bytes of a model name.
        const scan = async (x) => {
          const f = m.files[x[0]], sk = f.pkey + '|' + x[1];
          let names = texScanned.get(sk);
          if (!names) {
            const bytes = new Uint8Array(x[2]);
            for (let at = x[1], end = x[1] + x[2]; at < end;) {
              const r = nearFind(f.pkey, at);
              if (r) await r.done;
              const s = Math.floor(at / chunk) * chunk, to = r ? Math.min(end, r.end) : Math.min(end, s + chunk);
              const b = r ? r.buf && r.buf.subarray(at - r.at, to - r.at) : (await opfsGetInTime(f.pkey, at, to, chunk) || await cached(f, s, at, to));
              if (!b) return;
              bytes.set(b, at - x[1]);
              at = to;
            }
            texScanned.set(sk, names = textureNames(bytes));
          }
          for (const t of names) {
            const hit = texDir && textureAt(t);
            if (!hit || scanned.has(hit[0] + ':' + hit[1])) continue;
            scanned.add(hit[0] + ':' + hit[1]);
            const f = texDir.srcs[hit[0]];
            if (hit[2] === f.size) list.all = false; else found.push([f, hit[1], hit[2]]); // a file of its own: its pieces are its exact bytes
          }
        };
        // A read of the game may come before the textures of the last models are in line.
        list.flush = () => {
          if (!found.length) return putting;
          const now = found; found = [];
          return (putting = putting.then(() => put(now)));
        };
        putting = put((m.meshes || []).concat(m.others || []).map(([fi, off, size]) => [m.files[fi], off, size]));
        try {
          await putting;
          let left = (m.meshes || []).length;
          for (const x of m.meshes || []) scan(x).catch(() => {}).then(() => { left--; });
          // Those that wait go first (nearParked): with new ones begun in their place there were more on the line after every read of the game.
          const may = () => (urgent || (fg === 0 && !nearUrgent && !nearParked)) && nearGoing < NEAR_LANES && !nearWait && nearFits();
          for (;;) {
            if (nearBlind && samples > 1) nearCut();
            if (found.length && !q.length) await list.flush();
            while (q.length && (q[0].begun || may())) q.shift().go();
            if (!q.length && !found.length && !left && !open) break;
            await nap(5);
          }
        } catch (err) { list.all = false; }
        list.over = true; nearLists.delete(list); nearOut--;
        if (urgent) nearUrgent--;
        postMessage({ nearIn: m.near, all: list.all, held: nearHeld });
      }
      // The game stands still for the byte at m.pos: the run it lies in, or nothing (then the page reads the piece). ctrl[15]: how far
      // into the answer it lies.
      async function nearAsk(m) {
        const gen = m.gen;
        Atomics.store(ctrl, 5, gen); // picked up
        let r = nearFind(m.pkey, m.pos);
        if (r ? !r.buf : !m.have) {
          wants(1);
          try {
            if (!r) { await Promise.race([Promise.all([...nearLists].map((l) => l.flush())), nap(OPFS_MS)]); r = nearFind(m.pkey, m.pos); }
            if (r && !r.buf) { onLine(true); r.fl.wanted = r.fl.asked = true; r.go(); await r.done; }
          } finally { wants(-1); }
        }
        if (gen <= Atomics.load(ctrl, 6)) return; // the page has gone on without it
        const b = r && r.buf;
        if (b) { data.set(b, 0); ctrl[15] = m.pos - r.at; }
        ctrl[1] = b ? b.length : 0;
        Atomics.store(ctrl, 0, gen);
      }
      // size: what a folder file was mounted with (a Blob mount sends none: it cannot be re-opened).
      async function readLocalChunk(id, start, end, size) {
        const h = handles.get(id);
        const read = async (f) => {
          // ANOTHER FILE UNDER THE SAME NAME (OT3-1813): being rewritten (empty or half there for a
          // while) or a new version, whose bytes are not where the archive directory the engine read
          // at boot says. An error, which nothing keeps: the page caches whatever a read returns.
          if (size !== undefined && f.size !== size) throw new Error('the file changed on disk: ' + f.size + ' bytes, was ' + size);
          const buf = await bytesOf(f.slice(start, end).stream());
          if (buf.byteLength !== end - start) throw new Error('local short read ' + buf.byteLength + '/' + (end - start));
          return buf;
        };
        const kept = files.get(id);
        if (kept) {
          // A cached File snapshot from FileSystemFileHandle.getFile() can go stale on Windows/Chrome
          // (NotReadableError or a short read). Drop the stale snapshot, re-open via the handle, and
          // retry once so reads do not fail permanently until a tab refresh (#268).
          try { return await read(kept); } catch (err) { if (!h) throw err; files.delete(id); }
        }
        const f = await h.getFile();
        const buf = await read(f);
        files.set(id, f); // only a snapshot that read well is kept
        return buf;
      }
      // One chunk of a hosted file for the game: from this device's store, a fetch already under way, or the network,
      // and kept for next time. wanted: the game stands still until it is here; without it the fetch gives way to
      // such a read (it throws err.yielded).
      async function readHosted(m, wanted, bite) {
        // Persistent chunk cache. The in-memory LRU dies with the page, so without this
        // every boot re-downloaded every byte the engine touched (~300MB measured). Keyed
        // by m.pkey — the ORIGINAL mount URL plus file size, so a renewed presigned URL
        // still hits, and a re-uploaded file of a new size misses. pkey is null for URLs
        // that should not persist (cross-origin or query-carrying, i.e. presigned S3).
        const ckey = m.pkey ? 'https://sfs.chunk/' + encodeURIComponent(m.pkey) + '/' + m.start : null;
        // OT3-648: the cell prefetch is fetching exactly this chunk: wanted at once (before any
        // await, so it cannot yield meanwhile), and its bytes are taken below (it stores them).
        const joined = ckey ? pfFlight.get(ckey) : undefined;
        if (joined) { if (bite) bite.join(joined); else if (wanted) joined.wanted = true; onLine(wanted); postMessage({ pfJoined: 1 }); }
        const t0 = Date.now();
        const fromPf = joined ? await joined.done : undefined;
        if (bite && !fromPf) bite.check(joined);
        const fromFile = fromPf ? undefined : ckey ? await opfsGetInTime(m.pkey, m.start, m.end, m.chunk) : undefined;
        const got = fromPf ? { buf: fromPf, net: false, file: true } : fromFile ? { buf: fromFile, net: false, file: true } : await readChunk(m.url, m.start, m.end, ckey, (m.budget || BUDGET_MS) - (Date.now() - t0), wanted, bite);
        // Not awaited: the caller reads buf, the store keeps its own reference, and nothing
        // mutates buf afterwards. A chunk from the network or the old
        // Cache API goes to the file store; the Cache API takes it only where that is off.
        if (ckey && !got.file) {
          const keep = got.net ? opfsPut(m.pkey, m.start, got.buf, m.chunk) : opfsAdopt(m.pkey, ckey, m.start, got.buf, m.chunk);
          keep.then((ok) => { if (!ok && got.net) return cachePut(ckey, got.buf); }).catch(() => {});
        }
        return got.buf;
      }
      // OT3-1124: A SOUND THE GAME PLAYS WHEN IT IS HERE (StreamFS.soon). The same read, with nobody standing still for
      // it: each chunk goes to the page's memory, one at a time, and the end says whether all came.
      async function readSoon(m) {
        let ok = true;
        for (const r of m.soon) {
          let buf;
          while (!buf && ok) {
            try { buf = await readHosted(r, false); }
            catch (err) { if (err && err.yielded) while (fg > 0 || nearOut) await nap(25); else ok = false; }
          }
          if (!buf) break;
          const copy = buf.slice(); // its own buffer, transferred; the store and a joined read keep the original
          postMessage({ soon: m.id, s: r.start, buf: copy }, [copy.buffer]);
        }
        postMessage({ soon: m.id, end: true, ok });
      }
      // How many reads the game stands still for, and since when: the page's waiting overlay reads both (OT3-482).
      // Meanwhile this worker counts in ctrl[7], so that the page can tell a slow line from a stopped worker (finding 1340).
      let beat = 0;
      const wants = (d) => {
        fg += d; lastFg = Date.now();
        if (d > 0) Atomics.add(ctrl, 7, 1);
        if (fg && !beat) beat = setInterval(() => Atomics.add(ctrl, 7, 1), 500);
        else if (!fg && beat) { clearInterval(beat); beat = 0; }
        if (d > 0 && fg === 1) Atomics.store(ctrl, 3, Date.now() - pageT0 + 1);
        Atomics.store(ctrl, 2, fg);
        if (!fg) Atomics.store(ctrl, 3, 0);
      };
      // OT3-2209: A HOSTED READ THE GAME WAITS ON, into a buffer of its own (m.own): the page takes the bytes it asked
      // for as soon as they are in and goes on; the rest follows. The buffer's head: [0] 0 coming, 1 whole, 2 failed
      // (the last write: after it the buffer is the page's again); [1]..[2] what came first, from the needed byte on;
      // 0..[3] what came from the chunk's start; [5] picked up. A BYTE INSIDE THOSE BOUNDS NEVER CHANGES: the page may be
      // copying it. If the whole chunk turns out different there (the file was replaced), the read fails.
      // The page says got (it has what it wanted), again (it waits again) or drop (it reads the chunk the old way).
      const gameReads = new Map(); // gen -> read
      async function gameRead(m) {
        const n = m.end - m.start, hd = new Int32Array(m.own, 0, 8), out = new Uint8Array(m.own, 32, n);
        let waits = true, over = false, fl = null, was = false, tag = null, mixed = false;
        const yielded = () => { const y = new Error('yielded to a game read'); y.yielded = true; return y; };
        const on = (at, buf, got, from) => {
          if (over || mixed || !from) return; // no version to see: these come with the whole
          if (tag && from !== tag) { mixed = true; return; }
          tag = from;
          const rel = at - m.start, k = rel ? 2 : 3;
          if (rel && !hd[1]) { Atomics.store(hd, 2, rel); Atomics.store(hd, 1, rel); }
          if (rel && hd[1] !== rel) return; // another first byte: these come with the whole
          const have = hd[k] - rel;
          if (got > have) { out.set(buf.subarray(have, got), rel + have); Atomics.store(hd, k, rel + got); }
        };
        const take = (f) => { fl = f; was = !!f.wanted; f.wanted = waits || was; return f; };
        const read = {
          fetch: () => take({ strict: true, dead: over, need: waits ? m.need : m.start, on }),
          // A fetch under way for somebody else: it does not give way while the game waits, and is what it was after.
          join(f) { take(f).on = on; if (f.cur && f.cur.part.got) { f.told = true; on(f.cur.at, f.cur.part.buf, f.cur.part.got, f.cur.part.tag); } },
          check(joined) { if (over) throw new Error('dropped'); if (joined && !waits) throw yielded(); },
          pick() { Atomics.store(hd, 5, 1); },
          set(w) { if (w === waits) return; waits = w; wants(w ? 1 : -1); if (fl) fl.wanted = w || was; },
          drop() { over = true; read.set(false); if (fl && fl.strict) { fl.dead = true; if (fl.ac) fl.ac.abort(); } },
        };
        gameReads.set(m.gen, read);
        read.pick();
        wants(1);
        let end = 2;
        try {
          let buf;
          while (!buf) {
            try { buf = await readHosted(m, waits, read); }
            // Somebody else's fetch, let go by the game and given up for another read: after that one, again.
            catch (err) { if (!err || !err.yielded || over) throw err; while (!waits && !over && (fg > 0 || nearOut)) await nap(25); }
          }
          const a = hd[1], b = hd[2], c = hd[3];
          let same = !over && !mixed && buf.length === n;
          for (let i = 0; same && i < c; i++) same = out[i] === buf[i];
          for (let i = Math.max(a, c); same && i < b; i++) same = out[i] === buf[i];
          if (same) { // the rest of it
            if (!a) out.set(buf.subarray(c), c);
            else { if (c < a) out.set(buf.subarray(c, a), c); if (Math.max(b, c) < n) out.set(buf.subarray(Math.max(b, c)), Math.max(b, c)); }
          }
          if (same) end = 1;
        } catch (err) { /* the page reads the chunk the old way, and that read says why */ }
        over = true;
        gameReads.delete(m.gen);
        read.set(false);
        Atomics.store(hd, 0, end);
        postMessage({ bite: m.gen });
      }
      // Finding 1765: A PAGE THAT STANDS STILL FOR GOOD SAID NOTHING: what it could say needs the page. This worker goes on,
      // so it posts one line to the server's log when a page somebody looks at has finished no frame for 15 s, once in the
      // page's life. The page counts its frames in ctrl[8] and its own seconds in ctrl[10]; ctrl[9]: 0 nothing to
      // watch, 1 the page is visible, 2 and has the focus; ctrl[11]: cells entered. page=held: it does nothing at all;
      // page=alive: only the pictures have stopped (said for a page with the focus alone: a browser may stop
      // drawing a window that lies behind another).
      function still(m) {
        let frames = -1, beats = 0, n = 0, at = Date.now();
        // Finding 1980: the longest time this worker's own clock stood, in ctrl[14] (the page takes it, stood()): a stop of the
        // page during which it stood as well was the computer or the whole browser, not the game.
        if (ctrl.length > 14) { let was = Date.now(); setInterval(() => { const now = Date.now(), gap = now - was; was = now; if (gap > Atomics.load(ctrl, 14)) Atomics.store(ctrl, 14, gap); }, 250); }
        const id = setInterval(() => {
          const now = Date.now(), slept = now - at > 5000, f = Atomics.load(ctrl, 8), on = Atomics.load(ctrl, 9);
          at = now;
          if (slept || !on || f !== frames) { frames = f; beats = Atomics.load(ctrl, 10); n = 0; return; }
          if (++n < 15) return;
          const held = Atomics.load(ctrl, 10) - beats < 4, oldest = Atomics.load(ctrl, 3);
          if (!held && on < 2) return;
          clearInterval(id);
          fetch(m.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session: m.session, lines: [
            '[freeze] warn: nothing drawn for ' + n + ' s page=' + (held ? 'held' : 'alive')
            + ' read=' + (fg > 0 && oldest ? Math.round((now - pageT0 + 1 - oldest) / 1000) + 's' : 0) + ' retries=' + Atomics.load(ctrl, 4)
            + ' frames=' + f + ' cells=' + Atomics.load(ctrl, 11) + m.tail] }) }).catch(() => {});
        }, 1000);
      }
      // Finding 1663: a part of a piece, from this device's store or not at all (0 bytes: the page reads the piece). One
      // that is being fetched is not here, and must not give way to this: the page's next read joins it.
      async function readPart(m) {
        const gen = m.gen;
        Atomics.store(ctrl, 5, gen); // picked up
        let buf;
        if (!pfFlight.has('https://sfs.chunk/' + encodeURIComponent(m.pkey) + '/' + Math.floor(m.start / m.chunk) * m.chunk)) {
          wants(1);
          try { buf = await opfsGetInTime(m.pkey, m.start, m.end, m.chunk); } finally { wants(-1); }
        }
        if (gen > Atomics.load(ctrl, 6)) {
          if (buf) data.set(buf, 0);
          ctrl[1] = buf ? buf.length : 0;
          Atomics.store(ctrl, 0, gen);
        }
      }
      onmessage = async (e) => {
        const m = e.data;
        if (m.bite) {
          const r = gameReads.get(m.bite);
          if (r && m.drop) r.drop();
          else if (r) { r.pick(); r.set(!!m.again); }
          return;
        }
        if (m.own) { gameRead(m); return; }
        if (m.part) { readPart(m); return; }
        if (m.prefetch) { prefetchFiles(m); return; }
        if (m.near) { nearFiles(m); return; }
        if (m.ask) { nearAsk(m); return; }
        if (m.soon) { readSoon(m); return; }
        if (m.texDir) {
          const { srcs, names, where } = m.texDir;
          texDir = { srcs, at: new Map(names.split('|').map((n, i) => [n, where.subarray(i * 3, i * 3 + 3)])) };
          return;
        }
        if (m.texUrl) { if (texDir) for (const f of texDir.srcs) if (f.pkey === m.texUrl[0]) f.url = m.texUrl[1]; return; }
        if (m.preload) { preload(m.preload, m.chunk, m.id); return; }
        if (m.still) { still(m.still); return; }
        if (m.init) { ctrl = new Int32Array(m.ctrl); calm = !!m.calm; nearCuts = !!m.nearCuts; Atomics.add(ctrl, 7, 1); data = new Uint8Array(m.data); pageT0 = m.t0; askSpare(); return; }
        if (m.warm) { warm(m.warm, m.chunk, m.budget, m.share); return; }
        if (m.dropOld) { dropOld(m.keys).then((bytes) => postMessage({ gave: m.dropOld, bytes })); return; }
        if (m.giveRoom) { giveRoom(m.bytes, m.chunk).then((bytes) => postMessage({ gave: m.giveRoom, bytes })); return; }
        if (m.room) { roomIs(m.room); return; }
        if (m.inPlay) { flushEach = false; return; }
        if (m.left !== undefined) { opfsLeave(m.left); return; }
        if (m.mountLocal) { handles.set(m.mountLocal.id, m.mountLocal.handle); return; }
        // A Blob (BSA from the Cache API) reads exactly like a File (slice + stream), so it
        // goes straight into the files map and the m.id read path below slices it locally.
        if (m.mountBlob) { files.set(m.mountBlob.id, m.mountBlob.blob); return; }
        // m: {url|id, start, end, gen}
        // OT3-683: picked up. The page reads this to tell a worker that never got to the read (a
        // dead worker, a blocked event loop) from one still working on it (see fetchChunkSync).
        Atomics.store(ctrl, 5, m.gen);
        wants(1); // the game is waiting on this: the warm-up stands aside
        // OT3-482: the page (a different thread: this one blocks the engine's) shows a waiting overlay from
        // this: ctrl[2] = reads in flight, ctrl[3] = when the oldest began (ms after the page's t0, + 1).
        try {
          const buf = m.id !== undefined ? await readLocalChunk(m.id, m.start, m.end, m.size) : await readHosted(m, true);
          // A read the page gave up on (ctrl[6]: it timed out, or read the bytes itself) writes
          // nothing: the shared buffer may already hold a newer read's bytes.
          if (m.gen > Atomics.load(ctrl, 6)) {
            data.set(buf.subarray(0, Math.min(buf.length, data.length)), 0);
            ctrl[1] = buf.length;         // bytes delivered
            Atomics.store(ctrl, 0, m.gen);  // completion flag = generation
            Atomics.notify(ctrl, 0);
          }
          // SEQUENTIAL PREFETCH (backlog 389): the main thread says this miss followed the
          // previous chunk of the same file (m.next = the chunk after it), which is what a
          // first TR boot looks like -- ~500 serial range requests, each a full round trip
          // of main-thread stall. Pull the next chunk into the persistent cache now, off the
          // critical path, so the next miss is a Cache API hit. One outstanding at a time,
          // and only for persistable (same-origin, unsigned) URLs: the cache key is the
          // same formula the read path uses, so nothing else changes.
          // Finding 667: the store is the FILE store first. Looking in the Cache API only, this fetched
          // every piece that was on the device again, and the read of it waited for that.
          if (m.next && m.pkey && !ahead) {
            ahead = true;
            const { start, end } = m.next, nkey = 'https://sfs.chunk/' + encodeURIComponent(m.pkey) + '/' + start;
            (async () => {
              try {
                // Both looks have a deadline; a store too slow to say is left alone.
                if (await Promise.race([opfsHas(m.pkey, start, m.chunk), nap(OPFS_MS)]) !== false) return;
                if (await cacheMatch(nkey, false)) return;
                // In flight for all to see: the game's read of this chunk joins it.
                const r = await chunkFetch(nkey, m.url, start, end, 2, 20000, {});
                if (!r.joined && !(await opfsPut(m.pkey, start, r.buf, m.chunk))) await cachePut(nkey, r.buf);
              } catch (e) { /* best effort: the read path fetches it itself */ }
              finally { ahead = false; }
            })();
          }
        } catch (err) {
          // WHY, for the page's error line: ASCII in the shared buffer, its length as -1 - n.
          const why = String(err && err.message || err).replace(/[^\x20-\x7e]/g, '?').slice(0, 400);
          if (m.gen > Atomics.load(ctrl, 6)) {
            for (let k = 0; k < why.length; k++) data[k] = why.charCodeAt(k);
            ctrl[1] = -1 - why.length;
            Atomics.store(ctrl, 0, m.gen);
            Atomics.notify(ctrl, 0);
          }
        } finally { wants(-1); }
      };`;
  }

  let generation = 0;
  // OT3-2209: A HOSTED CHUNK THE GAME HAS THE NEEDED BYTES OF WHILE THE REST ARRIVES (gameRead in the worker writes it).
  // S.slots: BITES buffers at most, used again and again: {key (null: free), gen, hd, buf}; into the LRU once whole.
  // With both in use, for a walk through a file and for a file of another origin (no version to see) the whole chunk is
  // waited for, as it always was; so it is when a bite fails, and for a minute after three in a row. ?bites=0: always.
  const BITES = /[?&]bites=0\b/.test(_q) ? 0 : 2, BITE_MS = 45000;
  function openSlot(cacheKey, gen, n) {
    let s = S.slots.find((x) => !x.key && Atomics.load(x.hd, 0));
    if (!s) {
      if (S.slots.length >= BITES) return null;
      try { s = { raw: new SharedArrayBuffer(32 + CHUNK) }; } catch (e) { return null; }
      s.hd = new Int32Array(s.raw, 0, 8);
      S.slots.push(s);
    }
    for (let i = 0; i < 8; i++) Atomics.store(s.hd, i, 0);
    s.buf = new Uint8Array(s.raw, 32, n); s.key = cacheKey; s.gen = gen; s.up = false;
    return s;
  }
  const slotHas = (s, lo, hi) => {
    const from = Atomics.load(s.hd, 1);
    return hi <= Atomics.load(s.hd, 3) || (from > 0 && lo >= from && hi <= Atomics.load(s.hd, 2));
  };
  function keepChunk(cacheKey, chunk) { hold(cacheKey, chunk); evict(); }
  function biteFailed(s) {
    s.key = null;
    ST.biteFail = (ST.biteFail || 0) + 1;
    if (++S.biteBad >= 3) { S.biteBad = 0; S.biteOff = performance.now() + 60000; }
  }
  // The finished ones, in memory of their own: only that can be handed back at once (release(), finding 1210).
  function slotsDone() {
    for (const s of S.slots) {
      const st = s.key ? Atomics.load(s.hd, 0) : 0;
      if (st === 2) biteFailed(s);
      if (st !== 1) continue;
      const b = new Uint8Array(s.buf.length); b.set(s.buf);
      keepChunk(s.key, b);
      s.key = null; S.biteBad = 0;
    }
  }
  // Finding 1340: THE WORKER PICKED THE READ UP AND THEN STOPPED. It counts in ctrl[7] twice a second while the game
  // waits, however slow the line is; a count that stands still for ACK_MS is a worker that gets nothing done, and the
  // page helps itself, as for one that never picked the read up. Measured from the start of this wait: between reads
  // nobody counts.
  let beatWas = 0, beatAt = 0;
  function workerStopped(t0) {
    const n = Atomics.load(S.ctrl, 7), t = performance.now();
    if (n !== beatWas || beatAt < t0) { beatWas = n; beatAt = t; }
    return t - beatAt > ACK_MS;
  }
  // Finding 1343: THE WORKER MAY NEVER COME UP. It counts once in ctrl[7] when it does. One that has not after START_TICKS
  // half seconds in which the page was free (a blocked page may be what holds it up), or that reports an error before, is
  // ended and made once more; the second gets what the first was told. That one is never ended: if it is only slow it is
  // used from the moment it is up. Until then the page reads by itself, after one wait of ACK_MS (S.noWorker).
  const START_TICKS = 10;
  const isUp = () => Atomics.load(S.ctrl, 7) > 0;
  // Never up (finding 1343), or found stopped by a read (finding 1514) and not counting since: nobody waits for what it brings. A voice
  // or a body was "on its way" for the rest of the session (finding 1547).
  const isGone = () => S.gaveUp && !isUp() || S.stoppedAt !== null && Atomics.load(S.ctrl, 7) === S.stoppedAt;
  function tell(m) {
    // A read is not told again: the page has helped itself by then.
    if (S.told && m.gen === undefined && m.bite === undefined) { if (isUp()) S.told = null; else S.told.push(m); }
    S.worker.postMessage(m);
  }
  // Finding 1340: the worker may not ask the browser itself. No answer or none to be had: no limit is known.
  const room = () => { const st = navigator.storage, say = (v) => tell({ room: { quota: (v && v.quota) || 0, usage: (v && v.usage) || 0 } });
    try { st.estimate().then(say, () => say(null)); } catch (e) { say(null); } };
  const fromWorker = (e) => { if (e.data && e.data.askRoom) { room(); return; } if (e.data && e.data.bite) { slotsDone(); return; } if (e.data && e.data.nearIn) { const p = S.preloads.get(e.data.nearIn); if (p) p(e.data); return; } if (e.data && e.data.gave) { const p = S.preloads.get(e.data.gave); if (p) p(e.data); return; } if (e.data && e.data.prefetched !== undefined) { const p = S.preloads.get(e.data.prefetched); if (p) p(e.data); return; } if (e.data && (e.data.preload !== undefined || e.data.soon !== undefined)) { const p = S.preloads.get(e.data.preload || e.data.soon); if (p) p(e.data); return; } if (e.data && e.data.pfJoined) { ST.pfJoined = (ST.pfJoined || 0) + 1; return; } if (e.data && e.data.full) ST.full = 1; if (e.data && e.data.cacheSlow) ST.cacheSlow = 1; if (e.data && e.data.opfsSlow) ST.opfsSlow = 1; if (e.data && e.data.store && ST.store !== 'file') ST.store = e.data.store; if (e.data && e.data.warmed !== undefined) { ST.warmed = (ST.warmed || 0) + e.data.warmed; if (e.data.done) { ST.warmDone = true; if (e.data.err) ST.warmErr = e.data.err; } } };
  // [0] done gen, [1] bytes, [2] reads in flight, [3] oldest start, [4] failed attempts,
  // [5] last read gen the worker picked up, [6] last gen the page gave up on (OT3-683),
  // [7] the worker's count: it is up, and busy (findings 1340, 1343),
  // [8] frames, [9] is somebody looking, [10] the page's seconds, [11] cells entered (finding 1765),
  // [12] reads that asked the network (finding 1769), [13] stored pieces not confirmed yet (finding 1543), [14] how long the worker's clock stood (finding 1980), [15] nearAsk,
  // [16] the exact bytes the worker holds or has made room for
  function startWorker() {
    const ctrlBuf = new SharedArrayBuffer(128), dataBuf = new SharedArrayBuffer(CHUNK);
    S.ctrl = new Int32Array(ctrlBuf);
    S.data = new Uint8Array(dataBuf);
    const w = S.worker = new Worker(URL.createObjectURL(new Blob([workerSource()], { type: 'text/javascript' })));
    ST.workerStarts = (ST.workerStarts || 0) + 1;
    w.postMessage({ init: 1, ctrl: ctrlBuf, data: dataBuf, t0: S.t0, calm: /[?&]storewait=1\b/.test(_q) && !/[?&]storeflush=1\b/.test(_q), nearCuts: /[?&]nearcut=1\b/.test(_q) }); // findings 1342, 2165
    let ticks = 0, failed = false;
    w.onmessage = fromWorker;
    // OT3-683: a worker that died says why (the stall's next report carries it).
    w.onerror = (e) => { ST.workerErr = String((e && e.message) || 'error').slice(0, 200); failed = true; };
    w.onmessageerror = () => { ST.workerErr = 'messageerror'; };
    const look = () => {
      if (isUp()) { S.told = null; return; }
      if (++ticks < START_TICKS && !failed) { setTimeout(look, 500); return; }
      if (!ST.workerErr) ST.workerErr = 'never up';
      if (S.told) {
        const told = S.told;
        S.told = null;
        w.terminate();
        S.slots = []; S.biteBad = 0; S.biteOff = 0; // they wait for the first one's word
        startWorker();
        for (const m of told) S.worker.postMessage(m);
        return;
      }
      // Nobody waits any longer for what only a worker brings.
      S.noWorker = S.gaveUp = true;
      for (const end of [...S.bootWaits]) end(null);
    };
    setTimeout(look, 500);
  }
  // Blocks until lo..hi of the slot's chunk are here. The chunk, or null: read it the old way.
  function biteSync(s, lo, hi, t0) {
    for (;;) {
      const st = Atomics.load(s.hd, 0);
      if (st === 1) { const key = s.key; slotsDone(); return S.cache.get(key) || null; }
      if (st === 2) { biteFailed(s); return null; }
      if (slotHas(s, lo, hi)) {
        tell({ bite: s.gen });
        ST.bites = (ST.bites || 0) + 1;
        return s.buf;
      }
      const t = performance.now() - t0, stopped = workerStopped(t0);
      if (t > BITE_MS || stopped || (t > ACK_MS && !Atomics.load(s.hd, 5))) {
        s.up = Atomics.load(s.hd, 5) === 1;
        if (stopped) Atomics.store(s.hd, 5, 0); // the old way does not wait another 4 s for the same worker
        tell({ bite: s.gen, drop: 1 });
        biteFailed(s);
        return null;
      }
    }
  }
  // src: {url} for a range-fetched URL, or {id} for a local file handle. cacheKey uniquely
  // identifies the (source, offset) chunk across both modes.
  function fetchChunkSync(src, cacheKey, start, end, size, pos, len) {
    if (S.rec) { S.rec.add(cacheKey); if (S.recAt) S.recAt.add(src.key + '@' + pos); }
    if (S.slots.length) slotsDone();
    const hit = S.cache.get(cacheKey);
    if (hit) {
      S.cache.delete(cacheKey); S.cache.set(cacheKey, hit); // move-to-end (most-recently-used)
      ST.hits++;
      return hit;
    }
    const lo = pos - start, hi = Math.min(lo + len, end - start);
    // Finding 1514: a worker that was found stopped is not waited for again (4 s for every piece) until it counts again.
    if (S.stoppedAt !== null && Atomics.load(S.ctrl, 7) !== S.stoppedAt) S.stoppedAt = null;
    const direct = !!src.url && (S.stoppedAt !== null || S.noWorker && !isUp()); // finding 1343
    let slot = S.slots.find((s) => s.key === cacheKey);
    if (slot && slotHas(slot, lo, hi)) { ST.hits++; return slot.buf; } // copied by readSync before anything else runs
    if (slot && direct) { tell({ bite: slot.gen, drop: 1 }); biteFailed(slot); slot = undefined; } // OT3-2405: nearSync has just found the worker stopped: not another 4 s for it
    const t0 = performance.now(), again = !!slot;
    ST.reading = cacheKey; // until it is here: a page stopped in a read says in which (wasm-build/stall-evidence.mjs)
    // Backlog 389: a miss right after the previous chunk of the same file is a sequential
    // walk; tell the worker which chunk comes next so it can prefetch it (URL sources only).
    const seq = S.lastMiss && S.lastMiss.key === cacheKey.slice(0, cacheKey.lastIndexOf(':')) && S.lastMiss.end === start;
    S.lastMiss = { key: cacheKey.slice(0, cacheKey.lastIndexOf(':')), end };
    const next = seq && src.url && end - start === CHUNK && end < size ? { start: end, end: Math.min(end + CHUNK, size) } : null;
    if (again) { Atomics.store(slot.hd, 5, 0); tell({ bite: slot.gen, again: 1 }); }
    else if (!direct && BITES && len > 0 && !seq && src.pkey && src.url.startsWith(location.origin + '/') && t0 >= S.biteOff && (slot = openSlot(cacheKey, ++generation, end - start))) {
      tell({ url: src.url, pkey: src.pkey, start, end, gen: slot.gen, chunk: CHUNK, own: slot.raw, need: pos });
    }
    let chunk = null, picked = false;
    if (slot) { chunk = biteSync(slot, lo, hi, t0); picked = slot.up; }
    const gen = chunk ? 0 : ++generation;
    // The worker's time to pick this one up runs from now, unless it did not pick the bite up either.
    const asked = slot && !chunk && Atomics.load(slot.hd, 5) ? performance.now() : t0;
    if (!chunk && !direct) tell(Object.assign({ start, end, gen, next, chunk: CHUNK }, src,
      slot ? { budget: Math.max(12000, Math.min(48000, 58000 - (performance.now() - t0))) } : null)); // the 70 s below are for both
    // Spin until the worker signals completion. The worker thread runs independently, so
    // this terminates; local reads complete in ~1-5ms. (Atomics.wait is disallowed on
    // the main thread, so poll.)
    //
    // NB this BLOCKS the main thread for the whole worker round-trip. For a local file handle
    // that is a disk read; for an HTTP source it is a network round-trip, so a miss here stalls
    // the frame. ST.stallMs is what makes that cost visible (window.__streamfsStats) — an
    // eviction-thrashing working set shows up as misses climbing without bytes growing.
    let own = null;
    while (!chunk && Atomics.load(S.ctrl, 0) !== gen) {
      if (direct) { ST.pageReads = (ST.pageReads || 0) + 1; own = pageRead(src.url, start, end, t0); break; }
      // Above the worker's whole budget (a prefetch wait, 3 s, a cache read, 3 s, its own fetch,
      // 48 s, plus the backoff between attempts, ~6 s): a slow network fails as "read failed" with
      // the reason, never as a bare timeout here.
      // so a read that is still being retried is never abandoned here first.
      if (performance.now() - t0 > 70000) {
        Atomics.store(S.ctrl, 6, gen); // given up: the worker must not write it into the buffer later
        throw new Error('streamfs: read timeout ' + cacheKey + '@' + start);
      }
      // OT3-683: THE WORKER NEVER PICKED THE READ UP. It acks every read (ctrl[5]) before its
      // first await, so a read still unacked after ACK_MS is not a slow network: the worker is
      // dead or its event loop is blocked, and spinning here for 70 s only freezes the game
      // (s590, sweep 6: two reads of 70 s each in one boot, the join lost). A URL source is read
      // here instead, by a synchronous range request; a local file has no other way in and waits.
      const stopped = src.url && workerStopped(t0);
      if (stopped || (src.url && Atomics.load(S.ctrl, 5) < gen && performance.now() - asked > ACK_MS)) {
        Atomics.store(S.ctrl, 6, gen);
        if (stopped && (picked || Atomics.load(S.ctrl, 5) >= gen)) ST.stopped = (ST.stopped || 0) + 1;
        else ST.unacked = (ST.unacked || 0) + 1;
        ST.lastUnacked = cacheKey.slice(cacheKey.lastIndexOf('/') + 1) + ' at ' + Math.round((Date.now() - S.t0) / 1000) + 's';
        if (!isUp()) S.noWorker = true; else S.stoppedAt = Atomics.load(S.ctrl, 7);
        own = syncRange(src.url, start, end);
        break;
      }
    }
    const waited = performance.now() - t0;
    ST.reading = null;
    ST.misses++; ST.stallMs += waited;
    noteWait(waited, cacheKey, pos, own);
    // WHICH FILE THE GAME WAITED ON (telemetry sfsSlow): a read over 50 ms went to the network,
    // not the persistent store, and the file says whether the warm-up should have had it.
    // NAMED OR NOT (telemetry sfsSlowPf=named/unnamed): had the cell prefetch already asked for this
    // chunk? Named and still slow = the prefetch was too late or too slow; unnamed = it never knew
    // the file (prod 2026-10-23: 26 of 50 hitch windows waited 300 ms+ on streamed files).
    const named = S.pfSeen.has(cacheKey);
    if (waited > 50) {
      ST.slow = (ST.slow || 0) + 1; const fk = cacheKey.slice(0, cacheKey.lastIndexOf(':')).split('/').pop(); (ST.slowBy || (ST.slowBy = {}))[fk] = (ST.slowBy[fk] || 0) + 1;
      if (named) ST.slowPf = (ST.slowPf || 0) + 1; else ST.slowNoPf = (ST.slowNoPf || 0) + 1;
    }
    // EACH READ THE PLAYER FELT, by name (index.html ships it). The 5 s telemetry keeps only the top
    // two files per session, which cannot say what a hitch mid-game was waiting on (prod 2026-10-21:
    // 0.5-0.9 s single misses with the archives already warmed).
    if (waited > 300 && typeof window !== 'undefined' && typeof window.__omwSlowRead === 'function') {
      try { window.__omwSlowRead(decodeURIComponent(cacheKey.slice(0, cacheKey.lastIndexOf(':')).split('/').pop()).replace(/\?.*$/, '').replace(/[.][0-9a-z]{10}(?=[.]bsa$)/, ''), start, Math.round(waited), named, pos); } catch (e) {}
    }
    if (own) chunk = own;
    else if (!chunk) {
      const n = S.ctrl[1];
      if (n < 0) throw new Error('streamfs: read failed ' + cacheKey + '@' + start + ' after ' + Math.round(waited) + 'ms: '
        + String.fromCharCode.apply(null, S.data.subarray(0, -1 - n)));
      chunk = new Uint8Array(n);
      chunk.set(S.data.subarray(0, n));
    }
    const n = chunk.length;
    missLog.push([Math.round(t0 * 10) / 10, Math.round(waited * 10) / 10, cacheKey.slice(0, cacheKey.lastIndexOf(':')), start, n, named ? 1 : 0, pos === undefined ? start : pos]);
    if (missLog.length > MISS_LOG) missLog.splice(0, missLog.length - MISS_LOG);
    if (!slot || chunk !== slot.buf) keepChunk(cacheKey, chunk); // a bite's when it is whole (slotsDone)
    if (!again) ST.bytes += n;
    return chunk;
  }

  // Finding 1769: WHAT THE GAME STOOD STILL FOR, HOW LONG AND WHEN. S.waited: every read, by part of the page's life and kind of
  // file (waits). S.stops: all reads of one frame are one stop; those of STOP_MS and more since stops() was last asked,
  // the longest STOPS_NAMED by name. A file of the player's own disk is only ever 'own'.
  const STOP_MS = 300, STOPS_NAMED = 3;
  const KINDS = [['archive', /\.bsa$/i], ['content', /\.(esm|esp|omwaddon|omwgame)$/i], ['sound', /\.(wav|mp3|ogg|flac)$/i], ['video', /\.(bik|webm|mp4)$/i]];
  function noteWait(ms, cacheKey, pos, byPage) {
    const asked = Atomics.load(S.ctrl, 12), net = !!byPage || asked !== S.netAsked;
    S.netAsked = asked;
    const key = cacheKey.slice(0, cacheKey.lastIndexOf(':')), path = (S.paths.get(key) || [''])[0], hit = KINDS.find((k) => k[1].test(path));
    const boot = (typeof window !== 'undefined' && window.__omwBoot) || {};
    const part = boot.released !== undefined ? 'play' : boot.firstFrame !== undefined ? 'screen' : 'start';
    const w = S.waited[part] || (S.waited[part] = {}), sum = w[hit ? hit[0] : 'other'] || (w[hit ? hit[0] : 'other'] = [0, 0]);
    sum[0]++; sum[1] += ms;
    if (net) { const line = w.net || (w.net = [0, 0]); line[0]++; line[1] += ms; }
    if (S.each && S.each.push([path, pos, ms, net]) > 4096) sumWaits();
    if (S.stop && S.stop.frame !== S.ctrl[8]) stopOver();
    const s = S.stop || (S.stop = { frame: S.ctrl[8], n: 0, ms: 0, most: -1 });
    s.n++; s.ms += ms;
    if (ms > s.most) { s.most = ms; s.key = key; s.pos = pos; s.named = S.pfSeen.has(cacheKey) ? 1 : 0; s.from = net ? 'net' : 'dev'; }
    if (!s.when && s.ms >= STOP_MS) {
      const now = performance.now(), cell = window.__omwCellAt, up = boot.released === undefined ? 0 : now - boot.released, since = cell > boot.released ? now - cell : up;
      s.when = up < 120000 ? 'start' + Math.round(up / 1000) : (since <= 10000 ? 'cell' : 'place') + Math.round(since / 1000);
    }
  }
  // OT3-2210: EVERY WAIT, however short, by kind of file (waited()): the slow-read log ends after 30 lines a page and names none under
  // 300 ms, stops() names three a window. S.each: [path, byte, ms, over the line], from the first time waited() was asked, so nothing
  // is kept in single player. What lies in an archive counts as what it is, by the directory a prefetch has read; else 'archive'.
  const WAITED = [['voice', /(^|\/)sound\/vo\//i], ['music', /(^|\/)music\//i], ['sound', KINDS[2][1]], ['tex', /\.(dds|tga|bmp|png|jpe?g)$/i],
    ['mesh', /\.(nif|kf|osgt|osg|dae)$/i], ['video', KINDS[3][1]], ['content', KINDS[1][1]], ['archive', KINDS[0][1]]];
  function sumWaits() {
    const add = (kind, ms) => { const k = S.sums[kind] || (S.sums[kind] = [0, 0]); k[0]++; k[1] += ms; };
    const kindOf = (path) => (WAITED.find((k) => k[1].test(path)) || ['other'])[0], inside = new Map();
    for (const w of S.each) {
      if (w[3]) add('net', w[2]);
      if (w[1] >= 0 && bsaDirs.get(w[0])) (inside.get(w[0]) || inside.set(w[0], []).get(w[0])).push(w);
      else add(kindOf(w[0]), w[2]);
    }
    S.each = [];
    // One walk through an archive's directory (20,000 files), however many waits.
    for (const [path, l] of inside) {
      l.sort((a, b) => a[1] - b[1]);
      const names = [];
      for (const [file, e] of bsaDirs.get(path)) {
        let i = 0, hi = l.length;
        while (i < hi) { const m = (i + hi) >> 1; if (l[m][1] < e[0]) i = m + 1; else hi = m; }
        for (; i < l.length && l[i][1] < e[0] + e[1]; i++) names[i] = file;
      }
      l.forEach((w, i) => add(kindOf(names[i] || path), w[2]));
    }
  }
  function stopOver() {
    const s = S.stop, all = S.stops;
    S.stop = null;
    if (!s || s.ms < STOP_MS) return;
    all.n++; all.ms += s.ms;
    all.top.push(s);
    all.top.sort((a, b) => b.ms - a.ms).splice(STOPS_NAMED);
  }
  // The game's own path of what lies at `pos` of a mounted file; one word on the wire. An archive whose directory no
  // prefetch has read yet is named itself: a read for this would be a stop of its own.
  function gameName(key, pos) {
    const [path, own] = S.paths.get(key) || ['', true];
    if (own) return 'own';
    let name = path.replace(/^\/mwdata\//i, '');
    if (/\.bsa$/i.test(path)) for (const [file, e] of bsaDirs.get(path) || []) if (pos >= e[0] && pos < e[0] + e[1]) { name = file; break; }
    return name.toLowerCase().replace(/[^a-z0-9_.\/()-]+/g, '_').slice(-64);
  }

  // Finding 1343: with no worker the page has the worker's four attempts, not one: a read that fails is a broken file.
  // Finding 1514: and no new one after the 70 s that a read by the worker may take. The one that is under way ends when the
  // browser says so: a request the page stands still for can have no time limit of its own.
  function pageRead(url, start, end, t0) {
    for (let i = 1; ; i++) {
      try { return syncRange(url, start, end); } catch (e) { if (i > 3 || performance.now() - t0 > 70000 || /HTTP 4/.test(e && e.message)) throw e; }
      for (const till = performance.now() + 400 * i * i; performance.now() < till;);
    }
  }

  // OT3-683: the read the worker never picked up, done on this thread. A synchronous XHR is the
  // one way to wait for the network here (no await while the engine's call is on the stack);
  // x-user-defined keeps every byte as one char code. A 200 (Range ignored) is the whole file.
  const ACK_MS = 4000;
  function syncRange(url, start, end) {
    const x = new XMLHttpRequest();
    x.open('GET', url, false);
    x.setRequestHeader('Range', 'bytes=' + start + '-' + (end - 1));
    x.overrideMimeType('text/plain; charset=x-user-defined');
    x.send();
    if (x.status !== 206 && x.status !== 200) throw new Error('streamfs: read failed (worker unresponsive, direct read HTTP ' + x.status + ') ' + url + '@' + start);
    const t = x.responseText, off = x.status === 200 ? start : 0, n = end - start;
    if (t.length - off < n) throw new Error('streamfs: read failed (worker unresponsive, direct read short ' + (t.length - off) + '/' + n + ') ' + url + '@' + start);
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) out[i] = t.charCodeAt(off + i) & 0xff;
    return out;
  }

  // A question to the worker, waited for: its number once answered (S.ctrl[1] bytes in S.data), 0 when the worker does not come to it.
  function askSync(m, whole, t0) {
    const gen = m.gen = ++generation;
    ST.reading = whole;
    tell(m);
    while (Atomics.load(S.ctrl, 0) !== gen) {
      const stopped = workerStopped(t0);
      if (!stopped && !(Atomics.load(S.ctrl, 5) < gen && performance.now() - t0 > ACK_MS)) continue;
      // As in fetchChunkSync: not waited for again until it counts again. The piece's read, next, does without it.
      Atomics.store(S.ctrl, 6, gen);
      S.stoppedAt = Atomics.load(S.ctrl, 7);
      if (stopped && Atomics.load(S.ctrl, 5) >= gen) ST.stopped = (ST.stopped || 0) + 1; else ST.unacked = (ST.unacked || 0) + 1;
      ST.reading = null;
      return 0;
    }
    ST.reading = null;
    return gen;
  }
  // Finding 1663: the part of a piece that holds pos, from memory or from the device's store; null: read the piece.
  function partSync(src, whole, cs, ce, pos) {
    if (S.slots.length) slotsDone();
    if (S.cache.has(whole) || S.slots.some((s) => s.key === whole)) return null;
    const i = Math.floor((pos - cs) / PART), start = cs + i * PART, end = Math.min(start + PART, ce), key = whole + '/' + i;
    const hit = S.cache.get(key);
    if (hit) {
      S.cache.delete(key); S.cache.set(key, hit);
      ST.hits++;
      return hit;
    }
    if (S.stoppedAt !== null || S.noWorker || !isUp()) return null; // the piece's read knows what to do then
    const t0 = performance.now();
    if (!askSync({ part: 1, pkey: src.pkey, start, end, chunk: CHUNK }, whole, t0)) { ST.stallMs += performance.now() - t0; return null; }
    const n = S.ctrl[1], waited = performance.now() - t0;
    if (n !== end - start) { ST.stallMs += waited; return null; }
    const part = new Uint8Array(n);
    part.set(S.data.subarray(0, n));
    ST.misses++; ST.stallMs += waited; ST.parts = (ST.parts || 0) + 1; ST.bytes += n;
    noteWait(waited, whole, pos);
    missLog.push([Math.round(t0 * 10) / 10, Math.round(waited * 10) / 10, whole.slice(0, whole.lastIndexOf(':')), start, n, S.pfSeen.has(whole) ? 1 : 0, pos]);
    if (missLog.length > MISS_LOG) missLog.splice(0, missLog.length - MISS_LOG);
    S.lastMiss = null; // no walk through the file for the network's read-ahead to follow
    hold(key, part); evict();
    return part;
  }

  // Finding 1930: THE START'S OWN BYTES. The first load reads 20 MB of files that lie all over the archives, and the game waited for
  // the 160 MB of pieces around them. preload() can fetch just those bytes (`spans`). They lie here, not in the store and not in the
  // cache; what is not among them is read as ever. key -> [[at, bytes, the start's own?]], by place.
  // OT3-2405: AND UNTIL THE PIECE ROUND THEM IS ON THE DEVICE. They used to be thrown away when the loading screen went. The game lets a
  // picture go that nothing shows, reads the moons again as the first hatch opens, and their pieces are the last thing fetched ahead:
  // what a new player had downloaded a few minutes before came a second time, with the game stopped (live 2026-12-25: 10.4 and 4.4 s for
  // two pictures). They count in the page's own room (lruMax). onDevice: the pieces that are there.
  const bits = new Map(), onDevice = new Set();
  let startBytes = 0;
  function bitsLetGo(key) {
    const l = (bits.get(key) || []).filter((e) => {
      if (!e[2]) return true;
      for (let s = Math.floor(e[0] / CHUNK) * CHUNK; s < e[0] + e[1].length; s += CHUNK) if (!onDevice.has(key + ':' + s)) return true;
      startBytes -= e[1].length;
      return false;
    });
    if (l.length) bits.set(key, l); else bits.delete(key);
  }
  /** `d`: the worker's answer to a request for `files`: what it was asked for or found (d.named) and did not lose is stored. */
  function bitsStored(files, d) {
    if (!startBytes || !keeps()) return;
    const lost = new Set(d.lost || []), at = new Set();
    for (const k of files.flatMap((f) => f.offs.map((s) => f.key + ':' + s)).concat(d.named || [])) {
      const key = k.slice(0, k.lastIndexOf(':'));
      if (!lost.has(k) && bits.has(key)) { onDevice.add(k); at.add(key); }
    }
    if (startOver) at.forEach(bitsLetGo);
  }
  /** Some of the start's bytes lie in piece `s` of `key`, which is not known to be on the device: it is asked for even when the game has
   *  read it itself, for the worker's answer lets them go. */
  function bitsOwed(key, s) {
    return startBytes > 0 && keeps() && !onDevice.has(key + ':' + s) && (bits.get(key) || []).some((e) => e[2] && e[0] < s + CHUNK && e[0] + e[1].length > s);
  }
  function putBits(key, at, buf, own) {
    const l = bits.get(key) || [];
    let i = l.length;
    while (i && l[i - 1][0] > at) i--;
    l.splice(i, 0, [at, buf, own]);
    if (own) startBytes += buf.length;
    bits.set(key, l);
  }
  function bitsAt(key, pos) {
    const l = bits.get(key);
    if (!l) return null;
    let lo = 0, hi = l.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (l[m][0] <= pos) lo = m; else hi = m - 1; }
    return l[lo] && l[lo][0] <= pos && pos < l[lo][0] + l[lo][1].length ? l[lo] : null;
  }
  let startOver = false; // the loading screen is gone
  const startReads = /[?&]startrec=1\b/.test(_q) ? [] : null; // ?startrec=1: every read of an archive, for wasm-build/start-bytes.mjs
  const inBits = (key, off, size) => { const b = bitsAt(key, off); return !!b && off + size <= b[0] + b[1].length; };

  // Finding 2074: the worker has, or is fetching, the exact bytes of a place (nearFiles); a piece that is not here is asked for there
  // first. What it answers is kept as `bits`, the last NEAR_KEEP of it: the game reads a file in several goes. ?exact=0 = off.
  const EXACT = !/[?&]exact=0\b/.test(_q), NEAR_KEEP = 4 * 1048576, NEAR_MB = 24; // the dearest nine cells need 22 MB, the dearest house 11
  // The high tier draws land as far as 24576, and the load reads the models of 80 cells: 28 MB in Seyda Neen, 33 in Balmora, 39 in Vivec (s2221: a
  // returning player's home never fitted, so the wait for it always ran out). At the distance of the middle tier 24 are enough
  // for a place that is entered; Seyda Neen with the land around it, named from the ship, needs 27 (OT3-2405).
  const nearCap = () => (LRU_MAX >= 192 ? 2 : LRU_MAX >= 96 ? 1.5 : 1) * NEAR_MB * 1048576;
  const nearKept = [];
  let nearBytes = 0;
  // OT3-2405: ALSO WHILE THE REST OF THE PIECE IS ON ITS WAY. Somebody else's file out of it was read a moment before, and its slot was
  // taken for an answer: what lay here since the ship waited for 2 MB with the game stopped (s2495, 10 Mbit/s: 1.5 s for a flower's
  // 29 KB behind a banner, 1.7 s for a planter's 10 behind a flag). `have` then: only what is here or in line, no search for it.
  function nearSync(src, keyPrefix, whole, pos, len) {
    if (S.slots.length) slotsDone();
    if (S.cache.has(whole) || S.stoppedAt !== null || S.noWorker || !isUp()) return null;
    const slot = S.slots.find((s) => s.key === whole), from = pos % CHUNK;
    if (slot && slotHas(slot, from, Math.min(from + len, slot.buf.length))) return null;
    if (S.partsOn && S.cache.has(whole + '/' + Math.floor((pos % CHUNK) / PART))) return null;
    const t0 = performance.now(), gen = askSync({ ask: 1, pkey: src.pkey, pos, have: slot ? 1 : 0 }, whole, t0), n = gen ? S.ctrl[1] : 0, waited = performance.now() - t0;
    if (!n) { ST.stallMs += waited; return null; }
    const buf = new Uint8Array(n), at = pos - S.ctrl[15];
    buf.set(S.data.subarray(0, n));
    ST.misses++; ST.stallMs += waited; ST.exact = (ST.exact || 0) + 1; ST.bytes += n;
    noteWait(waited, whole, pos);
    if (waited > 300 && typeof window.__omwSlowRead === 'function') try { window.__omwSlowRead(decodeURIComponent(keyPrefix.split('/').pop()).replace(/\?.*$/, ''), Math.floor(pos / CHUNK) * CHUNK, Math.round(waited), true, pos); } catch (e) {}
    missLog.push([Math.round(t0 * 10) / 10, Math.round(waited * 10) / 10, keyPrefix, at, n, 1, pos]);
    if (missLog.length > MISS_LOG) missLog.splice(0, missLog.length - MISS_LOG);
    S.lastMiss = null;
    evict();
    putBits(keyPrefix, at, buf);
    nearKept.push([keyPrefix, buf]); nearBytes += n;
    while (nearBytes > NEAR_KEEP && nearKept.length > 1) {
      const [k, b] = nearKept.shift(), l = bits.get(k), i = l ? l.findIndex((e) => e[1] === b) : -1;
      nearBytes -= b.length;
      if (i >= 0) { l.splice(i, 1); if (!l.length) bits.delete(k); }
    }
    return [at, buf]; // not bitsAt: some of the start's bytes may lie inside this run, and hide what is behind them (OT3-2405)
  }

  function readSync(src, keyPrefix, size, buffer, offset, length, position) {
    let done = 0;
    if (startReads && !startOver && /\.bsa(\?|$)/i.test(src.url || '')) startReads.push([src, position, length]);
    while (done < length && position + done < size) {
      const pos = position + done;
      const cs = Math.floor(pos / CHUNK) * CHUNK;
      const bit = (bits.size ? bitsAt(keyPrefix, pos) : null) || (S.near && src.pkey ? nearSync(src, keyPrefix, keyPrefix + ':' + cs, pos, length - done) : null);
      if (bit) {
        const at = pos - bit[0], n = Math.min(length - done, bit[1].length - at);
        buffer.set(bit[1].subarray(at, at + n), offset + done);
        if (S.rec) { S.rec.add(keyPrefix + ':' + cs); if (S.recAt) S.recAt.add(src.key + '@' + pos); }
        ST.hits++; done += n;
        continue;
      }
      const ce = Math.min(cs + CHUNK, size);
      const part = S.partsOn && src.pkey ? partSync(src, keyPrefix + ':' + cs, cs, ce, pos) : null;
      const chunk = part || fetchChunkSync(src, keyPrefix + ':' + cs, cs, ce, size, pos, length - done);
      const within = part ? (pos - cs) % PART : pos - cs;
      const n = Math.min(length - done, chunk.length - within);
      if (n <= 0) break;
      buffer.set(chunk.subarray(within, within + n), offset + done);
      done += n;
    }
    return done;
  }

  // Shared lazy read-only FS node: reports `size` for stat/seek, forces the read() path
  // (no mmap), and routes reads through `doRead(buffer, offset, length, position)`.
  // stamp: what tells this file from another of its name (OT3-2514); its size when nothing more is known.
  function makeNode(path, size, doRead, stamp) {
    const name = path.substring(path.lastIndexOf('/') + 1);
    const dir = path.substring(0, path.lastIndexOf('/')) || '/';
    const node = FS.createFile(dir, name, {}, /*canRead*/ true, /*canWrite*/ false);
    node.usedBytes = size; // some FS paths consult this
    S.all.set(path, stamp || size);
    const getattr = node.node_ops.getattr;
    node.node_ops = Object.assign({}, node.node_ops, {
      getattr(n) { const a = getattr(n); a.size = size; return a; },
    });
    node.stream_ops = Object.assign({}, node.stream_ops, {
      llseek(stream, off, whence) {
        let p = off;
        if (whence === 1) p += stream.position;
        else if (whence === 2) p += size;
        if (p < 0) throw new FS.ErrnoError(28 /*EINVAL*/);
        return p;
      },
      read(stream, buffer, offset, length, position) {
        try {
          return doRead(buffer, offset, length, position);
        } catch (e) {
          // ONCE THE GAME RUNS, A READ THAT WILL NOT ARRIVE IS AN I/O ERROR (EIO), not a JS throw
          // unwinding the engine's frames past every C++ handler. As EIO the engine's own failure path
          // runs and, for a file that exists, leaves nothing cached (imagemanager.cpp), so a texture cut
          // off on a busy self-host comes back on the next load instead of staying purple. Before the
          // first frame it still throws: index.html's boot overlay offers the reload.
          if (typeof window === 'undefined' || !window.Module || window.Module.__omwRunning === undefined) throw e;
          ST.readErrors = (ST.readErrors || 0) + 1;
          try { if (window.__omwLog) window.__omwLog(String(e && e.message || e), 'err'); } catch (x) {}
          throw new FS.ErrnoError(29 /*EIO*/);
        }
      },
      write() { throw new FS.ErrnoError(63 /*EROFS*/); },
      mmap() { throw new FS.ErrnoError(52 /*ENOSYS: force read() path*/); },
    });
    return node;
  }

  // ---- prefetch: archive directories and VFS path resolution (main thread) ----
  // A TES3 BSA: a 12-byte header (0x100, hash-table offset, file count), then per file
  // {size, offset}, then per file a name offset, then the names, then the hashes; file data
  // starts after the hashes. The directory sits in the archive's first chunk(s), which the
  // engine read at boot, so this is a local read.
  const bsaDirs = new Map();
  // OT3-3309: models the engine takes from the original's archive although the asset pack has a copy (openmw/components/vfs/assetpack.hpp).
  const OWN_MODELS = [
    'i/in_hlaalu_hall_stairsl', 'i/in_hlaalu_hall_stairsr', 'i/in_dae_hall_l_staircurve1', 'x/ex_dae_buttress_ruin_01',
    'x/ex_dae_ruin_03', 'x/ex_dae_ruin_04_skew_01', 'f/active_bubbles00', 'i/in_c_plain_r_cwin_rec_01',
    'i/in_c_plain_r_cwin_rec_02', 'i/in_c_plain_r_cwin_rec_03', 'i/in_c_plain_r_cwin_rec_04', 'i/in_c_plain_r_cwin_tri_01',
    'i/in_c_plain_r_cwin_tri_02', 'i/in_c_plain_r_swin_rec_01', 'i/in_c_plain_r_swin_tri_01', 'i/in_c_rich_r_cwin_tri_01',
    'i/in_c_rich_r_cwin_tri_02', 'i/in_c_stair_rich_pend_01', 'i/in_c_stair_rich_pend_02', 'i/in_c_stair_thatch_pend_01',
    'i/in_c_stair_thatch_pend_02', 'i/bm_colony_bar-inn01', 'i/bm_colony_playerhome01', 'i/bm_colony_sop02'];
  function bsaDir(path) {
    if (bsaDirs.has(path)) return bsaDirs.get(path);
    let dir = null;
    try {
      const src = S.urlSrcs.get(path), h = new Uint8Array(12);
      readSync(src, src.key, src.size, h, 0, 12, 0);
      const dv = new DataView(h.buffer);
      if (dv.getUint32(0, true) === 0x100) {
        const hashOff = dv.getUint32(4, true), n = dv.getUint32(8, true);
        const b = new Uint8Array(hashOff);
        readSync(src, src.key, src.size, b, 0, hashOff, 12);
        const v = new DataView(b.buffer), namesAt = n * 12, dataStart = 12 + hashOff + n * 8;
        dir = new Map();
        for (let i = 0; i < n; i++) {
          let p = namesAt + v.getUint32(n * 8 + i * 4, true), name = '';
          while (p < b.length && b[p]) name += String.fromCharCode(b[p++]);
          dir.set(name.toLowerCase().replace(/\\/g, '/'), [dataStart + v.getUint32(i * 8 + 4, true), v.getUint32(i * 8, true)]);
        }
        if (/\/openmw-web-assets\.bsa$/.test(path)) for (const f of OWN_MODELS) dir.delete(`meshes/${f}.nif`);
      }
    } catch (e) { dir = null; }
    bsaDirs.set(path, dir);
    return dir;
  }
  const archiveRank = (p) => (/morrowind\.bsa$/i.test(p) ? 0 : /tribunal\.bsa$/i.test(p) ? 1 : /bloodmoon\.bsa$/i.test(p) ? 2 : 3);
  const rankedArchives = () => [...S.urlSrcs.keys()].filter((p) => /\.bsa$/i.test(p)).sort((a, b) => archiveRank(b) - archiveRank(a));
  let looseIdx = null;
  function looseFiles() {
    if (!looseIdx) {
      looseIdx = new Map();
      for (const [p, src] of S.urlSrcs) {
        const m = /^\/mwdata\/(.+)$/i.exec(p);
        if (m && !/\.(bsa|esm|esp|omwaddon)$/i.test(p)) looseIdx.set(m[1].toLowerCase(), src);
      }
    }
    return looseIdx;
  }
  function resolveVfs(raw) {
    const v = String(raw).toLowerCase().replace(/\\/g, '/').replace(/^\/+/, '');
    const loose = looseFiles().get(v);
    if (loose) return { src: loose, off: 0, size: loose.size };
    for (const a of rankedArchives()) {
      const d = bsaDir(a), e = d && d.get(v);
      if (e) return { src: S.urlSrcs.get(a), off: e[0], size: e[1] };
    }
    return null;
  }
  // Finding 666: where every texture is, resolved as above, for the worker (textureAt). Once.
  function sendTexDir() {
    if (S.texDir) return;
    S.texDir = true;
    const srcs = [], at = new Map(), seen = new Set(), names = [], where = [];
    const add = (name, src, off, size) => {
      if (!name.startsWith('textures/') || seen.has(name)) return;
      seen.add(name); // a file that cannot be stored still hides the ones under it
      if (!src.pkey) return;
      if (!at.has(src)) { at.set(src, srcs.length); srcs.push({ url: src.url, pkey: src.pkey, key: src.key, size: src.size }); }
      names.push(name);
      where.push(at.get(src), off, size);
    };
    for (const [n, src] of looseFiles()) add(n, src, 0, src.size);
    for (const a of rankedArchives()) for (const [n, e] of bsaDir(a) || []) add(n, S.urlSrcs.get(a), e[0], e[1]);
    if (names.length) tell({ texDir: { srcs, names: names.join('|'), where: new Float64Array(where) } });
  }
  // The worker named the textures its models carry: the engine's texture lookup is textures/<name>
  // with .dds preferred over the name's own extension.
  function texturePaths(names) {
    const out = [];
    for (let t of names) {
      t = t.replace(/\\/g, '/').replace(/^data files\//, '');
      if (!t.startsWith('textures/')) t = 'textures/' + t;
      const dds = t.replace(/\.[^./]+$/, '.dds');
      out.push(resolveVfs(dds) ? dds : t);
    }
    return out;
  }
  // The pieces of the archives `paths` lie in that are not here and (urgent: or) not named yet, as a request's
  // `files`, and the models among them to scan for textures.
  function piecesOf(paths, meshes, urgent) {
    const files = [], at = new Map(), scan = [], mine = new Set();
    for (const raw of paths) {
      const hit = resolveVfs(raw);
      if (!hit || !hit.src.pkey) continue;
      const { src, off, size } = hit;
      if (!startOver && inBits(src.key, off, size)) continue; // the start holds this file: no need for the 2 MB around it
      let fi = at.get(src.key);
      if (fi === undefined) { fi = files.length; at.set(src.key, fi); files.push({ url: src.url, pkey: src.pkey, key: src.key, size: src.size, offs: [] }); }
      for (let s = Math.floor(off / CHUNK) * CHUNK; s < off + size; s += CHUNK) {
        const k = src.key + ':' + s;
        if (S.cache.has(k) || mine.has(k) || (!urgent && S.pfSeen.has(k))) continue;
        mine.add(k);
        S.pfSeen.add(k);
        files[fi].offs.push(s);
      }
      if (meshes !== false && /\.nif$/i.test(raw)) scan.push([fi, off, size]);
    }
    return { files, scan, named: mine.size };
  }
  const keeps = () => !ST.full && !(ST.cacheSlow && ST.store !== 'file');
  // By rank: the cells around the player, a trip, the area behind a door.
  function pfLine(m) {
    const first = S.pfQueue.findIndex((q) => q.rank > m.rank);
    S.pfQueue.splice(first < 0 ? S.pfQueue.length : first, 0, m);
    pfNext();
  }
  /** OT3-1679: the pieces of `paths` that are not in memory, also those somebody has named (the worker joins or skips them). */
  function sendAhead(id, paths, meshes) {
    const { files, scan, named } = piecesOf(paths, meshes, true);
    if (named || scan.length) pfLine({ prefetch: 1, files, chunk: CHUNK, meshes: scan, rank: 0, ahead: id }); else S.ahead.delete(id);
  }
  function pfNext() {
    if (S.pfBusy) return;
    const m = S.pfQueue.shift() || idleNext() || laterNext();
    if (!m) return;
    S.pfBusy = true;
    m.id = ++S.nextId;
    S.preloads.set(m.id, (d) => {
      S.preloads.delete(m.id);
      ST.pfFetched = (ST.pfFetched || 0) + (d.fetched || 0);
      S.pfBusy = false;
      for (const k of d.lost || []) S.pfSeen.delete(k); // finding 668: not named for good
      bitsStored(m.files, d);
      if (m.idle) {
        ST.idleFetched = (ST.idleFetched || 0) + (d.fetched || 0);
        if (d.lost && d.lost.length && S.idleNamed.get(m.idle) < 3) S.idle.push(m.idle);
      }
      if (m.ahead) {
        if (!(d.lost && d.lost.length)) sendAhead(m.ahead, texturePaths(d.tex || []), false);
      } else if (d.tex && d.tex.length) {
        if (m.idle) nameIdle(texturePaths(d.tex), true);
        else window.StreamFS.prefetchPaths(texturePaths(d.tex), false, false, 'tex'); // their exact bytes came with the models
      }
      pfNext();
    });
    tell(m);
  }
  /** Finding 2074: the exact bytes of `paths`, before any piece (nearFiles in the worker). The number the worker answers with, or 0.
   *  `soft`: a place further on (the area behind a door, a trip): only as far as there is room, nothing is let go for it. */
  function sendNear(paths, urgent, soft) {
    if (!EXACT || window.__omwExact === false) return 0; // the second: `exact` on the server's [fx] off (index.html omwGpuSwitches)
    const files = [], at = new Map(), meshes = [], others = [], seen = new Set();
    let loose = 0;
    for (const raw of paths) {
      const hit = resolveVfs(raw);
      if (!hit || !hit.src.pkey || !hit.src.url.startsWith(location.origin + '/')) continue;
      const { src, off, size } = hit, k = src.key + ':' + off;
      if (seen.has(k)) continue;
      seen.add(k);
      if (size === src.size) { loose = 1; continue; } // a file of its own: its pieces are its exact bytes
      let fi = at.get(src.key);
      if (fi === undefined) { fi = files.length; at.set(src.key, fi); files.push({ url: src.url, pkey: src.pkey, key: src.key, size: src.size }); }
      (/\.nif$/i.test(raw) ? meshes : others).push([fi, off, size]);
    }
    if (!files.length) return 0;
    sendTexDir();
    const id = ++S.nextId;
    S.near = true;
    tell({ near: id, urgent: urgent ? 1 : 0, soft: soft ? 1 : 0, files, meshes, others, loose, chunk: CHUNK, cap: nearCap() });
    return id;
  }
  /** Finding 2910, OT3-3832: a new character's menus lie in 30 pieces, 63 MB for the 22 MB they show. Their exact bytes come too, but only
   *  once the place behind the ship's hatch has its own (OT3-2405), and only as far as there is room: the pictures and the beast
   *  races' skeleton first (small, or the longest wait), then the heads and hair. */
  function menuLists(paths) {
    const first = paths.filter((p) => !/\/b_n_/i.test(p)), rest = paths.filter((p) => /\/b_n_/i.test(p));
    return [first, rest].filter((l) => l.length);
  }
  // The engine names the place a few cells at a time: not before it has been silent for 3 s, or the menus would sit in its room.
  function menusSoon() {
    clearTimeout(S.menusAt);
    if (S.menus && S.menus.length && !S.areaOut.size) S.menusAt = setTimeout(menusNext, 3000);
  }
  function menusNext() {
    if (S.menusOut || S.areaOut.size || !S.menus || !S.menus.length) return;
    const id = sendNear(S.menus.shift(), false, true);
    if (!id) return menusNext();
    S.menusOut = true;
    S.preloads.set(id, () => { S.preloads.delete(id); S.menusOut = false; menusNext(); });
  }
  /** A request that goes out at once, beside the queue. `tag`: arrived(tag) says when it is answered. */
  function sendUrgent(files, scan, tag, exact) {
    const m = { prefetch: 1, urgent: 1, files, chunk: CHUNK, meshes: scan, id: ++S.nextId };
    if (exact) {
      m.exact = 1; // its pieces follow the exact bytes, and give way
      // Here with its exact bytes, not when the pieces around them are in too.
      if (tag !== undefined) S.preloads.set(exact, (d) => { S.preloads.delete(exact); if (d.all && S.waits.get(tag) === m.id) S.waits.delete(tag); });
    }
    ST.pfUrgent = (ST.pfUrgent || 0) + 1;
    if (tag !== undefined) S.waits.set(tag, m.id);
    S.urgentOut++;
    S.preloads.set(m.id, (d) => {
      S.preloads.delete(m.id);
      S.urgentOut--;
      if (tag !== undefined && S.waits.get(tag) === m.id) S.waits.delete(tag);
      ST.pfFetched = (ST.pfFetched || 0) + (d.fetched || 0);
      for (const k of d.named || []) S.pfSeen.add(k);
      for (const k of d.lost || []) S.pfSeen.delete(k);
      bitsStored(files, d);
      pfNext();
    });
    if (scan.length) sendTexDir();
    tell(m);
  }
  // Findings 928, 929: WHAT THE SCENE DOES NOT ASK FOR AND A PLAYER MAY NEED ANY MOMENT (the gear they carry, spell
  // effects, what they can summon). S.idle holds files, not requests: which pieces one needs is looked up when its
  // turn comes, so a piece the scene names meanwhile is the scene's. One file at a time, and none while a load
  // or a body is waited for: the scene never stands behind more than one of them.
  function idleNext() {
    if (ST.full) S.idle.length = S.idleEnd.length = 0; // no room left (finding 1088): nothing fetched now would be kept
    while (!S.urgentOut && (S.idle.length || S.idleEnd.length)) {
      const path = (S.idle.length ? S.idle : S.idleEnd).shift(), { files, scan, named } = piecesOf([path], undefined, false);
      if (!named && !scan.length) continue;
      S.idleNamed.set(path, (S.idleNamed.get(path) || 0) + 1);
      return { prefetch: 1, files, chunk: CHUNK, meshes: scan, idle: path };
    }
    return null;
  }
  // Finding 1349: THE START'S CONTENT FILES ARE THE LAST TO GO. They arrive first, so they were the oldest in memory, and
  // the start reads the archives' directories and a film before them: one piece over the limit pushed out the first of
  // Morrowind.esm, reading that back the second, and so through all of them. What arrived beside them goes before them now.
  // Finding 1930: of every download before the start, for the page may wait for the intro in a second one.
  const own = new Set();
  function contentLast(files) {
    for (const f of files) if (f.content) own.add(f.key);
    for (const [k, v] of [...S.cache]) if (own.has(k.slice(0, k.lastIndexOf(':')))) { S.cache.delete(k); S.cache.set(k, v); }
  }
  // Finding 1348: pieces wanted only perhaps (a new game, for somebody with a save): one at a time, behind everything.
  function laterNext() {
    if (ST.full) S.later.length = 0;
    while (!S.urgentOut && S.later.length) {
      const { f, s } = S.later.shift(), k = f.key + ':' + s;
      if (S.pfSeen.has(k) || S.cache.has(k) && !bitsOwed(f.key, s)) continue;
      S.pfSeen.add(k);
      return { prefetch: 1, files: [{ ...f, offs: [s] }], chunk: CHUNK, meshes: [] };
    }
    return null;
  }
  function nameIdle(paths, first, last) {
    if (first) { const w = new Set(paths); S.idle = S.idle.filter((p) => !w.has(p)); }
    const fresh = [...new Set(paths)].filter((p) => !S.idleNamed.get(p));
    if (!first) for (const p of fresh) S.idleNamed.set(p, 0);
    if (first) S.idle.unshift(...fresh); else (last ? S.idleEnd : S.idle).push(...fresh);
    return fresh.length;
  }

  // OT3-2514: THE GENERATED RELIEF OF EARLIER VISITS (components/resource/generatedmaps.cpp). Packs of maps, a
  // file each, in the origin's private file system: written as they are made, read while the engine starts.
  // Everything here can be made again, so it is the first to go and the last to come: nothing is stored
  // into the room the saves need (findings 1087, 1088), and one save that does not fit empties it.
  const maps = (() => {
    const DIR = 'genmaps-v1', FREE = 128 * 1048576, DROP_MS = 3000;
    let dir = null, mine = '', cap = 0, off = true, seq = 0, last = null, waiting = 0;
    let ready = [], line = Promise.resolve();
    const held = new Map(); // name -> bytes, the oldest first
    const inLine = (fn) => (line = line.then(fn).catch(() => { off = true; })); // one at a time; a store that fails is left alone
    const gone = async (name) => { held.delete(name); await dir.removeEntry(name).catch(() => {}); }; // another tab may hold it: it stays
    // The textures' files, by what tells each from another of its name, and the order of the mods that have textures:
    // another set of data files has other textures under the same names.
    const print = () => {
      let h = 2166136261;
      const files = [...S.all].filter(([p]) => /\.(bsa|ba2)$|\/textures\//i.test(p));
      const mods = new Set(files.map(([p]) => (/^\/omwspmods\/[^/]+/.exec(p) || [''])[0]));
      for (const f of [...files.map(([p, n]) => p.toLowerCase() + '|' + n).sort(), ...mods])
        for (let i = 0; i < f.length; i++) h = Math.imul(h ^ f.charCodeAt(i), 16777619) >>> 0;
      return h.toString(16);
    };
    return {
      /** Once, when the data files are mounted: `level` of the maps, `mb` this may take. */
      open(level, mb) {
        if (typeof navigator === 'undefined' || !navigator.storage || !navigator.storage.getDirectory || !S.all.size) return line;
        off = false;
        mine = level + '-' + print() + '-';
        cap = mb * 1048576;
        return inLine(async () => {
          dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(DIR, { create: true });
          const files = [];
          for await (const [name, f] of dir.entries()) {
            let file = null;
            try { file = await f.getFile(); } catch (e) { continue; } // another tab has just deleted it
            // Empty: the page went away between making the file and filling it. The engine would take it for the end.
            if (file.size) files.push({ name, file }); else await gone(name);
          }
          files.sort((a, b) => a.file.lastModified - b.file.lastModified);
          for (const { name, file } of files) held.set(name, file.size);
          // The newest first: past the engine's own limit the older ones are left out.
          for (const { name, file } of files.reverse()) if (name.startsWith(mine) && !off) {
            const bytes = await file.arrayBuffer().catch(() => null);
            if (bytes && !off) ready.push({ name, bytes: new Uint8Array(bytes) });
          }
        });
      },
      /** The size of the next pack for the engine, 0: none (yet). */
      next() { return ready.length ? ready[0].bytes.length : 0; },
      take() { last = ready.shift(); const b = last.bytes; last.bytes = null; return b; },
      /** The engine could not use the pack it took: another version's. */
      stale() { const n = last.name; inLine(() => gone(n)); },
      put(bytes) {
        if (off || bytes.length > cap || waiting >= 4) return line; // a disk that does not answer: these are made again
        waiting++;
        return inLine(async () => {
          waiting--;
          if (off || ST.full) return;
          const e = navigator.storage.estimate ? await navigator.storage.estimate() : {};
          if (e.quota && e.quota - (e.usage || 0) - Math.min(FREE, e.quota / 10) < bytes.length) { off = true; return; }
          let sum = bytes.length;
          for (const n of held.values()) sum += n;
          for (const [name, n] of [...held]) { if (sum <= cap) break; await gone(name); sum -= n; }
          const name = mine + Date.now().toString(36) + '-' + (++seq) + Math.random().toString(36).slice(2, 6);
          let out = null;
          try { // on the disk whole, or not at all
            out = await (await dir.getFileHandle(name, { create: true })).createWritable();
            await out.write(bytes); await out.close();
          } catch (err) { if (out) await out.abort().catch(() => {}); await gone(name); throw err; }
          held.set(name, bytes.length);
        });
      },
      /** A save needs the room: all of it goes, and nothing is stored again this visit. Resolves with the bytes freed.
       *  A browser that does not answer (finding 883) keeps no save waiting: DROP_MS, then with what is gone by then. */
      async drop() {
        off = true;
        ready = [];
        let got = 0, timer = 0;
        const all = (async () => {
          await line;
          try {
            const root = await navigator.storage.getDirectory(), d = await root.getDirectoryHandle(DIR);
            for await (const [name, f] of d.entries()) { try { const n = (await f.getFile()).size; await d.removeEntry(name); got += n; } catch (e) { /* another tab's */ } }
          } catch (e) { /* there is none */ }
          held.clear();
        })();
        await Promise.race([all, new Promise((r) => { timer = setTimeout(r, DROP_MS); })]);
        clearTimeout(timer);
        return got;
      },
    };
  })();

  window.StreamFS = {
    maps,
    // WHAT INSIDE AN ARCHIVE a slow read was for: the entries of BSA `name` (its file name, as the
    // slow-read line gives it) overlapping the chunk at `off`, at most `max`. Morrowind.bsa reads
    // that no prefetch named (prod 2026-10-24: 9 of 26) cannot be fixed without knowing the file.
    // pos: the byte the game asked for; the file that holds it goes first (OT3-2053).
    entriesAt(name, off, max, pos) {
      const want = String(name).toLowerCase(), out = [];
      for (const p of S.urlSrcs.keys()) {
        if (!/\.bsa$/i.test(p) || p.split('/').pop().toLowerCase() !== want) continue;
        const d = bsaDir(p);
        if (!d) return out;
        if (off === 0) out.push('(directory)'); // the archive's header and file table: read at mount
        const end = off + CHUNK;
        for (const [file, e] of d) {
          if (pos >= e[0] && pos < e[0] + e[1]) out.unshift(file);
          else if (e[0] < end && e[0] + e[1] > off && out.length < (max || 3)) out.push(file);
        }
        return out.slice(0, max || 3);
      }
      return out;
    },

    /** Finding 1769: the stops since the last call, for the telemetry line: ' stops=<how many>/<ms>:<moment><s>,<ms>,<reads>,<asked for
     *  early 0|1>,<net|dev: over the line or on the device>,<file>;...', the last three of the longest read; '' without one. docs/PLAYTEST-OPS.md says how to read it. */
    stops() {
      stopOver();
      const all = S.stops;
      S.stops = { n: 0, ms: 0, top: [] };
      return all.n ? ' stops=' + all.n + '/' + Math.round(all.ms) + ':' + all.top.map((s) => [s.when, Math.round(s.ms), s.n, s.named, s.from, gameName(s.key, s.pos)].join(',')).join(';') : '';
    },
    /** OT3-2210: every wait since the last call by kind of file, for the telemetry line: ' sfsWaited=<kind>:<reads>/<ms>,...', only
     *  the kinds that were waited for; net = the share over the line, not a kind of its own. '' without one, and the first time. */
    waited() {
      if (!S.each) S.each = []; else sumWaits();
      const sums = S.sums;
      S.sums = {};
      const l = WAITED.map((k) => k[0]).concat('other', 'net').filter((k) => sums[k]).map((k) => k + ':' + sums[k][0] + '/' + Math.round(sums[k][1]));
      return l.length ? ' sfsWaited=' + l.join(',') : '';
    },
    /** Finding 1769: one line for a part of the page's life ('start' to the first picture, 'screen' to the end of the loading
     *  screen, 'play'), each wait told once; '' when there was none. */
    waits(part) {
      const w = S.waited[part];
      if (!w) return '';
      delete S.waited[part];
      const kinds = ['archive', 'content', 'sound', 'video', 'other'].map((k) => [k, ...(w[k] || [0, 0])]), sec = (ms) => (ms / 1000).toFixed(1);
      return '[sfs] waits part=' + part + ' n=' + kinds.reduce((n, k) => n + k[1], 0) + ' s=' + sec(kinds.reduce((n, k) => n + k[2], 0))
        + kinds.concat([['net', ...(w.net || [0, 0])]]).map((k) => ' ' + k[0] + '=' + k[1] + '/' + sec(k[2])).join('');
    },

    // Live streaming cost: misses each blocked the main thread for a worker round-trip.
    // High misses + high evictions = the working set exceeds LRU_MAX and is thrashing.
    /** OT3-482: what the game is waiting on right now, read from the worker's shared counters (cheap, and
     *  safe from any page timer: the worker, not this thread, does the waiting). `sinceMs` = age of the
     *  oldest read in flight, `retries` = failed attempts so far, `readErrors` = reads given up on. */
    waiting() {
      if (!S.ctrl) return { n: 0, sinceMs: 0, retries: 0, readErrors: 0 };
      const n = Atomics.load(S.ctrl, 2), at = Atomics.load(S.ctrl, 3);
      return { n, sinceMs: n > 0 && at > 0 ? Math.max(0, Date.now() - S.t0 - at + 1) : 0, retries: Atomics.load(S.ctrl, 4), readErrors: ST.readErrors || 0 };
    },

    // Finding 1765 (still() in the worker). frame: one was finished. look, once a second: is the page watched (0, 1, 2), how
    // many cells were entered; the first that is watched sends `line`: { url, session, tail }.
    frame() { if (S.ctrl) S.ctrl[8]++; },
    look(on, cells, line) {
      if (!S.ctrl) return;
      Atomics.store(S.ctrl, 9, on); Atomics.add(S.ctrl, 10, 1); Atomics.store(S.ctrl, 11, cells);
      if (on && !S.stillTold) { S.stillTold = true; tell({ still: line() }); }
    },
    stood() { return S.ctrl && S.ctrl.length > 14 ? Atomics.exchange(S.ctrl, 14, 0) : 0; }, // finding 1980; ms, about 250 when all is well, 0 when not known

    stats() { return Object.assign({ cached: Math.ceil(heldPieces()), lruMax: LRU_MAX, startKept: startBytes }, ST); },
    // OT3-648: the misses that ended at or after `since` (performance.now() ms), oldest first: [begun, ms, file, from, bytes, named, the byte the game asked for].
    missLog(since) { const t = +since || 0; return missLog.filter((m) => m[0] + m[1] >= t); },

    init() {
      if (S.worker) return;
      // Resolve the tier default now that index.html has run. Slots are ~1MB each, so this is
      // also the JS-side memory ceiling: 384MB high / 192MB mid / 96MB low, on top of the wasm heap.
      if (!LRU_MAX) LRU_MAX = (typeof window !== 'undefined' && window.__omwLruDefault | 0) || 128;
      if (!self.crossOriginIsolated) throw new Error('streamfs needs crossOriginIsolated (COOP/COEP)');
      S.t0 = Date.now();
      S.told = [];
      startWorker();
      try { Object.defineProperty(window, '__streamfsStats', { get: () => window.StreamFS.stats() }); } catch (e) {}
    },

    // Mount `url` (absolute-ized against the page) at FS path `path` with known byte size.
    // `mtime` (ms, from the manifest's `m`) joins the persistent cache key when given: a
    // re-installed mod file of identical size otherwise served the old chunks forever.
    // `canon` (OT3-44): the same-origin URL of the file when `url` is on a data origin; the persistent cache
    // key is built from it, so it does not change when the bytes move between the origin and a bucket.
    mount(path, url, size, mtime, canon) {
      const abs = new URL(url, location.href).href;
      const u = canon ? new URL(canon, location.href) : new URL(abs);
      // Persist chunks only for plain same-origin files (server-hosted mwdata). A URL with a
      // query is presigned and expiring — its bytes are cached by the locker's own layer, and
      // keying on a signature would never hit twice.
      // CHUNK is part of the key: chunks are cached at fetch granularity, and a ?chunk= retune
      // would otherwise hit a cached chunk shorter than the read loop expects — a short read
      // the engine treats as EOF mid-file.
      // A bare version tag (?v=2, index.html's base-game mounts) is NOT a signature: it is part of
      // the key, not a reason to skip it. Treating any query as presigned left Morrowind.bsa and
      // every hosted base file with no key from 2026-10-14 on: never persisted, never warmed
      // (prod 2026-10-19: sfsWarm stuck at the asset pack's 38 chunks, ~250 ms per new-area read).
      const pkey = u.origin === location.origin && (!u.search || /^\?v=[\w.-]+$/.test(u.search))
        ? u.pathname + u.search + '@' + size + (mtime ? '@' + mtime : '') + '@' + CHUNK : null;
      const src = { url: abs, pkey, size, key: abs }; // key: the LRU prefix readSync uses
      // Registered so the URL can be refreshed later (presigned locker URLs expire): the cache
      // key stays `abs` (stable across renewals — the bytes are the same file), only src.url
      // changes, so a re-signed URL is used for future Range fetches without dropping the cache.
      S.urlSrcs.set(path, src);
      S.paths.set(abs, [path, !pkey]);
      return makeNode(path, size, function (buffer, offset, length, position) {
        return readSync(src, abs, size, buffer, offset, length, position);
      }, pkey);
    },

    // WHAT THE BACKGROUND WARM-UP FILLS (OT3-57). It used to be every BSA plus Sound/Music and the
    // town greetings, up to 80% of the origin's quota: ~0.9 GB on a desktop's first visit, most of
    // each player's egress bill, and most of it never read. The archives are now fetched per cell
    // instead: the engine names the current cell's neighbours and door destinations as they come
    // into reach (Scene::prefetchNearbyFiles -> prefetchPaths), and the boot set covers the first
    // cell. What the cell prefetch cannot name stays here: loose sound effects and creature sounds,
    // decoded whole on their first play (small, heard everywhere). Music and voice are OPT-IN.
    //   `opt`: a comma list from ?warm= or the remembered omw_warm -- "music", "voice", or "all"
    //   (the old blanket warm-up, archives included); "none" turns the warm-up off.
    // Returns {re, first} for warm(), or null for nothing. Pure: no DOM, no storage.
    warmPlan(opt) {
      const want = new Set(String(opt || '').toLowerCase().split(/[\s,]+/).filter(Boolean));
      if (want.has('none')) return null;
      const all = want.has('all');
      const parts = ['sound\\/(fx|cr)\\/'];
      const first = [/^\/mwdata\/sound\/fx\//i, /^\/mwdata\/sound\/cr\//i];
      if (all || want.has('music')) { parts.push('music\\/'); first.unshift(/^\/mwdata\/music\/explore\//i); first.push(/^\/mwdata\/music\//i); }
      if (all || want.has('voice')) { parts.push('sound\\/vo\\/[id]\\/[mf]\\/(hlo|idl)_'); first.push(/^\/mwdata\/sound\/vo\//i); }
      let src = '^\\/mwdata\\/(' + parts.join('|') + ')';
      if (all) {
        src = '\\.bsa$|' + src;
        first.unshift(/openmw-web-assets\.bsa$/i, /morrowind\.bsa$/i);
        first.push(/bloodmoon\.bsa$/i, /tribunal\.bsa$/i);
      }
      return { re: new RegExp(src, 'i'), first };
    },

    // ENGINE OPTIONS FROM THE URL (OT3-210 and on). Pure: returns [section, key, value] triples
    // for the baseline settings.cfg; an absent or unrecognised parameter adds nothing, so the
    // engine default stands.
    //   ?meshcleanup=0|1  [Models] mesh cleanup (solo only: in MP the server's value replaces it)
    //   ?atlas=0|1        [Models] texture atlas (OT3-211; visual only, needs mesh cleanup on; on by
    //                     default since OT3-1069, so ?atlas=0 is the before of s1283's A/B)
    //   ?meshalpha=0|1    [Models] mesh fix alpha (OT3-964: the fix list's alpha entries, blend ->
    //                     alpha test; visual only, so the URL decides it even in MP; the before/after)
    //   ?meshcollision=0|1  [Models] mesh fix collision (OT3-1131: the fix list's collision entries,
    //                     leaf cards of flora stop colliding; solo only: in MP the server's value
    //                     replaces it, because it changes what collides)
    //   ?meshmerge=0|1    [Models] mesh merge nodes (OT3-1131: the cleanup pass collapses the static
    //                     nodes of shapes so shapes under separate parents merge; collision is
    //                     bit-identical either way, so the URL decides it even in MP; the before/after)
    //   ?meshrepair=0|1   [Models] mesh repair (OT3-1131: inverted normals, slivers and hairline seams
    //                     of broken vanilla meshes; collision the same either way; the before/after)
    //   ?meshfoliage=0|1  [Models] mesh foliage normals (OT3-1131: the leaf clumps of flora shade as a
    //                     rounded canopy; visual only; off by default, ?meshfoliage=1 shows it)
    //   ?meshsmooth=0|1   [Models] mesh smooth normals (OT3-1123: the few round things modelled with a
    //                     normal per side shade smoothly; visual only; off by default)
    //   ?mipgen=0|1       [General] build missing mipmaps (OT3-1070: mip chains for the compressed
    //                     world textures stored without them; visual only; the before/after)
    //   ?physthreads=0|1|2  [Physics] async num threads (OT3-213 experiment; absent = the engine
    //                     default, 1. 2 only takes effect on a Bullet built with OMW_BULLET_MT=1)
    engineOpts(search) {
      const out = [];
      const q = String(search || '');
      const m = /[?&]meshcleanup=([01])\b/.exec(q);
      if (m) out.push(['Models', 'mesh cleanup', m[1] === '1' ? 'true' : 'false']);
      const a = /[?&]atlas=([01])\b/.exec(q);
      if (a) out.push(['Models', 'texture atlas', a[1] === '1' ? 'true' : 'false']);
      const ma = /[?&]meshalpha=([01])\b/.exec(q);
      if (ma) out.push(['Models', 'mesh fix alpha', ma[1] === '1' ? 'true' : 'false']);
      const mc = /[?&]meshcollision=([01])\b/.exec(q);
      if (mc) out.push(['Models', 'mesh fix collision', mc[1] === '1' ? 'true' : 'false']);
      const mm = /[?&]meshmerge=([01])\b/.exec(q);
      if (mm) out.push(['Models', 'mesh merge nodes', mm[1] === '1' ? 'true' : 'false']);
      const mr = /[?&]meshrepair=([01])\b/.exec(q);
      if (mr) out.push(['Models', 'mesh repair', mr[1] === '1' ? 'true' : 'false']);
      const mf = /[?&]meshfoliage=([01])\b/.exec(q);
      if (mf) out.push(['Models', 'mesh foliage normals', mf[1] === '1' ? 'true' : 'false']);
      const ms = /[?&]meshsmooth=([01])\b/.exec(q);
      if (ms) out.push(['Models', 'mesh smooth normals', ms[1] === '1' ? 'true' : 'false']);
      const mg = /[?&]mipgen=([01])\b/.exec(q);
      if (mg) out.push(['General', 'build missing mipmaps', mg[1] === '1' ? 'true' : 'false']);
      const p = /[?&]physthreads=([012])\b/.exec(q);
      if (p) out.push(['Physics', 'async num threads', p[1]]);
      return out;
    },

    // Set one key in settings.cfg text: replace it inside its [section], or add it (and the
    // section) if missing. OpenMW refuses a duplicate key in one file, so a later override has to
    // replace rather than append. Pure.
    applySetting(cfg, section, key, value) {
      const lines = String(cfg || '').split('\n');
      const norm = (k) => k.trim().toLowerCase();
      let inSec = false, secAt = -1;
      for (let i = 0; i < lines.length; i++) {
        const h = /^\s*\[([^\]]+)\]\s*$/.exec(lines[i]);
        if (h) { inSec = norm(h[1]) === norm(section); if (inSec && secAt < 0) secAt = i; continue; }
        const kv = /^\s*([^=#]+?)\s*=/.exec(lines[i]);
        if (inSec && kv && norm(kv[1]) === norm(key)) { lines[i] = key + ' = ' + value; return lines.join('\n'); }
      }
      if (secAt >= 0) { lines.splice(secAt + 1, 0, key + ' = ' + value); return lines.join('\n'); }
      let text = lines.join('\n');
      if (text && !text.endsWith('\n')) text += '\n';
      return text + '[' + section + ']\n' + key + ' = ' + value + '\n';
    },

    // Fill the persistent chunk cache from every mounted file whose path matches `re`, in the
    // background (see warm() in the worker). Persistable (hosted, same-origin) files only; the
    // order of `first` decides which archive warms first. Skipped on a Save-Data connection.
    // `share` caps how much of the link it holds (worker warm()).
    warm(re, first, share) {
      if (!S.worker || (navigator.connection && navigator.connection.saveData)) return 0;
      const files = [];
      for (const [path, src] of S.urlSrcs) if (src.pkey && src.size && re.test(path)) files.push({ path, url: src.url, pkey: src.pkey, size: src.size });
      const rank = (p) => { const i = (first || []).findIndex((r) => r.test(p)); return i < 0 ? 99 : i; };
      files.sort((a, b) => rank(a.path) - rank(b.path) || a.size - b.size); // smallest first within a group: most files local soonest
      // ONLY WHAT FITS -- COUNTED IN NEW BYTES. Warming past the origin's quota downloads chunks
      // only to fail storing them, so the worker gets a budget of 80% of what is free and spends
      // it only on chunks it actually adds. It used to drop any WHOLE FILE larger than the free
      // room -- and a returning player's usage already holds most of Morrowind.bsa, so the main
      // archive "did not fit", the warm-up reported done after the small archives (38 chunks),
      // and every new area waited on the network (prod 2026-10-17, c3iqmpok: 173 misses at
      // ~0.7 s each on an 87 fps machine). Every file is queued; a big one warms as far as fits.
      const send = (budget) => { if (files.length) tell({ warm: files.map(({ url, pkey, size }) => ({ url, pkey, size })), chunk: CHUNK, budget, share }); };
      if (navigator.storage && navigator.storage.estimate) {
        navigator.storage.estimate().then((est) => {
          const free = Math.max(0, (est.quota || 0) - (est.usage || 0));
          ST.roomMb = Math.round(free / 1048576);
          if (free * 0.8 < CHUNK) ST.warmErr = 'no room: ' + ST.roomMb + ' MB free';
          send(free * 0.8);
        }, () => send(undefined));
      } else send(undefined);
      return files.length;
    },

    // Fill the persistent store with `items` ([{path, offs?}]: offs = chunk offsets, or every chunk
    // when absent; spans = [[from, to]]: only those bytes, for the start alone, finding 1930) before the engine reads them. onProgress({done, total, bytes}) per chunk. Resolves
    // when finished, or after maxMs regardless: a boot never waits on this longer than that.
    // Persistable files only (same origin, unsigned); nothing on Save-Data or without a store.
    preload(items, onProgress, maxMs) {
      const files = [];
      let content = 0; // pieces of content files, all of which the start reads twice (startMax)
      for (const it of items) {
        const src = S.urlSrcs.get(it.path), whole = !it.offs && !it.spans && /\.(esm|esp|omwaddon)$/i.test(it.path);
        if (src && src.pkey && whole) content += Math.ceil((src.size || 0) / CHUNK);
        // OT3-523: a content file asked for whole is downloaded whole, compressed (wholeFetch in the
        // worker). Same origin only: a data origin (OT3-44) is a bucket that sends raw bytes.
        if (src && src.pkey && src.size) files.push({ url: src.url, pkey: src.pkey, size: src.size, offs: it.offs || null, spans: it.spans, key: src.key,
          content: whole, whole: whole && new URL(src.url).origin === location.origin });
      }
      if (!S.worker || !files.length || typeof caches === 'undefined' || (navigator.connection && navigator.connection.saveData)) return Promise.resolve(null);
      // A second download without content files (the intro on a slow line) leaves the room of the first as it is.
      if (content) startMax = content + START_SPARE <= START_LIMIT ? content + START_SPARE : 0;
      const id = ++S.nextId;
      if (S.gaveUp && !isUp()) return Promise.resolve(null);
      return new Promise((resolve) => {
        const end = (v) => { clearTimeout(timer); S.bootWaits.delete(end); S.preloads.delete(id); resolve(v); };
        const timer = setTimeout(() => end(null), maxMs || 180000);
        S.bootWaits.add(end);
        // Into the LRU in arrival order while it has room (the content files come first in `items`),
        // under the key readSync looks up. What does not fit stays in the store.
        S.preloads.set(id, (d) => {
          if (d.buf && files[d.fi].spans) { if (!startOver) { putBits(files[d.fi].key, d.s, d.buf, true); ST.startBits = (ST.startBits || 0) + 1; } }
          else if (d.buf && heldPieces() < lruMax() - 8) { hold(files[d.fi].key + ':' + d.s, d.buf); ST.preMem = (ST.preMem || 0) + 1; }
          delete d.buf;
          if (onProgress) try { onProgress(d); } catch (e) {} if (d.end) { contentLast(files); clearTimeout(timer); end(d); } });
        tell({ preload: files.map(({ url, pkey, size, offs, spans, whole }) => ({ url, pkey, size, offs, spans, whole })), chunk: CHUNK, id });
      });
    },
    // Finding 1088: a save did not fit into the browser's storage. The stored pieces of the game's files, which
    // can be downloaded again, give up twice its size, 64 MB at least. Resolves with the bytes freed, 0 when there
    // are none. A game that streams nothing itself can sit beside the store of an online session: init() then.
    async giveRoom(bytes) {
      const own = await maps.drop(); // OT3-2514: what is only made again goes before what is downloaded again
      if (own >= Math.max(bytes * 2, 64 * 1048576)) return own;
      return own + await new Promise((resolve) => {
        try { this.init(); } catch (e) { return resolve(0); }
        const id = ++S.nextId, end = (n) => { clearTimeout(timer); S.preloads.delete(id); resolve(n); };
        const timer = setTimeout(() => end(0), 10000);
        S.preloads.set(id, (d) => end(d.bytes || 0));
        tell({ giveRoom: id, bytes: Math.max(bytes * 2, 64 * 1048576), chunk: CHUNK });
      });
    },
    /** OT3-1124: can `path` be read now without blocking the game? 1 = yes: in memory, or not a file this page
     *  streams. 0 = no: its bytes are on their way into memory, ask again next frame. (The store alone is not
     *  enough: the read would still wait for the worker.) 2 = no: that fetch failed (the worker's four attempts);
     *  the answer for SOON_AGAIN_MS, then asking fetches again. */
    soon(path) {
      const hit = S.worker && !isGone() ? resolveVfs(path) : null;
      if (!hit || !hit.size) return 1;
      const { url, pkey, key, size } = hit.src, chunks = [];
      for (let s = Math.floor(hit.off / CHUNK) * CHUNK; s < hit.off + hit.size; s += CHUNK) if (!S.cache.has(key + ':' + s)) chunks.push({ url, pkey, start: s, end: Math.min(s + CHUNK, size), chunk: CHUNK });
      if (!chunks.length) return 1;
      const file = key + ':' + hit.off, t0 = performance.now(), state = S.soon.get(file); // coming, or when to try again
      if (state === 'coming') return 0;
      if (state > t0) return 2;
      S.soon.set(file, 'coming');
      const id = ++S.nextId;
      S.preloads.set(id, (d) => {
        if (d.buf) {
          hold(key + ':' + d.s, d.buf);
          evict();
        }
        if (!d.end) return;
        S.preloads.delete(id);
        if (d.ok) S.soon.delete(file); else S.soon.set(file, performance.now() + SOON_AGAIN_MS);
        ST.soon = (ST.soon || 0) + 1; ST.soonMs = (ST.soonMs || 0) + performance.now() - t0;
        if (!d.ok) ST.soonLost = (ST.soonLost || 0) + 1;
      });
      tell({ soon: chunks, id });
      return 0;
    },

    // A FILE THE ENGINE WILL ASK FOR, BY ITS VFS PATH ("meshes/x/ex_hlaalu_b_01.nif"): fetch its
    // bytes into the store in the background (Scene::prefetchNearbyFiles names the nearby door
    // destinations' and exterior cells' models; their textures follow from the worker's scan).
    // Resolution follows the engine's VFS: a loose file over any archive, a later archive over an
    // earlier one (the asset pack over Bloodmoon over Tribunal over Morrowind). Persistable sources
    // only; one request in flight, the rest queued.
    // OT3-482: `urgent` = the cell being loaded right now (its loading screen just began): sent
    // at once beside any background prefetch (not queued behind one stalled by the game's reads),
    // chunks a background prefetch already named are named again (the worker joins them), and the
    // worker fetches four at a time without standing aside. OT3-762: its textures are urgent too; and
    // a chunk two of its files share is named once. Finding 666: the worker finds those textures itself
    // (sendTexDir), since the page is blocked in the load.
    // `tag` 'arrival' (finding 924): where the player is put next; 'body:<who>' (finding 927): somebody about to
    // be shown. arrived(tag) says when all of it is here.
    // `tag` 'area' (OT3-762): the surroundings of a nearby door's exterior landing (counted in
    // stats().pfArea, the chunks it named).
    // `tag` 'menus' (OT3-2405): what a new character's menus show, whole pieces at first. Its 20 MB of exact bytes, asked for at once,
    // filled the worker's 24, and the first place behind the ship's hatch, named after them and `soft`, got none of its own: they come
    // after that place now (menuLists).
    prefetchPaths(paths, meshes, urgent, tag) {
      if (!S.worker || !paths || !paths.length) return 0;
      const waited = tag === 'arrival' || String(tag).startsWith('body:');
      S.waits.delete(tag); // the last request of a name is the one that counts
      const { files, scan } = piecesOf(paths, meshes, urgent);
      const live = files.filter((f) => f.offs.length);
      if (!live.length && !scan.length) return 0;
      ST.pfFiles = (ST.pfFiles || 0) + paths.length;
      if (tag === 'area') ST.pfArea = (ST.pfArea || 0) + live.reduce((n, f) => n + f.offs.length, 0);
      const exact = tag === 'tex' || tag === 'menus' ? 0 : sendNear(paths, urgent, tag === 'area' || tag === 'trip');
      if (tag === 'menus') S.menus = menuLists(paths);
      else if (tag === 'area' && exact) S.preloads.set(exact, () => { S.preloads.delete(exact); S.areaOut.delete(exact); menusSoon(); }), S.areaOut.add(exact);
      if (urgent) {
        sendUrgent(files, scan, waited ? tag : undefined, exact);
      } else {
        // Finding 668: the cells around the player before the area behind a door (up to 84 cells of it).
        // OT3-1697: and between the two, where a trip may take them (a Travel window is open, or a Follow card).
        pfLine({ prefetch: 1, files, chunk: CHUNK, meshes: scan, rank: tag === 'area' ? 2 : tag === 'trip' ? 1 : 0 });
      }
      return live.reduce((n, f) => n + f.offs.length, 0);
    },

    /** Findings 928, 929: files wanted sooner or later, the last in line (idleNext). `first`: they lie in an open window,
     *  so before the others. `last`: behind the others, also those named later (finding 1768). Nothing on a Save-Data connection, or where the device keeps nothing. */
    prefetchIdle(paths, first, last) {
      if (!S.worker || (navigator.connection && navigator.connection.saveData) || ST.full || (ST.cacheSlow && ST.store !== 'file')) return 0;
      const n = nameIdle(paths, first, last);
      pfNext();
      return n;
    },

    /** Finding 1348: pieces of mounted files, [{path, offs?}] as preload() takes them, for a game that may begin soon.
     *  `now`: at once, several at a time beside the game's own reads; else after all other fetching. How many are asked for. */
    canFetchAhead() { return !!S.worker && !(navigator.connection && navigator.connection.saveData) && !ST.full && !(ST.cacheSlow && ST.store !== 'file'); },
    fetchAhead(items, now) {
      if (!this.canFetchAhead()) return 0;
      const files = [];
      for (const it of items) {
        const src = S.urlSrcs.get(it.path);
        if (!src || !src.pkey || !src.size) continue;
        const f = { url: src.url, pkey: src.pkey, key: src.key, size: src.size, offs: [] };
        for (const s of it.offs || Array.from({ length: Math.ceil(src.size / CHUNK) }, (_, i) => i * CHUNK)) if (s < src.size && !S.pfSeen.has(f.key + ':' + s) && (!S.cache.has(f.key + ':' + s) || bitsOwed(f.key, s))) f.offs.push(s);
        if (f.offs.length) files.push(f);
      }
      const n = files.reduce((a, f) => a + f.offs.length, 0);
      if (now && n) { for (const f of files) for (const s of f.offs) S.pfSeen.add(f.key + ':' + s); sendUrgent(files, []); }
      else { for (const f of files) for (const s of f.offs) S.later.push({ f, s }); pfNext(); }
      return n;
    },

    /** OT3-1679: the files of a cell the engine means to read before the border, and the textures they carry, behind no door's
     *  area and no trip: those may have named them long ago and still wait. A number for aheadHere(); 0: this browser
     *  keeps nothing or has no worker, so what is read early would stop the game. */
    readAhead(paths) {
      const id = ++S.nextId;
      if (!paths.some((p) => resolveVfs(p))) return id; // the player's own files, on their own disk
      if (!S.worker || isGone() || !keeps()) return 0;
      S.ahead.add(id);
      sendAhead(id, paths);
      return id;
    },
    /** All of it is here. Never, when a piece was lost: then the border reads it, as it would have. */
    aheadHere(id) { return !S.ahead.has(id) && !isGone() && keeps(); },

    /** Finding 924: is the place the player is about to be put in (tag 'arrival'), or a body (finding 927), here,
     *  its textures too? Yes when none was named, and when this browser can keep nothing (no file store, the cache given up as too slow;
     *  or no room left for more, finding 1088):
     *  waiting would only fetch it all twice. */
    arrived(tag = 'arrival') { return S.waits.has(tag) && !isGone() && keeps() ? 0 : 1; },

    // Which chunks the engine read while recording, as [{path, offs}] -- the list preload() takes.
    // Recording starts at init and ends with record(false) (index.html: when the boot is released).
    get chunk() { return CHUNK; },
    /** Finding 1930: the size of a mounted file (undefined: not mounted, or not the server's). */
    sizeOf(path) { const s = S.urlSrcs.get(path); return s && s.pkey ? s.size : undefined; },
    /** With ?startrec=1: [[path, position, length]] of every archive read so far. */
    startReads() { const at = new Map([...S.urlSrcs].map(([p, s]) => [s, p])); return (startReads || []).map(([s, pos, len]) => [at.get(s), pos, len]); },
    mounted(re) { return [...S.urlSrcs.keys()].filter((p) => re.test(p)); },
    // The same for the files inside the mounted archives, by VFS path (what prefetchPaths takes).
    // After the boot only: it reads the archives' directories, which the engine's start made local.
    packed(re) {
      const out = new Set();
      for (const p of S.urlSrcs.keys()) if (/\.bsa$/i.test(p)) for (const n of (bsaDir(p) || new Map()).keys()) if (re.test(n)) out.add(n);
      return [...out];
    },
    record(on) { if (on) S.rec = S.rec || new Set(); else if (S.rec) { S.recDone = S.rec; S.rec = null; } },
    /** Finding 925: the game has started (index.html, the loading screen goes): the content files' room is given back. The start's own bytes
     *  stay until they are on the device (OT3-2405); ?startkeep=0: they go here, as before. */
    started() {
      startMax = 0; S.partsOn = PART > 0 && (LRU_MAX <= 48 || !!PART_SET); startOver = true;
      if (/[?&]startkeep=0\b/.test(_q)) { bits.clear(); startBytes = 0; }
      for (const [k, l] of [...bits]) { bits.set(k, l.filter((e) => e[2])); bitsLetGo(k); }
      nearKept.length = nearBytes = 0; evict();
      if (S.worker && !/[?&]storeflush=1\b/.test(_q)) tell({ inPlay: 1 });
    },
    /** Finding 1210: the page is going away (index.html, pagehide): the memory of every piece is given back now, not at
     *  the browser's next collection. A page the browser brings back reads what it needs again. */
    release() {
      const held = [...S.cache.values()];
      for (const l of bits.values()) for (const b of l) held.push(b[1]);
      S.cache.clear(); S.held = 0; bits.clear(); startBytes = nearKept.length = nearBytes = 0;
      for (const s of S.slots) if (s.key) tell({ bite: s.gen, drop: 1 });
      S.slots = [];
      if (S.worker) {
        tell({ left: true });
        if (typeof addEventListener === 'function') addEventListener('pageshow', () => tell({ left: false }), { once: true });
      }
      for (const b of held) try { if (b.buffer.transfer) b.buffer.transfer(0); } catch (e) { /* the collection frees it */ }
      // Finding 1543: the worker ends with this page, before it has heard that: pieces it has not confirmed were downloaded again
      // at the next start. Not longer than LEAVE_MS (a browser waits half a second for a page that closes); none due: no wait.
      if (S.worker) for (const till = performance.now() + LEAVE_MS; Atomics.load(S.ctrl, 13) > 0 && performance.now() < till;);
    },
    bootSet() {
      const byUrl = new Map();
      for (const [path, src] of S.urlSrcs) byUrl.set(new URL(src.url).origin + new URL(src.url).pathname, path);
      const out = new Map();
      for (const k of (S.rec || S.recDone || [])) {
        const i = k.lastIndexOf(':'), u = new URL(k.slice(0, i)), path = byUrl.get(u.origin + u.pathname);
        if (!path) continue;
        if (!out.has(path)) out.set(path, []);
        out.get(path).push(+k.slice(i + 1));
      }
      return [...out].map(([path, offs]) => ({ path, offs: offs.sort((a, b) => a - b) }));
    },

    /** OT3-2208: the files inside the archives that were read while recording, by VFS path, first read first: what
     *  tools/play-order.mjs puts at the front. Only with ?startrec=1. The next recording starts empty. */
    recordedNames() {
      if (!S.recAt) return [];
      const at = new Map(), out = new Set();
      for (const [path, src] of S.urlSrcs) if (/\.bsa$/i.test(path)) at.set(src.key, [...bsaDir(path) || []].sort((a, b) => a[1][0] - b[1][0]));
      for (const k of S.recAt) {
        const i = k.lastIndexOf('@'), files = at.get(k.slice(0, i)), pos = +k.slice(i + 1);
        let lo = 0, hi = files ? files.length : 0; // the last file that starts at or before pos
        while (lo < hi) { const m = (lo + hi) >> 1; if (files[m][1][0] <= pos) lo = m + 1; else hi = m; }
        if (lo && pos < files[lo - 1][1][0] + files[lo - 1][1][1]) out.add(files[lo - 1][0]);
      }
      S.recAt.clear();
      return [...out];
    },

    /** OT3-2208: the pieces stored of ANOTHER VERSION of a mounted archive are thrown away: this page cannot read them (the version
     *  is part of their name) and they take up to 0.6 GB of the room the new ones need. Resolves with how many files went.
     *  `keep`: mounted paths whose other versions stay. */
    dropOld(keep = []) {
      const keys = [...S.urlSrcs].filter(([p, src]) => /\.bsa$/i.test(p) && src.pkey && !keep.includes(p)).map(([, src]) => src.pkey);
      if (!S.worker || !keys.length) return Promise.resolve(0);
      return new Promise((resolve) => {
        const id = ++S.nextId;
        S.preloads.set(id, (d) => { S.preloads.delete(id); ST.droppedOld = d.bytes; resolve(d.bytes); });
        tell({ dropOld: id, keys });
      });
    },

    // Swap in a freshly-signed URL for an already-mounted path. The read path is synchronous
    // (it blocks on the worker), so it cannot re-sign on a 403; instead the app renews each
    // locker URL on a timer, before expiry, by calling this.
    setUrl(path, url) {
      const src = S.urlSrcs.get(path);
      if (!src) return;
      src.url = new URL(url, location.href).href;
      if (S.texDir) tell({ texUrl: [src.pkey, src.url] });
    },

    // Mount a local `FileSystemFileHandle` at FS path `path` with known byte size. The handle
    // is posted to the worker once (keyed by a per-file id); reads slice bytes from disk on
    // demand — nothing is copied into browser memory up front.
    mountLocal(path, handle, size, stamp) {
      const id = S.nextId++;
      tell({ mountLocal: { id, handle } });
      const src = { id, size }; // size: the worker refuses a re-opened file that is not this one
      S.paths.set('id' + id, [path, true]);
      return makeNode(path, size, function (buffer, offset, length, position) {
        return readSync(src, 'id' + id, size, buffer, offset, length, position);
      }, stamp && size + '@' + stamp);
    },

    // Mount a Blob (e.g. a BSA held in the browser Cache API) at FS path `path`. Reads slice
    // bytes from the Blob on demand — a LOCAL read (disk-backed Cache blob), so no network and
    // no main-thread stall, unlike streaming from S3. The Blob is posted to the worker once.
    mountBlob(path, blob, size) {
      const id = S.nextId++;
      tell({ mountBlob: { id, blob } });
      const src = { id };
      S.paths.set('id' + id, [path, true]);
      return makeNode(path, size, function (buffer, offset, length, position) {
        return readSync(src, 'id' + id, size, buffer, offset, length, position);
      }, blob.lastModified && size + '@' + blob.lastModified);
    },
  };
})();
