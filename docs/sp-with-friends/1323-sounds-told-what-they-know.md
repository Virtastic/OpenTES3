# 1323. Every playing sound was told its volume, pitch, place, direction and speed again, moved or not

- **Where:** `openmw/apps/openmw/mwsound/openaloutput.cpp`, `OpenALOutput::updateCommon`.
- **Ticket:** OT3-2507. **Severity:** low (a little main-thread time, nothing audible).
- **Who:** everybody with sound on, more so near many torches, fires and other looping sounds.

## What

Up to 30 times a second, each playing sound was sent five parameters, whether or not one of them had changed. In the
page every one is a call into JavaScript. For place, direction and speed, emscripten's OpenAL (`AL.updateSourceSpace`)
then reads six audio parameters back from the browser and works out the Doppler shift. A torch on a wall paid for that
three times at each update.

This is the source side of what OT3-1166 (listener throttle) and OT3-1502 (`omw_al_glue.js`) did for the listener.

## Fix

`sourcethrottle.hpp` keeps what each source was last told and sends only another value. The comparison is exact, with
no threshold. A source that is set up for another sound (`initCommon2D`, `initCommon3D`) is told everything again, and
so is every source after the audio device was opened anew.

When the listener moves, the playing sources are still placed again by the listener's own walk, as before.

## Proof

`server/test/sourcethrottle1323.test.ts`:

- The host test: three sources, 300 updates, 345 calls where there were 4500, and each source holds the values it
  would have had after every update.
- The page's own OpenAL, cut out of a built `openmw.js`, with `omw_al_glue.js` and a fake audio context (skipped where
  no built page is present). Two worlds hear the same 120 updates, with a sound that moves and stops, a sound that
  fades in, and a player who walks and stops. State, playback rate, Doppler shift, volume and panner position are equal
  after every update. Audio parameter accesses: 9108 before, 2721 now. In the last 20 updates, when nobody moves:
  1140 before, 0 now.

Not measured in a browser. It is small: before OT3-1502 the whole sound update was about 0.85 ms of a 31 ms frame
(profile of 2026-12-01, noon street), and most of that was the listener's walk.

Needs an engine rebake.
