# 2741: my friend admits that Irarak still lives, and I lose the clan's next quest: no fault

- **Where:** party credit, `creditMember` in `server/src/core/quests.ts`; quest `VA_VampCult`. Ticket OT3-3690.
- **What was feared (by reading, 25 December 2026):** two friends of clan Quarra are sent to kill Irarak. One tells Volrina Quarra that he still lives: 130, their quest is over. Party credit would write 130 for the friend too, and the
  clan's next quest (`VA_VampAmulet`), which begins at exactly 120, could never begin for them.
- **What happens:** the friend stays where they are. Between them and 130 lies 120, which rests on a death and is each one's own, and credit passes over no such step.
- **Shown by:** the cases once written for the mend (the writer goes from 70, 80 or 90 to 130, the friend stands at 70, 80, 90 or 110; and the friend's own 110 and 120 afterwards) are green on the retail files without it (27 December 2026).
  `scenarios2454.test.ts` holds it.
- **So:** the row for the list of slips (`SLIP_STAGES`, commit 1e0e96873) was not taken. Nothing to build.
