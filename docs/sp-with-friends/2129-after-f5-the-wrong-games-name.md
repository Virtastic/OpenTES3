# 2129: after F5 the loading screen of the shared world named the single-player game

- **Where:** `play/index.html`, the line under the big title of the loading screen (`ld-title`).
- **What:** a reload comes without the fragment; the tab keeps it (`opentes3:bootfrag`). The tab's name was made with that knowledge ("Morrowind Online"), the
  line on the loading screen from the fragment alone: "Elder Scrolls III: Morrowind".
- **Who:** everybody who reloads in the shared world, and on the release night every open tab, because it reloads itself once. **Severity:** low, but it
  looks as if one had landed in the other game. Live build 8093645c has it.
- **Fix (OT3-3233, page):** the loading screen asks the tab's name.
- **Proof:** `server/test/play-loading-bar.test.ts` 2129 (red without the mend); seen in a real Chromium before the mend.
