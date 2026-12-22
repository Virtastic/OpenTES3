# 580: game sounds behind the loading screen

- **Where:** `play/index.html`: the AudioContext tracker and `__omwLoading`.
- **What:** the engine simulates before the page lets the player see it. Its sounds were heard over the loading
  screen: "crazy noises like people yelling or getting attacked", then silence. Finding 400 removed the fights at
  the default start; everything else that sounds there was still heard.
- **Who:** every join, a reconnect that lasts over 5 s, and a single-player start past the title menu.
  **Severity:** high.
- **Fix (OT3-1917):** one gain sits between everything the engine plays and the speakers. It is closed exactly
  while the loading screen covers a game, and opens over half a second with the screen's fade.
- **Why a gain and not `suspend()`:** emscripten's OpenAL starts each sound at the context's `currentTime`. In a
  suspended context that clock stands still, so everything started meanwhile plays together on resume, and a voice
  line never ends (the opening waits on that). With a gain the sounds run and end unheard.
- **Still heard as before:** the title menu's music (a boot to the menu is never closed), the opening movie, and a
  door (its creak and the music go on, as in the original).
- **It cannot leave a player without sound:** the page asks "does the screen cover the game?" four times a second
  and answers from what is on the page, not from who put the screen up. A screen that is missing, hidden or done
  covers nothing. If the gate cannot be built the context stays as it was. An error screen stops the engine and its
  sound as before, and its button reloads or leaves. A browser that waits for a click: finding 581. A hidden tab
  runs the same timer once a second.
- **Proof:** `loadingquiet.test.ts` (8 tests, 7 failing before). Page only: no engine rebuild. s1831 is written, not
  run.
- **In a browser** (headless Chromium, software drawing, the live engine, single player started in Seyda Neen, measured
  at the speakers): the old page was heard behind the loading screen in both runs (peaks 0.0137 and 0.0221). The new
  page was silent behind it and heard after it (0.0409). At the title menu neither page started a sound in 65 seconds,
  so title music could not be compared. No online join was measured.
