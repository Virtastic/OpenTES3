# 2692: a friend's touch and a friend's blade showed nothing where they landed

- **Where:** `openmw/apps/openmw/mwmechanics/spelleffects.cpp` (`playEffects`), `mwmp/bodyflash.hpp` (new), `mwmp/puppets.cpp`;
  `scripts/mp/combat.lua`, `puppet.lua`, `effectfx.lua`; `server/src/core/bodyflash.ts` (new).
- **What:** where a spell lands the original draws a light and plays a sound. Online it lands on the simulator, which has no screen.
  A friend who stood by saw and heard nothing of a touch spell that is over at once (a cure, a heal on somebody else, Absorb Health),
  nor of a weapon that casts when it strikes. The striker's own page flashed by its own dice: at some misses, and not at some hits.
- **Who:** everybody who plays beside somebody else, at every such spell or blow. **How to see it:** A heals an NPC by touch or strikes
  with an iron flameblade, B stands by. **Severity:** middle.
- **Mended (OT3-3667, two commits; not yet built, run or played):** the simulator's engine notes each light, and the server tells
  whoever stands within 7,168 units (`ActorFlash`, `PlayerFlash`): about 60 bytes for each hit and watcher, at most 12 a second for one
  body and 30 a second for one player (their own blows always pass). The page draws each light once, though a bolt or the relay of a
  lasting spell brings the same one. A caster's own touch still flashes at once and is not told to them again.
- **A blade's flash now waits for the line,** as the blood of a critical blow does: one round trip and a frame or two, computed and not
  measured: about 0.1 s at 50 ms, 0.2 s at 150 ms, 0.35 s at 300 ms. If the word is lost nothing is seen; one older than a second is
  dropped. An older server says nothing (`flags.flashes`), and there the page's own dice go on; an older page has no handler and stays as it was.
- **Left as it is:** the wide blast of a blade's area spell is not drawn for friends, only the light on each body. A trap that goes off on a
  friend has nobody who cast it, and the simulator does not say it: who stands by still sees nothing of it. Where a spell is
  resisted wholly, the caster's page has shown its light before the simulator could know.
- **Proof:** `server/test/bodyflash3667.test.ts`, `wasm-build/lua-tests/run.lua`, s2449 (269201, 269202). Unrun.
