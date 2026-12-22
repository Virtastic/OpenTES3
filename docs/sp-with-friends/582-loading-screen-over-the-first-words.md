# 582: a loading screen over the first words of a new game

- **Where:** `play/index.html`: `__omwLoading`'s movie watch and `awaitRestore`.
- **What:** when the opening movie ends, the game's own script starts, and Jiub speaks one second later ("Stand up,
  there you go. You were dreaming. What's your name?"). A player who skipped the movie got the loading screen back
  instead ("Placing you where you left off"), waiting for a saved position that a new character never has.
- **Live (nine days):** in all 9 new-character boots that reached the end of the movie the screen came back: for 3.3
  to 5.8 s in eight, 1.4 s in the ninth. With finding 580 those words would also have been silent.
- **Who:** every new player who skips the movie. **Severity:** high (it is the first thing they see).
- **Fix (OT3-1919):** once the movie has ended, a new character has nothing to wait for: the screen is released there.
- **Proof:** `loadingquiet.test.ts`, failing before. The older test for this ("never gets the loading screen back")
  passed because it left the restore wait out. Page only.
