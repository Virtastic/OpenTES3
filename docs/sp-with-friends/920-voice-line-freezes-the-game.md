# 920: the first time a voice was heard, the game stood still

- **Where:** `mwsound/soundmanagerimp.cpp` (`say`), `mwsound/pendingsays.hpp`, `play/streamfs.js` (`soon`).
- **What:** a voice file is on the network until its first use, and the engine opened it with the game stopped. Each
  first greeting, taunt or cry of pain froze the picture for about half a second.
- **Live** (216 h to 2026-12-22): 101 freezes in play, 52.8 s in all, half of them over 0.56 s, worst 2.2 s.
- **Who:** everyone, all session long: the game has 6448 voice files. **Severity:** high.
- **Fix (OT3-1124):** the line waits for its bytes and the game does not. The subtitle comes at once. While it waits
  it counts as being said: `SayDone` stays 0, so a quest script does not run ahead of the voice.

  | when the line is late | |
  |---|---|
  | the speaker has another line running | that one goes on until the new one starts; before, a relayed speech would have lost its last words |
  | the speaker dies | the line is still said for 2 s, as one that plays is not cut by death: the peer's dying words arrive just before the death does. Their own dying words are not held off by a taunt that waits |
  | the speaker leaves, is disabled, or is gone from this character's phase; the cell unloads; a game is loaded | dropped, `SayDone` is 1 |
  | the line is slow | it waits as long as bytes are coming |
  | the connection is gone (a reconnect) | the fetch fails, the line is a file that cannot be loaded, `SayDone` is 1. The game never stops to find that out again |

- **Against the draft** (`v1-voice-no-block-r2.diff`): it stopped the game after 8 s or a failed fetch, for up to 48 s,
  in the middle of a reconnect; it lost relayed dying words; it cut the line before; and its fetch never succeeded in a
  browser that refuses the Cache API and has no file store.
- **Finding 580** (sounds behind the loading screen): the gate is a gain on everything the engine plays, so a line that
  starts behind the screen is unheard and one that starts after it is heard, as before. Read, not run.
- **Proof:** `soundwait.test.ts` runs the engine's own functions on the host, `voicesoon.test.ts` the page and the
  worker on a simulated line. s2025 is written, not run; s590, s718, s761 and s525 are the regression set. **Engine
  rebake and page together**; an old engine with the new page behaves as before. `?voicewait=0` is the old behaviour.
