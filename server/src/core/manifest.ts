// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Content policy gate. The world's canonical manifest is pinned from the sim peer
// (setAuthoritative). "names" compares name+order, "strict" adds per-file sha256 from the
// server's own files, "off" skips the check. The adopt-first fallback in check() (first
// player defines the list) is reached only by the peerless test host (testhost.ts): a
// deployment refuses players until the list is pinned (connection.ts, OT3-30/OT3-278).

import type { ManifestEntry } from '../proto/session';
import { log } from '../log';
import { describeEdition } from './editions';

type ContentCheck = { ok: true } | { ok: false; detail: string };

export class ContentGate {
  private canonical: ManifestEntry[] | null = null;
  private holders = 0;
  // Set when the SERVER owns the world's data (tier 2). The canonical list then comes from
  // the sim peer — a real engine running the server's data, so its content list is computed
  // by the same code as every player's — and is never adopted from a client nor dropped when
  // the server empties.
  private authoritative = false;
  private fromPeer = false;

  constructor(private readonly mode: 'strict' | 'sizes' | 'names' | 'off') {}

  /** OT3-278 (editions): size by LOWERCASED content-file name of the SERVER's own copies (the
   *  world's edition). A client that reports a size (an own-files boot: the page knows it) is
   *  compared with it: 'names' logs content.edition_mismatch and admits, 'sizes' and 'strict'
   *  refuse with a message naming the file and the expected edition. Size 0 = unknown, never
   *  compared (every streamed boot, and clients older than this). */
  sizes?: () => ReadonlyMap<string, number>;
  private editionWarned = new Set<string>();

  private diffEdition(got: ManifestEntry[]): string | null {
    const sizes = this.sizes?.();
    if (!sizes || sizes.size === 0) return null;
    const bad: string[] = [];
    for (const g of got) {
      const want = sizes.get(ContentGate.key(g.name));
      if (!g.size || want === undefined || g.size === want) continue;
      bad.push(`${g.name}: yours is ${describeEdition(g.name, g.size)}, this world runs ${describeEdition(g.name, want)}`);
    }
    if (!bad.length) return null;
    if (this.mode === 'names') {
      const k = bad.join('|');
      if (!this.editionWarned.has(k) && this.editionWarned.size < 100) {
        this.editionWarned.add(k);
        log('warn', 'content.edition_mismatch', { files: bad, note: '[content] enforce = "names" admits it; interiors, NPCs and quests may be wrong for this player' });
      }
      return null;
    }
    return `${bad.join('; ')}. This world needs the same edition of Morrowind as the server; play with the server's game files instead of your own, or ask the operator`;
  }

  /** Backlog 299: sha256 by LOWERCASED content-file name, computed from the SERVER's own
   *  files (gamedata.ts hashContentFiles) when the peer's manifest is pinned. The peer, like
   *  every engine client, reports no hashes (net.lua cannot read files), so without this an
   *  authoritative entry had nothing for 'strict' to compare a client's report against.
   *  Read lazily, at pin time, so the suite's hundreds of servers never hash anything. */
  hashes?: () => Map<string, string>;

  /** Stock content files this world REPLACES with a community copy: lowercased name -> the
   *  mod's name. Read per check so a dashboard change lands without a restart. A swap keeps the
   *  file's name and position, so names/size/order cannot see it -- a client that reports a
   *  hash for one is compared against the world's copy in every mode but 'off' (a client that
   *  reports none is served the swap by the server's own data, or is what 'strict' is for). */
  swapped?: () => Map<string, string>;

  // NOTE: MOP + Project Atlas ship as the streamed asset-pack BSA (play/index.html
  // mountAssetPack), a fallback-archive present in BOTH single-player and multiplayer via
  // the data source — NOT as content plugins. So they never appear in this manifest
  // (core.contentFiles.list is content= only) and need no special-casing here. The gate
  // compares actual content plugins, which is the only thing two players can disagree
  // about that changes the simulation.
  /** The session's canonical list (pinned, or adopt-first on the peerless test host); null = none (mode off, empty). */
  get sessionList(): readonly ManifestEntry[] | null {
    return this.canonical;
  }

  get isAuthoritative(): boolean {
    return this.authoritative;
  }

  // Tier 2: pin the world's content list. Called once the sim peer reports its manifest.
  //
  // Deriving this list server-side is NOT possible and the attempt was measured: a real
  // client sends `builtin.omwscripts#0, openmw-template.omwgame#1, ...`, and both of those
  // live in the ENGINE's resources, not in the game data folder. Any folder scan or cfg
  // parse would omit them and refuse 100% of clients.
  /** True once the live peer (not a list remembered from an earlier boot) set the pin. */
  get peerPinned(): boolean {
    return this.fromPeer;
  }

  setAuthoritative(entries: ManifestEntry[], fromPeer = true): void {
    this.fromPeer = fromPeer;
    const hashes = this.hashes?.() ?? new Map<string, string>();
    this.canonical = entries.map((e) => {
      const sha256 = e.sha256 || hashes.get(ContentGate.key(e.name));
      return { ...e, ...(sha256 ? { sha256 } : {}) };
    });
    this.authoritative = true;
    log('info', 'content.authoritative', { files: entries.map((e) => e.name).join(',') });
  }

  // On ok the caller owns one hold and must release() it on disconnect.
  check(manifest: ManifestEntry[]): ContentCheck {
    if (this.mode === 'off') {
      this.holders++;
      return { ok: true };
    }
    const swapMismatch = this.diffSwapped(manifest);
    if (swapMismatch) return { ok: false, detail: swapMismatch };
    const editionMismatch = this.diffEdition(manifest);
    if (editionMismatch) return { ok: false, detail: editionMismatch };
    // 'strict' additionally compares per-file sha256. Names-and-order alone catches a player
    // ADDING SuperSword.esp or REMOVING Tribunal.esm, but not one who edits Morrowind.esm in
    // place to buff an item — same name, same index. Hashes close that.
    if (this.mode === 'strict' && this.canonical !== null) {
      const hashMismatch = this.diffHashes(this.canonical, manifest);
      if (hashMismatch) return { ok: false, detail: hashMismatch };
    }
    if (this.canonical === null) {
      // Adopt-first: the peerless test host only.
      // Never reached once setAuthoritative has run.
      this.canonical = manifest.map((e) => ({ ...e }));
      this.holders++;
      return { ok: true };
    }
    const mismatch = this.diff(this.canonical, manifest);
    if (mismatch) return { ok: false, detail: mismatch };
    this.holders++;
    return { ok: true };
  }

  release(): void {
    if (this.holders > 0) this.holders--;
    // An authoritative list belongs to the WORLD, not to whoever happens to be connected, so
    // an empty server must not forget it. Tier 1 still re-canonicalizes on the next player.
    if (this.holders === 0 && !this.authoritative) this.canonical = null;
  }

  private diffSwapped(got: ManifestEntry[]): string | null {
    const swaps = this.swapped?.();
    if (!swaps || swaps.size === 0 || this.canonical === null) return null;
    const byName = new Map(got.map((e) => [ContentGate.key(e.name), e]));
    const bad: string[] = [];
    for (const w of this.canonical) {
      const mod = swaps.get(ContentGate.key(w.name));
      const g = byName.get(ContentGate.key(w.name));
      if (mod === undefined || !w.sha256 || !g?.sha256 || g.sha256 === w.sha256) continue;
      bad.push(`${w.name} (this world runs the community copy from ${mod})`);
    }
    return bad.length
      ? `${bad.join('; ')} — your copy differs; play on the server's own game data, or ask the operator for the file`
      : null;
  }

  // Per-file integrity, only under 'strict'. Runs AFTER diff() has established that the two
  // lists hold the same files in the same order, so this compares like with like.
  //
  // A client that reports NO hashes is refused under strict — it must not silently degrade to
  // names, because a client that cannot (or will not) hash is exactly the one most likely to
  // have been modified. Under 'names' the same client is fine; that is what names means.
  private diffHashes(want: ManifestEntry[], got: ManifestEntry[]): string | null {
    const byName = new Map(got.map((e) => [ContentGate.key(e.name), e]));
    const unhashed: string[] = [];
    const tampered: string[] = [];
    for (const w of want) {
      // The server side may legitimately lack a hash (tier 1, or a file it cannot read).
      // Nothing to compare against, so nothing to refuse on.
      if (!w.sha256) continue;
      const g = byName.get(ContentGate.key(w.name));
      if (!g) continue; // diff() already reported the missing file, with a better message
      if (!g.sha256) unhashed.push(w.name);
      else if (g.sha256 !== w.sha256) tampered.push(w.name);
    }
    if (tampered.length) {
      // Names, never the hash pair — "expected a1b2… got c3d4…" tells a player nothing.
      return `${tampered.join(', ')} ${tampered.length === 1 ? 'does' : 'do'} not match this `
        + "world's copy — reinstall or verify your game files";
    }
    if (unhashed.length) {
      return 'this world verifies game files and your client did not report them'
        + ' — update your client';
    }
    return null;
  }

  // Content file names are case-INSENSITIVE: they come from a Windows-era game, OpenMW
  // resolves them that way, and the client reports whatever case the player's filesystem
  // happens to hold. Comparing raw strings produced the self-contradicting refusal "your game
  // is missing Morrowind.esm; your game has extra content: morrowind.esm".
  private static key(name: string): string { return name.toLowerCase(); }

  private diff(want: ManifestEntry[], got: ManifestEntry[]): string | null {
    // Player-facing first: name the FILES that differ, because "load-order mismatch at
    // position 3" tells a player nothing they can act on. The positional detail below still
    // runs for anything the set difference cannot explain (pure reordering).
    const wantNames = new Set(want.map((e) => ContentGate.key(e.name)));
    const gotNames = new Set(got.map((e) => ContentGate.key(e.name)));
    const missing = want.filter((e) => !gotNames.has(ContentGate.key(e.name))).map((e) => e.name);
    const extra = got.filter((e) => !wantNames.has(ContentGate.key(e.name))).map((e) => e.name);
    if (missing.length || extra.length) {
      const runs = want.map((e) => e.name).join(' + ');
      const parts: string[] = [];
      if (missing.length) parts.push(`your game is missing ${missing.join(', ')}`);
      if (extra.length) parts.push(`your game has extra content: ${extra.join(', ')}`);
      return `this world runs ${runs}; ${parts.join('; ')}`;
    }

    for (let i = 0; i < Math.max(want.length, got.length); i++) {
      const w = want[i];
      const g = got[i];
      if (!w) return `unexpected extra content file "${g!.name}" at position ${i}`;
      if (!g) return `missing content file "${w.name}" at position ${i}`;
      if (ContentGate.key(w.name) !== ContentGate.key(g.name))
        return `load order differs: expected "${w.name}" at position ${i}, got "${g.name}"`;
      // Size is only comparable when BOTH sides report one. Clients always send 0 because
      // Lua cannot read file sizes (net.lua buildManifest), so comparing against a real
      // server-side size would refuse every client. Same idiom as EngineGate's empty hash.
      if (w.size !== 0 && g.size !== 0 && w.size !== g.size)
        return `size mismatch for "${w.name}": expected ${w.size}, got ${g.size}`;
      if (w.idx !== g.idx)
        return `load order differs for "${w.name}": expected position ${w.idx}, got ${g.idx}`;
    }
    return null;
  }
}

// Engine-hash gate with the same adopt-first lifetime as ContentGate. An empty client
// hash is unverifiable and always passes (logged).
export class EngineGate {
  private canonical: string | null = null;
  private holders = 0;

  /** `pin` makes the canonical hash an OPERATOR statement instead of a race.
   *
   *  Adopt-first-canonical is fine for `warn` — it answers "is this session consistent?" — but
   *  as a security control it is backwards: the FIRST client to arrive defines what every later
   *  client is compared against, so on an empty server an attacker's build becomes the standard
   *  and every honest player is the mismatch. When we build and serve the engine ourselves we
   *  already know the answer, so we state it. */
  constructor(
    private readonly mode: 'warn' | 'refuse' | 'off',
    private readonly pin: string = '',
  ) {
    if (pin !== '') this.canonical = pin;
  }

  check(hash: string): { ok: true } | { ok: false; detail: string } {
    if (this.mode === 'off') {
      this.holders++;
      return { ok: true };
    }
    // AN ABSENT HASH IS NOT A PASS IN REFUSE MODE. It used to be: the guard read
    // `mode === 'off' || hash === ''`, so any client could skip the check entirely by declining
    // to identify itself — which made `refuse` decorative against the only party it exists to
    // stop, while still catching honest players running a stale build. An operator choosing
    // `refuse` is saying "only my engine connects", and something that will not say what it is
    // cannot be that.
    //
    // `warn` keeps the exemption on purpose: an unstamped local dev build legitimately sends '',
    // and warn's job is to report, not to gate.
    if (hash === '') {
      if (this.mode === 'refuse') {
        return { ok: false, detail: 'this server requires an identified engine build; yours sent no version' };
      }
      log('debug', 'engine.hash_absent', {});
      this.holders++;
      return { ok: true };
    }
    if (this.canonical === null) {
      this.canonical = hash;
      this.holders++;
      return { ok: true };
    }
    if (this.canonical !== hash) {
      if (this.mode === 'refuse')
        return { ok: false, detail: `engine hash ${hash} differs from session's ${this.canonical}` };
      log('warn', 'engine.hash_mismatch', { got: hash, canonical: this.canonical });
    }
    this.holders++;
    return { ok: true };
  }

  /** Finding 1497: the word an old build is refused with. A tab of the version before this release stands in a box at
   *  BAD_ENGINE until the player thinks of F5; at BAD_CONTENT it reloads itself, once, and gets the new version. Later
   *  versions reload at BAD_ENGINE (OT3-1962), so no other build belongs in this list. */
  static refusal(hash: string, detail: string): { code: 'BAD_ENGINE' | 'BAD_CONTENT'; detail: string } {
    return hash === '541aa95e601e' ? { code: 'BAD_CONTENT', detail: 'the game was updated' } : { code: 'BAD_ENGINE', detail };
  }

  release(): void {
    if (this.holders > 0) this.holders--;
    // A PINNED canonical is the operator's, not the session's, so an emptying server must not
    // forget it — otherwise the pin would silently degrade to adopt-first the moment the last
    // player logged out, which is exactly when an attacker would arrive first.
    if (this.holders === 0 && this.pin === '') this.canonical = null;
  }
}
