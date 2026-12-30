# 2913: the hunt of BM_Ceremony2 stood still when its player left half a second after a kill

- **Where:** `server/src/core/worldstate.ts` `oweCountedKill`, `forgiveCountedKill`, `noteReading`, `judgeReading`.
- **What:** the hunt ends when the count of hunters is zero. Whoever leaves before the page has counted a death is owed that hunter: it stands again
  when they are back (finding 1555). Alone in the tomb nobody was owed anything: with its last player the cell leaves the server's memory, and the
  note was only written into a cell at hand. Twelve hunters dead, the count at 1, nobody left to kill, the main quest of Bloodmoon at its end for good.
- **Seen:** s2202 on d89ed4280, 26 December: the page gone 0.46 s after the kill, no `world.counted_spawn_owed` in the server's log.
- **Who is affected:** a player alone there whose page or line goes in the moment of a kill. Rare; severity high. The live version (update 1) has the fault.
- **Fix (OT3-2853):** the note is kept at once, and the cell is read again to write it into its row (`countedRow`).
- **Proof:** `huntstopped1555.test.ts`, "the last one there leaves", red before. s2202 not played again.
- **Ships with:** the server. Nothing new in the record. A hunt that stands still already is not mended by it.
