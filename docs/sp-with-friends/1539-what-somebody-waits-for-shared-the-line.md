# 1539: the place a returning player waits for shared the line with everything fetched ahead

- **Where:** `play/streamfs.js`, the worker (`prefetchFiles`, `warm`).
- **Who:** everybody who comes back to a place this device does not hold, and everybody who meets somebody new. **Severity:** medium, high on a slow line.
- **Ticket:** OT3-2895. Found by reading 1766 against 924 and 927.

## What the player sees

A returning player stands behind the loading screen until their place is here, 12 s at most ([924](924-returning-start-loads-a-place-nobody-sees.md)). On a slow line less of it is here by then, and the rest is
read with the game stopped. Somebody new appears later than they could (927).

## Cause

The background (the music, the gear of 1766, the area behind a door, the slow fill) stands aside while the game stands still for a read. While
a place or a body is waited for, the game goes on drawing, so nothing told the background to wait. The idle list already did (928).

| line | 8 pieces waited for, alone | beside a background list | now |
|---|---|---|---|
| 2 Mbit/s | 67.6 s | 134.7 s | at most two pieces later than alone |
| 5 | 27.4 | 54.2 | the same |
| 20 | 6.8 | 10.2 | the same |
| 50 | 2.9 | 4.2 | the same |

This is older than 1766, but 1766 names its gear at exactly that moment.

## Fix

While an urgent list is under way, the background starts nothing new. A piece already on its way is finished. Page only; no switch.

## Proof

`streamfs-waitedfirst.test.ts`: the real worker source on a simulated line, all four speeds failing before; it also checks that the background goes on afterwards.
Not run in a browser.
