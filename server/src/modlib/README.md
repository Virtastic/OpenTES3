# modlib: the shared mod rules (OT3-293)

The server's mod code (`core/mods.ts`, `core/mod-conflicts.ts`, `core/mod-archive.ts`, the admin
dashboard) and the browser's single-player mod manager (`play/spmods.js`, `play/mods.html`, loading
`dist/modlib.mjs` built by `npm run build` / `modlib-build.mjs`) both use this module. It has no Node
dependency, and `test/modlib-bundle.test.ts` enforces that. The server's output is pinned by
`test/modlib-characterisation.test.ts`. Every option below defaults to the server's behaviour.

## Exports

**path.ts**
- `normalisePath(p)`: backslashes become `/`, and `.` segments and doubled slashes are removed.
- `joinPath(...parts)`: joins with `/`, without doubled slashes.
- `dirOf(p)` / `baseOf(p)`: the parent folder / the last segment of a `/` path.
- `vfsKey(p)`: the case-folded key that OpenMW's VFS (and the conflict code) compares on.

**kinds.ts**
- `PLUGIN_EXT` / `ARCHIVE_EXT`: regexes for plugin files (.esp .esm .omwaddon .omwgame .omwscripts) and archives (.bsa .ba2).
- `FileKind`, `classifyFile(name)`: returns 'master' | 'plugin' | 'scripts' | 'archive' | null.
- `pluginRank(f)`: 0 for .esm/.omwgame, otherwise 1.
- `GROUNDCOVER_RE`, `isGroundcover(p)`: tri-state. An explicit `groundcover` true/false wins; otherwise the filename decides ("grass"/"groundcover").
- `groundcoverReason(p)`: 'set' | 'name' | 'none', i.e. why `isGroundcover` answered as it did.
- `codePointCompare(a, b)`: a string order that is the same in every engine and locale (case-folded first, then exact).
- `OFFICIAL_MASTERS`, `OFFICIAL_PAIRS`: the official masters and their BSAs, in load order.
- `isStockFile(f)`: true for a stock esm/bsa name.
- `SLUG_RE`, `isValidSlug(s)`, `slugify(name, now?)`: mod slugs.

**model.ts**
- `ModPlugin`, `InstalledMod`, `ModEntry`, `ModDoc`: the modlist.json model. The array order of `mods` is the load order.
- `ModOrigin` ('operator' | 'player'): optional on `InstalledMod.origin`. When it is absent, behaviour is the same as before origins existed.
- `modKey(m)`: a mod's identity in every report. It is `slug`, or `origin:slug` when the mod has an origin.
- `MODS_SUBDIR`, `emptyDoc()`, `shadowedStock(m)`, `Warn`.
- `parseModDoc(raw, warn?)`: turns parsed JSON into a ModDoc. It keeps `groundcover` true/false and `origin`.

**resolve.ts**
- `ModStack`, `ResolveOpts`, `resolveMods(doc, opts?, warn?)`: works out the data/content/groundcover/archive lines plus the collision, swap and refusal reports. Options:
  - `allowStockSwap`
  - `honourPluginOrder`: plugins load in doc order instead of all .esm first. Masters still come before their dependents.
  - `modDir(m)`: chooses a mod's data= directory.
- `defaultModDir(m)`: `mods/<slug>`, or `mods/<origin>/<slug>` for a tagged mod.
- `orderByMasters(files, declared)`: puts each file after its masters. The sort is stable.
- `MasterOrder`, `orderByMastersReport(files, declared)`: the same order, plus `cycle` when a master cycle exists. resolveMods logs `mods.master_cycle`.
- `CfgOpts`, `cfgLines(stack, o)`: the cfg lines, laid out as the server's peer cfg lays them out.
- The comment block at the top of resolve.ts lists the known surprising behaviours that are kept on purpose.

**base.ts**
- `BaseLoadOrder`, `BaseOrderOpts`, `baseLoadOrder(names, order?, opts?)`: the base game's load order. `honourOrder` keeps the given order instead of re-tiering .esm first.

**esm.ts**
- `MAX_HEADER`, `TES3_HEAD`, `tes3BodySize(head)`, `parseMasters(bytes)`: read the masters from a TES3 header.

**fs.ts**
- `ModFsEntry`, `ModFs`: a file-system interface that the caller supplies.
- `readPluginMasters(fs, path)`: reads a plugin's masters through a `ModFs`.
- `listTree(fs, root?)`: lists a tree through a `ModFs`.

**masters.ts** (flat plugin lists)
- `MissingMaster`, `missingMasters(doc, baseContent)`: the dashboard's save-time check, which ignores order.
- `OrderedPlugin`, `MastersReport`, `checkMasters(order, base)`: reports missing and misordered masters.
- `FixOrderResult`, `fixOrder(order, base)`: a stable, minimal reorder. It fails with missing-master or cycle.

**doc.ts** (whole docs)
- `docPluginOrder(doc)`: the flat plugin order as listed, with each entry tagged by its `mod` key.
- `DocMastersReport`, `checkDoc(doc, base)`: `checkMasters` run over a doc. Results are keyed by mod and plugin, and each misorder names the mod that holds the master.
- `FixDocResult`, `fixDocOrder(doc, base)`: reorders plugins inside each mod, then moves whole mods as little as possible. It fails with 'missing-master', 'cycle', or 'split'. 'split' means only splitting a mod around another mod could fix the order; the mods and edges involved are returned.
- `MergeOpts`, `MergeResult`, `mergeDocs(operator, player, opts?)`: tags each mod with its origin, puts operator mods first unless `order` (a list of modKeys) says otherwise, and applies the `operatorEnabled` switches. Duplicates are matched by (origin, slug).

**conflicts.ts**
- `Conflict`, `pairConflicts(mods)`: the pairs of mods that share files. Mods are named by `modKey`.
- `fileSet(files)`: the case-folded set of a file list.
- `FileWinner`, `fileWinners(mods)`: for each contested path, which mod's copy wins. Mods are named by `modKey`.

**roots.ts**
- `Candidate`, `Listed`, `FindOpts`, `findDataFolders(entries, opts?)`: finds the data folders inside an archive listing. `deterministic: true` sorts with `codePointCompare` instead of `localeCompare` (the browser should pass it).
