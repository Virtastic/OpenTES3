# Data release: tables, stamps and editions (DRAFT for the maintainer to approve)

The server runs on a **table set** generated from the game data: the phase tables (which refs
and stages are per-character), `script-classes.json`, `content-table.json` (items, spells, races,
classes, and on later branches effects, item maxima, quest items, faction ranks) and
`tables-stamp.json`. A set describes **one ordered content list**. Deploy it on a world with
another load order, another edition of Morrowind.esm, or a server that expects a newer schema,
and the per-character world silently goes off or is mis-keyed. Since OT3-278 that is detected
and, by default, refused.

## What to do before every deploy

1. **Pick the load order.** The peer's `content=` lines: the masters the base-game page enables,
   then the mods page's plugins (resolveMods). The server derives this list itself
   (`src/core/tables.ts tableContentList`).
2. **Build every table from it, with one command.**
   - Image (vanilla): `MWDATA_DIR=<Data Files> deploy/build-prod.sh`. The peer image's
     `phase-tables` stage runs `tools/build-tables.sh` over the three retail masters (engine order;
     any other plugin in that folder is ignored) and stamps the set with the git commit.
   - Modded world: on the dashboard, **Mods > Regenerate tables for the current load order**
     (`POST /admin/api/tables/regenerate`). It builds into `<shared>/tables/build-<time>/` and
     swaps `<shared>/tables/current` atomically; **restart the world** to load it.
   - By hand: `sh server/tools/build-tables.sh "<Data Files>" <out> --content-list <file>
     [--encoding win1252] [--build-id <id>]`, a list of paths one per line, in load order.
     Then point `OMW_PHASE_TABLES` at `<out>`.
3. **Verify the image.** `deploy/lib/verify-images.sh` (run by build-prod.sh and
   deploy-compose.sh) checks: every phase table exists and is non-empty; `content-table.json`
   has items, spells, races and classes; the stamp's schema is one this image's server reads;
   the stamp's content list names Morrowind.esm.
4. **Check the scan's counts against the last release** (the build prints them): StartScript
   unresolved 0, cycles 0, refEffects unresolved 193 (119 not-placed / 45 info-no-actor /
   29 script-no-object) for vanilla, and the run-class counts. The JSON is sorted, so a diff
   against the last set is reviewable. A `WARNING script <id>: its text differs` line means a
   hand override (`script-class-overrides.json`) was written for another script text: review it.
5. **After boot, read the log:**
   - `content_table.stamp` shows the set (schema, tool, built time, content list, encoding).
   - `content_table.loaded` shows counts, not "unchecked", with `source: generated`.
   - None of these: `content_table.stamp_mismatch`, `content_table.unstamped`,
     `content_table.missing`, `content_table.sections_missing`, `phase_tables_missing`,
     `_incomplete`, `bad_*`, and no `players.content_remapped` unless you meant to change the list.
   - The admin overview (`GET /admin/api/overview`, field `tables`) shows the same: `stamp`,
     `problems`, `current` (the load order now), `matchesCurrent`, `missingSections`,
     `refusingPlayers`.
6. If the list changed, run the README's `migrate-quest-facts` / `repair-fact-keys` dry runs
   with the new tables.
7. Record the stamp (it holds the sha256 of every content file and every table) in the
   release notes.

## Reading `tables-stamp.json`

| field | meaning |
|---|---|
| `schema` | the generator schema (`server/tools/tables-schema.json` `generator`). The server reads `serverMin..serverMax` from the same file. |
| `tool` | the build id (build-prod.sh passes the git commit, `-dirty` for a dirty tree; the dashboard passes `server-<version>`) |
| `builtAt` | ISO time of the build |
| `encoding` | the code page the text was decoded with (`win1252`, `win1250`, `win1251`) |
| `content` | the content files, in load order: `name`, `size`, `sha256` |
| `tables` | sha256 of every table file in the set (a hand edit shows) |

`content-list.txt` beside it is the resolved list every generator read (absolute paths).

**Bump `generator` in `tables-schema.json` whenever a generator's output changes shape or
meaning.** Raise `serverMin` when the server starts relying on the new field, so older sets are
refused by name instead of silently degrading.

## What each error means

| log event | meaning | fix |
|---|---|---|
| `content_table.stamp_mismatch` "schema N is older than this server reads" | tables from an older generator | regenerate all tables |
| "... newer than this server reads" | tables from a newer server's tools | deploy the matching server, or regenerate with this one's tools |
| "the world loads X, which the tables were not built with" | a mod was added (or an expansion enabled) since the build: X's quests run SHARED | regenerate for the current load order |
| "the tables were built with X, which the world does not load" | a mod was removed, or the tables were built on another data dir | regenerate |
| "same plugins, different load order" | the order changed: ref keys point at the wrong files | regenerate |
| "X is A bytes here, B when the tables were built" | another edition or a patched file | regenerate on this data, or restore the data the tables were built on |
| "tables decoded as A, the world runs B" | `[content] encoding` differs from the build's `--encoding` | regenerate with the right encoding |
| `content_table.unstamped` | a set built before stamps existed | regenerate (it still runs, but nothing can check it) |
| `content_table.missing` | no content-table.json anywhere: item, spell, chargen, cure, item-max, quest-item and faction checks are all off | rebuild the image with `--build-context mwdata`, or regenerate |
| `content_table.sections_missing` | the file lacks a section this server reads; the log lists which feature silently degrades | regenerate with this server's tools |
| `content_table.operator_sections_ignored` | `<shared>/content-table.json` carries generated sections; the set's own are used | remove them from the operator file |

With `[phases] requireMatchingTables` (default true; false under `[login] allowHarnessAuth`) any
`stamp_mismatch` refuses joining players with `SHUTDOWN` "This world is closed for maintenance:
its quest tables do not match its game files". An unstamped set is logged, not refused.

## Editions

The world runs the server's own copy of the masters. Players reach it two ways:

- **Streamed** (the server's own files, after an ownership check): always the world's edition.
- **Own files** ("use your Morrowind files"): the page now reports each content file's size in
  the manifest. `[content] enforce`:
  - `names` (default): another edition is admitted and logged (`content.edition_mismatch`).
    **Recommended for the 2026-11-16 playtest**: no genuine owner is locked out, and the log
    shows who runs another edition.
  - `sizes`: another edition is refused with a message naming the file and the edition the world runs.
  - `hashes` (`strict`): per-file sha256 as well.
- **Locker upload** (ownership proof): the upload must hash-match a known release: the server's
  own copies (`vanilla-manifest.json`, regenerated when the server's data changes),
  `[locker] esmHashes`, or (OT3-643, `[locker] acceptKnownEditions`, on by default) every master
  catalogued with a hash in `server/src/core/editions.ts`: English, French and German GOTY. A
  localized copy is a **proof only**: the player plays on the server's own (English) data, and
  the upload wizard says so (`/locker/needed` `editions`). A refusal logs the edition by size
  (`locker.refused_esm`) and tells the player every accepted edition by name and size.

### Adding an accepted edition

1. Get the three masters from a genuine install of that release (never from a download site),
   or the store's public depot manifest (GOG's lists each file's size and MD5; see below).
2. `sha256sum Morrowind.esm Tribunal.esm Bloodmoon.esm` and note the sizes.
3. Add `"Morrowind.esm:<sha256>"` (and the others) to `[locker] esmHashes`, or
   `"Morrowind.esm:md5:<md5>:<size>"` when only an MD5 is known (the server hashes the uploaded
   bytes with both). For every server: add the edition with its `hashes` to
   `server/src/core/editions.ts` (accepted by default through `acceptKnownEditions`).
4. For own-files play with `enforce = "sizes"` the world must run the SAME edition: a
   localized edition renames interior cells, so it needs its own world built on its own data
   (`[content] encoding` set to its code page, tables regenerated). Do not mix editions in one world.
5. Add the release's sizes to `server/src/core/editions.ts` and `wasm-build/data-edition.json`
   so messages and the harness can name it (sizes only; never game content in the repo).

### Collected hashes (OT3-156)

Measured from the maintainer's `play/mwdata` (sizes match `data-edition.json`'s English GOTY 1.6.1820, the one build Steam, GOG and the GOTY disc all ship):

| File | Size | SHA-256 |
|---|---|---|
| Morrowind.esm | 79837557 | `5c3c8c2cbd20e25901b59b3ece33d36b7ef0e3d60ad8d11828bcc61a5ead1647` |
| Tribunal.esm | 4554200 | `bc7345f1df41388401cbcca1e32e4497f04efda2de5f4418651a0b6b1798000d` |
| Bloodmoon.esm | 9631798 | `bd27090d0e6ad4c1bf1abc83f1a2dac56fcc82cae7bfe8263c413fb301801357` |

A server running this edition already accepts these (its own copies); they are also catalogued
in `server/src/core/editions.ts`, so a server running another edition admits English GOTY owners
too (`acceptKnownEditions`).

**From GOG's public depot manifests (OT3-643).** GOG's Morrowind GOTY (product 1435828767,
1.6.1820; gen-1 build 48337741016460508 of 2015 and gen-2 build 58079389027822550 of 2024 carry
the same bytes) ships three languages. Sizes and MD5s as the manifests list them
(`cdn.gog.com/content-system/v1/manifests/1435828767/windows/46886702/<depot>.json`, and the gen-2
`content-system/v2/meta` files); all are in `editions.ts` and accepted by default:

| Edition | File | Size | MD5 |
|---|---|---|---|
| English (GOG, en-US) | Morrowind.esm | 79837557 | `8bb62fbd41ce4563fa7961f03a5f43ee` (the maintainer's copy above) |
| | Tribunal.esm | 4565686 | `a4af4712efd0a184c2a91305f5fde672` (**not** the maintainer's 4554200-byte file, MD5 `29397a80329bf998c0c1a3c522396b51`) |
| | Bloodmoon.esm | 9631798 | `13f1de00f34c4df2fce9253b0356f5c5` (the maintainer's copy) |
| French (GOG, fr-FR) | Morrowind.esm | 80681814 | `b6ca649748c4b003e9ef77151703fd8a` |
| | Tribunal.esm | 4697358 | `f57627c10e3eaee374fb10aa5dd85fe3` |
| | Bloodmoon.esm | 10015689 | `2243c9facc2c972225f157e8970697f5` |
| German (GOG, de-DE) | Morrowind.esm | 80640776 | `823a1667dd33bee74439ad75d0e187b3` |
| | Tribunal.esm | 6069165 | `ed9e4c9db561005555fa58478d9e5117` |
| | Bloodmoon.esm | 9797295 | `87531567da88724077ccf38c90b80079` |

So Steam, GOG and the disc are **not** all byte-identical: GOG's English Tribunal.esm differs from
the maintainer's. Before OT3-643 a GOG English owner was refused at Tribunal.esm unless production
`esmHashes` listed it. The SHA-256 of each GOG file is logged the first time a player proves with
it (`locker.esm_verified` `by=md5`, `sha256`); copy it into this table then.

**Still missing, needs a genuine copy or a public manifest of each:** the original 2002 retail
disc (Morrowind 1.2.0722 / Tribunal 1.0 / Bloodmoon 1.0 unpatched), the Official Plugins-patched
variants if their bytes differ from 1.6.1820, the Steam copy (confirm it is the maintainer's), and
the localized editions GOG does not sell: Spanish, Italian, Polish, Russian (1C) and Czech. Their
owners are refused with a message naming the accepted editions.

### Tester-facing text (for the playtest invite)

> You need Morrowind with Tribunal and Bloodmoon (the Game of the Year edition, from Steam, GOG
> or the GOTY disc; an English, French or German copy proves you own it, and everyone plays the
> server's English game). If you choose "use your own files" and your copy is a different
> release (the original non-GOTY version, or a translated one), you can still join this
> playtest, but some interiors, people and quests may be wrong for you. If that happens, tell us
> which release you have, and play with the server's files instead.

## Other data risks

- **Streamed-file cache.** The browser caches streamed chunks (OPFS) under a URL versioned
  `?v=<size>.<mtime>`, not a content hash. Replacing a BSA or mod file with a different one of
  the same size while keeping the mtime (a restore, `rsync -a`/`-t`) serves a mix of old and
  new chunks: corrupt meshes or a crash. When swapping data, make sure the mtime changes
  (`touch` the file). A content-hash version (from mwdata-manifest.json, computed once per file
  at boot) is the fix; not done (OT3-278 finding 10).
- **Lua mods** run unreviewed on every browser and the peer: see server/README.md and
  `[mods] allowLua`.
- **Patch mods** that replace a vanilla script under its id: the table build warns when a hand
  override was written for another text (script-classes.json `textHash`).

## Compatibility statement (draft for publication)

- **Copies of Morrowind:** you need Morrowind GOTY (Morrowind + Tribunal + Bloodmoon, all three)
  in the English edition, the same release as the server's. Uploads are accepted only for
  releases the server knows (today: the server's own). Other releases (the original non-GOTY
  version, the German/French/Russian/Polish editions) are not supported yet; with "own files"
  they may load, but the world will be wrong.
- **Bethesda's official plugins:** not supported in multiplayer unless the server runs them too.
- **Mods:** only the mods the server installs apply; your own plugins are refused by the content check.
  - Texture, mesh and sound replacers (no .esp) are visual only and safe.
  - Plugins that add quests, NPCs or items are experimental: the server must regenerate its
    tables for them, and until it does their quests are shared by everyone.
  - Mods that patch vanilla scripts or refs (patch collections) and landmass mods (Tamriel
    Rebuilt scale) are not supported.
  - Mods that need the Morrowind Code Patch do not work (OpenMW is not the original engine).
  - OpenMW Lua mods are not supported.
