# 1431: Rabinna, Corky, Sosia and Baladas' centurion never came along: somebody else's line gives them to you

- **Where:** `server/src/core/worldstate.ts` `followClaim` and `variantFollowClaim`; new `server/src/core/handovers.ts`; new table
  `follow-gifts.json` (`server/tools/scan-quests.mjs` `followGifts`).
- **What:** the page reports "this one follows me now" and the server believes it from whoever talks to THAT actor (#363). Four retail
  lines make somebody other than their speaker follow the player, so the claim was refused, and it is reported only once:

  | Who says it | Who should follow | Quest |
  |---|---|---|
  | Relam Arinith, "deliver this slave" | Rabinna | MV_SlaveMule 30 |
  | Llovyn Andus, "guar" | Corky | HH_RentCollector |
  | Hlormar Wine-Sot, "bloody lies" | Sosia Caristiana | MV_AbusedHealer 70 |
  | Baladas Demnevanni, "Dahrk Mezalf" | his centurion | HT_DahrkMezalf 100 |

- **What the player notices:** they say yes to Relam and Rabinna stays where she stands. Walking her to Balmora is not possible unless
  they talk to her and promise to free her. Her own script counts whether she follows (`hasfollowed`), so stage 101 did not come at her death.
- **Who:** every character, alone or with friends. **Severity:** high for MV_SlaveMule, medium for the others.
- **How it was found:** the solo quest matrix of build fa9f1157, mv_slavemule stopped at 101; the server log says
  `actor.dropped`, "follow claim without the conversation". Sosia was refused the same way in that run (-4,4).
- **Fix:** the claim also holds while the player talks (or talked in the last 5 s) to the speaker whose line gives that very actor, by the
  table. Another giver's conversation, or none, is refused as before.
- **Characters already stuck, or whose report was lost with the line:** when they are sent the cell where the actor stands (a sign-in, a
  walk back), the server gives the order again. It asks for the stage that only the giving line writes, for that stage or one the actor's own
  lines write after it without a new order (Rabinna: 65, 75, 100, 111), and that the actor is not dead, hidden or walking already. Once per
  character and actor (`PlayerDoc.given`). This covers Rabinna and the centurion. Corky's line writes no stage and Sosia's 70 is also
  written by a line that gives nobody, so neither is given again on a return; Sosia's quest goes on by talking to her.
- **Searched for more:** all dialogue results and all scripts of the three masters. No other line gives somebody away, by AiFollow or
  AiEscort; no line starts a script that does. Scripts that order a follow themselves are finding 184's.
- **Proof:** `server/test/handover1431.test.ts`: all four, no claim without the talk, two strangers at once and a third later, a friend in
  the party, a return by walking and by signing in, the dead and the finished left alone, and the scanner on the retail files. Six of the
  eight fail without the fix. Not played in a browser yet; that 101 and 114 are then written is for the scenario to show.
- **Needs:** a server rebuild, with the phase tables. **Ticket:** OT3-2648.
