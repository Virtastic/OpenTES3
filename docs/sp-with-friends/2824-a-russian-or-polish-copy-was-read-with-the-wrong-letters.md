# 2824: single player, a Russian, Polish or Czech copy of one's own was read with the wrong letters

- **Where:** `play/index.html` (`mountLocalMorrowind`, the GAMETEXTS block), "Use your Morrowind files".
- **What:** the engine has to be told the alphabet of the game's files (`encoding=` in openmw.cfg: win1252, win1250, win1251). The
  desktop's wizard asks for the language; our page never said anything, so every copy was read as Western. Names, books and speech of
  a Russian copy came out as rows of accented vowels, a Polish one had signs for a third of its own letters. The ini's class questions
  (2657) the same. A save from the desktop names its room in the right letters, which our game did not have.
- **Who:** owners of the Russian, Polish or Czech game who play their own files. English, French, German, Spanish and
  Italian copies were right. The hosted copy and online are English. **Severity:** medium: unplayable for them, no way round it.
- **Fix (OT3-3790, page):** the page reads the words of the game settings, which stand first in Morrowind.esm (under 90 KB of it), and
  tells the alphabet by its bytes; then writes the `encoding=` line. The fonts we bring have the letters. The browser's log says which.
- **Saves of ours from before:** each room visited was stored under its name in the wrong letters, and the right game would drop it with
  all that lies in it. So the page looks at the names of all rooms in all saves: whoever has such a room goes on as before, and the log
  says so; without one the next start has the right letters.
- **Not covered:** Hungarian, which shows õ and û for its ő and ű as before (they are letters in other languages, too); a translation that is only a plugin over English files (Morrowind.esm itself is English), and Greek, Turkish or
  Asian fan versions: the engine knows only the three alphabets. A room visited before whose only
  special letter is ť, Ť or Ź is not told (the Western alphabet has no sign in their place), so the mend would drop that one room.
- **Proof:** `server/test/ownalphabet2824.test.ts`: eight languages with made-up texts. **Not run yet; not tried on a real copy:** there
  is only the English one here.
