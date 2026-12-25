# 1490: somebody a quest's script killed while you were away left no body

- **Where:** `server/src/phase/capture.ts` (`kill`), `facts.ts` (`lies`, `applyViewerFacts`), `relocate.ts` (`bodyHere`, `farCell`, `bodiesIn`),
  `server/src/core/worldstate.ts` (`lyingBody`, `farBodiesOf`, `containerOpen`). OT3-1063.
- **What a player sees:**
  - **The Warlords (MS_Warlords_a).** Felvan and Olvyne promise to think it over. Two days later `Warlord_aScript` kills Dovor Oren and takes the
    other two to the Royal Jail. It does so only while the player is not in the Vacant Manor. The player is meant to come back and find
    Dovor dead (stage 40, on activating the body). The manor was empty. Stage 35 has no journal text, so nothing told the player where to go on.
  - **The Thief (MS_Thief).** `SadriThief` lays a dead Ordinator in Sadri Manor and Tadera Andules, dead, in the residential sewers. Both were
    gone. Her body gives stage 60. The quest can be finished without it.
- **Cause.** The kill was filed rightly as the character's own `dead` fact. That fact only ever hid the actor. Bodies were known from fights
  (1140, 1143) and from companions (1142), not from a script's kill. The place the script had put them at one line earlier was lost with it.
- **Reproduce:** `server/test/scriptkilledbody1490.test.ts`. In the solo matrix of 2026-12-23 (fa9f1157) the row ms_warlords_a says
  "SCRIPT warlordoren did not set 40: set by quest:".
- **Who:** everybody who does these quests, alone or with friends. **Severity:** high for MS_Warlords_a, low for MS_Thief.
- **Fix:** a script's kill notes that the body lies there, at the place a script had put the actor or at its own spot, with what quests gave it or
  took from it. The character, and a friend in their world, find it at every visit and after a relog. A stranger does not. The sim peer says
  what is on it the first time it is opened, and each character takes that once. A script that takes the body away (SadriFight, as Golena dies) takes it away for good.
  Somebody the quest had hidden before the kill leaves no body.
- **The moves were right.** The log's "position claim from afar" is a second message about the same order, and nothing is lost with it: the
  order itself arrives as a script effect and is filed as the character's own. Alvan Llarys stands at 704,1891,250 in Godsreach. The retail files have
  89 Position / PositionCell orders for a named actor. The 74 different ones, sent from a player far away, were all filed with the right cell and place.
- **Not covered:**
  - Characters who passed the kill before this fix have no body to find. MS_Warlords_a goes on by talking to Felvan or Olvyne in the Royal Jail.
  - A friend who stands in the room at the very moment of such a kill sees the body from their next visit on.
  - Until the sim peer has loaded the actor's home cell since its start it cannot say what is on the body: nothing can be taken from it until then.
  - Staff who set a stage by hand get the death without the body.
- **Proof:** five tests on a real server; the three that ask for a body and the one that loots it fail before the fix. Not played in a browser. Server rebuild only.
- **The soak bots** (`server/bots/isolation.ts`) expected the old "hidden" until 2026-12-23 and did not see such a body in another player's
  cell. They compare the body now; the test copies the fact the server really wrote onto the wrong player, one for every kind of effect.
