# 1668: a small sound took the room of 2 MB of the world

- **Where:** `play/streamfs.js`, the files kept in memory (`heldPieces`, `evict`). Page only. **Ticket:** OT3-2935.
- **What:** the limit of this memory was counted in pieces. A piece of an archive is 2 MB, but a loose file smaller than that is one
  piece of its own size: a voice (half of them under 18 KB), a step, a blow, a creature (about 50 KB). Each counted as 2 MB. So every
  sound heard for the first time threw the oldest 2 MB of meshes and textures out, and the game stood still when it needed them again.
  A sound effect is not even read twice: the engine keeps it decoded.
- **Who:** everybody, but it matters where the memory is small: 48 pieces on the low tier, 96 on mid, 192 on high. A town and a fight bring
  dozens of new sounds. **Severity:** high on the low tier. The live build has it.
- **How far it explains the live log:** the low tier session waited 20 s for files in its worst frames, most of it on several reads at once. The log
  does not say which reads were for something thrown out, so the share of this is not known.
- **Fix (OT3-2935):** the memory is counted in bytes. The limit is the same: 48 times 2 MB. Nothing else changes.
- **Proof:** `server/test/voicesoon.test.ts`, "1668": six pieces of the world and twelve voices in a memory for eight. Before, the world was
  thrown out; now all of it stays, and five pieces more still push the oldest out. Two older tests handed over pieces of 4 and 16 bytes; they
  have their real size now. Not run in the game.
