# 1491: somebody a script sent off and then killed left no body when you came back

- **Where:** `server/src/phase/capture.ts` (`kill`), `fork.ts` (`seenAt`), `variants.ts` (`walks`), `server/src/core/worldstate.ts` (`noteEscortPoses`).
- **What a player sees:** in the hunt of the Ristaag (BM_BearHunt1) `trackerScript` sends Sattir the Bold and Grerid Axe-Wife ahead and kills them
  there. Stage 40 is given to whoever comes within 200 of Sattir. A player who went away or signed out before finding him came back to an empty
  place, with nothing to look for. While they stayed, their own page showed the body.
- **Cause:** finding 1490 gave a script's kill a body, except for somebody in a fight or on a walk, since the copy leaves its own. That holds when the
  copy dies on the simulator. A script's kill happens on the page: the simulator hears nothing of it, and the copy is only put away.
- **Reproduce:** `server/test/scriptwalkkilled1491.test.ts`.
- **Who:** everybody in that quest who leaves at the wrong moment, alone or with friends. **Severity:** medium.
- **Fix:** the body lies where the simulator last saw the copy (it looks once a second), or at the actor's own place if it was not seen yet. The place of a
  walking copy is now kept like that of a companion.
- **Not covered:** a character who is past the kill already has no body to find. The live server's log of the last nine days does not name the quest once,
  so nobody is expected to need a repair.
- **Proof:** the test (script classes off and on: nobody lies there without the fix). Not played in a browser. Server rebuild only.

## All 32 actors a quest's script or line kills

From the retail tables (`phase-refs.json`, the `kill` orders), read against the scripts: does the original leave a body the player can find?

| who | when | body in the original | since 1490 and 1491 |
|---|---|---|---|
| Dovor Oren; the guard and Tadera Andules | MS_Warlords_a 35; MS_Thief 30 | yes, the quest needs or shows it; the guard's is taken away as Golena dies | the same |
| Sattir, Grerid | BM_BearHunt1 | yes; `disable` takes them away at the end of the hunt | the same |
| Jeleen | BM_Missionary 130, on the next change of cell | yes, with a note on him (`sc_jeleen`) | the same, the note included |
| skaal_guard2 | BM_SkaalAttack 20 | yes, in the Greathall | the same |
| Erich, Skjoldr, Ulfrun, Olfeigr, Andrelheim | BM_Trial 100 | yes, Thirsk after the massacre; `disable` clears them away at BM_MeadHall 70 | the same |
| seven ash vampires, Dagoth Ur | the end of the main quest | yes, each at its own place with what it carries | the same |
| three dreamer workers | the end of the main quest | no: `disable` follows | none |
| the four Black Darts | MS_BlackDart 100, drowned | yes, in the flooded sewer | the same; `Drowned` also shifts them, that is not followed |
| Jeanne's dwarven ghost | EB_Bone 100 | yes | the same |
| Falco Galenus | CO_12a 40, poisoned | yes | the same |
| Dandras Vules, Ulfgar, Aesliip's draugr | their own last line | yes, before the player's eyes | the same; after a private fight where the copy was last seen |

No one gets a body the original does not have. Before 1490 none of them had one after the player had left the place. This table is by reading; tests exist for
Dovor Oren, the guard, Tadera, Sattir, and a body that a script clears away.
