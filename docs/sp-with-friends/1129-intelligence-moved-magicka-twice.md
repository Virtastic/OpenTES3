# 1129: a change of Intelligence moved a player's magicka twice

- **Where:** `openmw/files/data/scripts/mp/identity.lua` (`trackLocalChange`), `avatar.lua` (`mpAvatarStats`).
- **What:** when Intelligence moves, the engine keeps the share of the magicka bar: 50 of 100 is 100 of 200 under a Fortify
  Intelligence that doubles it. The owner's engine does that, and the simulator's copy, which runs the same effect, does it
  too. The owner's client claimed its own scaling as a gain on top. If the simulator's copy had scaled first, half a bar was
  a full one (200 of 200), and at the end of the potion the loss was taken twice: 0 of 100 instead of 40.
- **Reproduce:** with half your magicka, drink a strong Fortify Intelligence potion, cast once, wait for its end.
- **Who:** casters with a Fortify, Drain, Damage or Restore of Intelligence; a level-up that raises it. **Severity:** medium: a
  free refill, then an empty bar. It depends on which of the two engines is first.
- **Cause:** the claim is "everything the bar did that no rule excludes", and this rule was missing.
- **Fix (OT3-2333):** the claim leaves the engine's own scaling out (`shared.barScaled`), and a new magicka maximum written to
  the simulator's copy keeps the share as well, so that the order does not matter.
- **Proof:** `wasm-build/lua-tests/run.lua`, block "finding 1129": both real scripts against a model of the two engines and of
  the server's rule, in both orders; three of its six checks failed before. The model is mine, no game has run. One older check
  asked for a cut to the new maximum (20 of 50 to 10 of 10); it asks for the share now (4 of 10). Engine rebake and peer
  rebuild. No scenario has run.
