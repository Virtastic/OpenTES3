# 342: an escort copy was stranded in the old phase when a quest stage moved its player's key

- **Where:** `server/src/phase/escort.ts` (`EscortForks`), `server/src/server.ts` (`changeFact`).
- **What:** an escort's copy is filed under its members' peer key in the cell it walks in. When
  the escorting character wrote another fact in that cell mid-escort (a quest stage's Enable or
  Disable there, a death they got credit for), their key moved but the copy stayed under the old
  one. On the peer the copy was in another phase than its player (AI and contact are phase-
  filtered), so it stopped following; on the player's screen the NPC vanished (the copy streams
  under the old key, and their escort fact keeps the original hidden). It reappeared only when
  the escort was abandoned (120 s away) or the player relogged.
- **Reproduce:** start an escort, cross into a cell, write a `disabled` fact there for the
  escorting character (test below).
- **Who:** anyone escorting a phase-relevant NPC through a cell where their quest changes
  something. **Severity:** medium (the escort quest can no longer be finished in that session).
- **Root cause:** keys move on every fact write; only a cell crossing (`onCellChange`) re-filed
  the copy.
- **Fix:** `EscortForks.rekey` re-files the copy in the same cell under the new key (VariantRehome:
  the peer re-tags the body, `variants.lua` `setRefPhases`) when every member agrees on it;
  `changeFact` calls `rekeyCell` at the write, the 2 s sweep catches the rest. A party whose keys
  split keeps the copy where it is.
- **Not changed (by design, fork.ts header):** a fight fork whose attacker's key moves mid-fight is
  dropped (the original stands whole again). Deaths inside a fork are held until the last fight
  ends so a kill does not orphan the others.
- **Proof:** `server/test/escort.test.ts` "a stage write mid-escort moves the escort copy to the
  members' new key in that cell" (failed before, passes now). Server only. Plane OT3-1770.
