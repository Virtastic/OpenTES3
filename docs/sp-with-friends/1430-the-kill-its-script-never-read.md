# 1430: a quest target killed, and the quest never heard of it, because the killer left within four seconds

- **Where:** the engine (`mwmechanics/actors.cpp` `notifyDied`: a script's `OnDeath` answers only when the death ANIMATION has
  ended), and here: `server/src/core/worldstate.ts` (the `dead` fact hides the body) and `actors.lua` `killRecorded1` (a later
  page mutes a death it did not see). Fix: new `server/src/core/deathscene.ts`.
- **What:** 225 actors carry a script that writes a journal stage at their death (every Morag Tong writ,
  Dagoth Gares, Bolvyn Venim, the goblin warchiefs). Animations last 2 to 4 s. A player who had left by
  then, by a door, a Recall, their own death or a closed page, never got the stage. The original keeps the death in the save and the
  script reads it on return; here the body was hidden for them and the death muted. The target is dead for them for good, so the
  quest could not be finished.
- **Who:** anybody who leaves quickly, alone or with friends. Rare, but it does not mend itself. **Severity:** high for the one it hits.
- **How it was found:** `tr_killgoblins` 57 in the solo quest matrix of build fa9f1157 (it passed on the replay).
- **Fix:** the server notes such a death on each character who is credited with it (`PlayerDoc.deathScenes`), and strikes it off when
  their page has had the body on screen for as long as a death is shown (8 s) or when a stage of that death arrives. What is left is played on
  their page when they are back in the cell: the body stands up, dies unmuted, and is hidden again. **The script itself decides.** The server
  writes no stage, so the journal conditions (`TR08_Hlaalu >= 70`), `hasfollowed`, items, globals, second journal lines and
  AddTopic all come as the script has them, in its order.
- **Seen or unseen:** a writ compares the crime level with the one it noted at `CellChanged`. On the return it notes it anew, so it
  writes the "unseen" stage, as the original does for somebody who left and came back. Both stages count for the guild.
- **Friends, summons, followers:** the note is made where the server already credits OnDeath (`onDeathCredit`), so whoever is credited has
  it, whoever struck the blow. A bystander never.
- **Characters stuck from before:** when they come to the cell, once, if the actor is dead by their own fact, the kill is counted for
  them (`kills`), and the quest is begun and stands below every stage the script writes. Where the script only notes the deed in a log of
  its own (Alen, Hloggar, Berano, the Ashlander war-lovers), the quest that sent them must be under way instead.
- **Left alone, for characters from before only** (new deaths are noted for everybody who stands in the data):
  - scripts whose actor stands in no cell of the data (Ranes Ienith: finding 1432): `colonynordaxe`, `cattlescript`,
    `db_assassinscript`, `tribfabattackcheck`, `colonyassassin`, `ritualtransform`, `wolfinnocent`;
  - the second of a pair, whose quest already stands on the first one's stage (Vendu and Seloth; Navil and Ranes: finding 1432);
  - a quest never begun: nothing says whether the script had read the death.
- **Scripts that do more than write a stage** (all of it comes with the replay): Baladas and Therana (`telvannidead`), Giras (gold on the
  body), Heart-Fang (a ring), Dagoth Gares (corprus), Trebonius, Varus and Bolvyn (rank, duel), Gavis, Hroldar, Rabinna (moon sugar), Drerel
  (a topic), Navil (places Ranes), and some fifteen that only count or start fights.
- **Added after the review (same ticket):**
  - back while a friend still fights a second opponent: the scene was struck off unplayed; it now waits until that fight is over;
  - a party member sees the leader's world. Where the actor is dead for the leader too, the scene is played beside them. Where the leader has
    not killed it, the scene waits until the leader has left the cell or the party parts, also over a logout;
  - several deaths owed in one cell are played one after the other. The body stands up on that one page only, for up to about a second, as a
    puppet without a will of its own; an order its script gives in that moment is refused, because it is dead for that character.
  - what an old character gets at the first login after the release: nothing at the login itself. A death is played once, on arriving at the
    place where it was, and only when it is counted, dead for that character, and its quest is under way below every stage the script writes.
- **Known limits:** the body can be opened during the seconds it lies there again, so somebody who had emptied it before leaving could
  empty it once more, once per kill. A quest NPC who fell far from where they belong (a companion) is played at their own place.
- **Proof:** `server/test/deathscene1430.test.ts`: a door, a dropped page, a server restart; a friend with the credit and a stranger; the
  stage that arrived meanwhile; seen to the end; the stuck characters, those it must not touch, and once only; the retail writ of Bedal
  Alen frame by frame. Seven of its first nine tests fail without the fix; the later ones are for the points added after the review. In a browser: s2167 on 65b8c54f, script classes
  on (2026-12-24): page reloaded at once, the server played the death once, stage 90, and not again after going in and out (14302, 14303
  PASS). Out by the door the stage was there within 4 s of the return, before the server's turn: right for the player, but 14301 FAILED
  as it was then written (it asked for the server's part); the scenario is mended (OT3-2647) and has not run again.
- **Needs:** a server rebuild. **Ticket:** OT3-2647.
