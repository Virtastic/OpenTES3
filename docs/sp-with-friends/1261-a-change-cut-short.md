# 1261: a page, server or sim peer that stopped in the middle of a change left it half done

| | |
|---|---|
| Area | vampirism, corprus, quest spells, persistence |
| Severity | high for whoever it hits, rare: about three frames wide |
| Who | anybody whose page closes, or whose server stops, just as a script turns or cures them |
| Ticket | OT3-2392 |

**Where.** `server/src/core/quests.ts` (`journal`, `globalVar`), `playerstate.ts` (`vampireChanged`), `stuckrepair.ts`.

**What.** The page sends the stage or `PCVampire` in its own frame and the spells up to three frames later (finding 987).
The server stored each as it came. A page or a server that stopped in between left a vampire without powers, a cured
vampire who still burns in the sun, or Corprus after the potion.

**How to reproduce.** Send `PCVampire` 1 for a character with a clan, then close the connection, or stop the server.

**Root cause.** Two messages for one change, stored apart, although the first one already says what the second must be:
`PCVampire` and `VampClan` name the clan's spells, and the quest tables name the spells of a stage's own line.

**Fix.** The server stores both in one step.

- `PCVampire` or `VampClan`: the book gets or loses the vampire's spells, with their points, by the rules of finding
  1260, and is written at once. The page is told, without a message on the screen, and its own report a few frames later
  changes nothing.
- A new stage whose line gives or takes spells (ten in the game, Divayth Fyr's potion among them): the writer's record
  takes them, as a friend's already did (finding 109). Only when the stage is new, so a spell deleted since does not
  come back.
- The werewolf needs nothing: `PCWerewolf` and the running `WereChangeScript` are stored, and the script gives the form
  again.

**Still open.** In the first 15 seconds after a login `PCVampire` is only noted, because the page is still being built
from the older book and would lose what it is given. If the page closes in those seconds between the two messages, the
login after that repairs the record (finding 1260).

**Proof.** `server/test/changecutshort1261.test.ts`, on a real server: vampire, cure and Corprus, each with the page
closed, the server stopped, the server killed (a copy of its files) and the sim peer replaced between the two messages;
the page that goes on gets nothing twice. The six cases with a closed page or a killed server failed before and pass
after; the stopped server and the new peer already came out right and are there to stay so. Also the werewolf's
first change through a server restart and a peer change. Not played, and no real sim peer was
restarted: the peer in the test is a scripted connection.

Needs a server rebuild only.
