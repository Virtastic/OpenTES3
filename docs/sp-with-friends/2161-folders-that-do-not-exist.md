# 2161: "Where is my Data Files folder?" named folders that do not exist

- **Where:** `play/index.html`, `#lkhelp` (the "?" in "Add your Morrowind files").
- **What:** the help sent Mac players to a Steam folder and into a "Morrowind.app" from GOG, and Linux players to a GOG folder. Steam and GOG sell the game for Windows
  only (store data of both, read 2026-12-23: Steam `mac: false, linux: false`; GOG `osx: false, linux: false`, three installers, all Windows). Nothing was said
  of the discs, of the Xbox app or of a Chromebook, on which the game cannot be installed at all.
- **Who:** accounts without an invite, on a Mac or a Chromebook, or with a copy from the discs or the Xbox app. **Severity:** low: the upload itself works.
- **Fix (OT3-3259, page):** those three places are gone. New: where the discs and the Xbox app put it (as OpenMW's own manual gives it), and for a Mac or a
  Chromebook: install it on a Windows computer and bring the folder over. Steam on Linux stays: it runs the Windows version there.
- **Proof:** `server/test/gamefiles2158.test.ts` (red before). The folders of the discs and the Xbox app were not looked at on a real computer.
- **Seen on the same walk, open, for the maintainer:**
  - Single player with a Polish, Czech or Russian copy: the engine reads its texts as `win1252` (`openmw/apps/openmw/options.cpp`) and the page never says otherwise, so by
    the code their letters come out wrong. Nobody here has such a copy to try. The online game is not affected: it plays the server's files.
  - After a reload in the middle of the upload all three files (95 MB) are sent again, also those the server had already checked.
  - Somebody without Morrowind reads "you need your own copy" and finds Back and, on the front page, the free demo; where the game is sold is not said.
