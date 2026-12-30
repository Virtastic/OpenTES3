# 2750: the first click, step or creaking dock of a session was read with the game stopped

- **Where:** `SoundBufferPool::load`, called by every `playSound` and `playSound3D` of a sound record. **Ticket:** OT3-3685.
- **What:** a voice line (920) and a music track (921) wait for their file; every other sound was opened at once, and in the browser
  that is a read from the line or the device with the picture standing still. 926 and 1768 fetch some of them early; whoever is quicker than the
  list, or plays a sound no list names, waits.
- **Seen:** the release candidate 98b03052 in Firefox on WebGL2, two starts on 25 December. The first click of the character creation: 671 and
  1,280 ms in the input part of the frame (`menu_click.wav`, 575 and 1,123 ms, from the line). In Seyda Neen a step: a frame with 459 ms in the
  people's part, the read 390 ms, from the device. In the warehouse a creaking dock and a step in one window: 537 and 442 ms. No WebGPU run writes this line into a log that was
  kept, so nothing is known about it there; the code is the same.
- **Who:** everybody, most in the first minutes on a device. **Severity:** medium.
- **Fix (engine and page):** the engine asks the page first, as for a voice line. A sound that plays once is heard when its file is here,
  within a second; later than that it is not played, because nobody would know what it belonged to. A loop starts whenever its file comes,
  but only where nobody keeps it to stop it later: scripts, fires and lamps, the werewolf's run. While it waits, `GetSoundPlaying` says it plays, so a script
  does not ask in every frame; stopping it, fading it or leaving the cell drops it. A file that could not be fetched is no longer kept as
  a second of silence for the rest of the session. `?sfxwait=0` is the old behaviour.
- **Not covered:** loops the engine holds (rain, wind, water, a spell in flight, a torch in the hand), and sounds a Lua script names by file.
- **Proof:** `soundwait.test.ts` runs the sound manager's own functions against a made-up page; `voicesoon.test.ts` has the switch. Written, not run.
  In a game: `?sfxwait=0` against nothing, first visit, Firefox: `stops=` names no `sound/fx/` file any more, `sfsSoon=` counts them instead, and the first
  click is heard.
