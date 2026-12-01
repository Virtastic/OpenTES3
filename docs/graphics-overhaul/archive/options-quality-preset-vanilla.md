# A graphics quality preset inside Morrowind's own Options menu (vanilla style, no HUD)

Area: settings UI, tiers, realism track delivery. Priority: **P2** (the preset and its plumbing; it is how a
player with a GPU-bound machine reaches a lower tier without a URL), **P3** (the localisation clean-up of the web
build's own Options strings). Researched 2026-12-01 (sixteenth standing agent, pass 19): the settings window and its
layout on `OpenTES3` (`openmw/apps/openmw/mwgui/settingswindow.cpp`, `openmw/files/data/mygui/openmw_settings_window.layout`),
`RenderingManager::processChangedSettings` (which keys apply live), the page's tier choice and defaults layer
(`play/index.html` :3137-3470), the OMWEngine l10n strings, and the retail Morrowind.esm GMSTs. Related: OT3-1134
(GPU-aware tier), OT3-1127 (dynamic resolution), `budget-realism-per-tier-combined.md` (why a player needs this),
the maintainer's clean-HUD rule (no added HUD hints, overlays, meters or buttons; this lives in the Options menu only).

## Current state

- **The tier is invisible and fixed.** The page picks `low|mid|high` at boot from `navigator.deviceMemory` and the
  core count (`play/index.html:3137`), writes its keys into the engine's **defaults layer** (`/settings.cfg`), and the
  player's saved Options (IDBFS `/userdata/config/openmw/settings.cfg`) sit on top. Only `?tier=` changes it. A live
  player on an Intel UHD 630 runs `tier=high` (`perf-low-tier-laptops.md`) and has no way to ask for less.
- **What the Options menu already offers** (Video tab, two inner tabs):
  - *Video*: the resolution list, which on the web is a scene render-scale ladder ("Full (100%)", "High (75%)",
    "Half", "Third", "Quarter", built in `settingswindow.cpp` :404-431); window mode; VSync; post-processing on/off;
    field of view; gamma.
  - *Detail Level*: texture filtering, anisotropy, view distance, "Anti-aliasing (SSAA)" Off / 1.5x / 2x, and since
    OT3-1068 an "Edge anti-aliasing" check button.
  - *Water* and *Lights* tabs: the engine's own (water shader, refraction, reflection detail, rain ripples; max
    lights, light distance, interior brightness, a Reset button).
- **Three of those labels are hard-coded English** in the layout ("Anti-aliasing (SSAA)", its "Off/1.5x/2x" items,
  "Edge anti-aliasing") and the five render-scale names are English in C++. Every other caption goes through l10n
  (`#{OMWEngine:...}`) or the game's own GMSTs (`#{sName}`), so a French or German retail install shows English there.
- **Which keys apply live** (`processChangedSettings`): field of view, resolution and `internal render scale`,
  `viewing distance`, texture filter/mipmap/anisotropy, every `[Water]` key, interior brightness, the lighting
  defines (`max lights`, falloff, clamp: a shader recompile), `antialiasing` (the web's SSAA, through
  `window.__omwSetSSAA`) and post-processing on/off. **Not live:** every `[Shadows]` key (resolution, cascades,
  distance, fade, object shadows), `object paging min size`, the streamfs LRU (page), and the realism track's boot
  keys (scene format, generated normal maps, groundcover, higher-resolution textures).
- **The game ships the words.** Morrowind.esm has `sQuality` ("Quality"), `sDetail_Level` ("Detail Level"), `sLow`,
  `sMedium`, `sHigh`, `sOn`, `sOff`, `sNear`, `sFar`, `sShadowText` ("Real-time Shadows") and `sOK`, translated in
  every retail language. OMWEngine already has `ChangeRequiresRestart` ("This change requires a restart to take
  effect.") and `Interface:Reset`. Only "Auto" and "Custom" are missing.

## The design

One control, at the top of *Video > Detail Level*, in the vanilla widgets (MW_ComboBox, NormalText caption,
SandText values), nothing anywhere else:

```
 Quality                                   <- #{sQuality}, NormalText
 [ Auto (High)            v ]              <- MW_ComboBox: Auto (<tier>) / #{sLow} / #{sMedium} / #{sHigh} / Custom
 Texture Filtering                         <- the existing widgets, moved down 58 px (the tab is 390 high,
 [ Trilinear              v ]                 its content ends at 258: it fits without a scroll)
 Anisotropy: 16
 ==========================
 View Distance ...
 Anti-aliasing (SSAA) ...
 [x] Edge anti-aliasing
```

- **Auto (High)** shows what the page chose (memory, and the GPU once OT3-1134 lands). It is the default.
- **Low / Medium / High** set every key the tier owns (the TIER table: view distance, paging min size, shadow
  resolution, cascades, distance, fade, object shadows, water RTT size, actors range, LRU; and each realism item's
  per-tier key from the archived realism note's target table, as each item lands).
- **Custom** is never chosen; it is *derived*: when the current values of the preset's keys match no preset, the box
  shows Custom. Moving the view distance slider shows Custom at once; moving it back shows the preset again.
- **When a choice changes a key that is not live**, one vanilla message box: `#{OMWEngine:ChangeRequiresRestart}`
  with `#{sOK}`. The page never reloads by itself (in multiplayer a reload is a reconnect); the change applies on the
  next visit, and the live keys apply now.
- Nothing is added to the HUD: no frame meter, no "your GPU is slow" hint, no toast. A player who needs it finds it
  where Morrowind players look, in Options.
- The resolution ladder stays the player's own control (it is the strongest GPU lever: 75% halves nothing but cuts
  44% of the pixels); with dynamic resolution (OT3-1127) the ladder's top entry becomes "Auto" in the same style.

**Where the state lives.** The preset name is stored twice: as `[Video] web quality preset` (`auto|low|mid|high`,
user layer, so it survives like any option) and mirrored to `localStorage['omw.quality']` by the engine
(`emscripten_run_script`, the `__omwSetSSAA` pattern), because the page builds the defaults layer **before** IDBFS is
mounted (`:3470` against the IDBFS mount at `:3760`) and must read the choice synchronously. Order at boot: `?tier=` (QA) wins, then
the stored preset, then the detection.

- **Auto** calls `.reset()` on every preset-owned key (the Lights tab's Reset does the same, `settingswindow.cpp`
  :782-787), so the user layer holds none of them and the page's tier decides, release after release.
- **Low/Medium/High** call `.set()` on the live keys (they apply now and persist) and leave the boot keys to the
  page, which writes the chosen tier's values into the defaults layer at the next boot. The setting carries a table
  version (`mid@3`); when a release changes the TIER table, the engine re-applies the stored preset's live keys once
  at startup, so a player on "Medium" gets the new Medium, not last month's.

## Improvements

- **Q1 (P2): the preset.** As above. The player-facing value of the realism track's tier work depends on it: every
  item ships "on for high" and a player on a slow GPU needs one obvious place to step down.
- **Q2 (P3): localise the web build's own strings.** Add `QualityAuto: "Auto ({tier})"`, `QualityCustom: "Custom"`,
  `AntialiasingSSAA`, `EdgeAntialiasing`, `RenderScaleFull/High/Half/Third/Quarter` to
  `openmw/files/data/l10n/OMWEngine/en.yaml` (other languages fall back to English until translated) and use
  `#{sLow}`/`#{sMedium}`/`#{sHigh}` and `#{sOff}`/`#{sOn}` from the game where a word exists.
- **Q3 (P3, optional, vanilla echo): a "Real-time Shadows" (`#{sShadowText}`) slider** with Off / Low / Medium / High
  steps mapped to the TIER shadow keys, for players who want long shadows on an otherwise low preset. Only if the
  maintainer wants more than one control; the preset alone is the minimum.

## How-to

1. **Engine setting.** `openmw/components/settings/categories/video.hpp`: `SettingValue<std::string>
   mWebQualityPreset{ ..., "web quality preset" }` beside `mWebSunGlare`; `openmw/files/settings-default.cfg`
   `[Video] web quality preset = auto`. Values `auto`, `low`, `mid`, `high`, each optionally `@<n>`.
2. **The preset table, once, shared.** A small header `openmw/apps/openmw/mwgui/webquality.hpp` with
   `struct WebQualityKey { category, name, live, low, mid, high }` and the version constant; the page's TIER table
   in `play/index.html` (:3145) and this header must agree, so `server/test/webgfxsettings.test.ts` gains a test that
   parses both and compares every key and value per tier (it already runs the page's block in a vm per tier).
3. **Layout.** `openmw_settings_window.layout`, Detail Level tab: a NormalText `#{sQuality}` at `0 4`, an
   `MW_ComboBox name="QualityPresetButton"` at `0 26 200 24`; every existing widget of the tab moves down 58 px.
4. **Window code.** `settingswindow.cpp` (`#ifdef __EMSCRIPTEN__`): `getWidget(mQualityPresetButton, ...)`; fill it
   with `Auto (<tier>)` (the tier from `EM_ASM_INT` reading `window.__omwTier.tier`), `#{sLow}`, `#{sMedium}`,
   `#{sHigh}`, and Custom; `onQualityPresetChanged`: Auto resets the keys, a tier sets the live ones, stores
   `web quality preset`, calls `emscripten_run_script("try{localStorage.setItem('omw.quality','<v>')}catch(e){}")`,
   and if any non-live key differs from the running value, `interactiveMessageBox("#{OMWEngine:ChangeRequiresRestart}",
   {"#{sOK}"})`. `updateQualityPresetLabel()` runs on open and after every settings change the window makes (the
   existing `onSettingChanged` paths), comparing the keys to the table to show the preset or Custom.
5. **Page.** `play/index.html` :3137: before the detection, `var __pref = null; try { __pref =
   localStorage.getItem('omw.quality'); } catch(e){}`; `__tier = ?tier= || (/^(low|mid|high)/.exec(__pref)||[])[1] ||
   <detection>`; log `[tier] <t> (preset|detected|url)`; publish `window.__omwTier.source`. Add `source=` to the
   telemetry `tier=` field (`tier=low/preset`) so the field data says how often players step down.
6. **Startup re-apply.** In the engine's settings load (web only): if the stored preset is not `auto` and its version
   is older than the header's, set the live keys from the table and store the new version.
7. **Tests.** `webgfxsettings.test.ts`: a vm context with `localStorage` returning `low` on an 8 GB device gives the
   low keys; `?tier=high` beats it; a throwing `localStorage` (the private-window case) falls back to detection; the
   table-agreement test of step 2. A harness scenario (next free id, documented in `JOURNEY.md` beside s1068):
   open Options through real clicks (the s1068 toggle path), choose `#{sLow}`, read the message box, check
   `localStorage['omw.quality']`, reload, and check the boot's `[tier] low (preset)` line and the shadow map size in
   the `[shadows]` log; then choose Auto and check the user settings file holds none of the tier keys.
8. **Q2** in the same change: the l10n keys of the improvement and their use in the layout and C++.

**Cost per tier:** nothing at run time on any tier (a menu control; the keys it sets are the tiers' own costs).
A live key change recompiles shaders when it touches a define (`max lights`): a hitch of a few hundred ms while the
menu is open, as the Lights tab's controls do today. Download: none (a few lines of layout and l10n). Licences: none
(the GMST words are read from the player's own Morrowind.esm, never shipped). **Needs:** an engine rebake (C++,
layout, l10n in `openmw.data`), the page in the same image; no peer rebuild. Product call for the maintainer: Q3
(one control or two), and whether "Auto" should be renamed to the game's own wording.
