# 091: Recall after a relog faces north, not the way the Mark faced

- **Where:** `mp.getMark`/`mp.setMark` (`openmw/apps/openmw/mwmp/luabindings.cpp`), `identity.lua`
  (PlayerMark out, restore in), `server/src/core/playerstate.ts` handleMark.
- **What:** the Mark spot (backlog 155) carried cell and x/y/z only. Vanilla Recall teleports to
  the whole marked `ESM::Position` (spelleffects.cpp, ActionTeleport), facing included, so after
  any relog the character arrived facing north (rot 0) instead of the way they stood at the Mark.
- **Reproduce:** cast Mark facing south at a shrine, relog, cast Recall: you face north.
- **Who:** every Mark/Recall user across sessions (single player in the browser and online).
- **Severity:** low (cosmetic, a turn to correct; vanilla parity).
- **Fix (OT3-1537):** getMark returns `rz`; the server stores a finite `rz` (|rz| <= 8 rad, else
  dropped; an older client sends none and the doc keeps none); setMark takes an optional `rz`.
- **Proof:** `server/test/declaredstate.test.ts` (rz lands in the doc); Lua runner check
  "identity.lua restores the mark facing (finding 091)". Needs engine rebake + peer rebuild.
